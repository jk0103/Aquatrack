# Phase 9Q: the evidence-linked coaching, run once online (2026-11-30)

The worker changes of 9P were built into an image and the private pool clip was analysed
once more, with one model call under the new prompt. What that showed, plainly: **the
model made no suggestion this time.** It reported the longer reach-to-catch interval as an
uncertain measurement and said that nothing warrants changing the stroke. That is a correct
use of the evidence. It also means that the coaching card with its comparison and linked
frames, the thing 9P built, **was not produced online**: it has still only been seen on a
local replay of the earlier stored answer.

## 1. Image and job

| | |
| --- | --- |
| Source | commit `e79dbbf`, cloned from the pushed branch |
| Build | Cloud Build `3a667515-0201-4ecf-a5d5-8f19f514f6c8`, `RUNTIME=cpu`, 10:50:52 to 11:10:07 UTC (19 min 15 s), success; the only build |
| Image | `worker:cpu-9q`, `sha256:e542c033aca7bf57b1b67d69698770752fef2ef02555fd66b6cbece712d27ff1` |
| Job | `aquatrack-worker-cpu` updated once to that digest; read back: 4 vCPU, 16 GiB, 1 task, 0 retries, 5400 s, video and frame limits set |
| Kept | `cpu-9o` `sha256:4433c7c1…0328` (rollback), `cpu-9m`, `cpu-9g`, `cpu` |

## 2. The run

Same file (sha256 `bb6d1744…e25d`), uploaded through the deployed page by a QA account that
had no analysis of it; earlier results untouched.

| | |
| --- | --- |
| Execution | `aquatrack-worker-cpu-lpkpz`, succeeded, `exit(0)`, image digest `e542c033…7ff1`, 0 retries |
| Times (UTC) | created 11:16:30, started 11:19:42, analysis ready 11:32:43, model answered 11:33:42, completed 11:33:48: 14 min 6 s running |
| Stored | engine 0.3.0, advice 1.3, profile 1.4, prompt `2026.11-4`, model `gpt-6.2-astra`, reasoning high |
| Model calls | one (16 191 tokens in, 2 490 out) |
| Measurements | as in 9O: 24.1 /min, 2.49 s; 5 reliable, 5 limited |

## 3. What the model wrote

Summary (the page's lead): "The clearest repeatable feature is the timing from your left
catch to mid-pull. The apparent longer reach is uncertain, and the shorter tracked finish
occurred only once. Neither warrants changing your stroke on the strength of this clip."

Suggestions: none. Rejected by the checks: nothing.

About the interval, under data quality: "In cycle 3, the estimated time from left reach to
catch was 0.83 s versus a typical 0.38 s. The hand position before the catch was estimated,
and the following cycle was not tracked clearly. (The apparent extra 0.45 s may come from
tracking. It is not enough evidence that you held the arm out longer.)"

Other statements kept: the five cycle times and the rate; the elbow going from 177 to 127
degrees in cycle 1 and from 172 to 136 in cycle 3; one shorter tracked finish in cycle 2
(0.18 s against a typical 0.26 s, "one cycle, not a repeated early finish"); catch to
mid-pull 0.12 s in cycles 1, 2 and 3 and 0.14 s in cycle 6, "about one video frame"; head
and leg position relative to the trunk.

What can be said of it:

- It names the arm, the phase, the cycle, the value, the typical value and the difference,
  and every number is one the code computed (0.83, 0.38, 0.45 are the stored comparison;
  0.18 and 0.26 likewise). It computed nothing itself.
- It does not turn the interval into a fault: "not enough evidence that you held the arm
  out longer". The earlier answer, from the same pose, made it a tentative suggestion.
- It is more specific than the earlier answer in every sentence, and it recommends nothing.
  For a swimmer that is a clear "no change", not a Main Focus.

Why the answer changed is not known from one call each. The prompt now gives the reasons to
doubt a value next to the value and says to leave a suggestion out when they leave too
little; the model's answers also vary from call to call.

## 4. What was and was not verified online

| Asked | Result |
|---|---|
| The comparison is computed from stored cycle measurements | yes: the profile sent to the model carried it, and the model's numbers are those values |
| A highlighted frame belongs to the cited cycle; captions and card use the same numbers; a cycle button shows its frame; an elapsed time cannot be read as a video time | **not exercised online**: with no suggestion there is no card, no comparison block and no frame. Shown only on the local replay of 9P (`frontend/e2e/coach_shots.spec.ts`) |
| No fabricated numbers or mismatched cycles | none in the answer |
| The uncertain interval is not made a defect | yes |
| The explanation of insufficient evidence is clear | the lead says so in three sentences; the specific numbers were folded two levels down |

## 5. Found and changed

- With nothing to work on, the page said why in general and kept what the coaching had
  looked at inside "Measurements & evidence" → "What the coaching is based on". A link under
  the lead, "See what the coaching looked at", now opens that part and goes to it. Deployed.
- In the card (local only so far): when the observation already states the flagged and the
  typical value and the three figures repeat them, the stored summary sentence is not shown
  a third time. This shortens the card, on a phone in particular.

Not changed, and the real gap: **a measured difference the model declines to recommend on
has no picture.** The frames exist only for suggestions, so the swimmer cannot look at the
two reaches and judge for themselves, although by eye the longer one is visible. Giving a
flagged comparison its frames without a suggestion ("a measured difference to look at, not
a recommendation") is a worker change and a design decision: not made here.

## 6. Before and after, the coaching itself

| | Earlier answer (9O, prompt -3) | New answer (prompt -4) |
|---|---|---|
| Title | "Check the timing from left reach to catch" | none (no suggestion) |
| Observation | "…the interval from reach to catch was 0.33 and 0.38 s in the shorter cycles, versus 0.83 and 0.47 s in the longer ones. It was the timing before the catch that varied…" | "In cycle 3, the estimated time from left reach to catch was 0.83 s versus a typical 0.38 s… The apparent extra 0.45 s may come from tracking. It is not enough evidence that you held the arm out longer." |
| Cue | "use the cue 'reach, then draw back'…" | none |
| Drill | "Even-effort repeats…" | none |
| Frames and captions | three frames: "Catch begins 0.33 s after reach", "Full reach", "Catch begins 0.83 s after reach" | none |
| Numbers | four values in a sentence | cycle, value, typical value and difference named |
| Uncertainty | a line under "Why this suggestion" | the main point of the statement |
| Actionable | a cue, on an interval that may not be real | nothing to do, said clearly |

Clearer and better founded; less to act on; less to look at.

## 7. Cost

Not read from the billing pages after this run. Estimates at list prices: the execution
about USD 0.09 (846 s of 4 vCPU and 16 GiB), the model call a few tens of cents, the build
within Cloud Build's free minutes.
