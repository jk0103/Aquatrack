// Advice 1.7 on the result page's parsers: findings that rest on what was seen in frames of
// the video, on what was measured, or on both. The document is the backend's own example
// (docs/analysis-9y/fixtures: a synthetic swimmer, drawn placeholder frames and a
// hand-written answer; nothing in it was seen by a model). Run: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parseAdvice } from "../app/lib/advice.ts";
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
  assert.equal(advice.version, "1.7");
  assert.ok(advice.framesShown > 0);
  assert.deepEqual(
    advice.suggestions.map((s) => s.evidenceSource),
    ["visual", "both", "visual", "visual", "measured"],
  );
  assert.equal(evidenceSourceText(by("Legs stay below").suggestion), "Seen in the video");
  assert.equal(evidenceSourceText(by("Head lifts").suggestion), "Seen in the video and measured");
  assert.equal(evidenceSourceText(by("One picture").suggestion), "Seen in the video · tentative");
  assert.equal(evidenceSourceText(by("Example rhythm").suggestion), "From the measurements");
  // a finding seen in the video is never worded as lacking measurement evidence
  for (const t of topics) assert.ok(!/no measurement evidence/i.test(JSON.stringify(coachCopy(t))));
});

test("a seen finding is shown with the frames it cites, as filmed, and says so", () => {
  const legs = by("Legs stay below");
  assert.equal(legs.evidence, "visual");
  assert.equal(legs.frames.length, 3);
  assert.ok(legs.frames.every((f) => f.plain && f.skeleton === null && f.arrows.length === 0));
  assert.ok(legs.frames.every((f) => f.focus && f.focus.length === 4 && f.measure === ""));
  assert.equal(evidenceNote(legs), "Your video as filmed: nothing is drawn on these frames");
  assert.equal(legs.note, "");
  // a measured finding keeps its drawn frames, and the two kinds are never mixed in a group
  const rhythm = by("Example rhythm");
  assert.ok(rhythm.frames.length > 0 && rhythm.frames.every((f) => !f.plain && f.arrows.length > 0));
  assert.notEqual(rhythm.evidence, "visual");
});

test("the doubts and limits of what was seen are on the card, not folded away", () => {
  const one = coachCopy(by("One picture"));
  assert.ok(one.caveats.some((c) => c.includes("one frame only")));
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
