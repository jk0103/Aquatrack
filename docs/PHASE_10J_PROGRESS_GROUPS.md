# Phase 10J: Progress groups by swim distance, stroke and purpose (2026-12-03)

Owner's decision: Progress groups the swimmer's swims by the three values they enter, and by
nothing else: **swim distance + stroke + purpose**. The purpose is required on every new swim.

## 1. The group

- Key: `performance.group_key(distance, stroke, purpose)`, `"<distance>|<Stroke>|<purpose>"`,
  normalised (50, 50.0, "50", "50 m" give `50`; stroke by name in any case; purpose sprint /
  endurance / technique). Name: `group_name`, "50 m · Freestyle · Sprint" (purpose shown as
  Sprint / Endurance / Technique practice).
- The same key groups both Progress sections: pace and the swim records (`GET /performance`,
  `performance.build`) and the technique trends (`GET /progress`, `comparison.build_progress`).
- Read from the video record's own entries (`swimDistanceM`, `stroke`, `swimType`) and from the
  logged swim's fields, as the swimmer last gave them. Never from "Distance shown in the clip"
  (`SessionInfo.distance`), the clip's length, a model or the stored analysis. Stored analyses
  are not rewritten; their `SessionInfo` keeps its original meaning.
- Not a group factor any more: the swim time, the stroke rate (the 20% "effort" rule), the
  filming angle, the pool length, the tracking grade, the analysis version, the analysis date or
  compatibility with a group's first session. Gone: names like "24/min" or "group 2", the
  pool split, and the rhythm "most common technique series" filter.
- A swim missing one of the three is in no group. It is listed with what is missing ("Swim
  distance not recorded", "Purpose not specified", "Stroke not recorded"), never guessed (no
  purpose from the video or the stroke rate, no clip distance as the swim distance).

## 2. Inside a group (measurements keep their own checks)

Grouping and the per-measurement comparison are separate. Within a group:

- A value that passed its checks is a point of the line (`points`).
- A limited value is a reference point (`reference_points`, with its stored reason): drawn as a
  hollow diamond, never in the line, the change or a statistic. A picture measurement taken
  while the camera view changed is a reference point too.
- Unavailable, NaN and infinite values are no point; nothing is filled in or set to 0.
- Values that cannot be compared are never joined: `segment` (another definition of the
  measurement, see `DEFINED_SINCE`; and for the picture measurements body line, legs and head,
  another filming angle). The change is computed only within the latest segment
  (`comparison._one`, which does not apply the effort rule), and the metric says why in
  `notes`.
- A swim whose tracking was insufficient stays listed in its group and adds no value.
- The arm measurements stay context only and are not drawn (unchanged).

Unchanged on purpose in 10J: the compare page (`comparison.compare`, `session_reasons`, including the
effort rule; since Phase 10K the compare page uses the same groups, `compare_in_group`,
`docs/PHASE_10K_RESULT_PROGRESS_COMPARE.md`, and `compare` stays for the checkpoint follow-up), interpretation (`interpretation.compatibility` for findings across swims) and the
training planner. Their rules were not relaxed.

## 3. Purpose required

- Upload and Log swim: Stroke and Purpose sit with the swim distance and time
  (`StrokePurposeFields`); Purpose starts at "Select a purpose" and must be chosen. "Not
  specified" is gone from new entries.
- Backend: `performance.clean_log` requires stroke and purpose (new logs and edits).
- Firestore rules: a new video must have `swimType` in sprint / endurance / technique. Earlier
  documents stay readable; clients still cannot update videos, and the backend's writes (job
  state, results) are not subject to the rules.

## 4. Completing earlier records

- Videos: "Swims that need details" on Progress; `PUT /videos/{id}/swim` (owner only; only
  `distance_m`, `purpose` and an optional `time`; writes `swimDistanceM`, `swimType`,
  `swimTimeS`, `swimDetailsUpdatedAt`). No job, no analysis, no model.
- Logged swims: their Edit form, which now requires the stroke and the purpose.
- Pace only with a distance and a time both entered; an earlier upload completed without a time
  has its group but no pace.

## 5. One swim, limited, missing

The same layout from one swim on (`TrendSection`, `PerformanceProgress`): group name,
measurement cards, the chart with one point ("Measured once"), the chosen swim and Open result,
the swims table, and the chosen swim's whole stored measurement set with reasons in a fold. With
no value at all, the chart area says so and the swims stay listed.

## 6. Checks

Backend: `tests/test_performance.py`, `tests/test_history.py` (groups, 24/30/40 per minute in one
group, another angle not joined, reference points, NaN, missing entries, owner-only details).
Rules: `tests/test_emulator_rules.py` (purpose required on create), restricted rules regenerated
and tested. Frontend: `tests/swimLog.test.ts`, `tests/history.test.ts`. Browser (emulator,
saved pose data, not inference): `e2e/swims_10g.spec.ts`, `e2e/progress_10j.spec.ts`.

## 7. Release (2026-12-03 UTC)

Order kept compatible with what was live: API first (new fields and endpoint only), then the web
app (sends the purpose, which the old rules allowed), then the rules (require it on create). The
worker was not rebuilt or touched (image `cpu-10i` stays; it writes with the Admin SDK, outside
the rules); the queue showed nothing queued or analysing at the time.

| | |
|---|---|
| API | `aquatrack-pf3ienwut`, source `0bd1cd0` (staged `src` identical to the repository) |
| Web | `aquatrack-am9sbr85t`, source `0bd1cd0` |
| Firestore rules | ruleset `f386fe64-0920-499e-b2b9-e8749819c90d`, released 07:05:22, identical to `firebase/firestore.rules` at `0bd1cd0`. A first attempt at 07:04:26 (`9255e860…`) republished the unchanged previous rules from a stale clone in Cloud Shell; `release_10g.sh rules` now always clones fresh. The previous rules are kept in Cloud Shell `~/rules_before_10g.txt`. |

Read-only production check (QA account, nothing written): the pages load without errors at
1440 and 390 px; `/performance` reports grouping `distance-stroke-purpose` with one group
("50 m · Freestyle · Sprint") and four earlier records listed with what is missing; `/progress`
(1.1) lists the account's two analysed videos apart ("Purpose not specified", and for the
2026-11-30 one also "Swim distance not recorded"). Completing them is left to the swimmer.
