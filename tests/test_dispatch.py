"""Starting a worker when a job is queued, and reconciliation when that did not help.

Everything here uses a FAKE launcher (`FakeGpu`) and FAKE inference (`FakeInference`): the
tests show what the dispatcher decides and that the queue recovers. They start no cloud
job, no container and no GPU, and say nothing about whether the real GPU runtime works.
"""

import threading
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from firebase_admin import auth
from test_queue import T0, UID, FakeInference, add_video, status

from aquatrack import worker as worker_cli
from aquatrack.api import config, dispatch, firebase, jobs, main
from aquatrack.api.dispatch import CloudRunJobLauncher, Dispatcher, LaunchError
from aquatrack.api.jobs import JobRunner, Worker, claim, request_analysis
from aquatrack.api.store import SYSTEM_COLLECTION, MemoryStore

TOKEN = "t" * 40


class Clock:
    def __init__(self):
        self.now = T0

    def __call__(self):
        return self.now

    def forward(self, seconds):
        self.now += timedelta(seconds=seconds)


class FakeGpu:
    """FAKE platform. `start` records the request; `arrive()` is the worker it asked for
    coming up and draining the queue (FAKE inference). `broken`: the platform refuses.
    `listed`: what the platform reports as running (None: it cannot say)."""

    name = "fake"

    def __init__(self, store, swim_video, listed=None, broken=False):
        self.store, self.video = store, swim_video
        self.listed, self.broken, self.starts = listed, broken, 0

    def start(self):
        self.starts += 1
        if self.broken:
            raise LaunchError("Cloud Run answered 429 RESOURCE_EXHAUSTED")
        return f"execution-{self.starts}"

    def running(self):
        return self.listed

    def arrive(self):
        return Worker(self.store, FakeInference(self.video), "gpu").run_forever(0.01, drain=True)


@pytest.fixture
def clock(monkeypatch):
    c = Clock()
    monkeypatch.setattr(jobs, "_now", c)
    return c


@pytest.fixture
def store(swim_video):
    s = MemoryStore()
    add_video(s, swim_video)
    return s


@pytest.fixture
def gpu(store, swim_video):
    return FakeGpu(store, swim_video)


@pytest.fixture
def dispatcher(store, gpu, clock):
    return Dispatcher(store, gpu, clock=clock)


def job(store, vid="vid1"):
    return store.videos[vid]["job"]


# ---------- a new job starts a worker ----------


def test_queueing_a_job_asks_for_one_worker_which_claims_and_finishes_it(
    store, gpu, dispatcher, clock
):
    runner = JobRunner(store, None, embedded=False, dispatcher=dispatcher)
    assert request_analysis(store, "vid1", UID).started
    runner.submit("vid1")
    assert gpu.starts == 1 and job(store)["dispatches"] == 1 and status(store) == "queued"
    assert gpu.arrive() == 1 and status(store) == "ready"
    assert dispatcher.request("sweep").action == "idle" and gpu.starts == 1


def test_nothing_is_started_when_no_job_waits_or_dispatch_is_off(store, gpu, dispatcher):
    assert dispatcher.request("sweep").action == "idle" and gpu.starts == 0
    request_analysis(store, "vid1", UID)
    off = Dispatcher(store, None)
    assert off.request("queued").action == "off" and not off.enabled
    JobRunner(store, None, embedded=False, dispatcher=None).submit("vid1")  # no dispatcher: fine
    assert gpu.starts == 0


def test_duplicate_and_concurrent_requests_start_one_worker(store, gpu, dispatcher, clock):
    request_analysis(store, "vid1", UID)
    barrier = threading.Barrier(8)
    actions = []

    def ask():
        barrier.wait()
        actions.append(dispatcher.request("event").action)

    threads = [threading.Thread(target=ask) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert gpu.starts == 1 and actions.count("started") == 1
    # the same event delivered again, and again a minute later
    assert dispatcher.request("event").action == "throttled"
    clock.forward(60)
    assert dispatcher.request("event").action == "throttled"
    assert gpu.starts == 1 and job(store)["dispatches"] == 1


def test_several_queued_videos_get_one_worker_which_takes_them_all(
    store, gpu, dispatcher, swim_video
):
    add_video(store, swim_video, "vid2", uid="swimmer-2")
    add_video(store, swim_video, "vid3", uid="swimmer-3")
    for vid, uid in (("vid1", UID), ("vid2", "swimmer-2"), ("vid3", "swimmer-3")):
        request_analysis(store, vid, uid)
        dispatcher.request("queued")
    assert gpu.starts == 1
    assert gpu.arrive() == 3
    assert {status(store, v) for v in ("vid1", "vid2", "vid3")} == {"ready"}


# ---------- a worker is already there ----------


def test_a_live_worker_is_left_to_take_the_next_job(store, gpu, dispatcher, swim_video, clock):
    add_video(store, swim_video, "vid2", uid="swimmer-2")
    request_analysis(store, "vid1", UID)
    assert claim(store, "vid1", "gpu") is not None  # a worker is busy with vid1
    request_analysis(store, "vid2", "swimmer-2")
    out = dispatcher.request("queued")  # the platform cannot say: the live lease does
    assert out.action == "worker_active" and out.waiting == 1 and gpu.starts == 0
    gpu.listed = 1  # the platform says a worker is running
    assert dispatcher.request("sweep").action == "worker_running" and gpu.starts == 0
    assert job(store, "vid2")["dispatches"] == 0  # waiting behind a worker is not counted


def test_the_platform_saying_no_worker_runs_shortens_the_wait(store, gpu, dispatcher, clock):
    request_analysis(store, "vid1", UID)
    gpu.listed = 0
    assert dispatcher.request("queued").action == "started"
    clock.forward(dispatch.MIN_RESTART_S - 1)
    assert dispatcher.request("sweep").action == "throttled"
    # the run ended without taking the job (it is still listed as not running), but the job
    # itself was asked for too recently to ask again
    clock.forward(2)
    assert dispatcher.request("sweep").action == "waiting" and gpu.starts == 1
    clock.forward(jobs.DISPATCH_WAIT_S)
    assert dispatcher.request("sweep").action == "started" and gpu.starts == 2


# ---------- the worker does not come ----------


def sweep_until_settled(dispatcher, clock, step=30, limit=400):
    """Call the sweep every `step` seconds, as a scheduler would, for a long time."""
    actions = []
    for _ in range(limit):
        clock.forward(step)
        actions.append(dispatcher.request("sweep").action)
    return actions


@pytest.mark.parametrize("broken", [True, False])
def test_a_worker_that_never_comes_is_asked_for_a_bounded_number_of_times(
    store, gpu, dispatcher, clock, broken
):
    """`broken`: the platform refuses every start. Otherwise it accepts and the worker never
    claims (a broken image, say). Either way: back-off, then the job fails, then silence."""
    gpu.broken = broken
    request_analysis(store, "vid1", UID)
    first = dispatcher.request("queued")
    assert first.action == ("start_failed" if broken else "started")
    assert status(store) == "queued"  # a failed start is never the swimmer's failure
    starts_at = [clock.now]
    for _ in range(400):
        clock.forward(30)
        before = gpu.starts
        dispatcher.request("sweep")
        if gpu.starts > before:
            starts_at.append(clock.now)
    assert gpu.starts == jobs.MAX_DISPATCHES == 4
    gaps = [(b - a).total_seconds() for a, b in zip(starts_at, starts_at[1:], strict=False)]
    assert gaps == [150, 300, 600]  # each wait twice the last
    assert status(store) == "failed"
    assert job(store)["errorCode"] == "no_worker" and job(store)["retryable"] is True
    assert "/" not in job(store)["errorMessage"]
    assert set(sweep_until_settled(dispatcher, clock, limit=50)) == {"idle"}
    assert gpu.starts == 4  # no endless loop
    state = store.docs[SYSTEM_COLLECTION]["dispatch"]
    assert state["starts"] == 4 and state["failures"] == (4 if broken else 0)
    assert state["lastError"] == ("LaunchError" if broken else "")


def test_the_swimmer_can_ask_again_after_no_worker_and_the_count_starts_over(
    store, gpu, dispatcher, clock
):
    gpu.broken = True
    request_analysis(store, "vid1", UID)
    dispatcher.request("queued")
    sweep_until_settled(dispatcher, clock)
    assert status(store) == "failed"
    gpu.broken = False
    assert request_analysis(store, "vid1", UID).attempts == 2
    assert job(store)["dispatches"] == 0
    assert dispatcher.request("queued").action == "started"
    assert gpu.arrive() == 1 and status(store) == "ready" and job(store)["errorCode"] is None


def test_a_start_that_failed_once_is_repeated_by_the_sweep(store, gpu, dispatcher, clock):
    gpu.broken = True
    request_analysis(store, "vid1", UID)
    assert dispatcher.request("queued").action == "start_failed"
    gpu.broken = False
    clock.forward(60)
    assert dispatcher.request("sweep").action == "throttled"
    clock.forward(100)
    assert dispatcher.request("sweep").action == "started" and gpu.starts == 2
    assert gpu.arrive() == 1 and status(store) == "ready"
    assert store.docs[SYSTEM_COLLECTION]["dispatch"]["failures"] == 0  # cleared by a good start


# ---------- the worker dies ----------


def test_a_worker_that_dies_during_inference_is_replaced_and_the_job_recovered(
    store, gpu, dispatcher, clock
):
    request_analysis(store, "vid1", UID)
    dispatcher.request("queued")
    assert claim(store, "vid1", "dead-worker") is not None  # it claimed, then was killed
    assert job(store)["dispatches"] == 0  # a worker came: the count starts over
    clock.forward(jobs.LEASE_S - 1)
    assert dispatcher.request("sweep").action == "idle"  # the lease still stands
    clock.forward(dispatch.BOOT_GRACE_S)
    out = dispatcher.request("sweep")  # lease expired: nobody is working on it
    assert out.action == "started" and gpu.starts == 2
    assert gpu.arrive() == 1 and status(store) == "ready"
    assert job(store)["interruptions"] == 1 and job(store)["leaseOwner"] is None


def test_a_video_that_kills_every_worker_ends_as_failed_not_processing(
    store, gpu, dispatcher, clock
):
    request_analysis(store, "vid1", UID)
    dispatcher.request("queued")
    for n in range(jobs.MAX_INTERRUPTIONS + 1):
        assert claim(store, "vid1", f"dead-{n}") is not None
        clock.forward(jobs.LEASE_S + dispatch.BOOT_GRACE_S)
        assert dispatcher.request("sweep").action == "started"
    assert gpu.arrive() == 0  # the next worker refuses it: interrupted too often
    assert status(store) == "failed" and job(store)["errorCode"] == "worker_interrupted"
    assert dispatcher.request("sweep").action == "idle"
    assert gpu.starts == jobs.MAX_INTERRUPTIONS + 2


def test_a_job_abandoned_mid_run_with_no_worker_left_fails_instead_of_processing_for_ever(
    store, gpu, dispatcher, clock
):
    request_analysis(store, "vid1", UID)
    dispatcher.request("queued")
    assert claim(store, "vid1", "dead") is not None
    actions = sweep_until_settled(dispatcher, clock)  # and no worker ever comes again
    assert status(store) == "failed" and job(store)["errorCode"] == "no_worker"
    assert job(store)["leaseOwner"] is None and actions[-1] == "idle"
    assert gpu.starts == 1 + jobs.MAX_DISPATCHES


def test_two_workers_started_for_one_job_cannot_both_complete_it(store, swim_video, clock):
    request_analysis(store, "vid1", UID)
    first, second = FakeInference(swim_video), FakeInference(swim_video)
    a, b = Worker(store, first, "gpu-a"), Worker(store, second, "gpu-b")
    assert a.run_once() is True and b.run_once() is False
    assert (first.calls, second.calls) == (1, 0) and status(store) == "ready"
    assert len(store.analyses) == 1


# ---------- trouble around the dispatcher itself ----------


def test_a_firestore_error_never_escapes_the_dispatcher_or_fails_the_request(
    store, gpu, dispatcher, monkeypatch
):
    request_analysis(store, "vid1", UID)
    monkeypatch.setattr(
        store, "list_pending_videos", lambda: (_ for _ in ()).throw(ConnectionError("down"))
    )
    assert dispatcher.request("queued").action == "start_failed" and gpu.starts == 0
    monkeypatch.undo()
    assert status(store) == "queued"


def test_an_unknown_running_count_falls_back_to_the_queue(store, gpu, dispatcher):
    gpu.running = lambda: (_ for _ in ()).throw(LaunchError("403 PERMISSION_DENIED"))
    request_analysis(store, "vid1", UID)
    assert dispatcher.request("queued").action == "started"


# ---------- the worker loop ----------


def test_a_lingering_worker_takes_a_job_queued_just_after_it_went_idle(store, swim_video):
    add_video(store, swim_video, "vid2", uid="swimmer-2")
    request_analysis(store, "vid1", UID)
    w = Worker(store, FakeInference(swim_video), "linger")
    seen = {"n": 0}
    real = store.list_pending_videos

    def late_upload():
        seen["n"] += 1
        if seen["n"] == 3:  # the queue was empty once; now another video arrives
            request_analysis(store, "vid2", "swimmer-2")
        return real()

    store.list_pending_videos = late_upload
    assert w.run_forever(poll_s=0.01, drain=True, linger_s=5) == 2
    assert status(store) == status(store, "vid2") == "ready" and not w.failed


def test_a_draining_worker_rides_out_a_short_outage_and_gives_up_on_a_long_one(
    store, swim_video, monkeypatch
):
    request_analysis(store, "vid1", UID)
    real = store.list_pending_videos
    calls = {"n": 0}

    def flaky():
        calls["n"] += 1
        if calls["n"] <= 2:
            raise ConnectionError("firestore unavailable")
        return real()

    monkeypatch.setattr(store, "list_pending_videos", flaky)
    w = Worker(store, FakeInference(swim_video), "flaky")
    assert w.run_forever(poll_s=0.001, drain=True) == 1 and not w.failed
    assert status(store) == "ready"

    monkeypatch.setattr(
        store, "list_pending_videos", lambda: (_ for _ in ()).throw(ConnectionError("down"))
    )
    w = Worker(store, FakeInference(swim_video), "down")
    assert w.run_forever(poll_s=0.001, drain=True) == 0 and w.failed


def test_the_worker_process_ends_with_an_error_when_it_cannot_read_the_queue(
    store, monkeypatch, capsys
):
    for name in ("FIRESTORE_EMULATOR_HOST", "STORAGE_EMULATOR_HOST", "AQUATRACK_ADVICE_PROVIDER"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("AQUATRACK_ENV", "test")
    monkeypatch.setenv("AQUATRACK_POSE_SOURCE", "precomputed")
    monkeypatch.setattr(
        store, "list_pending_videos", lambda: (_ for _ in ()).throw(ConnectionError("down"))
    )
    assert worker_cli.main(["--drain", "--poll", "0.001"], store_factory=lambda: store) == 4
    assert "queue could not be read" in capsys.readouterr().err


def test_a_worker_asked_for_ai_advice_it_cannot_give_refuses_to_start(monkeypatch, capsys):
    monkeypatch.setenv("AQUATRACK_ENV", "test")
    monkeypatch.setenv("AQUATRACK_POSE_SOURCE", "precomputed")
    monkeypatch.setenv("AQUATRACK_ADVICE_PROVIDER", "openai")
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    assert worker_cli.main(["--check"], store_factory=lambda: pytest.fail("must not start")) == 2
    assert "OPENAI_API_KEY" in capsys.readouterr().err


# ---------- the Cloud Run launcher (FAKE HTTP session: no request leaves this machine) ----------


class FakeResponse:
    def __init__(self, status_code=200, body=None):
        self.status_code, self._body = status_code, body

    def json(self):
        if self._body is None:
            raise ValueError("no body")
        return self._body


class FakeSession:
    def __init__(self, *responses):
        self.responses, self.calls = list(responses), []

    def request(self, method, url, **kwargs):
        self.calls.append((method, url, kwargs))
        answer = self.responses.pop(0)
        if isinstance(answer, Exception):
            raise answer
        return answer


def test_the_cloud_run_launcher_runs_the_job_and_counts_unfinished_executions():
    session = FakeSession(
        FakeResponse(200, {"name": "operations/1", "metadata": {"name": "executions/gpu-abc"}}),
        FakeResponse(
            200,
            {
                "executions": [
                    {"name": "e3"},
                    {"name": "e2", "completionTime": "2026-11-28T10:00:00Z"},
                    {"name": "e1", "completionTime": "2026-11-28T09:00:00Z"},
                ]
            },
        ),
        FakeResponse(200, {}),
    )
    launcher = CloudRunJobLauncher("proj", "us-central1", "aquatrack-worker", session=session)
    assert launcher.start() == "executions/gpu-abc"
    assert launcher.running() == 1 and launcher.running() == 0
    base = "https://run.googleapis.com/v2/projects/proj/locations/us-central1/jobs/aquatrack-worker"
    method, url, kwargs = session.calls[0]
    # no overrides: the dispatcher cannot change what the job runs, only start it
    assert (method, url, kwargs["json"]) == ("POST", f"{base}:run", {})
    assert session.calls[1][:2] == ("GET", f"{base}/executions")


def test_the_cloud_run_launcher_reports_refusals_without_repeating_the_answer():
    refusal = {"error": {"status": "PERMISSION_DENIED", "message": "caller x lacks run.jobs.run"}}
    session = FakeSession(
        FakeResponse(403, refusal), ConnectionError("dns"), FakeResponse(200, None)
    )
    launcher = CloudRunJobLauncher("proj", "us-central1", "job", session=session)
    with pytest.raises(LaunchError) as e:
        launcher.start()
    assert "403 PERMISSION_DENIED" in str(e.value) and "caller" not in str(e.value)
    with pytest.raises(LaunchError):
        launcher.start()
    with pytest.raises(LaunchError):
        launcher.running()


# ---------- the sweep endpoint ----------


@pytest.fixture
def client(monkeypatch, store, gpu, dispatcher):
    def fake_verify(token: str) -> dict:
        if token == "good-token":
            return {"uid": UID}
        raise auth.InvalidIdTokenError("bad token")

    monkeypatch.setattr(firebase, "verify_token", fake_verify)
    for name in ("AQUATRACK_DISPATCH_OIDC_AUDIENCE", "AQUATRACK_DISPATCH_OIDC_EMAIL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("AQUATRACK_DISPATCH_TOKEN", TOKEN)
    main.app.dependency_overrides[main.get_runner] = lambda: JobRunner(
        store, None, embedded=False, dispatcher=dispatcher
    )
    yield TestClient(main.app)
    main.app.dependency_overrides.clear()


def test_uploading_through_the_api_starts_a_worker_and_the_sweep_recovers_a_lost_one(
    client, store, gpu, clock
):
    swimmer = {"Authorization": "Bearer good-token"}
    res = client.post("/videos/vid1/analyze", headers=swimmer)
    assert res.status_code == 202 and res.json()["started"] and gpu.starts == 1
    # asking again does not start another
    assert client.post("/videos/vid1/analyze", headers=swimmer).json()["started"] is False
    assert gpu.starts == 1
    # that worker never arrived; the scheduler's sweep asks again once it has had its time
    scheduler = {"Authorization": f"Bearer {TOKEN}"}
    assert client.post("/internal/dispatch/sweep", headers=scheduler).json() == {
        "action": "throttled",
        "waiting": 1,
        "failed": 0,
    }
    clock.forward(jobs.DISPATCH_WAIT_S)
    assert client.post("/internal/dispatch/sweep", headers=scheduler).json()["action"] == "started"
    assert gpu.starts == 2 and gpu.arrive() == 1 and status(store) == "ready"


@pytest.mark.parametrize(
    "headers",
    [
        {},
        {"Authorization": "Bearer good-token"},  # a signed-in swimmer is not the scheduler
        {"Authorization": "Bearer " + "x" * 40},
        {"Authorization": TOKEN},
        {"Authorization": "Bearer "},
        {"X-Token": TOKEN},
    ],
)
def test_nobody_else_can_reach_the_sweep(client, store, gpu, headers):
    request_analysis(store, "vid1", UID)
    res = client.post("/internal/dispatch/sweep", headers=headers)
    assert res.status_code == 404 and gpu.starts == 0


def test_the_sweep_does_not_exist_until_a_credential_is_configured(client, gpu, monkeypatch):
    monkeypatch.delenv("AQUATRACK_DISPATCH_TOKEN")
    res = client.post("/internal/dispatch/sweep", headers={"Authorization": "Bearer "})
    assert res.status_code == 404
    monkeypatch.setenv("AQUATRACK_DISPATCH_TOKEN", "short")  # too short to be a secret
    res = client.post("/internal/dispatch/sweep", headers={"Authorization": "Bearer short"})
    assert res.status_code == 404 and gpu.starts == 0


def test_a_google_signed_scheduler_token_is_accepted_only_for_the_named_account(monkeypatch):
    monkeypatch.delenv("AQUATRACK_DISPATCH_TOKEN", raising=False)
    monkeypatch.setenv("AQUATRACK_DISPATCH_OIDC_AUDIENCE", "https://api.example.test/sweep")
    monkeypatch.setenv("AQUATRACK_DISPATCH_OIDC_EMAIL", "sweeper@proj.iam.gserviceaccount.com")
    seen = []

    def verify(email, verified=True):
        def check(token, audience):
            seen.append((token, audience))
            if token == "forged":
                raise ValueError("bad signature")
            return {"email": email, "email_verified": verified}

        return check

    ours = "sweeper@proj.iam.gserviceaccount.com"
    assert dispatch.authorized("Bearer signed", verify(ours)) is True
    assert seen[-1] == ("signed", "https://api.example.test/sweep")
    assert (
        dispatch.authorized("Bearer signed", verify("other@proj.iam.gserviceaccount.com")) is False
    )
    assert dispatch.authorized("Bearer signed", verify(ours, verified=False)) is False
    assert dispatch.authorized("Bearer forged", verify(ours)) is False
    assert dispatch.authorized(None, verify(ours)) is False


# ---------- configuration ----------

LOCAL = {
    "AQUATRACK_ENV": "test",
    "AQUATRACK_WORKER": "external",
}
REAL = {
    "AQUATRACK_ENV": "production",
    "FIREBASE_PROJECT_ID": "aquatrack-live",
    "AQUATRACK_ALLOW_PRODUCTION_FIREBASE": "1",
    "AQUATRACK_WORKER": "external",
    "AQUATRACK_POSE_SOURCE": "local",
    "AQUATRACK_DISPATCH": "cloud_run",
    "AQUATRACK_GPU_JOB": "aquatrack-worker",
    "AQUATRACK_GPU_REGION": "us-central1",
    "AQUATRACK_DISPATCH_TOKEN": TOKEN,
    # two projects: Firebase in one, the GPU job in the other
    "AQUATRACK_GPU_PROJECT": "aquatrack-gpu",
    "FIREBASE_STORAGE_BUCKET": "aquatrack-live.firebasestorage.app",
}
NAMES = [
    *REAL,
    "FIREBASE_AUTH_EMULATOR_HOST",
    "FIRESTORE_EMULATOR_HOST",
    "STORAGE_EMULATOR_HOST",
    "GOOGLE_APPLICATION_CREDENTIALS",
    "AQUATRACK_WORKER_PROJECT",
    "AQUATRACK_WORKER_REGION",
    "AQUATRACK_WORKER_JOB",
    "AQUATRACK_DISPATCH_OIDC_AUDIENCE",
    "AQUATRACK_DISPATCH_OIDC_EMAIL",
    "AQUATRACK_ACCESS",
    "AQUATRACK_DEMO",
    "AQUATRACK_LLM_PROVIDER",
]


def configured(monkeypatch, env):
    for name in NAMES:
        monkeypatch.delenv(name, raising=False)
    for name, value in env.items():
        monkeypatch.setenv(name, value)


def test_dispatch_settings_are_checked(monkeypatch):
    configured(monkeypatch, REAL)
    assert config.validate("api") == []
    assert config.gpu_job() == ("aquatrack-gpu", "us-central1", "aquatrack-worker")
    launcher = dispatch.launcher_from_env()
    assert isinstance(launcher, CloudRunJobLauncher)
    # the job is addressed in the GPU project, never in the Firebase one
    assert launcher.path == "projects/aquatrack-gpu/locations/us-central1/jobs/aquatrack-worker"

    def complaint(**change):
        env = {k: v for k, v in (REAL | change).items() if v is not None}
        configured(monkeypatch, env)
        return " ".join(config.validate("api"))

    assert "AQUATRACK_GPU_JOB" in complaint(AQUATRACK_GPU_JOB=None)
    # production never assumes the GPU job sits in the Firebase project, or guesses a bucket
    assert "must name the Google Cloud project of the worker job" in complaint(
        AQUATRACK_GPU_PROJECT=None
    )
    # the neutral names say the same thing: the job may be a CPU job or a GPU job
    neutral = {
        "AQUATRACK_GPU_PROJECT": None,
        "AQUATRACK_GPU_REGION": None,
        "AQUATRACK_GPU_JOB": None,
        "AQUATRACK_WORKER_PROJECT": "aquatrack-gpu",
        "AQUATRACK_WORKER_REGION": "us-central1",
        "AQUATRACK_WORKER_JOB": "aquatrack-worker-cpu",
    }
    assert complaint(**neutral) == ""
    assert config.worker_job() == ("aquatrack-gpu", "us-central1", "aquatrack-worker-cpu")
    assert dispatch.launcher_from_env().path.endswith("/jobs/aquatrack-worker-cpu")
    assert "FIREBASE_STORAGE_BUCKET must name" in complaint(FIREBASE_STORAGE_BUCKET=None)
    assert "no service-account key" in complaint(GOOGLE_APPLICATION_CREDENTIALS="/keys/k.json")
    assert "no caller it can trust" in complaint(AQUATRACK_DISPATCH_TOKEN=None)
    assert "at least 32" in complaint(AQUATRACK_DISPATCH_TOKEN="short")
    assert "local development only" in complaint(AQUATRACK_DISPATCH="local")
    assert "must be 'off'" in complaint(AQUATRACK_DISPATCH="lambda")
    assert (
        complaint(
            AQUATRACK_DISPATCH_TOKEN=None,
            AQUATRACK_DISPATCH_OIDC_AUDIENCE="https://api.example.test",
            AQUATRACK_DISPATCH_OIDC_EMAIL="sweeper@proj.iam.gserviceaccount.com",
        )
        == ""
    )


def test_a_billed_launcher_can_never_be_configured_locally(monkeypatch):
    configured(monkeypatch, LOCAL | {"AQUATRACK_DISPATCH": "cloud_run"})
    assert "not allowed locally" in " ".join(config.validate("api"))
    configured(monkeypatch, LOCAL | {"AQUATRACK_DISPATCH": "local"})
    assert config.validate("api") == []
    assert isinstance(dispatch.launcher_from_env(), dispatch.LocalProcessLauncher)
    configured(monkeypatch, {"AQUATRACK_ENV": "test", "AQUATRACK_DISPATCH": "local"})
    assert "AQUATRACK_WORKER=external" in " ".join(config.validate("api"))
    configured(monkeypatch, {"AQUATRACK_ENV": "test"})
    assert dispatch.launcher_from_env() is None
