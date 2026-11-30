# Phase 9U: the Analysis Results page on the 9T documents

Branch `feature/aquatrack-analysis-ui-9u`, based on `feature/aquatrack-analysis-9t` (`7091dc3`).
Scope: the result page of one analysed video (`/history/[id]`) and the parsers it reads with.
Nothing else in the app was redesigned. Nothing was deployed, no worker was rebuilt, no video
was analysed online and no model was called for this phase.

What the claims below rest on is said in section 7. In short: the page was exercised in a
local browser against the Firebase emulator, with documents produced by the 9T analysis code
from **synthetic swimmers and hand-written model answers (test data)**, and with one private
pool clip's saved pose put through the 9T code locally. No 9T document has been produced by
the deployed worker yet, and no model has answered the 9T prompt.

## 1. Page structure

Top to bottom (`frontend/app/(app)/history/[id]/page.tsx`):

1. Heading: names the swim (unchanged), with the conclusion when nothing is recommended.
2. **Analysis overview** (`components/result/ResultOverview.tsx`): stroke rate with its
   status, "N of 12" measurements, tracking grade with the share of the swim followed, the
   number of findings split into recommendations and observations, and four links to the
   technique areas with a status dot. Counts of stored values only. There is no overall
   score: the analysis computes none.
3. **Video and evidence stage** (`ProblemFrameStage`, unchanged apart from a `data-stage`
   hook): the frames of the finding that is open below.
4. **Findings** (`ResultCoach.FindingCards`) beside the original video: one card per finding,
   in the stored order (`advice.findings`), any number of them. One card is open at a time
   and it is the one the stage shows.
5. **Measurements by technique area** (`components/result/DomainBreakdown.tsx`): always four
   areas and always twelve rows.
6. Suggested plan, the folded "Measurements & evidence", delete: unchanged.

## 2. Findings

- Kinds are told apart on every card: "AI recommendation" (a model's suggestion that passed
  the checks), "Movement observation" (a measured difference between the swimmer's own
  cycles; never worded as a fault, never an instruction), "Measured finding" (a priority of
  the deterministic rules). The evidence label (AI suggestion / tentative / exploratory /
  Measured) and the technique area sit next to it.
- No fixed number. The parser no longer cuts the list at three (`lib/advice.ts`); the page
  shows what the document holds.
- A closed card shows the title, the typical value against the cycle that stands out (when a
  comparison is stored) and how many frames it has. The open card holds what was measured
  with the values by cycle, what it may mean, the reasons to doubt it, what the frames show,
  the recommendation line, and, for a recommendation only, what to try and the drill.
- Sentences are the stored ones. Nothing is reworded in the browser and no instruction is
  made up for a finding that has none.

## 3. Findings and frames

A topic is built per finding (`lib/stageTopics.ts`) and keeps the finding's stored id
(`findingId`), its area and its measurement keys. Frame groups are matched by the stored
suggestion or observation id; nothing is matched by position. Choosing a card makes it the
stage's topic and starts at its first frame; a cycle in the card's comparison is a button to
that cycle's frame; the stage's own frame strip does the same. On a narrow screen the open
card has "Show its N frames", which brings the stage into view. A finding whose frames
could not be made says so and keeps its numbers.

## 4. The four areas and the twelve measurements

`lib/domains.ts` holds the four areas with their keys, a sentence on what the area is and a
sentence on its limits:

- Body Position: `body_line_angle`, `head_height`. Depends on the camera being level.
- Arm Technique: `pull_depth`, `elbow_angle_min`, `catch_forearm_angle`,
  `pull_path_variation`. Angles are 2D, as seen from the side; no force or efficiency.
- Kick & Leg Position: `leg_line_angle` only. The kick itself is not measured, and the page
  says so; no kick measurement is made up.
- Stroke Rhythm & Consistency: `stroke_rate`, `cycle_duration`, `cycle_count`, `rhythm_variation`,
  `cycle_time_change`.

Each row shows the stored label, the value with its unit, the status, and on opening: the
stored description, what the unit is, the number of cycles and the range across cycles,
the stored reason and limitations, and links to the findings about that measurement. A
measurement that could not be measured shows "Not measurable" with the stored reason and no
value. A result from before a measurement existed shows "Not in this result". The area's
status comes from the stored `domains` when present and is otherwise counted from the
metrics. The section states that "Reliable" means a measurement passed AquaTrack's own
checks for this clip, not that its accuracy is proven.

Values are formatted in one place (`lib/measureFormat.ts`), the way the backend writes them
in its sentences: angles with one decimal ("24.0°"), seconds and trunk lengths with two.

## 5. States without a recommendation

- Observations only: the heading keeps the conclusion that no change is supported, the
  overview counts the observations, each card ends with the stored "No technique change is
  recommended from this measurement alone."
- Nothing stood out: no Findings section; the overview says "Nothing recommended, nothing
  stood out"; the areas still show every measurement.
- Insufficient evidence / nothing measurable: the heading says so (unchanged logic), the
  overview shows "0 of 12", each row gives its reason.
- An earlier result (advice before 1.4, analysis 1.2): loads as before; the stage says no
  frames were saved with it instead of claiming that nothing stood out.

## 6. Shared code changed (additive, older documents still parse)

- `lib/analysisV1.ts`: `MetricV1.domain` (empty when absent), `AnalysisV1.domains` (empty
  when absent).
- `lib/advice.ts`: no cut at three suggestions; `domain`, `metricKeys`, `metricStatus` on a
  suggestion; `domain`, `metricKey` on an observation; `metricKey`, `status`, `domain` on a
  comparison; `findings` (stored order; for documents without it: suggestions, then
  observations). `formatMeasure` is now `measureFormat.formatValue`.
- `lib/problemFrames.ts`: `frameId` on a frame; `kind`, `domain`, `metricKey` on a group.
- `lib/stageTopics.ts`: topics in `advice.findings` order, with `findingId`, `domain`,
  `metricKeys`. `tabNames` is kept but no longer used by the page.
- `components/ResultCoach.tsx`: `CoachCard` (Previous / Next, one card) is replaced by
  `FindingCards`. `ResultHeader`, `CoachingPending` and `PlayFromFrame` are unchanged.
- New: `lib/domains.ts`, `lib/measureFormat.ts`, `components/result/ResultOverview.tsx`,
  `components/result/DomainBreakdown.tsx`.

No global CSS, design token, navigation or other page was changed.

## 7. What was tested, and on what

- Unit (`npm test`): `tests/analysis9t.test.ts` reads the seven 9T example documents in
  `docs/analysis-9t/fixtures/` through the parsers (order of findings, kinds, areas, frames
  per finding, older shapes) and checks the formatting and the four-area view.
- Browser (`e2e/results_9u.spec.ts`, runs only with `RESULTS_9U` set): seeded emulator
  results at 1440, 1280, 768 and 390 px, light and dark, with reduced motion; see the file's
  header for how to run it. Test-data cases: no finding; one observation; two
  recommendations and one observation across areas; four recommendations with long text;
  three observations; frames whose images are missing; findings without frames; nothing
  measurable; one area unavailable (a hand-edited document). Real cases, local only: one
  private pool clip's result as stored online (earlier versions), and the same saved pose
  through the 9T code with the model answer stored for it (which holds no suggestion).
- **Not verified:** a 9T document written by the deployed worker; a model answering the 9T
  prompt (so several real recommendations on one swim have never been seen; the cards with
  recommendations were only seen with hand-written answers); the page on the deployed site.

Older gated specs that describe the one-card layout (`e2e/stage_review.spec.ts`, and parts of
`coach_shots.spec.ts`, `observation_shots.spec.ts`) were not rerun; `stage_review` expects
the Previous / Next buttons, which no longer exist, and needs rewriting before its next use.

## 8. Merging

Order: `feature/aquatrack-analysis-9t` first (backend), then this branch, which contains it.

    git fetch origin
    git checkout feature/aquatrack-production
    git merge --no-ff origin/feature/aquatrack-analysis-ui-9u
    cd frontend && npm ci && npx next typegen
    npx tsc --noEmit && npm run lint && npm test && npm run build
    cd .. && uv run pytest && uv run ruff check . && uv run ruff format --check .

No rebase and no force-push. Files most likely to conflict if the other UI work touched
them:

- `frontend/app/(app)/history/[id]/page.tsx` (the result page itself)
- `frontend/app/components/ResultCoach.tsx`, `ProblemFrameStage.tsx`
- `frontend/app/lib/advice.ts`, `analysisV1.ts`, `stageTopics.ts`, `problemFrames.ts`
- `frontend/tests/advice.test.ts`
- from 9T: `src/aquatrack/contracts.py`, `analysis/advice.py`, `advice_evidence.py`,
  `advice_frames.py`, `motion_profile.py`, `pipeline.py`, `api/jobs.py`, `CLAUDE.md`

`formatMeasure` in `lib/advice.ts` now writes angles with one decimal ("24.0°"). At the time
of this branch only the result card imports it.

After the merge, before calling it deployed: build the worker image from the merged code,
update the CPU job, deploy the web app, and run one real analysis; only then is a 9T result
seen online. Each of those needs the owner's approval.
