# Phase 10E: checked joint marks, short coaching cards, Previous / Next (2026-12-02)

Local only: no build, no deployment, no analysis, no model call, no stored record changed or
reprocessed. Frames 1.6, advice 1.10, prompt `2026.12-4`. Earlier records stay as saved and
are read as before.

## 1. Joint marks that hold (frames 1.6)

`analysis/joint_checks.py` classifies each candidate point "usable", "suspect" or
"unavailable" with its reasons; `analysis/frame_annotations.py` decides what is drawn.
Details: `docs/ADVICE_FRAMES.md`, "Frames 1.6".

- Pose model (RTMW-x): confidence, cleanup and picture bounds as before; then segment length
  against this clip's own median of that segment (0.25× to 1.7×: foreshortening shortens, it
  does not lengthen), a wrist/elbow mix-up (wrist nearer the shoulder than the elbow with a
  stretched forearm), a one-frame excursion in body-relative coordinates (same origin in all
  frames compared, so the camera's movement drops out), a landing on the other side's joint.
  No ideal proportions. On the real pool clip 0-3.5% of present points are suspect; left and
  right points overlapping was first counted as a fault and dropped (knees overlap in 47% of
  side-on frames, which is normal).
- Coaching model: names, frame, crop mapping (advice 1.9), then lengths against the clip and
  the usable pose roots, where along the body the point lies, and distance from the pose
  model's own track in the neighbouring frames.
- Both for one point, more than 0.25 trunk apart: the one that passes is drawn; both pass or
  both fail: neither, recorded as a conflict.
- Limbs: from the coaching model where it marked two usable points of a limb the pose model
  lacks a point of; one gap may be filled; hand or foot only on its limb; every line checked.
- Nothing holds: the part of the swimmer outlined (dashed, labelled "Arm area" etc.), else the
  whole swimmer, else a callout that points nowhere. Never a made-up body point.
- Measured findings: a frame with a suspect point is passed over for a neighbouring one.
- Generated points never feed an angle, a timing, a cycle, a metric.

## 2. Short coaching cards

`frontend/app/lib/coachCard.ts`, `components/ResultCoach.tsx` (`CoachPanel`, `CoachCard`,
`MeasurementNotes`).

- Card: area · "AI coach" · at most one uncertainty word (opens the details) / short title /
  one sentence on what was seen / where on the video (time, stroke, frame n of m) / "Try this"
  / one comparison only when one cycle stands out against the typical value of a measurement
  not marked limited / "View detailed analysis".
- Advice 1.10 stores `headline`, `observed`, `cue` written for the swimmer (checked; refused
  ones left empty). Earlier records: whole stored sentences only (title; the first sentence
  of `noticed` without values, frame ids taken out; the first one or two sentences of
  `try_this`). Nothing is cut mid-sentence, reworded, or added; no extra model call.
- Details: evidence, what was seen in full, what it may mean, what to try in full, drill, how
  sure it is (four parts and doubts), keep in mind, the full comparison (or the related
  measurement as context), what the frames show, the frame ids cited, check next time.
- Real 9Z (as stored): main text 64 / 53 / 69 words, against about 203 / 228 / 175 words on the
  open card before.
- Measurement notes: measured differences with nothing recommended, apart, compact (title,
  typical vs the cycle, details, "Show on video"); never opened by default.

## 3. Previous / Next

- One shared selection (`chosenTopic` in the result page): navigator, chips, technique-area
  links and notes all set it; the stage and the card read it. Previous / Next move between
  recommendations only, stop at the ends (focusable, `aria-disabled`), arrow keys on the
  navigator. The filmstrip moves within a recommendation. A new topic opens on its first frame
  with something drawn (`startFrame`); frames are keyed by topic, so nothing stale stays.
- The page opens on the first recommendation in the analysis's order; with none, nothing is
  opened and the header gives the conclusion.

## 4. Tested

- pytest 928 passed (emulator tests included); `tests/test_joint_checks.py` (20, synthetic
  pose: clean geometry, confident wrong point, wrist/elbow mix-up, excursion, fast movement,
  camera pan, occlusion, foreshortening, valid and invalid generated chains, track
  disagreement, pose/GPT conflict both ways, limb coherence, impossible line, area outline,
  line only, callout pointing nowhere, unknown direction, crop mapping), and
  `tests/test_frame_annotations.py` (13, incl. advice 1.10 short texts).
- npm test 100 passed (`tests/coachCard.test.ts`: stored sentences, frame ids out, numbers
  rule, notes apart, default, Previous / Next ends, start frame).
- Browser `e2e/coach_10e.spec.ts` on the real 9Z result (as stored, checked again, and with
  hand-placed marks; not model output): position text and ends, card length and no frame ids,
  details, stage following Next / Previous, filmstrip not changing the recommendation,
  keyboard, technique-area link, GPT / hybrid / pose marks, the arm area outlined where the
  two sources disagree (0:11.98), measurement notes, legacy record, 390 and 1440 px, no page
  error, no sideways scroll. Default browser suite: 9 passed, 45 not requested.
- Not run: the earlier gated specs (9U, stage review, 9Y, 10A, 10D, observation and coach
  shots): their seeds are not at hand, and their stacked-card assertions are superseded; each
  says so at its top.

## 5. Not yet seen

A model answer to prompt `2026.12-4` (short texts, marks); how often real generated points
pass the checks; the thresholds on a second swimmer. These need a paid run.
