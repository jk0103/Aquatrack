# Phase 10F: results, practice, progress and home revised from the owner's review (2026-12-02)

Local only: no build, no deployment, no model call, no analysis run, no stored record changed or
reprocessed. The owner's screenshots and the review screenshots are private
(`docs/private/ui_review/owner-feedback-2026-12-02/`, `...-result/`).

## 1. Result page

- **One sequence of findings.** Previous / Next go through every finding: what to work on first
  (measured priorities and AI recommendations in the analysis's order), then the measured
  differences between strokes (`coachCard.findingSequence`, `stepTopic`). The numbered chips are
  gone. The technique area of the finding shown is named once, in large type, above the card
  (`FindingNavigator`); the navigator is one control (Previous | "2 of 4" with dots | Next),
  disabled at the ends, arrow keys on it. With no recommendation the first measured difference
  opens (the header still says nothing is recommended).
- **No internal badges.** "AI coach", "Possible reading", "Tentative", "Exploratory",
  "Measurement note" and "AI suggestion" are no longer shown on the card, the stage or Home. How
  sure a finding is is said once, in a plain sentence (`coachCard.cautionOf`): "A possible
  reading: confirm it on your next video." The source, the four-part certainty and the reasons to
  doubt are unchanged in the data and shown in the finding's detail ("Evidence", "How sure it
  is"). The stage's small caption naming who placed the drawn points (pose model / AI coach) is
  kept: it is the provenance of the marks (frames 1.5).
- **Measured differences made useful, not upgraded.** The card of a measured difference shows
  its title, the typical value and the stroke that stands out, and "Look for": which two strokes
  to compare on the frames and where on the body to look (a fixed text per measurement in
  `coachCard.LOOK_FOR`, e.g. pull depth: "how deep the hand goes below the shoulder in the
  middle of the pull"). It gives no correction. The caution is one sentence on the card; in the
  detail "Before you change anything" holds the stored conclusion ("No technique change is
  recommended from this measurement alone.") and the reasons to doubt the value, once; the
  stored "could mean" is shown without its sentence about tracking when those reasons are listed
  anyway (whole stored sentences only).
- **Card and video side by side.** The card and the original video are one row of two cards with
  their top edges aligned and the same height on desktop (`VideoCard`: heading, "Play from"
  the chosen frame, the player at its own aspect ratio). Stacked on narrow screens.
- **View detail.** The accordion left the card. "View detail" scrolls to that finding's own
  detail in "What was measured" (`detail-<topic>` anchor), opens it, focuses it and highlights
  it briefly (`aq-flash`; an outline when motion is reduced). Each finding has its own detail
  under its technique area (several in one area each have their own); a finding with no area is
  listed above the areas. A finding seen in the frames shows what was seen and its evidence, and
  no number is put in for it. A measurement row names a related finding as a link to its detail.
- **What was measured.** One short line, and "What the labels mean" opening a legend: Reliable,
  Limited, Seen in the frames, each with its chip and one line.
- **This week's practice** is above "What was measured" and lists what the button adds: each
  session's day, title, length and activities, from the planner's own preview. The button says
  what happens ("Add 2 sessions to my calendar"); under it, where they go (Training page and
  Calendar, where they can be moved, edited or skipped) and, after adding, that they were added
  or that nothing was replaced because a plan already exists. The basis is said in a sentence
  and never as personal when the plan is general.

## 2. Training

Each practice card shows the activity's own description from the library (`purpose`); a reason
tied to the swimmer (a finding or a goal) is added under it. The general "no goal chosen"
explanation and the "fixed rules, no AI" line are said once for the page in one panel. The
"General" basis badge is no longer repeated on every card. Filtering, opening and the details
are unchanged.

## 3. Progress

Investigation (what the analysis measures, what compares across videos):

- Stroke rate follows effort, distance and the kind of swim; it is not an improvement score.
  Time per stroke cycle is 60 / stroke rate: the same information twice.
- Rhythm variation (how evenly one stroke cycle follows the next) is reliable on the real clips
  and comparable across swims of any pace.
- Body position (legs, head, body line against the trunk) is a picture measurement: comparable
  only for side-on swims with a steady view; on the three local copies of the 9Z clip it did not
  pass its checks in every swim.
- Arm angles stay limited (one camera, 2D) and are not compared.
- Missing for a real longitudinal measure: what kind of swim it was, and more than one real
  swimmer with repeated comparable videos.

Result: the page leads with **Rhythm consistency**, **Body position** and **Stroke rate (pace
context)** (`history.indicators`); cycle time and the rest are one click away. An indicator with
no value in a group shows "No value yet" and why. The chosen card stays marked by its state
(`data-active`, a blue border, top bar and "Shown below"), not by hover or focus; arrow keys
move the choice. Home's progress card leads with the same order.

The kind of swim: an optional "What kind of swim is this?" at upload (sprint / short distance,
endurance / long distance, technique practice, not specified), stored as `swimType` on the video
and `SessionInfo.swim_type`. Two swims of different given kinds never share a progress line or a
comparison (`comparison.kind_reasons`); a swim with no kind is not ruled out by it but never
joins a line holding two kinds. Earlier records read as "not given". The other rules (stroke,
camera, distance, effort, tracking) are unchanged.

## 4. Home and cards

Blue card tones used for hierarchy (`aq-card aq-azure` for the latest analysis, `aq-aqua` for
the week, `aq-sky` for progress and setup; `aq-tint` / `aq-tint-strong` for the result overview,
the practice note and the week's practice); recent swims and the measurement cards stay white.
The latest analysis keeps its entrance when the page opens (the page's panels settle in, the
measurement bar fills); no motion when reduced motion is preferred. A replay on hover and focus
was tried and removed at the owner's request (2026-12-02): hovering or focusing the card plays
nothing.

## 5. Tested

- pytest (history tests incl. three new on the kind of swim), ruff, npm test (coachCard: one
  sequence, the measured difference's card), lint, tsc, build.
- Browser `e2e/results_10f.spec.ts` on the real 9Z result seeded in the emulator (the hand-placed
  marks are a fixture, not model output): the sequence and its ends, area label, no badges, card
  and video aligned, Next moving stage and card, the measured difference with "Look for", View
  detail landing on the right open detail (also for a finding seen in the frames), keyboard,
  hybrid and outlined marks, markings toggle, plan above the details, legend, practice cards,
  progress indicators and the persistent selected card, Home's card not animating on hover or focus, 390 and 1440 px
  without sideways scroll. `e2e/coach_10e.spec.ts` is superseded and not run.

## 6. Not verified

Visual judgement beyond one reviewer; the kind of swim on a real new upload (the deployed worker
is not rebuilt; the progress API reads the kind from the video record); several real swimmers'
progress; the progress indicators on real repeated comparable swims (the three local swims are
copies of one clip).
