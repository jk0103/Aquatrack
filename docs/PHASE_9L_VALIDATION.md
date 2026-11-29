# Phase 9K + 9L: dashboard redesign, and validation on other swimmers (2026-11-30)

What was done, what was actually observed, and what it does and does not show. Three real
analyses were run on the deployed service on clips of three people who are not the swimmer
of the earlier reference clips. Nothing here is mocked or taken from saved pose data.
Review material (pose files, overlays, screenshots) is in `docs/private/validation/`
(ignored by git); the clips are in `test_videos/9l/` (ignored).

**Reading this document.** "Ran" means the pipeline finished and stored a result. It does
not mean the result is accurate. Keypoints were judged by eye on overlay sheets: that is a
plausibility check, not a measurement of landmark error (no labelled reference exists).
Stroke timing was checked against a manual count on one clip only. Advice was read for
whether it is grounded in the stored numbers; whether it helps a swimmer was not tested.

## 1. Phase 9K (UI)

Home is a dashboard at zero, one and many analyses (latest analysis, measurements or
progress, this week's training, recent swims, profile); Progress no longer leaves half the
page empty (tile grid by count, balanced columns); Training, Calendar, Analyze, History,
Profile and the sign-in pages share one hero panel with swimming photographs
(`frontend/public/images/hero/CREDITS.md`: two US DoD public-domain photographs and two
frames of CC BY-SA 4.0 Commons clips; the earlier photograph with no recorded licence was
removed). The result page's layout was not changed. Commit `2823bbc`, deployed.

Checked: `tsc`, ESLint, 68 unit tests, build; Playwright on emulator data (journeys, stage
review, states, home, progress, training shots); screenshots of the deployed site at 1440,
1280, 768 and 390 px in light and dark for a one-analysis account, an empty account and the
signed-out pages, with no page error or horizontal overflow. Not checked: Safari and
Firefox, a screen reader, an account with many real analyses online (the many-analyses
state was seen on emulator data only), analysis-based training plans (no real finding has
ever triggered one).

## 2. Clips

| | Source | Licence | Person | Preprocessing | What it is |
|---|---|---|---|---|---|
| A | Pexels video 4866633 | Pexels licence (free use and modification; no redistribution as stock) | man in a dark wetsuit, open water | trimmed to 31.5–47.5 s, re-encoded H.264 crf 18, 1920x1080, 25 fps, 400 frames | side view, whole body, real time; **not a pool** |
| B | Wikimedia Commons, "Mary's Swim Boot Camp - Ceci's underwater freestyle video.webm" | CC BY 3.0 (uploader koolkatkari) | named "Ceci" by the uploader | none (14.05 s, 30 fps, 416 frames) | pool, **head-on and passing**, other people in the picture; not the supported view |
| C | Pexels video 8685954 | Pexels licence | woman in a pool | first 5.4 s cut out, 162 frames | side view, **apparently slow motion**, a second swimmer behind, swimmer leaves the picture |

About 35 Pexels clips and the Commons swimming categories were looked through. **No freely
licensed clip of a different swimmer in the supported setting (pool, underwater side view,
real time, at least six strokes) was found.** Each of the three departs from it in a stated
way, so none of them can show how reliable the measurements are in the supported setting.
That the three are different people from each other and from the earlier swimmer rests on
the sources (different uploads, a named person in B, a man and a woman, pool and open
water); identity was not otherwise established. Pexels uploader names were not recorded.

The fourth approved execution was **not used**: no remaining candidate would have answered
a new question.

## 3. The runs

All on `aquatrack-worker-cpu` (image `cpu-9g`, `sha256:5e86adcd…`), through the deployed
upload page, one at a time, no retries. Executions listed afterwards with `gcloud`: three
new ones, each succeeded, none duplicated.

| | Execution | Started (UTC) | Job time | Upload to result on the page | Model call |
|---|---|---|---|---|---|
| A | `nxldr` | 21:20:25 | 6 min 22 s | 5 min 5 s; coaching 56 s later, no reload | 1 (14 361 in / 2 323 out) |
| B | `k9wd2` | 21:30:06 | 4 min 7 s | 3 min 37 s; coaching 14 s later | 1 (6 754 in / 570 out) |
| C | `bxfcb` | 21:35:16 | 3 min 34 s | 3 min 13 s | none (nothing measurable: deterministic text) |

Totals for 9L: 3 of 4 executions, 2 of 4 model calls. Cost was not read from the billing
pages afterwards; by list prices the three executions are under USD 0.10 together and the
two model calls a few tens of cents (an estimate, not an observed charge).

## 4. Detection (YOLO11m) and pose (RTMW-x)

| | Frames with a swimmer box | of which carried by the tracker | Frames with several candidates | Median box confidence | Tracking grade | Pose valid |
|---|---|---|---|---|---|---|
| A | 399 of 400 | 95 | 12 | 0.54 | good | 100 % |
| B | 248 of 416 | 39 | 106 | 0.56 | limited | 42.8 % |
| C | 162 of 162 | 0 | 31 | 0.82 | good | 100 % |

Seen on the overlay sheets (by eye):

- **A.** Trunk and legs follow the body through the clip. The box twice shrinks to part of
  the body (frames 242 and 358) and the pose collapses there. **Left and right limbs swap
  between consecutive frames** on the dark wetsuit: the arm drawn as "left" is at times the
  other arm. Wrist jumps of more than 15 % of the box diagonal: 65 (left) and 96 (right)
  frame steps; 11 % of left-wrist frames were rejected by the cleaner.
- **B.** The swimmer is found for 4.4 s of 13.9 s. Early in the clip the box sits on a
  person standing on the deck, and after the followed stretch on another swimmer: the
  tracker's selection is not reliable when several people are in the picture. The system
  graded tracking "limited", which is right.
- **C.** Skeleton plausible while the whole swimmer is in the picture (about the first
  3.5 s); once she leaves the frame the limbs are drawn across each other. Tracking was
  still graded "good" and 100 % valid: **the grade does not catch a swimmer who is half out
  of the picture.** No measurement was made, so nothing wrong was reported.

The model's own score stayed high in places where the drawn limb was wrong (A's swaps, C's
last second): a score is not visibility, as the rules already say.

## 5. Stroke cycles

- **A, against a manual count.** On a 5 frames-per-second strip an arm passes straight
  down about every 1.15 s, so one arm's cycle is about 2.3 s (about 26 cycles a minute).
  The app's mid-pull events fall at those moments, but the swapped arm labels put them on
  the wrong arm: it trusted two "left" cycles, 2.32 s (a real cycle) and 1.27 s (half of
  one), and reported **33.5 cycles/min, about 28 % too high**, labelled *limited* (2
  cycles). Cycle count, rhythm variation and change over the clip were correctly
  unavailable.
- **B.** One right-arm cycle of 2.03 s inside the followed stretch; not checked by hand
  (the view makes it hard to count).
- **C.** No whole cycle (5.4 s of slow motion): correct. Had there been cycles, their
  times would have been the slowed ones: the app has no way to know a clip's real speed.

**Fixed (deterministic, with tests):** a trusted cycle is now marked a `fragment` when a
trusted cycle of the other arm spans it and no mid-pull of the other arm lies inside it
(`cycles.flag_unalternated`). On A's stored pose this drops the 1.27 s half-cycle and
leaves one trusted cycle of 2.32 s (25.9/min, matching the manual count, still *limited*).
The four earlier reference poses give exactly the same trusted cycles as before. No
threshold was changed. **This fix is in the code only: the deployed worker image was not
rebuilt, so the online service still has the earlier behaviour.**

## 6. The twelve measurements

Value, status and number of cycles as stored. "Assessment" is this review's reading.

| Measurement | A | B | C | Assessment |
|---|---|---|---|---|
| Stroke rate | 33.5 /min, limited, 2 | 29.6 /min, limited, 1 | unavailable | A wrong by about 28 % (section 5); B unchecked |
| Time per cycle | 1.79 s, limited, 2 | 2.03 s, limited, 1 | unavailable | A is the median of a whole and a half cycle |
| Cycles counted | unavailable | 1, **reliable** | unavailable | B: a count of one is true but "reliable" overstates a clip graded limited |
| Rhythm variation | unavailable | unavailable | unavailable | correct: too few cycles |
| Body line angle | 3.6°, limited | 24.6°, limited | unavailable | A plausible by eye; B is a head-on view, where this angle has no meaning: limited is the least it should be |
| Legs against trunk | −6.8°, limited | −14.1°, limited | unavailable | not checked against anything |
| Head against trunk | −0.03, limited | −0.07, limited | unavailable | not checked |
| Pull depth | 0.64 trunk, limited | unavailable | unavailable | A: arm identity uncertain, so uncertain |
| Elbow bend (min, 2D) | 131.2°, limited | unavailable | unavailable | A: the stage frame shows a plausibly drawn pulling arm at 7.28 s; one frame is not validation |
| Forearm at catch | 33.7°, limited | unavailable | unavailable | as above |
| Pull path variation | unavailable | unavailable | unavailable | correct |
| Cycle time, start to end | unavailable | unavailable | unavailable | correct |

Reliability classification: across the three clips **no value was called reliable except
B's count of one cycle**. Everything measured in poor conditions was limited or
unavailable, which is the intended behaviour, and the one wrong number found (A's rate) was
labelled limited. What is still unknown is the opposite case: whether values called
*reliable* in good conditions are right for a different swimmer. No clip tested it.

Also found: A's body-line basis read "level taken from the pool lines" in open water. The
source is straight lines found in the picture; it is now named that (`horizon.py`). Stored
results keep the old wording.

## 7. Coaching (GPT-6.2 Astra, high reasoning)

- **A: one suggestion**, shown as "AI suggestion · tentative", confidence low: check
  whether the difference in left-pull timing repeats. Every number in it is a stored one,
  its evidence references exist, it says itself that two cycles do not establish a habit,
  and its frame (7.28 s, "most bent elbow") is the moment it cites. **Its premise is the
  half-cycle artifact of section 5**: the advice is faithful to the measurements and wrong
  for the same reason they are. The checks on the answer cannot catch an upstream
  measurement error.
- **B: no suggestion.** The summary asks for a longer, level side view. Appropriate.
- **C: no model call**; the page says there was not enough clear swimming to coach from.

No unsafe advice, no ideal angles, no invented numbers in either answer. Whether any of
this advice improves anyone's swimming is untested. No extra call was made to critique it.

**Fixed (frontend):** with no suggestion and thin evidence (tracking not good, or fewer
than three reliable cycles) the result page's headline read "No clear technique issue in
this clip", as on B. It now reads "Too little clear swimming to judge technique". Unit
tested; deployed with this phase.

## 8. Open defects (not fixed)

1. Left/right limb swaps on low-contrast clothing (A). The alternation rule removes one
   consequence; arm metrics on such footage remain doubtful. Needs identity tracking of
   limbs across frames, or refusing arm metrics when swaps are detected.
2. Swimmer selection with several people in the picture (B).
3. Tracking grade stays "good" when the swimmer is partly out of the frame (C).
4. Slow-motion footage is timed as if real (C): cannot be detected from the file.
5. A count of one cycle is labelled reliable (B).
6. The deployed worker does not contain the fixes of this phase (no rebuild was approved).

## 9. What this validation supports

- The deployed flow works for new accounts and new files from other people: three of three
  finished and late results arrived without a reload. (Separation between accounts was
  checked in 9E and 9I, not again here.)
- In unsupported or poor conditions the system mostly declines to measure and says why.
- It does **not** show that measurements are accurate for other swimmers in the supported
  setting: that clip was not available. It needs a swimmer's own consented pool footage,
  filmed as `docs/STUDENT_TESTING.md` describes, with a manual count beside it.
