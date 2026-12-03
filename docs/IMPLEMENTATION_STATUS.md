# Implementation status (2026-11-16, after Phase 7)

One list of what exists and how far each part has actually been checked. **Passing tests do
not make the application production-ready.** Launch blockers are in section 3.

Status words used below:

1. **Tested** — implemented, automated tests, and exercised in the browser against the emulators
2. **Synthetic only** — implemented, but its logic has only run on labelled synthetic data
3. **Emulator only** — implemented and tested, but never against a real Firebase project
4. **Partial** — some of it is missing
5. **Mock** — placeholder or example content, labelled as such
6. **Blocked: infrastructure** — cannot be completed without infrastructure that is not approved
7. **Blocked: validation** — works as software; what it claims has not been scientifically validated

Everything runs only against the Firebase emulators, so status 3 applies to every row that
touches Firebase; it is not repeated in each line.

## 1. Features

| Area | Feature | Status | Notes |
| --- | --- | --- | --- |
| Accounts | Sign up, log in, log out (Firebase Auth) | 1, 3 | Email and password only. No email verification, password reset screen or MFA |
| Accounts | Account deletion | 1, 3 | Emulator, disposable accounts. Production needs: section 3 |
| Profile | Onboarding survey, profile, goals, target, personal bests | 1, 3 | Self-reported; never analysed beyond level and goals |
| Profile | Training preferences | 1, 3 | |
| Upload | Direct upload to Storage with owner, type and size rules | 1, 3 | Type is the browser's claim; the worker checks the file itself |
| Inference | Pose from saved files (`precomputed`) | 1 | **Development fixture, not inference.** Real model output for 3 public clips |
| Inference | Pose from the models on the worker (`local`) | 4, 6 | Prepared in Phase 8: verified model loading, start-up preflight, container, acceptance test and budget. **Still never run: no real inference in the worker.** Needs the owner's approval of licences, provider and budget |
| Inference | Remote inference service (`remote`) | 5 | A stub that reports "not available" |
| Jobs | Durable queue, leases, recovery, cancel, timeout, limits | 1, 3 | Tested with fake inference adapters and in the Firestore emulator; never under real load or on a second machine |
| Jobs | Standalone worker process (`python -m aquatrack.worker`) | 1 (logic), 6 (deployment) | Same code as the embedded worker; not run as a separate deployed service |
| Jobs | Automatic start of a separate worker and reconciliation (`docs/GPU_DISPATCH.md`) | 1, 3 (logic), 6 (cloud) | Fake launcher and fake inference in unit and emulator tests; run for real on the Mac with a separately started worker process on the CPU. **The Cloud Run launcher has only met a fake HTTP session: no cloud job, container or GPU has run** |
| Analysis | Pose cleaning, quality grade, stroke cycles | 1, 7 | Compared with manual annotation on 2 real clips (`docs/PHASE2_VALIDATION.md`) |
| Analysis | Biomechanics metrics with per-metric reliability | 1, 7 | 12 metrics (catch forearm angle added 2026-11-18, point accuracy checked on SWIM-360); freestyle, underwater side view only |
| Analysis | Other strokes, above-water or oblique footage | 4 | Reported as limited or not measurable |
| Interpretation | Observations, issue candidates, priorities | 2, 7 | On real clips: observations only, zero issues. Issue rules and priorities only ran on synthetic data |
| Feedback | Five categories, checkpoints, references | 2 (issues), 1 (observations) | Evidence library: 10 sources, abstracts only |
| Feedback | Strong-swimmer reference hints (catch, elbow, pull depth, head) | 2, 7 | 3 public clips measured locally; orientation only, never a finding (`docs/REFERENCE_SWIMMERS.md`) |
| Feedback | Rewording by an OpenAI model | 2 (mocked) | Off by default. **No real call has ever been made**; account access and real output unverified |
| History | Upload list, filters, detail page, video deletion | 1, 3 | |
| History | Result page in the example's layout, with problem frames from the swimmer's video (`docs/PROBLEM_FRAMES.md`) | 1, 3 (empty case), 2 (frames) | Real clip through the worker in the emulator: no priority, so no frames (the intended result). Frames and arrow placement checked on real frames and real saved pose only with a SYNTHETIC priority. Frames are not remade on `POST /interpret` |
| History | AI suggestions on frames of the video with a targeted skeleton overlay; one topic at a time on the stage (`docs/ADVICE_FRAMES.md`) | 1, 3, 7 (two clips, by eye) | Moments chosen by code from the suggestion's citations. Looked at in a browser on two public clips with two stored real advice answers; a measured priority only as a SYNTHETIC one. Joint placement not validated beyond those clips |
| History | Session comparison, progress series, checkpoint follow-up | 2 | No real swimmer has two comparable sessions; on the real pair the answer is "not comparable" |
| Training | Activity library with checked sources | 1, 7 | 14 activities; nothing tested on swimmers |
| Training | Goal-based single session and 7-day plan | 1, 7 | |
| Training | Analysis-based recommendations | 2 | Only with synthetic findings |
| Training | Edit, reschedule, complete, skip, cancel, regenerate, versions | 1, 3 | Conflict protection added in Phase 7 |
| Calendar | Month and week view of stored sessions | 1, 3 | No reminders, no external calendar |
| Home | Uploads and this week's training | 1 | Time chart and feedback card below are **Mock** (labelled Example) |
| Progress | Measured progress, recorded training | 1 / 2 | Race-time chart at the bottom is **Mock** (labelled Example) |
| Feedback page `/feedback/[id]` | Example feedback | 5 | Entirely example content, labelled; real feedback is on `/history/[id]` |
| Profile | Headline stats | 5 | Example, labelled |
| Security | Ownership in rules and in the API, limits, rate limiting | 1, 3 | Review in `docs/SECURITY_REVIEW.md`; no external penetration test |
| Operations | Environments, config validation, health checks | 1 | No deployment exists |

## 2. What "tested" rests on

| Kind of check | What it shows | What it does not show |
| --- | --- | --- |
| Unit and service tests (pytest, in memory) | Rules are followed, edge cases handled | Anything about real swimmers |
| Emulator tests (security rules, Firestore transactions, Auth) | Ownership, atomic claims, deletion | Behaviour of a real project, quotas, indexes, latency |
| Browser journeys (Playwright, 8 tests) | The main screens work end to end | Rendering on phones, accessibility, load |
| Real-pose regression (3 public clips, saved model output) | The pipeline gives stable numbers on real pose data | That inference works on a new upload |
| Fake inference adapters | Worker orchestration | Model speed, memory, failure modes |
| Mocked OpenAI answers | Validation and fallback | What the real model writes |

## 3. Blockers before the free application can be opened to users

AquaTrack is permanently a free, noncommercial student project (owner's decision,
2026-11-16); there is no commercial launch. "Launch" below means opening the free
application to the public. Being noncommercial removes none of these by itself.

| # | Blocker | Kind |
| --- | --- | --- |
| B1 | The inference worker is prepared but has never run the models. The first run is packaged and waits for five approvals (`docs/PHASE_9B_EXECUTION.md`); the end-to-end stage then needs a Firebase project | Infrastructure, approval |
| B2 | Ultralytics YOLO11: by its publisher's pages a hosted service needs the whole project open-sourced under AGPL-3.0 or a paid licence, free or not. Fitting route for this project: AGPL-3.0, after contributor rights are confirmed and the owner approves. Not done (`docs/MODEL_LICENSING_DECISION.md`) | Licensing, decision |
| B3 | RTMW-x checkpoint: no stated terms; at least six of its fourteen training datasets are non-commercial or research-only. A noncommercial project is within the wording of those restrictions, but the publisher has confirmed nothing; ask before a public release | Licensing, unresolved |
| B4 | No licence file in the repository (none is added without contributor rights confirmed and explicit approval); the hero photo's source is not recorded | Licensing |
| B5 | No production Firebase project, backups, retention policy or deletion of backups and logs | Infrastructure, privacy |
| B6 | No legal review: privacy policy, terms, consent for videos of minors, data processing agreements | Privacy |
| B7 | Account deletion depends on the user's request finishing; no background reconciliation | Privacy |
| B8 | Rate limits are per process; no shared limiter, no abuse monitoring, no App Check | Security |
| B9 | No email verification, password reset flow or MFA | Security |
| B10 | Technique findings, comparison thresholds and training plans are not validated on real swimmers | Validation |
| B11 | OpenAI integration never run against the real API | External service |
| B12 | No monitoring, alerting, error tracking or on-call path | Operations |

B2 and B3, update 2026-11-16: the owner reports permission from Ultralytics and the relevant
RTMW-x parties for this noncommercial student project. The written confirmations have not
been reviewed, so both stay open as "permission reported; scope not verified"
(`docs/MODEL_LICENSING_DECISION.md`, section 0.1). They close, use by use, when the written
scope has been read: private development and cloud GPU inference first, free public
deployment separately.

None of B1 to B7 can be closed by more code on this machine.

## School demonstration (2026-11-16)

Account-restricted demonstration on saved pose data for the approved public video:
implemented; unit-tested; emulator-tested (restricted rules, backend gate); browser-tested
locally (`frontend/e2e/demo.spec.ts`). **Not deployed and not tested in any cloud.** It is
not real inference on a new upload and does not change the status of Phase 9B or of the
licensing blockers. Plan, costs, blockers and approvals: `docs/SCHOOL_DEMO_DEPLOYMENT.md`.

## Hybrid advice (2026-11-27)

Motion profile, model interpretation (`gpt-6.2-astra`), deterministic checks, fallback,
storage, API route and the Advice section of the result page: implemented; unit-tested with
a fake model; run end to end with three real model calls on saved pose data (two public
clips, one synthetic swimmer). Off by default. **Not validated for accuracy on real
swimmers; not deployed.** Details and limits: `docs/ADVICE.md`.

## Phase 9B and 9C (2026-11-29)

9B: the worker image **built** in the GPU project `aquatrack-9b-test-516210` (Cloud Build,
28 minutes; model files identical to the development copies). Creating the GPU job was
refused: the L4 quota is 0 and a request is pending. **No GPU has run; nothing about the GPU
runtime is verified** (`docs/PHASE_9B_EXECUTION.md`, 10c).

9C: the integration of the Firebase project, the API and the GPU project is implemented and
tested locally with the emulators, a fake Cloud Run API and fake inference: one credential
source without key files (`api/gcp.py`: Vercel OIDC federation for the API, the attached
service account for the worker), production checks for the two projects, and the prepared
set-up script `worker/phase9c.sh`. **Nothing of it exists in the cloud and none of it is
verified against real Vercel or Google endpoints** (`docs/PHASE_9C_INTEGRATION.md`).

9D (same day): Google refused the L4 quota. The worker's execution target is explicit
(`AQUATRACK_POSE_DEVICE`), and **one real execution on a Cloud Run CPU job ran YOLO11m and
RTMW-x on the public reference clip: 328 frames, 228 s, within tolerance of the saved
reference** (`docs/PHASE_9D_CPU.md`, section 5). Verified with real data on that one clip
only. The production worker job, the Firebase connection and the API are still not created
or deployed.

9E (same day): prepared, not deployed. The production Firebase project `aquaproject-ac6ab`
was found empty (no app, no Authentication, no Firestore database, no Storage bucket).
Implemented and tested locally: videos over 180 s refused before a worker starts, a frame
limit with its own message, a 90-minute CPU task with an 80-minute job limit and a task
budget, long-job lease handling (fake clock), a CPU-only image variant (not built) and the
Vercel entry point, configuration and upload allowlist.

9E deployment (2026-11-29/30): the Firebase project, the CPU worker job, the two Vercel
projects and the scheduler exist, restricted to two test accounts behind Vercel
Authentication. **One real analysis went through the whole online flow** (upload in the
deployed web app, Firestore queue, Cloud Run CPU job, YOLO11m + RTMW-x, one OpenAI advice
call, frames, result page; about 7 minutes; `docs/PHASE_9E_DEPLOYMENT.md`, section 7).
Verified with real services, one public clip. A second account was refused the first one's data
(rules 403, API 404). Not shown yet: recovery after a cancelled execution, long videos, another swimmer. Not a
public launch.

9F (2026-11-30): QA of that deployment (`docs/PHASE_9F_QA.md`). Fixed in the web app and
deployed: frames and a waiting note for coaching that is stored after the result (tested
with fakes and on the emulator, not yet seen on the real deployment). Fixed in code, not in
the deployed worker image: advice left behind for a video deleted during the model call.
The old GPU image was kept because the 9D acceptance job still names it.

9G (2026-11-30): late writes for a deleted video are removed at every step after "ready"
(local and emulator tests with fakes); the worker image was rebuilt from `81aee52` and the
CPU job runs it by digest. One more real analysis online (a new file, the same swimmer):
the waiting note, the advice and its frames appeared on the open page without a reload
(`docs/PHASE_9G_VALIDATION.md`). Fit for controlled testing by a few invited accounts; not
validated on other swimmers and not a public launch.

9H (2026-11-30): the branch is on GitHub; the 9D acceptance job and the GPU image were
removed; how to run testing with invited students, what happens on failures, costs and the
protocol for a different swimmer are in `docs/STUDENT_TESTING.md`. Open for the owner:
Vercel Authentication on the Hobby plan admits one external user, so several students
cannot reach the web app until that is decided.

9I (2026-11-30): the owner's direction is a student development and QA project. Access is
open (no Vercel Authentication, no allowlist, ordinary per-owner rules; verified on the
deployed site with a newly registered account), and every page except the approved result
page was redesigned on one shared system with no example content left
(`docs/PHASE_9I_UI_ACCESS.md`). Deployed; browser tests updated and passing locally.

9K + 9L (2026-11-30): Home is a dashboard and Progress is balanced (deployed, `2823bbc`).
Three real analyses online on clips of three other people (open water in a wetsuit, a
head-on pool clip, a short slow-motion pool clip): all three finished; none was the
supported setting, so **accuracy for other swimmers in the supported setting is still not
validated**. Found: left/right arm swaps on a dark wetsuit made one stroke rate about 28 %
too high (labelled limited). Fixed in code with tests, **not in the deployed worker**: a
half cycle is no longer trusted when the other arm did not pull inside it; the level source
is named for what it is; the page no longer says "no clear technique issue" on thin
evidence (this one is deployed). Open defects and the full record:
`docs/PHASE_9L_VALIDATION.md`.

9M (2026-11-30): the defects of 9L were corrected where the saved data supports a rule
(engine 0.2.0): frames with the swimmer partly outside the picture are not a valid pose and
are not measured; a clip where the box moved between people is held at limited; a count of
one or two cycles is limited; advice about timing needs three reliable cycles. Implemented;
tested on synthetic swimmers; recalculated on the saved real poses (reference clips
unchanged, the three 9L clips corrected as intended); **not exercised by a cloud analysis**.
Not solved: limb swaps on low-contrast clothing, choosing among several swimmers, slow
motion. Accuracy in the supported setting is still not validated.
`docs/PHASE_9M_RELIABILITY.md`.

9N (2026-11-30): the 9M image ran once online (execution `sz7dv`, engine 0.2.0) on the clip
with the wrong stroke rate: 25.9 /min limited (33.5 before, about 26 by hand), tracking
limited with 22.2 % of frames partly outside the picture, no AI suggestion. Verified with
real cloud inference for this one clip only; limb swaps are still in the pose.
`docs/PHASE_9N_ACCEPTANCE.md`.

9O (2026-11-30): tracking is graded on the swim window and a change of the person followed
holds measurements back only inside the stroke cycles (engine 0.3.0, image `cpu-9o`).
A private pool clip of a different swimmer, side view: 24.1 cycles/min against about 23.6
by hand; under 0.2.0 everything was limited because of people on the deck at the start and
end of the clip, under 0.3.0 the two timing values, rhythm, legs and head are reliable and
five others limited for their own reasons. Tested on synthetic swimmers, replayed on all
saved poses (reference values unchanged), and run once online with the same result.
Timing agrees with one hand count on one clip; angles and depths remain unvalidated.
`docs/PHASE_9O_SWIM_WINDOW.md`.

9P (2026-11-30): a suggestion carries a code-computed comparison (values by cycle, typical,
the one that stands out, reasons to doubt it), the frames show those cycles and name their
values, and the coaching card shows the observation with its numbers, the comparison and
what to try. Implemented; tested with hand-made profiles and a synthetic swimmer; shown in
a browser on a stored result with its stored model answer replayed. The web app is
deployed; **the worker part and the new prompt are not in the deployed image, and the
model has never answered the new prompt**. `docs/PHASE_9P_COACHING_EVIDENCE.md`.

9Q (2026-11-30): the 9P worker changes are in image `cpu-9q` and ran once online. The model,
under the new prompt, made no suggestion on the pool clip: it named the longer interval
(0.83 s against a typical 0.38 s) as uncertain. So the comparison reached the model and was
used correctly, and **the coaching card with its comparison and linked frames has still
not been produced online** (local replay only). A measured difference without a suggestion
has no frames. `docs/PHASE_9Q_COACHING_VERIFICATION.md`.

9R (2026-11-30): a clear measured difference is stored as an observation of its own, with
frames, whether or not anything is suggested, and the page shows it as "Movement
observation" under a header that still says nothing is recommended. Implemented; tested
with hand-made profiles, a synthetic swimmer and, in a browser on the emulator, the stored
zero-suggestion result replayed. The web app is deployed; **the worker part needs a
rebuild, so no stored result has an observation yet**. `docs/PHASE_9R_OBSERVATIONS.md`.

## Result page redesign (2026-11-29)

The result page now leads with the chosen topic (title, one instruction), then the stage,
then one coaching card beside the original video; measurements, evidence, stroke data and
session details are folded into "Measurements & evidence"; general practice and the
separate feedback, suggestions and "what looks consistent" cards are no longer on the page.
Implemented; unit-tested (`frontend/tests/stageTopics.test.ts`, `advice.test.ts`);
checked in a browser on emulator data (`frontend/e2e/stage_review.spec.ts`,
`journeys.spec.ts`) with saved pose data and two stored real model answers. The
three-suggestion and measured-priority cases are hand-made test data. **Not checked with
swimmers; the wording of stored advice still contains numbers (shown under "Why this
suggestion"); not deployed.** Layout: `docs/ADVICE_FRAMES.md`.

Topic navigation (2026-11-29, later the same day): the tabs on the stage were replaced by
Previous / Next in the coaching card. Implemented; tested in the browser on desktop and
phone widths (`frontend/e2e/stage_review.spec.ts`) with one real suggestion and with
hand-MODIFIED / SYNTHETIC data for two and three topics. Not checked with swimmers.
The page heading is now the swim itself (stroke · distance, date, camera) and stays the
same; the topic's title, label and instruction moved into the coaching card. Tested the
same way.
Playing from a frame is now one button on the original video's own heading, following the
chosen frame and topic; the buttons on the stage and in the card were removed. Tested the
same way (times checked against the frame's own time, desktop and phone widths).

## Phase 9U: result page on the 9T documents (2026-11-30)

`docs/analysis-9u/RESULTS_UI.md`. The result page shows an overview, every finding on a card
of its own (recommendations and observations, no fixed number, each tied to its own frames)
and the four technique areas with all twelve measurements. Implemented; unit-tested on the
9T example documents; tested in a local browser against the emulator at 1440 / 1280 / 768 /
390 px, light and dark, on synthetic test data and on one private pool clip's saved pose put
through the 9T code. Not verified with real data online: no 9T document has come from the
deployed worker, and no model has answered the 9T prompt, so several real recommendations
on one swim have not been seen. Not deployed.

## Phase 9V: 9T and 9U on one branch (2026-12-01)

`docs/analysis-9v/INTEGRATION.md`. `feature/aquatrack-integration-9v` is
`feature/aquatrack-production` plus the 9T backend and the 9U result page, merged without
conflicts, with the example documents made consistent and missing frame pictures explained.
Tested locally (backend with emulators, frontend checks, browser on seeded results). Not
merged into the shared line, not deployed; the worker online is still `cpu-9q`.

## Phase 9W: deployed, one real run (2026-12-01)

`docs/PHASE_9W_DEPLOYMENT.md`. Worker image `cpu-9w` (engine 0.4.0), API and web deployed
from `d1d7796`; one real clip through the deployed flow stored analysis 1.3 with four
domains and twelve measurements, advice 1.5 with two observations and their frames, and the
new page showed them. Verified with real data: the documents and the page, on one clip. Not
verified: a real recommendation (the model's one suggestion was refused by a defect in the
reference check, corrected in the code as advice 1.6 and not deployed), and several
recommendations on one swim.

## Phase 9X: reference check corrected, a real recommendation shown (2026-12-01)

`docs/PHASE_9X_VALIDATION.md`. Advice 1.6 in worker image `cpu-9x`. The 9W refusal was
reproduced on the stored profile (same digest) and the stored pieces; the corrected check
accepts a reference into the comparisons by cycle only when the path exists. Verified with
real data: one run in which the model's one suggestion was accepted and shown with its
comparison, frames and drill, beside two observations. Not verified with real data: several
recommendations in one answer; a refusal under 1.6 (tests only). Open: the frames of a
finding about cycle duration show another interval than its numbers.

## Phase 9Y: vision-first coaching (2026-12-01)

`docs/VISION_COACHING.md`. Advice 1.7, frames 1.4, analysis schema 1.4, engine 0.5.0: the
model is shown a time-ordered sample of frames with the measurements; findings rest on what
was seen, what was measured, or both; what was seen is checked against the frames sent; the
result page names the evidence source and shows seen findings with plain frames; the frames
of a measured finding follow its own numbers (9X mismatch); an experimental level reference
for the body line. Implemented and tested with drawn frames and hand-written answers. Not
verified with real data: no model has been called with frames. Not deployed (online:
`cpu-9x`, advice 1.6).

## Phase 9Z: the first real request with frames (2026-12-01)

`docs/PHASE_9Z_MULTIMODAL_VALIDATION.md`. Worker `cpu-9z` and the web app deployed from
`5bb0816`. One real run on the pool clip: 36 frames and the measurements in one request;
three suggestions (arm, rhythm, body position), an area review of five areas, all kept;
shown on the deployed page with the frames as filmed. Verified with real data: that the
pipeline works end to end, and, by one reader's comparison of frames and claims, that the
answer described what the frames show. Not verified: accuracy beyond that one review, a
finding from pictures alone, a refusal under 1.7, another swimmer.

## Phase 10A: claims and their evidence (2026-12-01)

`docs/PHASE_10A_CLAIM_EVIDENCE.md`. Advice 1.8 (local, not deployed): a measurement counts as
support for a seen claim only when it measures the same body part at the same moment; the
card's headline comparison is about the claim's own cycles; frames named in the text are
the ones shown; how sure a finding is is stored in four parts. Checked on the real 9Z
answer by a local recheck (no model call). Online is still advice 1.7 (`cpu-9z`).

## Phase 10B: advice 1.8 deployed (2026-12-01)

`docs/PHASE_10B_RELEASE.md`. Worker `cpu-10b` and the web app from `bb775f6`. Stored results
(9Z, 9X, 9Q) read correctly on the deployed page. A 1.8 document from the deployed worker
and an answer to prompt `2026.12-2` have not been produced yet.

## Phase 10C: validation on another swimmer, prepared (2026-12-01)

`docs/PHASE_10C_VALIDATION_PLAN.md`. No suitable recording of a different swimmer is on this
Mac; the plan says what recording is needed, the review checklist, the one-run procedure and
its cost. `scripts/review_sheet.py` writes a reviewer's worksheet from a saved result.

## Phase 10D: GPT visual findings drawn on their frames (2026-12-02, local)

`docs/PHASE_10D_VISUAL_FINDINGS.md`. Advice 1.9 (prompt `2026.12-3`): the model may mark body
points, lines and a callout on the frames it cites; checked, stored with their source. Frames
1.5: a seen finding's frames carry the pose model's points, the model's points where the pose
has none, or both (one limb from one source), and a callout. Implemented and tested (unit and
browser, on the real 9Z result and hand-placed marks in the model's format). Not deployed; no
model has answered prompt `2026.12-3` yet, so model-placed marks have not been seen.

## Phase 10E: checked joint marks, short coaching cards, Previous / Next (2026-12-02, local)

`docs/PHASE_10E_COACHING_CARDS.md`. Frames 1.6 (joint checks for both sources, conflict
resolution, outlined area as the last resort), advice 1.10 / prompt `2026.12-4` (short
headline, observation and cue), the result page's one-card coaching with Previous / Next and
measurement notes. Implemented and tested (unit, browser on the real 9Z result with
hand-placed marks). Not deployed; no model has answered prompt `2026.12-4`; no stored record
was changed.


## Phase 10F: results, practice, progress and home revised from the owner's review (2026-12-02, local)

`docs/PHASE_10F_UI_REVISION.md`. One finding sequence on the result page (recommendations, then
measured differences), the technique area in large type, no source or certainty badges (said
once in words; kept in the detail and the data), the card and the original video side by side,
"View detail" to the finding's own detail in "What was measured" (with a label legend), the
week's practice above it with its sessions listed. Practice cards show their own description.
Progress leads with three indicators and keeps sprint, endurance and technique swims apart
(optional kind of swim at upload, `SessionInfo.swim_type`). Blue card tones on Home (the
hover replay was removed at the owner's request). Implemented and tested (unit, pytest, browser on the real 9Z result at 390
and 1440 px). Not deployed; the deployed worker does not yet store the kind of swim with an
analysis (the progress API reads it from the video record, so it works without that).

## Phase 10G: swim logging, performance progress and one history (2026-12-02, local)

`docs/PHASE_10G_SWIM_LOGGING.md`. "Add a swim" with Analyze video and Log swim; distance and time
required for every new swim (Firestore rules and backend); `swim_logs` written by the backend
only; videos and logged swims in one History with a record page (edit, delete); Progress by
comparable swims with pace, distance per stroke where strokes were counted and rhythm from
videos only. Implemented and tested (pytest, emulator rules, unit, browser with a fresh
emulator account and the public test clip's saved pose data). Not deployed: the deployed
Firestore rules and API do not have it yet, and uploads from the deployed web app would need
both to be deployed together.

## Phase 10G deployed (2026-12-01 UTC)

`docs/PHASE_10G_DEPLOYMENT.md`. API `aquatrack-e71q8e8fq` (`c291036`), web `aquatrack-1whrbvcxs`
(`ff34c92`), Firestore rules at `ff34c92`, worker `cpu-10g` `sha256:008d3ad7…`. Checked online:
manual logging, History, record page, edit, delete, Progress groups and privacy with two QA
accounts; one real analysis of the pool clip with advice 1.10 / frames 1.6 / prompt `2026.12-4`
(three suggestions kept, seven model marks all usable, no fallback needed). Its distance and time
were form-test values, not a real result.

## After the 10G release (2026-12-02, local)

`docs/POST_10G_FIXES.md`: labels from what is drawn (frames 1.7), the filmstrip loads at once
with priorities, same-day swims numbered on the pace chart, Docker build order and a registry
layer cache (not built). Deployed revisions differ from `32ec66d` only where the worker does
not run the code. Not deployed.

## Post-10G fixes deployed (2026-12-01 UTC)

`docs/POST_10G_RELEASE.md`. Web `aquatrack-hnkrjndwj`, API `aquatrack-539u8kjv5`, worker
`cpu-post10g` `sha256:c6808985…` (frames 1.7), source `98b4bed`. First cache-enabled build: 33 min,
of which 14 min loading the image into Docker; cache written. Labels, same-day labels and the
filmstrip checked online, read only; the filmstrip change gave no measurable gain (the slow part
is before the frames).

## Phase 10H: results loading and the worker build (2026-12-02, local)

`docs/PHASE_10H_LOADING_AND_BUILD.md`. The advice frames are read with the advice; the video
waits for the first frame; filmstrip copies for new analyses (frames 1.8, worker change, not
built). Measured locally against the production result: first frame 5.3 → 4.4 s (median).
Cloud Build pushes once from BuildKit and reports its digest; the release script moves the job
only for a successful build. Not built, not deployed: build time and the copies unverified.

## Phase 10H deployed (2026-12-02 UTC)

`docs/PHASE_10H_RELEASE.md`. Web `aquatrack-2he4zhuzb`, worker `cpu-10h` `sha256:d3502e27…`
(frames 1.8), API and rules unchanged. Builds: the first failed on its own registry check
(image fine, job untouched; fixed in `506bef8`), the second took 19 s, all cached. On production
the first frame comes about 0.35 s sooner (median, within run-to-run variation) and the video
waits for it; filmstrip copies not yet produced by a real analysis.

## Phase 10I: CPU threads (2026-12-03 UTC)

`docs/PHASE_10I_CPU_THREADS.md`. The pose model's ONNX Runtime session on the CPU uses 4
intra-op threads with spinning off (it was taking CPU from the detector). Measured on the Cloud
Run job, 60 frames of the public clip: about 19% less time per frame, identical output. Image
`cpu-10i` `sha256:a7b83a41…` on the job; not yet used by a real analysis.

## Phase 10J: Progress groups and the required purpose (2026-12-03)

`docs/PHASE_10J_PROGRESS_GROUPS.md`. Progress groups are swim distance + stroke + purpose as
entered, for pace and technique alike; the purpose is required on new uploads and logs (form,
backend, Firestore rules); earlier records missing an entry are listed apart and completed by
the swimmer; one swim keeps the full layout. Tested on unit tests and the emulator.
Deployed 2026-12-03: API `aquatrack-pf3ienwut`, web `aquatrack-am9sbr85t`, rules `f386fe64…`
(purpose required on new uploads); worker unchanged.

## Phase 10K: frame strip, area graphics, practice card, Progress merge, Compare by group (2026-12-03)

`docs/PHASE_10K_RESULT_PROGRESS_COMPARE.md`. The result page's frame strip scrolls on its own
with Previous / Next frames buttons (the page never moves); each "What was measured" area has a
labelled diagram (or, for rhythm, the clip's own timed cycles); the practice card fits its
session count. Progress is one section per group (pace leads, technique follows); the separate
Pace panel is gone. Compare uses the Progress groups (`compare_in_group`): same group, each
measurement says whether it can be compared; different or incomplete groups compare nothing.
Tested on unit tests and the emulator (real 9Z result re-seeded privately); no analysis run.
Deployed 2026-12-03: API `aquatrack-dkh90rdl2`, web `aquatrack-4jm5dkdxd`; rules and worker
unchanged. On the deployed app the compare page has only been seen in the `incomplete` state.

## Phase 10L: QA demonstration account (2026-12-03, data only)

`docs/QA_DEMO_ACCOUNT.md`. With the owner's approval for the real project, a QA demonstration
account was made through the app's own sign-up and filled with copies of three stored analyses
(no new analysis, no model, no AI call), 15 fictional logged swims in three groups and 10
training sessions. No app code changed and nothing was redeployed. On the deployed app the
compare page has now been seen in the `same` state (two copies in 25 m · Freestyle · Technique
practice): with identical values on two runs of one clip it reports no clearly measurable change,
and with another clip whose camera view differs it blocks the picture measurements and the arm
measurements with their reasons. Found by the 10L survey (read only): the worker image `cpu-10i`
(`sha256:a7b83a41…`) produced a real analysis on 2026-12-03 06:18 UTC (execution `mc2fq`, engine
0.5.0, advice 1.10), and `cpu-10h` one at 04:42 UTC (`tr9ls`); neither was started by 10L.
