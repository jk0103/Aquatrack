// Advice 1.7 on the result page's parsers: findings that rest on what was seen in frames of
// the video, on what was measured, or on both. The document is the backend's own example
// (docs/analysis-9y/fixtures: a synthetic swimmer, drawn placeholder frames and a
// hand-written answer; nothing in it was seen by a model). Run: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { namedCycles, namedFrames, parseAdvice, placeComparison } from "../app/lib/advice.ts";
import { parseAdviceFrames } from "../app/lib/problemFrames.ts";
import {
  buildTopics,
  coachCopy,
  evidenceNote,
  evidenceSourceText,
  hasRecommendation,
} from "../app/lib/stageTopics.ts";

const doc = JSON.parse(
  readFileSync(new URL("../../docs/analysis-9y/fixtures/visual_findings.json", import.meta.url), "utf8"),
);
const advice = parseAdvice(doc.advice)!;
const frames = parseAdviceFrames(doc.frames)!;
const topics = buildTopics([], null, advice, frames);
const by = (title: string) => topics.find((t) => t.title.startsWith(title))!;

test("the evidence source of every finding is read and named apart", () => {
  assert.equal(advice.version, "1.10");
  assert.ok(advice.framesShown > 0);
  assert.deepEqual(
    advice.suggestions.map((s) => s.evidenceSource),
    ["visual", "both", "visual", "visual", "measured"],
  );
  // 1.8: a shape judged from pictures is a possible reading, however well it is shown
  assert.equal(evidenceSourceText(by("Legs stay below").suggestion), "Seen in the video · tentative");
  assert.equal(
    evidenceSourceText(by("Head lifts").suggestion),
    "Seen in the video (tentative) and measured",
  );
  assert.equal(evidenceSourceText(by("One picture").suggestion), "Seen in the video · tentative");
  assert.equal(evidenceSourceText(by("Example rhythm").suggestion), "From the measurements");
  // a finding seen in the video is never worded as lacking measurement evidence
  for (const t of topics) assert.ok(!/no measurement evidence/i.test(JSON.stringify(coachCopy(t))));
});

test("a seen finding is shown on the frames it cites, marked, and says who placed the marks", () => {
  const legs = by("Legs stay below");
  assert.equal(legs.evidence, "visual");
  assert.equal(legs.frames.length, 3);
  // frames 1.5: the pose model's points and a callout, no arrow and no value
  assert.ok(legs.frames.every((f) => !f.plain && f.skeleton?.source === "pose_estimator"));
  assert.ok(legs.frames.every((f) => f.arrows.length === 0 && f.callout !== null));
  assert.ok(legs.frames.every((f) => f.focus && f.focus.length === 4 && f.measure === ""));
  assert.equal(evidenceNote(legs), "Body points placed by the pose model on this frame");
  assert.equal(legs.note, "");
  // a measured finding keeps its drawn frames, and the two kinds are never mixed in a group
  const rhythm = by("Example rhythm");
  assert.ok(rhythm.frames.length > 0 && rhythm.frames.every((f) => !f.plain && f.arrows.length > 0));
  assert.notEqual(rhythm.evidence, "visual");
});

test("the doubts and limits of what was seen are on the card, not folded away", () => {
  const one = coachCopy(by("One picture"));
  // 1.8: why it is uncertain sits with the reading (shown in short, opened on demand)
  assert.ok(one.assessment?.doubts.some((c) => c.includes("one frame only")));
  assert.ok(!one.caveats.some((c) => c.includes("one frame only")));
  assert.ok(!one.more.some((m) => m.label === "Why it is tentative"));
  const head = coachCopy(by("Head lifts"));
  assert.ok(head.caveats.some((c) => c.includes("partly behind the arm")));
  assert.ok(head.lead.length > 0 && head.saw.length > 0);
});

test("the areas the model reviewed are kept as descriptions, by technique domain", () => {
  assert.equal(advice.areaReview.length, 5);
  const head = advice.areaReview.find((a) => a.area === "head_position")!;
  assert.equal(head.domain, "body_position");
  assert.equal(head.visibility, "partial");
  assert.equal(advice.areaReview.find((a) => a.area === "stroke_rhythm")!.visibility, "not_visible");
  assert.equal(topics.length, advice.findings.length);
  assert.ok(hasRecommendation(topics));
});

test("earlier documents have no visual fields and read as measured", () => {
  const old = parseAdvice({
    advice_version: "1.6",
    source: "ai",
    suggestions: [{ id: "s1", title: "A", category: "timing", noticed: "n", why_it_may_matter: "w", try_this: "t" }],
  })!;
  assert.equal(old.framesShown, 0);
  assert.deepEqual(old.areaReview, []);
  assert.equal(old.suggestions[0].evidenceSource, "measured");
  assert.deepEqual(old.suggestions[0].visualFrames, []);
  // a frame without arrows is still refused unless it is marked plain
  const none = parseAdviceFrames({
    frames_version: "1.3",
    kind: "advice",
    suggestions: [{ suggestion_id: "s1", frames: [{ item_id: "s1", t_s: 1, image: "a.jpg", arrows: [] }] }],
  })!;
  assert.equal(none.suggestions[0].frames.length, 0);
});

// ---------- advice 1.8: what is shown with a claim relates to the claim ----------


test("the certainty of every seen finding is read in four parts, and a shape is only possible", () => {
  for (const s of advice.suggestions.filter((x) => x.evidenceSource !== "measured")) {
    assert.ok(s.assessment, s.title);
    assert.ok(["clear", "partial", "not_visible", "unknown"].includes(s.assessment!.visibility));
    assert.ok(s.assessment!.note.length > 0);
  }
  // legs below the trunk line: well shown, a shape from pictures: a possible reading
  const legs = by("Legs stay below").suggestion!;
  assert.equal(legs.assessment!.visualStrength, "strong");
  assert.equal(legs.assessment!.interpretation, "possible");
  const copy = coachCopy(by("Legs stay below"));
  assert.equal(copy.assessment?.interpretation, "possible");
  assert.ok(copy.assessment?.doubts.some((c) => c.includes("side-on underwater view")));
});

test("frame ranges and cycles named in a sentence are read as the claim's own", () => {
  assert.deepEqual(namedFrames("In F08–F10 and F23-F25, and F33."), [
    "F08", "F09", "F10", "F23", "F24", "F25", "F33",
  ]);
  assert.deepEqual(namedCycles("0.33 s in cycle 1, 0.38 s in cycle 2 and 0.47 s in cycle 6."), [1, 2, 6]);
  assert.deepEqual(namedCycles("In cycles 2 and 7 it was 2.5 s"), [2, 7]);
});

// The 9Z arm finding as it was stored by advice 1.7 (hand-copied shape, values from that
// record): text about cycles 1 and 3, a comparison whose outlier is cycle 6.
const stored17 = {
  advice_version: "1.7",
  source: "ai",
  visual: {
    images: 4,
    frames: [
      { id: "F08", frame_index: 711, t_s: 11.86, cycle: 1 },
      { id: "F23", frame_index: 1007, t_s: 16.8, cycle: 3 },
      { id: "F33", frame_index: 1315, t_s: 21.94, cycle: 6 },
      { id: "F35", frame_index: 1339, t_s: 22.34, cycle: 6 },
    ],
  },
  suggestions: [
    {
      id: "s1",
      title: "Left arm is nearly straight as the hand passes under the shoulder",
      category: "arm_path",
      noticed: "In F08 and F23 the elbow opens. 176.8 degrees in cycle 1 and 171.94 degrees in cycle 3.",
      why_it_may_matter: "w",
      try_this: "t",
      evidence_source: "both",
      visual_frames: ["F08", "F23", "F33", "F35"],
      comparison: {
        feature: "elbow_angle_at_mid_pull_deg",
        label: "Elbow bend at mid-pull (2D)",
        unit: "deg",
        kind: "angle",
        values: [
          { cycle: 1, value: 176.8 },
          { cycle: 2, value: 171.84 },
          { cycle: 3, value: 171.94 },
          { cycle: 6, value: 179.01, flagged: true },
        ],
        typical: 171.94,
        flagged_cycle: 6,
        flagged_value: 179.01,
        difference: 7.07,
        caveats: ["The stroke cycle right before this one was not followed clearly."],
        summary: "In cycle 6 it was 179.0°.",
      },
    },
  ],
};

test("an earlier record's headline is the claim's cycles, not another cycle's outlier", () => {
  const old = parseAdvice(stored17)!;
  const [s] = old.suggestions;
  assert.deepEqual(s.claimCycles, [1, 3]);
  assert.equal(s.comparisonRole, "primary");
  assert.deepEqual(s.focusCycles, [1, 3]);
  const [topic] = buildTopics([], null, old, null);
  const copy = coachCopy(topic);
  // the outlier's caveat is not put on a card about other cycles
  assert.ok(!copy.caveats.some((c) => c.includes("right before this one")));
  assert.deepEqual(copy.focusCycles, [1, 3]);
});

test("a comparison about none of the claim's cycles is shown as context only", () => {
  const map = new Map<string, number | null>([["F08", 1]]);
  const old = parseAdvice(stored17)!;
  const moved = placeComparison(
    { ...old.suggestions[0], comparisonRole: "", noticed: "In F08 the elbow opens.", title: "Arm" },
    new Map([["F08", 9]]),
  );
  assert.equal(moved.comparisonRole, "supplementary");
  assert.deepEqual(moved.focusCycles, []);
  // a measured suggestion is never moved
  const measured = placeComparison({ ...old.suggestions[0], evidenceSource: "measured", comparisonRole: "" }, map);
  assert.equal(measured.comparisonRole, "");
});

test("a 1.8 record's stored placement and links are read as stored", () => {
  const doc = JSON.parse(JSON.stringify(stored17));
  doc.advice_version = "1.8";
  Object.assign(doc.suggestions[0], {
    claim_cycles: [1, 3],
    comparison_role: "supplementary",
    focus_cycles: [],
    measurement_links: [{ key: "leg_line_angle", relation: "context", why: "w" }],
    assessment: { visibility: "clear", visual_strength: "strong", measurement: "none", interpretation: "possible", doubts: ["d"], note: "n" },
  });
  const [s] = parseAdvice(doc)!.suggestions;
  assert.equal(s.comparisonRole, "supplementary");
  assert.deepEqual(s.measurementLinks, [{ key: "leg_line_angle", relation: "context", why: "w" }]);
  assert.equal(s.assessment?.interpretation, "possible");
  // an unknown interpretation is read as the careful one
  doc.suggestions[0].assessment.interpretation = "certain";
  assert.equal(parseAdvice(doc)!.suggestions[0].assessment?.interpretation, "possible");
});

