# Phase 9V: the 9T analysis and the 9U result page on the shared line

Branch `feature/aquatrack-integration-9v`, worktree `Aquatrack-integration-9v`. Nothing was
deployed: no worker image was built, the Cloud Run job still runs `cpu-9q`, the web app on
Vercel is the 9R one, no Firebase data or rule was touched, no video was analysed online and
no model was called. The features below are in this branch, not live.

## 1. What was merged

- Base: `feature/aquatrack-production` at `4b3629a` (unchanged on the remote since 9R).
- Merged: `origin/feature/aquatrack-analysis-ui-9u` at `d54a410`, which contains
  `feature/aquatrack-analysis-9t` (`7091dc3`). One merge commit, `46ac123`, `--no-ff`.
- Conflicts: none. The base had no commit after the point both branches started from.
- Not merged: `origin/feature/landing-page` (`b91584a`, a public `/welcome` page). Its
  developer is still working on it; it is left for them. This branch therefore has no public
  landing page: a signed-out visitor at `/` gets the log-in page, as before.

Ownership for a later conflict (owner's instruction, 2026-12-01): the result page and its
parsers follow 9U, the analysis backend follows 9T, the landing page follows its developer;
shared files are merged by hand, never wholesale.

## 2. Files shared with the landing-page branch

`feature/landing-page` adds `frontend/app/welcome/`, `frontend/app/components/landing/` and
320 lines to `frontend/app/globals.css`, and changes nothing else. This branch does not
touch `globals.css`, the layouts, the navigation or any landing file, so the two merge
without overlap as they stand. To watch when the landing page comes in: the result page
relies on the existing `.glass`, `.aq-enter`, `.feedback-enter` and `.evidence-flat` classes
and on the class-based dark mode in `globals.css`; additions are fine, a change to those
would show on the result page.

## 3. Corrections made during integration

- **Example documents agree with themselves.** In the 9T examples a per-cycle value put in
  by hand reached the comparison of a finding but not the analysis document, so a card could
  say "typical 4.5°" where the table said "0.0°". `tests/analysis_9t_examples.put` now also
  writes the values into the analysis (median, quartiles, samples, area counts, the coverage
  sentence). Examples 03, 04 and 05 were regenerated. Test data only; no swimmer's data
  was changed.
- **Pictures that cannot be loaded.** Frames were stored but none of their pictures loads:
  the stage and the card say "The frames saved for this … could not be loaded" (before: "Not
  enough clear frames", which was not the reason). Some load: those are shown, the others
  left out. A link that exists but fails in the browser: the frame keeps its joints and
  value on a plain ground with a line saying the picture could not be loaded, and its
  thumbnail shows the time. A group without frames gives its stored reason. An earlier
  result without frame documents says no frames were saved with it.
- **Older browser specs.** `e2e/stage_review.spec.ts` no longer expects Previous / Next: it
  opens the finding cards instead. `coach_shots` and `observation_shots` had a heading level
  corrected. See section 5 for which of these were run.
- **Entry page check.** `e2e/landing_smoke.spec.ts`: the page a signed-out visitor gets
  loads without page errors.

## 4. What the integrated page shows (checked in the browser, section 5)

Four areas, always: Body Position, Arm Technique, Kick & Leg Position, Stroke Rhythm &
Consistency. Twelve rows, always: body line angle, head height; pull depth, minimum elbow
angle, catch forearm angle, pull path variation; leg line angle; stroke rate, cycle
duration, cycle count, rhythm variation, cycle time change. A measurement that could not be
made says so with its stored reason. Any number of findings, recommendations and
observations apart, each with its own frames by stored id. A second suggestion about a
measurement already covered is refused by the analysis ("is about the same measurement as
suggestion 1") and the page shows no card twice. A result with no recommendation, with no
finding, with nothing measurable, and an earlier stored result all load.

## 5. Tests, and what they rest on

Run on this branch on 2026-12-01:

- `uv run pytest`: 838 passed, 2 skipped (a saved real pose and a public clip that are not
  in git). The emulators were running: `test_emulator_rules.py` and
  `test_emulator_backend.py` ran (29 passed). `ruff check`, `ruff format --check`: clean.
- `npx tsc --noEmit`, `npm run lint`, `npm run build`: clean. `npm test`: 77 passed.
- Playwright, local emulator: `results_9u.spec.ts` 5 passed (twelve seeded cases at 1440,
  1280, 768 and 390 px, light; five of them dark at 1440 and 390; reduced motion; no page
  error, no horizontal overflow); `journeys.spec.ts` 7 passed, 1 skipped (B needs the local
  saved-pose fixture, absent in this worktree); `landing_smoke.spec.ts` 1 passed.
- **Not run:** `stage_review.spec.ts`, `coach_shots.spec.ts`, `observation_shots.spec.ts`,
  `states.spec.ts`. They need accounts seeded with stored results of earlier phases, and
  that seeding no longer exists on this machine. `stage_review` was rewritten for the
  finding cards and type-checks, but its new steps have not been executed.

Of the twelve seeded cases, ten are **test data**: a synthetic swimmer through the analysis
code, per-cycle values put in by hand, model answers written by hand, placeholder pictures.
Two are real and local: a private pool clip's result as stored online (earlier versions),
and the same saved pose through the 9T code with the model answer stored for it, which
holds no suggestion. So: several recommendations on one swim have only been seen with
hand-written answers. No model has answered the 9T prompt, and no 9T document has come from
the deployed worker.

## 6. Open points

- The three unrun specs above.
- Journey B and the 2 skipped backend tests need local fixtures that are not in git.
- `ProblemFrameStage` decides whether its arc repeats an angle by looking for the rounded
  value in the callout; with one-decimal angles the arc may state the angle a second time.
  Cosmetic, not changed here.
- The public landing page is not in this branch (section 1).

## 7. From here to a deployment (each step needs the owner's approval)

1. Merge into the shared line, no rebase, no force-push:
   `git checkout feature/aquatrack-production && git merge --no-ff origin/feature/aquatrack-integration-9v`
   then the checks of section 5, then `git push origin feature/aquatrack-production`.
2. Worker: build the image from the merged code (one Cloud Build, a new tag such as
   `cpu-9v`), record its digest, point the `aquatrack-worker-cpu` job at it. `cpu-9q` stays
   as the rollback.
3. API and web: deploy `aquatrack-api`, then `aquatrack-web`, from the merged code. The page
   reads earlier results as they are, so the order between web and worker does not matter
   for stored results.
4. One real analysis on the deployed flow (one execution, at most one model call), and a
   read-back of the stored documents: analysis 1.3 with four domains, advice 1.5 with
   `findings`, frames 1.3. Only then is a 9T result seen online; whether the model gives
   several recommendations is its own answer and cannot be promised.
5. Record the run and update `docs/IMPLEMENTATION_STATUS.md` and `CLAUDE.md`.
