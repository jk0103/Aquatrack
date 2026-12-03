// Phase 10K: one Progress group holds every swim of its swim distance, stroke and purpose (the
// 10J key), from the two stored views. Hand-made data; nothing here is a real swimmer's.
import assert from "node:assert/strict";
import { test } from "node:test";

import type { ProgressSeries } from "../app/lib/history.ts";
import { buildGroups, DPS_KEY, firstAndLatest, PACE_KEY } from "../app/lib/progressGroups.ts";
import type { PerfGroup, PerfRecord } from "../app/lib/swimLog.ts";

const KEY = "50|Freestyle|sprint";
const rec = (over: Partial<PerfRecord>): PerfRecord => ({
  id: "r",
  source: "log",
  date: "2026-11-20",
  timeS: 48.2,
  pace: 96.4,
  strokeCount: null,
  distancePerStroke: null,
  rhythm: null,
  label: "",
  ...over,
});
const perf = (records: PerfRecord[], key = KEY): PerfGroup => ({
  key,
  label: "50 m · Freestyle · Sprint",
  stroke: "Freestyle",
  distanceM: 50,
  purpose: "sprint",
  poolLength: "",
  latest: records[records.length - 1]?.date ?? "",
  records,
});
const series = (videoIds: string[], extra: Partial<ProgressSeries> = {}): ProgressSeries => ({
  key: KEY,
  label: "50 m · Freestyle · Sprint",
  stroke: "Freestyle",
  camera: "Underwater",
  distance: "50 m",
  swimType: "sprint",
  sessions: videoIds.map((id, i) => ({
    videoId: id,
    recordedAt: `2026-11-2${i}T10:00:00+00:00`,
    stroke: "Freestyle",
    camera: "Underwater",
    distance: "",
    poolLength: "",
    schemaVersion: "1.4",
    trackingGrade: "good",
    viewStatus: "",
    strokeRate: null,
    swimDistanceM: 50,
    swimType: "sprint",
    groupLabel: "50 m · Freestyle · Sprint",
    missing: [],
  })),
  metrics: [
    {
      metricKey: "rhythm_variation",
      label: "Rhythm variation",
      unit: "%",
      points: videoIds.map((id) => ({ videoId: id, recordedAt: "", value: 3, cycles: 6, status: "reliable" as const, reason: "", segment: "" })),
      referencePoints: [],
      notes: [],
      overall: null,
    },
  ],
  ...extra,
});

test("a group with logged swims only has its rows and pace, and no technique", () => {
  const [g] = buildGroups([], [perf([rec({ id: "a" }), rec({ id: "b", date: "2026-11-22", timeS: 47.6, pace: 95.2 })])]);
  assert.deepEqual(g.rows.map((r) => r.rowId), ["log:a", "log:b"]);
  assert.equal(g.rows.every((r) => !r.analysed), true);
  assert.deepEqual(g.metrics.map((m) => m.metricKey), [PACE_KEY]);
  assert.deepEqual(firstAndLatest(g.metrics[0]), { first: 96.4, latest: 95.2, count: 2 });
  assert.equal(g.series, null);
});

test("a video in both views is one row; an analysed video the swims list lacks is still a row", () => {
  const groups = buildGroups(
    [series(["v1", "v2"])],
    [perf([rec({ id: "l1", date: "2026-11-19" }), rec({ id: "v1", source: "video", date: "2026-11-20", label: "a.mp4", timeS: null, pace: null })])],
  );
  const g = groups[0];
  assert.equal(groups.length, 1);
  assert.deepEqual(g.rows.map((r) => r.rowId), ["log:l1", "v1", "v2"]);
  assert.deepEqual(g.rows.map((r) => r.analysed), [false, true, true]);
  // a video without a swim time keeps its technique values and has no pace (never 0)
  assert.equal(g.rows[1].pace, null);
  assert.deepEqual(g.metrics.find((m) => m.metricKey === PACE_KEY)!.points.map((p) => p.videoId), ["log:l1"]);
  assert.deepEqual(g.metrics.map((m) => m.metricKey), [PACE_KEY, "rhythm_variation"]);
});

test("same-day swims keep the order they were added in and read #1, #2", () => {
  const [g] = buildGroups([], [perf([rec({ id: "x", date: "2026-12-02" }), rec({ id: "y", date: "2026-12-02", pace: 95 })])]);
  assert.deepEqual(g.rows.map((r) => r.label), ["Dec 2 #1", "Dec 2 #2"]);
});

test("distance per stroke only from a stroke count entered for that swim; the rest of the groups stay apart", () => {
  const groups = buildGroups(
    [],
    [
      perf([rec({ id: "a", strokeCount: 44, distancePerStroke: 1.14 }), rec({ id: "b" })]),
      perf([rec({ id: "c" })], "50|Freestyle|endurance"),
    ],
  );
  assert.equal(groups.length, 2);
  const dps = groups[0].metrics.find((m) => m.metricKey === DPS_KEY)!;
  assert.deepEqual(dps.points.map((p) => [p.videoId, p.value]), [["log:a", 1.14]]);
  // a logged swim never gets a technique value
  assert.equal(groups[0].metrics.some((m) => !["pace", DPS_KEY].includes(m.metricKey)), false);
});
