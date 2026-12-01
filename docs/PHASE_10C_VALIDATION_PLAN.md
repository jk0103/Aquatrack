# Phase 10C: preparing a validation on another swimmer (2026-12-01)

Preparation only: no build, no deployment, no analysis, no model call, no stored document
changed. Production stays as released in 10B (`cpu-10b`, web `aquatrack-1kq690n1d`).

## 1. Candidate recordings on this Mac

Searched: `test_videos/` and `docs/private/` (the project's own folders). Personal folders
were not opened. Nothing has been added since the pool clip of 2026-11-30.

| File | Seconds, fps | What it is | Verdict |
|---|---|---|---|
| `validation/myswim1.mp4` | 26.5, 59.94 | the swimmer of 9O to 10B, pool, underwater side view | the only accepted clip; not a new swimmer |
| `myswim3.mp4` | 21.2, 30 | filmed from the deck above the water, the camera following the swimmer | rejected (above water), as in 9W; unchanged |
| `public/kari_underwater_freestyle.webm` | 13.7, 30 | camera at the surface, then under water head-on, then close-ups of hips and feet | rejected: no side view of whole cycles |
| `public/marys_textbook_freestyle_underwater.webm` | 17.3, 29.97 | head-on, passing over the camera, close-ups | rejected: head-on and passing |
| `public/front_crawl_underwater.webm`, `sprint_…` | 13.1 / 9.6, 25 | the public reference clips of Phases 1 to 9 | already used; the reference swimmer, not new |
| `derived/front_crawl_mirrored_720p.mp4` | 10.0, 25 | the reference clip mirrored, made for tests | the same swimmer |
| `9l/A_openwater_wetsuit.mp4` | 16, 25 | open water, wetsuit (9L A) | rejected in 9L: not a pool |
| `9l/B_ceci_commons.webm` | 14.05, 30 | pool, head-on and passing (9L B) | rejected in 9L |
| `9l/C_pool_female_slowmo.mp4` | 5.4 used, slow motion | pool, side view, slow motion, a second swimmer (9L C) | rejected in 9L: not real time |
| `public/9l/px/*.mp4` (20 files), `public/9l/*.webm` (4) | | the Pexels and Commons clips looked through in 9L | none in the supported setting (`docs/PHASE_9L_VALIDATION.md`, section 2) |

**No suitable recording of a different swimmer is available.** The validation needs a new
one (section 2).

## 2. The recording that is needed

- A different swimmer from the pool clip's, who (or whose guardian, for a minor) agrees to
  the video being analysed and, under advice 1.7 on, to still frames of it being sent to
  the AI provider. The file stays private and out of git.
- Freestyle, at an even, comfortable effort (not a sprint, not a drill).
- Pool, camera **under water, from the side**, about 1 to 1.5 m below the surface, 3 to 5 m
  from the swimmer's line, roughly at mid-depth of the body; held still or panned slowly
  with the swimmer. Not head-on, not from the deck, not from above.
- The whole body in the picture: head, trunk, both arms' underwater pull on the camera side,
  hips, legs and feet; no one else crossing between the camera and the swimmer.
- At least **6 complete stroke cycles** (one arm), in real time (no slow motion), better 8
  or more: about 15 to 25 s of swimming. A clip of 30 to 60 s that includes the swim is fine.
- 1080p or more, 25 to 60 fps, good light, no strong backlight at the surface.
- Upload limits: under 180 s and 5,400 frames (the worker), under 500 MB (the upload page).
- Useful but optional: the swimmer's own note on level and goals in the profile (it is
  never sent to the model), and one person's hand count of strokes over a timed stretch.

## 3. Review checklist (independent of the model's own confidence)

For each area the reviewer fills six things, from the frames and the numbers, not from what
the model says about itself. `scripts/review_sheet.py` writes the worksheet with the cited
frames as the model was shown them.

| Area | 1. What a person can see directly | 2. What the pipeline measures | 3. What the model reports | 4. Do the cited frames show it? | 5. Is the correction appropriate? | 6. What stays uncertain |
|---|---|---|---|---|---|---|
| Body alignment | trunk and legs against the water line at reach, mid-pull and push; sag at the hips; same in several cycles? | `body_line_angle` (whole cycle, against the picture's level, often limited); experimental level at the swimmer | area review + any body finding | same moment in at least two cycles? | does the cue fit what is seen; is it safe and specific? | camera tilt and turn, refraction near the surface, body roll seen as a bend |
| Head position | head against the line of the trunk; lift before or during the breath | `head_height` (whole cycle) | head review / finding | frames before, at and after a breath? | "keep" is a valid answer | breathing side and timing are often not visible |
| Arm technique | entry, extension, catch, pull path, elbow shape, finish on the camera side | `pull_depth`, `elbow_angle_min`, `catch_forearm_angle` (2D), `pull_path_variation`; per-cycle phase times | arm findings | consecutive frames of the same phase in two cycles? | does it name the phase and the part; no ideal angle | the far arm, the recovery (above water), an elbow turned toward the camera |
| Legs and kick | leg position against the trunk; kick size; knee bend; scissoring | `leg_line_angle` only (whole cycle); the kick itself is not measured | legs review / finding | the kick burst shows a movement, one frame does not | no claim about propulsion | the far leg, bubbles, the kick is faster than the frame spacing |
| Stroke rhythm | spacing of strokes; a pause at the front; coordination of the two arms | `stroke_rate`, `cycle_duration`, `rhythm_variation`, phase times | rhythm finding | cycle numbers in the text match the frames' cycles? | whole-cycle time is not a phase | timing to the nearest frame; one cycle is not a habit |

For every recommendation also: is the evidence source right (a measurement named as support
must measure the same moment); are the cycles of the headline the claim's; is it one of the
labels "clearly supported / plausible but uncertain / not supported / cannot be assessed";
would a swimmer know what to do in the water. A domain with no suggestion: does its area
review say why, and is "nothing to change" credible from the frames.

## 4. Advice 1.8 readiness

Deployed (checked read-only on 2026-12-01): job `aquatrack-worker-cpu` on
`sha256:3cf75ba1…70a9f1` (`cpu-10b`, advice 1.8, prompt `2026.12-2`), 0 retries; no execution
since the 9Z run.

Local (146 tests of the advice, frames, 9T and level-reference suites passed; the full suite
passed 895 in 10B): direct / context / unrelated links; the headline about the claim's
cycles; frames named in the text shown first; visual-only, measured-only and hybrid
findings; several findings in several domains; the four-part assessment; context
measurements folded; all four domains and twelve measurements; earlier records still read.
The real 9Z answer rechecked under 1.8 keeps its three suggestions.

Not yet seen: a 1.8 document written by the deployed worker, and any model answer to prompt
`2026.12-2`.

## 5. Limits that a second swimmer cannot remove

- The camera-side arm only; the recovery and the far arm are not seen.
- Angles are 2D picture angles. The kick is not measured. The level reference depends on the
  camera; the experimental one on the pool's lines.
- What the model sees is its reading of 36 stills; the checks establish only that the frames
  it cites exist and are of a kind that can show the claim.
- One review by one person is not a validation; a coach's review would be stronger.

## 6. Cost of one real analysis (estimate)

- Model call: about 0.50 USD (9Z: 35,688 input and 5,419 output tokens at 8 and 40 USD per
  million). A longer clip does not add pictures (36 at most by default); more findings add
  output tokens.
- Cloud Run: one execution of 15 to 25 min at 4 vCPU / 16 GiB, on the order of 0.15 to
  0.25 USD before free allowances (a longer clip takes longer).
- No build or deployment is needed.

## 7. The one-run procedure (after the owner's approval)

1. Put the file in `test_videos/validation/` (ignored by git). Record its sha256, duration,
   resolution and fps (`shasum -a 256`, `ffprobe`); look at a contact sheet and check it
   against section 2. Stop if it does not fit.
2. Confirm production: `/health/ready` ready with an empty queue; the job on `cpu-10b`.
3. One upload through the deployed page with a QA account, using the deployed-flow spec,
   which records everything the owner can read and never retries:

       DEPLOYED=https://aquatrack-web-beta.vercel.app CLOUD_FILE=<path> CLOUD_NAME=<name> \
         CLOUD_EMAIL=<from docs/private/QA_ACCOUNTS.md> CLOUD_PASSWORD=<same> E2E_PORT=3217 \
         npx playwright test e2e/cloud_run.spec.ts

4. Read the execution in Cloud Shell: its name, image digest (`3cf75ba1…`), 0 retries, the
   one `POST …/v1/responses`, and that no image data is in the log.
5. Check the stored documents: analysis 1.4 / engine 0.5.0; advice 1.8 with
   `measurement_links`, `claim_cycles`, `comparison_role`, `assessment`, `model_answer`;
   frames 1.4; prompt `2026.12-2`; the usage.
6. `uv run python scripts/review_sheet.py docs/private/validation/<name> <video>` and fill
   the worksheet from the frames (section 3). Classify each finding.
7. Report: what was useful, what was not supported, how it compares with the pool clip, the
   real cost from the usage. No second run, no regeneration.
