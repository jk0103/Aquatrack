"""Starting a worker when there is work, and starting one again when that did not help.

The queue is still the video documents (aquatrack.api.jobs). Nothing here claims, runs or
finishes a job: this module only decides whether to ask the platform for one more run of
the worker (`python -m aquatrack.worker --drain`), which then claims jobs under the usual
lease. Asking twice is harmless (a second worker finds nothing to claim, or takes the next
job), but each run costs a GPU start, so requests are deduplicated, spaced and bounded.

`Dispatcher.request()` is called from two places:

  - right after a job is queued (`JobRunner.submit`), so analysis starts without waiting;
  - from the sweep (`POST /internal/dispatch/sweep`, on a schedule), which is what recovers
    everything else: a start request that failed, a worker that never came up, a worker that
    died mid-job (its lease runs out), a job queued just as the last worker was leaving.

Rules, in order:

  1. No job waiting for a worker: nothing to do.
  2. The platform reports a worker running (or, where it cannot say, some job is held under
     a live lease): that worker drains the queue. Nothing is started and nothing is counted.
  3. A worker was asked for moments ago: wait for it (`boot_grace_s`).
  4. A job that has been asked for `jobs.MAX_DISPATCHES` times without any worker taking it
     is failed (`no_worker`), so it neither waits for ever nor keeps starting GPUs.
  5. Otherwise the jobs that are due are counted (one transaction each), the right to start
     is taken with a compare-and-set on one small document, and one worker is requested.

Two requests arriving together can therefore start at most one worker, and a deployment
whose worker cannot start stops asking after a bounded number of tries per job.

Launchers: `CloudRunJobLauncher` (the production path: one execution of a Cloud Run job),
`LocalProcessLauncher` (development: a worker process on this machine, against the
emulators) and fakes in the tests. A test with a fake launcher shows the decisions above,
never that a GPU runtime works.
"""

import hmac
import logging
import os
import subprocess
import sys
from dataclasses import asdict, dataclass
from datetime import datetime
from typing import Any, Protocol

from aquatrack.api import config, jobs
from aquatrack.api.store import SYSTEM_COLLECTION, Store

log = logging.getLogger("aquatrack.dispatch")

STATE_DOC = "dispatch"
# How long a worker that was just requested gets to start and claim before another may be
# requested (image pull, model load, GPU check). The same wait is the first step of a job's
# own back-off (jobs.DISPATCH_WAIT_S).
BOOT_GRACE_S = float(os.environ.get("AQUATRACK_DISPATCH_BOOT_GRACE_S", str(jobs.DISPATCH_WAIT_S)))
# Where the platform says outright that no worker is running, the earlier request is known
# to have come to nothing; this short gap only covers the moment before a new run is listed.
MIN_RESTART_S = float(os.environ.get("AQUATRACK_DISPATCH_MIN_RESTART_S", "45"))
MAX_WORKERS = int(os.environ.get("AQUATRACK_DISPATCH_MAX_WORKERS", "1"))


class LaunchError(Exception):
    """The platform refused or could not be reached. The message never holds a credential."""


class Launcher(Protocol):
    name: str

    def start(self) -> str:
        """Ask for one worker run. Returns the platform's name for it. Raises LaunchError."""

    def running(self) -> int | None:
        """How many worker runs have not finished, or None when the platform cannot say."""


@dataclass
class Outcome:
    """What one request decided. Counts and names only: safe to log and to return."""

    # off | idle | worker_running | worker_active | throttled | waiting | started |
    # start_failed
    action: str
    waiting: int = 0  # jobs that need a worker
    failed: int = 0  # jobs failed here because no worker ever took them
    reason: str = ""
    execution: str = ""

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


class Dispatcher:
    def __init__(
        self,
        store: Store,
        launcher: Launcher | None,
        max_workers: int = MAX_WORKERS,
        boot_grace_s: float = BOOT_GRACE_S,
        min_restart_s: float = MIN_RESTART_S,
        clock=None,
    ):
        self.store = store
        self.launcher = launcher
        self.max_workers = max(1, max_workers)
        self.boot_grace_s = boot_grace_s
        self.min_restart_s = min_restart_s
        self._clock = clock or jobs._now

    @property
    def enabled(self) -> bool:
        return self.launcher is not None

    def request(self, reason: str = "") -> Outcome:
        """Start a worker if one is needed. Never raises: a failure is logged and reported
        in the outcome, and the jobs stay queued for the next sweep."""
        if self.launcher is None:
            return Outcome("off", reason=reason)
        try:
            outcome = self._decide(reason)
        except Exception as e:  # Firestore unreachable, say: the sweep comes round again
            log.error("dispatch could not be decided (%s): %s", reason, type(e).__name__)
            return Outcome("start_failed", reason=reason)
        if outcome.action not in ("idle", "worker_running", "worker_active"):
            log.info("dispatch %s", outcome.to_dict())
        return outcome

    def _decide(self, reason: str) -> Outcome:
        now = self._clock()
        pending = self.store.list_pending_videos()
        needy = [v for v in pending if jobs.needs_worker(v, now)]
        if not needy:
            return Outcome("idle", reason=reason)
        out = Outcome("waiting", waiting=len(needy), reason=reason)

        running = self._running()
        if running is not None and running >= self.max_workers:
            out.action = "worker_running"
            return out
        if running is None and len(needy) < len(pending):
            # The platform cannot say, but a job is held under a live lease: that worker is
            # alive and takes the next job when it is done.
            out.action = "worker_active"
            return out

        state = self.store.get_doc(SYSTEM_COLLECTION, STATE_DOC) or {}
        gap = self.min_restart_s if running == 0 else self.boot_grace_s
        if jobs._age_seconds(state.get("lastStartAt"), now) < gap:
            out.action = "throttled"
            return out

        # Nobody is coming for these. Give up on the ones that have had every chance.
        for video in needy:
            if jobs.fail_unserved(self.store, video.id, now):
                out.failed += 1
        due = [
            v
            for v in needy
            if jobs.dispatch_due(v, now)
            and int(v.job.get("dispatches", 0) or 0) < jobs.MAX_DISPATCHES
        ]
        out.waiting = len(needy) - out.failed
        if not due:
            return out  # every job is inside its own back-off: "waiting"

        # The right to start: one writer wins, the other sees a fresh lastStartAt next time.
        revision = int(state.get("revision", 0) or 0)
        claimed = {
            "revision": revision + 1,
            "lastStartAt": now,
            "lastReason": reason,
            "starts": int(state.get("starts", 0) or 0) + 1,
            "failures": int(state.get("failures", 0) or 0),
            "lastError": state.get("lastError") or "",
        }
        if not self.store.swap_doc(SYSTEM_COLLECTION, STATE_DOC, revision or None, claimed):
            out.action = "throttled"
            return out
        if not any([jobs.mark_dispatched(self.store, v.id, now) for v in due]):
            return out  # taken or re-counted in the meantime

        try:
            out.execution = self.launcher.start()
            out.action = "started"
            failures, error = 0, ""
        except Exception as e:
            # Counted against the jobs above, so a platform that keeps refusing ends in
            # `no_worker` rather than in an endless loop.
            out.action = "start_failed"
            failures, error = claimed["failures"] + 1, type(e).__name__
            log.error("worker start failed (%s): %s", self.launcher.name, e)
        if failures != claimed["failures"] or error != claimed["lastError"]:
            self.store.swap_doc(
                SYSTEM_COLLECTION,
                STATE_DOC,
                claimed["revision"],
                claimed
                | {"revision": claimed["revision"] + 1, "failures": failures, "lastError": error},
            )
        return out

    def _running(self) -> int | None:
        try:
            return self.launcher.running()
        except Exception as e:
            log.warning("running workers unknown (%s): %s", self.launcher.name, type(e).__name__)
            return None


# --- Launchers ---------------------------------------------------------------------------


class LocalProcessLauncher:
    """Development only: the worker as a separate process on this machine, started on demand
    and gone when the queue is empty, exactly as the cloud job behaves. It inherits this
    process's environment (emulator hosts, pose source, device)."""

    name = "local"

    def __init__(self, args: tuple[str, ...] = ("--drain", "--linger", "5")):
        self.args = args
        self._children: list[subprocess.Popen] = []

    def start(self) -> str:
        try:
            child = subprocess.Popen(  # noqa: S603 - fixed argv, no shell
                [sys.executable, "-m", "aquatrack.worker", *self.args],
                env=os.environ | {"AQUATRACK_WORKER": "external"},
                stdin=subprocess.DEVNULL,
            )
        except OSError as e:
            raise LaunchError(f"the worker process could not be started: {type(e).__name__}") from e
        self._children.append(child)
        return f"pid-{child.pid}"

    def running(self) -> int:
        self._children = [c for c in self._children if c.poll() is None]
        return len(self._children)


class CloudRunJobLauncher:
    """One execution of a Cloud Run job through the Admin API (run.googleapis.com/v2).

    The job itself (image, GPU, service account, timeout, no retries) is created once by the
    owner; this only runs it and lists its executions. It needs `run.jobs.run` and
    `run.executions.list` on that one job and nothing else. Credentials are the process's
    own (api/gcp.py): federated on Vercel, Google's default elsewhere. No key is read or
    handled here.
    """

    name = "cloud_run"
    API = "https://run.googleapis.com/v2"
    SCOPES = ("https://www.googleapis.com/auth/cloud-platform",)

    def __init__(self, project: str, region: str, job: str, session=None, timeout_s: float = 15):
        self.path = f"projects/{project}/locations/{region}/jobs/{job}"
        self.timeout_s = timeout_s
        self._session = session

    def _http(self):
        if self._session is None:
            import google.auth
            from google.auth.transport.requests import AuthorizedSession

            from aquatrack.api import gcp

            # The API's own credential: federated on Vercel, the default one elsewhere. The
            # job may be in another project than Firebase's; the path above names it.
            credentials = gcp.credentials()
            if credentials is None:
                credentials, _ = google.auth.default(scopes=self.SCOPES)
            self._session = AuthorizedSession(credentials)
        return self._session

    def _call(self, method: str, url: str, **kwargs) -> dict:
        try:
            res = self._http().request(method, url, timeout=self.timeout_s, **kwargs)
        except Exception as e:
            raise LaunchError(f"Cloud Run could not be reached: {type(e).__name__}") from e
        if res.status_code >= 300:
            # Google's error status only ("PERMISSION_DENIED", "RESOURCE_EXHAUSTED"): the
            # body can name resources and is not logged.
            status = ""
            try:
                status = str(res.json().get("error", {}).get("status", ""))
            except Exception:
                pass
            raise LaunchError(f"Cloud Run answered {res.status_code} {status}".strip())
        try:
            return res.json()
        except Exception as e:
            raise LaunchError("Cloud Run's answer could not be read") from e

    def start(self) -> str:
        body = self._call("POST", f"{self.API}/{self.path}:run", json={})
        meta = body.get("metadata") or {}
        return str(meta.get("name") or body.get("name") or "")

    def running(self) -> int:
        body = self._call("GET", f"{self.API}/{self.path}/executions", params={"pageSize": 20})
        # Newest first. An execution without a completion time has not finished.
        return sum(1 for e in body.get("executions") or [] if not e.get("completionTime"))


def launcher_from_env() -> Launcher | None:
    """The launcher named by AQUATRACK_DISPATCH (see config.dispatch_mode), or None for off.
    Raises ValueError for a setting that config.validate() would also report."""
    mode = config.dispatch_mode()
    if mode == "off":
        return None
    if mode == "local":
        if config.is_real_project():
            raise ValueError("AQUATRACK_DISPATCH=local is for local development only.")
        return LocalProcessLauncher()
    if mode == "cloud_run":
        project, region, job = config.gpu_job()
        if not (project and region and job):
            raise ValueError(
                "AQUATRACK_DISPATCH=cloud_run needs AQUATRACK_WORKER_JOB and "
                "AQUATRACK_WORKER_REGION."
            )
        return CloudRunJobLauncher(project, region, job)
    raise ValueError("AQUATRACK_DISPATCH must be off, local or cloud_run.")


# --- Who may call the sweep --------------------------------------------------------------


def sweep_configured() -> bool:
    return bool(os.environ.get("AQUATRACK_DISPATCH_TOKEN") or _oidc_settings())


def _oidc_settings() -> tuple[str, str] | None:
    audience = os.environ.get("AQUATRACK_DISPATCH_OIDC_AUDIENCE", "").strip()
    email = os.environ.get("AQUATRACK_DISPATCH_OIDC_EMAIL", "").strip()
    return (audience, email) if audience and email else None


def authorized(authorization: str | None, verify=None, now: datetime | None = None) -> bool:
    """Whether a sweep request comes from the scheduler. Two ways, either or both:

    - a shared secret, `Authorization: Bearer <AQUATRACK_DISPATCH_TOKEN>` (at least 32
      characters; compared in constant time);
    - a Google-signed identity token (Cloud Scheduler's OIDC option) whose audience is
      AQUATRACK_DISPATCH_OIDC_AUDIENCE and whose verified e-mail is the scheduler's service
      account, AQUATRACK_DISPATCH_OIDC_EMAIL.

    With neither configured nobody is authorized."""
    if not authorization or not authorization.startswith("Bearer "):
        return False
    presented = authorization[len("Bearer ") :].strip()
    if not presented:
        return False
    secret = os.environ.get("AQUATRACK_DISPATCH_TOKEN", "")
    if len(secret) >= 32 and hmac.compare_digest(presented.encode(), secret.encode()):
        return True
    oidc = _oidc_settings()
    if oidc is None:
        return False
    audience, email = oidc
    try:
        claims = (verify or _verify_google_token)(presented, audience)
    except Exception:
        return False
    return bool(
        claims.get("email_verified") is True
        and hmac.compare_digest(str(claims.get("email", "")), email)
    )


def _verify_google_token(token: str, audience: str) -> dict:
    from google.auth.transport import requests as transport
    from google.oauth2 import id_token

    return id_token.verify_oauth2_token(token, transport.Request(), audience=audience)
