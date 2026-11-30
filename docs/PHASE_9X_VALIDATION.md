# Phase 9X: the reference check corrected, and a real recommendation shown (2026-12-01)

In 9W the first real answer to the 9T prompt held one suggestion, and the checks refused it
for a reason that was wrong. This phase reproduced that refusal on the stored artifacts,
corrected the check without loosening it, rebuilt the worker once and ran one real analysis.
Paid operations: one Cloud Build, one Cloud Run execution, one model call. Times are UTC.

Result: on the corrected worker the model again proposed **one** suggestion, on stroke
rhythm, citing the same measurement; it **passed every check and is shown** on the deployed
page with its numbers and frames, beside two observations. Several recommendations on one
real swim have still not been seen: the model proposed one.

## 1. The defect

`analysis/advice.py`, `_ref_problem`: an evidence reference had to be a metric key or a path
under one of `PROFILE_ROOTS` (`motion`, `stroke_cycles`, `tracking_quality`, `clip`,
`session`). 9T added a section to the profile, `measurement_comparisons_by_cycle` (the
twelve measurements' values by cycle), and told the model in the prompt to take its values
from there. The section was never added to what a reference may point into, so a reference
written the way the prompt asks was refused as "not in the data". The local tests did not
meet it: their hand-written answers cite metric keys.

## 2. The 9W refusal, reproduced

The raw answer of 9W was **not stored**: only what passed, and for each refused piece its
first 120 characters and the reason. So the replay uses the exact profile and the stored
pieces, and for the suggestion its stored title and reference; its other sentences are
unknown and were replaced by neutral stand-ins marked as such. No model was called.

- The profile was rebuilt from the stored pose and the stored analysis document. Its digest
  is `2ff641e4e1baf8dc14c0812916f58dd877e58b9f2173e74e7a5ab82c1c137da8`, the
  `profile_sha256` of the 9W advice document: the same profile, to the byte.
- It holds `measurement_comparisons_by_cycle` for `body_line_angle`, `head_height`,
  `leg_line_angle`, `pull_depth`, `elbow_angle_min`, `catch_forearm_angle` and
  `cycle_duration` (cycles 1, 2, 3, 6, 7: 2.49, 2.31, 2.63, 2.62, 2.11 s; typical 2.56;
  cycle 7 stands out by -0.45).
- The deployed check (`advice.py` at `d1d7796`) on the three stored references returns the
  three stored reasons, word for word.
- The corrected check accepts all three. The whole answer through `check()`: deployed, 2
  observations, 1 consistent, 0 suggestions, 3 refused; corrected, 2 observations, 3
  consistent, 1 suggestion, 0 refused.
- Every check on the suggestion with the corrected code: no objection (reference, cycles
  named, cycles supporting, timing needs three reliable cycles and there are five, joints,
  duplicate measurement). **Not decidable from what was stored:** the checks on its own
  wording (numbers, safety, promises, ideal angles), since the wording is gone.
- Through the whole pipeline: advice 1.6 with one recommendation (stroke rhythm,
  `cycle_duration`, comparison computed by code) and the two observations; three frame
  groups of three frames; read by the deployed page's parsers as three findings in order.

The real answer of section 5 then settled the open part: the same suggestion, with its
wording, passed.

## 3. The correction (advice 1.6)

- `_canonical_ref`: `measurement_comparisons_by_cycle.<metric>[.<field>[<index>][.<part>]]`
  stands for the metric key in every check, when and only when it exists: the metric has a
  comparison in this profile, the field is one of that comparison's, the index is one of its
  values, the part is one of that value's. Anything else stays as written and is refused as
  not in the data. A measurement without values by cycle has nothing there to cite.
- A sentence may name only stroke cycles the profile has.
- A refused piece is stored as the model wrote it (`rejected[].piece`), never shown: the
  next refusal can be replayed in full.
- Summary: when a suggestion is refused, the model's summary is not stored. It was written
  for the whole answer, and which of its sentences still hold cannot be told reliably, so
  one or two sentences are written by code from the findings shown ("1 suggestion to try
  from this clip (…). 2 measured differences between your own stroke cycles are shown as
  observations (…)."; with no suggestion left, "No technique change is recommended from this
  clip." and the observations; with nothing shown, empty, and the page gives its own
  conclusion). With no refusal the model's summary is kept.
- Unchanged: numbers must be in the profile; an unavailable measurement cannot be evidence;
  a limited one makes the suggestion tentative; one suggestion per underlying measurement;
  an observation is dropped only when a kept suggestion shows the same measurement; no
  number of findings is fixed.

Tests added (`tests/test_analysis_9t.py`): a valid reference in three forms; no such metric,
no comparison for a measured metric, no such field, index out of range, no such part,
another section; a cycle that does not exist; a made-up number; an unavailable and a limited
measurement cited by path; six suggestions checked one by one (four kept in three areas, two
of them in one area on different measurements; one refused for its reference; one refused
as the same measurement cited the other way; an area name that is not one of the four
replaced by the cited measurement's); the summary with none, one of two, and all
suggestions refused.

## 4. Worker

| | |
|---|---|
| Source | `f376308` (`feature/aquatrack-production`) |
| Cloud Build | `d4e7247a-bc79-400f-9bb1-47db7401b8c0`, SUCCESS, 18:14:06 to 18:34:46 (20 min 40 s) |
| Image | `worker:cpu-9x`, `sha256:c8d2d4f8fdb1e51b045ed3af95819e145966752e04e8e5b1584924a740894364` |
| Job | `aquatrack-worker-cpu` at that digest; 4 vCPU, 16 GiB, CPU, 1 task, 0 retries, 5400 s, 180 s and 5400 frames: unchanged |
| Rollback | `cpu-9w` `sha256:0f1f811fc5c25b55eff52619bcdc3fc184b17b665caa9147874eb66e4f8d3d45` (also `cpu-9q`, `cpu-9o`, `cpu-9m`, `cpu-9g`, `cpu`) |

The API and the web app were not redeployed: they read advice 1.6 as they are
(`aquatrack-dei7t2hhv`, `aquatrack-dpe0vt8lz`, from `d1d7796`). Models and measurement code
are those of `cpu-9w`.

## 5. The run

The same pool clip as 9W (sha256 `bb6d1744…f45e25d`, 26.5 s, underwater side view): no other
recording in the supported setting is available.

| | |
|---|---|
| Video / analysis / advice | `vZM2DJ7ELGg1eHAeTbhM` / `20261130T184022-01` / `925a89303775ad888eca` (a new record; the 9W one is untouched) |
| Execution | `aquatrack-worker-cpu-4dkxs`, digest `c8d2d4f8…4364` (read from the execution), 0 retries, 18:43:01 to 18:58:06, exit 0 |
| Inference and measurement | 11 min 45 s (18:44:54 to 18:56:39) |
| Model call | one `POST …/v1/responses`, 200, at 18:57:52: 17,947 input and 2,541 output tokens (1,031 reasoning) |
| Versions stored | analysis 1.3, engine 0.4.0, advice **1.6**, prompt `2026.11-5`, frames 1.3 |

The four areas and the twelve measurements are those of 9W, value for value (24.1 /min,
2.49 s, 9.1%, 2.0°, -0.03, 0.77, 119.8°, 30.5°, 0.14, -10.8°; cycle count and cycle time
change not measurable): the same file through the same measurement code.

Model's suggestions: **1 proposed, 1 accepted, 0 refused.** Nothing else was refused either.

- `s1`, recommendation, Stroke Rhythm & Consistency, `cycle_duration` (reliable): "The left
  arm returned to mid-pull sooner in cycles 2 and 7". Cycles 2 and 7 took 2.31 s and 2.11 s
  against 2.49, 2.63 and 2.62 s; cycle 7 is 0.45 s shorter than the typical 2.56 s. Marked
  tentative by code (the swimmer was not followed cleanly through the clip). Cue: use the
  left upper arm passing under the shoulder as a beat, without adding a glide. Drill:
  even-effort repeats. Its text says the measurements do not identify a part of the pull
  that needs changing.
- `n1`, observation, Arm Technique: reach to catch 0.83 s in cycle 3 against 0.38 s.
- `n2`, observation, Arm Technique, `pull_depth` (limited): 0.53 in cycle 6 against 0.78.

Both observations are the 9W ones, unchanged; neither is about the suggestion's measurement,
so neither was dropped. The model's statements about the head and the legs, refused in 9W,
are stored as "consistent" this time. Summary stored: the model's own (nothing was refused);
it speaks of the spacing between left pulls, which is the suggestion shown.

Frames: nine pictures, three per finding, each group with its finding's id, kind, area and
metric key (`s1-718`, `s1-1315`, `s1-1323`; `n1-850`, `n1-957`, `n1-1007`; `n2-718`,
`n2-1014`, `n2-1323`).

## 6. The deployed page

Recorded on the open page, never reloaded: the result at 18:56:40 with the coaching being
prepared, the three cards at 18:57:53. No page error, no console error.

- Overview: 24.1 /min; 10 of 12; tracking limited, 76%; 3 findings, "1 recommendation · 2
  observations".
- The recommendation's card: "AI recommendation", "AI suggestion · tentative", its area, the
  stored sentences, the values by cycle with cycle 7 marked, what to try, the drill. The two
  observation cards are named "Movement observation" and end without an instruction.
- Opening each card put its own three frames on the stage; the three sets differ.
- Stroke Rhythm & Consistency links to the recommendation; Arm Technique to the two
  observations. Four areas, twelve rows.
- 1440 and 390 px, light and dark; no horizontal overflow at 390.
- Earlier results on the deployed page: the 9W one (2 cards, their frames) and the 9Q one
  (no card), both with four areas and twelve rows.

Pictures and stored documents: `docs/private/validation/myswim1_9x/` (ignored by git).

## 7. What is and is not established

- Established on real data: a reference written as the prompt asks is accepted; a real
  suggestion reaches the page with its comparison, its frames and its drill; observations
  and a recommendation stand side by side as three findings.
- Not established: several recommendations in one real answer (the model proposed one, both
  times); a real answer with a piece refused under 1.6 (the summary replacement and the
  stored `piece` have only run in tests); anything about the accuracy of the measurements
  beyond the stroke timing's agreement with a hand count (9O).
- The same clip and swimmer as before. The suggestion is the model's reading of five cycle
  times; it is not a validated finding.

## 8. Open points

- **The recommendation's frames show something else than its numbers.** `s1` is about cycle
  times (cycles 2 and 7), and its frames show the catch-to-mid-pull interval in cycles 1 and
  6: the frame rules have none for a whole cycle's duration and took the suggestion's second
  reference. The card says what the frames show, so nothing is mislabelled, but the cycles
  that stand out are not pictured (cycle 7 has no followed pull). A frame rule for cycle
  duration, or no frames for such a finding, is a decision for a later phase.
- A 403 in the console when the 9Q result is opened (not with the 9W or 9X results). The
  page works. Not diagnosed: probably a read of a document that was never stored for that
  earlier result, which the rules answer with "denied" rather than "not found".
- `stage_review`, `coach_shots`, `observation_shots`, `states` specs: still not run, their
  seeding is gone.
- The angle beside the elbow on a frame is the elbow's own picture angle; it is not a
  duplicate of the callout. No change.

## 9. Tests and cost

`uv run pytest` 846 passed (emulators running, nothing skipped); `ruff check`,
`ruff format --check` clean; `tsc` clean; `npm test` 77 passed. The frontend was not changed.

Cost, estimated from list prices, not read from the billing pages: Cloud Build 20.7
build-minutes; one Cloud Run execution of 15 min at 4 vCPU and 16 GiB, on the order of
0.1 USD; one model call of 17,947 input and 2,541 output tokens, price not looked up.
