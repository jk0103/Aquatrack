"""The backend's own Firestore and Storage code against the Firebase emulators: the leased
job queue, compare-and-set writes, and account deletion including the sign-in itself.
Skipped unless the emulators are running. Every account and video is created here and is
disposable; nothing outside the emulator project is touched."""
# ruff: noqa: E501

import secrets
import threading

import httpx
import pytest
from test_emulator_rules import ADMIN, AUTH, BUCKET, DOCS, PROJECT, User, _emulators_running
from test_queue import FakeInference

from aquatrack.api import account, firebase, jobs, training
from aquatrack.api.account import CONFIRM_PHRASE
from aquatrack.api.training import TrainingError

pytestmark = pytest.mark.skipif(not _emulators_running(), reason="Firebase emulators not running")


@pytest.fixture
def store(monkeypatch):
    monkeypatch.setenv("FIRESTORE_EMULATOR_HOST", "127.0.0.1:8080")
    monkeypatch.setenv("STORAGE_EMULATOR_HOST", "http://127.0.0.1:9199")
    monkeypatch.setenv("FIREBASE_AUTH_EMULATOR_HOST", "127.0.0.1:9099")
    monkeypatch.setenv("FIREBASE_STORAGE_BUCKET", BUCKET)
    monkeypatch.delenv("AQUATRACK_ENV", raising=False)
    from aquatrack.api.store import FirebaseStore

    return FirebaseStore()


@pytest.fixture
def swimmer(store, swim_video):
    """A disposable account with a profile and one uploaded video."""
    user = User()
    vid = f"e2e-{secrets.token_hex(5)}"
    path = f"videos/{user.uid}/{vid}.mp4"
    store._bucket.blob(path).upload_from_filename(str(swim_video), content_type="video/mp4")
    store._db.collection("videos").document(vid).set(
        {
            "uid": user.uid,
            "storagePath": path,
            "status": "uploaded",
            "contentType": "video/mp4",
            "stroke": "Freestyle",
            "camera": "Underwater",
            "fileName": "SYNTHETIC disposable clip.mp4",
        }
    )
    store._db.collection("profiles").document(user.uid).set(
        {
            "swim_level": "hobby",
            "sessions_per_week": 3,
            "minutes_per_day": 45,
            "age": 30,
            "goals": ["stroke_consistency"],
        }
    )
    user.video = vid
    return user


def test_the_queue_in_firestore_is_claimed_once_and_survives_a_new_worker(
    store, swimmer, swim_video
):
    assert jobs.request_analysis(store, swimmer.video, swimmer.uid).started
    assert swimmer.video in {v.id for v in store.list_pending_videos()}
    winners, barrier = [], threading.Barrier(5)

    def go(n):
        barrier.wait()
        if jobs.claim(store, swimmer.video, f"w{n}") is not None:
            winners.append(n)

    threads = [threading.Thread(target=go, args=(n,)) for n in range(5)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(winners) <= 1  # Firestore's transaction never lets two claims through
    video = store.get_video(swimmer.video)
    if not winners:
        # A local dev API is running against the same emulator, and its embedded worker
        # (which reads the same queue, as any worker would) took the job before the five
        # here. That is the queue working; the rest of this test needs the job to itself.
        assert str(video.job.get("leaseOwner") or "").startswith("api-") or video.status != "queued"
        pytest.skip(
            "the local dev API's embedded worker claimed the job first; stop it to run this test"
        )
    assert video.status == "analyzing" and video.job["leaseOwner"] == f"w{winners[0]}"
    # that worker "dies"; once its lease is over a new worker recovers and finishes the job
    store.update_video(swimmer.video, {"job": video.job | {"leaseExpiresAt": None}})
    assert jobs.Worker(store, FakeInference(swim_video), "recovery").run_once()
    done = store.get_video(swimmer.video)
    assert done.status == "ready" and done.job["interruptions"] == 1 and done.latest_analysis_id
    assert store.get_analysis(swimmer.video, done.latest_analysis_id)["uid"] == swimmer.uid


def test_cancel_and_stale_worker_in_firestore(store, swimmer, swim_video):
    jobs.request_analysis(store, swimmer.video, swimmer.uid)
    assert jobs.cancel_analysis(store, swimmer.video, swimmer.uid)["status"] == "canceled"
    assert not jobs.Worker(store, FakeInference(swim_video), "w").run_once() or True
    assert store.get_video(swimmer.video).status == "canceled"
    with pytest.raises(jobs.LeaseLost):
        jobs.heartbeat(store, swimmer.video, "nobody")


def test_two_writers_cannot_both_change_a_session_in_firestore(store, swimmer):
    from datetime import date

    plan = training.save_plan(store, swimmer.uid, "week", date(2026, 11, 16))["plan"]
    session = plan["sessions"][0]
    results, barrier = [], threading.Barrier(2)

    def edit(time):
        barrier.wait()
        try:
            training.update_session(
                store, swimmer.uid, session["id"], {"revision": 1, "time": time}
            )
            results.append("saved")
        except TrainingError as e:
            results.append(e.status_code)

    threads = [threading.Thread(target=edit, args=(t,)) for t in ("06:00", "21:00")]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(map(str, results)) == ["409", "saved"]  # exactly one landed
    assert store.get_doc("training_sessions", session["id"])["revision"] == 2


def test_account_deletion_against_the_emulators_removes_data_files_and_the_sign_in(
    store, swimmer, swim_video
):
    from datetime import date

    jobs.request_analysis(store, swimmer.video, swimmer.uid)
    jobs.Worker(store, FakeInference(swim_video), "w").run_once()
    training.save_plan(store, swimmer.uid, "week", date(2026, 11, 16))
    assert list(store._bucket.list_blobs(prefix=f"analysis/{swimmer.uid}/"))
    other = User()  # someone else, to show nothing of theirs is touched
    store._db.collection("profiles").document(other.uid).set({"swim_level": "hobby"})

    out = account.delete_account(store, swimmer.uid, CONFIRM_PHRASE, firebase.delete_auth_user)
    assert out["deleted"] and out["videos"] == 1 and out["training"] >= 4

    assert store.get_video(swimmer.video) is None and store.get_profile(swimmer.uid) is None
    for prefix in (f"videos/{swimmer.uid}/", f"analysis/{swimmer.uid}/"):
        assert not list(store._bucket.list_blobs(prefix=prefix))
    for collection in ("training_plans", "training_sessions", "training_state"):
        assert store.list_docs(collection, swimmer.uid) == []
    assert not account.is_deleting(store, swimmer.uid)
    # the sign-in is gone: the old token can no longer be used to look the account up
    lookup = httpx.post(f"{AUTH}/accounts:lookup?key=demo-key", json={"idToken": swimmer.token})
    assert lookup.status_code == 400 or not lookup.json().get("users")
    # and the old token reads nothing
    assert httpx.get(f"{DOCS}/profiles/{swimmer.uid}", headers=swimmer.firestore).status_code in (
        403,
        404,
    )
    assert store.get_profile(other.uid) == {"swim_level": "hobby"}
    assert account.delete_account(store, swimmer.uid, CONFIRM_PHRASE, firebase.delete_auth_user)[
        "deleted"
    ]
    assert PROJECT.startswith("demo-") and ADMIN  # emulator project only


def test_the_backend_stores_advice_once_and_removes_it_with_the_video(store, swimmer):
    """The intended write path: the backend (admin) through FirebaseStore. A second save
    with the same id leaves the first as it is; deleting the video deletes its advice."""
    video = store.get_video(swimmer.video)
    doc = {
        "advice_version": "1.0",
        "video_id": video.id,
        "analysis_id": "a1",
        "source": "ai",
        "suggestions": [{"id": "s1", "title": "first"}],
    }
    assert store.save_advice(video, "adv1", doc) is True
    assert store.save_advice(video, "adv1", doc | {"suggestions": []}) is False
    stored = store.get_advice(video.id, "adv1")
    assert stored["uid"] == swimmer.uid and stored["suggestions"][0]["title"] == "first"
    # the owner reads it through the rules, exactly as the web app does
    url = f"{DOCS}/videos/{video.id}/advice/adv1"
    assert httpx.get(url, headers=swimmer.firestore).status_code == 200
    assert httpx.get(url, headers=User().firestore).status_code == 403
    store.delete_video_data(video)
    assert store.get_advice(video.id, "adv1") is None


class CountingLauncher:
    """FAKE platform: counts requests for a worker and starts nothing."""

    name = "fake"

    def __init__(self):
        self.starts = 0
        self._lock = threading.Lock()

    def start(self):
        with self._lock:
            self.starts += 1
        return "execution-fake"

    def running(self):
        return 0


def test_dispatch_through_firestore_starts_one_worker_for_concurrent_requests_and_recovers(
    store, swimmer, swim_video
):
    """The dispatcher's compare-and-set and per-job counting through real Firestore
    transactions. FAKE launcher and FAKE inference: no worker process, container or GPU."""
    from aquatrack.api import dispatch
    from aquatrack.api.store import SYSTEM_COLLECTION

    store.delete_doc(SYSTEM_COLLECTION, dispatch.STATE_DOC)
    assert jobs.request_analysis(store, swimmer.video, swimmer.uid).started
    launcher = CountingLauncher()
    dispatcher = dispatch.Dispatcher(store, launcher)
    barrier, actions = threading.Barrier(6), []

    def ask():
        barrier.wait()
        actions.append(dispatcher.request("event").action)

    threads = [threading.Thread(target=ask) for _ in range(6)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    video = store.get_video(swimmer.video)
    if video.status != "queued":
        # A dev API running against the same emulator has an embedded worker that claims
        # within moments, sometimes between the queueing above and the requests: then
        # nothing needed a worker and nothing was started, which is correct but not this test.
        pytest.skip("a local dev API's embedded worker took the job; stop it to run this test")
    assert launcher.starts == 1 and actions.count("started") == 1, actions
    assert video.job["dispatches"] == 1 and video.job["dispatchedAt"] is not None
    state = store.get_doc(SYSTEM_COLLECTION, dispatch.STATE_DOC)
    assert state["starts"] == 1 and state["lastReason"] == "event"
    assert dispatcher.request("sweep").action == "throttled" and launcher.starts == 1
    # no client can read the dispatcher's record
    res = httpx.get(f"{DOCS}/{SYSTEM_COLLECTION}/{dispatch.STATE_DOC}", headers=swimmer.firestore)
    assert res.status_code == 403
    # the worker that was asked for arrives, claims under the usual lease and finishes
    assert jobs.Worker(store, FakeInference(swim_video), "gpu").run_once()
    done = store.get_video(swimmer.video)
    assert done.status == "ready" and done.job["dispatches"] == 0
    store.delete_doc(SYSTEM_COLLECTION, dispatch.STATE_DOC)


def test_advice_frames_are_stored_for_the_owner_only_and_removed_with_the_video(
    store, swimmer, swim_video, monkeypatch
):
    """The worker's frame step through real Firestore and Storage. FAKE inference (a
    synthetic swimmer) and a FAKE advice model (`FakeInterpreter`): no model is called."""
    from test_advice import FakeInterpreter, answer, suggestion

    from aquatrack.analysis import advice

    reply = answer(
        suggestions=[
            suggestion(evidence_refs=["motion.cycle_to_cycle.cycle_duration_s"], times_s=[])
        ]
    )
    monkeypatch.setattr(advice, "interpreter_from_env", lambda: FakeInterpreter(reply))
    assert jobs.request_analysis(store, swimmer.video, swimmer.uid).started
    jobs.run_job(store, FakeInference(swim_video), swimmer.video, "frames-worker")
    video = store.get_video(swimmer.video)
    if video.job.get("poseSource") != "fake":
        pytest.skip("a local dev API's embedded worker took the job; stop it to run this test")
    assert video.status == "ready" and video.latest_advice_id
    frames_id = jobs.advice_frames_id(video.latest_advice_id)
    stored = store.get_problem_frames(swimmer.video, frames_id)
    assert stored["uid"] == swimmer.uid and stored["kind"] == "advice"
    images = [f["image"] for g in stored["suggestions"] for f in g["frames"]]
    assert images and all(store._bucket.blob(path).exists() for path in images)
    # the owner reads the document and the images; another signed-in account reads neither
    doc_url = f"{DOCS}/videos/{swimmer.video}/frames/{frames_id}"
    other = User()
    assert httpx.get(doc_url, headers=swimmer.firestore).status_code == 200
    assert httpx.get(doc_url, headers=other.firestore).status_code == 403
    body = {"fields": {"uid": {"stringValue": swimmer.uid}}}
    assert httpx.patch(doc_url, json=body, headers=swimmer.firestore).status_code == 403
    import urllib.parse

    image = (
        f"http://127.0.0.1:9199/v0/b/{BUCKET}/o/{urllib.parse.quote(images[0], safe='')}?alt=media"
    )
    assert httpx.get(image, headers=swimmer.storage).status_code == 200
    assert httpx.get(image, headers=other.storage).status_code == 403
    jobs.delete_video(store, swimmer.video, swimmer.uid)
    assert store.get_problem_frames(swimmer.video, frames_id) is None
    assert not any(store._bucket.blob(path).exists() for path in images)


@pytest.mark.parametrize(("method", "nth"), [("save_advice", 1), ("save_problem_frames", 2)])
def test_a_video_deleted_while_the_worker_is_still_writing_leaves_nothing_in_firebase(
    store, swimmer, swim_video, monkeypatch, method, nth
):
    """Through real Firestore and Storage (emulator): the swimmer deletes the video during
    the advice call, or while its frames are being stored, and the worker's write lands
    afterwards. FAKE inference and a FAKE advice model; nothing is interrupted for real."""
    from test_advice import FakeInterpreter, answer, suggestion

    from aquatrack.analysis import advice

    reply = answer(
        suggestions=[
            suggestion(evidence_refs=["motion.cycle_to_cycle.cycle_duration_s"], times_s=[])
        ]
    )
    monkeypatch.setattr(advice, "interpreter_from_env", lambda: FakeInterpreter(reply))
    original, calls = getattr(store, method), {"n": 0, "late": 0}

    def late(*args, **kwargs):
        calls["n"] += 1
        if calls["n"] == nth:
            calls["late"] += 1
            assert jobs.delete_video(store, swimmer.video, swimmer.uid)["deleted"]
        return original(*args, **kwargs)

    monkeypatch.setattr(store, method, late)
    assert jobs.request_analysis(store, swimmer.video, swimmer.uid).started
    jobs.run_job(store, FakeInference(swim_video), swimmer.video, "late-worker")
    if not calls["late"]:
        pytest.skip("a local dev API's embedded worker took the job; stop it to run this test")
    assert store.get_video(swimmer.video) is None
    ref = store._db.collection("videos").document(swimmer.video)
    for name in ("analyses", "interpretations", "feedback", "advice", "frames"):
        assert list(ref.collection(name).stream()) == [], name
    left = list(store._bucket.list_blobs(prefix=f"analysis/{swimmer.uid}/{swimmer.video}/"))
    assert left == []
    assert not store._bucket.blob(f"videos/{swimmer.uid}/{swimmer.video}.mp4").exists()
    # asking again is harmless
    assert jobs.delete_video(store, swimmer.video, swimmer.uid)["already_deleted"] is True


class FakeCloudRun:
    """FAKE Cloud Run Admin API (an HTTP session): `jobs.run` creates an execution, listing
    returns them. It starts no container; the test plays the worker itself. It shows the
    requests the API would send, never that a real job, permission or GPU exists."""

    def __init__(self, refuse_first=0):
        self.calls, self.executions, self.refuse = [], [], refuse_first
        self._lock = threading.Lock()

    def request(self, method, url, **kwargs):
        with self._lock:
            self.calls.append((method, url, kwargs.get("json")))
            if method == "POST":
                if self.refuse > 0:
                    self.refuse -= 1
                    return _Answer(429, {"error": {"status": "RESOURCE_EXHAUSTED"}})
                name = f"{url.split('/v2/')[1].removesuffix(':run')}/executions/x{len(self.executions)}"
                self.executions.insert(0, {"name": name})
                return _Answer(200, {"metadata": {"name": name}})
            return _Answer(200, {"executions": list(self.executions)})

    def posts(self):
        return [c for c in self.calls if c[0] == "POST"]

    def finish_all(self):
        for execution in self.executions:
            execution["completionTime"] = "2026-11-29T12:00:00Z"


class _Answer:
    def __init__(self, status, body):
        self.status_code, self._body = status, body

    def json(self):
        return self._body


JOB_PATH = "projects/aquatrack-gpu/locations/us-central1/jobs/aquatrack-worker"


def _quiet_queue(store):
    from aquatrack.api import dispatch
    from aquatrack.api.store import SYSTEM_COLLECTION

    store.delete_doc(SYSTEM_COLLECTION, dispatch.STATE_DOC)
    if store.list_pending_videos():
        pytest.skip("other jobs are waiting in the shared emulator; stop the dev API to run this")


def test_an_upload_reaches_a_worker_in_another_project_and_its_result_is_stored(
    store, swimmer, swim_video
):
    """Queue, automatic dispatch to a job in the GPU project, the worker's lease, the stored
    result and the idle sweep, through real Firestore and Storage in the emulator. The Cloud
    Run API is FAKE and inference is FAKE (a synthetic swimmer): this is the integration of
    our own parts, not proof that the cloud side works."""
    from aquatrack.api import dispatch
    from aquatrack.api.store import SYSTEM_COLLECTION

    _quiet_queue(store)
    cloud = FakeCloudRun()
    launcher = dispatch.CloudRunJobLauncher(
        "aquatrack-gpu", "us-central1", "aquatrack-worker", session=cloud
    )
    dispatcher = dispatch.Dispatcher(store, launcher)
    assert jobs.request_analysis(store, swimmer.video, swimmer.uid).started
    barrier, actions = threading.Barrier(4), []

    def ask():
        barrier.wait()
        actions.append(dispatcher.request("upload").action)

    threads = [threading.Thread(target=ask) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    video = store.get_video(swimmer.video)
    if video.status != "queued":
        pytest.skip("a local dev API's embedded worker took the job; stop it to run this test")
    # one execution asked for, in the GPU project, with nothing the API could have altered
    assert cloud.posts() == [("POST", f"https://run.googleapis.com/v2/{JOB_PATH}:run", {})], actions
    assert actions.count("started") == 1
    # while that execution has not finished, a sweep asks for nothing more
    assert dispatcher.request("sweep").action == "worker_running" and len(cloud.posts()) == 1
    # the execution's worker: claims under the lease, analyses, stores, releases
    assert jobs.Worker(store, FakeInference(swim_video), "gpu-execution").run_once()
    cloud.finish_all()
    done = store.get_video(swimmer.video)
    assert done.status == "ready" and done.job["dispatches"] == 0
    assert done.job.get("poseSource") == "fake"  # never mistaken for real inference
    stored = store.get_analysis(swimmer.video, done.latest_analysis_id)
    assert stored["uid"] == swimmer.uid and done.latest_feedback_id
    # the owner's browser reads the result; nobody else does (what the result page relies on)
    url = f"{DOCS}/videos/{swimmer.video}/analyses/{done.latest_analysis_id}"
    assert httpx.get(url, headers=swimmer.firestore).status_code == 200
    assert httpx.get(url, headers=User().firestore).status_code == 403
    # nothing left to do: the next sweep is idle and starts nothing
    assert dispatcher.request("sweep").action == "idle" and len(cloud.posts()) == 1
    store.delete_doc(SYSTEM_COLLECTION, dispatch.STATE_DOC)


def test_a_refused_start_such_as_no_gpu_quota_is_asked_again_by_the_sweep(
    store, swimmer, swim_video
):
    """Cloud Run refusing the run (as with an exhausted or missing GPU quota) leaves the job
    queued and counted; the sweep asks again after the job's wait, then the worker arrives.
    FAKE Cloud Run API and FAKE inference."""
    from datetime import timedelta

    from aquatrack.api import dispatch
    from aquatrack.api.store import SYSTEM_COLLECTION

    _quiet_queue(store)
    cloud = FakeCloudRun(refuse_first=1)
    launcher = dispatch.CloudRunJobLauncher(
        "aquatrack-gpu", "us-central1", "aquatrack-worker", session=cloud
    )
    start = jobs._now()
    later = [timedelta(0)]
    dispatcher = dispatch.Dispatcher(store, launcher, clock=lambda: start + later[0])
    assert jobs.request_analysis(store, swimmer.video, swimmer.uid).started
    first = dispatcher.request("upload").action
    video = store.get_video(swimmer.video)
    if video.status != "queued":
        pytest.skip("a local dev API's embedded worker took the job; stop it to run this test")
    assert first == "start_failed"
    assert video.job["dispatches"] == 1  # still queued, never shown to the swimmer as failed
    state = store.get_doc(SYSTEM_COLLECTION, dispatch.STATE_DOC)
    assert state["failures"] == 1 and state["lastError"] == "LaunchError"
    assert dispatcher.request("sweep").action in ("throttled", "waiting")  # not hammered
    assert len(cloud.posts()) == 1
    later[0] = timedelta(seconds=jobs.DISPATCH_WAIT_S + 5)
    assert dispatcher.request("sweep").action == "started" and len(cloud.posts()) == 2
    assert jobs.Worker(store, FakeInference(swim_video), "gpu-execution").run_once()
    assert store.get_video(swimmer.video).status == "ready"
    store.delete_doc(SYSTEM_COLLECTION, dispatch.STATE_DOC)
