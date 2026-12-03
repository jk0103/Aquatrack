// Phase 10G: times, pace, distance per stroke and what a progress group may show. Hand-made
// records; nothing here is a real swimmer's data. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  availableMetrics,
  changeText,
  dayLabels,
  checkSwim,
  distancePerStroke,
  formatPace,
  formatTime,
  pacePer100,
  parsePerformance,
  parseSwimLog,
  parseTime,
  PURPOSE_LABEL,
  purposeOf,
} from "../app/lib/swimLog.ts";

test("common time formats become seconds; anything else is refused", () => {
  assert.equal(parseTime("31.80"), 31.8);
  assert.equal(parseTime("1:05.20"), 65.2);
  assert.equal(parseTime("2:15.00"), 135);
  assert.equal(parseTime("1:02:03.5"), 3723.5);
  for (const bad of ["", "abc", "0", "-5", "1:75.00", "48,20", "1:05.201", "::"]) assert.equal(parseTime(bad), null, bad);
});

test("50 m in 48.20 s is a pace of 1:36.4 per 100 m", () => {
  assert.equal(pacePer100(50, 48.2), 96.4);
  assert.equal(formatPace(96.4), "1:36.4");
  assert.equal(formatTime(48.2), "48.20 s");
  assert.equal(formatTime(65.2), "1:05.20");
});

test("distance and time are both required and must fit together", () => {
  assert.deepEqual(checkSwim("50", "48.20"), { ok: true, value: { distanceM: 50, timeS: 48.2, strokeCount: null } });
  assert.equal(checkSwim("", "48.20").ok, false);
  assert.equal(checkSwim("50", "").ok, false);
  assert.equal(checkSwim("0", "48.20").ok, false);
  assert.equal(checkSwim("50", "5.00").ok, false); // 10 s per 100 m
  assert.equal(checkSwim("50", "48.20", "2.5").ok, false);
  assert.deepEqual(checkSwim("150 m", "2:30.00", "120"), {
    ok: true,
    value: { distanceM: 150, timeS: 150, strokeCount: 120 },
  });
});

test("distance per stroke needs a counted stroke total", () => {
  assert.equal(distancePerStroke(50, 44), 1.14);
  assert.equal(distancePerStroke(50, null), null);
});

test("a stored log is read; one without a distance and time is not", () => {
  const log = parseSwimLog("x", { id: "x", date: "2026-11-20", distance_m: 50, time_s: 48.2 })!;
  assert.equal(log.pace, 96.4);
  assert.equal(log.strokeCount, null);
  assert.equal(parseSwimLog("y", { distance_m: 50 }), null);
});

const record = (over: Record<string, unknown>) => ({
  id: "r",
  source: "log",
  date: "2026-11-20",
  time_s: 48.2,
  pace: 96.4,
  stroke_count: null,
  distance_per_stroke: null,
  rhythm: null,
  label: "",
  ...over,
});

test("a group shows pace, and only the other measures some swim actually has", () => {
  const [onlyPace] = parsePerformance({ groups: [{ key: "a", label: "50 m · Freestyle", records: [record({})] }] })!.groups;
  assert.deepEqual(availableMetrics(onlyPace), ["pace"]);
  const [more] = parsePerformance({
    groups: [
      {
        key: "b",
        label: "50 m · Freestyle",
        records: [record({ distance_per_stroke: 1.14, stroke_count: 44 }), record({ source: "video", rhythm: 9.1 })],
      },
    ],
  })!.groups;
  assert.deepEqual(availableMetrics(more), ["pace", "dps", "rhythm"]);
});

test("phase 10J: a video without a swim time stays in its group with no pace, and incomplete swims say what is missing", () => {
  const view = parsePerformance({
    groups: [{ key: "50|Freestyle|sprint", label: "50 m · Freestyle · Sprint", records: [record({ source: "video", time_s: null, pace: null })] }],
    incomplete: [{ ...record({ id: "old", source: "video", time_s: null, pace: null }), distance_m: null, purpose: "", stroke: "Freestyle", missing: ["Swim distance not recorded", "Purpose not specified"] }],
  })!;
  assert.equal(view.groups.length, 1);
  assert.equal(view.groups[0].records[0].pace, null); // no time entered: no pace made up
  assert.deepEqual(view.incomplete[0].missing, ["Swim distance not recorded", "Purpose not specified"]);
  assert.equal(view.incomplete[0].distanceM, null); // never the clip's distance
  // a pace without a time is not read
  assert.equal(parsePerformance({ groups: [{ key: "k", label: "l", records: [record({ time_s: null })] }] })!.groups[0].records[0].pace, null);
});

test("phase 10J: the purpose is required and only the three are accepted", () => {
  assert.equal(purposeOf("sprint"), "sprint");
  assert.equal(purposeOf("technique"), "technique");
  for (const bad of ["", null, undefined, "Sprint", "race"]) assert.equal(purposeOf(bad), null);
  assert.equal(PURPOSE_LABEL.technique, "Technique practice");
});

test("a change is described in neutral words", () => {
  assert.equal(changeText("pace", 96.4, 94.0), "2.4 s faster per 100 m than your first");
  assert.equal(changeText("pace", 94.0, 96.4), "2.4 s slower per 100 m than your first");
  assert.equal(changeText("pace", 96.4, 96.45), "About the same as your first");
  assert.equal(changeText("dps", 1.1, 1.2), "0.10 m higher than your first");
});

test("two swims on one day stay apart on the axis, in the order they were added", () => {
  assert.deepEqual(dayLabels(["2026-12-01", "2026-12-02", "2026-12-02"]), ["Dec 1", "Dec 2 #1", "Dec 2 #2"]);
  assert.deepEqual(dayLabels(["2026-12-01", "2026-12-02"]), ["Dec 1", "Dec 2"]);
});
