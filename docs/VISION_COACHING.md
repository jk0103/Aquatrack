# Vision-first coaching (advice 1.7, Phase 9Y, 2026-12-01)

Owner's direction of 2026-12-01: AquaTrack is to coach like someone who watches the swim,
with the measurements as support, not to behave like a detector of numerical anomalies that
stays silent when the numbers are inconclusive.

**Update, later the same day:** deployed and run once on a real clip; see
`docs/PHASE_9Z_MULTIMODAL_VALIDATION.md` (which also corrects the picture window described
in section 5). The status paragraph below is the one written before that run.

**Status.** Implemented and tested locally. **No model has been called with frames, nothing
is deployed, and no claim is made here about what a model sees.** The worker online is
`cpu-9x` (advice 1.6, measurements only). Everything below about a model's behaviour is a
design and a set of checks; section 12 says what one real request has to show.

## 1. How it was, and why it said so little

Up to advice 1.6 the model received text only: the motion profile (the twelve measurements,
the stroke cycles, positions sampled along each cycle, values by cycle) and the drill list.
It received no picture. The prompt said so in words: "Do not describe footage: you were
given measurements, not video."

A suggestion could pass only when all of these held (`advice.Checker.suggestion`):

1. it named at least one measurement or profile field (`evidence_refs`; without one: "names
   no measurement it is based on");
2. it was seen in at least two stroke cycles, and no more than were followed reliably;
3. about timing: at least three reliable cycles of the followed arm;
4. the joints of its category were usable in at least 60% of the frames (elbow and wrist
   for the arm, knee and ankle for the legs, shoulder and hip for the body); below that it
   was refused outright;
5. every number in it was in the profile.

And the prompt told the model to suggest something only when it "changes or repeats from
one stroke cycle to the next" and is "larger than the stated measurement uncertainty".
Observations made by code (`advice_evidence.noted`) exist only where one cycle differs from
the others by a clear margin.

So three things could never be said: (a) anything not among the twelve measurements or the
profile's per-cycle features; (b) a position held throughout the swim, since nothing
differs between cycles; (c) anything about a body part whose joints the pose tracking
followed poorly, although a person can see it in the picture. On the pool clip this gave
one suggestion (rhythm) and two observations, and nothing on body position, the head or the
legs. Frames were chosen by code from the cited value only, after the model had answered.

## 2. What is new

    video + pose   -> a time-ordered sample of frames      (analysis/visual_frames.py)
    pose           -> the motion profile, as before         (analysis/motion_profile.py)
        -> ONE request: the measurements as text, then each frame with its line of text
        -> the answer: an area-by-area review, observations, suggestions
        -> checks, per piece: what was measured against the profile (unchanged), what was
           seen against the frames that were sent (new)             (analysis/advice.py)
        -> Advice 1.7; frames for each finding                (analysis/advice_frames.py)

Three sources of evidence, named on every suggestion (`evidence_source`):

- `visual`: seen in frames that were sent. No measurement is required.
- `measured`: the analysis's numbers. Checked exactly as in 1.6.
- `both`: seen, and a measurement named in support.

The twelve measurements, the four domains, the observations made by code, any number of
findings, and earlier stored results are unchanged.

## 3. What the model is sent

One Responses API request (`OpenAIInterpreter.request`): `instructions` (the prompt), and
one user turn whose content is

1. `input_text`: the JSON payload (goals, level, drill list, the motion profile, and
   `frames`: id, time, kind, sequence, cycle, moment for every frame that follows);
2. then for each frame, in time order: an `input_text` line ("F07 | t=11.53 s | stroke
   cycle 1 | moment found by the tracking: reach | sequence C1: consecutive frames of one
   cycle | cut out around the swimmer") and an `input_image` with the JPEG as a base64 data
   URL and `detail` "high".

Strict JSON schema, reasoning effort high, `store=False`, no retry: as before. The pictures
are the video's own pixels, cut out around the swimmer and scaled down. Nothing is drawn on
them. No name, e-mail or note is sent. **This is a change of what leaves the service:
pictures of the swimmer now go to the model provider** (before: numbers only). It can be
switched off (`AQUATRACK_ADVICE_VISION=off`), and then the request is the text-only one.

With no readable video (or pictures switched off) the payload says so (`frames_note`), the
request has no image part, and anything the answer reports as seen is refused.

## 4. Model and API

Checked on 2026-12-01 against the provider's documentation (images guide, model page) and
the installed SDK (`openai` 3.51.0, `ResponseInputImageParam`):

- `gpt-6.2-astra`, the model already in use, lists input modalities "text, image" and the
  feature `image_input`. **No model change is needed**, and none was made.
- Video is listed as an unsupported modality: frames have to be extracted. Native video
  input was therefore not an option.
- Images: PNG, JPEG, WEBP, GIF; up to 1,500 per request; 512 MB per request.
- Price on the model page: 8 USD per million input tokens, 40 USD per million output
  tokens; image tokens are billed as input tokens.
- Image tokens: the guide gives a rule of 32-pixel patches for the gpt-6 family
  (`ceil(w/32) * ceil(h/32)`, times a model multiplier, 1.2 for `gpt-6-astra`). **The table
  does not list `gpt-6.2-astra`**, so its multiplier and any resizing are not documented:
  the figures in section 10 are estimates on that rule, to be replaced by the usage the
  first real request reports.

## 5. Which frames (`visual_frames.plan`)

Chosen by code, in time order, within a budget (default 36 pictures, 768 px on the longer
side; `AQUATRACK_ADVICE_MAX_IMAGES`, `AQUATRACK_ADVICE_IMAGE_SIDE`,
`AQUATRACK_ADVICE_IMAGE_DETAIL`; never more than 96):

- **Sequences**: up to three trusted stroke cycles of the followed arm, spread over the swim
  (first, middle, last). For each: up to five frames from the mid-pull that starts the cycle
  through the push, the exit and the entry to the reach, then the reach, the start of the
  catch, the mid-pull and the end of the pull that was followed. These follow each other
  within one cycle, so a movement can be read from them. With a small budget each sequence
  gets fewer frames before a cycle is given up.
- **A kick burst**: five frames 1/15 s apart in mid-swim, because the kick is faster than
  the stroke.
- **Overviews**: the whole picture at a few moments spread over the swim (the surface, the
  lane, other people).

Every frame keeps its video frame number and time. A frame that cannot be read is left out,
never replaced. A long clip gets no more pictures than a short one.

What they cover: the body line, the head against the trunk and the legs are in every frame;
the arm is shown at reach, catch, mid-pull and the end of the pull in three cycles; the
recovery happens above the water and is not seen from below, which the prompt says.

## 6. The prompt (`advice.SYSTEM`, version `2026.12-1`)

It opens: "Act as an experienced freestyle swimming coach reviewing a swimmer's actual
underwater video". In substance it tells the model to look at the frames first, then read
the measurements and use them to support, refine or challenge what it saw; to coach from
visible movement patterns "also when no measurement exists for them, when the measurement
is limited or unavailable, and when the swimmer does the same thing in every stroke"; not
to invent a posture, a movement, a phase or a problem; to give an `area_review` for body
alignment, head position, arm technique, legs and kick, and rhythm (how well each can be
seen, what is seen, which frames), saying so when an area looks fine or cannot be seen; to
give every distinct useful suggestion with body part, title, evidence source, frames,
pattern, what was noticed, why it may matter, a cue, a drill, what to check, the measurement
agreement and limitations; to keep whole-cycle timing and the timing of a phase apart; to
state a disagreement between what is seen and what was measured instead of picking one; and
to remember what cannot be seen from one side under water. Hard limits: every number from
the input, no angle or duration estimated from a picture, no ideal angle, no claim about
propulsion, kick efficiency or breathing technique, no breath-holding, no promises.

## 7. Checks on what was seen (`Checker.visual_problems`, `visual_doubts`)

A piece that says it was seen (`visual` or `both`) is not asked for a measurement, for a
difference between cycles, or for the pose tracking to have followed the joints. It is
refused when:

- no frame was sent with the request, or it names no frame;
- it cites a frame that was not sent (in `frames` or anywhere in its text);
- `pattern` is "movement" and no two of its frames follow each other in one sequence;
- `pattern` is "between_cycles" and its frames are not from two cycles;
- it is visual only and gives a time that is none of the frames;
- the model itself reported that area as not visible;
- it states a number that is not in the measurements or a frame's time (so no angle or
  duration estimated from a picture), an ideal angle, breath-holding or a promise;
- `both`, and the measurement it names does not exist (a made-up reference).

A named measurement that is **unavailable** does not take the piece down: the reference is
dropped, the piece stands on what was seen, and it says that the measurement could not be
made. A **limited** one is named beside the finding as a limit.

`visual_confidence` is decided here from the frames, never from a measurement: "tentative"
when it rests on one frame, on frames of one moment for a posture, on the side of the body
away from the camera, on an area the model called partly visible, or when the model says
the measurement disagrees; otherwise "clear". A measured suggestion keeps its own rules,
and neither kind of doubt is carried over to the other.

One finding per thing: two measured suggestions on one measurement, or two seen ones on the
same body part and kind of movement in a domain, are one. No number of findings is fixed.

What these checks cannot do: tell whether the model saw correctly. They establish that the
frames it points at exist and are of a kind that could show the claim. Section 12.

## 8. Frames for a finding (frames 1.4)

- A finding that was seen is shown with the frames the model cited (up to six), **as
  filmed**: no joints, no arrows, no value. `evidence` "visual"; each frame carries the part
  of the picture the model was shown (`focus`).
- **The 9X mismatch.** A finding about whole-cycle times (cycles 2 and 7) was pictured with
  catch-to-mid-pull frames of cycles 1 and 6: the frame rule for a cycle's duration was a
  last resort, and the finding happened to cite a phase interval second. Now the frames
  follow the value the finding's numbers are of (its comparison). A whole cycle is pictured
  by its two ends, mid-pull to mid-pull, labelled as the time of the whole cycle. When the
  cycle that stands out cannot be pictured, the group says so and says which cycles are
  shown for comparison, instead of letting them stand in silently. Replayed on the stored
  9X result: "Cycle 7, the one that stands out, could not be pictured … Shown instead:
  cycle 1, cycle 6, for comparison only."
- The prompt separates whole-cycle timing from the timing of a phase.

## 9. The result page

Each suggestion's card names its evidence: "Seen in the video", "Seen in the video and
measured", "Seen in the video · tentative", "From the measurements". The doubts and limits
of something seen are on the card ("Keep in mind"), not folded away. Its frames open on the
stage as plain pictures, with the note "Your video as filmed: nothing is drawn on these
frames". Each technique area shows "Seen in the frames": what the model reported for body
alignment, head position, arm movement, legs and kick, rhythm, and how well each was
visible. A finding seen in the video is never worded as lacking measurement evidence.
Earlier results read as before.

## 10. Size and cost of one request (estimates)

Measured on the pool clip's package, built locally, nothing sent: 36 pictures of 768x432,
1.27 MB of JPEG, a request of 1.8 MB. Text: the last real request (9X) was 17,947 input
tokens; the new prompt and the frame list add roughly 1,500.

| pictures | longer side | image tokens (32 px patches x 1.2) | at 8 USD per million |
|---|---|---|---|
| 36 | 512 | 6,228 | 0.05 |
| 24 | 768 | 9,292 | 0.07 |
| 36 | 768 | 14,544 | 0.12 |
| 48 | 768 | 19,392 | 0.16 |
| 36 | 1024 | 24,912 | 0.20 |

A picture of w x h costs about `ceil(w/32) * ceil(h/32) * 1.2` tokens: the count grows with
the number of pictures and with the square of their size. With the default (36 at 768) a
request is about 34,000 input tokens, about 0.27 USD, plus the output (2,500 tokens in 9X;
an area review and more findings may make it 4,000 to 6,000: 0.16 to 0.24 USD). About 0.4 to
0.5 USD per analysed video, against about 0.25 USD before. **Estimates**: the multiplier for
this model is not documented (section 4).

## 11. The experimental level reference (`analysis/surface_reference.py`, schema 1.4)

`body_line_angle` is the line through shoulders, hips and ankles against "level", which for
a camera that follows the swimmer was the median angle of the picture's long straight lines.
When the camera turns, lines along the pool meet in a vanishing point: those above the
camera (the lane rope, floating on the surface) tilt one way, those below it (the floor
lines) the other, and their median moves with the mix of lines found. That is the 16 to 17
degrees of "wander" reported on the pool clip: mostly the camera turning, not rolling.

New, beside the measurement: per sampled frame the point through which the long lines pass
is fitted (at infinity when they are parallel), and "level at the swimmer" is the direction
from the swimmer's hips to that point: a line along the pool at the swimmer's own position,
in a plane parallel to the water surface, whatever the camera's roll and turn. It is used
only where the lines agree on one point (within 2.5 degrees), come from lines far enough
apart to fix it, and the reference is steady in time; gaps over one second are not bridged;
a stroke cycle counts only with a reference in 80% of its frames; at least two cycles.

- Stored as `AnalysisResult.surface_reference` (status "experimental" or "unavailable" with
  the reason). **`body_line_angle` itself, its reliability and its meaning are unchanged**;
  nothing is upgraded.
- **The water surface itself is not detected.** The reference is parallel to it as far as
  the pool's lines are; no line is taken to be the surface. Outside a pool there is none.
- Checked on drawn scenes with a known camera (turn -30 to 30 degrees, roll -8 to 6): the
  level at the swimmer is found within 1.5 degrees, where the median of the lines is off by
  more than 3 at a 30 degree turn.
- On the pool clip (wide-angle lens, a camera that follows): a reference in 62% of the
  swim's frames and in 3 of 5 cycles: 4.4, 5.4 and 4.2 degrees, median 4.4, against the
  existing 1.3 (limited). Whether 4.4 is nearer the truth is **not known**: there is no
  independent measurement, and a wide-angle lens bends straight lines, which this model
  does not correct. It is shown on the page under the body line angle as experimental.
- Not given to the model.

## 12. What one real request must show (not yet authorized)

Needs: one Cloud Build (worker with advice 1.7 and engine 0.5.0), the job pointed at it,
the web app deployed (the page must read 1.7 to show evidence sources and plain frames; the
API needs nothing), one analysis of one clip in the supported setting, one model call.
Expected cost of the call: about 0.4 to 0.5 USD.

To be read from the stored documents and the page:

1. `usage.input_tokens` against the text-only figure: did the pictures arrive (and what do
   they really cost)?
2. Does the answer describe posture and movement that are in the frames, with frame ids?
3. Is there something on the head, the body or the legs when the frames support it?
4. Is anything suggested without a reliable measurement?
5. For each cited frame, opened by a person: does it show what the finding says?
6. Does anything describe what cannot be seen (the recovery, the far arm, a speed)?
7. Are the measured values quoted correctly?
8. How many independent recommendations, and are they distinct?
9. Is it useful where no cycle stands out?

None of this is assumed. A domain with nothing to say is a valid answer.

## 13. Tests (all local; no model, no cloud)

`tests/test_visual_advice.py` (18): the frame package (order, budget, sequences, kick burst,
overviews, long clips, unreadable video), the request (one call, each picture after its
line, base64 JPEG, strict schema), the prompt and schema, and hand-written answers: seen
without a measurement and without a difference between cycles; limited and unavailable
measurements beside something seen; measured, seen and both together; four findings in four
domains; eight kinds of unsupported claim refused one by one; movement from consecutive
frames; confidence from the frames; a disagreement kept and marked; duplicates; the area
review; plain frames for seen findings; the 9X frames. `tests/test_surface_reference.py`
(19): drawn scenes. Frontend: `tests/visual9y.test.ts` (5) on the backend's example
document, `e2e/visual_9y.spec.ts` on a seeded emulator result at 1440 and 390 px, light and
dark. **The frames in these tests are drawn placeholders and the answers are written by
hand.** They show that the package is built and the checks behave; they say nothing about
a model's eyes.

## Advice 1.8 (Phase 10A)

What a seen claim is shown with now relates to it: `docs/PHASE_10A_CLAIM_EVIDENCE.md`.
Sections 7 to 9 above describe 1.7; the confidence rule there is replaced by the four-part
assessment of 1.8.

