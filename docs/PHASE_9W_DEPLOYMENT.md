# Phase 9W: the four-domain analysis and its result page online (2026-12-01)

The 9T analysis, the 9U result page and the 9V integration were merged into
`feature/aquatrack-production`, the worker image was rebuilt once, the API and the web app
were deployed, and one real clip went through the deployed flow. Paid operations: one Cloud
Build, one Cloud Run execution, one model call. Times below are UTC (2026-11-30 evening
UTC is 2026-12-01 in Korea).

What each statement rests on is said with it. In short: the new documents and the new page
are **verified on one real run**. The model's answer contained one suggestion, and the
checks refused it for a reason that turned out to be **a defect in the checks** (section 6):
so no real recommendation has been shown yet, and several recommendations on one swim have
only been seen with hand-written answers. The correction is in the code and is **not
deployed**.

## 1. Source

- `feature/aquatrack-integration-9v` (`76c8ec7`) merged into `feature/aquatrack-production`
  with `--no-ff` (`b612924`), no conflicts; one test added (`d1d7796`). **Deployed source:
  `d1d7796`** for the worker, the API and the web app.
- Not touched: `main`, `feature/aquatrack-completion`, `feature/landing-page` (`b91584a`).
  The landing page is another developer's unfinished branch and is not in this deployment.
- Vercel, before deploying: `aquatrack-web` is not connected to Git; every deployment listed
  was made from this machine's command line, the newest being the 9R one. Nobody else had
  deployed there, so nothing of the landing page was replaced. No project setting was changed.

## 2. Worker

| | |
|---|---|
| Cloud Build | `8f3d10b2-f3cb-46e1-9c53-a535f1f113a1`, SUCCESS, 17:04:47 to 17:27:25 (22 min 38 s) |
| Image | `worker:cpu-9w`, `sha256:0f1f811fc5c25b55eff52619bcdc3fc184b17b665caa9147874eb66e4f8d3d45` |
| Job | `aquatrack-worker-cpu` updated to that digest; 4 vCPU, 16 GiB, CPU, 1 task, 0 retries, 5400 s, video limits 180 s and 5400 frames: unchanged |
| Rollback | `cpu-9q` `sha256:e542c033aca7bf57b1b67d69698770752fef2ef02555fd66b6cbece712d27ff1` is still in the registry (also `cpu-9o`, `cpu-9m`, `cpu-9g`, `cpu`) |

Rollback: `gcloud run jobs update aquatrack-worker-cpu --region us-central1 --project
aquatrack-9b-test-516210 --image us-central1-docker.pkg.dev/aquatrack-9b-test-516210/aquatrack-test/worker@sha256:e542c033aca7bf57b1b67d69698770752fef2ef02555fd66b6cbece712d27ff1`.
Models are the same files as before (YOLO11m, RTMW-x; checksums in section 4).

## 3. API and web

Order: API, then web, then the worker's job. The page reads earlier results as they are and
the earlier page ignores fields it does not know, so no order leaves a page without its data.

- `aquatrack-api`: the first upload failed in the build (the package's `README.md` was not
  in the clean copy that is uploaded); the previous deployment stayed live. With the file
  added: `aquatrack-dei7t2hhv`, ready. `/health/ready`: ready, production, open, dispatch
  `cloud_run`; `/health` reports version 0.4.0; a request without a token is refused as before.
- `aquatrack-web`: `aquatrack-dpe0vt8lz`, ready, at https://aquatrack-web-beta.vercel.app.
  Previous: `aquatrack-l6lqubcgr` (promote it in Vercel to go back).
- Firebase rules, authentication, registration and stored data: not changed.
- An earlier stored result (the 9Q one, analysis 1.2) opened on the deployed page before the
  worker was switched: four areas, twelve rows, no finding card, the stage saying that no
  frames were saved with that result, no overflow at 390 px.

## 4. The run

Clip: the pool clip used since 9O (`test_videos/validation/`, private, not in git), sha256
`bb6d1744c33db65f9ecffd5dd3c279ca1c8ace0ed9ae11fd16e530559f45e25d`, 26.5 s, 2704x1520,
59.94 fps, H.264, freestyle, underwater side view. The other candidate (`myswim3.mp4`,
sha256 `ef5df941…e9d7fd`, 21.2 s, 1920x1080, 30 fps, HEVC) was looked at and not used: it is
filmed from the deck above the water with a camera that follows the swimmer, which is
outside the supported setting.

| | |
|---|---|
| Video / analysis / advice | `QzTWcdL2rkAfXYFnCsR5` / `20261130T173051-01` / `eefa5363e07c15ebc674` (a new record; nothing overwritten) |
| Upload | 17:30:13 to 17:30:53, through the deployed upload page |
| Execution | `aquatrack-worker-cpu-2cl2w`, image digest `0f1f811f…3d45` (read from the execution), 0 retries, 17:33:33 to 17:47:34, exit 0, one job |
| Queued to started | 3 min 40 s (17:30:51 to 17:34:31) |
| Inference and measurement | 11 min 38 s (17:34:31 to 17:46:09) |
| Model call | one `POST https://api.openai.com/v1/responses`, 200, at 17:47:21: `gpt-6.2-astra`, reasoning high, 17,947 input and 2,489 output tokens (1,122 reasoning) |
| Frames | 6 pictures for 2 findings, stored at 17:47:27 |
| Detector / pose | `yolo11m.pt` (ultralytics 8.4.210, sha256 `d5ffc1a6…305b95`); `rtmw_x_stock.onnx` (onnxruntime 1.31.0 on cpu, sha256 `04fcaf04…387bb94`) |

Stored versions, read back as the owner: analysis schema **1.3**, engine **0.4.0**, advice
**1.5** (prompt `2026.11-5`, profile `1.5`), frames **1.3**.

## 5. What was stored

Tracking: grade limited; a usable pose in 76.4% of the swim's frames (52.5% of the clip);
left side to the camera; stroke measurable.

| Area | Status | Measurement | Value | Status | Stored reason |
|---|---|---|---|---|---|
| Body Position | measured | body line angle | 2.0° | limited | the level reference wandered by 16° through the clip |
| | | head against the trunk line | -0.03 trunk lengths | reliable | |
| Arm Technique | limited | pull depth | 0.77 trunk lengths | limited | joints usable in 68% of the frames (70% needed) |
| | | elbow bend in the pull (2D) | 119.8° | limited | picture angle; 68% of the frames |
| | | forearm angle at the catch (2D) | 30.5° | limited | picture angle; 2 cycles (3 needed) |
| | | pull path variation | 0.14 trunk lengths | limited | 68% of the frames |
| Kick & Leg Position | measured | legs against the trunk line | -10.8° | reliable | |
| Stroke Rhythm & Consistency | measured | stroke rate | 24.1 /min | reliable | |
| | | time per stroke cycle | 2.49 s | reliable | |
| | | stroke cycles counted | not measurable | unavailable | 2 of the 7 left-arm cycles could not be followed |
| | | rhythm variation | 9.1% | reliable | |
| | | cycle time, start to end | not measurable | unavailable | the clip is too short for three sections |

Four domain records, twelve metric records, each metric with its domain. The values agree
with the 9Q run of the same clip where the measurement existed (24.1 /min then and now).

"Reliable" is the analysis's own check. Of these, only the stroke timing has outside support
(about 23.6 /min counted by hand in 9O). The angles, the pull depth and the head and leg
positions have not been compared with anything outside the analysis.

Findings (`advice.findings`, in order), both observations, both in Arm Technique:

- `n1` "One left-arm reach-to-catch time was measured longer than the others": cycle 3,
  0.83 s against a typical 0.38 s. Frames `n1-850` (cycle 2, 14.181 s), `n1-957` (cycle 3,
  15.966 s), `n1-1007` (cycle 3, 16.800 s).
- `n2` "One left-arm pull depth was measured smaller than the others": cycle 6, 0.53 against
  a typical 0.78 trunk lengths, on a measurement marked limited. Frames `n2-718` (cycle 1,
  11.979 s), `n2-1014` (cycle 3, 16.917 s), `n2-1323` (cycle 6, 22.072 s).

Each says that the cycle next to it was not followed clearly and that no change is
recommended from it. Each frame group carries its finding's id, kind, domain and metric key.
An observation in other areas needs a clear difference there; none was found, and none was
made up.

## 6. The model's answer, and a defect it exposed

Accepted: two observations of its own and one "consistent" statement, and a data-quality
section that names the limits in three areas. **Recommendations shown: none.**

Refused by the checks, as stored in `rejected`:

- a suggestion, "The left arm returned to mid-pull sooner in cycles 2 and 7": *cites
  measurement_comparisons_by_cycle.cycle_duration, which is not in the data*
- two "consistent" statements, about the head and the legs: the same reason, for
  `…head_height` and `…leg_line_angle`.

The reason is wrong. The profile sent to the model holds exactly those paths (rebuilt from
the stored pose: `measurement_comparisons_by_cycle` has `cycle_duration`, `head_height`,
`leg_line_angle` and four more), and the prompt tells the model to take its values from
there. The check of references knew the older sections only (`PROFILE_ROOTS`). The local
tests had not met it because their hand-written answers cite metric keys. So the first real
answer to the 9T prompt had one suggestion, in Stroke Rhythm, and it was dropped by a
defect, together with the model's statements about two other areas.

What this run does and does not show:

- The model looked across the areas: its answer speaks of rhythm, the pull, the head and the
  legs.
- It proposed **one** suggestion, not several. Whether that suggestion would have passed the
  remaining checks is not known: only its title was stored.
- Several real recommendations on one swim have not been seen. That capability rests on
  local tests with hand-written answers.
- The stored summary speaks of "the rhythm cue", which belonged to the dropped suggestion,
  so the page's heading mentions a cue that is not shown. The stored result is left as it is.

Corrected in the code, not deployed (the one authorized build was already used):

- a reference into `measurement_comparisons_by_cycle.<metric>` counts as a reference to that
  measurement in every check (`advice._canonical_ref`); `ADVICE_VERSION` 1.6;
- when a suggestion is dropped, the model's summary of its whole answer is not stored, and
  the page gives its own conclusion;
- a test with the references of this answer (`tests/test_analysis_9t.py`).

## 7. The page, on the deployed site

Recorded by `frontend/e2e/cloud_run.spec.ts` on the open page, which was never reloaded
(one navigation): waiting, loading, checking, finding the body position, measuring, saving;
the result at 17:46:10 with the coaching marked as being prepared; at 17:47:22 the two
finding cards and the conclusion appeared by themselves. No page error and no console error.

- Overview: 24.1 /min reliable; 10 of 12 measured (5 passed their checks, 5 limited);
  tracking limited, 76% of the swim; 2 findings, 2 observations; four area links.
- Two finding cards. Opening each put its own three frames on the stage: the first shows the
  catch times (0.38 s, the start of the interval, 0.83 s), the second the hand under the
  shoulder with the pull depths (0.75, 0.78, 0.53). No frame of one finding appeared under
  the other.
- Four areas and twelve rows; the two unavailable rows give their reasons.
- 390 px: no horizontal overflow. Dark mode at 1440 and 390: read through, legible.
- The frames were looked at: the marks sit on the left arm at the moments named. That is a
  visual check, not a measurement of joint accuracy.

Pictures and the stored documents: `docs/private/validation/myswim1_9w/` (ignored by git).

## 8. Tests

On `feature/aquatrack-production` before deploying (`d1d7796`): `uv run pytest` 840 passed
(emulators running, so the emulator tests ran; the local fixtures are present in this
worktree, nothing skipped); `ruff check` and `ruff format --check` clean; `tsc`, ESLint and
the production build clean; `npm test` 77 passed; Playwright on the emulator:
`results_9u.spec.ts` 6, `journeys.spec.ts` 8, `landing_smoke.spec.ts` 1, all passed. The
result cases are test data except two local real ones (see `docs/analysis-9v/INTEGRATION.md`).

Frame loading, each seen in the browser: pictures present; no frame document (an earlier
result, also on the deployed site); pictures whose link cannot be made; some pictures
missing; a finding without frames; and, new in this phase, pictures whose link exists but
fails in the browser (the frame keeps its joints and value and says the picture could not be
loaded).

After the correction of section 6: `uv run pytest` 841 passed, ruff clean, `npm test` 77.

**Not run:** `stage_review.spec.ts`, `coach_shots.spec.ts`, `observation_shots.spec.ts`,
`states.spec.ts`. Their seeded accounts were built from files of earlier phases that no
longer exist on this machine, so they could not be restored. `stage_review` was rewritten
for the finding cards in 9V and type-checks; its steps have not been executed.

## 9. Cost

Not read from the billing pages; these are estimates from list prices. Cloud Build: 22.6
build-minutes on the default machine (inside the monthly free minutes if those are unused,
otherwise a few US cents). Cloud Run: one execution of 14 min at 4 vCPU and 16 GiB, on the
order of 0.1 USD before any free allowance. The model call: 17,947 input and 2,489 output
tokens; its price was not looked up. Vercel: two deployments on the existing projects. A
budget alert is not a spending limit; none was changed.

## 10. Next

1. Deploy the correction of section 6: one Cloud Build, the job pointed at the new digest
   (it is only in the worker; the API and the web need nothing).
2. One further real analysis, with one model call, to see a real recommendation pass or be
   refused for a true reason. Neither is authorized yet.
3. The specs of section 8 need new seeding before they can run.
