# Production architecture (specification, 2026-11-27)

Status: **a specification. Nothing here is deployed, provisioned or paid for.** Owner's
direction: the final web application runs on Vercel, not Render; real YOLO11m + RTMW-x
inference runs on a separate paid GPU worker. The Render services and the Firebase project
`aquatrack-demo-9fe87` belong to the school demonstration only.

Update (2026-11-30): the first resources now exist, for restricted testing, with a Cloud Run
CPU job in place of the GPU job (the L4 quota was refused). What was really created and
verified is in `docs/PHASE_9E_DEPLOYMENT.md`, section 7; the text below is the specification
as written and is not updated resource by resource.

Provider facts were read on 2026-11-27 from the providers' own pages unless marked
"not verified". Prices are list prices; no cost has been measured.

## 1. Target

| Part | Where | Notes |
| --- | --- | --- |
| Web app (Next.js) | Vercel project A, root `frontend/` | As it is. `/api/*` is rewritten to the API (same origin for the browser, no CORS). |
| API (FastAPI) | Vercel project B, repository root | Request-only. No worker thread, no model, no video file. |
| Auth, Firestore, Storage | A production Firebase project (not created) | Normal rules `firebase/*.rules`. Videos still go from the browser straight to Storage. |
| Job queue | Firestore video documents (existing) | Unchanged: leases, heartbeats, interruptions, timeout, cancel. No second queue. |
| Inference + analysis | GPU job: the existing worker container, `python -m aquatrack.worker --drain` | Started on demand, exits when the queue is empty. |

Two Vercel projects from one repository (Root Directory) rather than the "Services" option,
which is still beta. The route contracts do not change.

## 2. What was checked against the code

- With `AQUATRACK_WORKER=external` the API starts no thread (`JobRunner(embedded=False)`;
  checked: only `MainThread`) and `submit()` does nothing. `config.validate()` already
  requires `external` in production.
- Every route is short and request-shaped: queueing, cancel, interpret (re-reads a stored
  analysis), compare, progress, training, deletion. None reads a video or runs a model.
- Importing the API takes about 0.9 s locally and loads `numpy` and `cv2` (the analysis
  package is imported by `jobs.py`), never torch, ultralytics or onnxruntime.
- The test suite passes on Python 3.12 (574 passed, 27 skipped, no emulators), the version
  Vercel would use (it supports 3.12 to 3.14; the project allows 3.11 and 3.12).
- A Python 3.12 environment with all dependencies including the development ones is about
  273 MB on macOS. Vercel's limit for Python functions is 500 MB uncompressed. Not verified:
  the size of the Linux build.

Vercel facts that shape the design: one FastAPI app is one function; lifespan events are
supported; the entry point must be declared (`[tool.vercel] entrypoint`) because the app is
not at a default path; maximum duration 300 s (Hobby) or 800 s (Pro) with Fluid compute;
request and response bodies 4.5 MB; rewrites to another origin are proxied with a 120 s
limit; cron once a day on Hobby and once a minute on Pro, best effort, no retries; nothing
official says a Python thread or FastAPI background task survives the response, so none may
be relied on; instances may be shared and are not kept, so in-memory state is per instance.

## 3. Code changes needed

Made on 2026-11-28 (not deployed): items 3, 4 and 5, and the worker image's SDK in item 7.
The sweep's route is `POST /internal/dispatch/sweep`. See `docs/GPU_DISPATCH.md`. Items 1,
2 and 6 are still to do and belong to the Vercel work.

1. `pyproject.toml`: `[tool.vercel] entrypoint = "aquatrack.api.main:app"`; a `vercel.json`
   for the API with `maxDuration` and `excludeFiles` (tests, docs, frontend, worker, scripts).
2. Credentials without a key file: accept the service-account JSON from an environment
   variable (`firebase.py` uses `credentials.Certificate(path)`; `store.py` uses the default
   credentials). Later, replace the key with Vercel's OIDC federation to Google Cloud
   (supported; there is no Python helper, the token arrives in a request header).
3. External mode must not build a pose source in the API (`main.get_runner` calls
   `demo.build_pose_source` even when it will never be used).
4. `api/dispatch.py`: after a job is queued, start the GPU job (section 4). A failed start
   is logged and the job stays queued; it is never reported to the swimmer as failed.
5. `POST /internal/jobs/sweep` (shared secret): if any job is queued, or running with an
   expired lease, start the GPU job. Called on a schedule.
6. Request limits (`limits.py`) are per instance on Vercel: best effort only. Move the
   counters to Firestore before opening sign-up widely.
7. Worker image: confirm it carries the Firebase clients and runs with the job's own
   service account (no key in the image). `worker/Dockerfile` already ends in
   `python -m aquatrack.worker --drain`.

Not needed: the unfinished `RemoteWorkerPoseSource`. The worker already takes jobs from
Firestore, so the GPU side is the same worker with `AQUATRACK_POSE_SOURCE=local`; nothing
has to call a pose service over HTTP.

## 4. How an upload reaches the GPU

1. Browser uploads to Storage and creates the video document (rules: owner, type, size).
2. `POST /videos/{id}/analyze` queues the job in a transaction (existing), then asks the
   provider to start one execution of the worker job. Starting it twice is harmless: the
   second worker finds the queue empty, or takes the next job.
3. The worker claims the job with a lease, downloads the video, runs YOLO11m and RTMW-x,
   stores RawPose and ProcessedPose, runs metrics, interpretation and feedback, and writes
   progress and the result to the video document. The browser is already listening to it.
4. `--drain`: the worker takes further queued jobs, then exits. Billing stops with it.
5. If the start request failed, or the worker died: the scheduled sweep starts another
   execution; the existing lease rules count the interruption, give the job back, and fail
   it with `worker_interrupted` or `timeout` after the existing limits.

Schedule for the sweep: Vercel cron needs the Pro plan to run more than daily. On Hobby use
Google Cloud Scheduler (calls the sweep URL) or have the result page re-send the analyze
request while a job has waited too long.

Compared and not chosen: an Eventarc trigger on the Firestore document (cannot target a
Cloud Run job directly, needs a Workflow or service in between, and adds a second path to
keep correct); a queue service (the Firestore queue already has leases and recovery).

## 5. GPU provider

| | Cloud Run jobs + L4 | Modal + L4 |
| --- | --- | --- |
| Runs the existing container | Yes, unchanged | Needs a small Python wrapper; its Dockerfile support ignores `USER` |
| Shape | L4 24 GB, minimum 4 CPU and 16 GiB | L4, CPU and memory chosen freely |
| List price | about $0.00029/s, about $1.05/h for that shape (pricing page not readable directly: **not verified**) | about $0.00028/s, about $1.02/h; idle window (60 s default) is billed |
| Free allowance | Not verified for GPU jobs | $30 a month on the Starter plan |
| Start from the API | REST `jobs.run`; needs a Google credential on Vercel with `run.jobsExecutor` | `Function.spawn` with a Modal token |
| Access to Firestore and Storage | The job's own service account, no key | A service-account key stored as a Modal secret |
| Spending stop | Alert budgets do not stop spending; spend caps are not instant | A workspace budget documented as a hard cap |
| New-project GPU quota | 3 L4 granted on first deployment in a region, subject to availability | 10 concurrent GPUs on Starter |

Recommendation: **Cloud Run jobs** for the product, because the worker and its data are in
the same Google project (no key leaves Google) and the container, the manifest checks and
the first-run package already target it. Modal is the fallback if the L4 quota is not
granted or the owner wants the stronger spending stop; the worker would need a wrapper.

GPU memory, frames per second, time and cost per video: **not measured**. A 24 GB L4 is
expected to be far more than two single-image models need; Phase 9B is what measures it.

## 6. Phase 9B (first real inference) against this design

Ready: the container (`worker/Dockerfile`), model sources and checks (`manifest.py`: YOLO11m
40,684,120 bytes, RTMW-x checkpoint 369,720,404 bytes exported to ONNX in the build), the
preflight (`aquatrack.worker --check`), the acceptance script (`scripts/gpu_acceptance.py`:
public video by URL and SHA-256 in, RawPose and `acceptance.json` out), the comparison with
the saved reference (`scripts/compare_pose.py`), the step script (`worker/phase9b.sh`) and
its document. It uses a Cloud Run job with one L4, 4 CPU, 16 GiB, no retries, a 15 minute
limit, at most 5 executions: the same resource this design uses, so the run doubles as its
first measurement. It does not touch Firebase.

Missing: the owner's five approvals in `docs/PHASE_9B_EXECUTION.md` (model use, provider,
billing exposure, resources, execution); a Google Cloud project with billing; everything
that document lists as "not verified until this runs" (that the image builds, CUDA
libraries load, the quota is granted, speed, memory, agreement with the reference).

After 9B, in order: the worker against the Firebase emulators with a fake model (already
tested), then one real upload through a real project with the dispatcher.

## 7. Environments

| | Local | School demo | Production |
| --- | --- | --- | --- |
| `AQUATRACK_ENV` | `emulator` / `test` | `staging` | `production` |
| Firebase | Emulator Suite, `demo-aquatrack` | `aquatrack-demo-9fe87` | a new project (not created) |
| Rules | `firebase/*.rules` | `firebase/restricted/*.rules` | `firebase/*.rules` |
| Access | open | restricted, listed uids | open sign-up is an owner decision |
| Pose source | saved pose (fixture) or fake | saved pose, one approved video | `local` on the GPU worker only |
| Worker | embedded thread | embedded thread on Render | external GPU job |
| Hosting | localhost | Render | Vercel |

The code already refuses the wrong combinations: saved pose data in production,
`AQUATRACK_DEMO` in production, emulator hosts in a real project, an embedded worker in
production. The demo project is not a production database: no data is migrated from it.
Production still needs what `IMPLEMENTATION_STATUS.md` lists: backups and retention,
a durable deletion queue, legal and privacy review (videos may show minors), and the
licensing direction.

## 8. Reference clips: display rules proposed (not implemented)

Problems: a group can hold one clip, and the interface then calls one number a "range";
the title "Compared with strong swimmers" claims more than is known for two of the three;
the clips are third-party YouTube footage whose permitted use has not been reviewed.

Proposed, keeping every stored measurement and record:

1. Title "Reference clips (not a standard)". No "strong", "elite" or "range" in any text.
2. Always show how much there is: "1 clip, 9 stroke cycles", per value.
3. One clip in the group: show the two numbers side by side and nothing else. No "below",
   "above" or "within", no bar or band.
4. Two or more clips: "between the values of these N clips" or "outside them", never a
   percentile, a norm or a recommendation. No comparison when the swimmer's own metric has
   fewer than 3 cycles.
5. Off by default in production (`AQUATRACK_REFERENCE_HINTS`) until the owner has decided
   the questions below.

Owner decisions needed: whether numbers measured from downloaded YouTube clips may be shown
at all (YouTube's terms and the clips' copyright); whether real athletes' names may be
shown next to them (it can read as endorsement); whether to replace them with clips that
are licensed for this (Wikimedia Commons, or swimmers who agree).

## 9. Still unresolved and blocking a public product

- Model use: the owner reports permission from Ultralytics and the RTMW-x parties; the
  written scope has not been reviewed. Running the models for other people's uploads is
  the "free public application" case, the widest of the three in
  `MODEL_LICENSING_DECISION.md`.
- Vercel Hobby is for personal or non-commercial use. A free student project appears to
  fit; that reading is ours, not Vercel's.
