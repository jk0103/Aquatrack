# Phase 9P: coaching that says what was measured and where it shows (2026-11-30)

A swimmer reading the coaching card could not tell which movement it was about, what had
been measured or which frames showed it, although the frames carried the numbers. This phase
joins the three. No video was analysed, no model was called and the worker image was not
rebuilt: what is live and what waits for a rebuild is in section 7.

## 1. Why the coaching read as vague

Three causes, in the order they mattered.

1. **The card hid the numbers on purpose.** `coachCopy` showed, under "What we saw", only
   the sentences of the stored observation that contain no digit, and kept the full text
   under "Why this suggestion" (the instruction of 2026-11-29 asked for short wording with
   the numbers folded away). The stored observation of the pool clip begins "the interval
   from reach to catch was 0.33 and 0.38 s in the shorter cycles, versus 0.83 and 0.47 s in
   the longer ones"; the card showed only its second sentence.
2. **Nothing structured tied a suggestion to its numbers.** The suggestion had text, a list
   of references and a list of times. Which cycles were compared, what each gave and which
   one stood out existed only inside a sentence, so the card could not show it and the
   frame builder chose its cycles (largest and smallest) without knowing what the text
   compared.
3. **The prompt did not ask for it.** It asked for "what was noticed" and for hypotheses,
   forbade computing numbers, and gave no instruction on naming the movement or stating the
   difference. A title such as "Check the timing from left reach to catch" follows.

## 2. What a suggestion now carries (advice 1.3, profile 1.4)

`analysis/advice_evidence.py` computes, from the trusted cycles of the followed arm, the
comparison for the first value a suggestion cites that has a per-cycle series: each cycle's
value with the video times of its two moments, the typical value, and, when one cycle is
further from the others' typical value than the others are spread and further than the
profile's own stated uncertainty (three video frames for a time, the 90th-percentile angle
noise, two point errors for a distance), that cycle, its value and the difference. It also
writes the comparison as one sentence and lists reasons from the tracking to doubt the
flagged value. This is stored on the suggestion (`comparison`); the model writes none of it.

The same comparisons go into the profile (`motion.comparisons_over_trusted_cycles`) so the
model can state the values, the typical one and the difference without computing anything.
The prompt (`2026.11-4`) now asks for a title that names the body part, the phase and what
differs; for the values by cycle in "noticed"; for an interpretation as a possibility that
never states a pause, a dropped elbow or lost propulsion; for one cue that says what to keep
and what not to overcorrect; for a drill note tied to the difference; and for one cycle to
be worded as one cycle. Model and reasoning effort are unchanged, and so is every check.

A flagged value with a reason to doubt it makes the suggestion tentative, with that reason.

## 3. Frames

- With a comparison, the frames are the flagged cycle in full and the cycle closest to the
  typical value, instead of the largest and the smallest: the two numbers on the card are
  the two cycles on the stage.
- Each frame that pictures a value says it in words that name its kind (`measure`: "0.83 s
  after reach"), shown beside the video time and never in its place, and says whether its
  cycle is the one that stands out. Captions: "Cycle 3: catch 0.83 s after reach, 0.45 s
  longer than the typical 0.38 s"; "Cycle 2: catch 0.38 s after reach (typical 0.38 s)";
  "Cycle 3: Reach: the interval starts here".
- The sentence on what the frames show names the cycles: "Cycle 3, the one that stands
  out: the start and the end of the measured interval. Cycle 2, close to the typical value:
  the end of its interval, for comparison."

## 4. The card

Same place, same layout of the page. Inside the card, for an AI suggestion: title; the
stored observation in full, numbers included; the measured comparison (label with "time
between the two moments, not a video time", Typical / Cycle n / Difference, every cycle's
value, the stored sentence); "What it may mean"; "Keep in mind" (the reasons to doubt the
value, on the card and not folded away); "In the frames"; "What to try", set apart; the
drill. A cycle that has a frame is a button that shows that frame on the stage. Under the
stage the line now gives the frame's video time and its caption. Nothing is computed or
written in the browser: an earlier record without a comparison shows its stored sentences
and no comparison.

## 5. The pool clip: before and after

The stored model answer of 2026-11-30 was put through the new checks and frame builder
locally. **No new answer was generated**, so the title and the four sentences below are the
old ones; what is new is everything around them.

| | Before (as deployed) | After (stored answer, new code) |
|---|---|---|
| Title | Check the timing from left reach to catch | the same (the model's; a new answer is needed to change it) |
| First thing read | "At an easy effort, use the cue…" | the observation with its numbers: "…0.33 and 0.38 s in the shorter cycles, versus 0.83 and 0.47 s in the longer ones…" |
| What was measured | not on the card | Reach to catch: typical 0.38 s, cycle 3 0.83 s, difference +0.45 s; cycles 1, 2, 3, 6 with 0.33, 0.38, 0.83, 0.47 s; "In 3 of the 4 measured stroke cycles the left arm took 0.33 s to 0.47 s from full reach to the start of the catch. In cycle 3 it took 0.83 s: 0.45 s longer than the typical 0.38 s." |
| Uncertainty | one line under "Why this suggestion" | "Keep in mind", on the card (section 6) |
| Frames | cycle 1 catch (0.33), cycle 3 reach, cycle 3 catch (0.83); captions "Full reach", "Catch begins 0.83 s after reach" | cycle 2 catch (0.38, the typical one), cycle 3 reach, cycle 3 catch; captions as in section 3; "0.83 s after reach" beside the video time 0:16.80 |
| Card to frame | none | pressing "Cycle 3: 0.83 s" shows cycle 3's frame |

## 6. The 0.83 s interval

What the saved pose and the video show:

- It is the pull that closes cycle 3 (reach at 15.97 s, catch at 16.80 s), and the cycle
  right after it is one of the two the analysis does not trust (around 18.2 s a pull was
  given to the wrong arm).
- Reach and catch are both wrist events of the left arm in front of the body, where the
  analysis does not verify the arm (it does so only from the start of the pull). In all
  four intervals the wrist is the model's own point in every frame; at cycle 3's reach its
  score (5.9) is lower than at the others (7.0 to 8.5) and close to the other wrist's (5.3).
- By eye, on a 10 frames-per-second strip of the video, an arm does stay extended for
  roughly 0.7 to 0.8 s in that stroke, against roughly 0.3 to 0.4 s in cycle 1. So the
  longer interval is visible, but a person looking at ten frames a second is not a
  measurement, and which arm's reach started the interval cannot be told from it.

So it is treated as one longer interval that may be real and may not: the card says "The
stroke cycle right after this one was not followed clearly, so this value may come from the
tracking and not from your movement. The hand's position while it glides in front is the
pose model's estimate: the analysis checks the arm only from the start of the pull.", the
suggestion is tentative for that reason as well, and the prompt tells the model to word one
cycle as one cycle and to leave a suggestion out when the reasons to doubt it leave too
little. It is not called a fault anywhere.

## 7. What is live and what is not

| Change | Where it runs | Live |
|---|---|---|
| The card shows the stored observation in full, "What it may mean", "What to try", the frames sentence, the frame's caption and video time | web app | yes, for every stored result |
| The comparison block, "Keep in mind", the cycle buttons, the value beside the video time | web app, from fields the worker stores | the code is live; **no stored result has the fields yet** |
| The comparison, the new frame choice and captions, the tentative reason | worker | **needs a worker rebuild** |
| The prompt | worker | **needs a rebuild, and has never been answered by the model** |

Not done because not authorised: a rebuild, a new analysis, a model call. Stored advice was
not regenerated; the deployed pool-clip result keeps its 1.2 advice and its three frames.
Whether the model, given the new prompt and the precomputed comparisons, writes a specific
title and a concrete observation is **unverified**.

(The worker part was built and run once afterwards: `docs/PHASE_9Q_COACHING_VERIFICATION.md`.
The model made no suggestion, so the card was not produced online.)

## 8. Tests

Hand-made profiles and a synthetic swimmer (`tests/test_advice_evidence.py`, 11 tests): the
flagged cycle and typical value on the values found on the pool clip; the reasons to doubt
it; nothing flagged when no cycle differs; a difference of a few frames is not one; too few
cycles; which cited value is compared; the interpreter is given the same numbers; a kept
suggestion carries its comparison and doubt makes it tentative; frames show the flagged and
the typical cycle with their values; frames without a comparison; a comparison of another
value. Whole suite 815 passed (emulators up), ruff clean. Frontend: `tsc`, ESLint, 68 unit
tests (the copy test rewritten), build, 8 browser journeys, and
`frontend/e2e/coach_shots.spec.ts` on the emulator with the stored result and the replayed
advice at 1440 and 390 px (the card's cycle button changes the stage frame; no page error;
no horizontal overflow).

## 9. Limits

- A value that stands out is a difference between this swimmer's own cycles. Nothing says
  it matters for swimming; no reference value is used.
- With three or four cycles "typical" is the median of two or three values.
- The reasons to doubt a value are two rules (a mis-tracked neighbour, the unverified
  glide). A value can be wrong for other reasons the analysis does not see.
- The card is longer than before, on a phone in particular.
