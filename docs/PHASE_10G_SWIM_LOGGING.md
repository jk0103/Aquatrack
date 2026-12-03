# Phase 10G: swim logging, performance progress and one history (2026-12-02)

Local only: no build, no deployment, no model call, no analysis run on anything but the public
test clip's saved pose data (a development fixture), no stored record migrated.

## 1. Add a swim

`/analyze` keeps its address and is now "Add a swim" (navigation: "Add a swim", "Add" on a phone)
with two tabs, one form at a time (`?mode=log` opens the second):

- **Analyze video**: as before, plus the completed swim's distance and time, required
  (`components/analyze/SwimFields.tsx`: 25 / 50 / 100 / 200 / 400 m or another number of meters;
  a time like 31.80 or 1:05.20). The hint says it is the whole swim, not the clip's length.
  Date, purpose, pool length, the distance shown in the clip, total strokes and notes are under
  "More details". The old optional "Your time for that distance" is replaced by the required time.
- **Log swim** (`components/analyze/LogSwimForm.tsx`): distance and time; "More details" holds
  date, stroke, purpose, pool length, total strokes and notes. "Save swim" writes one record
  and shows it (distance, time, pace) with links to the record and to Progress.

Stroke count: every arm pull counts as one stroke (left and right each), for the whole swim.

## 2. Data

- Logged swim: `swim_logs/{id}`, written only by the backend (`POST/PUT/DELETE /swims`,
  `GET /swims/{id}`; `src/aquatrack/performance.py`), owner read in the Firestore rules, clients
  can't write. Fields: `id`, `uid`, `kind: "swim_log"`, `version`, `date`, `distance_m`,
  `time_s`, `pace_s_per_100m`, `stroke`, `purpose`, `pool_length`, `stroke_count`, `notes`,
  `created_at`, `updated_at`. No file, no video record, no job. Deleted with the account.
- Video: `swimDistanceM`, `swimTimeS`, optional `strokeCount` on the video document, required on
  every new upload by the Firestore rules (`validSwim`: 10 to 10,000 m, 40 s to 15 min per
  100 m, whole stroke count) and read by the backend (`VideoRecord.performance`). The clip's
  `durationSeconds` stays apart and is never used as a swim time.
- Limits, both sides: distance 10 to 10,000 m; pace 40 s to 15 min per 100 m; time up to 6 h;
  stroke count 1 to 20,000; a time that can't be read is refused, never guessed.

## 3. History

Videos and logged swims in one list, by the day of the swim. A logged swim is a light-blue card
with the distance on a lane tile and "Swim Record · No Video"; it opens `/history/swim/{id}`
(distance, time, pace, date and the details given; edit; delete with confirmation; no player,
no frames, no coaching). Filters: the analysis states and "No video". "Compare two" lists videos
only. A video's card and its session details show the entered swim (time, pace) first.

## 4. Progress

`GET /performance` (`jobs.performance_for`) returns every swim with a distance and a time,
logged or uploaded, grouped by the swim:

- **Same stroke, distance and purpose** (sprint / endurance / technique / not given), and the
  **same pool length where the swims name different ones** (a swim with no pool given joins the
  one pool the others name, and stays apart when they name several). No camera rule: a logged
  swim has no camera. Distances are never converted into each other.
- **Pace** = time × 100 / distance, for every swim, shown as m:ss.s per 100 m.
- **Distance per stroke** = distance / stroke count, only for swims with a counted total.
- **Rhythm** (rhythm variation) only for videos where it passed its checks in the technique
  comparison; within a group, only those in one technique series (camera, clip, effort rules
  unchanged; others counted as "filmed differently"). Never for a logged swim.

The page (`components/progress/PerformanceProgress.tsx`) shows one group, named in one line
("50 m · Freestyle · 25 m pool") with one "Change" control listing the other groups; metric
tabs only when a second measure exists; the latest value, a neutral first-to-latest sentence
("2.4 s faster per 100 m than your first", "About the same as your first") and the chart. One
swim: no line, a short note. No swims: one line and "Log a swim". The technique measurements of
Phase 10F follow under "Technique from your videos", unchanged.

## 5. Earlier records

Read as before. A video uploaded before 10G has no swim entry and is not in pace: its clip
distance and optional time were not asked for as one completed swim, so nothing is inferred.
No record is migrated.

## 6. Tested

- pytest `tests/test_performance.py` (41: time formats, refusals, pace 1:36.4, distance per
  stroke, the API with a runner that fails on any job, owner only, edit and delete, grouping by
  purpose, distance and pool, rhythm only from videos in one series, account deletion) and the
  emulator rules tests (`validSwim` on uploads, `swim_logs` read only and private).
- npm test `tests/swimLog.test.ts`.
- Browser `e2e/swims_10g.spec.ts` (a fresh emulator account): both tabs, required fields and
  refusals, a 50 m / 48.20 s log showing 1:36.4, no video or job created, unauthenticated reads
  refused, the public clip uploaded with 50 m / 47.00 s (stored as entered, not the clip length)
  and analysed by the existing pipeline, mixed History, filter, record page after reload, edit,
  delete, Progress with two logs and the video on one line, sprint and 400 m apart, pace only,
  distance per stroke, 390 and 1440 px without sideways scroll.

## 7. Not verified

A real new upload online (nothing deployed; the deployed rules and API don't have this yet);
rhythm on a pace line with more than one analysed video (the local account has one); yards
(25 yd pools are a pool length only; distances are entered in meters).

## Phase 10J

Progress grouping is now swim distance + stroke + purpose only (no pool split, no effort,
camera or first-session rule for groups; the compare page keeps its own rules), and the purpose
is required on new swims: `docs/PHASE_10J_PROGRESS_GROUPS.md`.
