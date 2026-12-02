# Advice frames and the skeleton overlay (frames 1.1, advice frames 1.0; seen findings: 1.5)

Still frames from the swimmer's own video for the AI suggestions of an Advice document, and
the joints drawn on every frame of the result page's stage. Code:
`src/aquatrack/analysis/advice_frames.py` (which moments), `analysis/problem_frames.py`
(`skeleton`, shared with the measured priority's frames), contracts `AdviceFrames`,
`FrameSkeleton` in `src/aquatrack/contracts.py`, `api/jobs.py` (`advice_frames_for`), parser
`frontend/app/lib/problemFrames.ts`, the stage's model `frontend/app/lib/stageTopics.ts`,
stage `frontend/app/components/ProblemFrameStage.tsx`. Tests: `tests/test_advice_frames.py`,
`tests/test_emulator_backend.py`, `frontend/tests/problemFrames.test.ts`,
`frontend/tests/stageTopics.test.ts`, `frontend/e2e/stage_review.spec.ts` (on request).

Status (2026-11-28): implemented; unit-tested on synthetic swimmers; looked at in a browser
on two public clips with two stored real advice answers. **Joint placement was checked by
eye on those clips only; it is not validated on other swimmers. Not deployed.**


Frames 1.2 (2026-11-30): an observation (`Advice.noted`) gets frames by the same rules, filed
under its id ("n1") in the same document; the job step runs when there is a suggestion or an
observation, with or without a model.

Frames 1.1 (2026-11-30): when the suggestion carries a comparison of the value pictured, the
frames are the flagged cycle in full and the cycle closest to the typical value; each frame
that pictures a value states it in words that name its kind (`measure`, "0.83 s after reach",
shown beside the video time and never in its place) and whether its cycle stands out
(`stands_out`); captions give the difference from the typical value. The coaching card shows
the observation in full with its numbers, the comparison, the reasons to doubt it, what the
frames show and what to try; a cycle with a frame is a button that shows it.

## 1. Who chooses the frame

Code, never the model. A suggestion already carries `evidence_refs` (checked when the advice
was built). The first reference that has an entry in `advice_frames.SPECS` decides what is
shown; a rhythm citation (`cycle_duration`) is used only when nothing more specific is cited.

| Cited value (or metric) | Moments shown | Drawn |
| --- | --- | --- |
| `front_phase_s` | full reach, then the start of the catch | arm; the wrist's path between the two |
| `catch_to_mid_pull_s`, `catch_forearm_angle` | start of the catch, then hand under the shoulder | arm, elbow angle, wrist path |
| `mid_pull_to_exit_s` | hand under the shoulder, then the end of the followed pull | arm, elbow angle, wrist path |
| `elbow_angle_at_mid_pull_deg` | the mid-pull that starts each cycle | arm, elbow angle |
| `min_elbow_angle_in_cycle_deg`, `elbow_angle_min` | the frame of the cycle with the most bent elbow (followed pull only) | arm, elbow angle |
| `wrist_deepest_below_shoulder`, `pull_depth`, `pull_path_variation` | hand under the shoulder | arm, elbow angle |
| `wrist_furthest_ahead_of_shoulder` | full reach | arm |
| `cycle_duration_s`, `cycle_duration`, `stroke_rate`, `rhythm_variation` | the mid-pull that starts each cycle, labelled with that cycle's time | arm, wrist path |
| `hip_below_shoulder_line`, `body_line_angle`, `leg_line_angle` | the same moment of different cycles | shoulder, hip, ankle if seen |
| `head_ahead_of_shoulder`, `head_height` | the same moment of different cycles | head, shoulder, hip |
| `knee_angle_range_deg`, `ankle_below_hip_line` | the most and the least bent knee of one cycle | hip, knee, ankle: always exploratory |

Not shown, with the reason stored (`empty_reason`): a citation with no entry, for example
`exit_to_next_reach_s`, the recovery above the water (`no_frame_rule`); no trusted cycle
(`no_cycles`); no frame whose joints pass the checks (`no_trusted_frame`).

Which cycles: the one with the largest value of the cited feature and the one with the
smallest (plus the middle one for single moments), so the frames show the difference the
suggestion talks about. The times a suggestion names (`times_s`) only narrow this to the
cycles whose own event lies within 0.13 s of one of them, when at least two do; a time is
never used as a frame. At most three frames per suggestion; an interval is always shown as
both its ends or not at all. If the event's frame fails the checks, up to two frames either
side may stand in, and the stored time is the frame actually shown.

Labels state only values of the motion profile the advice was made from ("Catch begins
0.84 s after reach") or the angle as pictured in that frame.

## 2. What is drawn, and how far it is relied on

`FrameSkeleton`: two or three joints with their positions (0 to 1 of the stored image, the
unmirrored picture), the segments between them, optionally the angle at the middle joint
(a 2-D angle measured in the picture's pixels, so it matches what is drawn) and the path one
joint took (the model's own points only). Never the 133-point skeleton, never an ideal or
corrected position, never an interpolated point.

A joint is used only when it is the model's own point (not filled in), has confidence of at
least 0.5 and lies at least 2% inside the picture. Each joint is then `verified` or not:

| Joint | Verified when |
| --- | --- |
| shoulder, hip, head | always (the body line metrics are measured from them) |
| elbow, wrist | the arm is the camera-side arm and the frame is inside an underwater pull that was followed (`usability`), the same rule the metrics use |
| knee, ankle | never: leg positions are not a measurement AquaTrack stands behind |

An arm angle is stated only for a verified arm; a frame that would have to state one from an
unverified arm is rejected. A leg drawing that is plainly not a leg (knee or ankle nearer the
shoulder than the hip, thigh or shin outside 0.2 to 1.5 trunk lengths) is not shown at all.

Per suggestion, `evidence`: `tracked` (every drawn joint verified), `estimated` (some are
the model's estimate only: typical for the reach, which lies before the followed pull),
`exploratory` (legs, or a suggestion the advice checks marked exploratory). The interface
draws verified joints solid and the others hollow with dashed lines, and says which it is
under the stage.

The measured priority's frames (`docs/PROBLEM_FRAMES.md`) are chosen exactly as before and
now also carry the timing arm's skeleton, without an angle.

## 3. The stage

> Since Phase 9U (`docs/analysis-9u/RESULTS_UI.md`) the single coaching card with Previous /
> Next described below is replaced by a list of finding cards (`ResultCoach.FindingCards`):
> one card per finding, any number of them, the open card being the stage's topic. Where
> this section says `CoachCard`, "Main focus" or Previous / Next, read that list. The rules
> about frames, labels and wording are unchanged.

One topic is shown at a time (`stageTopics.buildTopics`): each measured priority and each AI
suggestion is a topic with its own frames. The swimmer moves between topics with Previous /
Next at the top of the coaching card under the stage (`ResultCoach.CoachCard`, "1 / 3";
hidden when there is one topic; the ends are marked disabled; left/right arrow keys work on
the buttons; the short names from `tabNames` are the buttons' accessible names). The stage
has no topic tabs any more (owner's instruction, 2026-11-29): it only follows. The frames
(starting at the topic's first), the callout and the card (title, label, instruction and
the rest) all follow the chosen topic; the page's heading does not (it names the swim); the filmstrip moves only between that topic's frames.
Nothing rotates by itself, and after a press the page is moved only by as much as the
buttons would otherwise have shifted, so they stay under the finger. It opens on
a measured priority that has frames, else on the first topic that has frames.

Labels, never merged: Measured; AI suggestion; AI suggestion · tentative; AI suggestion ·
exploratory. What a label means is one sentence shown on demand (`LABEL_HELP`), not a block
of explanation. General practice is not shown on a result (it is not about the video).

## The result page around the stage (2026-11-29)

Order, top to bottom (`frontend/app/(app)/history/[id]/page.tsx`,
`components/ResultCoach.tsx`):

1. `ResultHeader`: the swim, from the upload's stored details: stroke and distance as the
   heading ("Freestyle · 50 m"; the file name when neither was stored), the date and the
   filming angle under it. It never changes with the topic (owner's instruction,
   2026-11-29); the file name is in the breadcrumb above it.
2. The stage.
3. `CoachCard` beside (desktop) or above (phone) the original video: "Main focus" or "Also
   worth trying", the evidence label, the topic's title and one lead: what to do (the
   suggestion's `try_this`) or, for a measured priority, what was found (a measured
   priority has no instruction of its own and none is written for it); one plain observation
   (`plainSentences`: the stored sentences that carry no number, word for word), the drill,
   and "Why this suggestion" (folded: the full observation with its numbers, why it
   matters, what to check next time, why it is tentative). The card has no playback button.
   Playing from a frame (owner's instruction, 2026-11-29): one button, in the heading of the
   original video directly on top of the player (`ResultCoach.PlayFromFrame`: "Your original
   video", "Frame 2 of 3 above is at 0:04.56", with "Play from 0:04.56" on the left). Its time is the frame
   chosen on the stage (the page keeps that choice), so it follows the filmstrip and
   Previous / Next. It seeks and plays; the page moves only if the player is not already in
   view. The stage and the card no longer carry "Play from here" / "Watch in your video".
   With no frames the stage is the player, and the times the suggestion cites are offered
   right above it ("Play from 0:02.48 ..."). There is one player on the page.
4. The saved-pose notice when it applies, and this week's plan as one row.
5. "Measurements & evidence", folded: what the coaching is based on (measured statements,
   what was repeated well, tracking limits), measurements, stroke data and tracking quality,
   what to film next, session details.

With nothing to work on (`emptyHeadline`) the header says, under the swim, which case it is: the clip could
not be measured; the AI read it and suggests nothing (its own summary); or no AI answer (the
measurements found nothing, and AI coaching was not run). Nothing is filled in.

No frames: the stage shows the video with the reason, and the suggestion stays readable.
No priority and no suggestion: "No measured issue to mark on the video", as before.

The close-up button shows the part of the picture around the marked joints (the swimmer is
often small in the frame); only the view changes, every mark keeps its place on the image.

## 4. Storage

The worker stores the frames once, right after the advice, while the video and raw pose are
on disk: Firestore `videos/{id}/frames/advice-{adviceId}` (the existing `frames` rule: owner
read, backend write), JPEGs in Storage beside the problem frames,
`analysis/{uid}/{id}/{analysisId}/frames/advice-{adviceId}/{videoFrame}.jpg` (a frame used by
two suggestions is stored once). A job that is run again finds the document and writes
nothing. Opening a result reads the document and the images; nothing is generated and no
model is called. Removed with the video.

A failure of this step leaves the analysis, the feedback and the advice as they are. Older
analyses and advice generated again with `POST /videos/{id}/advice` (the API has no video
file) have no advice frames: the suggestions are shown as text.

## 5. Limits

- Placement was checked by eye on two public clips. On a clip where the pose model is wrong
  the overlay is wrong in the same way; the checks only remove points the cleanup already
  distrusts.
- The frames show where values differ, not that the difference matters. They carry the
  suggestion's own label and never make it a finding.
- A 2-D picture: angles and paths ignore movement toward or away from the camera.
- No real clip has produced a measured priority, so "measured" and "both" were looked at
  with a SYNTHETIC priority on real cycle measurements.
- Callout text scales with the picture and is small on a phone.
- Still frames only; no overlay during playback.

## Frames 1.4 (2026-12-01)

- A finding that rests on what the model saw is shown with the frames it cited, as filmed:
  `evidence` "visual", `plain` frames with a `focus` and no joints, arrows or value.
- The frames of a measured finding follow the value its numbers are of (its comparison),
  not the first citation that has a frame rule. A whole stroke cycle is pictured by its two
  ends (mid-pull to mid-pull) and labelled as the time of the whole cycle.
- When the cycle that stands out cannot be pictured, the group says so and names the cycles
  shown for comparison.

`docs/VISION_COACHING.md`, section 8.

## Frames 1.5 (2026-12-02): seen findings are drawn

Owner's direction: what the coaching model sees is a finding of the same standing as what the
pose model measures, and the swimmer must be able to see it on the picture.

- The frames of a seen finding (`evidence` "visual") are marked, not plain. Each frame gets a
  `skeleton` with `source` "pose_estimator", "gpt_generated" or "hybrid" and every joint names
  its own `source`; lines or areas the coaching model marked are `skeleton.regions`.
- Which points: the body parts of the finding (its body part, title and domain:
  `frame_annotations.chains_of`) on the side it names (else the camera side). The pose model's
  point is used where it is usable (its own point, kept, confident, inside the picture; legs
  only where they look like legs). Where it is not, the coaching model's point for that frame
  is used (`AdviceSuggestion.annotations`, advice 1.9).
- One limb from one source: when the pose model misses a point of an arm or a leg (beyond the
  shoulder or hip) and the coaching model marked two or more points of it, the whole limb is
  the coaching model's. A single missing point (a hand) is added to the pose model's limb.
  Mixing point by point drew a zigzag arm on the pool clip.
- Nothing is measured from these marks: no angle, no distance, no value on the frame.
- Callout (`ProblemFrame.callout`): the coaching model's own sentence for that frame when it
  passed the checks (`source` "model"), else the sentence of the finding that names this frame
  or its cycle, without frame ids and without values (`source` "finding"), else its title. It
  points at the body point the finding is about (the elbow for an arm, the hip for the body
  line; a point named as a place, "under the shoulder", is not the part).
- Which frames: the frames the coaching model marked (its clearest, at most three asked), then
  those its text names, then the rest it cited, at most six, in time order.
- The page draws both sources alike. "Hide markings" shows the frame as filmed. The callout box
  sits above or below the marked body, inside the view, at least 11 screen pixels high.
- Earlier records: frames 1.4 (plain) are shown as before; a 1.8 document without marks is
  drawn from the pose model.

`docs/PHASE_10D_VISUAL_FINDINGS.md`.

## Frames 1.6 (2026-12-02): checked points, conflicts, and an outline when nothing holds

`analysis/joint_checks.py`. Every point considered for a seen finding's frame is classified
"usable", "suspect" or "unavailable" with its reasons (`FrameSkeleton.checks`):

- pose model: its own point, kept, confident, inside the picture (as before); then each segment
  against the same segment's median length over this clip (at most 1.7×, at least 0.25×: a
  limb can look much shorter side-on, not much longer); a wrist nearer the shoulder than the
  elbow with a stretched forearm; a one-frame excursion in body-relative coordinates (origin
  the same shoulder or hip in every frame compared, scale the clip's trunk, so the camera's
  movement drops out); a landing on the other side's same joint (a possible swap). Left and
  right points on top of each other are not a fault side-on. On the pool clip 0-3.5% of the
  points present are suspect.
- coaching model: the same anatomy against the clip's lengths and the usable pose roots; where
  along the body the point lies (a knee is not at the head end); how far it is from the pose
  model's own track in the neighbouring frames. There is no confidence to read.
- both for one point and more than 0.25 trunk apart: the one that passes is drawn; when both
  pass (or both fail), neither is drawn and the disagreement is recorded.
- a limb the coaching model marked with two usable points where the pose model lacks one is
  drawn from the coaching model; a single gap may be filled; a hand or foot only on its limb;
  every line is checked against the clip's segment length before it is drawn.
- when fewer than two points and no line are left: `ProblemFrame.highlight`, the band of the
  swimmer the finding is about (by where it lies along the swimmer, from the pose model's
  points in that frame or the cut-out), or the whole swimmer when the direction is unknown,
  dashed and labelled as an area; the callout points at it. When the swimmer cannot be found,
  the callout points nowhere (`points_to` "none"). No body point is ever made up.
- measured findings: a frame whose drawn points include a suspect one is passed over for a
  neighbouring frame, as for a joint that is not usable.


## Frames 1.7 (post-10G)

The skeleton's `source` is decided from what is drawn (`frame_annotations.drawn_source`): pose
points, coaching-model points, both ("hybrid", which includes the coaching model's outline drawn
with pose points), or `region_only` (only the coaching model's line or area). The page applies
the same rule to any stored record (`problemFrames.drawnMarks`) and names it per frame.
`docs/POST_10G_FIXES.md`.

## Frames 1.8 (Phase 10H)

Each stored frame also names `thumb`, a 256 px copy of its picture for the filmstrip (problem
frames 1.2 likewise). The stage always shows `image`; documents without `thumb` show `image` in
the filmstrip as before. `docs/PHASE_10H_LOADING_AND_BUILD.md`.
