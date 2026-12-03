"""Analysis jobs: request, claim, run, record.

States on the video document:
  uploaded -> queued -> analyzing -> ready | failed | canceled
`failed` and `canceled` can be queued again (up to MAX_ATTEMPTS failures); `ready` only with
an explicit rerun.

The queue is the video documents themselves. A request writes `status: queued` in a
transaction, so the job exists durably before anything runs. A worker (a thread inside the
API in development, or `python -m aquatrack.worker` as its own process) claims a job in a
transaction that gives it a lease, renews the lease while it works, and may only store
results while it still holds the lease. If a worker dies, its lease runs out and another
worker (or the same one after a restart) claims the job again; after MAX_INTERRUPTIONS such
recoveries the job fails with a readable reason instead of looping. The analysis id is fixed
when the job is queued, so a job that runs twice writes the same documents twice.

This is a Firestore-leased queue: enough for one or a few workers and no extra
infrastructure. It polls, so it is not meant for high volume. See docs/ANALYSIS_JOBS.md.
"""

import logging
import os
import shutil
import tempfile
import threading
import time
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from aquatrack.analysis import advice as advice_engine
from aquatrack.analysis import advice_frames, comparison, motion_profile
from aquatrack.analysis.comparison import Session
from aquatrack.analysis.explain import Explainer, explain_feedback, explainer_from_env
from aquatrack.analysis.feedback import build_feedback, feedback_id
from aquatrack.analysis.interpretation import PriorSession, SwimmerContext, interpret
from aquatrack.analysis.metrics.cycles import analyze_strokes
from aquatrack.analysis.pipeline import analyze
from aquatrack.analysis.pose.sources import PoseSource, PoseSourceError
from aquatrack.analysis.problem_frames import extract as extract_problem_frames
from aquatrack.analysis.processing import process as clean_pose
from aquatrack.analysis.video import read_video_info, video_identity
from aquatrack.api.store import Store, VideoRecord, artifact_path
from aquatrack.contracts import (
    Advice,
    AnalysisResult,
    Feedback,
    Interpretation,
    JobError,
    RawPose,
)
from aquatrack.contracts import AnalysisJobStatus as Status

log = logging.getLogger("aquatrack.jobs")

# How many times one video may be analysed before it has to be uploaded again. Development
# with precomputed pose files often needs more tries (a video fails until its pose file has
# been added), so the limit can be raised with AQUATRACK_MAX_ATTEMPTS.
MAX_ATTEMPTS = int(os.environ.get("AQUATRACK_MAX_ATTEMPTS", "3"))
STALE_AFTER_S = 600
MAX_VIDEO_BYTES = 500 * 1024 * 1024  # same limit as storage.rules
# A worker must renew its lease within this time or the job may be claimed again.
LEASE_S = int(os.environ.get("AQUATRACK_JOB_LEASE_S", "120"))
# The longest one run may take before it is stopped and recorded as timed out.
JOB_TIMEOUT_S = int(os.environ.get("AQUATRACK_JOB_TIMEOUT_S", "3600"))
# What a worker still does after a job is marked ready (advice, its frames), with slack.
AFTER_JOB_S = float(os.environ.get("AQUATRACK_AFTER_JOB_S", "300"))
# How many times a job may be recovered from a dead worker before it is failed.
MAX_INTERRUPTIONS = 2
# Jobs one swimmer may have queued or running at once.
# Starting a worker for a job (aquatrack.api.dispatch). A job that still has no worker after
# this many requests for one is failed instead of waiting for ever; the wait before each new
# request doubles from DISPATCH_WAIT_S up to DISPATCH_MAX_WAIT_S.
MAX_DISPATCHES = int(os.environ.get("AQUATRACK_MAX_DISPATCHES", "4"))
DISPATCH_WAIT_S = float(os.environ.get("AQUATRACK_DISPATCH_WAIT_S", "150"))
DISPATCH_MAX_WAIT_S = float(os.environ.get("AQUATRACK_DISPATCH_MAX_WAIT_S", "900"))
MAX_ACTIVE_JOBS = int(os.environ.get("AQUATRACK_MAX_ACTIVE_JOBS", "2"))
# How often a running inference reports progress and looks for a reason to stop.
PROGRESS_EVERY_S = float(os.environ.get("AQUATRACK_PROGRESS_EVERY_S", "5"))
# Limits checked on the file itself, never on what the upload record claims.
MAX_VIDEO_SECONDS = float(os.environ.get("AQUATRACK_MAX_VIDEO_SECONDS", "180"))
MIN_VIDEO_SECONDS = 2.0
MAX_VIDEO_FRAMES = int(os.environ.get("AQUATRACK_MAX_VIDEO_FRAMES", "9000"))
MAX_VIDEO_SIDE_PX = 4096
# Where a job's working files go. They are removed when the job ends; whatever a killed
# worker left behind is removed when the next one starts (`clean_work_dirs`).
WORK_PREFIX = "aquatrack-job-"
# Stop a job whose process has grown past this (0 = no check). A container that is killed
# for memory loses the job without a reason; this fails it with one first.
MAX_RSS_MB = int(os.environ.get("AQUATRACK_WORKER_MAX_RSS_MB", "0"))


class JobRequestError(Exception):
    def __init__(self, status_code: int, detail: str):
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


@dataclass
class JobRequest:
    status: str
    started: bool  # True when this request queued a new run
    attempts: int


def _now() -> datetime:
    return datetime.now(UTC)


def _age_seconds(value: Any, now: datetime) -> float:
    """Seconds since a stored timestamp; a missing one counts as very old."""
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value)
        except ValueError:
            return float("inf")
    if not isinstance(value, datetime):
        return float("inf")
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return (now - value).total_seconds()


def _lease_expired(job: dict, now: datetime) -> bool:
    return _age_seconds(job.get("leaseExpiresAt"), now) >= 0  # missing counts as expired


def request_analysis(
    store: Store, video_id: str, uid: str, rerun: bool = False, now: datetime | None = None
) -> JobRequest:
    """Queue analysis for the caller's own video. Safe to call twice: a second request
    while one is queued or running returns that job instead of starting another."""
    now = now or _now()
    active = sum(
        v.id != video_id and v.status in (Status.QUEUED, Status.ANALYZING)
        for v in store.list_videos(uid)
    )

    def decide(video: VideoRecord | None):
        # Someone else's video looks exactly like a missing one.
        if video is None or video.uid != uid:
            raise JobRequestError(404, "Video not found.")
        if not video.storage_path.startswith(f"videos/{uid}/"):
            raise JobRequestError(422, "This upload record is not valid.")
        if video.content_type and not video.content_type.startswith("video/"):
            raise JobRequestError(422, "This upload is not a video.")
        if video.size_bytes > MAX_VIDEO_BYTES:
            raise JobRequestError(422, "This video is too large to analyse.")
        if video.duration_seconds > MAX_VIDEO_SECONDS:
            # Refused here, before a worker is started for it. The length is the browser's
            # own measurement; the worker measures the file again before any inference
            # (check_video_limits), so a wrong or missing value cannot get a long video in.
            raise JobRequestError(422, too_long_message())

        attempts = int(video.job.get("attempts", 0) or 0)
        status = video.status
        if status == Status.DELETING:
            raise JobRequestError(409, "This video is being deleted.")
        if status in (Status.QUEUED, Status.ANALYZING):
            # A queued job waits for a worker and a running one is protected by its lease;
            # both are recovered by the queue itself. Asking again only starts over when
            # the job is old AND nobody holds a lease on it (no worker is running at all).
            marker = video.job.get("startedAt") or video.job.get("queuedAt")
            if _age_seconds(marker, now) < STALE_AFTER_S or not _lease_expired(video.job, now):
                return None, JobRequest(status=status, started=False, attempts=attempts)
            status = Status.FAILED
        if status == Status.READY and not rerun:
            return None, JobRequest(status=status, started=False, attempts=attempts)
        if status == Status.READY:
            attempts = 0
        if status == Status.FAILED and attempts >= MAX_ATTEMPTS:
            raise JobRequestError(
                409, "This video has already been tried the maximum number of times."
            )
        if active >= MAX_ACTIVE_JOBS:
            raise JobRequestError(
                429, "You already have videos being analysed. Wait for one to finish."
            )
        attempts += 1
        job = {
            "attempts": attempts,
            # Fixed now, so a job that is recovered and run again writes the same analysis.
            "analysisId": f"{now:%Y%m%dT%H%M%S}-{attempts:02d}",
            "leaseOwner": None,
            "leaseExpiresAt": None,
            "heartbeatAt": None,
            "interruptions": 0,
            "cancelRequested": False,
            "progress": None,
            "queuedAt": now,
            "dispatches": 0,
            "dispatchedAt": None,
            "startedAt": None,
            "finishedAt": None,
            "poseSource": None,
            "errorCode": None,
            "errorMessage": None,
            "retryable": None,
        }
        updates = {"status": Status.QUEUED.value, "job": job}
        return updates, JobRequest(status=Status.QUEUED.value, started=True, attempts=attempts)

    return store.transact(video_id, decide)


class LeaseLost(Exception):
    """Another worker owns the job now, or it is no longer running. Store nothing."""


class Cancelled(Exception):
    """The swimmer cancelled the job."""


class TimedOut(Exception):
    """The run went past JOB_TIMEOUT_S."""


class OutOfMemory(Exception):
    """The worker process grew past AQUATRACK_WORKER_MAX_RSS_MB."""


def work_root() -> Path:
    return Path(os.environ.get("AQUATRACK_TMP_DIR") or tempfile.gettempdir())


def clean_work_dirs(older_than_s: float = 0.0) -> int:
    """Remove working folders left by a worker that was killed mid-job. They can hold a
    swimmer's video, so they must not outlive the job. Call it when a worker starts, with
    an age so that a job running in another process on the same machine is left alone."""
    removed = 0
    now = time.time()
    for folder in work_root().glob(f"{WORK_PREFIX}*"):
        try:
            if folder.is_dir() and now - folder.stat().st_mtime >= older_than_s:
                shutil.rmtree(folder, ignore_errors=True)
                removed += 1
        except OSError:
            continue
    return removed


def rss_mb() -> float:
    """Peak memory of this process in MB (0 where the platform cannot say)."""
    try:
        import resource
        import sys

        peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        return peak / (1024 * 1024 if sys.platform == "darwin" else 1024)
    except Exception:
        return 0.0


def claim(
    store: Store, video_id: str, worker_id: str, now: datetime | None = None
) -> VideoRecord | None:
    """Take one job, atomically. Returns the claimed record, or None if it is not there to
    take (already running under a live lease, finished, cancelled, deleted). Two workers
    can never both get it: the claim is one transaction on the video document."""
    now = now or _now()

    def decide(video: VideoRecord | None):
        if video is None:
            return None, None
        job = dict(video.job)
        if video.status == Status.QUEUED:
            if job.get("cancelRequested"):
                return {"status": Status.CANCELED.value, "job": _closed(job, now)}, None
        elif video.status == Status.ANALYZING and _lease_expired(job, now):
            # The worker that had it stopped renewing: recover the job, a limited number
            # of times, so a video that kills its worker cannot loop for ever.
            job["interruptions"] = int(job.get("interruptions", 0) or 0) + 1
            if job.get("cancelRequested"):
                return {"status": Status.CANCELED.value, "job": _closed(job, now)}, None
            if job["interruptions"] > MAX_INTERRUPTIONS:
                attempts = int(job.get("attempts", 1) or 1)
                job = _closed(job, now) | {
                    "errorCode": "worker_interrupted",
                    "errorMessage": "The analysis was interrupted more than once.",
                    "retryable": attempts < MAX_ATTEMPTS,
                }
                return {"status": Status.FAILED.value, "job": job}, None
        else:
            return None, None
        job |= {
            "leaseOwner": worker_id,
            "leaseExpiresAt": now + timedelta(seconds=LEASE_S),
            "heartbeatAt": now,
            "startedAt": now,
            "progress": {"stage": "starting", "at": now},
            # A worker came: the count of requests for one starts again, so a later crash
            # is bounded by `interruptions` and asks for a new worker at once.
            "dispatches": 0,
            "dispatchedAt": None,
        }
        return {"status": Status.ANALYZING.value, "job": job}, True

    if not store.transact(video_id, decide):
        return None
    return store.get_video(video_id)


def needs_worker(video: VideoRecord, now: datetime) -> bool:
    """Whether this job is waiting for a worker that nobody is known to be providing:
    queued, or running under a lease that ran out (its worker died)."""
    if video.status == Status.QUEUED:
        return True
    return video.status == Status.ANALYZING and _lease_expired(video.job, now)


def dispatch_wait_s(dispatches: int) -> float:
    """How long to give the worker asked for by request number `dispatches` before asking
    again: DISPATCH_WAIT_S, doubling, capped."""
    return min(DISPATCH_WAIT_S * 2 ** max(dispatches - 1, 0), DISPATCH_MAX_WAIT_S)


def dispatch_due(video: VideoRecord, now: datetime) -> bool:
    """Whether a worker may be asked for now: never asked, or the last one had its time."""
    count = int(video.job.get("dispatches", 0) or 0)
    if count == 0:
        return True
    return _age_seconds(video.job.get("dispatchedAt"), now) >= dispatch_wait_s(count)


def mark_dispatched(store: Store, video_id: str, now: datetime | None = None) -> bool:
    """Record, atomically, that a worker is being asked for on behalf of this job. False if
    the job no longer needs one, was asked for too recently, or has used up its requests:
    two dispatchers looking at the same job can therefore not both count it."""
    now = now or _now()

    def decide(video: VideoRecord | None):
        if video is None or not needs_worker(video, now) or not dispatch_due(video, now):
            return None, False
        count = int(video.job.get("dispatches", 0) or 0)
        if count >= MAX_DISPATCHES:
            return None, False
        return {"job": video.job | {"dispatches": count + 1, "dispatchedAt": now}}, True

    return bool(store.transact(video_id, decide))


def fail_unserved(store: Store, video_id: str, now: datetime | None = None) -> bool:
    """Fail a job for which a worker was asked MAX_DISPATCHES times and none ever took it,
    once the last one has had its time. Without this a job whose worker cannot start (a
    broken image, no GPU quota, a wrong setting) would stay queued for ever and every sweep
    would start another worker. The swimmer may ask again within the usual attempts."""
    now = now or _now()

    def decide(video: VideoRecord | None):
        if video is None or not needs_worker(video, now) or not dispatch_due(video, now):
            return None, False
        if int(video.job.get("dispatches", 0) or 0) < MAX_DISPATCHES:
            return None, False
        attempts = int(video.job.get("attempts", 1) or 1)
        job = _closed(video.job, now) | {
            "progress": None,
            "errorCode": "no_worker",
            "errorMessage": "The analysis service could not be started. Please try again later.",
            "retryable": attempts < MAX_ATTEMPTS,
        }
        return {"status": Status.FAILED.value, "job": job}, True

    done = bool(store.transact(video_id, decide))
    if done:
        log.warning("analysis failed video=%s code=no_worker", video_id)
    return done


def _closed(job: dict, now: datetime) -> dict:
    return job | {"finishedAt": now, "leaseOwner": None, "leaseExpiresAt": None}


def claim_next(store: Store, worker_id: str, now: datetime | None = None) -> VideoRecord | None:
    """The oldest job that can be taken, claimed. None when there is nothing to do."""
    now = now or _now()
    pending = sorted(
        store.list_pending_videos(), key=lambda v: _age_seconds(v.job.get("queuedAt"), now)
    )
    for video in reversed(pending):  # oldest first
        claimed = claim(store, video.id, worker_id, now)
        if claimed is not None:
            return claimed
    return None


def heartbeat(
    store: Store,
    video_id: str,
    worker_id: str,
    stage: str = "",
    now: datetime | None = None,
    detail: dict | None = None,
) -> None:
    """Renew the lease and report progress. Raises if this worker must stop: the lease was
    lost, the swimmer cancelled, the run took too long, or the video is being deleted."""
    now = now or _now()

    def decide(video: VideoRecord | None):
        if (
            video is None
            or video.status != Status.ANALYZING
            or video.job.get("leaseOwner") != worker_id
        ):
            return None, "lost"
        if video.job.get("cancelRequested"):
            return None, "cancelled"
        if _age_seconds(video.job.get("startedAt"), now) > JOB_TIMEOUT_S:
            return None, "timeout"
        job = video.job | {
            "leaseExpiresAt": now + timedelta(seconds=LEASE_S),
            "heartbeatAt": now,
        }
        if stage:
            job["progress"] = {"stage": stage, "at": now, **(detail or {})}
        return {"job": job}, "ok"

    outcome = store.transact(video_id, decide)
    if outcome == "cancelled":
        raise Cancelled
    if outcome == "timeout":
        raise TimedOut
    if outcome != "ok":
        raise LeaseLost


def _finish(store: Store, video_id: str, worker_id: str, status: Status, fields: dict) -> bool:
    """Close the job, but only if this worker still holds it. A worker that lost its lease
    while it was busy can therefore never overwrite what the new owner is doing."""

    def decide(video: VideoRecord | None):
        if (
            video is None
            or video.status != Status.ANALYZING
            or video.job.get("leaseOwner") != worker_id
        ):
            return None, False
        job = _closed(video.job, _now()) | fields.get("job", {})
        rest = {k: v for k, v in fields.items() if k != "job"}
        return {"status": status.value, "job": job, **rest}, True

    return bool(store.transact(video_id, decide))


def _fail(store: Store, video: VideoRecord, worker_id: str, error: JobError) -> None:
    attempts = int(video.job.get("attempts", 1) or 1)
    job = {
        "errorCode": error.code,
        "errorMessage": error.message,
        "retryable": bool(error.retryable and attempts < MAX_ATTEMPTS),
    }
    if _finish(store, video.id, worker_id, Status.FAILED, {"job": job}):
        log.warning("analysis failed video=%s code=%s attempt=%s", video.id, error.code, attempts)


class _KeepAlive:
    """Renews the lease on a timer while a long step (pose inference) runs, and remembers
    why the worker has to stop. The step itself is not interrupted: the stop is acted on at
    the next checkpoint, and nothing is stored after a lost lease in any case."""

    def __init__(self, store: Store, video_id: str, worker_id: str, every_s: float | None):
        self.store, self.video_id, self.worker_id = store, video_id, worker_id
        self.every_s = every_s
        self.stop_reason: Exception | None = None
        self._done = threading.Event()
        self._thread: threading.Thread | None = None

    def __enter__(self):
        if self.every_s:
            self._thread = threading.Thread(target=self._run, daemon=True)
            self._thread.start()
        return self

    def __exit__(self, *exc):
        self._done.set()
        if self._thread:
            self._thread.join(timeout=5)

    def _run(self):
        while not self._done.wait(self.every_s):
            try:
                heartbeat(self.store, self.video_id, self.worker_id)
            except (LeaseLost, Cancelled, TimedOut) as e:
                self.stop_reason = e
                return
            except Exception:  # a failed renewal is retried; the lease has slack for it
                log.warning("heartbeat failed video=%s", self.video_id)

    def checkpoint(self, stage: str, detail: dict | None = None) -> None:
        if self.stop_reason is not None:
            raise self.stop_reason
        heartbeat(self.store, self.video_id, self.worker_id, stage, detail=detail)
        self._last_beat = time.monotonic()

    def on_frame(self, done: int, total: int) -> None:
        """Called by the pose source after every frame. This is what lets a long inference
        be cancelled, time out, or stop when its video is deleted, within seconds rather
        than at the end; it also reports how far the run has got. Firestore is only
        written every few seconds, not per frame."""
        if self.stop_reason is not None:
            raise self.stop_reason
        if MAX_RSS_MB and done % 25 == 0 and rss_mb() > MAX_RSS_MB:
            raise OutOfMemory
        if time.monotonic() - getattr(self, "_last_beat", 0.0) >= PROGRESS_EVERY_S:
            self.checkpoint("pose", {"done": done, "total": total})


def too_long_message() -> str:
    return (
        f"This video is too long. Upload a clip of up to {MAX_VIDEO_SECONDS:.0f} seconds "
        f"({MAX_VIDEO_SECONDS / 60:.0f} minutes). Nothing was cut off or analysed."
    )


def check_video_limits(path: Path) -> JobError | None:
    """Limits on the file as it really is. The upload record's size and type come from the
    browser and are not trusted for this."""
    if path.stat().st_size > MAX_VIDEO_BYTES:
        return JobError(
            retryable=False, code="video_too_large", message="This video is too large to analyse."
        )
    try:
        info = read_video_info(path)
    except Exception:
        return JobError(
            retryable=False,
            code="video_unreadable",
            message="This file could not be read as a video.",
        )
    if info.frame_count <= 0 or info.fps <= 0 or info.width <= 0 or info.height <= 0:
        return JobError(
            retryable=False,
            code="video_unreadable",
            message="This file could not be read as a video.",
        )
    if max(info.width, info.height) > MAX_VIDEO_SIDE_PX:
        return JobError(
            retryable=False,
            code="video_resolution",
            message="This video's resolution is too high to analyse.",
        )
    if info.duration_s > MAX_VIDEO_SECONDS:
        return JobError(retryable=False, code="video_too_long", message=too_long_message())
    if info.frame_count > MAX_VIDEO_FRAMES:
        # Every frame is analysed (none is skipped to make a video fit), so a clip filmed at
        # a high frame rate can be within the time limit and still too much work.
        return JobError(
            retryable=False,
            code="video_too_many_frames",
            message=(
                f"This video has too many frames to analyse ({info.frame_count}; the limit is "
                f"{MAX_VIDEO_FRAMES}). Upload a shorter clip, or one filmed at a lower frame rate."
            ),
        )
    if info.duration_s < MIN_VIDEO_SECONDS:
        return JobError(
            retryable=False,
            code="video_too_short",
            message="This video is too short to analyse. Film at least a few stroke cycles.",
        )
    return None


def run_job(
    store: Store,
    source: PoseSource,
    video_id: str,
    worker_id: str = "inline",
    keep_alive_s: float | None = None,
) -> None:
    """Claim one job and run it to `ready`, `failed` or `canceled`. Never raises: every
    failure is recorded on the video with a reason the swimmer can read (no file paths, no
    internals). Does nothing if the job is not there to claim."""
    video = claim(store, video_id, worker_id)
    if video is None:
        return
    process(store, source, video, worker_id, keep_alive_s)


def process(
    store: Store,
    source: PoseSource,
    video: VideoRecord,
    worker_id: str,
    keep_alive_s: float | None = None,
) -> None:
    """Run a job this worker has already claimed."""
    video_id = video.id
    analysis_id = str(video.job.get("analysisId") or f"{_now():%Y%m%dT%H%M%S}-01")
    try:
        with tempfile.TemporaryDirectory(prefix=WORK_PREFIX, dir=work_root()) as tmp:
            with _KeepAlive(store, video_id, worker_id, keep_alive_s) as alive:
                work = Path(tmp)
                local = work / f"video{Path(video.storage_path).suffix}"
                store.transact(
                    video_id,
                    lambda v: (
                        ({"job": v.job | {"poseSource": source.name}}, None)
                        if v is not None and v.job.get("leaseOwner") == worker_id
                        else (None, None)
                    ),
                )
                alive.checkpoint("downloading")
                try:
                    store.download_video(video.storage_path, local)
                except Exception:
                    log.exception("download failed video=%s", video_id)
                    return _fail(
                        store,
                        video,
                        worker_id,
                        JobError(
                            code="video_unavailable",
                            message="The uploaded video could not be loaded.",
                            retryable=True,
                        ),
                    )
                alive.checkpoint("checking")
                problem = check_video_limits(local)
                if problem is not None:
                    return _fail(store, video, worker_id, problem)
                try:
                    identity = video_identity(local)
                except ValueError:
                    return _fail(
                        store,
                        video,
                        worker_id,
                        JobError(
                            code="video_unreadable",
                            message="This file could not be read as a video.",
                            retryable=False,
                        ),
                    )
                alive.checkpoint("pose")
                try:
                    if getattr(source, "supports_progress", False):
                        raw = source.get_raw_pose(
                            local, identity, video_id, progress=alive.on_frame
                        )
                    else:
                        raw = source.get_raw_pose(local, identity, video_id)
                except PoseSourceError as e:
                    return _fail(
                        store,
                        video,
                        worker_id,
                        JobError(code=e.code, message=e.message, retryable=e.retryable),
                    )
                alive.checkpoint("measuring")
                result, processed = analyze(
                    raw, video_id, video.session, identity, video_path=local
                )

                # Last check before anything is stored: still ours, not cancelled, not deleted.
                alive.checkpoint("saving")
                raw_path = raw.save(work / "raw_pose.npz")
                processed_path = processed.save(work / "processed_pose.npz")
                try:
                    store.save_analysis(
                        video,
                        analysis_id,
                        result.to_firestore(),
                        {"raw_pose.npz": raw_path, "processed_pose.npz": processed_path},
                    )
                except Exception:
                    # Part of the result may have been written (one pose file, say). Pose data
                    # is private: do not leave a piece of it behind for a failed job.
                    _discard(store, video, analysis_id)
                    raise
            rate = next((m.value for m in result.measurements if m.key == "stroke_rate"), None)
            done = _finish(
                store,
                video_id,
                worker_id,
                Status.READY,
                {
                    "job": {"progress": None},
                    "latestAnalysisId": analysis_id,
                    "sha256": identity.sha256,
                    "analysisSummary": {
                        "schemaVersion": result.schema_version,
                        "grade": result.quality.grade.value,
                        "validPosePct": result.quality.valid_pose_pct,
                        # the share within the swim window (engine 0.3.0); lists show this
                        "swimValidPosePct": result.quality.swim_valid_pose_pct,
                        "strokeMeasurable": result.stroke.measurable,
                        "cyclesPerMin": rate,  # the same number the result page shows
                        "strokeCount": result.stroke.stroke_count,
                        "cycleCount": result.stroke.counted_cycles,
                        "metricsReliable": result.coverage.metrics_reliable,
                        "metricsLimited": result.coverage.metrics_limited,
                    },
                },
            )
            if not done:
                # Deleted, cancelled or taken over between the save and here: what was just
                # written must not be left behind for a video that is going away.
                current = store.get_video(video_id)
                if current is None or current.status == Status.DELETING:
                    store.delete_video_data(current or video)
                elif current.status == Status.ANALYZING and current.job.get("cancelRequested"):
                    _discard(store, video, analysis_id)
                    _cancel_now(store, video_id)
                elif current.status == Status.CANCELED:
                    _discard(store, video, analysis_id)
                # Otherwise another worker holds the job now and will write the same analysis id.
                log.info("analysis result not recorded, job no longer ours video=%s", video_id)
                return
            log.info("analysis ready video=%s grade=%s", video_id, result.quality.grade.value)
            try:
                _after_ready(store, video_id, analysis_id, raw, result, local, work)
            except VideoGone:
                log.info("analysis finished for a video deleted meanwhile video=%s", video_id)
    except LeaseLost:
        log.info("analysis stopped, lease lost video=%s", video_id)
    except Cancelled:
        _cancel_now(store, video_id)
        log.info("analysis cancelled video=%s", video_id)
    except OutOfMemory:
        _fail(
            store,
            video,
            worker_id,
            JobError(
                code="worker_memory",
                message="This video needs more memory than the analysis service has.",
                retryable=False,
            ),
        )
    except TimedOut:
        _fail(
            store,
            video,
            worker_id,
            JobError(
                code="timeout",
                message="Analysing this video took too long and was stopped.",
                retryable=True,
            ),
        )
    except Exception:
        log.exception("analysis crashed video=%s", video_id)
        _fail(
            store,
            video,
            worker_id,
            JobError(
                code="internal_error",
                message="Something went wrong while analysing this video.",
                retryable=True,
            ),
        )


def _discard(store: Store, video: VideoRecord, analysis_id: str) -> None:
    """Best-effort removal of one analysis that must not be kept. Never raises."""
    try:
        store.discard_analysis(video, analysis_id)
    except Exception:
        log.warning("could not discard a partial analysis video=%s", video.id)


def _cancel_now(store: Store, video_id: str) -> None:
    def decide(video: VideoRecord | None):
        if video is None or video.status not in (Status.QUEUED, Status.ANALYZING):
            return None, None
        job = _closed(video.job, _now()) | {"progress": None}
        # A cancelled run does not use up one of the swimmer's attempts.
        job["attempts"] = max(0, int(job.get("attempts", 1) or 1) - 1)
        return {"status": Status.CANCELED.value, "job": job}, None

    store.transact(video_id, decide)


def cancel_analysis(store: Store, video_id: str, uid: str, now: datetime | None = None) -> dict:
    """Cancel the caller's own queued or running analysis. A queued job, or a running one
    whose worker has gone, is cancelled at once; a job a worker is busy with is flagged and
    the worker stops at its next checkpoint, storing nothing."""
    now = now or _now()

    def decide(video: VideoRecord | None):
        if video is None or video.uid != uid:
            raise JobRequestError(404, "Video not found.")
        if video.status not in (Status.QUEUED, Status.ANALYZING):
            raise JobRequestError(409, "This video is not being analysed.")
        if video.status == Status.ANALYZING and not _lease_expired(video.job, now):
            return {"job": video.job | {"cancelRequested": True}}, "requested"
        return None, "now"

    outcome = store.transact(video_id, decide)
    if outcome == "now":
        _cancel_now(store, video_id)
    current = store.get_video(video_id)
    return {"id": video_id, "status": current.status if current else "canceled"}


def interpret_video(
    store: Store, video: VideoRecord, analysis_id: str, explainer: Explainer | None = None
) -> Interpretation | None:
    """Interpret one stored analysis of the swimmer's own video and save the result as a new
    document. Uses only what is already stored: no video, no pose data, no model. Earlier
    swims of the same swimmer are compared when they are compatible. Returns None when the
    analysis document is missing or cannot be read."""
    stored = store.get_analysis(video.id, analysis_id)
    if stored is None or stored.get("uid") != video.uid:
        return None
    try:
        result = AnalysisResult.model_validate(stored)
    except ValueError:
        log.warning("analysis not readable for interpretation video=%s", video.id)
        return None
    history = []
    for other in store.list_videos(video.uid):
        if other.id == video.id or other.uid != video.uid or not other.latest_analysis_id:
            continue
        if other.status != Status.READY or not (other.created_at < video.created_at):
            continue  # only finished swims uploaded before this one count as "earlier"
        earlier = store.get_analysis(other.id, other.latest_analysis_id)
        if earlier is None or earlier.get("uid") != video.uid:
            continue
        try:
            history.append(
                PriorSession(
                    video_id=other.id,
                    analysis_id=other.latest_analysis_id,
                    recorded_at=other.created_at,
                    result=AnalysisResult.model_validate(earlier),
                )
            )
        except ValueError:
            continue
    history.sort(key=lambda p: p.recorded_at, reverse=True)
    profile = store.get_profile(video.uid)
    context = None
    if profile:
        goals = profile.get("goals")
        context = SwimmerContext(
            swim_level=profile.get("swim_level"),
            pbs=[p for p in profile.get("pbs") or [] if isinstance(p, dict)],
            goals=[g for g in goals if isinstance(g, str)] if isinstance(goals, list) else [],
            primary_goal=profile.get("primary_goal")
            if isinstance(profile.get("primary_goal"), str)
            else None,
        )
    found = interpret(result, video.id, analysis_id, context, history)
    interpretation_id = f"{_now():%Y%m%dT%H%M%S%f}"
    store.save_interpretation(video, interpretation_id, found.to_firestore())
    _keep_or_remove(store, video)
    store.update_video(
        video.id,
        {
            "latestInterpretationId": interpretation_id,
            "interpretationSummary": {
                "interpretationVersion": found.interpretation_version,
                "rulesVersion": found.rules_version,
                "analysisId": analysis_id,
                "baseline": found.baseline,
                "observations": len(found.observations),
                "issueCandidates": len(found.issue_candidates),
                "priorities": len(found.priorities),
            },
        },
    )
    # Feedback is built from the interpretation just stored. It never changes a finding; a
    # failure here leaves the interpretation and the analysis as they are.
    try:
        followups = []
        if history:  # the swimmer's previous video and the checkpoints stored with it
            last = history[0]
            source = next((v for v in store.list_videos(video.uid) if v.id == last.video_id), None)
            stored = (
                store.get_feedback(last.video_id, source.latest_feedback_id)
                if source and source.latest_feedback_id
                else None
            )
            if stored and stored.get("uid") == video.uid:
                followups = comparison.follow_up(
                    [c for c in stored.get("checkpoints") or [] if isinstance(c, dict)],
                    Session(last.video_id, last.result, last.analysis_id, last.recorded_at),
                    Session(video.id, result, analysis_id, video.created_at),
                )
        feedback = build_feedback(found, interpretation_id, followups)
        feedback = explain_feedback(feedback, explainer or explainer_from_env())
        # Keyed by what the interpretation says, not by which run said it: interpreting the
        # same analysis again with nothing changed reuses the feedback already stored.
        basis = found.model_dump_json(exclude={"created_at"})
        fid = feedback_id(basis, feedback)
        store.save_feedback(video, fid, feedback.to_firestore())
        _keep_or_remove(store, video)
        store.update_video(
            video.id,
            {
                "latestFeedbackId": fid,
                "feedbackSummary": {
                    "feedbackVersion": feedback.feedback_version,
                    "evidenceVersion": feedback.evidence_version,
                    "interpretationId": interpretation_id,
                    "explanation": feedback.explanation.source,
                    "goals": feedback.goals_used,
                    "priorities": sum(item.category == "priority" for item in feedback.items),
                },
            },
        )
    except VideoGone:
        raise
    except Exception:
        log.exception("feedback failed video=%s", video.id)
    return found


def _after_ready(
    store: Store,
    video_id: str,
    analysis_id: str,
    raw: RawPose,
    result: AnalysisResult,
    local: Path,
    work: Path,
) -> None:
    """What the worker adds to a stored analysis, outside the job's lease. Each step is
    optional: a failure leaves the analysis and the earlier steps as they are. A video
    deleted meanwhile ends all of it (VideoGone), with nothing left behind."""
    # Interpretation is a separate step on the stored result. If it fails the analysis
    # still stands, and it can be run again without new pose inference.
    try:
        ready = store.get_video(video_id)
        if ready is not None:
            interpret_video(store, ready, analysis_id)
    except VideoGone:
        raise
    except Exception:
        log.exception("interpretation failed video=%s", video_id)
    # Advice: the motion is interpreted from the pose still in memory.
    try:
        ready = store.get_video(video_id)
        if ready is not None:
            advise_video(store, ready, analysis_id, raw, result, video_path=local)
    except VideoGone:
        raise
    except Exception:
        log.exception("advice failed video=%s", video_id)
    # Frames that show the feedback's priorities, read from the video still on disk.
    try:
        problem_frames_for(store, video_id, analysis_id, raw, local, work)
    except VideoGone:
        raise
    except Exception:
        log.exception("problem frames failed video=%s", video_id)
    # Frames for the advice's suggestions, chosen by code from what each one cites.
    try:
        advice_frames_for(store, video_id, analysis_id, raw, local, work)
    except VideoGone:
        raise
    except Exception:
        log.exception("advice frames failed video=%s", video_id)


class VideoGone(JobRequestError):
    """The video was deleted while something was being made for it."""

    def __init__(self) -> None:
        super().__init__(404, "Video not found.")


def _keep_or_remove(store: Store, video: VideoRecord) -> None:
    """Call right after storing anything for `video` outside the job's lease (the steps
    that follow "ready": interpretation, feedback, advice, frames; some take a minute or
    more). The swimmer may have deleted the video meanwhile, and a document or file written
    after that would be left behind for a record that no longer exists. If the video is
    gone or being deleted, everything stored for it is removed again (the deletion is safe
    to repeat) and VideoGone stops the caller."""
    current = store.get_video(video.id)
    if current is None or current.status == Status.DELETING:
        store.delete_video_data(current or video)
        log.info("video deleted meanwhile, late results removed video=%s", video.id)
        raise VideoGone


def problem_frames_for(
    store: Store,
    video_id: str,
    analysis_id: str,
    raw: RawPose,
    video_path: Path,
    work: Path,
) -> dict | None:
    """Choose and store the frames that show the latest feedback's priorities, from the
    video file and raw pose this worker still has on disk. Stored under the feedback's id,
    so frames always belong to the feedback they illustrate. Returns the stored document,
    or None when there is no feedback for this analysis to illustrate."""
    video = store.get_video(video_id)
    if video is None or video.latest_analysis_id != analysis_id or not video.latest_feedback_id:
        return None
    stored = store.get_feedback(video_id, video.latest_feedback_id)
    analysis = store.get_analysis(video_id, analysis_id)
    if not stored or not analysis or stored.get("uid") != video.uid:
        return None
    feedback = Feedback.model_validate(stored)
    result = AnalysisResult.model_validate(analysis)
    out = work / "frames"
    out.mkdir(exist_ok=True)
    chosen, files = extract_problem_frames(feedback, result, raw, video_path, out)
    chosen.feedback_id = video.latest_feedback_id
    doc = store.save_problem_frames(
        video, analysis_id, video.latest_feedback_id, chosen.to_firestore(), files
    )
    _keep_or_remove(store, video)
    log.info(
        "problem frames video=%s frames=%d empty=%s",
        video_id,
        len(chosen.frames),
        chosen.empty_reason or "-",
    )
    return doc


def advice_frames_id(advice_id: str) -> str:
    """Where the frames of an advice document live (`videos/{id}/frames/{this}`): beside
    the problem frames, under the same owner-only rule, named after the advice they show."""
    return f"advice-{advice_id}"


def advice_frames_for(
    store: Store,
    video_id: str,
    analysis_id: str,
    raw: RawPose,
    video_path: Path,
    work: Path,
) -> dict | None:
    """Choose and store the frames that show the latest advice's suggestions, from the video
    file and raw pose this worker still has on disk. No model is called: the moments come
    from the stroke events the suggestion's citations name (analysis/advice_frames.py).
    Stored once per advice document; a job that is run again finds them and writes nothing.
    Returns the stored document, or None when there is no AI advice to illustrate."""
    video = store.get_video(video_id)
    if video is None or video.latest_analysis_id != analysis_id:
        return None
    advice_id = str(getattr(video, "latest_advice_id", "") or "")
    if not advice_id:
        return None
    stored = store.get_advice(video_id, advice_id)
    analysis = store.get_analysis(video_id, analysis_id)
    if not stored or not analysis or stored.get("uid") != video.uid:
        return None
    advice = Advice.model_validate(stored)
    # Frames belong to what is shown: a suggestion, or a measured difference noted without
    # one (which needs no model).
    if not (advice.suggestions or advice.noted) or advice.analysis_id != analysis_id:
        return None
    frames_id = advice_frames_id(advice_id)
    existing = store.get_problem_frames(video_id, frames_id)
    if existing and existing.get("uid") == video.uid:
        return existing
    out = work / "advice_frames"
    out.mkdir(exist_ok=True)
    chosen, files = advice_frames.extract(
        advice, AnalysisResult.model_validate(analysis), raw, video_path, out
    )
    chosen.advice_id = advice_id
    doc = store.save_problem_frames(video, analysis_id, frames_id, chosen.to_firestore(), files)
    _keep_or_remove(store, video)
    log.info(
        "advice frames video=%s suggestions=%d frames=%d",
        video_id,
        len(chosen.suggestions),
        sum(len(s.frames) for s in chosen.suggestions),
    )
    return doc


def advise_video(
    store: Store,
    video: VideoRecord,
    analysis_id: str,
    raw: RawPose,
    result: AnalysisResult,
    interpreter: advice_engine.Interpreter | None = None,
    regenerate: bool = False,
    video_path: Path | None = None,
) -> dict[str, Any]:
    """Build and store the advice for one analysis. The motion profile is rebuilt from the
    raw pose (deterministic), and the advice's id is a hash of the analysis, the profile, the
    model and the prompt: when a document with that id exists nothing is called or written,
    so the same interpretation is never paid for twice. `regenerate` (an explicit request)
    asks the model again and stores the answer as a new document beside the earlier ones."""
    processed = clean_pose(raw)
    clean = processed.clean
    strokes = analyze_strokes(clean)
    profile = motion_profile.build(clean, strokes, result)
    interpreter = interpreter if interpreter is not None else advice_engine.interpreter_from_env()
    model = interpreter.model if interpreter is not None else "deterministic"
    aid = advice_engine.advice_id(analysis_id, motion_profile.digest(profile), model)
    if regenerate:
        aid = f"{aid}-{_now():%Y%m%dT%H%M%S}"
    existing = None if regenerate else store.get_advice(video.id, aid)
    if existing is None or existing.get("uid") != video.uid:
        profile_doc = store.get_profile(video.uid) or {}
        goals = profile_doc.get("goals")
        # The frames the model is shown (advice 1.7): only when a model is asked, and only
        # from the video still on disk. Without it the advice rests on the measurements.
        visual = None
        if interpreter is not None:
            try:
                from aquatrack.analysis import visual_frames
                from aquatrack.analysis.problem_frames import view_of

                visual = visual_frames.build(
                    view_of(processed, strokes, result),
                    profile.get("motion") or {},
                    profile.get("clip") or {},
                    video_path,
                )
            except Exception as e:  # a picture problem never costs the swimmer the advice
                log.warning(
                    "frames for the advice could not be made video=%s (%s)",
                    video.id,
                    type(e).__name__,
                )
        built = advice_engine.build_advice(
            result,
            analysis_id,
            profile,
            interpreter,
            visual=visual,
            goals=[g for g in goals if isinstance(g, str)] if isinstance(goals, list) else [],
            level=profile_doc.get("swim_level")
            if isinstance(profile_doc.get("swim_level"), str)
            else None,
        )
        store.save_advice(video, aid, built.to_firestore())
        existing = built.to_firestore()
        # The model call takes a minute or more: the video may have been deleted meanwhile.
        _keep_or_remove(store, video)
    store.update_video(
        video.id,
        {
            "latestAdviceId": aid,
            "adviceSummary": {
                "adviceVersion": existing.get("advice_version"),
                "source": existing.get("source"),
                "model": existing.get("model") or "",
                "analysisId": analysis_id,
                "suggestions": len(existing.get("suggestions") or []),
                # advice 1.5: observations, and how many findings each domain has
                "observations": len(existing.get("noted") or []),
                "findingsByDomain": _by_domain(existing.get("findings") or []),
            },
        },
    )
    return {"id": aid, **existing}


def _by_domain(findings: list[dict]) -> dict[str, int]:
    """How many findings each technique domain has, for lists that show a result without
    opening it. Domains without one are left out; a finding of no domain is not counted."""
    out: dict[str, int] = {}
    for f in findings:
        if f.get("domain"):
            out[f["domain"]] = out.get(f["domain"], 0) + 1
    return out


def regenerate_advice(store: Store, video_id: str, uid: str) -> dict[str, Any]:
    """Ask for the caller's own video's advice again, from the pose stored with its
    analysis. Makes a new model call when AI advice is enabled."""
    video = store.get_video(video_id)
    if video is None or video.uid != uid:
        raise JobRequestError(404, "Video not found.")
    if video.status != Status.READY or not video.latest_analysis_id:
        raise JobRequestError(409, "This video has no finished analysis to advise on.")
    stored = store.get_analysis(video_id, video.latest_analysis_id)
    if stored is None or stored.get("uid") != uid:
        raise JobRequestError(409, "This video's analysis could not be read.")
    try:
        result = AnalysisResult.model_validate(stored)
        work = Path(tempfile.mkdtemp(prefix="aquatrack-advice-"))
        try:
            local = work / "raw_pose.npz"
            store.download_video(
                artifact_path(video, video.latest_analysis_id, "raw_pose.npz"), local
            )
            raw = RawPose.load(local)
        finally:
            shutil.rmtree(work, ignore_errors=True)
    except Exception as e:
        log.warning(
            "advice regeneration could not load the pose video=%s (%s)", video_id, type(e).__name__
        )
        raise JobRequestError(409, "The pose data of this analysis is not available.") from None
    return advise_video(store, video, video.latest_analysis_id, raw, result, regenerate=True)


def reinterpret(store: Store, video_id: str, uid: str) -> Interpretation:
    """Interpret the caller's own video again from its stored analysis."""
    video = store.get_video(video_id)
    if video is None or video.uid != uid:
        raise JobRequestError(404, "Video not found.")
    if video.status != Status.READY or not video.latest_analysis_id:
        raise JobRequestError(409, "This video has no finished analysis to interpret.")
    found = interpret_video(store, video, video.latest_analysis_id)
    if found is None:
        raise JobRequestError(409, "This video's analysis could not be read.")
    return found


def load_sessions(store: Store, uid: str) -> tuple[list[Session], list[VideoRecord]]:
    """The swimmer's own analysed videos as comparison sessions, plus all their video records."""
    from aquatrack import performance as perf

    videos = [v for v in store.list_videos(uid) if v.uid == uid]
    sessions = []
    for v in videos:
        if v.status != Status.READY or not v.latest_analysis_id:
            continue
        stored = store.get_analysis(v.id, v.latest_analysis_id)
        if stored is None or stored.get("uid") != uid:
            continue
        # Phase 10J: the group comes from the video record's own entries (swim distance,
        # stroke, purpose), as the swimmer last gave them, never from the analysis.
        group = perf.group_key(v.swim_distance_m, v.session.stroke, v.session.swim_type)
        try:
            sessions.append(
                Session(
                    v.id,
                    AnalysisResult.model_validate(stored),
                    v.latest_analysis_id,
                    v.created_at,
                    swim_type=v.session.swim_type,
                    group=group or "",
                    group_label=perf.group_name(
                        v.swim_distance_m, v.session.stroke, v.session.swim_type
                    )
                    if group
                    else "",
                    missing=perf.missing(v.swim_distance_m, v.session.stroke, v.session.swim_type),
                    swim_distance_m=v.swim_distance_m,
                )
            )
        except ValueError:
            continue
    return sessions, videos


def compare_videos(store: Store, uid: str, first_id: str, second_id: str) -> dict:
    """Compare two of the caller's own analysed videos, the earlier one against the later."""
    sessions, videos = load_sessions(store, uid)
    owned = {v.id for v in videos}
    if first_id not in owned or second_id not in owned or first_id == second_id:
        raise JobRequestError(404, "Video not found.")
    by_id = {s.video_id: s for s in sessions}
    if first_id not in by_id or second_id not in by_id:
        raise JobRequestError(
            409, "Both videos need a finished analysis before they can be compared."
        )
    # earlier first, whichever order they were asked in; the same moment is broken by the id
    before, now = sorted(
        (by_id[first_id], by_id[second_id]), key=lambda s: (s.recorded_at, s.video_id)
    )
    # Phase 10K: the Progress group decides, and each measurement says its own reason
    return comparison.compare_in_group(now, before).model_dump(mode="json")


def progress_for(store: Store, uid: str) -> dict:
    """Everything the progress page needs, computed from the swimmer's stored analyses."""
    sessions, videos = load_sessions(store, uid)
    live = [v for v in videos if v.status != Status.DELETING]
    progress = comparison.build_progress(sessions, len(live))
    by_id = {v.id: v for v in videos}
    history = []
    for s in sorted(sessions, key=lambda s: s.recorded_at):
        v = by_id[s.video_id]
        stored = (
            store.get_interpretation(v.id, v.latest_interpretation_id)
            if v.latest_interpretation_id
            else None
        )
        own = stored if stored and stored.get("uid") == uid else {}
        history.append(
            {
                "video_id": v.id,
                "recorded_at": v.created_at,
                "file_name": v.file_name,
                "observations": len(own.get("observations") or []),
                "issue_candidates": [
                    str(f.get("title", "")) for f in own.get("issue_candidates") or []
                ],
                "priorities": [str(p.get("title", "")) for p in own.get("priorities") or []],
            }
        )
    latest = max(
        (v for v in live if v.status == Status.READY and v.latest_feedback_id),
        key=lambda v: v.created_at,
        default=None,
    )
    feedback = store.get_feedback(latest.id, latest.latest_feedback_id) if latest else None
    feedback = feedback if feedback and feedback.get("uid") == uid else {}
    return {
        "progress": progress.model_dump(mode="json"),
        "history": history,
        "latest_video_id": latest.id if latest else None,
        # The newest video's checkpoints are open until a later video answers them.
        "open_checkpoints": feedback.get("checkpoints") or [],
        "followups": feedback.get("followups") or [],
    }


def delete_video(store: Store, video_id: str, uid: str) -> dict:
    """Delete one of the caller's own videos and everything stored for it. Safe to call
    again: a second call finishes what an interrupted one left, and a video that is already
    gone is reported as deleted. Someone else's video looks exactly like a missing one."""

    def decide(video: VideoRecord | None):
        if video is None:
            return None, "gone"
        if video.uid != uid:
            raise JobRequestError(404, "Video not found.")
        # From here on no analysis can start (request_analysis) or store results (run_job).
        job = {**video.job, "deleteRequestedAt": _now()}
        return {"status": Status.DELETING.value, "job": job}, "go"

    if store.transact(video_id, decide) == "gone":
        return {"deleted": True, "already_deleted": True}
    video = store.get_video(video_id)
    if video is not None:
        try:
            # Training sessions and plans are the swimmer's own and stay; only their
            # pointers to this video (and finding text copied from it) are removed.
            from aquatrack.api.training import clear_video_references

            clear_video_references(store, uid, video_id)
            store.delete_video_data(video)
        except Exception:
            log.exception("deletion incomplete video=%s", video_id)
            raise JobRequestError(
                503,
                "Some of this video's data could not be deleted yet. Nothing new will be added "
                "to it; try again to finish deleting it.",
            ) from None
    return {"deleted": True, "already_deleted": False}


# A draining worker that cannot read the queue this many times in a row exits with an error.
MAX_QUEUE_ERRORS = 4


class Worker:
    """Takes jobs from the queue one at a time. `run_forever` is the loop of a worker
    process; `run_once` handles at most one job and says whether there was one."""

    def __init__(self, store: Store, source: PoseSource, worker_id: str | None = None):
        self.store = store
        self.source = source
        self.worker_id = worker_id or f"worker-{uuid.uuid4().hex[:8]}"
        self._wake = threading.Event()
        self._stop = threading.Event()
        self.failed = False

    def run_once(self) -> bool:
        video = claim_next(self.store, self.worker_id)
        if video is None:
            return False
        process(self.store, self.source, video, self.worker_id, keep_alive_s=LEASE_S / 3)
        return True

    def run_forever(
        self,
        poll_s: float = 5.0,
        drain: bool = False,
        max_jobs: int | None = None,
        linger_s: float = 0.0,
        budget_s: float = 0.0,
    ) -> int:
        """Take jobs until stopped. `drain`: stop once the queue is empty (for a worker that
        is started per batch and must not sit idle on a billed GPU). `linger_s`: with
        `drain`, the queue must stay empty this long first, so a video queued just as the
        last one finished is taken by this worker instead of costing a new start.
        `max_jobs`: stop after that many. `budget_s`: how long the platform lets this
        process live (a Cloud Run task timeout); a job is only claimed while a whole job
        (JOB_TIMEOUT_S plus what follows it) still fits, so a second job is never started
        just to be cut off by the platform. What is left waits for the next worker.
        Returns how many jobs were handled.

        The queue being unreachable does not kill the worker: it tries again, waiting longer
        each time. A draining worker gives up after MAX_QUEUE_ERRORS failures in a row and
        sets `self.failed`, so its process ends with an error instead of idling."""
        log.info("worker %s started (pose source: %s)", self.worker_id, self.source.name)
        handled = errors = 0
        idle_since: float | None = None
        self.failed = False
        started = time.monotonic()
        while not self._stop.is_set():
            wait_s = poll_s
            if budget_s and time.monotonic() - started + JOB_TIMEOUT_S + AFTER_JOB_S > budget_s:
                log.info("worker %s: no time left for another whole job", self.worker_id)
                break
            try:
                took = self.run_once()
                errors = 0
                if took:
                    handled += 1
                    idle_since = None
                    if max_jobs is not None and handled >= max_jobs:
                        break
                    continue  # look for the next job straight away
                if drain:
                    idle_since = time.monotonic() if idle_since is None else idle_since
                    left = linger_s - (time.monotonic() - idle_since)
                    if left <= 0:
                        break
                    wait_s = min(poll_s, left)
            except Exception:
                errors += 1
                log.exception("worker loop error (%s in a row)", errors)
                if drain and errors >= MAX_QUEUE_ERRORS:
                    self.failed = True
                    break
                wait_s = min(poll_s * 2 ** (errors - 1), 60.0)
            self._wake.wait(wait_s)
            self._wake.clear()
        log.info("worker %s stopped after %s job(s)", self.worker_id, handled)
        return handled

    def wake(self) -> None:
        self._wake.set()

    def stop(self) -> None:
        self._stop.set()
        self._wake.set()


class JobRunner:
    """The API's handle on the queue. With `embedded=True` (development) a worker thread
    runs inside the API process and is woken when a job is queued; because it reads the
    same durable queue, jobs left over from before a restart are picked up again. With
    `embedded=False` the API only queues and `python -m aquatrack.worker` does the work: it
    holds no pose source, and `dispatcher` (aquatrack.api.dispatch), when given, asks the
    platform for a worker as soon as a job is queued."""

    def __init__(
        self,
        store: Store,
        source: PoseSource | None,
        embedded: bool = True,
        dispatcher: Any = None,
    ):
        self.store = store
        self.source = source
        self.dispatcher = dispatcher
        self.worker = Worker(store, source, f"api-{uuid.uuid4().hex[:8]}") if embedded else None
        self._thread: threading.Thread | None = None
        if self.worker:
            self._thread = threading.Thread(
                target=self.worker.run_forever, name="aquatrack-worker", daemon=True
            )
            self._thread.start()

    def submit(self, video_id: str) -> None:
        if self.worker:
            self.worker.wake()
        elif self.dispatcher is not None:
            # Never raises and never fails the request: a start that did not happen is
            # repeated by the sweep, and the job is already safely queued.
            self.dispatcher.request("queued")

    def shutdown(self) -> None:
        if self.worker:
            self.worker.stop()


class InlineRunner:
    """Runs the job before `submit` returns. For tests."""

    def __init__(self, store: Store, source: PoseSource):
        self.store = store
        self.source = source

    def submit(self, video_id: str) -> None:
        run_job(self.store, self.source, video_id)


def performance_for(store: Store, uid: str) -> dict:
    """The swimmer's performance records: swims logged without a video and videos, grouped by
    swim distance, stroke and purpose (Phase 10J, the same groups as the technique trends). A
    video's rhythm is its own analysis's value when it passed its checks (current definition);
    a logged swim never has one. Reads stored data only: no job, no model."""
    from aquatrack import performance as perf
    from aquatrack.analysis.interpretation import _metric, _passed

    sessions, videos = load_sessions(store, uid)
    rhythm: dict[str, float] = {}
    for s in sessions:
        m = _metric(s.result, "rhythm_variation")
        since = comparison._version(comparison.DEFINED_SINCE["rhythm_variation"])
        if _passed(m) and comparison._version(s.result.schema_version) >= since:
            rhythm[s.video_id] = m.value
    records = []
    for v in videos:
        if v.status == Status.DELETING:
            continue
        r = perf.from_video(v)
        r.rhythm = rhythm.get(v.id)
        records.append(r)
    for doc in perf.list_logs(store, uid):
        r = perf.from_log(doc)
        if r is not None:
            records.append(r)
    return perf.build(records)


def complete_video_swim(store: Store, uid: str, video_id: str, body: dict) -> dict:
    """Phase 10J: the swimmer adds what an earlier upload lacks (its swim distance, purpose and,
    if they like, the swim time) or corrects it. Only these entries change, on the swimmer's own
    video: never its status, job, analysis or owner. Starts no job and calls no model."""
    from aquatrack import performance as perf

    v = store.get_video(video_id)
    if v is None or v.uid != uid or v.status == Status.DELETING:
        raise JobRequestError(404, "Video not found.")
    if not isinstance(body, dict):
        raise JobRequestError(422, "Send the details as a JSON object.")
    unknown = set(body) - {"distance_m", "purpose", "time"}
    if unknown:
        raise JobRequestError(422, "Only the swim distance, purpose and time can be changed here.")
    try:
        purpose = perf._purpose(body.get("purpose"))
        distance = perf.parse_distance(body.get("distance_m"))
        fields: dict = {"swimDistanceM": distance, "swimType": purpose}
        time = body.get("time")
        if time not in (None, ""):
            t = perf.parse_time(time)
            perf.check(distance, t)
            fields["swimTimeS"] = t
        elif v.swim_time_s is not None:
            perf.check(distance, v.swim_time_s)  # the time already entered must still fit
    except perf.PerformanceError as e:
        raise JobRequestError(e.status_code, e.detail) from None
    fields["swimDetailsUpdatedAt"] = perf._now()
    store.update_video(video_id, fields)
    log.info("swim details updated video=%s", video_id)
    return {
        "id": video_id,
        "swim_distance_m": distance,
        "purpose": purpose,
        **({"swim_time_s": fields["swimTimeS"]} if "swimTimeS" in fields else {}),
    }
