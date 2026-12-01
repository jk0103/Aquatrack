# Phase 9Z: the first real request with frames (2026-12-01)

The vision-first coaching of 9Y (`docs/VISION_COACHING.md`) was deployed and one real clip
went through it. Paid operations: one Cloud Build, one Cloud Run execution, one model call.
Times are UTC.

**What this shows and what it does not.** On one clip of one swimmer the model was sent 36
frames with the measurements, described movement that is in those frames, and gave three
suggestions about three parts of the stroke, each naming its frames; all three passed the
checks and are on the deployed page with the frames as filmed. The frames were opened and
compared with the claims by the author of this record (section 6): that is a review by one
reader, not a validation by a coach, and nothing here measures how often the model sees
correctly. One clip is one clip.

## 1. Before the request

- **A defect found by looking at the pictures.** The window around the swimmer was never
  applied: it read a confidence that is on another scale, so every picture was the whole
  frame. It now follows the pose model's own kept points and is never narrower than 0.7 of
  the picture (tighter cut off an arm the tracker had lost). The pictures of 9Y's contact
  sheet were therefore whole frames; the swimmer was visible in them, smaller.
- The package for this clip: 36 pictures of 768x432, in time order, ids F01 to F36; each
  time equals frame number / fps within a millisecond; every sequence frame lies in its
  cycle; the reach, catch and end-of-pull frames are at the tracked events; sequences of
  cycles 1, 3 and 6 (27), a kick burst (5), whole-picture frames (4); no two neighbouring
  pictures nearly alike; the tracked body inside the window in 35 of 36 (one frame has no
  tracked body and is sent whole). Looked at as a contact sheet: head, trunk, both legs and
  the near arm are in every frame; the lane rope crosses the upper back in many.
- The request: the motion profile with the four domains and twelve measurements; the frame
  list; each picture after its line of text; strict schema; reasoning effort high;
  `store=False`. Not in it: e-mail, account id, file name, notes, the experimental level
  reference (tested).
- The model's whole structured answer is now stored in the owner-only advice document
  (`model_answer`), so every check can be replayed without another request. Nothing of it
  is logged; the execution's log holds no image data (checked).
- The upload page says in one sentence that still frames go to the AI provider.
- A statement about propulsion or efficiency made as an observation is refused (it may be
  named as a possibility in "why it may matter").

## 2. Deployment

| | |
|---|---|
| Source | `5bb0816` (`feature/aquatrack-production`) |
| Cloud Build | `2f19287b-db89-498f-980e-5bef37817ada`, SUCCESS, 05:57:27 to 06:16:08 (18 min 41 s) |
| Worker image | `worker:cpu-9z`, `sha256:237079a1d48121fff501c2cd8699b88f93544ed3f29493ab6cbd1360ffdd7620` |
| Job | `aquatrack-worker-cpu` at that digest; 4 vCPU, 16 GiB, CPU, 0 retries, 5400 s, 180 s and 5400 frames: unchanged |
| Rollback | `cpu-9x` `sha256:c8d2d4f8fdb1e51b045ed3af95819e145966752e04e8e5b1584924a740894364` |
| Web | `aquatrack-hmntbngit` at https://aquatrack-web-beta.vercel.app (before: `aquatrack-dpe0vt8lz`) |
| API | not redeployed (`aquatrack-dei7t2hhv`): the page reads the documents itself |

Before the web deployment every listed deployment of `aquatrack-web` was one of this
project's own; nothing of the landing page was there to replace. `feature/landing-page` was
not touched or merged.

## 3. The run

| | |
|---|---|
| Clip | the pool clip, sha256 `bb6d1744c33db65f9ecffd5dd3c279ca1c8ace0ed9ae11fd16e530559f45e25d` |
| Video / analysis / advice | `hH2j9WKoKM8PTFOHfVm7` / `20261201T062059-01` / `d64d2a041260908bd8cf` (new; earlier results untouched) |
| Execution | `aquatrack-worker-cpu-zlqgz`, digest `237079a1…7620` (read from the execution), 0 retries, 06:23:46 to 06:43:44, exit 0 |
| Inference and measurement | 15 min 39 s (06:24:21 to 06:40:00); 11 min 45 s in 9X: the level reference and variation |
| Model call | one `POST …/v1/responses`, 200, answered at 06:43:26, about 3 min 25 s after the analysis was ready |
| Model | `gpt-6.2-astra`, reasoning high, prompt `2026.12-1`, strict schema, `store=False` |
| Sent | 36 pictures, 768x432 JPEG, detail "high", about 1.3 MB; a request of about 1.8 MB |
| Tokens | input 35,688; output 5,419 (2,684 of them reasoning) |
| Versions stored | analysis 1.4, engine 0.5.0, advice 1.7, frames 1.4 |

The twelve measurements are those of 9W and 9X, value for value. The frames recorded with
the advice (`visual.frames`: ids, frame numbers, times, windows) are identical to the
package built locally from the stored pose and the same file, so the pictures reviewed
below are the pictures that were sent, up to the video decoder.

Did the pictures arrive? The input was 35,688 tokens against 17,947 for the text-only
request of 9X; the prompt and the frame list account for a part of the difference, which
is not reported separately. The stronger evidence is the answer: it names frames by id and
describes, frame by frame, things that are in those pictures and not in the measurements
(section 6).

## 4. The answer

Raw: 3 suggestions, 2 observations, 2 "consistent" statements, 5 area reviews, 4 notes on
data quality. **Kept: all of it. Refused: nothing.** Replayed locally from the stored
answer and the rebuilt profile (same digest): the same result. The same answer checked as
if no frame had been sent: all three suggestions refused ("says it was seen, but no frame
was sent"), which is what should happen.

Area review, as stored:

| Area | Seen | Frames | The model's words |
|---|---|---|---|
| Body alignment | clear | F07 F10 F17 F25 F32 F35 | "The shoulder-to-hip outline is visible. It has a slight bend through the hips at full reach and looks straighter as the hand travels toward the hip." |
| Head position | partial | F03 F09 F14 F23 F29 | "The head generally follows the trunk without an obvious sustained lift. The surface and lane rope obscure the face during parts of the turn, so breathing timing is not clear." |
| Arm technique | partial | F07 F08 F09 F10 F23 F24 F25 | "The near left arm reaches forward near the surface, turns down, passes under the shoulder and bends back toward the hip. Entry, recovery and the far arm's full path are not clear enough to judge." |
| Legs and kick | partial | F17 F18 F20 F22 F24 F25 | "The feet separate in height and come closer together again. The burst shows a knee flexing as the heel rises, but overlap and bubbles make a beat count unreliable." |
| Rhythm | partial | F07 F08 F09 F17 F23 F24 F32 F33 F34 | "The left reach, catch and mid-pull are recognizable on repeated strokes. The marked time out front varies more than the time from catch to mid-pull." |

Suggestions (all three `both`: seen, with a measurement named):

1. **Arm technique: "Left arm is nearly straight as the hand passes under the shoulder".**
   "In F08–F10 and F23–F25, the elbow has some bend at the catch, opens as the hand comes
   under the shoulder, then bends more as the hand travels back toward the hip. The tracking
   also shows an open elbow at the upper-arm timing mark: 176.8 degrees in cycle 1 and
   171.94 degrees in cycle 3." Cue: keep the long reach; as the hand starts down let the
   fingertips tip toward the floor while the elbow stays a little farther forward; do not pin
   the elbow or force a sharp bend. Drill: easy swim with one focus. Its own limit: an elbow
   bent toward the camera can look straighter than it is. Stored as tentative (the model
   called the arm only partly visible), with `elbow_angle_min` named as limited.
2. **Stroke rhythm: "Left hand stays forward longer on one marked reach".** "In cycle 3 the
   left hand is forward at F17 and still extended through F22 before turning down at F23.
   The marked reach-to-catch interval was 0.83 s, versus 0.33 s in cycle 1, 0.38 s in cycle 2
   and 0.47 s in cycle 6. The hand is already forward before some of the reach marks, so
   this is worth checking rather than calling it a definite pause." Cue: keep the length of
   the reach and let it flow into the catch without adding a wait. Drill: even-effort
   repeats. Tentative.
3. **Body position: "Body line bends slightly at the hips during the forward reach".** "At
   the reaches in F07, F17 and F32, the trunk slopes down toward the shorts, then the legs
   extend above the line the trunk would make if continued past the hips. The cycle-level
   leg measurement points the same way, with a median of -10.8 degrees. This is a bend
   through the middle, not a persistent drop of the feet." Cue: keep reaching from the
   shoulder with the lower ribs and pelvis lined up; leave the kick relaxed. Drill: kick on
   your side. Stored as clearly seen.

Also kept: an observation of the kick burst ("one heel rises toward the surface as that
knee bends, while the other foot stays lower"); cycle 7's shorter cycle time, with "That
comparison does not identify which part of the stroke changed" (the distinction 9X lacked);
the head staying close to the trunk line ("There is no clear reason here to push your head
lower"); the repeatable catch-to-mid-pull time. One observation made by code remains (pull
depth in cycle 6); the reach-to-catch one is now covered by suggestion 2 and is not shown
twice.

## 5. What was not suggested, and why that is not a gap

Head: reviewed, described as in line, no change suggested; the measurement agrees (-0.03).
Legs: reviewed and described; no suggestion, with the reason that overlap and bubbles make
the kick unreadable. Neither was skipped: each has its review with frames. Whether a coach
at the pool would find something there cannot be said from this.

## 6. The frames against the claims (one reader's review)

The cited frames were opened at the size sent (`docs/private/validation/myswim1_9z/audit_*.jpg`,
private). The labels are review judgments, not certifications.

| Finding | What the frames show | Judgment |
|---|---|---|
| 1, arm | F08 and F23 (catch): the near arm angled down and forward with a little bend. F09 and F24 (mid-pull): the arm hangs almost straight under the shoulder. F10 and F25: the elbow clearly bent, hand moving back toward the hip. The sequence described is what the pictures show, in two cycles. | **Clearly visually supported**, as a description. Whether the arm is truly that straight is uncertain for the reason the model gives (an elbow bent toward the camera looks straighter). |
| 2, reach | F17 (reach, 15.97 s) and F22 (16.58 s): the arm is still extended forward; F23 (16.80 s): it has turned down. In cycle 1, F07 (11.53 s) extended and F08 (11.86 s) already in the catch. But F06 (11.13 s), before cycle 1's reach mark, also shows the arm extended: the reach mark is not where the arm first lies forward. | **Plausible but uncertain.** The frames agree with the numbers; the numbers depend on where the tracker puts the reach, as the model itself says. One cycle. |
| 3, body | F07 and F17: the back slopes down from the shoulders to the hips and the legs rise from the hips to the feet, a shallow angle at the hips. F32: flatter, the angle is hard to see. F20: similar to F17. | **Plausible but uncertain.** Visible in two of the three reaches. The camera is turning and the view cannot separate body roll from a bend, as the model says. |
| Kick observation | F18 to F22: one foot higher than the other, a knee bending; splash at the feet. | Supported as a description; nothing is concluded from it. |
| Head | F03, F12, F23, F27: the head in line with the trunk; the face partly behind the rope or the arm. | Supported. |

Invented or unsupported: nothing found. No claim about the recovery, the far arm, speed,
propulsion or breathing; no angle or time that is not in the measurements (the two elbow
values are the profile's own); cycle numbers as given with the frames. One imprecision in
what the page shows, not in the answer: the first card's numbers are the comparison of the
elbow angle at mid-pull over cycles 1, 2, 3 and 6 (cycle 6 flagged at 179.0), and one of
its listed limits refers to that flagged cycle, while the text speaks of cycles 1 and 3.
True, but it reads as if it were about another cycle. Left as it is.

Measurements were used correctly: every value quoted is in the profile; the limited ones
are named as limited; the level reference's shift is cited as a reason to judge shape and
not angle.

## 7. Against the numeric-only result of 9X (same clip)

| | 9X (advice 1.6, numbers only) | 9Z (advice 1.7, frames and numbers) |
|---|---|---|
| Suggestions | 1: two shorter cycle times | 3: arm shape through the pull; a longer wait in front in one cycle; a bend at the hips at the reach |
| Observations by code | 2 (reach-to-catch, pull depth) | 1 (pull depth; the other is now a suggestion) |
| Parts of the stroke with something said | rhythm, arm | body alignment, head, arm, legs, rhythm |
| What a swimmer can do with it | keep an even beat | a cue for the catch, a cue for the reach, a cue for the trunk, and "leave the head as it is" |
| Evidence shown | values by cycle, frames with joints drawn | the frames it saw, as filmed, plus values where there are any |
| Refused | 0 | 0 |

Is it more useful as coaching? On this clip, yes, with limits. New through the pictures:
the shape of the arm through the pull (the numeric system had an elbow value marked limited
and could not make a suggestion of it), the trunk and hips at the reach (there was no
measurement of that at all), a description of the kick and an explicit "nothing to change"
for the head. The same pictures also let it qualify the timing finding ("the hand is
already forward before some of the reach marks"). Against that: two of three suggestions are
marked tentative and two of three rest on a reading of pictures that a second reader calls
plausible, not certain; the advice is one model's reading of 36 stills of one swim; and it
cost about twice as much. More suggestions is not the measure: what changed is that the
advice is about what the swimmer does with the arm and the body, not only about numbers
that differ between cycles.

## 8. The deployed page

Recorded on the open page (never reloaded): result at 06:40:01 with the coaching being
prepared, four cards at 06:43:27. No page error, no console error.

- Overview: 24.1 /min; 10 of 12; tracking limited, 76%; 4 findings, "3 recommendations · 1
  observation".
- Cards: evidence named on each ("Seen in the video (tentative) and measured" twice, "Seen
  in the video and measured" once; the observation "Measured difference"); cue and drill on
  each recommendation; the limits under "Keep in mind".
- Frames: 6, 6, 4 and 3; the recommendations' frames are the video's own, nothing drawn,
  with their video time and cycle; the note "Your video as filmed: nothing is drawn on
  these frames"; the observation keeps its drawn joints. No broken picture.
- Four areas, twelve rows; each area shows "Seen in the frames" with the model's review.
- The experimental level reference sits in the body line row when opened, marked
  experimental; `body_line_angle` (2.0, limited) is unchanged.
- 1440 and 390 px, light and dark; no overflow at 390.
- Earlier results on the deployed page: the 9X one (3 cards) and the 9Q one (no card), both
  with four areas and twelve rows. The 403 in the console on the 9Q result is still there.
- Not produced by this answer, so not seen online: a visual-only finding, a measured-only
  suggestion beside visual ones, a refusal. They are covered by local tests only.

## 9. The experimental level reference online

`surface_reference`: experimental, 4.0 degrees over 2 of 5 cycles, a reference in 57.9% of
the swim's frames. Locally the same file gave 4.4 over 3 cycles (62%): the two machines
decode the video slightly differently and a cycle fell under the 80% bar. That it moves
between machines is a further reason to keep it experimental. `body_line_angle` is not
replaced, and the value is not given to the model.

## 10. Cost

Model call, from the usage the API reported and the prices on the provider's model page
(read 2026-12-01: 8 USD per million input tokens, 40 USD per million output tokens, image
tokens billed as input): 35,688 x 8 / 1e6 = 0.286 USD; 5,419 x 40 / 1e6 = 0.217 USD;
**about 0.50 USD**. How much of the input was pictures is not reported; the 9Y estimate was
14,544 picture tokens, and the difference from the text-only request (17,947) is 17,741,
which also contains the longer prompt and the frame list. The 9Y estimate (0.4 to 0.5 USD)
held at its upper end. The 9X call was about 0.25 USD.

Estimated from list prices, not read from the billing pages: Cloud Build 18.7 build-minutes;
Cloud Run 20 min at 4 vCPU and 16 GiB, on the order of 0.15 USD. No billing page was read.

## 11. Limits

- One clip, one swimmer, one answer. No second reader, no coach.
- The checks establish that cited frames exist and can show the kind of claim. Whether the
  model saw correctly is a matter of looking, as in section 6.
- All three suggestions named a measurement: a finding resting on pictures alone, a refusal
  under 1.7 and the summary replacement have not occurred on real data.
- The recovery, the far arm and the breathing are not visible in this setting.
- The lane rope crosses the swimmer's back in many frames of this clip.
- `stage_review`, `coach_shots`, `observation_shots`, `states` and, since the scratch
  seeding was lost with a restart, the seeded `results_9u` and `visual_9y` specs were not
  rerun in this phase (they passed at `382a903`; since then one sentence on the upload page
  changed in the frontend).
