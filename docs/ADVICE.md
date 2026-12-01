# Hybrid advice (advice 1.0, prompt 2026.11-3, motion profile 1.1)

Owner's decision, 2026-11-27: the language model is no longer limited to rewording findings.
It interprets the swimmer's motion and proposes coaching hypotheses; the Python analysis
stays the authority for every measurement and checks every claim the model makes.

Status: implemented, unit-tested with a fake model, run end to end with three real model
calls on saved pose data (four in all). **Not validated for accuracy on real swimmers. Not deployed.**

## Flow

1. `analysis/motion_profile.py` builds the motion profile from the cleaned pose, the stroke
   cycles and the stored `AnalysisResult` (deterministic; its SHA-256 is stored with the
   advice). It holds the metrics with their status, each cycle's events and phase times,
   body-frame joint paths at 12 points of every cycle, elbow and knee angles, per-cycle
   series (median, range, trend, alternation), per-joint tracking gaps and the stated
   uncertainty. Up to 6 cycles of the followed arm; about 10 to 15 thousand tokens.
2. `analysis/advice.py` sends the profile, the swimmer's goals and level, and the list of
   library drills in one call (`gpt-6.2-astra`, reasoning effort high, strict JSON schema,
   `store=False`, no automatic retry). No video, frame, name, e-mail or free-text note.
3. Every piece of the answer is checked against the profile; a piece that fails is dropped
   and recorded in `rejected`, the rest is kept.
4. The result is one `Advice` document, `videos/{id}/advice/{adviceId}` (owner read,
   backend-only write). Its id is a hash of the analysis, the profile, the model, the prompt
   version and the advice version, so the same inputs are stored and paid for once.
   `POST /videos/{id}/advice` asks again on request and stores a new document beside the old.

## What is shown, kept apart

| Section | From | Meaning |
| --- | --- | --- |
| Coaching suggestions (at most 3) | model, checked | Ideas to try. Never a confirmed fault. Each has: what was noticed, why it may matter, what to try, a drill, what to check next time. |
| What looks consistent | model, checked | What the swimmer repeats well. Never a problem. |
| Measured in your movement | model, checked | Statements whose numbers are all in the profile. |
| General practice | training library, deterministic | Up to three activities for the swimmer's goals. Not based on anything found in the video; present even when nothing was suggested. |

The existing Feedback (observations, priorities, checkpoints) is unchanged and still shown.

## Checks (`advice.Checker`)

A statement or suggestion is dropped when it:

- states a number that is not in the profile (matched at the number's own precision);
- cites a metric that is unavailable, or a reference that is not in the data;
- refers to a time outside the clip;
- (suggestions) names no measurement, is supported by fewer than two stroke cycles or by
  more cycles than were measured, or is about joints usable in under 60% of the frames;
- prescribes an ideal angle, promises a result, or proposes breath-holding work.

An unknown drill id is removed without dropping the suggestion. More than three
suggestions: the first three are kept. The model's own confidence is stored and plays no
part in any check.

## Small samples: tentative suggestions

Dropped since checks 1.1 (2026-11-30): a suggestion in the timing category with fewer than 3
reliable cycles of the followed arm (`MIN_CYCLES_FOR_TIMING`, the rhythm measurement's own bar),
and one that claims more cycles than any arm has reliable ones. On a real clip the model had
described, faithfully, a timing difference between two "cycles" of which one was half a cycle.
The profile (1.2) now also carries why the tracking was graded as it was. These checks act on
the answer; they cannot detect a wrong measurement that is labelled reliable.

Since advice 1.4 (2026-11-30, `docs/PHASE_9R_OBSERVATIONS.md`) a measured difference is
also stored on its own as an observation (`noted`, at most one, written entirely by
`analysis/advice_evidence.py`), whether the model suggested anything or was asked at all. It
has frames of its own and states that no technique change is recommended from it. It never
feeds the training planner.

Since profile 1.4 / advice 1.3 / prompt 2026.11-4 (2026-11-30, `docs/PHASE_9P_COACHING_EVIDENCE.md`)
a kept suggestion carries its measured comparison (`comparison`, computed by
`analysis/advice_evidence.py`, never by the model): each trusted cycle's value, the typical
one, the cycle that stands out with its difference, and reasons from the tracking to doubt it.
The same comparisons are in the profile (`motion.comparisons_over_trusted_cycles`) so the model
can state them. A flagged value with a reason to doubt it makes the suggestion tentative. The
prompt asks for a title naming the body part, phase and difference, for the values by cycle,
and for one cycle to be worded as one cycle.

Since profile 1.3 / checks 1.2 (2026-11-30) the tracking section describes the swim itself
(usable pose of the swim window, beside the whole clip) and gives changes of the person followed
by where they happened: inside the measured cycles, during or right next to the swim, in the
whole clip. A suggestion is made tentative for "the box moved between people" only when a change
lies inside the measured cycles. Before, 39 changes among people on the deck at the start and
end of a clip were passed on as one number and the model warned that the strokes might be
another swimmer's.

Short clips are common, and a model will find a pattern in three cycles. Such a suggestion
is kept, because it is still useful as something to look at, but it is marked `tentative`
by the checks (not by the model, and not as a confidence score) with the reason shown to the
swimmer:

- (checks 1.1) it cites a measurement marked limited in this clip; or the tracking grade is
  not good; or the box moved between people;
- fewer than 4 trusted stroke cycles of the followed arm in the clip, or fewer than 4
  cycles supporting the suggestion (`MIN_CYCLES_FOR_FIRM`): "a first indication to check on a
  longer clip, not an established pattern";
- it cites phase timings (reach to catch, catch to mid-pull, mid-pull to exit, exit to next
  reach) whose whole spread across the cycles is under 3 video frames
  (`MIN_FRAMES_FOR_TIMING`): stroke events are placed to the nearest frame at both ends of an
  interval, so such a difference is at the limit of what the video can time.

The prompt (2026.11-2) also tells the model to count the trusted cycles, to word a pattern
from fewer than four as a first indication, and not to build a suggestion on a difference of
a frame or two. Both thresholds are engineering choices. On the three-cycle public clip the
one suggestion is marked tentative; on the sprint clip the reach-to-catch suggestion rests on
a 0.08 s spread at 25 fps and is marked tentative for the second reason.

## Exploratory evidence: the legs and the kick

The first real-inference run produced a suggestion about the kick ("the range of knee bend
narrowed from 63 to 47 to 26 degrees"). Traced back, it rested on one profile feature,
`knee_angle_range_deg`, which had two problems:

- it was computed from the 12 path samples of each cycle. The kick turns 12 to 16 times in
  one arm cycle of that clip, so 12 samples alias it: from every frame the three ranges are
  66, 54 and 48 degrees. The steep narrowing was an artifact of the profile, not movement;
- leg values are not measurements AquaTrack stands behind at all: `kick_rhythm` is listed as
  not measurable, the kick has never been checked against video, and the far leg is hidden.

Corrections (profile 1.1, prompt 2026.11-3):

- per-cycle values in `cycle_to_cycle` are computed from every frame of the cycle; the 12
  samples remain only as the path;
- the profile names its exploratory content (`motion.exploratory`: the features
  `knee_angle_range_deg` and `ankle_below_hip_line`, the sample fields for knee and ankle,
  and why);
- the checks set `evidence_basis = "exploratory"` on any suggestion filed under legs or
  citing one of those, which makes it tentative with the reason shown ("leg positions that
  AquaTrack does not yet verify as a measurement ... something to look at in your video, not
  a finding"), and sort it after suggestions that rest on measured values. It is kept, not
  removed;
- the prompt tells the model the same.

On the same clip with the corrected profile the model made no kick suggestion (one real
call). Evidence levels now in the output: measured statements; suggestions on measured
values; tentative suggestions (small sample or frame-limited timing); exploratory
suggestions (unverified leg tracking); and pieces that failed a check, which are not shown.

## The headline of a result

The page's title is the chosen topic's own title, with its evidence label beside it: a
measured priority first, else the first AI suggestion. With neither, `emptyHeadline`
(frontend) says "No clear technique issue in this clip", or that the clip could not be
measured. The suggestions are shown with the video, one at a time; what they rest on is in
the folded "Measurements & evidence"; general practice is not shown on a result. See
`docs/ADVICE_FRAMES.md`, "The result page around the stage".

## Frames for a suggestion

Each suggestion is shown on frames of the swimmer's own video where its citations can be
shown, chosen by code from the stroke events, with the joints it is about drawn from that
frame's pose: `docs/ADVICE_FRAMES.md`. The frames never change a suggestion's label.

## Falling back

`source` is "deterministic" (no suggestion shown, general practice only, existing feedback
as before) when AI advice is not enabled, when no stroke cycle could be measured (no call is
made), when the call fails or times out, when the answer cannot be read, or when nothing
passes the checks. The reason is stored in `fallback_reason`.

## Settings (backend environment)

| Variable | Default | |
| --- | --- | --- |
| `AQUATRACK_ADVICE_PROVIDER` | off | `openai` turns it on; needs `OPENAI_API_KEY` |
| `AQUATRACK_ADVICE_MODEL` | `gpt-6.2-astra` | |
| `AQUATRACK_ADVICE_REASONING` | `high` | |
| `AQUATRACK_ADVICE_MAX_OUTPUT_TOKENS` | 40000 | includes reasoning tokens |
| `AQUATRACK_ADVICE_MAX_CALLS_PER_DAY` | 100 | per process |

Each analysed video with at least one trusted cycle makes one billed call. Measured on
three real calls: 9,600 to 14,700 input tokens, 1,800 to 3,200 output tokens (700 to 2,000
reasoning), about US$0.15 to 0.24 per video at list price, 40 to 80 seconds.

## Evidence and limits

- Experiment (`experiments/gpt_motion_advice/v2`, 2026-11-27, stopped early): with this
  model and profile, four of five patterns planted in synthetic swimmers were reported in
  every one of three runs (the existing rules: one of five), none was reported for three
  steady controls and two unusable-data cases, and no number outside the input was stated.
  A slow drift of the hips was missed in all three runs. Synthetic swimmers are simple
  geometric figures: this is not evidence of accuracy on real swimming.
- On real clips there is no ground truth. A suggestion being repeated across runs shows
  consistency, not correctness.
- The number check cannot tell a correct number from one that merely coincides with some
  value in the profile, and it does not check that a number is attached to the right thing.
- The checks cannot verify the reasoning that links an observation to a suggestion. That is
  why suggestions are labelled as AI suggestions and never as findings or priorities, and
  why they do not feed the training planner.
- Because a job is marked finished before the advice call starts, a slow answer cannot
  expire a lease or time the job out; the worker is busy for those 40 to 80 seconds, so the
  next queued video waits that long.
- Conditions not tested: video frames as input, a multi-step workflow, other models in the
  application.
- The reference to "no coach has reviewed this swim" must stay in the interface.

## Advice 1.6 (2026-12-01): references into the comparisons by cycle

Found on the first real answer to the 9T prompt (`docs/PHASE_9W_DEPLOYMENT.md`, section 6;
replayed in `docs/PHASE_9X_VALIDATION.md`).

- A reference `measurement_comparisons_by_cycle.<metric>[.<field>[<index>][.<part>]]` stands
  for the metric key `<metric>` in every check (status, cycles, area, comparison, duplicate
  measurement), when and only when it exists: the metric has a comparison in this profile,
  the field is one of that comparison's, the index is one of its values, the part is one of
  that value's. Anything else is left as written and refused as "not in the data"
  (`advice._canonical_ref`). A measurement without values by cycle (stroke rate, rhythm
  variation) has nothing there to cite; its key can still be cited directly.
- A sentence may name only stroke cycles the profile has ("cycle 42" is refused).
- The other checks are unchanged: numbers must be in the profile, an unavailable
  measurement cannot be evidence, a limited one makes the suggestion tentative, one
  suggestion per underlying measurement, each piece checked on its own.
- A refused piece is stored as the model wrote it (`rejected[].piece`), so that a refusal
  can be examined later. It is never shown.
- When a suggestion is refused, the model's summary is not stored: it was written for the
  whole answer and may speak of what is not shown, and which of its sentences still hold
  cannot be told reliably. One or two sentences are written by code from the findings that
  are shown (`advice._summary_of_shown`); with nothing shown the summary is empty and the
  page gives its own conclusion. With no refusal the model's summary is kept as before.

## Advice 1.7 (2026-12-01): the model is shown frames of the swim

`docs/VISION_COACHING.md` is the record. In short: one request carries the measurements and
a time-ordered sample of frames; a suggestion says where its evidence comes from (`visual`,
`measured`, `both`); what was seen is checked against the frames that were sent instead of
being asked for a measurement; `visual_confidence` is decided from the frames and is not a
measurement's reliability; the model reports each area of the stroke (`area_review`). The
checks on measured pieces are those of 1.6. Sections above that say the model receives
measurements only describe advice up to 1.6. Not deployed, and no model has been called
with frames.

## Advice 1.9 (2026-12-02): the model marks what it saw

Prompt `2026.12-3`. For a finding it saw ("visual" or "both") the model may mark up to three of
the frames it cites: the body points (head, shoulder, elbow, wrist, hand, hip, knee, ankle,
foot) at x and y from 0 to 1 of the picture as it was shown, the pairs to join, a line or an
area, a callout of at most 20 words and how clearly that frame shows it. The prompt says the
marks show where to look and are not measurements.

Checks (`advice.annotations_of`): the frame was sent and is cited by this finding; points lie
inside the picture and are named from the list; they are mapped from the cut-out to the whole
picture by code; the callout, point notes and region labels pass the same checks as the
finding's sentences (numbers from the input only, no ideal angle, nothing invisible stated as
seen, no unknown frame or cycle, short). A mark that fails is dropped on its own and never takes
the finding down. A measured finding carries no marks. Stored as `AdviceSuggestion.annotations`
with `source` "gpt_generated". Frames: `docs/ADVICE_FRAMES.md`, "Frames 1.5".

## Advice 1.10 (2026-12-02): short texts for the card

Prompt `2026.12-4`. Each suggestion also has `headline` (at most 12 words, as it appears),
`observed` (one sentence, no frame ids, no repeated numbers) and `cue` (the one thing to do,
one or two short sentences), with no disclaimers in them; the longer fields stay as the
detailed analysis. Checked like the finding's sentences and for length (`advice.short_texts`);
one that fails is left empty and the page uses the stored title, noticed and try_this.
Earlier records are not changed: the page picks whole stored sentences (`lib/coachCard.ts`).

