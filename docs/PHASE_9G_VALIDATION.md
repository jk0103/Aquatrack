# Phase 9G: the latest web app and worker, validated together online (2026-11-30)

One new image build, one new real analysis and one new advice call, as approved. Nothing was
cancelled, interrupted or deleted in the cloud. Restricted to two test accounts; not a
public launch.

## 1. Worker: nothing left behind for a deleted video

After "ready" the worker stores the interpretation, the feedback, the advice (a model call
of about a minute) and two sets of frames, outside the job's lease. A deletion during any of
them left the late document or image under a record that no longer exists
(`PHASE_9F_QA.md`, section 2, fixed the advice only). Now each of those five writes is
followed by one check (`jobs._keep_or_remove`): if the video is gone, or its deletion has
started, everything stored for it is removed again and the remaining steps are skipped
(`VideoGone`, a 404 for the API's own interpret and advice routes). A worker that finishes
the analysis itself after a deletion was already handled (`_finish` refuses and cleans up).

Tests, all local, with FAKE inference and a FAKE advice model:

- `tests/test_advice_frames.py`: the whole job with the deletion placed just before each of
  the five writes, video gone or deletion stopped part-way (10 cases); no model call after
  the deletion; a repeated deletion request; a deletion that failed part-way and is
  finished by the worker's next write.
- `tests/test_advice.py`: the advice step on its own (2 cases).
- `tests/test_emulator_backend.py`: through Firestore and Storage in the emulator, the
  deletion during the advice call and while the advice frames are stored: no document in
  any subcollection, no file under the video's folder, the video file gone.
- Already there and unchanged: interruption, lease loss, retries and recovery
  (`tests/test_queue.py`, `tests/test_dispatch.py`).

Not shown in the cloud: none of these races was provoked online.

## 2. Image and job

| | |
| --- | --- |
| Source | commit `81aee52` (archive sha256 `3028a0fdc7add4a2...`) |
| Build | Cloud Build `d9e96987-6454-48df-9f11-61334a5f1f6b`, `RUNTIME=cpu`, 17:25:12 to 17:48:52 UTC, success |
| New image | `worker:cpu-9g`, `sha256:5e86adcda33161fae9ed81947ba903e5dd628c77895c218a4af8718d01515d9d`, 4.9 GB |
| Job | `aquatrack-worker-cpu` now runs it by digest; 4 vCPU, 16 GiB, no GPU, 1 task, 0 retries, 90 minutes, 180 s and 5,400 frames, same account, settings and secret |
| Before | `sha256:96e86c319ae350e0a6d5a7052303ffe869be3951ddb213a405598d68ea0653f1` (`worker:cpu`), kept |

Rollback: `gcloud run jobs update aquatrack-worker-cpu --region us-central1 --project
aquatrack-9b-test-516210 --image
us-central1-docker.pkg.dev/aquatrack-9b-test-516210/aquatrack-test/worker@sha256:96e86c31...0653f1`.

Vercel, production deployments now and before: web `aquatrack-10l526kz7` (before this
phase `aquatrack-7pz2rp6ah`), API `aquatrack-a32m28wj1` (before `aquatrack-j6bhsmkyd`).

## 3. The one real analysis

`front_crawl_mirrored_720p.mp4`: Wikimedia Commons "Front Crawl Underwater" (CC BY-SA 4.0)
from 1.0 s for 10.0 s, mirrored and scaled to 1280x720, H.264, 250 frames. A file the cloud
had never analysed, with the swimmer heading the other way, but **the same swimmer as
before**: no suitable clip of another swimmer was at hand (the other public underwater
freestyle clips found on Commons are handheld and head-on, which is not the supported side
view; the 13 s original is over the browser tool's upload limit). Uploaded through the
deployed web app as test account 2, video `hx22z45fTVPpVwK1WmXI`, execution
`aquatrack-worker-cpu-wff5v`. No saved pose data was involved (`pose source: local`).

Times in UTC. Worker lines are from its log; page lines were recorded in the open page by
an observer, with no reload (one navigation entry from 17:53:55 to the end).

| | |
| --- | --- |
| 17:53:55 | page open: "Waiting to start" |
| 17:55:49 | container started |
| 17:57:25 / 17:57:37 | worker up / claimed the job; page: "Starting", "Loading your video", "Finding your body position" |
| 17:59:42.67 | worker: analysis ready (`grade=good`); 125 s for download, 250 frames of YOLO11m + RTMW-x and the measurements |
| 17:59:42.85 / 17:59:43.32 | page: result shown / "Preparing your coaching" |
| 18:00:35.00 | worker: OpenAI answered (one call, 200) |
| 18:00:36.07 | page: the coaching card, by itself |
| 18:00:36.99 | worker: advice frames stored (1 suggestion, 3 frames) |
| 18:00:42.5 to 18:00:44.2 | page: the frames and "Play from", by themselves |
| 18:00:57 / 18:01:01 | worker stopped after 1 job / execution succeeded (312 s) |

About 7 minutes from the upload to the complete page. Between 18:00:35.6 and 18:00:36.1 the
page showed "No clear technique issue in this clip" before the card: the advice was named
on the video document and not read yet. Fixed in the web app afterwards (nothing is said
about the coaching in that moment); tested on the emulator, **not seen on a real analysis**.

Requests from the page: the frames were found on a repeated read (about 6 s after the
advice), and the reads then stopped. The Firestore SDK's own listen channel accounts for
most requests on the page. Nothing the page does calls a model; the worker's log shows
exactly one OpenAI request for this video, and two executions exist in total, one per upload.

## 4. What the result says, and on what

- Measured: tracking good (100 % of 250 frames), stroke rate 23.9 cycles/min from 3 cycles
  (reliable), 11 of 12 measurements made (8 passed their checks, 3 limited).
- Deterministic interpretation: no issue, no priority. Nothing was invented to fill the card.
- The card: one AI suggestion, labelled "AI suggestion · tentative": "Keep the reach;
  explore the transition into the catch". It rests on the reach-to-catch interval of the
  three right-arm pulls (0.68, 0.88, 0.80 s; one frame is 0.04 s) while reach distance
  repeated (0.92, 0.93, 0.91 trunk lengths). The text itself says it is a first indication
  from 3 cycles, not an established habit, and that the timings do not show the hand
  stopped. The frame label ("Catch begins 0.68 s after reach") is that measurement; the
  joints at full reach are drawn hollow as the model's estimate.
- So: a possible improvement on limited evidence, shown as such; not a reliably measured
  fault. Whether the advice is right for this swimmer is not something this test shows.

## 5. The page with the stored result (deployed, test account 2)

History lists the upload with its metadata and "Analyzed"; the heading names the swim; the
card has the main-focus label, the instruction and the drill; choosing the second frame
changes the stage (0:04.60, cycle 2), the note and the play button together; markings hide
and show; "Play from" moves the player to 4.60 s and plays; "Measurements & evidence" is
folded. Previous / Next does not appear (one suggestion); with several topics it is covered
by the emulator browser tests only. Logging out and the protected routes were checked in
9F. The sign-in and sign-up pages now say "AquaTrack is in testing and open to invited
accounts only." outside the school demonstration; the restriction itself is unchanged.

## 6. Scheduler and costs

`aquatrack-sweep`: 50 requests since it was enabled, all 200; two executions in total, one
per upload. Observed in the billing report (read 18:05 UTC, both projects' account): ₩0
for 1 to 29 November, including ₩38 of usage covered by free allowances. Usage is posted
late, so today's second build and execution may not be in it. OpenAI's usage page was not
read. Estimates at list price: this execution 312 s, about $0.03; the build as before
($0.10 to $0.20 or free minutes); one advice call $0.15 to $0.25; three stored images
about 21 GB, about $2.1 a month until the old ones are removed.

## 7. Old images: plan, nothing deleted

- `worker:9b` (`sha256:3a52dd0a...`, 11.07 GB): used only by `aquatrack-acceptance-cpu`,
  the Phase 9D acceptance job, by tag. That job's purpose (the same clip against the saved
  reference pose on Cloud Run) can be served by the CPU image; the GPU acceptance needs
  quota that was refused. Plan, on approval: delete the job `aquatrack-acceptance-cpu`
  (or point it at the CPU image), then delete `worker@sha256:3a52dd0a...`. Saves about
  $1.1 a month.
- `worker:cpu` (`sha256:96e86c31...`, 4.92 GB): the rollback image. Keep until the new
  image has run a few more analyses, then delete on approval: about $0.5 a month.

## 8. Not shown

Another swimmer; a video near 180 s or 5,400 frames; a cancelled or timed-out execution, a
failed advice call or a deletion race online; two uploads at once; several topics with
Previous / Next on the real deployment.
