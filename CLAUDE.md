# AquaTrack — project instructions

Condensed from the owner's requirements (2026-11-15). If this file and a newer instruction
from the owner disagree, the owner's instruction wins; then update this file.

## Product

AquaTrack is a personalized swimming feedback web app. A swimmer uploads a video; the app
analyzes posture and movement, finds that swimmer's technique issues, explains up to three
improvement priorities with next-video checkpoints, keeps video and record history, and
tracks how the stroke changes over time. It does not compare everyone to one ideal posture:
it uses the swimmer's level, goals, records, history and own movement patterns.

- **AquaTrack is permanently a free, noncommercial student project** (owner's final
  decision, 2026-11-16). There is no paid service, commercial SaaS or subscription planned,
  now or later: do not plan, design or document toward one, and do not add payments,
  pricing, billing of users or advertising. Describe it, in any document or licensing
  inquiry, as "a permanently free, noncommercial student research and educational project".
  This does not rule out small infrastructure costs for testing or running the free project
  when the owner explicitly approves each one.
- **A student development and QA project** (owner's instruction, 2026-11-30): do not treat
  it as a product awaiting launch. No invitation lists, approval flows, captchas,
  administrator screens or launch checklists; the online deployment is open (anyone may
  register with e-mail and password; Vercel Authentication off; ordinary per-owner rules;
  no `AQUATRACK_ACCESS`/`AQUATRACK_ALLOWED_UIDS`). What stays: each account reaches only
  its own data. The restricted mode in the code belongs to the school demonstration only.
  The result page's layout is approved: keep it. No example or sample content in the app:
  real data or a designed empty state (`frontend/app/components/kit.tsx`,
  `docs/STUDENT_TESTING.md`).
- The only user is the individual swimmer. Do not build coach or instructor accounts,
  dashboards, account linking, athlete or team management, assigned workouts, approval
  flows or coach-specific screens. AI text may sound like coaching but must never imply a
  human coach reviewed the swim.
- Posture analysis and improvement priorities are the main product value; personalized
  training schedules and the calendar stay on the roadmap as a supporting feature (Phase 6).
- Priorities, in order: (1) posture analysis, (2) personalized issue detection,
  (3) improvement priorities and correction guidance, (4) video and performance history,
  (5) stroke optimization over time, (6) training recommendations and schedules.
  Item 6 supports 1–5 and is driven by analysis results; never a generic workout planner.
- The Project Overview PDF in `docs/` is the functional reference. It is private (personal
  information): never commit it or quote personal details from it.
- The interface stays in English with consistent terminology. No i18n work for now.

## Architecture

- `frontend/`: Next.js (App Router) + Tailwind. Read `frontend/AGENTS.md` before editing.
- `src/aquatrack/contracts.py`: versioned Pydantic contracts (ModelConfig, RawPose,
  ProcessedPose, QualityReport, AnalysisResult, Metric, AnalysisCoverage, AnalysisJobStatus).
  Pose files use `SCHEMA_VERSION`, analysis results `ANALYSIS_SCHEMA_VERSION` (1.4). Only add
  fields within a major version, never rewrite stored results, and keep older documents
  readable; `frontend/app/lib/analysisV1.ts` mirrors them (pure parser, tested with `npm test`).
- `src/aquatrack/api/`: FastAPI. `main.py` (routes), `jobs.py` (the job queue: the video
  documents themselves, claimed in a transaction with a lease, heartbeats, recovery,
  cancel, timeout; `Worker` loop), `store.py` (Firestore/Storage; refuses a real project
  unless the environment says so), `gcp.py` (the one source of Google credentials, no key
  files: Vercel OIDC federation for the API with `AQUATRACK_GCP_AUTH=vercel_oidc`, the
  attached service account for the worker; `docs/PHASE_9C_INTEGRATION.md`,
  `worker/phase9c.sh`: prepared, never run), `config.py` (`AQUATRACK_ENV`, `validate()`), `limits.py`
  (per-swimmer request limits, in memory), `account.py` (account deletion and the guard that
  refuses new work during it). `dispatch.py` (starts a separate worker when a job is
  queued and from `POST /internal/dispatch/sweep`: `AQUATRACK_DISPATCH` off / local /
  cloud_run, bounded per job by `job.dispatches`, `no_worker` after 4; fake launchers in
  tests are never proof that a GPU runtime works; `docs/GPU_DISPATCH.md`). `src/aquatrack/worker.py`: the worker as its own process
  (`python -m aquatrack.worker`, with `--check`, `--once`, `--drain`). Real inference is
  prepared, not run: `analysis/pose/manifest.py` (model sources, manifest, checksums, ONNX
  contract, GPU check, preflight), `analysis/pose/compare.py` (new run against the saved
  reference), `worker/Dockerfile` (one CUDA version: PyTorch's CUDA 13 pip libraries and
  `onnxruntime-gpu` 1.30; `ultralytics` pinned to 8.4.210, the reference's version),
  `worker/cloudbuild.yaml`, `worker/phase9b.sh`, `scripts/fetch_models.py`,
  `scripts/export_rtmw_onnx.py`, `scripts/gpu_acceptance.py`, `scripts/compare_pose.py`
  (runs locally, no models). The fetch and export were run on this Mac on 2026-11-27 with
  the owner's acceptance for private development; the image build and `phase9b.sh` still need
  the owner's approval and are not run here. `.dockerignore` and `.gcloudignore` are
  allowlists: keep them that way. Docs: `docs/INFERENCE_WORKER.md`,
  `docs/GPU_ACCEPTANCE_TEST.md`, `docs/MODEL_LICENSING_DECISION.md`, and the single
  execution package with its decision gate, `docs/PHASE_9B_EXECUTION.md`. Docs: `docs/ANALYSIS_JOBS.md`, `docs/SECURITY_REVIEW.md`,
  `docs/DATA_LIFECYCLE.md`, `docs/DEPLOYMENT_PLAN.md`, `docs/RELEASE_PLAN.md`,
  `docs/IMPLEMENTATION_STATUS.md` (update the status document when a feature's state changes).
- `src/aquatrack/analysis/`: `pose/sources.py` (precomputed / local / remote pose sources),
  `pose/rtmw_backend.py`, `pose/cleanup.py`, `processing.py`, `quality.py` (tracking grade
  only), `metrics/cycles.py` (pulls and cycles from mid-pull events), `usability.py` (camera
  side, usable arm points), `biomechanics.py` (metrics with per-metric reliability),
  `metrics/technique.py` (geometry reused by `biomechanics`), `pipeline.py`. Docs:
  `docs/POSE_PROCESSING.md`, `docs/BIOMECHANICS_METRICS.md` (metric specification; update it
  with any metric or threshold change), `docs/PHASE2_VALIDATION.md`.
- `src/aquatrack/analysis/interpretation.py`: reads a stored AnalysisResult plus the
  swimmer's profile and earlier analyses, writes an `Interpretation`
  (`videos/{id}/interpretations/{id}`, a new document per run). No pose data or model needed;
  `POST /videos/{id}/interpret` runs it again. Rules and thresholds:
  `docs/INTERPRETATION_RULES.md` (update it with any rule change and bump `RULES_VERSION`).
- `src/aquatrack/analysis/feedback.py` + `explain.py` + `src/aquatrack/evidence.py`: feedback,
  next-video checkpoints, references and the optional, validated LLM rewording
  (`videos/{id}/feedback/{id}`). The LLM provider is OpenAI (official SDK, Responses API,
  strict JSON schema, default model `gpt-6-luna`), behind `explain.Explainer`; off unless
  `AQUATRACK_LLM_PROVIDER=openai` and `OPENAI_API_KEY` are both set in the backend
  environment. Never call the paid API without the owner's approval, never ask the owner to
  paste a key, and check OpenAI's documentation before changing SDK calls or model names. Docs: `docs/FEEDBACK.md`, `docs/EVIDENCE_LIBRARY.md`.
- Swim performance (Phase 10G, `src/aquatrack/performance.py`, `docs/PHASE_10G_SWIM_LOGGING.md`):
  "Add a swim" (`/analyze`) has two tabs, Analyze video and Log swim. Every new swim needs its
  distance (m) and time, entered by the swimmer, for the same completed swim; never taken from
  the clip's length, the pose or a model. Logged swims are `swim_logs/{id}` (backend writes,
  owner read; no video, no job, no model, no coaching); uploads carry `swimDistanceM`,
  `swimTimeS`, optional `strokeCount` (every arm pull counts), required by the Firestore rules.
  Pace = time × 100 / distance; distance per stroke only from a stroke count entered for that
  swim; rhythm only from a video's own checked measurement. Progress groups (owner's decision,
  Phase 10J, `docs/PHASE_10J_PROGRESS_GROUPS.md`): swim distance + stroke + purpose as the
  swimmer entered them (`performance.group_key`), for both pace and technique trends, and
  nothing else (not time, stroke rate, camera, pool, tracking grade or analysis version); within
  a group each measurement keeps its own checks (reliable points make the line, limited ones are
  reference points, another angle or definition is never joined). A swim missing one of the
  three is listed apart with what is missing, never guessed; earlier records are completed by
  the swimmer (`PUT /videos/{id}/swim`, the log's Edit), never back-filled or migrated.
- Purpose (Phase 10F; required on new uploads and logs since 10J, checked by the form, the
  backend and the Firestore rules): `swimType` sprint / endurance / technique, shown as Sprint /
  Endurance / Technique practice; "" on earlier records (never assumed). Swims of two purposes
  never share a progress line or a comparison (`comparison.kind_reasons`); it is never read as a
  measurement.
- Profile (`profiles/{uid}`): optional `goals`, `primary_goal`, `target`, `weak_note`; the
  free-text note is never analysed or sent to a model.
- `src/aquatrack/training/`: `library.py` (curated activities and their checked sources;
  bump `LIBRARY_VERSION` on any change), `planner.py` (deterministic single-session and
  7-day plans), `models.py` (contracts, `TRAINING_VERSION`), `explain.py` (checks on optional
  plan rewording). `src/aquatrack/api/training.py`: plans, sessions, calendar, edit rules,
  ownership (`training_plans/{id}`, `training_sessions/{id}`: owner read, backend-only
  writes). Every session has a `revision`; edits name the one they were made from and are
  written with a compare-and-set (`store.swap_doc`), a plan is saved only with its preview's
  `token`, and a session keeps its original slot (`planned_date`) when moved. Doc:
  `docs/TRAINING.md` (update it with any activity, rule or threshold change).
- `src/aquatrack/analysis/comparison.py`: session comparison (per metric, neutral states),
  progress series, checkpoint follow-up. Computed from stored analyses on request, never
  stored. APIs: `GET /videos/{a}/compare/{b}`, `GET /progress`, `DELETE /videos/{id}`
  (backend deletes everything for a video; clients can never delete directly). Doc:
  `docs/HISTORY_AND_DELETION.md`.
- Firebase: Auth, Firestore, Storage; rules in `firebase/`. Videos are uploaded by the web
  app straight to Storage; the API never receives files. Results: Firestore
  `videos/{id}/analyses/{analysisId}`, arrays in Storage `analysis/{uid}/...` (backend-only
  writes, owner-only reads).
- Module boundaries: video ingestion → pose inference → temporal processing → metrics →
  issue interpretation → explanation → training recommendations → persistence, with
  versioned structured contracts between them. Analysis runs as a background job with
  status, errors and retries; never inside a web request.
- Inference sits behind one interface with three interchangeable sources that all produce
  the same validated data structure: precomputed pose data from Colab, local model
  inference, and (later) a dedicated worker or GPU service. `precomputed` is a development
  fixture: it is never real inference and must never be described as such. Real inference
  (`AQUATRACK_POSE_SOURCE=local`) first ran on 2026-11-27/28 on the development Mac (CPU;
  `docs/INFERENCE_WORKER.md`, section 10): the reference clip agreed with the saved reference
  pose, and a new file went through the web app end to end. On 2026-11-29 the worker image ran the same clip on a Cloud Run CPU job
  (4 vCPU, no GPU; one execution, within tolerance of the reference; `docs/PHASE_9D_CPU.md`):
  Google refused the L4 quota, so the cloud target is a CPU job for now
  (`AQUATRACK_POSE_DEVICE=cpu`, always explicit, never a fallback). On 2026-11-29/30 one
  public clip went through the deployed flow (Vercel web app and API, `aquaproject-ac6ab`,
  the `aquatrack-worker-cpu` job, one OpenAI advice call; restricted to two test accounts;
  `docs/PHASE_9E_DEPLOYMENT.md`, section 7), and a second, new file with the rebuilt worker
  (`docs/PHASE_9G_VALIDATION.md`; same swimmer). Running it for invited students:
  `docs/STUDENT_TESTING.md`. On 2026-11-30 three clips of other people went through it
  (`docs/PHASE_9L_VALIDATION.md`): none in the supported setting, one wrong stroke rate
  found. Its fix and the 9M safeguards (engine 0.2.0: `quality.out_of_picture`,
  `tracking.subject_uncertain`, a limited count under three cycles, advice checks 1.1;
  `docs/PHASE_9M_RELIABILITY.md`) are tested on synthetic swimmers and recalculated on saved
  poses, and are in the worker image `cpu-9m`, which ran once online on that clip
  (`docs/PHASE_9N_ACCEPTANCE.md`: 25.9 /min limited, as in the local replay). Engine 0.3.0
  (`docs/PHASE_9O_SWIM_WINDOW.md`, image `cpu-9o`): tracking is graded on the swim window
  (`quality.swim_window`, from the detector's boxes) and a change of person holds metrics
  back only inside the cycles; run once online on a private pool clip of another swimmer
  (24.1 /min against about 23.6 by hand). The coaching evidence of 9P is in image `cpu-9q`
  and ran once online (`docs/PHASE_9Q_COACHING_VERIFICATION.md`): the model made no
  suggestion, so the card with its comparison and frames has only been seen on a local replay. Engine 0.4.0
  (four technique domains, twelve measurements, any number of findings: `docs/analysis-9t/`,
  result page `docs/analysis-9u/`, image `cpu-9w`) ran once online on that clip on 2026-12-01
  (`docs/PHASE_9W_DEPLOYMENT.md`): two observations with their frames; the model's one
  suggestion was refused by a defect in the reference check. With that corrected (advice
  1.6, image `cpu-9x`, `docs/PHASE_9X_VALIDATION.md`) the clip ran once more: one real
  recommendation (stroke rhythm) was accepted and shown beside the two observations. The
  model proposed one suggestion each time: several recommendations on one real swim have
  not been seen. Not yet run: any GPU (9B), a cancelled
  execution's recovery online, and a pool side-view clip of a different swimmer. Say which of
  these a claim rests on.
- School demonstration (prepared 2026-11-16, not deployed): the real app restricted to
  invited accounts, analysing only the approved public video from saved pose data.
  `api/config.py` (`AQUATRACK_ACCESS`, `AQUATRACK_ALLOWED_UIDS`, `AQUATRACK_DEMO`,
  `fixture_problem()`), `api/demo.py`, `api/firebase.py` (403 gate, claim sync),
  `firebase/restricted/` (generated by `scripts/build_restricted_rules.py`; regenerate after
  any rule change), `frontend/app/lib/access.ts`, `DemoNotice.tsx`, `render.yaml`,
  `scripts/demo_rehearsal_*.py`, `frontend/e2e/demo.spec.ts`. Saved pose data may serve a
  real project only as staging + demo + restricted, never production. It is never described
  as inference. Creating the Firebase project, billing, hosting, accounts and any push each
  need the owner's approval; the staging settings and the service-account key belong on the
  host, never on this Mac. Doc: `docs/SCHOOL_DEMO_DEPLOYMENT.md`.
- Repository visibility (owner's decision, 2026-11-16): `jk0103/Aquatrack` is public and the
  source may be public; the demo deploys from it. This is not a licence decision: still no
  licence file without approval, and every push still needs the owner's go-ahead after a
  check that nothing private is tracked. The owner prefers reusing an existing AquaTrack
  Firebase project over creating one; never use a project that belongs to another app.
- Planned production (owner's decision, 2026-11-27): Vercel for the Next.js app and, as a
  second project, the request-only FastAPI API; Firebase; real inference on a separate paid
  GPU job that runs the existing worker and takes jobs from the Firestore queue. Render and
  `aquatrack-demo-9fe87` are the school demo only, never production. Specification:
  `docs/PRODUCTION_ARCHITECTURE.md`. The first resources exist since 2026-11-29
  (`docs/PHASE_9E_DEPLOYMENT.md`, section 7): restricted testing, not a launch.

## Measurement and evidence rules

- Measured, never invented. Insufficient data means "Not measurable" plus the reason.
  An honest incomplete analysis beats a complete-looking wrong one.
- Example or mock values must be visibly labelled (`ExampleNote`, "Example" badge) until the
  screen shows real analysis output. Never remove those labels while mock data remains.
- Raw model output is stored separately from cleaned data, with frame, timestamp, box,
  confidences and model versions. Estimated points stay flagged with reduced confidence.
  Interpolate short gaps only; never across long occlusions or a change of swimmer.
- A model score is not visibility. Arm geometry is read only from the camera-side arm inside
  an underwater pull that was followed; points the model draws during the recovery or behind
  the body are reported as not verified and never measured. Every metric carries its own
  status (reliable / limited / unavailable), evidence and limits; the tracking grade never
  vouches for a metric.
- A metric is not a technique problem. Interpretation (`analysis/interpretation.py`) keeps
  three levels apart: observations, issue candidates, priorities (at most three, often
  none). No ideal angles, no technique score, no comparison with other swimmers for
  findings: only the swimmer's own cycles and their own compatible earlier swims. Exception
  (owner's decision, 2026-11-18): a separate, labelled "reference" hint may show a measured
  value next to a few strong swimmers filmed the same way (`analysis/reference.py`,
  `docs/REFERENCE_SWIMMERS.md`); it never becomes a finding, rank or fault. Rules needing an outside norm
  stay `pending_validation` until a source is verified. Limited or unavailable metrics, arm
  metrics and anything measured under a changing camera view never trigger an issue.
  Measurement limits are reported apart from findings and are never technique faults.
  Missing evidence, missing history or a missing profile must never be filled in.
- Feedback (`analysis/feedback.py`) keeps its categories apart: observation, focus,
  priority, education (general information for a goal the swimmer chose: never about their
  video, never ranked), insufficient, and reference (strong-swimmer hints, added 2026-11-18). It never creates a finding; goals only add education
  and affect ranking. Choosing a goal never makes something measurable.
- Evidence (`evidence.py`): a source enters only after its DOI resolves at Crossref with a
  matching title and its abstract has been read; claims say no more than the abstract.
  Findings, research-supported suggestions, engineering heuristics and unverified hypotheses
  are labelled as such. A paper discussing a technique does not validate a metric or switch on
  a rule. Bump `EVIDENCE_VERSION` on any change and update `docs/EVIDENCE_LIBRARY.md`.
- Comparing sessions: a change in a number is not an improvement. Use only "increased",
  "decreased", "no clearly measurable change", "insufficient evidence", "not comparable";
  never colour one direction as good. On Progress and, since Phase 10K, on the compare page
  (`comparison.compare_in_group`, `docs/PHASE_10K_RESULT_PROGRESS_COMPARE.md`; the checkpoint
  follow-up keeps `compare`) the group is the swimmer's swim distance, stroke and purpose (10J):
  swims of different groups or with a missing entry are not compared, and, inside a group, values of another angle or
  definition are never joined and limited ones never make the line. Never interpolate, never
  compare a sprint with an easy swim. Times typed in by the swimmer are labelled as theirs and never linked to
  a technique measurement. Synthetic history is for tests and must be labelled as such.
- Training: a recommendation is analysis-based only when a stored, supported finding (a focus
  or priority whose rule is mapped in `planner.RULE_ACTIVITIES`) backs it; otherwise it is
  goal-based or general and must say that no problem was found. Never invent a weakness to
  personalise a plan. Activities come only from the curated library; an activity is called
  research-supported or coaching guidance only where its source was actually read, and
  durations, repeats and paces are labelled as AquaTrack's own conservative choices. Never
  exceed the swimmer's stated days, frequency or session time, never raise the load
  automatically, never mark a session completed for the swimmer, never overwrite an edited
  plan silently, and never read adherence as technique improvement or as the cause of a
  measured change. What the swimmer typed in (notes, own activities) is never sent to a model.
- Metrics and issue detection are deterministic, tested and independent of any LLM.
  Report an issue only with enough measured evidence; "no clear issue" is a valid result.
- LLM roles (owner's decision, 2026-11-27). Rewording (`analysis/explain.py`) still only
  rewords validated findings. Hybrid advice (`analysis/motion_profile.py`,
  `analysis/advice.py`, `docs/ADVICE.md`) lets a model interpret the motion profile and
  propose coaching suggestions; the Python analysis stays the authority for every
  measurement and checks each piece of the answer (numbers, references, times, at least two
  cycles, usable joints, no ideal angles, no unsafe work), dropping pieces that fail. AI
  suggestions are shown as suggestions to try, never as findings, priorities or faults, and
  never feed the training planner. Since advice 1.7 (owner's direction, 2026-12-01,
  `docs/VISION_COACHING.md`: coach from what is seen, with the measurements as support) the
  model is also shown a time-ordered sample of frames of the swim, cut out around the
  swimmer (`analysis/visual_frames.py`; off with `AQUATRACK_ADVICE_VISION=off`): a finding
  says whether it was seen, measured or both, what was seen is checked against the frames
  that were sent and needs no measurement, and its confidence is not a measurement's
  reliability. Every number still comes from the analysis: none is estimated from a
  picture. Never send the video file, names, emails or free-text notes. Deployed in image
  `cpu-9z` and run once on the pool clip on 2026-12-01
  (`docs/PHASE_9Z_MULTIMODAL_VALIDATION.md`): 36 frames sent, three suggestions (arm, rhythm,
  body position) and an area review, all kept; the cited frames were compared with the
  claims by one reader only. A finding from pictures alone and a refusal have not occurred
  on real data. Advice 1.8 (`docs/PHASE_10A_CLAIM_EVIDENCE.md`; deployed in
  `cpu-10b`, `docs/PHASE_10B_RELEASE.md`, no analysis run with it yet): a measurement supports a seen claim only when it measures the same body part at
  the same moment, the card's headline is the claim's own cycles, and certainty is stored in
  four parts (visibility, strength of what was seen, measurement, interpretation). Advice 1.9 /
  1.10, prompt `2026.12-4` (`docs/PHASE_10D_VISUAL_FINDINGS.md`, `docs/PHASE_10E_COACHING_CARDS.md`):
  the model marks body points and a callout on the frames it cites, and writes short card texts.
  Deployed in image `cpu-10g` and run once on the pool clip on 2026-12-01 UTC
  (`docs/PHASE_10G_DEPLOYMENT.md`): three suggestions, seven marks, all usable; no fallback needed. Model `gpt-6.2-astra`, reasoning high; off unless
  `AQUATRACK_ADVICE_PROVIDER=openai` and `OPENAI_API_KEY` are set. One call per analysis,
  stored once (`videos/{id}/advice/{id}`); opening a result never calls a model. The app
  must stay useful when the API is unavailable (deterministic fallback). Bump
  `PROMPT_VERSION` / `ADVICE_VERSION` / `PROFILE_VERSION` on any change.
- Frames for AI suggestions (`analysis/advice_frames.py`, `docs/ADVICE_FRAMES.md`): for a
  measured suggestion code chooses the moments from the stroke events it cites and the model
  picks no frame or coordinate. Only that frame's own joints are drawn, never an ideal position;
  unverified joints (arm outside a followed pull, far arm, legs) are drawn as estimates and
  state no angle. Seen findings (owner's direction, 2026-12-02: GPT visual findings are
  first-class, of the same standing as the pose model's): shown on the frames the model cited
  and drawn there (frames 1.5, `analysis/frame_annotations.py`): the pose model's usable points,
  the model's own points where the pose has none (advice 1.9 `annotations`, checked; one limb
  from one source), each point naming its source ("pose_estimator" / "gpt_generated", the frame
  "hybrid" when mixed), drawn alike on the page, with a short callout from the model or the
  finding's own text. No angle, distance or value is ever read from a generated point. Frames
  1.6 (`analysis/joint_checks.py`): every drawn point, from either source, passes anatomy and
  time checks against the clip's own lengths and track (usable / suspect / unavailable, reasons
  kept); disagreeing candidates are resolved only when one has better support, else left out;
  the label is what is drawn (frames 1.7: pose / GPT / hybrid / region_only, `drawnMarks`);
  when no point holds, the part of the swimmer is outlined (or the whole swimmer, or a callout
  that points nowhere): never a made-up body point. The stage shows one topic at a time and keeps the labels apart (Measured /
  AI suggestion / tentative / exploratory). Stored once at
  `videos/{id}/frames/advice-{adviceId}`; opening a result generates nothing. Frames 1.8 (Phase
  10H, `docs/PHASE_10H_LOADING_AND_BUILD.md`): each frame also stores a 256 px `thumb` for the
  filmstrip; the stage always shows the full picture, and older documents use it in the strip.
  The worker build pushes once from BuildKit (`worker/cloudbuild.yaml`) and the job is moved
  only to the digest a SUCCESS build reported (`worker/release_10g.sh job`). Deployed 2026-12-02
  (`docs/PHASE_10H_RELEASE.md`): web `aquatrack-2he4zhuzb`, image `cpu-10h` `sha256:d3502e27…`; no
  analysis has run with it yet. Phase 10I (`docs/PHASE_10I_CPU_THREADS.md`): the pose model's ONNX
  Runtime session takes `AQUATRACK_ORT_THREADS` / `AQUATRACK_ORT_SPIN` (image: 4 / 0); image `cpu-10i`
  `sha256:a7b83a41…` on the job; it ran one real analysis on 2026-12-03 06:18 UTC (found by the
10L survey, not started by an agent). QA demonstration account (Phase 10L, data only, real project
with the owner's approval): `docs/QA_DEMO_ACCOUNT.md`. Keep the detector's PyTorch threads as
  Ultralytics sets them.
- Coaching card (owner's instructions, 2026-12-02, Phase 10E and 10F,
  `docs/PHASE_10E_COACHING_CARDS.md`, `docs/PHASE_10F_UI_REVISION.md`; supersedes the
  2026-11-30 "everything on the card"): every finding in one sequence with Previous / Next
  (recommendations first, then measured differences between strokes; shared selection with the
  stage), the technique area named once in large type above the card, no numbered chips. No
  badge naming the source or the certainty (AI coach, AI suggestion, Measurement note,
  Tentative, Exploratory, Possible reading): how sure a finding is is said once in plain words
  (`coachCard.cautionOf`), and the source and four-part certainty stay in the data and in the
  finding's detail. The card: a short title, one sentence on what was seen, the one thing to
  try (a measured difference gets "Look for": which strokes to compare and where to look, never
  a correction), a number only when it is the point (`lib/coachCard.ts`; advice 1.10
  `headline` / `observed` / `cue`, else whole stored sentences), and "View detail", which opens
  that finding's own detail in "What was measured" (`FindingDetail`). The details hold: stored
  observation in full, the code-computed comparison (`analysis/advice_evidence.py`: values by
  cycle, typical, the cycle that stands out, difference), what it may mean, the reasons to
  doubt it said once, what the frames show, what to try, the drill, the evidence; a cycle with
  a frame is a button to it. An elapsed time is never shown where it could be read as a video
  time. A difference between cycles is never called a fault, one cycle is never a habit, and
  no problem is made up to fill the card. `docs/PHASE_9P_COACHING_EVIDENCE.md`.
- Observations and recommendations are separate (owner's instruction, 2026-11-30):
  a measured difference between the swimmer's own cycles is shown as a "Movement
  observation" with its numbers and frames even when nothing is recommended
  (`Advice.noted`, `advice_evidence.noted`: code only, at most one, only a clear
  difference). It says what was measured, what it could mean and that no technique change
  is recommended from it; it is never worded as a fault, never an instruction, and never
  reaches the training planner. `docs/PHASE_9R_OBSERVATIONS.md`.
- Result page (owner's instruction, 2026-11-29): what to improve, how, and where it shows in
  the video come first; everything else is optional. The page's heading names the swim (stroke, distance,
  date, camera) and never changes; one topic at a time in the coaching card under the stage,
  moved through with Previous / Next: its title, one instruction, one plain observation and the drill, the original
  video right there, and the numbers folded into "Measurements & evidence". Short, direct
  wording; no paragraphs of disclaimers, no general practice, no card that repeats another.
  This changes how things are said, not what is true: evidence labels stay on every topic
  (explained on demand), a tentative or exploratory suggestion is never worded as a fact, a
  reference difference is never a fault, sentences shown are the stored ones (never
  rewritten in the browser), and no instruction is invented for a measurement that has
  none. `components/ResultCoach.tsx`, `lib/stageTopics.ts` (`coachCopy`), `docs/ADVICE_FRAMES.md`.
- Scientific references are used only after verifying title, authors, year, DOI/URL,
  population and limitations. Never cite from memory. Do not apply elite-adult findings to
  beginners or young swimmers without saying so. Correlation is never stated as causation.
- No unsafe training advice: breath-holding drills, excessive volume, performance promises.

## Models (evidence: `experiments/detector_comparison/results/REPORT_ko.md`)

- Detector: `yolo11m.pt` (pretrained), imgsz 640, conf 0.15, track-based swimmer selection
  with the existing `BoxTracker`. Configurable alternatives: `yolo11x.pt` @640,
  student's `swim_pose.pt` @1280 (above-water, provisional).
- Pose: stock RTMW-x 384x288 (`rtmw_x_stock.onnx`, 133 points) via `RtmwEstimator`. It is an
  ONNX export of the public OpenMMLab cocktail14 checkpoint (`...-f840f204_20231122.pth`);
  OpenMMLab ships no ONNX for it. The official cocktail13 ONNX is NOT a drop-in replacement
  (different score scale; cleanup's 3.0 cut-off would reject everything). See
  `docs/POSE_PROCESSING.md`.
- Supported now: freestyle, underwater side view. Above-water footage is limited and must be
  quality-gated. Other views and strokes are not supported yet.
- Keep models and thresholds configurable and record them with every analysis result.
- Model research is closed: no training, fine-tuning or broad comparisons unless a critical
  blocker requires it and the owner agrees.

## Environment, privacy and data

- This Mac: code, tests, result analysis and, since the owner's instruction of 2026-11-27,
  local model inference for development (`uv sync --extra pose`; `models/` holds
  `yolo11m.pt`, the exported `rtmw_x_stock.onnx` and `manifest.json`, all ignored by git).
  Use `AQUATRACK_POSE_DEVICE=cpu` in the API's embedded worker: `mps` crashed the server
  process. No dataset downloads and no training. Colab is never a production backend. Port
  3000 often belongs to another project's dev server: run AquaTrack's browser tests with
  `E2E_PORT` set and never stop that server.
- Firebase: Emulator Suite only for now. `.claude/launch.json` has the configs
  (`firebase-emulators`, `backend-emulated`, `frontend-emulated`);
  `frontend/scripts/emulators.mjs` picks an installed JDK 21+ for the emulators by itself. Do not connect to, read or change any production
  Firebase project, and do not create service-account keys.
- Uploaded videos and pose data are private user data and may show minors. Per-user access
  only; no file paths or internals in user-facing errors; nothing sensitive in logs. Users
  can delete their own videos (backend deletion, emulator-tested). Still release blockers: a
  durable deletion queue, account deletion, backups and retention, and legal review.
- Keep `experiments/` local and untracked. Never commit notebooks or scripts that contain
  Google Drive file IDs or sharing links.
- Never commit weights, datasets, videos, pose dumps, private documents, `.env` files,
  credentials or `.DS_Store`. `.gitignore` covers these; check `git status` before commits.
- Do not purchase or enable paid services without approval: no commercial licences, cloud
  resources, paid API calls, pushes or deployments without the owner's separate approval.
- Licensing permission: on 2026-11-16 the owner reported confirmation from Ultralytics and
  the relevant RTMW-x parties that the models may be used for this noncommercial student
  project. Record that as the **owner's report**, never as reviewed evidence, until the
  written confirmations have been read and their scope entered in
  `docs/MODEL_LICENSING_DECISION.md`, section 0.1 (private development, cloud GPU inference,
  weights, ONNX conversion, free public deployment, attribution, redistribution; per rights
  holder). Do not mark a licensing blocker resolved for a use the written text does not
  cover. Written confirmations live in `docs/private/licensing/` (ignored; never commit
  them or copy contact details into tracked files).
- Licensing otherwise remains unresolved and blocks any public release. **Being free and
  noncommercial does not by itself resolve it**: Ultralytics' test for YOLO11 is whether the whole project
  is open source, not whether it is paid, and the RTMW-x checkpoint has no stated terms at
  all (several of its training datasets are research or noncommercial only). Check the
  requirements separately for (1) private research and evaluation, (2) open-source
  publication and (3) a free, publicly accessible application; they differ. Prefer the
  options that fit a free student project (open-sourcing under AGPL-3.0, written answers
  from the rights holders); commercial licences are not an objective. Keep YOLO11m and
  RTMW-x unless their terms force an alternative, and then propose it separately. See
  `docs/MODEL_LICENSING_DECISION.md`. Keep the licensor's own policy, the licence text and
  legal conclusions apart, and never present an unresolved question as settled. Do not add
  a licence file (AGPL or any other), publish the repository or change its visibility,
  contact a licensor, buy a licence or swap a model without the owner's explicit approval;
  publishing additionally needs the contributors' rights confirmed first (the student's
  commits, the early commits authored as "Claude", third-party assets such as the hero
  photo).
- Environments: `AQUATRACK_ENV` is `emulator` locally. Never set `staging` or `production`,
  `AQUATRACK_ALLOW_PRODUCTION_FIREBASE`, or service-account credentials on this machine.

## Git

- Work on `feature/aquatrack-production` (owner's decision, 2026-11-27: created from
  `origin/claude/project-thread-u1qeau` at `495fd3b`, the newest development; the school demo
  branch `feature/aquatrack-completion` is no longer the baseline and stays as deployed).
  Never change `main`. No rebase, no force-push.
  Integrate by merging; keep the student's history and research branches intact.
- Commits use the repository's configured identity (the student's, with authorization).
- Ask before commits (other than merges already approved for a phase), pushes, destructive
  operations, paid resources and deployment. Stop if an operation risks data loss.

## Roadmap

0. Repository integration and preparation (done locally 2026-11-15, not pushed).
1. Models, pose quality pipeline, and the minimum upload → job → result flow using
   precomputed pose data (done, local commit `6aa3852`, not pushed). Pose files for the
   public test clips: `data/precomputed_pose/` (ignored).
2. Biomechanics metrics (freestyle, underwater side view first), shown through that flow
   (done, local commit `1357fba`, not pushed). Manual annotations and check scripts: `experiments/phase2_validation/`.
3. Personalized pattern and issue detection. On the two real clips it yields observations
   and no issues, which is the intended result for that evidence.
   (Phase 3 done, local commit `c0e482e`, not pushed.)
4. Feedback, checkpoints, verified evidence, LLM layer (done, local commit `4e46baa`, not
   pushed; the LLM path is tested with mocks only and no interpretation rule was activated).
5. History, comparison, progress, checkpoint follow-up and video deletion (done, local commit
   `5beb945`, not pushed; comparison logic exercised on labelled synthetic sessions only,
   since no real swimmer has two comparable sessions yet).
6. Training recommendations, plans, calendar and the OpenAI adapter (done, local commit
   `1a9e02c`, not pushed; analysis-based plans exercised with synthetic findings only; no
   paid API call made).
7. Pre-deployment readiness: durable job queue and worker, edit-conflict protection,
   account deletion, request limits, environment checks, browser journeys, security review,
   deployment and release plans (done, local commit `46e5649`, not pushed). Not a launch: production inference, licensing, legal review and a real
   Firebase project are open blockers (`docs/IMPLEMENTATION_STATUS.md`, section 3).
8. Licensing review and real-inference readiness (done, local commit `59d6349`, not
   pushed). No real inference was run.
9. 9A, final preflight (done, local commit `257098a`, not pushed): the test package
   checked without a build or a GPU, a CUDA mismatch in the container fixed, the licensing
   decision table and inquiry drafts, cost-control assessment, and
   `docs/PHASE_9B_EXECUTION.md`. **Still no real inference, no cloud resource, nobody
   contacted.**
   9B, the first real GPU inference test: NOT started. It needs the owner's separate
   approval of the model use, the provider, the billing exposure, the resources and the
   execution. Do not begin it because it is technically ready. **The immediate technical
   objective is unchanged: a new RawPose from the existing YOLO11m and RTMW-x in the worker
   on a GPU**, not another mocked test or preparation phase.
Direction (2026-11-16): permanently free and noncommercial (see Product). There is no
commercial launch on this roadmap. The next objective is completing 9B (real GPU
inference), not more features and not another general preparation phase. What remains after 9B, each needing its own approval:
the licensing direction for a public release, a Firebase project and the end-to-end worker
run, the privacy and security items in `docs/IMPLEMENTATION_STATUS.md`, and real-swimmer
validation. Do not start a new phase on the strength of the direction decision alone.
Nothing is deployed and nothing is pushed.

Direction (2026-11-27): the school demonstration was a temporary milestone. The goal is the
complete application: new uploads analysed by real YOLO11m + RTMW-x inference. Order of work:
(1) keep the newest code stable, (2) real inference on new videos (9B, then the GPU worker in
the job flow), (3) pose overlay on the video, (4) validation on several real videos and
production readiness. Buying GPU time, provisioning anything, deploying weights, paid API
calls, commits and pushes still each need the owner's approval. Pushes go through the
repository's own SSH alias (`github-aquatrack`, account `jk0103`); never change the global Git
identity, the active `gh` account or the SSH configuration.

One working end-to-end flow comes before breadth of metrics. Do not start a phase without
the owner's approval. After each phase, stop and report.

## Testing and status claims

- Before reporting: `uv run pytest`, `uv run ruff check .`, `uv run ruff format --check .`,
  and in `frontend/`: `npm run lint`, `npx tsc --noEmit`, `npm test`, `npm run build`. If
  something could not be run, say why.
  `tests/test_emulator_rules.py` and `tests/test_emulator_backend.py` only run when the
  emulators are up (`npm --prefix frontend run emulators`); say whether they ran or were
  skipped. Browser journeys: `npm run e2e` in `frontend/` (Playwright with the installed
  Chrome; needs the emulators, API and dev server, which it starts or reuses).
- Orchestration tests use fake inference adapters and say so; tests on saved model output
  are a development fixture. Neither counts as inference on a new video.
- Synthetic or mocked tests never count as real-video validation. Report the two separately.
- For every feature say which apply: implemented / tested / verified with real data /
  incomplete / blocked / not yet scientifically validated. Source code or UI existing is not
  verification.

## Reports to the owner

- Written in Korean, given in full in the conversation (not only as a file path), inside
  ONE plain-text code block so it can be copied. Numbered sections, short paragraphs, no
  Markdown tables, no decoration. Include real commands, errors, test results and commit
  hashes. Separate completed work, incomplete work, blockers and next actions.
- Enough detail for an outside technical reviewer; say what is verified and what is assumed;
  list incomplete work and blockers explicitly; mention any report files separately.
- Phase reports are titled "AquaTrack — Phase X Completion Report". Use the section list the
  owner gave for that phase. Default (Phase 1 onward): 1 작업 개요, 2 완료된 작업,
  3 변경된 파일 및 구현 내용, 4 테스트 및 검증 결과, 5 테스트 영상 출처 및 라이선스,
  6 실제 영상 기반 분석 검증 결과, 7 발견된 문제 및 제한사항, 8 Git 상태 및 커밋 정보,
  9 다음 Phase 개발 제안, 10 사용자 승인 또는 설정이 필요한 사항.
