# Phase 9R: what was measured is shown even when nothing is recommended (2026-11-30)

In 9Q the model, rightly, recommended no change on the pool clip, and the result page then
showed no frame and no comparison at all, although the analysis had measured a clear
difference between the swimmer's own cycles. This phase separates the two things: **what
was measured** is shown on its own; **whether to change anything** stays a separate
statement. No video was analysed, no model was called and the worker was not rebuilt
(section 8).

## 1. Why a result without a suggestion had no frames

Three couplings, each on its own enough:

- Frames were chosen only for the suggestions of an advice document, and the job step did
  nothing unless the advice came from the model and had at least one suggestion.
- The measured comparison (9P) was stored only on a suggestion. With none, it existed only
  inside the profile sent to the model, which is not stored.
- The page loaded the advice frames only when there were suggestions, and built its topics
  (the card and the stage) only from measured priorities and suggestions.

So the decision "is there something worth looking at" was the model's decision "do I
recommend a change".

## 2. Observations (advice 1.4, frames 1.2)

`advice_evidence.noted` produces, from the same deterministic comparison as 9P, at most one
**observation** per analysis, stored in the advice document as `noted`: an id, a title, the
comparison, what it could mean, and the statement that no technique change is recommended
from it. Every sentence is written by code from the comparison; the model writes none of
it and is not asked. It is stored whether the advice came from the model or not, since what
was measured does not depend on a model having been asked.

Which difference, so that not every measurement becomes one:

1. only values that have a per-cycle series over the trusted cycles of the followed arm
   (ten features; leg values are not among them);
2. only when one cycle stands out as in 9P (further from the others' typical value than
   they are spread, and further than the measurement's stated uncertainty);
3. only when it does so by at least twice that spread (`NOTED_MIN_RATIO`). This is a choice
   about what is worth a swimmer's attention, made in one place; it is not a threshold for
   a fault and nothing is diagnosed from it;
4. the strongest one, and not one a kept suggestion already shows.

On the pool clip six features have a cycle that stands out by rule 2; one passes rule 3,
the reach-to-catch time (0.45 s against a spread of 0.14 s among the others). A synthetic
steady swimmer gives none.

Wording, fixed by code: the title says "was measured longer than the others"; the meaning
is "It could mean …" and exists only where it follows from the definition of the value
(a longer reach-to-catch time: the arm stayed extended longer before it began to pull);
with a reason to doubt the value it adds "Tracking uncertainty means it is not confirmed
that you moved differently", otherwise "One cycle does not show a habit"; the conclusion is
"No technique change is recommended from this measurement alone." A test checks that none
of "incorrect", "fault", "pause", "propulsion", "must", "should", "problem" can appear.

## 3. Frames without a suggestion

The frame rules of 9P are used unchanged, with the observation in the place of a
suggestion: the flagged cycle in full (the start and the end of the interval), the cycle
closest to the typical value for comparison, at most three frames, the same captions and
the same marking of joints the analysis does not verify (hollow, "the pose model's
estimate"). They are filed under the observation's id in the same frames document. The job
step now runs when the advice has a suggestion **or** an observation.

For the pool clip (replay, section 6): cycle 2 at the catch, 0.38 s after reach (video time
14.18 s); cycle 3 at reach (15.97 s; elbow and wrist drawn as estimates); cycle 3 at the
catch, 0.83 s after reach (16.80 s). Events and coordinates are the stored ones.

## 4. The page

| Case | Header | Stage and card |
|---|---|---|
| A: a suggestion or a measured priority | (none; the card speaks) | "Main focus", numbers, frames, meaning, what to try, drill; an observation, if any, follows as a further topic |
| B: a measured difference, nothing recommended | the conclusion: "Stroke timing measured, no technique change supported" (or "No clear technique issue in this clip") with the stored summary | "Movement observation · Measured difference": title, the comparison sentence, Typical / Cycle n / Difference and every cycle's value, what it may mean, keep in mind, what the frames show, and "Recommendation: No technique change is recommended from this measurement alone." No "what to try", no drill |
| C: nothing stands out | the same conclusion | the video; "Nothing in the measurements stood out to show on the video" (before: "No measured issue to mark on the video") |
| D: too little usable video | "Not enough clear swimming to coach from" or "Too little clear swimming to judge technique", with the stored reason | the video |

The layout of the page is unchanged; the card and the stage are the existing components.
The cycle buttons, the value beside the video time and the frame strip work as in 9P.

## 5. Not a defect

Nothing in an observation says the swimmer did something wrong. The label reads "Measured
difference" and its help text "A difference between your own stroke cycles, found by
AquaTrack's measurements. It is not a technique fault and not a recommendation." The
planner does not read observations, so they never become training recommendations.

## 6. The pool clip, before and after

Before (deployed, the 9Q result): header with the model's three sentences; "No measured
issue to mark on the video"; no frame; the numbers two folds down.

After (the stored 9Q answer, zero suggestions, put through the new code locally; emulator):

- header unchanged: "Stroke timing measured, no technique change supported" and the model's
  summary;
- card: **One left-arm reach-to-catch time was measured longer than the others**. "In 3 of
  the 4 measured stroke cycles the left arm took 0.33 s to 0.47 s from full reach to the
  start of the catch. In cycle 3 it took 0.83 s: 0.45 s longer than the typical 0.38 s."
  Typical 0.38 s, cycle 3 0.83 s, difference +0.45 s. "It could mean the arm stayed
  extended longer before it began to pull in cycle 3. Tracking uncertainty means it is not
  confirmed that you moved differently." Keep in mind: the two reasons. Recommendation: no
  technique change from this measurement alone;
- stage: three frames; pressing "Cycle 3: 0.83 s" shows cycle 3's catch frame with
  "0.83 s after reach" beside the video time 0:16.80, "Cycle 2: 0.38 s" the typical one.

## 7. Tests

- Backend, hand-made profiles and a synthetic swimmer (`tests/test_advice_evidence.py`, 17
  tests, 6 new): one observation that recommends nothing and cannot contain fault words;
  wording with and without a reason to doubt; nothing for a small difference, a steady
  swimmer or too little data; not repeated when a suggestion shows it; stored when the
  model suggests nothing and when no model is used; frames of its own without a suggestion.
  Whole suite 821 passed, ruff clean.
- Frontend unit (69): an observation topic with frames and no recommendation, with model
  and without; beside a suggestion; an earlier record has none; a broken one is dropped.
- Browser, emulator, the stored 9Q result with the replayed advice
  (`frontend/e2e/observation_shots.spec.ts`): the six parts of case B in order, no "Main
  focus", "What to try" or "Drill"; cycle buttons and frame strip; 1440 and 390 px; the
  app's dark mode (two contrast faults found there and fixed); no page error, no overflow.
  The suggestion case (`coach_shots.spec.ts`) and the 8 journeys still pass.
- Not tested separately: a frame image that fails to load (the stored-but-missing-frames
  case shows "No frames were saved for this observation", unit-tested).

## 8. What is live

| | Live |
|---|---|
| The page can show an observation (card, frames, header, the new note for case C) | yes, the web app is deployed |
| Any stored result that has an observation | **none**: `noted` and its frames are written by the worker |
| The worker writing observations and their frames | **needs a rebuild** of the CPU image |

Stored results were not changed and nothing was regenerated. An earlier record cannot be
given an observation in the browser: the comparison was not stored with it (only a hash of
the profile was), and working it out again there would be a second source of numbers. The
deployed 9Q result therefore looks as before, with the link to what the coaching looked at.

For such an earlier result with nothing to show, the stage reads "No frames were saved with
this result": only an analysis that looks for differences (advice 1.4 on) can say that
nothing stood out.

## 9. Limits

- One observation per analysis, by a ratio chosen here; another clip may have a second
  difference a swimmer would have wanted to see, or one that is not worth it.
- A difference between a swimmer's own cycles says nothing about whether it matters.
- The reasons to doubt a value are the two rules of 9P.
- The observation's sentences are templates: plain, the same for every swimmer.
