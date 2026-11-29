# Starting the GPU worker automatically, and recovering when that fails

Code: `src/aquatrack/api/dispatch.py` (decisions, launchers, who may call the sweep),
`src/aquatrack/api/jobs.py` (the per-job bookkeeping, the worker loop), `src/aquatrack/worker.py`.
Tests: `tests/test_dispatch.py`, `tests/test_emulator_backend.py`.

Status (2026-11-28): **implemented and tested locally. No cloud resource exists, no container
has been built and no GPU has run.** What "tested" rests on is in section 8.

## 1. Platform: Cloud Run jobs with one NVIDIA L4

Provider facts were read on 2026-11-28 from the providers' own pages; prices marked (s) were
only readable as search snippets of Google's pricing page and must be confirmed on it.

| | Cloud Run job + L4 | Modal + L4 |
| --- | --- | --- |
| GPU for batch jobs | GA since 2025-10; L4 24 GB (also RTX PRO 6000) | yes; T4, L4, A10 and larger |
| Runs `worker/Dockerfile` as it is | yes, unchanged, with its own `ENTRYPOINT` | no: Modal runs a Python function inside the image; `USER` is ignored, the entrypoint must `exec` its arguments. Needs a wrapper module and a second code path to keep correct |
| CUDA | driver 580.x preinstalled, CUDA up to 13.0: matches the image (PyTorch cu130 wheels, onnxruntime-gpu 1.30 built for CUDA 13 + cuDNN 9) | image brings its own; same wheels would work |
| Models | in the image, pinned by the build's manifest | in the image or a Modal volume |
| Start | driver ready in about 5 s; plus image pull and model load (not measured) | container in about 1 s; plus imports and model load |
| Limits | task timeout up to 12 h on GPU (preview; default 10 min) | 24 h |
| Scale to zero | a job exists only while it runs | yes; idle window (default 60 s) is billed |
| Start from the API | REST `jobs.run`, IAM (`run.jobs.run`) | `Function.spawn` with a long-lived Modal token |
| Access to Firestore and Storage | the job's own service account, **no key anywhere** | a service-account **key** stored as a Modal secret |
| Retrying a failed start | the sweep calls `jobs.run` again | the same |
| Spending stop | budgets alert, they do not stop spending | workspace budget is a hard cap |
| Fixed cost | none for the job; image storage; Cloud Scheduler free for 3 jobs (s) | $0; $30 a month of free compute; card required |
| L4 list price | $0.0001867/s GPU (s) + 4 vCPU + 16 GiB (the minimum) = about $0.00029/s, $1.05/h | $0.000222/s GPU + CPU and memory as chosen, about $0.9/h for a similar shape |
| New-account quota | 3 L4 granted automatically on first use in a region, subject to capacity | 10 concurrent GPUs |

**Choice: Cloud Run jobs.** The two cost the same to within a few cents per video, and
either runs these models. What decides it for a small project is where the data is: the
videos and results are in Firebase, which is Google Cloud, so a Cloud Run job reads and
writes them as its own service account and no credential for swimmers' videos has to be
copied to a second company. It also runs the existing container and preflight unchanged,
and the first-run package (`worker/phase9b.sh`) already targets the same resource. Modal's
real advantage is the hard spending cap; here that is covered by a job that cannot retry,
has a task timeout, and a dispatcher that asks a bounded number of times (section 5). Modal
stays the fallback if the L4 quota is not granted.

The L4 is the smallest GPU Cloud Run offers and is not a compromise for this workload: two
single-image models, 40 MB and 370 MB, one frame at a time.

## 2. What happens to an upload

    browser ─ upload ─▶ Storage                    Cloud Scheduler (every 2 min)
       │                                                  │ POST /internal/dispatch/sweep
       └─ POST /videos/{id}/analyze ─▶ API ◀──────────────┘   (OIDC token or shared secret)
                                        │ 1. queue the job (transaction)      ┐ the queue is
                                        │ 2. Dispatcher.request()             │ unchanged:
                                        ▼                                     │ videos/{id}
                              Cloud Run Admin API: jobs.run                   ┘
                                        ▼
                    GPU job: python -m aquatrack.worker --drain --linger 20
                      preflight (files, CUDA, both models on a blank frame)
                      claim (lease) ─▶ download ─▶ YOLO11m + RTMW-x ─▶ analysis ─▶ ready
                      ─▶ interpretation ─▶ advice (gpt-6.2-astra, one stored call) ─▶ frames
                      next job … queue empty for 20 s ─▶ exit (billing stops)

The dispatcher never claims, runs or finishes a job. It only decides whether to ask for one
more run of the worker; everything about who may work on a job is still the lease in the
video document. There is no second queue and no event trigger: the API asks when it queues,
and the sweep asks again when that was not enough.

## 3. The dispatcher's rules (`Dispatcher.request`)

Called after queueing (`JobRunner.submit`) and by the sweep. In order:

1. No job needs a worker (queued, or running under an expired lease): `idle`.
2. The platform lists an unfinished execution: `worker_running`. That worker drains the
   queue; nothing is started or counted. Where the platform cannot say, a job held under a
   live lease means the same: `worker_active`.
3. A worker was requested less than `AQUATRACK_DISPATCH_BOOT_GRACE_S` (150 s) ago, or 45 s
   ago when the platform says outright that none is running: `throttled`.
4. A job for which a worker was requested `AQUATRACK_MAX_DISPATCHES` (4) times and none ever
   claimed it, after its last wait: failed with `no_worker` ("The analysis service could not
   be started. Please try again later.", retryable within the usual attempts).
5. Jobs inside their own back-off (150 s, 300 s, 600 s, capped at 900 s): `waiting`.
6. Otherwise: take the right to start with a compare-and-set on `system/dispatch`, count
   the request on each due job in its own transaction (`job.dispatches`,
   `job.dispatchedAt`), then call the launcher: `started` or `start_failed`.

A claim resets `job.dispatches`, so a worker that later dies is replaced at once and that
loop is bounded by the existing `interruptions` limit instead.

`request()` never raises. In the upload request a failed start is logged and the job stays
queued: it is never shown to the swimmer as a failure of their video.

## 4. Failures and what handles them

| What goes wrong | What happens |
| --- | --- |
| The start request fails (network, permission, quota) | `start_failed`; counted on the job; the sweep asks again after the back-off |
| The API process dies between queueing and asking | the job is queued; the next sweep asks |
| The worker starts and exits before claiming (models missing, CUDA mismatch: exit 3; bad settings: exit 2) | nothing is claimed, so no attempt is used; sweeps ask 4 times in all, then `no_worker` |
| The worker cannot read Firestore | it retries with a growing wait; after 4 failures in a row it exits with status 4 |
| The worker dies during inference | its lease runs out (120 s); the sweep sees an unowned job and asks for a worker, which reclaims it (`interruptions` + 1) and writes the same analysis id |
| A video kills every worker | after 2 recoveries the next claim fails it: `worker_interrupted` |
| A job is abandoned mid-run and no worker can be started | `no_worker` after the bounded requests: never left as "analyzing" |
| The same event or request arrives twice, or two at once | one compare-and-set wins; the others are `throttled` |
| Two workers start anyway | the claim is one transaction: one gets the job, the other takes the next or exits. Only the lease holder can finish (`_finish`) |
| A video is queued as the worker is leaving | the worker waits 20 s on an empty queue before exiting; past that, the sweep starts another |
| The worker finishes one job while another is queued | `--drain`: it takes the next without a new start |
| The advice call takes 40 to 80 s | the job is already `ready` and holds no lease; nothing can expire |
| A job is retried after its advice was stored | the advice id is a hash of the analysis, profile, model and prompt: stored and paid for once |
| Run of the GPU never ends | the job's task timeout ends it; the job has no retries |

Ceiling on GPU starts for one upload: 4 fruitless requests per attempt, 3 attempts per video
(`AQUATRACK_MAX_ATTEMPTS`), and only when the swimmer asks again after a failure.

Known gaps: if the worker is killed during the advice call itself, the analysis is complete
but that video has only the deterministic feedback until the swimmer asks for advice again
(`POST /videos/{id}/advice`); and while a job waits behind a busy worker it is not counted,
so its wait is bounded by that worker's task timeout rather than by the dispatcher.

## 5. Settings

API (the dispatcher):

| Variable | |
| --- | --- |
| `AQUATRACK_WORKER=external` | required: the API holds no pose source and loads no model |
| `AQUATRACK_DISPATCH` | `off` (default), `local` (a worker process on this machine; never in a real project), `cloud_run` (never locally) |
| `AQUATRACK_GPU_JOB`, `AQUATRACK_GPU_REGION` | the Cloud Run job; `AQUATRACK_GPU_PROJECT` defaults to `FIREBASE_PROJECT_ID` |
| `AQUATRACK_DISPATCH_TOKEN` | shared secret for the sweep, 32+ characters, or: |
| `AQUATRACK_DISPATCH_OIDC_AUDIENCE`, `AQUATRACK_DISPATCH_OIDC_EMAIL` | accept Cloud Scheduler's Google-signed token for this audience from this service account |
| `AQUATRACK_MAX_DISPATCHES`, `AQUATRACK_DISPATCH_WAIT_S`, `AQUATRACK_DISPATCH_MAX_WAIT_S`, `AQUATRACK_DISPATCH_BOOT_GRACE_S`, `AQUATRACK_DISPATCH_MAX_WORKERS` | 4, 150, 900, 150, 1 |

`config.validate()` refuses the unsafe combinations (a billed launcher locally, dispatch
without external workers, `cloud_run` with no trusted sweep caller).

Who may do what:

| Identity | Needs | Holds |
| --- | --- | --- |
| The API | `run.jobs.run` and `run.executions.list` on the one job (`roles/run.invoker` + `roles/run.viewer` on that job); its existing Firebase access | no model, no video |
| The GPU job's service account | Firestore read/write, the Storage bucket, read access to the one secret | no key file; the OpenAI key arrives from Secret Manager as an environment variable |
| Cloud Scheduler's service account | nothing in the project | it only signs the token the API checks |
| Anyone else | | the sweep answers 404; the job has no URL at all |

The API starts the job with an empty request body. It cannot pass arguments, environment or
a different image (that would need `run.jobs.runWithOverrides`, which it is not given), so
a compromised API can start the worker, bounded as above, and nothing else.

## 6. The worker container

`worker/Dockerfile` (still never built). Changes in this milestone:

- the `llm` extra (the OpenAI SDK) is installed: without it the cloud worker would silently
  have given every video the deterministic fallback;
- `CMD ["--drain", "--linger", "20"]`;
- a worker asked for AI advice that it cannot give (SDK or key missing) exits with status 2;
- the preflight asks PyTorch for the GPU before loading anything and reports its name,
  memory, CUDA and cuDNN versions; `gpu_unavailable` names a driver or build mismatch
  instead of a generic loading error. The existing checks stay: manifest and SHA-256 of both
  model files, the pose model's inputs and outputs, ONNX Runtime really on
  `CUDAExecutionProvider`, both models on a blank frame.

Unchanged: no weights in git or the build context, no secret in the image, an unprivileged
user, strict manifest. The Mac path is untouched: `AQUATRACK_POSE_DEVICE` selects `cpu`,
`mps` or `cuda`, and the GPU check only runs for `cuda`.

## 7. Cost (estimates; nothing measured on a GPU)

Per analysed video, at the list prices above:

| Part | Time | Cost |
| --- | --- | --- |
| Start: image pull, model load, preflight | 60 to 120 s (assumed) | $0.02 to $0.035 |
| Inference and analysis, 10 to 60 s clip | 15 to 90 s (assumed; the Mac CPU needs 102 s for 328 frames) | $0.005 to $0.03 |
| Waiting for the advice answer on the GPU machine | 40 to 80 s (measured) | $0.01 to $0.025 |
| Empty-queue wait before exit | 20 s | $0.006 |
| **GPU job** | **about 2.5 to 5 min** | **about $0.04 to $0.09** |
| Advice, `gpt-6.2-astra`, high reasoning | | $0.15 to $0.25 (measured on real calls) |
| **Total** | | **about $0.20 to $0.35 per video** |

Videos queued together share one start. The advice model, not the GPU, is most of the cost;
it is kept as it is. Fixed monthly cost at a few videos a day: image storage in Artifact
Registry (roughly $0.5 to $1 for an image of several GB; size not known until it is built),
one Cloud Scheduler job (within the free three), Firestore, Storage and Secret Manager
within their free allowances. A start that fails still bills its first minute (about $0.02).

## 8. What has been tested, and what has not

Tested with a FAKE launcher and FAKE inference (`tests/test_dispatch.py`, 33 tests; one more
through real Firestore transactions in the emulator): one start for a new job; eight
concurrent requests and repeated events start one worker; several queued videos share one;
a live worker is left alone; a refused start and a worker that never claims both end after
exactly four requests spaced 150, 300 and 600 s apart in `no_worker`, then silence; a
single failed start is repeated by the sweep; a worker killed mid-job is replaced and the
job recovered; a video that kills every worker fails as `worker_interrupted`; an abandoned
job never stays "analyzing"; a Firestore error never escapes; the lingering and the flaky
queue in the worker loop; the Cloud Run request shape and error handling against a fake HTTP
session; the sweep's authentication; the configuration checks.

Run for real on the development Mac (`AQUATRACK_DISPATCH=local`, emulators, YOLO11m and
RTMW-x on the CPU): see section 9.

**Not tested, because nothing exists to test it on:** the container build; the CUDA
libraries loading on an L4; a real `jobs.run` call and its permissions; listing real
executions; Cloud Scheduler's token against the deployed API; start time, speed, memory and
cost on the GPU. A fake launcher passing says nothing about any of these.

## 9. Local runs with a separately started worker (2026-11-28)

The API ran with `AQUATRACK_WORKER=external AQUATRACK_DISPATCH=local` (launch
configuration `backend-dispatch-local`) against the Firebase emulators; the worker was a
separate process started by the dispatcher, running YOLO11m and RTMW-x on the CPU on the
public reference clip (328 frames). Disposable emulator accounts. This exercises the real
dispatcher, queue, worker process and models; it does not exercise Cloud Run, the container
or a GPU.

| Run | What happened |
| --- | --- |
| One upload, AI advice on | the analyze request started one worker process (0.5 s); it claimed the job (6 s), inferred and analysed (ready at 113 s), stored AI advice (`gpt-6.2-astra`, one call), and exited by itself; the sweep then answered `idle` |
| Two uploads from two accounts, plus a repeated request | one worker process for all three requests; both videos ready, one after the other; `dispatches` back to 0 |
| Worker killed (SIGKILL) 8 s into inference; sweep every 30 s | sweeps answered `idle` while the dead worker's lease stood; at 138 s (lease expired) the sweep answered `started`; the new worker reclaimed the job (`interruptions` 1), ran it again and finished: ready at 264 s |

One earlier attempt at the third run ended differently: the new worker recovered the job and
finished inference, then the Storage emulator itself exited (its temporary blob folder had
disappeared; cause not found, not reproduced in three later runs) and the job was failed as
`internal_error`, retryable, after the Storage client's 120 s of retries. Unintended, but it
is the "storage unavailable" path behaving as designed: failed and retryable, not stuck.

AI advice was switched off for the second and third runs so that only one billed call was
made (about US$0.2).

## 10. Going live (each step needs the owner's approval; none taken)

Superseded in its details on 2026-11-29: the GPU job lives in its own project
(`aquatrack-9b-test-516210`), apart from the Firebase project, and the API uses no key.
The identities, grants, settings and the step-by-step script are in
`docs/PHASE_9C_INTEGRATION.md` and `worker/phase9c.sh`. The list below is the earlier
outline.

1. A Google Cloud / Firebase production project with billing, and a budget alert.
2. Phase 9B first (`docs/PHASE_9B_EXECUTION.md`): build the image once with Cloud Build and
   run the acceptance job. This is the smallest useful real test: 1 build, 1 to 2 executions
   of at most 15 minutes, expected $0.10 to $0.60, hard ceiling 5 executions.
3. Create the worker job (one L4, 4 vCPU, 16 GiB, 1 task, `--max-retries 0`,
   `--task-timeout 45m`, `--no-gpu-zonal-redundancy`, its own service account, the OpenAI key
   from Secret Manager, `AQUATRACK_ENV=production`, `FIREBASE_PROJECT_ID`,
   `AQUATRACK_ALLOW_PRODUCTION_FIREBASE=1`, `AQUATRACK_ADVICE_PROVIDER=openai`).
4. Deploy the API with the settings of section 5 and give its identity the two roles on the
   job. On Vercel that identity is either OIDC federation to Google (no key; Vercel
   documents it for Node only, the Python path needs trying) or a service-account key in an
   environment variable (`PRODUCTION_ARCHITECTURE.md`, section 3, item 2: not built).
5. One Cloud Scheduler job, every 2 minutes, `POST /internal/dispatch/sweep` with an OIDC
   token. (Vercel's own cron runs once a day on the Hobby plan.)
6. Publish `firebase/firestore.rules` (adds `system/`, backend-only).
7. One real upload end to end; then kill an execution mid-run and watch the sweep recover it.
