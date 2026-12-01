# Phase 10A: what is shown with a claim relates to the claim (advice 1.8, 2026-12-01)

Local work only: no build, no deployment, no model call, no online document changed. The
real 9Z answer (stored with its result) was checked again on this Mac with the new rules.
Online the worker is still `cpu-9z` (advice 1.7).

## 1. Three defects in the 9Z result

1. **s1 (arm): the card's headline was another cycle.** The text and the frames are about
   cycles 1 and 3; the card led with "Cycle 6: 179.0°, +7.1°". Cause: for a finding that
   names measurements, the first cited value with values by cycle became the comparison,
   and the card always put its outlier forward, whatever the claim was about. The outlier's
   tracking caveat ("the stroke cycle right before this one…") was also listed under the arm
   claim, though it concerns cycle 6.
2. **s3 (body): a whole-cycle leg measurement presented as confirmation of a bend at the
   hips at the reach.** `leg_line_angle` is the hip-to-ankle line against the trunk line,
   as a median over each whole cycle. It says nothing about the moment of the reach, and a
   leg line is not a hip bend. The finding was stored as "seen and measured, agrees".
3. **Frames named in the text were not the ones shown.** s1's text names F08–F10 and
   F23–F25; of eleven cited frames six were shown, spread evenly in time, and four of them
   were not named (F01, F12, F33, F35). s2 lost F22, the frame its text uses as evidence.

And one of degree: visual confidence came from frame counts and the model's own
"clear/partial". Three frames are not proof that a picture was read correctly.

## 2. What changed (advice 1.8, frames unchanged in version, prompt `2026.12-2`)

`analysis/claim_evidence.py` (new), used by the checks in `analysis/advice.py`:

- **How each named measurement relates to the claim.** Each measurement has a body part and
  a moment (e.g. `elbow_angle_at_mid_pull_deg`: arm, mid-pull; `leg_line_angle`: legs/hips,
  whole cycle). The claim's body part and moment come from its body part and title. A
  measurement is **direct** when it measures the same part at the same moment (or the claim
  names no moment), **context** when it is the same part at another moment or a whole-cycle
  summary of a moment-specific claim, **unrelated** otherwise. Only a direct link keeps a
  finding "seen and measured"; otherwise it becomes "seen in the video" and the measurement
  is shown as context. Nothing is dropped for a wrong citation.
- **Which cycles the claim is about.** The cycles its text names and the cycles of the
  frames its text names (ranges written out); only when the text names neither, all cited
  frames. A comparison is the headline only when it is direct and covers those cycles; its
  outlier is put forward only when the claim is about that cycle (a claim about one cycle's
  difference keeps the comparison only when it is that cycle). The outlier's caveats go
  with it.
- **How sure, in four parts** (`assessment`): visibility (the model's own report for that
  area), strength of what was seen (frames and cycles, by code), measurement (direct and
  reliable / direct and limited / none; a profile value that is not one of the twelve
  measurements counts as limited) and the interpretation, "likely" or "possible", with the
  reasons. A shape or position judged from one side-on underwater view (straight, bend,
  line, low, lift …) is "possible" unless a reliable measurement of the same moment agrees;
  partial visibility, a turning camera (for body-line claims), the far side of the body, a
  disagreement with a measurement, or the description's own "hard to see" also make it
  possible. "Clear" from the model never makes a reading certain. A movement read from
  consecutive frames of one cycle counts as moderate evidence.
- **Frames:** the frames the text names are shown first; others only fill the room left.
- **Prompt:** a measurement may be named as support only when it measures the same part at
  the same moment; what pictures show is worded as it appears, with a way to check it.
- **No-cost recheck:** `advice.recheck(stored, result, profile)` runs the current checks on
  the answer stored with an advice document (1.7 on) and the frames sent then. No model is
  called; the profile must have the stored digest. It returns a new document and changes
  nothing stored.

Measured suggestions are checked and shown as before.

Result page:

- The card leads with the claim's own cycles ("Cycle 1: 176.8°, Cycle 3: 171.9°"), lists the
  other measured cycles after it, and shows the outlier and its difference only when the
  claim is about it. A context measurement is folded under "Related measurement · context,
  not confirmation".
- Under the observation, one compact line: Visibility · Seen in · Measurement · Reading, a
  short code-written sentence, and the reasons on demand. "Keep in mind" keeps the stored
  limits only. Sentences are the stored ones.
- Earlier records (1.7) get the same placement from their stored text and frames when the
  page reads them; the outlier's caveats stored among their limits go with the outlier.
- An area the model reviewed without a suggestion says that this is not a statement that
  that part is ideal.

## 3. The real 9Z answer, before and after (local recheck, no model call)

Profile rebuilt from the stored pose: same digest as stored. Same answer, same call.

| | Before (1.7, online) | After (1.8, local) |
|---|---|---|
| s1 arm, source | seen and measured | seen and measured (elbow at mid-pull: direct; most-bent elbow: context) |
| s1 headline | cycle 6: 179.0°, +7.1° | cycles 1 and 3: 176.8°, 171.9°; cycles 2 and 6 listed after |
| s1 limits | incl. cycle 6's tracking caveat | that caveat removed; the most-bent elbow named as context |
| s1 frames | F01 F09 F12 F24 F33 F35 | F08 F09 F10 F23 F24 F25 (the ones named) |
| s1 reading | tentative (partly visible) | possible: partly visible, "can look straighter" |
| s2 rhythm | cycle 3: 0.83 s, +0.45 s | unchanged: the claim is about cycle 3 (reach to catch: direct) |
| s2 frames | F06 F08 F17 F23 F31 F33 | F06 F08 F17 F22 F23 F33 (F22, named, now shown) |
| s3 body, source | seen and measured, agrees | seen in the video; leg line: context, folded |
| s3 reading | clear | possible: a shape from one view, camera turning, the description's own limit |
| Kept / refused | 3 / 0 | 3 / 0 |
| Observation by code | pull depth, cycle 6 | unchanged |

Area reviews: unchanged words. Body alignment, head, legs and rhythm have no suggestion;
each now says that is not a verdict of ideal technique.

What the audit found against the actual frames (9Z review, re-read): s1's description is
visible in F08–F10 and F23–F25; s2's in F17, F22, F23 with the reach mark uncertain; s3's
in F07 and F17, less in F32. The new labels say what that review said: all three are
possible readings; none is presented as confirmed.

## 4. Tests

Backend: `uv run pytest` 895 passed (emulator tests ran: 29), ruff clean. New in
`tests/test_visual_advice.py`: an unrelated or whole-cycle measurement on a seen claim
(stands on the frames, measurement as context), a same-moment measurement (stays seen and
measured), the headline about the claim's cycles and not another cycle's outlier, a
"clear" area not making a reading certain, contradiction and missing frames, a clearly seen
movement that is not a shape ("likely"), measured suggestions unchanged, the frames named
in the text shown, and the real 9Z answer rechecked (runs only where the private files are;
skipped elsewhere).

Frontend: `npm test` 87 passed (new: ranges and cycles read from text, a 1.7 record's
headline, a context-only comparison, 1.8 fields read as stored, the four-part certainty),
`tsc`, ESLint and the build clean; Playwright journeys and the entry page 9 passed; the
gated `e2e/claims_10a.spec.ts` on the real 9Z result seeded twice in the emulator (as
stored, and rechecked) passed at 1440 and 390, light and dark, no overflow, no page error.
The seeded copies have no video file (the page says so); the frames are the real ones.

These tests show the rules do what they say on the cases given. They do not show how often
a real reading is right.

## 5. Limits

- The body-part and moment of a claim come from words in its title and body part. A claim
  worded unusually may be linked wrongly; the safe failure is "context".
- The certainty rules are coarse and deliberately cautious: most seen shapes come out
  "possible". Nothing automatic replaces a coach looking at the swim.
- Stored 1.7 documents online keep their stored source and confidence; the page fixes only
  the headline cycles and the outlier's caveats for them. A recheck of a stored document
  (`advice.recheck`) would write a new document online: not done.

## 6. To deploy (each step needs the owner's approval)

One Cloud Build of `feature/aquatrack-production`, the job pointed at the new digest
(`cpu-9z` kept for rollback), one web deployment. The API needs nothing. No model call is
needed to see the change on the 9Z result: a recheck from its stored answer would make a
1.8 document beside the stored one (a write to the production project, so it too needs
approval). The next real analysis would use prompt `2026.12-2`.
