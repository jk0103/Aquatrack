// The 9T documents (analysis 1.3, advice 1.5, frames 1.3) read by the result page's parsers:
// the seven example documents the backend branch ships (docs/analysis-9t/fixtures, built by
// the backend's own code from synthetic swimmers and hand-written model answers: test data,
// never a real swim), plus the formatting and the four-area view. Run: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parseAdvice } from "../app/lib/advice.ts";
import { parseAnalysisV1 } from "../app/lib/analysisV1.ts";
import { DOMAINS, METRIC_DOMAIN, domainViews } from "../app/lib/domains.ts";
import { formatDifference, formatValue } from "../app/lib/measureFormat.ts";
import { parseAdviceFrames } from "../app/lib/problemFrames.ts";
import { buildTopics, hasRecommendation } from "../app/lib/stageTopics.ts";

const DIR = new URL("../../docs/analysis-9t/fixtures/", import.meta.url);
const load = (name: string) => JSON.parse(readFileSync(new URL(name, DIR), "utf8"));
const NAMES = [
  "01_zero_findings.json",
  "02_one_finding.json",
  "03_multiple_findings_across_domains.json",
  "04_multiple_observations_no_recommendations.json",
  "05_missing_evidence_frames.json",
  "06_unavailable_measurements.json",
  "07_older_versions.json",
];
const topicsOf = (name: string) => {
  const d = load(name);
  const advice = parseAdvice(d.advice);
  const frames = d.frames ? parseAdviceFrames(d.frames) : null;
  return { d, advice, frames, topics: buildTopics([], null, advice, frames) };
};

test("values are written as the backend writes them", () => {
  assert.equal(formatValue(24, "deg"), "24.0°");
  assert.equal(formatValue(24.04, "°"), "24.0°");
  assert.equal(formatValue(-0.04, "deg"), "0.0°");
  assert.equal(formatValue(0.826, "s"), "0.83 s");
  assert.equal(formatValue(24.13, "cycles/min"), "24.1 /min");
  assert.equal(formatValue(4, "cycles"), "4");
  assert.equal(formatDifference(0.45, "s"), "+0.45 s");
  assert.ok(formatDifference(-3.2, "deg").endsWith("3.2°"));
  assert.ok(!formatDifference(-3.2, "deg").startsWith("+"));
});

test("twelve measurements in four areas, each in exactly one", () => {
  const keys = DOMAINS.flatMap((d) => d.metricKeys);
  assert.equal(DOMAINS.length, 4);
  assert.equal(keys.length, 12);
  assert.equal(new Set(keys).size, 12);
  assert.equal(METRIC_DOMAIN.leg_line_angle, "kick_leg_position");
  // The kick area holds only the leg line: no kick measurement is made up.
  assert.deepEqual(DOMAINS.find((d) => d.id === "kick_leg_position")!.metricKeys, [
    "leg_line_angle",
  ]);
});

test("every example document loads, and its findings come out in the stored order", () => {
  for (const name of NAMES) {
    const { d, advice, topics } = topicsOf(name);
    assert.ok(advice, name);
    const stored = (d.advice.findings ?? []) as { id: string }[];
    if (stored.length) {
      assert.deepEqual(advice!.findings.map((f) => f.id), stored.map((f) => f.id), name);
      assert.deepEqual(topics.map((t) => t.findingId), stored.map((f) => f.id), name);
    }
    assert.equal(
      topics.length,
      (d.advice.suggestions ?? []).length + (d.advice.noted ?? []).length,
      name,
    );
  }
});

test("several findings across areas: recommendations and observations stay apart", () => {
  const { topics } = topicsOf("03_multiple_findings_across_domains.json");
  assert.equal(topics.filter((t) => t.kind === "ai").length, 2);
  assert.equal(topics.filter((t) => t.kind === "noted").length, 1);
  assert.ok(new Set(topics.map((t) => t.domain)).size > 1);
  assert.ok(topics.every((t) => t.domain && DOMAINS.some((d) => d.id === t.domain)));
  assert.ok(hasRecommendation(topics));
});

test("observations only: several cards, nothing counted as a recommendation", () => {
  const { topics } = topicsOf("04_multiple_observations_no_recommendations.json");
  assert.equal(topics.length, 3);
  assert.ok(topics.every((t) => t.kind === "noted"));
  assert.ok(!hasRecommendation(topics));
});

test("frames belong to their own finding, and a finding without frames says so", () => {
  const full = topicsOf("04_multiple_observations_no_recommendations.json");
  const groups = (full.d.frames.suggestions ?? full.d.frames.groups ?? []) as {
    suggestion_id: string;
    frames: unknown[];
  }[];
  for (const t of full.topics) {
    const g = groups.find((x) => `n:${x.suggestion_id}` === t.id || x.suggestion_id === t.findingId);
    if (g) assert.equal(t.frames.length, g.frames.length, t.id);
  }
  const missing = topicsOf("05_missing_evidence_frames.json");
  const bare = missing.topics.filter((t) => t.frames.length === 0);
  assert.ok(bare.length > 0);
  assert.ok(bare.every((t) => t.note.length > 0));
});

test("an analysis always shows four areas and twelve rows, also when little was measured", () => {
  for (const name of NAMES) {
    const raw = load(name).analysis;
    const analysis = parseAnalysisV1(raw);
    if (!analysis) continue; // an excerpt the page would not accept is covered in the browser
    const views = domainViews(analysis);
    assert.equal(views.length, 4, name);
    assert.equal(views.reduce((n, v) => n + v.metrics.length, 0), 12, name);
  }
});
