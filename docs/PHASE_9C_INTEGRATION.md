# Phase 9C: Firebase, the API and the GPU project, connected without keys

Status (2026-11-29): **the code and the set-up script are written and tested locally. No
cloud resource of this phase exists: no service account, grant, secret, worker job,
federation pool or scheduler job has been created, and the API is not deployed.** What the
tests rest on is in section 7. The GPU itself has still never run (`PHASE_9B_EXECUTION.md`,
10c: the L4 quota is 0; a request is pending).

Owner's decisions this follows: Cloud Run GPU jobs with an NVIDIA L4 is final;
`aquatrack-9b-test-516210` is kept as AquaTrack's permanent GPU project; the Firebase
project stays separate and is connected to it; no long-lived service-account key unless
there is no alternative.

## 1. The flow (nothing new is queued anywhere)

    browser ─ upload ─▶ Storage (Firebase project)
       └─ POST /videos/{id}/analyze ─▶ API (Vercel)
                                        │ queue the job: the video document, in a transaction
                                        │ Dispatcher.request()  ─▶ Cloud Run Admin API, GPU project:
                                        ▼                           jobs.run on `aquatrack-worker`
                    GPU job (GPU project), as its own service account
                      preflight ─▶ claim (lease) ─▶ download ─▶ YOLO11m + RTMW-x ─▶ analysis
                      ─▶ interpretation ─▶ feedback ─▶ advice (one stored call) ─▶ frames
                      results to Firestore and Storage (Firebase project) ─▶ queue empty ─▶ exit
       ◀─ the result page listens to the video document, as it does today
    Cloud Scheduler (GPU project), every 2 minutes ─▶ POST /internal/dispatch/sweep (signed)

The queue, the lease, recovery, `no_worker`, the advice and the frames are the existing code
(`docs/GPU_DISPATCH.md`, `docs/ANALYSIS_JOBS.md`, `docs/ADVICE.md`, `docs/ADVICE_FRAMES.md`).
This phase adds only where the credentials come from and where the job lives.

## 2. Two projects, three identities, no key

| Identity (a service account in the GPU project) | Runs as | Granted | Where the grant is made |
| --- | --- | --- | --- |
| `aquatrack-worker` | the Cloud Run job (attached) | `roles/datastore.user`; `roles/storage.objectUser` on the one bucket | Firebase project |
| | | `roles/secretmanager.secretAccessor` on the secret `openai-api-key` | GPU project |
| `aquatrack-api` | the API on Vercel, by workload identity federation | `roles/datastore.user`; `roles/storage.objectUser` on the bucket; `roles/firebaseauth.admin` | Firebase project |
| | | `roles/run.invoker` and `roles/run.viewer` on the one job | GPU project |
| `aquatrack-scheduler` | Cloud Scheduler's signed token | nothing | none: the API checks the token's audience and e-mail |

- The worker is in the GPU project and its data in the Firebase project. A service account
  of one project can be granted roles on another project's resources; Google notes that the
  API in question usually has to be enabled in both projects (the script enables Firestore
  and Storage in the GPU project too). `FirebaseStore` names the Firebase project outright,
  so the worker never opens a database of the project it happens to run in.
- The API cannot change what the job runs: it has `run.jobs.run`, not
  `run.jobs.runWithOverrides`, and sends an empty body. It cannot read the secret.
- The worker cannot administer sign-ins. The scheduler's account can do nothing at all.
- The OpenAI key exists only as a Secret Manager secret, added by the owner at the keyboard
  (`phase9c.sh secret` prints the command); it reaches the worker as an environment
  variable. It is not in the image, the repository, Vercel or the API.
- Browsers are unchanged: they talk to Firebase with the security rules in `firebase/` and
  to the API with their Firebase ID token.

### The API on Vercel: federation (`src/aquatrack/api/gcp.py`)

`AQUATRACK_GCP_AUTH=vercel_oidc`. Vercel issues each deployment a short-lived identity token
(two hours for functions) and hands it to the function in the request header
`x-vercel-oidc-token` (and as `VERCEL_OIDC_TOKEN` in builds and local `vercel dev`). The API
exchanges it at Google's Security Token Service for a federated token and then for an access
token of `aquatrack-api`. Google decides whether to accept it, against the provider's own
condition: one Vercel team, one project, the production environment
(`owner:TEAM:project:PROJECT:environment:production`).

- One credential object per process serves Firestore, Storage, Firebase Auth administration
  and the Cloud Run launcher. A middleware gives it the request's token and renews the
  access token inside the request when it has run out, because Google's clients may
  otherwise refresh from a thread that has no request and so no token to exchange.
- Verifying a swimmer's Firebase ID token needs only the project id, no credential.
- Settings, with the names Vercel's Google Cloud guide uses: `GCP_PROJECT_NUMBER`,
  `GCP_WORKLOAD_IDENTITY_POOL_ID`, `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID`,
  `GCP_SERVICE_ACCOUNT_EMAIL`. `phase9c.sh print-env` prints all of the API's settings.
- Vercel documents this for Node; for Python its pages say only to read the header in a
  deployed function. google-auth's custom subject-token supplier (2.29 and later; 2.61 is
  locked here) is what makes the same exchange in Python. **Not verified against real
  Vercel and Google endpoints.**

Considered and not used: a service-account key in a Vercel environment variable (works
everywhere, but is exactly the long-lived secret to avoid; `config.validate()` refuses a
key file in production unless `AQUATRACK_ALLOW_SERVICE_ACCOUNT_KEY=1` says there is no
alternative); Vercel's own `vercel` Python package for reading the token (it adds a
dependency for one header).

### The sweep

Cloud Scheduler, one job in the GPU project, every two minutes: `POST
/internal/dispatch/sweep` with a Google-signed OIDC token whose audience is the API's origin.
The API accepts it only if the audience and the verified e-mail are the configured ones
(`AQUATRACK_DISPATCH_OIDC_AUDIENCE`, `AQUATRACK_DISPATCH_OIDC_EMAIL`; `dispatch.authorized`).
Vercel's own cron runs once a day on the Hobby plan, which is why the schedule is Google's.
A billing account has three scheduler jobs free; this uses one. No retries are configured:
the next run is the retry.

## 3. Configuration checks added (`api/config.py`, `api/gcp.py`)

In production: `AQUATRACK_WORKER_PROJECT` (earlier name: `AQUATRACK_GPU_PROJECT`) must be
set (the job is never assumed to be in the
Firebase project); `FIREBASE_STORAGE_BUCKET` must be set (no guessed bucket name); a key file
is refused; the federation settings must be complete, the project number numeric, the
service account an address; a key file together with the federation is refused. The
federation is refused locally and for the worker. Messages never repeat a value.

## 4. Set-up, in order (`worker/phase9c.sh`; prepared, never run)

Each step needs the owner's approval. From Cloud Shell:

    export GPU_PROJECT=aquatrack-9b-test-516210
    export FIREBASE_PROJECT=...            # the production Firebase project (owner to name)
    export FIREBASE_BUCKET=...             # its Storage bucket, as the Firebase console shows it
    export IMAGE=us-central1-docker.pkg.dev/aquatrack-9b-test-516210/aquatrack-test/worker@sha256:3a52dd0a4f4a2122bade8d23f650ce7f05ac0beba13e593ea26448533b9c1e43
    bash worker/phase9c.sh check            # read-only
    bash worker/phase9c.sh accounts         # APIs and the three service accounts
    bash worker/phase9c.sh firebase-access  # grants in the Firebase project
    bash worker/phase9c.sh secret           # empty secret; then the owner adds the key
    bash worker/phase9c.sh job              # needs the L4 quota
    bash worker/phase9c.sh job-access
    export VERCEL_TEAM=... VERCEL_PROJECT=...
    bash worker/phase9c.sh federation
    export API_URL=https://...              # after the API is deployed
    bash worker/phase9c.sh print-env        # the API's settings, for Vercel
    bash worker/phase9c.sh scheduler        # this is what makes it live
    bash worker/phase9c.sh status | pause | resume

Also needed and not scripted: the production Firebase project chosen by the owner (never
the school demonstration's); `firebase/firestore.rules` and `storage.rules` published to it;
the API deployed on Vercel with OIDC federation enabled for the project (entry point
configuration: `PRODUCTION_ARCHITECTURE.md`, section 3, item 1, still to do); a budget alert
that covers both projects.

Costs this adds: none while idle except the image already stored; Secret Manager and
Scheduler within their free allowances; each analysed video as estimated in
`GPU_DISPATCH.md`, section 7 (unmeasured).

## 4a. The execution target is a CPU job for now (2026-11-29, `docs/PHASE_9D_CPU.md`)

Google refused the L4 quota request. The worker job is therefore created with `TARGET=cpu`
(the script's default): job `aquatrack-worker-cpu`, 4 vCPU, 16 GiB, no GPU, 60 minutes, the
same image with `AQUATRACK_POSE_DEVICE=cpu`. A GPU job is `TARGET=gpu` (`aquatrack-worker-gpu`)
when quota exists; switching the product is `AQUATRACK_WORKER_JOB` on the API and nothing
else. Everything in this document about identities, grants and the sweep is the same for
both. Section 5 below describes the GPU job only.

## 5. What the GPU quota blocks, and what it does not

Blocked until the L4 quota for `us-central1` is granted: creating any GPU job (`phase9b.sh
create`, `phase9c.sh job`), therefore the acceptance test, `job-access` (needs the job) and
any real upload end to end. Not blocked: `accounts`, `firebase-access`, `secret`,
`federation`, deploying the API, and the scheduler (which would only find start requests
refused: do not enable it before the job exists).

A refused start is already handled: Cloud Run's refusal is `start_failed`, the job stays
queued, the sweep asks again after 150, 300 and 600 s, and after four requests the job fails
as `no_worker` with a message that asks the swimmer to try later.

## 6. Order of the first real runs

1. Quota granted: `phase9b.sh create`, one `run`, `status`, `fetch`, compare with the
   reference (`PHASE_9B_EXECUTION.md`). This is the first evidence about the GPU runtime.
2. The steps of section 4, with the same image.
3. One real upload through the deployed app; then cancel an execution mid-run and watch the
   sweep recover the job.

## 7. What has been tested, and what has not

Tested locally:

- `tests/test_gcp_auth.py`: the exchange request (Google's token endpoints answered by a
  FAKE transport), the token coming from the request before the environment, the clear
  failure without a token, one credential shared by Firestore, Storage, Firebase Admin and
  the launcher (FAKE clients), the middleware, and the configuration checks.
- `tests/test_emulator_backend.py`, through real Firestore and Storage in the emulator, with
  a FAKE Cloud Run Admin API and FAKE inference: an upload is dispatched once (four
  concurrent requests, one `jobs.run`, addressed in the GPU project, empty body); a sweep
  during the execution starts nothing; the worker claims, analyses, stores and releases; the
  owner can read the result and another account cannot; the next sweep is idle. And: a
  refused start (as with no GPU quota) leaves the job queued and counted, is not repeated
  at once, and is asked again after the job's wait.
- `tests/test_phase9c_package.py`: the script's grants, bounds and refusals, read as text;
  and that the settings it prints are exactly ones a production API accepts.
- The existing queue, lease, recovery and dispatch tests (`test_queue.py`,
  `test_dispatch.py`) and the web app's tests and browser journeys, unchanged.

**Not tested, because nothing exists to test it on:** a real token exchange between Vercel
and Google; that `roles/run.viewer` on the single job is enough to list its executions (if
not, the dispatcher falls back to the job leases, which is already handled, or the role is
granted on the project); the grants themselves; Cloud Scheduler's token against the deployed
API; Secret Manager delivering the key; the API on Vercel at all; anything on a GPU. A fake
passing says nothing about any of these.
