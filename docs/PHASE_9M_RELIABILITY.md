# Phase 9M: reliability corrections after the validation on other swimmers (2026-11-30)

What `docs/PHASE_9L_VALIDATION.md` found, what was changed for it, how each change was
checked, and what it does not show. No video was analysed in this phase and no model was
called: every check below is one of

- **synthetic test**: a simulated swimmer in `tests/` (says so in the test file);
- **saved-pose recalculation**: the analysis code run again on the stored output of the real
  models (four reference poses in `data/precomputed_pose/`, and the raw poses of the three
  9L runs in `docs/private/validation/`, none of them in the repository);
- **cloud**: only the build and the job update of section 7. The corrections themselves have
  **not** been exercised by a cloud analysis.

That a correction removes the error it was written for, on the clip where the error was
found, does not show that the measurements are accurate in general.

## 1. Stroke cycles (`cycles.flag_unalternated`, from 9L)

Re-read against the stored cycles of video A. The two "left" cycles the old code trusted were
7.28–9.56 s (2.32 s) and 12.76–14.0 s (1.27 s); a trusted "right" cycle 11.64–15.0 s spans
the second with no right-arm pull inside it, which is what the rule looks for. Result on A's
saved pose: one trusted left cycle, 25.9 cycles/min, against about 26 counted by hand and
33.5 stored online. With one cycle the rate stays *limited* ("Only 1 stroke cycle (at least
3 for a reliable value)"), the count is limited (section 3) and rhythm is unavailable.

A first, wider form of the rule also dropped a real cycle of the sprint reference clip (the
other arm had simply missed a pull there); it now requires a *trusted* cycle of the other
arm around the suspect one. The four reference poses give exactly the trusted cycles they
gave before. No threshold was changed. One clip, one hand count: not proof.

## 2. Tracking quality when the swimmer is partly out of the picture

Why video C was graded "good, 100 % valid": a frame counted as a valid pose when enough
joints had coordinates that survived cleaning, and cleaning judges scores, jumps and limb
lengths. The pose model returns all 133 points for whatever is inside the box, with high
scores, also for the part of a body that is outside the picture. Nothing looked at whether
the body was in the picture.

Added (`quality.out_of_picture`): a frame where the swimmer's box ends within 1 % of the
picture's width from its left or right edge is not a valid pose, and no position or angle is
read in it (timing is unaffected). The share is stored (`tracking.cut_off_pct`) and named
in the grade's reasons. Evidence for the rule and for its one constant, on the saved poses:

| Saved pose | Frames cut at 1 px / 2 px / 0.5 % / 1 % / 2 % | Frames |
|---|---|---|
| sprint reference | 0 / 0 / 0 / 0 / 0 | 240 |
| front crawl reference | 0 / 0 / 0 / 0 / 0 | 328 |
| third reference | 0 / 0 / 0 / 0 / 0 | 250 |
| passing-swimmer reference | 15 / 17 / 24 / 26 / 29 | 408 |
| A (open water, body fills the frame) | 31 / 35 / 70 / 89 / 125 | 400 |
| B | 1 / 1 / 1 / 1 / 4 | 416 |
| C (leaves the frame) | 35 / 65 / 93 / 105 / 107 | 162 |

Recalculated: C becomes *insufficient* (35 % valid; at 0.5 % tolerance it would be limited:
either way no longer good), A becomes *limited* (78 % valid) and loses the three body
position values of its one cycle, which lay in cut frames. Top and bottom edges are left
alone (an arm recovering through the surface is normal).

Looked at and **not** used, because the saved data does not separate good clips from bad:

- large joint jumps between frames: the sprint reference has as many wrist jumps (84 in
  233 frame pairs) as the clips with real faults; fast arms look like jumps;
- left/right swaps between consecutive frames (the pair exchanges places): 8 on A's wrists,
  but 4 on a reference clip and 1 on another. Too close to call from this signal.

So: a high model score is still not visibility, and apart from the picture's edge the
stored data gives no reliable way to tell a drawn limb from a seen one. Limb swaps on
low-contrast clothing remain undetected (their one known consequence is handled by
section 1).

## 3. A count of one cycle

`cycle_count` is the number of whole cycles between the first and last mid-pull seen. A
count of one is true as a count, and it was labelled *reliable* because the count had no
minimum. It now is *limited* below three cycles, with the reason that it is what the clip
shows and not a measure of the swimmer's usual rhythm (and that the check for a pull missed
at the clip's edges rests on those one or two cycles alone). The number is unchanged.
Rhythm variation (three cycles) and change over the clip (three per third) already refused.
Recalculated on B: count 1, limited. Reference clips: unchanged.

## 4. More than one person in the picture

What the pipeline already did on B: it split the clip into nine runs, rejected five as
another person (22 % of frames) and graded tracking limited. What it did not do: say that
the runs it *kept* need not be one person (the first kept run is the person on the deck),
or hold the numbers back for it.

Added: when the box moved between runs and the detector saw two or more people in some
frame (`tracking.subject_uncertain`), the grade is at most limited, every metric is held at
limited with that reason, and a cycle that runs across a change of run is never counted.
A swimmer lost and found again alone in the picture is not flagged. Recalculated on B:
flagged, nothing reliable. **This marks the uncertainty. It does not choose the right
swimmer**, and no multi-person tracking was built or validated.

## 5. What the advice may rest on

The advice checks already dropped a suggestion that cites an unavailable measurement, and
marked one tentative under four cycles. They did not: stop a timing claim made from two
cycles, count only reliable cycles, or pass on why tracking was graded as it was (the
profile asked for a field that is stored under another name, so only the grade reached the
model).

Changed (checks 1.1, profile 1.2, prompt unchanged, model and reasoning unchanged):

- a suggestion in the timing category needs three reliable cycles of the followed arm, the
  rhythm measurement's own bar; fewer: dropped;
- a suggestion cannot claim more cycles than any arm has reliable ones;
- tentative, with the reason shown, when it cites a measurement marked limited, when
  tracking is not good, or when the box moved between people;
- the profile carries the grade's reasons, the share of frames partly outside the picture
  and whether the box moved between people.

Replayed without a model call: A's stored suggestion (timing, two cycles), against the
profile rebuilt from A's saved pose, is dropped by the first rule. Frames: unchanged; they
are chosen by code from the events a kept suggestion cites.

Limit that stays: these checks act on the answer. A wrong value that is labelled reliable
would still be believed. The protection for that is upstream (sections 1 to 4).

## 6. The twelve measurements

Nothing was removed and no definition changed. Stroke rate, time per cycle: unchanged
except through which cycles are trusted. Cycle count: label only. Rhythm variation, change
over the clip, pull path variation: unchanged. Body line, legs, head, pull depth, elbow
bend, forearm at the catch: not read in frames partly outside the picture; body line now
follows the same per-cycle coverage rule as the others. All twelve: held at limited when
the subject is uncertain. On the three reference poses that give measurements, all values
and labels are identical before and after.

## 7. Worker image and job

| | |
| --- | --- |
| Source | commit `b107071`, cloned from the pushed branch in Cloud Shell (clean tree) |
| Build | Cloud Build `24526e62-1307-41b7-b88e-c8773a0d9ac0`, `RUNTIME=cpu`, 05:01:13 to 05:22:45 UTC on 2026-11-30 (21 min 31 s), success; the only build of this phase |
| New image | `worker:cpu-9m`, `sha256:ea2c7899025269e6858b43a89f8feec6d7431721dc74142851f5919cd432e74f` |
| Job | `aquatrack-worker-cpu` updated to that digest only; read back: 4 vCPU, 16 GiB, no GPU, 1 task, parallelism 1, 0 retries, 5400 s, same service account, the video-seconds and frame limits still set |
| Kept for rollback | `worker:cpu-9g` `sha256:5e86adcda33161fae9ed81947ba903e5dd628c77895c218a4af8718d01515d9d` (the image of every analysis so far since 9G), and `worker:cpu` `sha256:96e86c31…0653f1` |
| Unchanged | scheduler `aquatrack-sweep` (enabled), the Vercel API and web app, Firebase |

Rollback: `gcloud run jobs update aquatrack-worker-cpu --region us-central1 --project
aquatrack-9b-test-516210 --image
us-central1-docker.pkg.dev/aquatrack-9b-test-516210/aquatrack-test/worker@sha256:5e86adcda33161fae9ed81947ba903e5dd628c77895c218a4af8718d01515d9d`.

(It ran once afterwards: `docs/PHASE_9N_ACCEPTANCE.md`.) At the time of this phase: **The new image has not run.** No execution was started with it (none was authorised), so
that it starts, loads the models and completes an analysis is expected from an unchanged
Dockerfile and dependency set, not observed. The first analysis after this is its first
run; if it fails, roll back with the command above.

Cost: not read from the billing pages. The build ran on the default machine, which the 9G
build's record put inside Cloud Build's free minutes (an estimate, not an observed charge).

## 8. Stored results made with the earlier logic

Every analysis stored so far carries `engine_version` 0.1.0; new ones carry 0.2.0. Nothing
stored was changed, re-run or regenerated.

| Video | Account | What is outdated in it |
|---|---|---|
| A (open water) | QA | stroke rate 33.5 and time per cycle 1.79 s (about 26 and 2.3 by hand); tracking "good"; three body position values from frames at the picture's edge; the AI suggestion built on the timing difference |
| B (head-on) | validation-b | cycle count labelled reliable; no note that the subject is uncertain |
| C (leaves the frame) | validation-c | tracking "good", 100 % valid (no value was reported) |
| the two earlier reference uploads | test1, test2 | none found: the reference poses of those clips recalculate to the same values (the mirrored 720p file's own pose was not kept and not recalculated) |

Recommended, not built: on the result page's folded "Stroke data and tracking quality", one
line when `engine_version` is below 0.2.0 ("Analysed with an earlier version of the
measurement rules"), and the existing re-analyse action for whoever wants the new rules
applied (that is a new paid execution and model call, the swimmer's choice). No migration.

## 9. Tests

- Synthetic (`tests/test_reliability.py`, 14 tests; `tests/test_cycle_robustness.py`, 3
  added in 9L): the half cycle, normal alternation, the other arm hidden or unsure, one and
  two cycles, enough cycles, the swimmer at the picture's edge (most of the clip, part of
  it, one cycle), a change of person with and without a second person detected, and the
  five advice rules.
- Saved-pose recalculation: sections 1 to 6.
- Whole suite: 797 passed with the emulators up (29 emulator tests; one of them failed once
  in the first seconds after the emulators started and passed on both reruns), ruff clean;
  frontend `tsc`, ESLint, 68 unit tests, build, 8 browser journeys.
- The synthetic fixture was changed: a simulated swimmer that travels further than the
  picture is wide now gets a wider picture, since "past the edge" has a meaning now.

## 10. Still open

Limb swaps on low-contrast clothing; choosing the right swimmer among several; slow motion
timed as real; everything about accuracy in the supported setting. What that needs is in
`docs/STUDENT_TESTING.md`, section 9: a consenting swimmer, pool, underwater side view,
whole body inside the picture, normal speed, enough light, six or more cycles, nobody else
in the picture, and a hand count beside it.
