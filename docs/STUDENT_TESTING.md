# QA testing with other users: how the deployment runs (2026-11-30)

For the owner. The deployment is the one of `PHASE_9E_DEPLOYMENT.md` and
`PHASE_9G_VALIDATION.md`, open for registration since Phase 9I. A student QA project. Every step
here uses what already exists; there is no administrator screen and none is planned.

## 1. What is running

| | |
| --- | --- |
| Web app | https://aquatrack-web-beta.vercel.app (Vercel project `aquatrack-web`, team `1kirl`), open to anyone |
| API | https://aquatrack-api.vercel.app (Vercel project `aquatrack-api`) |
| Firebase | `aquaproject-ac6ab`: Auth (e-mail and password, open sign-up), Firestore and Storage in `us-central1`, bucket `aquaproject-ac6ab.firebasestorage.app`, the ordinary per-owner rules (`firebase/*.rules`) |
| Worker | Cloud Run job `aquatrack-worker-cpu`, project `aquatrack-9b-test-516210`, `us-central1`: 4 vCPU, 16 GiB, no GPU, 0 retries, 90 minutes |
| Worker image | `worker@sha256:237079a1d48121fff501c2cd8699b88f93544ed3f29493ab6cbd1360ffdd7620` (`cpu-9z`, commit `5bb0816`, engine 0.5.0, advice 1.7: frames of the video go to the AI provider with the measurements; `docs/PHASE_9Z_MULTIMODAL_VALIDATION.md`). Before it: `cpu-9x`, `sha256:c8d2d4f8fdb1e51b045ed3af95819e145966752e04e8e5b1584924a740894364` |
| Rollback image | `worker@sha256:96e86c319ae350e0a6d5a7052303ffe869be3951ddb213a405598d68ea0653f1` (`cpu`, commit `8605363`), kept for now |
| Scheduler | `aquatrack-sweep`, every 2 minutes, enabled |
| Source | https://github.com/jk0103/Aquatrack/tree/feature/aquatrack-production |

Removed on 2026-11-30 (owner's approval): the Phase 9D job `aquatrack-acceptance-cpu` and
the GPU image `worker:9b` (`sha256:3a52dd0a...`, 11.07 GB). A GPU image is rebuilt with
`worker/Dockerfile` (`RUNTIME=cuda`), `worker/cloudbuild.yaml` and `worker/phase9b.sh`. Still
there from the acceptance tests and not removed: the service account
`aquatrack-acceptance` and the bucket `aquatrack-9b-test-516210-acceptance-out`.

Rolling the worker back (no build, takes effect for the next job):

    gcloud run jobs update aquatrack-worker-cpu --project aquatrack-9b-test-516210 \
      --region us-central1 \
      --image us-central1-docker.pkg.dev/aquatrack-9b-test-516210/aquatrack-test/worker@sha256:96e86c319ae350e0a6d5a7052303ffe869be3951ddb213a405598d68ea0653f1

The older image lacks the clean-up of late writes for a deleted video
(`PHASE_9G_VALIDATION.md`, section 1); everything else is the same. Web and API are rolled
back in Vercel by promoting the previous deployment (listed in `PHASE_9G_VALIDATION.md`).

## 2. Access (open since 2026-11-30, owner's decision)

AquaTrack is a student development and QA project, with no commercial launch planned. The
earlier gates were removed on the owner's instruction:

- Vercel Authentication on the web project is off: the address opens for anyone.
- The API has no `AQUATRACK_ACCESS` and no `AQUATRACK_ALLOWED_UIDS`: any signed-in Firebase
  account is accepted. No list, no redeployment to add someone, no access claim.
- The ordinary rules (`firebase/firestore.rules`, `firebase/storage.rules`) are published:
  any signed-in account, its own data only.
- Registration is the app's own sign-up page (e-mail and password).

What still separates accounts, and was checked on the deployed site with a newly registered
account against another account's stored data: Firestore documents, analyses, advice and
profile 403; Storage listings and writes into another account's folder 403; the API's
routes on someone else's video 404. Clients still cannot delete or write analysis files
directly.

What open access means for cost: anyone who registers can start analyses (about $0.20 to
$0.30 each for a short clip, mostly the model call). The bounds are the ones in section 8
(20 analysis requests per account per hour, 180 s per video, one task, no retries); there is
no cap on the number of accounts. Pausing the scheduler does not stop uploads; to stop
all analysis, set `AQUATRACK_DISPATCH=off` on the API and redeploy.

The restricted mode still exists in the code for the separate school demonstration
(`AQUATRACK_ACCESS=restricted`); it is not used here.

## 3. Adding a tester

Give them the address. They register on the sign-up page and are taken through a short,
skippable profile set-up. Nothing has to be done by the owner.

## 4. What the student does

- **Upload**: "Analyze a swim". MP4, MOV or WebM, up to 500 MB and 180 seconds (longer is
  refused before any worker starts). Supported: freestyle, filmed under water from the
  side, the whole swimmer in the picture. Other views are analysed with limits or not at
  all, and the page says so.
- **Wait**: the video's page shows the stages by itself. In the two real runs a 10-second
  clip took about 7 minutes: about 2 to 4 minutes for the worker to start, 2 minutes of
  analysis, 1 minute for the coaching. The page can be left; the analysis carries on.
- **Result**: History, then the video. Measurements first, then the coaching card and its
  frames appear by themselves. "Measurements & evidence" holds the numbers and their limits.
- **Delete a video**: "Delete video…" on its page: the file, the pose data, the analysis,
  the advice and the frames go, and it cannot be undone.
- **Delete everything**: Profile, account deletion (asks for a confirmation phrase).

Tell students beforehand: the coaching is an AI model's reading of measurements, labelled
as suggestions; no coach has looked at the swim; the measurements were checked on a few
clips only; videos may show them and are stored in the project until they delete them.
Videos of minors need the consent the school requires; that is outside this document.

## 5. Removing a tester

1. They delete their videos or their whole account in the app (section 4). This is the
   supported way to remove data.
2. To keep an account out afterwards, disable or delete it in the Firebase console
   (Authentication, Users). There is no list to edit.

If the account was removed before its data: there is no owner-side tool. The data is in
Firestore (`videos` where `uid` is the student's, their subcollections, `profiles/{uid}`,
`training_plans` and `training_sessions` with that `uid`) and in Storage
(`videos/{uid}/`, `analysis/{uid}/`), and has to be removed by hand in the console. A
durable deletion queue is still an open item (`IMPLEMENTATION_STATUS.md`).

## 6. When something goes wrong

What the service does today, from the code and its tests; "seen online" marks what a real
run has shown.

| Situation | What happens | What to do |
| --- | --- | --- |
| Upload fails or is cancelled | The file goes to Storage first and the video's record is written only after it; a failed upload leaves no record and nothing is queued. The page shows the error. | Upload again. A partly uploaded file may remain in Storage under `videos/{uid}/`; it is never analysed. |
| Worker does not start | The API asks Cloud Run when the analysis is requested (seen online). If that fails, the sweep asks again after about 150, 300 and 600 s; after four requests the job fails as `no_worker` with a message to try later. | "Try again" on the video's page, where the page offers it. Check the job and the scheduler (section 7). |
| Worker crashes or is stopped mid-job | Its lease (120 s, renewed every 40 s) runs out; the job returns to the queue as interrupted and the next sweep starts a worker. At most 3 attempts per analysis, then it fails with a message. Not provoked online. | Usually nothing. After a failure: "Try again", where the page offers it. |
| Job runs too long | The worker stops its own job after 80 minutes (`timeout`) and Cloud Run ends the task at 90. Not reached online (the real runs took about 5 minutes). | Try a shorter clip. |
| The model call for the coaching fails or times out (300 s, no retry) | The advice is stored without AI suggestions, with the reason; the page says AI coaching was not run for this video. Measurements, interpretation and feedback are unaffected. If the worker dies during the call there is no advice at all: the page shows the waiting note for 10 minutes and then the result without coaching. | **There is no way to ask again online today**: the API has no model key by design, and the worker makes one call per analysis. Analysing the video again makes a new call (and a new inference). See below. |
| Frames arrive after the coaching | The page reads them again for a short while and shows them by itself (seen online, about 6 s). If the frame step fails, the coaching stays readable and the stage shows the video. | Nothing. |
| Video deleted while it is processed | During the analysis: the worker notices at its next step and stores nothing. After "ready": each late write is checked and removed again. Local and emulator tests only. | Nothing. |
| The same analysis requested twice | One job per video in the queue (a transaction); the API starts no second execution while one is starting or running (seen online: sweeps during a run started none). | Nothing. |
| An account was disabled in the console | Sign-in fails; a browser already signed in keeps working until its token runs out (up to an hour). | — |
| Scheduler stopped or failing | Uploads still start a worker directly. What is lost is recovery: a start that failed or a worker that died is not retried until the sweep runs again. | `gcloud scheduler jobs describe aquatrack-sweep --location us-central1`; resume it. |

**Failed coaching, recommended next step (not built):** a "Try the coaching again" button
on a result whose advice has no AI source, at most once per video, that queues an
advice-only job for the worker (the pose is already stored, so no inference). One model
call per press, counted against the existing per-swimmer limits. Never an automatic retry
loop: each call costs money and a persistent failure would repeat it.

## 7. Watching it

    gcloud run jobs executions list --job aquatrack-worker-cpu --region us-central1 --project aquatrack-9b-test-516210
    gcloud scheduler jobs describe aquatrack-sweep --location us-central1 --project aquatrack-9b-test-516210
    gcloud logging read 'resource.type="cloud_run_job" AND resource.labels.job_name="aquatrack-worker-cpu"' --freshness 1h --project aquatrack-9b-test-516210
    curl https://aquatrack-api.vercel.app/health/ready

One execution per upload is normal. Several executions with no uploads, or sweeps that do
not answer 200, are not: pause the scheduler (`gcloud scheduler jobs pause ...`) and look
at the worker's log. Pausing stops recovery only; uploads still work.

## 8. Costs

Observed (billing report of the account both projects use, read 2026-11-30 about 18:20
UTC): ₩0 charged for 1 to 29 November; ₩38 of usage in that period was covered by free
allowances. Usage is posted with a delay of up to a day or more, so the two image builds,
the two executions and image storage of 29 November may not be included yet. OpenAI is
billed separately and its usage page was not read. Vercel's usage was not read.

Expected, at list prices, before free allowances:

| | |
| --- | --- |
| One analysis of a 10 s clip | worker about $0.03 (about 310 s at $0.000104 a second) plus one advice call, $0.15 to $0.25 on earlier measured calls |
| A 180 s clip | up to about $0.50 of worker time, unmeasured |
| Stored images | two CPU images, about 9.8 GB, about $1.0 a month; $0.5 once the rollback image is removed |
| Scheduler, Firestore, Storage, Auth, Secret Manager, Vercel Hobby | within free allowances at this scale (about 21,600 sweeps a month, one small query each) |

The ₩5,000 budget alert on the compute project sends e-mail; it does not stop spending.
What bounds spending is in the service: one task per job, no retries, 90 minutes, at most
3 attempts and 4 start requests per analysis, and 20 analysis requests per account per
hour. There is no limit on who can register.

## 9. A different swimmer: test protocol (not run yet)

Three clips of other people were analysed on 2026-11-30 (`docs/PHASE_9L_VALIDATION.md`), none
filmed as below, so they showed failure modes and not accuracy. The protocol below has still
not been carried out: it needs a consenting swimmer's own footage.

Before uploading:

1. Permission to use the video for this test (and consent for a minor).
2. Freestyle, under water, from the side, camera level and still or moving with the
   swimmer, whole body in the picture, clear water, no other swimmer in front.
3. At least six full cycles of one arm (nine to compare start and end), without a turn;
   1080p or 720p, 25 fps or more, under 180 s.
4. Normal playback speed (slow motion is timed as if it were real), enough light to tell the
   arms apart from the body (dark suits against dark water swapped left and right), and the
   swimmer never touching the left or right edge of the picture during the cycles to be
   measured. Nobody else in the picture if it can be arranged.

On the result, write down, with the video open next to the page:

| Check | How | Pass |
| --- | --- | --- |
| The right swimmer was followed | "Following the swimmer": frames with a usable pose, frames following someone else | high share, 0 % someone else; otherwise the page must say the tracking is limited |
| Joints are where the body is | Step through the stage frames and a few moments of the video with markings on | shoulders, hips, near elbow and wrist on the body in the frames checked; note every miss with its time |
| Stroke cycles | Count the near arm's cycles by eye; compare with "Stroke cycles counted" and the times given | same count, each time within a frame or two of the mid-pull |
| The 12 measurements | For each: its status, and whether a value that passed its checks looks right in the video (body line, head, pull depth) | no value marked reliable that is visibly wrong |
| Limits are labelled | Arm angles, anything from few cycles, anything the view cannot show | marked limited or not measurable, with the reason; nothing filled in |
| Coaching is supported | For each suggestion: the measurement it cites in "What the coaching is based on", and its label | every claim traces to a listed measurement; tentative where the evidence is thin; no fault stated that was not measured |
| Understandable and useful | Ask the swimmer: what would you do next session? Was anything unclear or wrong? | recorded in their words, not scored |

Also record the upload-to-result time, the worker's execution time and whether the page
completed without a reload. One upload per swimmer is enough for this; a result that looks
wrong is a finding to keep, not a reason to upload again.

## 10. Not verified

Another swimmer; clips near the limits; a failed model call, a crash, a timeout or a
deletion race online; two uploads at once; several coaching topics with Previous / Next on
the real deployment; the half-second headline fix of 2026-11-30 on a real analysis (local
and emulator tests only). Licensing for a public release, privacy and legal review and
real-swimmer validation are open (`IMPLEMENTATION_STATUS.md`).
