# Phase 10K: frame strip, area graphics, practice card, one Progress section, Compare by group (2026-12-03)

Owner's instructions of 2026-12-03, five parts. No model, worker, prompt, Firestore rule,
measurement or judgement criterion changed; no analysis was run, no AI call made.

## 1. Frame strip (result page stage)

- `ProblemFrameStage.tsx` `Filmstrip`: the thumbnails sit in their own scroll container
  (`ol.aq-strip`, thin visible scrollbar). When they overflow, "Previous frames" / "Next frames"
  buttons appear (disabled at the ends) and move the strip by about 80% of its width; they do
  not change the chosen frame or the finding and never scroll the page.
- Choosing a frame (by click, by the coaching card's Previous / Next, or keyboard focus) brings
  that thumbnail into the strip's view by setting the strip's own `scrollLeft` (never
  `scrollIntoView`, which moved the page). Overflow is measured again on scroll, resize and when
  a thumbnail loads. Reduced motion is respected.

## 2. "What was measured" graphics

- `components/result/DomainGraphics.tsx`, shown in each area card (`DomainBreakdown.tsx`):
  the area's stored values (missing ones read "Not measurable", never 0; limited ones keep
  their badge) and one figure.
- Body position, arm technique, kick and leg position: a fixed diagram of what the measurement
  is, captioned "Diagram, not your pose". No value is drawn as if it were the swimmer's body.
- Stroke rhythm: this clip's own timed stroke cycles (`analysis.stroke.cycles`) as bars to
  scale; cycles that were not trusted are hollow and left out of the numbers.
- Long "Seen in the frames" texts are clamped to two lines with "Read all".

## 3. "This week's practice"

- `ResultLower.tsx` `SuggestedPlanCard`: the columns follow the number of sessions (one card
  fills the width, two cards share it; no empty third column). Each session card: day and date,
  title, total minutes, a bar of its parts (only when every part has minutes), the activities
  with an icon per kind. The note, "Add N sessions to my calendar" and "Open Training" sit in
  one row under the cards. Saving, conflicts and errors are unchanged.

## 4. One Progress section

- The separate Pace panel (`PerformanceProgress.tsx`) is removed. `lib/progressGroups.ts`
  builds each group (the 10J key: swim distance + stroke + purpose) from the two stored views
  (`GET /performance`, `GET /progress`), unchanged on the API side.
- A group lists every swim of it (logged swims, videos, analysed videos; one row per video),
  with counts "N swims · N with video · N analysed". Pace (and distance per stroke, only from a
  stroke count entered for that swim) leads; the technique measurements follow with their 10J
  rules (reliable points make the line, limited ones are reference points, segments never
  joined). A group without an analysed video says so instead of showing technique.
- Swims missing a detail are listed once ("Swims needing details"); the repeated limitations
  fold is "Filming notes". If one of the two views fails, the other is still shown with a
  notice.

## 5. Compare by Progress group

- `comparison.compare_in_group` (`GET /videos/{a}/compare/{b}`; the checkpoint follow-up keeps
  `compare`). The page's group state (`group_state`): `same`, `different`, `incomplete`.
- Same group: no whole-session block (no clip-distance, camera or stroke-rate rule). Each
  measurement is judged as on Progress (`_in_group`): an insufficiently tracked clip, another
  filming angle for a picture measurement, or another definition blocks that measurement with
  its reason; otherwise its own change and threshold (`_one`).
- Different groups: what differs (swim distance, stroke, purpose) is listed and nothing is
  compared; values are shown with "Not compared: …". Missing details: what is missing, a link to
  complete it, and nothing compared.
- The two session cards show swim distance, stroke and purpose as entered, and the clip's
  distance as "Distance shown in the clip". Contracts: `SessionSummary.swim_distance_m / group /
  group_label / missing`, `SessionComparisonResult.group_state / group_label /
  group_differences` (added fields only; older clients ignore them).

## 6. Checks

- Backend: `uv run pytest` 1024 passed, 1 skipped (emulators running; the skipped emulator test needs the
  local API's embedded worker stopped); ruff
  check and format clean. New tests in `tests/test_history.py` (compare in a group).
- Frontend: lint, `tsc --noEmit`, `npm test` 118 passed (`tests/progressGroups.test.ts` new),
  `npm run build`.
- Browser (emulator, Chrome): default suite 9 passed; `journeys`, `swims_10g`, `progress_10j`;
  `result_10k.spec.ts` at 1440, 1024 and 390 px on a private re-seed of the real 9Z result (strip
  buttons, page does not move, frame and finding unchanged, four graphics, practice layout,
  no sideways scroll). Screenshots are private (`docs/private/ui_review/phase10k`).

## 7. Release (2026-12-03)

- Commits `961c73a` (10K) and `20d9e96` (Progress lead card names a measurement once; the
  read-only deployed check `e2e/live_10k.spec.ts`), pushed to `feature/aquatrack-production`.
- API first (added fields only): `aquatrack-dkh90rdl2` (`/health` 200, version 0.5.0). Web:
  `aquatrack-23pgwjyie`, then `aquatrack-4jm5dkdxd` with the lead-card fix. No Firestore rule,
  worker, image, model or prompt change; no analysis run, no AI call.
- Read-only check on the deployed app with the QA account (`live_10k.spec.ts`, 1440 and 390 px;
  screenshots private in `docs/private/validation/live_10k`): no separate Pace panel; one group
  "50 m · Freestyle · Sprint" (1 swim, 0 with video, 0 analysed) and "Swims needing details";
  a result page with an overflowing strip, 4 area graphics and a 2-session practice card; the
  compare page of the account's two videos says `incomplete` (purpose not specified on both,
  swim distance missing on the earlier one) and compares nothing. That account's records were
  not completed: only the swimmer completes them.
- Not seen on real data: a compare page in the `same` or `different` state (tested on the
  emulator and in unit tests only).
