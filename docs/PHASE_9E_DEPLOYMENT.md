# Phase 9E: the first online deployment (Firebase, Cloud Run CPU worker, Vercel)

Status (2026-11-29): **prepared in code and scripts; nothing of this phase has been created
in the cloud. The full online workflow has not been demonstrated.** Projects (final, owner):
Firebase production `aquaproject-ac6ab`; compute `aquatrack-9b-test-516210`.

## 1. What the production Firebase project is today (read on 2026-11-29, nothing changed)

Looked at in the Firebase console, signed in as the owner (who holds `roles/owner`):

| | Found |
| --- | --- |
| Project | AquaProject, id `aquaproject-ac6ab`, number 496746132713, Blaze plan |
| Apps | "There are no apps in your project": no web app, so no web configuration exists |
| Authentication | not set up ("Get started"): no provider, no user |
| Cloud Firestore | no database ("Create database") |
| Storage | not set up ("Get started"): **there is no bucket, so there is no bucket name to read** |
| Security rules | none (nothing to attach them to) |

So there are no accounts, data or settings to preserve, and the bucket's name will exist
only once Storage is set up; it is then read from the project, not assumed
(`FIREBASE_STORAGE_BUCKET`, required in production).

Each of these is a production change that needs the owner's approval, and two of them
cannot be undone: **the Firestore location and the default bucket's location are permanent.**
Recommended: `us-central1` for both, where the worker runs (the worker downloads every video
and writes every result; in the same region that traffic is free and fast). The price is
that swimmers upload to a bucket in the United States.

To set up, in this order: Authentication with the Email/Password provider (the only one
the app uses); Firestore database (Native mode, production mode, then `firebase/firestore.rules`);
Storage (then `firebase/storage.rules`); a web app registration (its configuration becomes
the web app's `NEXT_PUBLIC_FIREBASE_*` settings).

## 2. The first deployment's limits (owner's decision, 2026-11-29)

Videos of up to 180 s; one Cloud Run CPU task of 90 minutes (4 vCPU, 16 GiB, no GPU,
parallelism 1, no retries); YOLO11m and RTMW-x unchanged; no frame is skipped and no video
is cut.

| Limit | Value | Where |
| --- | --- | --- |
| Video length | 180 s | refused by the API when the browser's own measurement says more (422, before anything is queued or started); measured again on the file by the worker before any inference (`video_too_long`) |
| Frames | 5,400 (180 s at 30 frames per second) | measured on the file by the worker (`video_too_many_frames`, with the number and the limit in the message) |
| One job | 80 minutes (`AQUATRACK_JOB_TIMEOUT_S=4800`) | the worker stops the run and records `timeout` (retryable) |
| One task | 90 minutes | Cloud Run ends the container |
| Claiming | only while a whole job still fits (`AQUATRACK_TASK_BUDGET_S=5400`) | the worker; what is left waits for the next execution |

Why a frame limit as well: every frame is analysed, so a 180 s clip filmed at 60 frames per
second is twice the work of one at 30. At the one speed measured on Cloud Run CPUs
(1.44 frames per second on one clip, `PHASE_9D_CPU.md`), 5,400 frames are about 63 minutes;
9,000 (the earlier limit) would be about 104 and could not finish. **This is an
extrapolation from one clip.** A video with larger frames or a busier pool may be slower; if
it does not finish in 80 minutes the job fails as `timeout` with a readable message rather
than being cut off by the platform. The API cannot measure the file itself (it never
receives it, and a Vercel function cannot download hundreds of megabytes), so the browser's
measurement is the early check and the worker's is the one that counts.

### Jobs longer than an hour

Checked in code and with a fake clock (`tests/test_queue.py`):

- The lease is 120 s and is renewed every 40 s by a timer thread for the whole job, not by
  the inference loop, with no upper count: 70 minutes of renewals keep one owner; a rival
  worker's claim and the dispatcher's sweep both find nothing to do throughout.
- Two renewals in a row may fail (Firestore briefly unreachable) without the lease lapsing.
- After `AQUATRACK_JOB_TIMEOUT_S` the same renewal stops the run (`timeout`).
- A worker that dies: its lease runs out, the sweep asks for a worker, the job is reclaimed
  with the same analysis id (existing behaviour, `GPU_DISPATCH.md`).
- The advice call is made once per analysis (its id is a hash of its inputs) after the job
  is `ready`, holding no lease; a re-run finds the stored advice and does not call again.
- While the platform reports an unfinished execution, the dispatcher starts no second one
  (`worker_running`); with `--drain` further queued videos wait for the same or the next
  worker. **Not exercised for real:** an hour-long job on Cloud Run.

## 3. The worker image

The stored image (`worker:9b`, digest `sha256:3a52dd0a…`) holds commit `d972037`. It has
the advice engine, the frames and the 9B fixes, and it ran real CPU inference. It does
**not** have: the explicit CPU enforcement, the frame limit and its message, the task
budget, or the Phase 9C configuration checks. **A new image is needed for the production
worker**; the old one is not deployed as if it were current.

`worker/Dockerfile` now builds two ways (`RUNTIME`): `cuda` (as before) or `cpu`: the same
locked application with PyTorch's CPU wheel and the locked CPU ONNX Runtime, without any
CUDA library. The CPU image should be a fraction of the 11 GB (whose download was most of
the 3 min 47 s start-up wait). **Not built: that the CPU wheel installs as written is
unverified until the build runs**; the build's own model check must pass before an image
exists.

    RUNTIME=cpu IMAGE_TAG=cpu bash worker/phase9b.sh build      # one Cloud Build

## 4. Vercel

Two projects from this repository: the web app (Root Directory `frontend/`) and the API
(repository root).

- `app.py` at the root is the API's entry point (a path Vercel looks for; it puts `src/` on
  the import path, since Vercel's documentation does not say a project is installed as a
  package). `vercel.json` limits the function to 60 s and excludes tests, models and the
  rest. `.vercelignore` is an allowlist: a command-line deployment uploads the folder as it
  is and is not documented to honour `.gitignore`, so without it the weights, videos, pose
  data and private documents here would be uploaded.
- Python on Vercel is 3.12 to 3.14 (the project allows 3.12; development is on 3.11; the
  tests have passed on 3.12 before, `PRODUCTION_ARCHITECTURE.md`).
- The web app forwards `/api/*` to the API (`API_URL`, `frontend/next.config.ts`).
- OIDC federation is available on all plans and is enabled per project (Settings, Security).
- Protection while testing: Vercel Authentication on all deployments (available on Hobby).

**Not verified and only a real deployment can show:** whether Vercel installs the optional
extras (the pose extra must not be installed: the function limit is 500 MB); whether the
rewrite forwards the `Authorization` header to the API project; whether the token exchange
with Google works from Python; whether a protected API project accepts the web app's
forwarded requests.

## 5. Order, and what each step needs

1. Owner: approve the Firebase set-up and choose the location (section 1).
2. Owner: approve one Cloud Build of the CPU image.
3. `phase9c.sh` with `TARGET=cpu`: accounts, firebase-access, secret (the owner types the
   OpenAI key), job, job-access.
4. Vercel: two projects, federation (`phase9c.sh federation`), settings (`print-env`),
   deploy behind Vercel Authentication.
5. Publish the rules; `phase9c.sh scheduler`.
6. One controlled upload with a test account and the public clip; a second account to show
   it cannot read the first one's data; one cancelled execution to show recovery.

## 6. Cost of getting to one end-to-end test (estimates from list prices)

| | Estimate |
| --- | --- |
| Cloud Build of the CPU image, once | within the monthly free minutes, else about $0.10 to $0.20 |
| Image storage | the 11 GB image is about $1.10 a month; a CPU image adds less than that and the old one can then be deleted |
| One analysis of the 13 s clip on the CPU job | about $0.03 to $0.05; within the monthly free allowance at this scale |
| GPT advice, one call | about $0.15 to $0.25 (measured on earlier real calls) |
| Firestore, Storage, Auth, Secret Manager, Scheduler, Vercel Hobby | within free allowances at test scale |
| A 180 s video on the CPU job | up to about $0.50 (80 minutes at $0.37 an hour), plus the advice call |
