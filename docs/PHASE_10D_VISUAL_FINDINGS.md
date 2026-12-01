# Phase 10D: GPT visual findings drawn on their frames (2026-12-02)

Local only: no build, no deployment, no analysis, no model call. Advice 1.9 (prompt
`2026.12-3`), frames 1.5. Owner's direction: a finding the coaching model sees in the frames is
of the same standing as one the pose model measures, and the swimmer must be able to see it on
the picture; where the pose model has no usable point, the coaching model may place the body
points itself.

## 1. Why the joint overlays disappeared

Frames 1.4 (advice 1.7, 2026-12-01) showed every frame of a finding that rested on what the
model saw as filmed: `plain` frames with a crop and nothing drawn (`advice_frames._seen_frames`).
The reason given then was that no joint had been verified for what the model described. On the
9Z pool clip all three recommendations were seen findings, so every frame of every card was
plain; only the code's measured observation (n1) kept its skeleton. Nothing was broken in the
pose data: the drawing was switched off for that kind of finding.

## 2. Seen findings as first-class findings

- A seen finding was already never refused for missing pose data (advice 1.7 checks what was
  seen against the frames sent, not against the tracking). That stays.
- Its frames are now drawn (frames 1.5), from the pose model, from the coaching model, or
  both. A mark the checks refuse is dropped on its own; the finding stays.
- The frames the model marked are shown first (they are its clearest), then the frames its
  text names, then the rest it cited (at most six).

## 3. Pose model, coaching model, or both

`analysis/frame_annotations.py`, for each frame of a seen finding:

1. The body parts: from the finding's body part, title and domain (arm; legs; trunk; head),
   on the side it names, else the camera side.
2. The pose model's point for each part is used where it is usable: its own point, kept by
   the cleanup, confident, inside the picture. Knee and ankle only where the leg is plausible.
3. Where it is not, the coaching model's point for that frame (advice 1.9) is used.
4. One limb, one source: when the pose model misses a point of an arm or a leg beyond the
   shoulder or hip, and the coaching model marked two or more points of it, the whole limb is
   the coaching model's. A single extra point (the hand) is added to the pose model's limb.
   (Mixing point by point drew a zigzag arm on F35 of the pool clip: the pose model's usable
   "wrist" lay where the elbow is and its elbow behind the shoulder.)
5. `skeleton.source`: "pose_estimator" (all from the pose model), "gpt_generated" (all from the
   coaching model, or only its lines/areas), "hybrid" (both); each joint keeps its own source.
6. No angle, distance or value is drawn on these frames or computed from a generated point.

## 4. Schema changes

Contracts (`src/aquatrack/contracts.py`), all additions with defaults; older documents read as
before:

- Advice 1.9: `AdviceSuggestion.annotations: list[AdviceAnnotation]`. `AdviceAnnotation`:
  `frame` (sent frame id), `frame_index`, `t_s`, `body_part`, `side`, `callout`,
  `points: list[AnnotationPoint]` (`name`, `x`, `y` as 0-1 of the whole picture, `note`),
  `connections` ("shoulder-elbow"), `regions: list[AnnotationRegion]`, `certainty`
  (clear / likely / unsure), `source` "gpt_generated".
- Frames 1.5: `FrameJoint.source` ("pose_estimator" / "gpt_generated"), `FrameJoint.note`;
  `FrameSkeleton.source` ("" / "pose_estimator" / "gpt_generated" / "hybrid"),
  `FrameSkeleton.regions`; `AnnotationRegion` (`label`, `kind` line / area, `points`,
  `source`); `ProblemFrame.callout: FrameCallout` (`text`, `to`, `joint`, `source` model /
  finding).
- Prompt `2026.12-3`: the answer schema has `annotations` on every suggestion (strict JSON
  schema); the instructions say the marks show where to look and are not measurements.
- Frontend: `lib/problemFrames.ts` parses all of it (unknown sources fall back to the pose
  model's; points outside the picture are dropped); `lib/callout.ts` wraps and places the
  callout; `ProblemFrameStage.tsx` draws the marks (`MarkedOverlay`) and the callout;
  `lib/stageTopics.ts` `seenNote` says who placed the points.

## 5. Callouts

- The coaching model's own sentence for that frame, if it passed the same checks as the
  finding's text (numbers only from the input, no ideal angle, nothing invisible stated as
  seen, no unknown frame or cycle, at most 24 words): `source` "model".
- Otherwise a sentence of the finding's stored `noticed` that names this frame (or its
  cycle), with the frame ids taken out and without values ("0.83 s" belongs to the card);
  otherwise the finding's title: `source` "finding". Nothing is rewritten in the browser.
- It points at the body point the finding is about: the anchor order of the part (elbow,
  wrist, hand, shoulder for an arm; hip for the body line; knee for the legs; head), points the
  text names first, a point named as a place ("under the shoulder") not counted.
- The box sits above or below the marked body (where there is more room), inside the view;
  on a phone its text is at least 11 screen pixels high.

## 6. Tested

Synthetic (pytest, `tests/test_frame_annotations.py`, 12 tests): pose-only frames; coaching
model points where the pose is withheld, mapped from the cut-out to the whole picture;
hybrid with each point's source; one limb from one source; a single added hand; bad marks
dropped one by one (frame not cited, point outside, number in a note or callout, ideal angle)
with the finding kept; a measured finding carries no marks; lines alone; a 1.8 document with
no marks; the schema and prompt. Frontend (`tests/annotations10d.test.ts`, 5 tests): parsing
of the three sources, regions only, callout only, frames 1.4 plain records, untrusted points,
callout wrapping and placement.

Real data (no model call; `docs/private/`, not in git):

- 9Z, the real stored answer checked again (advice 1.7 → 1.9, no marks): 16 frames of the
  three seen findings, all drawn from the pose model with callouts from the findings' text.
  Callouts: "Left arm is nearly straight as the hand passes under the shoulder" (elbow), "In
  cycle 3 the left hand is forward and still extended before turning down." (elbow), "Body
  line bends slightly at the hips during the forward reach" (hip).
- 9Z with marks placed by hand in the model's answer format (a fixture, NOT a model output:
  `docs/private/validation/myswim1_10d_marks/answer_with_marks.json`), on frames each finding
  really cites:
  - s1 at 11.98 s (F09): the pose model's arm, the mark's callout ("The left elbow opens as
    the hand passes under the shoulder.");
  - s1 at 22.34 s (F35): the pose model has no usable left elbow there; hybrid (shoulder from
    the pose model, elbow, wrist and hand from the marks);
  - s3 at 15.97 s (F17): the pose points of that frame were withheld in the replay (every
    cited frame of the clip has them), so the frame is drawn from the marks alone, with the
    line of the trunk continued.
- 9X and 9Q (advice 1.6 and 1.3, measured findings): frames unchanged.
- Browser (`e2e/marks_10d.spec.ts`, emulator, port 3217): legacy (frames 1.4 plain, nothing
  drawn), pose, hybrid, coaching-model frames; the callout's pointer on a drawn point;
  "Hide markings" shows the frame as filmed; a cycle in the card moves the stage; the
  callout box inside the view; no page error; no sideways scrolling at 390 and 1440 px.
  Screenshots: `docs/private/ui_review/marks-10d/`.

## 7. What is implemented and what is not yet seen

Implemented end to end in code: the prompt asks for marks, the checks keep or drop them, the
frames use them, the page draws them. Not yet seen: a real model answer to prompt `2026.12-3`.
The marks shown here as the coaching model's were placed by hand from the frames; how
accurately the model places points on underwater frames, how often it marks, and the cost of
the extra output tokens are open until a paid run.

## 8. Limits

- A generated point is the model's reading of a 768-pixel cut-out; it can be off by a few
  pixels or on the wrong limb. It is drawn as where to look, never measured.
- The side named by the finding decides whose limb the pose model is asked for; a finding
  about the far arm gets the far arm's points, which the pose model often misses.
- Where pose and marks disagree on a trunk point, the pose model's is used.
- A finding with no usable pose point and no mark shows its frames with the callout only.
