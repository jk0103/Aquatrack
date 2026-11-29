"""The prepared set-up script for the two-project integration (worker/phase9c.sh): what it
grants, to whom, and what it refuses. Read as text and run only as far as its own argument
checks: no cloud tool is called, and nothing here shows that a real grant works.
"""

import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPT = ROOT / "worker" / "phase9c.sh"
TEXT = SCRIPT.read_text()


def step(name: str) -> str:
    return re.split(rf"\n  {re.escape(name)}\)", TEXT, maxsplit=1)[1].split("\n    ;;", 1)[0]


def run(step_name: str, **env) -> subprocess.CompletedProcess:
    return subprocess.run(
        ["bash", str(SCRIPT), step_name],
        capture_output=True,
        text=True,
        env={"PATH": "/usr/bin:/bin"} | env,
    )


def test_it_parses_and_does_nothing_without_both_projects():
    assert subprocess.run(["bash", "-n", str(SCRIPT)]).returncode == 0
    assert run("check").returncode != 0
    assert "FIREBASE_PROJECT" in run("check", GPU_PROJECT="g").stderr
    same = run("check", GPU_PROJECT="one", FIREBASE_PROJECT="one")
    assert same.returncode == 2 and "two projects" in same.stdout
    demo = run("check", GPU_PROJECT="g", FIREBASE_PROJECT="aquatrack-demo-9fe87")
    assert demo.returncode == 2 and "never used here" in demo.stdout


def test_no_key_is_ever_created_or_read():
    assert "keys create" not in TEXT and "GOOGLE_APPLICATION_CREDENTIALS" not in TEXT
    assert "key.json" not in TEXT and ".json" not in TEXT
    # the secret's value is typed by the owner into gcloud: the script holds only its name
    secret = step("secret")
    assert "secrets create" in secret and "--data-file=-" in secret and "read -rs" in secret
    assert "OPENAI_API_KEY=" not in secret
    assert '--set-secrets "OPENAI_API_KEY=${SECRET}:latest"' in step("job")


def test_grants_are_the_narrow_ones_and_go_to_the_right_identity():
    for broad in ("roles/owner", "roles/editor", "roles/storage.admin", "roles/run.admin"):
        assert broad not in TEXT, broad
    access = step("firebase-access")
    # made in the Firebase project, to the GPU project's service accounts
    assert access.count("f projects add-iam-policy-binding") == 3
    assert access.count("roles/datastore.user") == 2
    assert access.count("roles/storage.objectUser") == 2 and "gs://${FIREBASE_BUCKET}" in access
    auth = [line for line in access.splitlines() if "firebaseauth.admin" in line]
    assert len(auth) == 1 and "${API_SA}" in auth[0]  # the worker never administers sign-ins
    job_access = step("job-access")
    # on the one job, not on the project; and never the right to change what it runs
    assert job_access.count('g run jobs add-iam-policy-binding "${JOB}"') == 2
    assert "roles/run.invoker" in job_access and "roles/run.viewer" in job_access
    assert "WithOverrides" not in TEXT and "roles/run.developer" not in TEXT
    assert "${SCHEDULER_SA}" not in access and "${SCHEDULER_SA}" not in job_access  # no role


def test_the_worker_job_is_bounded_and_pinned_to_an_image_digest():
    job = step("job")
    # the execution target: a CPU job by default, a GPU job by name; never both, never guessed
    assert 'TARGET="${TARGET:-cpu}"' in TEXT
    assert 'cpu) JOB="aquatrack-worker-cpu"; DEVICE="cpu";  RESOURCES="";' in TEXT
    # the first deployment's limits: a 90-minute task, one job inside it, 180 s of video
    assert 'TASK_TIMEOUT="90m"' in TEXT and "JOB_LIMIT_S=4800" in TEXT
    assert "TASK_BUDGET_S=5400" in TEXT and "MAX_VIDEO_SECONDS=180" in TEXT
    assert "MAX_VIDEO_FRAMES=5400" in TEXT
    for setting in (
        "AQUATRACK_JOB_TIMEOUT_S=${JOB_LIMIT_S}",
        "AQUATRACK_TASK_BUDGET_S=${TASK_BUDGET_S}",
        "AQUATRACK_MAX_VIDEO_SECONDS=${MAX_VIDEO_SECONDS}",
        "AQUATRACK_MAX_VIDEO_FRAMES=${MAX_VIDEO_FRAMES}",
    ):
        assert setting in job, setting
    assert 'gpu) JOB="aquatrack-worker-gpu"; DEVICE="cuda"; RESOURCES="${GPU_FLAGS}";' in TEXT
    assert 'GPU_FLAGS="--gpu 1 --gpu-type nvidia-l4 --no-gpu-zonal-redundancy"' in TEXT
    assert "AQUATRACK_POSE_DEVICE=${DEVICE}" in job and "${RESOURCES}" in job
    wrong = run("check", GPU_PROJECT="g", FIREBASE_PROJECT="f", TARGET="auto")
    assert wrong.returncode == 2 and "TARGET must be cpu or gpu" in wrong.stdout
    for bound in (
        "--cpu 4 --memory 16Gi",
        "--tasks 1 --parallelism 1 --max-retries 0",
        '--task-timeout "${TASK_TIMEOUT}"',
        '--service-account "${WORKER_SA}"',
    ):
        assert bound in job, bound
    assert 'TASK_TIMEOUT="45m"' in TEXT
    assert 'REGION="us-central1"' in TEXT
    assert "FIREBASE_PROJECT_ID=${FIREBASE_PROJECT}" in job  # the data's project, named outright
    assert "FIREBASE_STORAGE_BUCKET=${FIREBASE_BUCKET}" in job
    assert "--command" not in job and "--args" not in job  # the image's own entry point
    by_tag = run(
        "job", GPU_PROJECT="g", FIREBASE_PROJECT="f", FIREBASE_BUCKET="b", IMAGE="repo/worker:9b"
    )
    assert by_tag.returncode == 2 and "by digest" in by_tag.stdout


def test_federation_admits_one_vercel_project_in_production_only():
    federation = step("federation")
    assert 'SUBJECT="owner:${VERCEL_TEAM}:project:${VERCEL_PROJECT}:environment:production"' in (
        federation
    )
    assert "--attribute-condition \"assertion.sub == '${SUBJECT}'\"" in federation
    assert '--issuer-uri "https://oidc.vercel.com/${VERCEL_TEAM}"' in federation
    assert "roles/iam.workloadIdentityUser" in federation and "principalSet://" not in federation
    assert "/subject/${SUBJECT}" in federation  # one subject, not everything in the pool
    missing = run("federation", GPU_PROJECT="g", FIREBASE_PROJECT="f")
    assert missing.returncode == 2 and "VERCEL_TEAM" in missing.stdout


def test_the_scheduler_calls_the_sweep_with_a_signed_token_and_can_be_paused():
    scheduler = step("scheduler")
    assert '--uri "${API_URL%/}/internal/dispatch/sweep"' in scheduler
    assert '--oidc-service-account-email "${SCHEDULER_SA}"' in scheduler
    assert '--oidc-token-audience "${API_URL%/}"' in scheduler
    assert '"*/2 * * * *"' in scheduler and "--max-retry-attempts 0" in scheduler
    plain = run("scheduler", GPU_PROJECT="g", FIREBASE_PROJECT="f", API_URL="http://x.test")
    assert plain.returncode == 2 and "https" in plain.stdout
    assert "scheduler jobs pause" in step("pause") and "scheduler jobs resume" in step("resume")


def test_the_printed_settings_are_the_ones_the_api_checks(monkeypatch):
    from aquatrack.api import config, gcp

    printed = step("print-env").split("<<EOF\n", 1)[1].split("\nEOF", 1)[0]
    names = {line.split("=", 1)[0] for line in printed.splitlines()}
    assert set(gcp.FEDERATION_SETTINGS) <= names
    assert "KEY" not in " ".join(names) and "TOKEN" not in " ".join(names)  # no secret
    values = {
        "${APP_ENV}": "production",
        "${MAX_VIDEO_SECONDS}": "180",
        "${FIREBASE_PROJECT}": "aquatrack-live",
        "${FIREBASE_BUCKET}": "aquatrack-live.firebasestorage.app",
        "${GPU_PROJECT}": "aquatrack-gpu",
        "${REGION}": "us-central1",
        "${JOB}": "aquatrack-worker-cpu",
        "${API_URL%/}": "https://api.example.test",
        "${SCHEDULER_SA}": "aquatrack-scheduler@aquatrack-gpu.iam.gserviceaccount.com",
        "$(project_number)": "437130896295",
        "${POOL}": "vercel",
        "${PROVIDER}": "vercel",
        "${API_SA}": "aquatrack-api@aquatrack-gpu.iam.gserviceaccount.com",
    }
    for name in list(names) + [
        "FIREBASE_AUTH_EMULATOR_HOST",
        "FIRESTORE_EMULATOR_HOST",
        "STORAGE_EMULATOR_HOST",
        "GOOGLE_APPLICATION_CREDENTIALS",
        "AQUATRACK_DISPATCH_TOKEN",
        "AQUATRACK_ACCESS",
        "AQUATRACK_DEMO",
        "AQUATRACK_POSE_SOURCE",
        "AQUATRACK_LLM_PROVIDER",
    ]:
        monkeypatch.delenv(name, raising=False)
    for line in printed.splitlines():
        name, value = line.split("=", 1)
        for placeholder, real in values.items():
            value = value.replace(placeholder, real)
        assert "$" not in value, line
        monkeypatch.setenv(name, value)
    assert config.validate("api") == []  # exactly the settings a production API accepts
    assert config.worker_job() == ("aquatrack-gpu", "us-central1", "aquatrack-worker-cpu")


def test_the_job_limits_fit_inside_each_other():
    """A job must be able to end by itself, with its error, before the platform ends the
    task; and the worker must be able to claim at least one job inside its budget."""
    from aquatrack.api import jobs

    def number(name):
        return int(re.search(rf"^{name}=(\d+)$", TEXT, flags=re.M).group(1))

    job_limit, budget = number("JOB_LIMIT_S"), number("TASK_BUDGET_S")
    assert job_limit + jobs.AFTER_JOB_S <= budget == 90 * 60
    # at the one measured CPU speed the largest allowed video still fits, with a margin
    assert number("MAX_VIDEO_FRAMES") / 1.44 < job_limit * 0.8
