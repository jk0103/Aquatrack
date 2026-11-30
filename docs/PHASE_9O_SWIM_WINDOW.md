# Phase 9O: reliability judged on the swim that was measured (2026-11-30)

A real clip of a swimmer filmed in a pool from the side (private, not in the repository;
referred to here as "the pool clip") gave a stroke rate of 24.1 cycles/min against about
23.6 counted by hand, and yet every measurement was labelled *limited*, the page said "Too
little clear swimming to judge technique", and the advice warned that the strokes might be
another swimmer's. This phase corrects the cause. The aim is not more *reliable* labels: it
is that each label rests on the frames the measurement was taken from.

Kinds of evidence below: **cloud** (a real execution on the deployed service), **replay**
(the analysis code run again on the stored output of the real models), **synthetic** (a
simulated swimmer in `tests/`), **by hand** (counted by a person on a 5 frames-per-second
strip, to 0.2 s). Nothing here was checked against an independent measurement of angles or
depths: those values are plausible by eye at most.

## 1. What went wrong

The clip is 26.5 s. The camera starts above the water (people on the pool deck), goes under,
the swimmer enters at 7.3 s and is followed to 24.5 s, and the camera comes out again.

- The tracker split the clip into 40 runs: 26 in the first 1.9 s and 13 in the last 2 s,
  all among people above the water, and **one continuous run for the whole swim**
  (3.64 to 24.47 s). No change of person lies between the first and the last stroke cycle
  (9.48 to 24.21 s).
- Engine 0.2.0 asked one question of the whole clip: did the box move between runs while
  two or more people were detected somewhere? Yes, 39 times. It then held every
  measurement at limited and told the model so.
- The same clip-wide view gave "52 % of frames have a usable pose", although for a third
  of the clip there was nobody to follow.

So the 9M safeguard was right about the clip and wrong about the measurements: it could
not tell a change of person in the swim from one on the deck.

## 2. What changed (engine 0.3.0)

**The swim window** (`quality.swim_window`): the longest stretch in which the detector has
the target swimmer in the picture, bridging gaps of up to 1 s (the constant the sections
already use). The tracking grade is judged on it with the unchanged criteria.

- It is taken from the detector's boxes, not from where the pose came out usable. A frame
  in which the swimmer was found and the pose failed is inside the window and counts
  against the tracking, so the window cannot be made to look good by leaving out its own
  failures (synthetic test: a swimmer detected throughout with a pose in a quarter of the
  frames is still *insufficient*).
- Whole-clip figures are still computed and stored. Limit: a swimmer the detector misses
  for more than 1 s splits the window, and the part outside it is not judged.

**Changes of the person followed, by where they happened** (`quality.changes_between`; a
change counts for a stretch of frames when the run left and the run entered both touch it):

| Where | Field | Effect |
|---|---|---|
| anywhere in the clip | `identity_breaks`, `subject_uncertain` | recorded, as before |
| during the swim or within 1 s of its ends | `person_changes_near_swim` | tracking grade at most limited |
| between the first and the last stroke cycle | `person_changes_in_cycles` | every measurement held at limited; a cycle that runs across a change is not counted |

The four cases asked for:

- A, a change outside the swim: recorded, no effect on grade or measurements.
- B, a change inside a cycle: that cycle is dropped and everything is held at limited.
- C, two kept runs with a change between cycles: everything held at limited (nothing shows
  the two runs are one person).
- D, several people around the swim (video B of 9L): see section 4.

No threshold was added or changed.

## 3. The pool clip, before and after (replay of the stored pose)

Tracking: grade *limited* before and after, for different reasons. Before: 52 % valid of
the clip, 13 % of frames someone else, "moved between people 39 times". After: 76.4 % valid
of the swim window (7.26 to 25.44 s; under the 80 % bar because the swimmer is at the
picture's edge in 19 % of it), 13 changes right at the swim's end, **0 inside the cycles**,
26 away from the swim.

Trusted cycles are the same seven (five of the left arm, which is timed). The two short
"left" fragments around 18.2 s, where one pull was given to the wrong arm, are still
rejected.

| Measurement | Value before / after | Label before | Label after | Cycles | Usable frames | Why |
|---|---|---|---|---|---|---|
| Stroke rate | 24.1 /min, same | limited | **reliable** | 5 | n/a | the only reason was the clip-wide change of person; agrees with the hand count |
| Time per cycle | 2.49 s, same | limited | **reliable** | 5 | n/a | as above |
| Cycles counted | none | unavailable | unavailable | | | 2 of 7 left-arm cycles unclear: a count would be wrong |
| Rhythm variation | 9.1 %, same | limited | **reliable** | 5 | n/a | five cycles, bar is four; not checked against anything |
| Body line | 2.0° (cloud), 1.3° (replay) | limited | limited | 4 | 91 % | the level reference wandered 16 to 17° as the camera tilted |
| Legs against trunk | −10.8°, same | limited | **reliable** | 4 | 91 % | relative to the trunk, so camera tilt does not enter; plausible by eye only |
| Head against trunk | −0.03, same | limited | **reliable** | 4 | 91 % | as above |
| Pull depth | 0.77 / 0.76 trunk | limited | limited | 4 | 68 % | arm usable in 68 % of pull frames (bar 70 %) |
| Elbow bend (2D) | 119.8°, same | limited | limited | 3 | 68 % | picture angle; 68 % |
| Forearm at catch (2D) | 30.5° / 29.9° | limited | limited | 2 | 68 % | two cycles; picture angle; 68 % |
| Pull path variation | 0.14 / 0.13 trunk | limited | limited | 3 | 68 % | 68 % |
| Cycle time, start to end | none | unavailable | unavailable | | | each third needs three cycles |

Five of ten become reliable, five stay limited each for a reason of its own. "Reliable" is
the pipeline's label for "enough cycles and enough usable frames": for the two timing values
it is now also backed by a hand count on this one clip; for the three others nothing
independent exists. The small differences between cloud and replay in three position values
come from the level reference, which is read from the video's lines and was decoded on
different machines.

Still true of this clip and still visible: the arm in the air is drawn towards its
reflection on the surface; some boxes include the reflection; one pull at 18.2 s is given
to the wrong arm; the camera tilts; the swimmer is partly outside the picture for 19 % of
the swim.

## 4. Other saved poses (replay)

| Clip | Grade before → after | Measurements |
|---|---|---|
| Three reference clips with measurements | good → good (window = whole clip) | every value and label identical |
| Passing-swimmer reference | insufficient → insufficient (39 % of its window) | none, as before |
| A (9L, open water) | limited → limited (77.8 %) | identical; the half cycle still rejected; 25.9 /min limited |
| B (9L, several people) | limited → limited (48 % of its window; 7 changes during or next to the swim) | identical: 0 reliable |
| C (9L, leaves the frame) | insufficient → insufficient (35 %) | none |

About B, plainly: its one measured cycle lies inside a single run, with no change of person
inside it, so the hold "it is not certain every number belongs to the same swimmer" no
longer applies to it. B is still limited throughout: its tracking grade (changes of person
right around the swim, under half its window usable) and its single cycle each see to that,
and the clip-level record of several people is unchanged. What B showed in 9L, that the box
can drift to another swimmer *inside* one run, is not detected by this rule or by the old
one; it remains an open defect.

## 5. Advice context and result page

- Profile 1.3: the tracking section gives usable pose for the swim beside the whole clip,
  and changes of the person followed in three places (inside the measured cycles, during or
  right next to the swim, whole clip). Checks 1.2: "the box moved between people" makes a
  suggestion tentative only when a change lies inside the measured cycles. Model, reasoning
  effort, prompt and every other check unchanged.
- Result page, nothing to work on: "Too little clear swimming to judge technique" is kept
  for fewer than three clear cycles; with three or more and tracking below good it reads
  "Stroke timing measured, no technique change supported"; with good tracking "No clear
  technique issue in this clip". Layout unchanged. The stage shows the usable-pose share of
  the swim where the analysis records it.

## 6. Tests

Synthetic (`tests/test_reliability.py`, 21 tests, 7 new): people followed before the
swimmer arrives; after the swimmer leaves; a change right at the end of the swim (grade
limited, measurements free); a change inside a cycle (cannot be ignored); two kept runs
between cycles; pose failures inside the window count; the advice profile says where the
changes were. Whole suite: 804 passed with the emulators up; ruff clean; frontend `tsc`,
ESLint, 68 unit tests, build, 8 browser journeys.

## 7. Worker and deployment

| | |
| --- | --- |
| Source | commit `ae3fb09`, cloned from the pushed branch in Cloud Shell |
| Build | Cloud Build `293a1e32-9b90-4faa-9bee-a2e2461750b2`, `RUNTIME=cpu`, 07:07:25 to 07:28:11 UTC (20 min 47 s), success; the only build of this phase |
| New image | `worker:cpu-9o`, `sha256:4433c7c195bccae463e2b92c269c325b2dbe22f50f55d64a1479ba3d11770328` |
| Job | `aquatrack-worker-cpu` updated once, to that digest only; read back: 4 vCPU, 16 GiB, no GPU, 1 task, 0 retries, 5400 s, the video and frame limits still set |
| Kept | `cpu-9m` `sha256:ea2c7899…e74f` (rollback), `cpu-9g`, `cpu` |
| Web | `aquatrack-web` redeployed (`aquatrack-5jf4jne4j`) for the heading and the swim-window figure |
| Unchanged | the Vercel API (it ignores fields it does not know), Firebase, the scheduler |

Rollback: `gcloud run jobs update aquatrack-worker-cpu --region us-central1 --project
aquatrack-9b-test-516210 --image
us-central1-docker.pkg.dev/aquatrack-9b-test-516210/aquatrack-test/worker@sha256:ea2c7899025269e6858b43a89f8feec6d7431721dc74142851f5919cd432e74f`.

## 8. The one cloud run (pool clip again, same file)

The same file (sha256 `bb6d1744…e25d`, unmodified), uploaded through the deployed page by
another QA account, so the 0.2.0 analysis stays as it is beside the new one.

| | |
| --- | --- |
| Execution | `aquatrack-worker-cpu-w8pbz`, succeeded, container `exit(0)`, image digest `4433c7c1…0328`, 4 vCPU, 16 GiB, 0 retries |
| Times (UTC) | created 08:02:56, started 08:05:52, worker up 08:07:32, analysis ready 08:20:56, model answered 08:22:17, advice frames 08:22:23, completed 08:22:29: 16 min 36 s running |
| Stored | `engine_version` 0.3.0, advice checks 1.2, pose source `local` |
| Raw pose | identical to the 0.2.0 run's, value for value (largest difference 0.0) |
| Model calls | one (14 743 tokens in, 3 075 out) |

Every value and label is the one the replay gave (section 3, "after" column, with the cloud
values where the two differ): stroke rate 24.1 /min, time per cycle 2.49 s, rhythm
variation 9.1 %, legs −10.8° and head −0.03 *reliable*; body line 2.0°, pull depth 0.77,
elbow 119.8°, catch 30.5°, pull path 0.14 *limited*; count and change over the clip
unavailable. Tracking *limited*: 76.4 % of the swim's frames usable (52.5 % of the clip),
19 % at the picture's edge, 13 changes of person right at the swim's end, 0 inside the
cycles, 26 away from the swim. Five trusted left-arm cycles; the two fragments around
18.2 s still rejected.

By hand the rate was about 23.6 /min (0.2 s resolution): 24.1 agrees within that.

**Advice.** One suggestion this time, "Check the timing from left reach to catch", shown
as *AI suggestion · tentative* (the checks added "the swimmer could not be followed cleanly
through this clip", because tracking is limited). It rests on four pulls: reach to catch
took 0.33, 0.38, 0.47 and 0.83 s while catch to mid-pull took 0.12 to 0.14 s each time. All
numbers are stored ones; nothing was rejected; it says itself that a longer interval "does
not mean the hand stopped", gives one cue and one check for the next clip, and states that
the measurements "do not justify changing your elbow angle or kick". The data-quality note
now reads "The tracker changed people 13 times during or next to the swim, but not within
the measured cycles". Three frames were made for it and load on the stage (reach, catch,
with the stored timings as captions).

What that does and does not show: the model was no longer told that the strokes might be
someone else's, and with the same pose it made a qualified suggestion where before it made
none. Whether the 0.83 s interval is the swimmer or the pose is not known: it belongs to
the pull just before the one that was given to the wrong arm, and reach and catch are
placed from the wrist, which was usable in 68 % of pull frames. One clip, four pulls; the
label "tentative" is the right one. Nobody checked whether the cue helps.

**Page.** Open from upload to the end without a reload. Waiting 4.5 minutes for the new
image's first start, then the stages, the result at 08:20:57 with the coaching note
pending, the suggestion at 08:22:18. Stroke rate *Reliable* 24/min, tracking *Limited* with
76 % pose found, the coaching card, "Frame 1 of 3", the original video with "Play from".
With a suggestion present the empty-result heading is not shown, so its new wording was
exercised by unit tests only.

## 9. Cost

Observed: the billing account's overview for 1 to 30 November 2026 showed cost ₩199,
savings ₩199, total ₩0 when read after the run (billing data can lag by a day, so today's
build and executions may not all be in it). OpenAI's usage page was not read.
Estimates at list prices: this execution about USD 0.10 (996 s of 4 vCPU and 16 GiB), the
model call a few tens of cents, the build inside Cloud Build's free minutes.

## 10. Still open

- A box that drifts to another swimmer inside one run is not detected (video B).
- Limb left/right swaps (one in this clip), the recovery arm drawn towards its reflection,
  boxes that include the reflection.
- The level reference moves with a tilting camera: body line stays limited for it.
- Slow motion is timed as real.
- The window comes from the detector: a swimmer it misses for more than a second is
  outside what is judged.
- Angles and depths have never been compared with an independent measurement. The timing
  agreement is one clip against a hand count.
