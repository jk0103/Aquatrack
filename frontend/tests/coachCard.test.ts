// Phase 10E: what a coaching card leads with, and Previous / Next. Hand-written records in the
// stored shape (nothing here came from a model). Run: npm test
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { parseAdvice } from "../app/lib/advice.ts";
import {
  cardCopy,
  cueOf,
  findingSequence,
  measurementNotes,
  observedOf,
  recommendations,
  startFrame,
  stepTopic,
  withoutFrameIds,
} from "../app/lib/coachCard.ts";
import { parseAdviceFrames } from "../app/lib/problemFrames.ts";
import { buildTopics, coachCopy, defaultTopicId } from "../app/lib/stageTopics.ts";

const doc = JSON.parse(
  readFileSync(new URL("../../docs/analysis-9y/fixtures/visual_findings.json", import.meta.url), "utf8"),
);

test("frame ids are taken out of a sentence, nothing else", () => {
  assert.equal(
    withoutFrameIds("In F08–F10 and F23–F25, the elbow opens as the hand passes under the shoulder."),
    "The elbow opens as the hand passes under the shoulder.",
  );
  assert.equal(
    withoutFrameIds("In cycle 3 the left hand is forward at F17 and still extended through F22 before turning down at F23."),
    "In cycle 3 the left hand is forward and still extended before turning down.",
  );
  assert.equal(
    withoutFrameIds("At the reaches in F07, F17 and F32, the trunk slopes down toward the hips."),
    "At the reaches, the trunk slopes down toward the hips.",
  );
  assert.equal(withoutFrameIds("The legs sit low (F12, F14) through the stroke."), "The legs sit low through the stroke.");
});

test("the observation and the cue are whole stored sentences, never cut", () => {
  const noticed =
    "In F08–F10, the elbow has some bend at the catch, opens under the shoulder, then bends again. " +
    "The tracking shows 176.8 degrees in cycle 1 and 171.9 degrees in cycle 3.";
  assert.equal(observedOf(noticed), "The elbow has some bend at the catch, opens under the shoulder, then bends again.");
  const tryThis =
    "Keep the long reach, then let the elbow bend as the hand starts to press back. " +
    "Do not force a sharp bend. Think of pressing water toward your feet rather than pulling down, and keep the feeling relaxed throughout the stroke.";
  assert.equal(cueOf(tryThis), "Keep the long reach, then let the elbow bend as the hand starts to press back. Do not force a sharp bend.");
  // every sentence shown ends where the stored one does
  for (const out of [observedOf(noticed), cueOf(tryThis)]) assert.match(out, /[.!?]$/);
});

const comparison = (flagged: number | null) => ({
  feature: "front_phase_s",
  metric_key: "",
  label: "Reach to catch",
  unit: "s",
  kind: "elapsed",
  values: [
    { cycle: 1, value: 0.33, flagged: false },
    { cycle: 2, value: 0.38, flagged: false },
    { cycle: 3, value: 0.83, flagged: flagged === 3 },
  ],
  typical: 0.38,
  flagged_cycle: flagged,
  flagged_value: flagged === null ? null : 0.83,
  difference: flagged === null ? null : 0.45,
  summary: "Cycle 3 took longer.",
  caveats: [],
});

function suggestion(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    title: "One left reach appears to last longer before the catch",
    category: "timing",
    domain: "stroke_rhythm",
    noticed:
      "In cycle 3 the left hand is forward at F17 and still extended through F22 before turning down at F23. " +
      "The marked reach-to-catch interval was 0.83 s, versus 0.33 s in cycle 1 and 0.38 s in cycle 2.",
    why_it_may_matter: "A longer pause at the front may break the rhythm.",
    try_this: "Keep the full reach, then flow smoothly into the catch without rushing the pull.",
    drill_id: "",
    drill_name: "Catch-up",
    drill_how: "Swim easy catch-up for four lengths, noticing when each pull starts.",
    check_next_time: "Compare reach times.",
    confidence: "medium",
    cycles_supporting: 3,
    evidence_refs: ["motion.comparisons_over_trusted_cycles.front_phase_s"],
    times_s: [],
    tentative: true,
    tentative_reasons: ["Based on few cycles."],
    evidence_basis: "measured",
    comparison: comparison(3),
    metric_keys: [],
    metric_status: {},
    evidence_source: "both",
    body_part: "left hand",
    visual_frames: ["F17", "F22", "F23"],
    visual_confidence: "tentative",
    pattern: "between_cycles",
    agreement: "agrees",
    limitations: ["The far arm is hidden."],
    claim_cycles: [3],
    measurement_links: [{ key: "front_phase_s", relation: "direct", why: "" }],
    comparison_role: "primary",
    focus_cycles: [3],
    assessment: {
      visibility: "partial",
      visual_strength: "moderate",
      measurement: "direct_limited",
      interpretation: "possible",
      doubts: ["One cycle only."],
      note: "Possible reading: check it on your next video.",
    },
    ...over,
  };
}

function adviceDoc(suggestions: unknown[], noted: unknown[] = []) {
  return parseAdvice({
    advice_version: "1.8",
    source: "ai",
    suggestions,
    noted,
    findings: [
      ...suggestions.map((s) => ({ id: (s as { id: string }).id, kind: "recommendation" })),
      ...noted.map((n) => ({ id: (n as { id: string }).id, kind: "observation" })),
    ],
  })!;
}

test("an earlier record's card leads with short stored sentences, one uncertainty word, the number that matters", () => {
  const [topic] = buildTopics([], null, adviceDoc([suggestion("s1")]), null);
  const card = cardCopy(topic);
  assert.equal(card.area, "Stroke Rhythm & Consistency");
  assert.equal(card.headline, "One left reach appears to last longer before the catch");
  assert.equal(card.observed, "In cycle 3 the left hand is forward and still extended before turning down.");
  assert.equal(card.cue, "Keep the full reach, then flow smoothly into the catch without rushing the pull.");
  assert.equal(card.caution, "A possible reading: confirm it on your next video.");
  assert.equal(card.cueLabel, "Try this");
  assert.deepEqual(card.numbers?.items, [
    { label: "Typical", value: "0.38 s" },
    { label: "Cycle 3", value: "0.83 s" },
  ]);
  assert.equal(card.written, false);
  // much shorter than everything the old card showed at once
  const old = coachCopy(topic);
  const oldText = [old.saw, old.means, old.caveats.join(" "), old.lead, old.drill?.how ?? ""].join(" ");
  const main = [card.headline, card.observed, card.cue].join(" ");
  assert.ok(main.split(/\s+/).length <= 80, main);
  assert.ok(main.length < oldText.length * 0.7);
  assert.ok(!/F\d{2}/.test(main));
});

test("advice 1.10's own short texts lead when they are there", () => {
  const s = suggestion("s1", {
    headline: "Your third left reach may pause longer before the catch",
    observed: "The hand stays out front a little longer on that stroke.",
    cue: "Keep the full reach, then flow into the catch.",
  });
  const [topic] = buildTopics([], null, adviceDoc([s]), null);
  const card = cardCopy(topic);
  assert.equal(card.headline, "Your third left reach may pause longer before the catch");
  assert.equal(card.observed, "The hand stays out front a little longer on that stroke.");
  assert.equal(card.cue, "Keep the full reach, then flow into the catch.");
  assert.equal(card.written, true);
});

test("no number leads a card when it is context, about other cycles, or from a limited measurement", () => {
  for (const over of [
    { comparison_role: "supplementary" },
    { focus_cycles: [1] },
    { comparison: { ...comparison(3), metric_key: "elbow_angle_min" }, metric_status: { elbow_angle_min: "limited" } },
    { comparison: comparison(null) },
  ]) {
    const [topic] = buildTopics([], null, adviceDoc([suggestion("s1", over)]), null);
    assert.equal(cardCopy(topic).numbers, null, JSON.stringify(over));
  }
});

test("measured differences come after the recommendations in one sequence", () => {
  const note = {
    id: "n1",
    title: "One pull was shallower than the others",
    domain: "arm_technique",
    metric_key: "pull_depth",
    could_mean: "It may be one stroke.",
    conclusion: "No technique change is recommended from this measurement alone.",
    comparison: comparison(3),
  };
  const topics = buildTopics([], null, adviceDoc([suggestion("s1"), suggestion("s2", { domain: "arm_technique", title: "Arm" })], [note]), null);
  assert.deepEqual(recommendations(topics).map((t) => t.id), ["s:s1", "s:s2"]);
  assert.deepEqual(measurementNotes(topics).map((t) => t.id), ["n:n1"]);
  assert.equal(defaultTopicId(topics), "s:s1");
  // Phase 10F: with nothing recommended, the first measured difference opens
  const onlyNote = buildTopics([], null, adviceDoc([], [note]), null);
  assert.equal(defaultTopicId(onlyNote), "n:n1");
  // the note keeps its numbers and its stored conclusion
  assert.ok(cardCopy(measurementNotes(topics)[0]).numbers);
  assert.equal(coachCopy(measurementNotes(topics)[0]).verdict, note.conclusion);
});

test("Previous and Next move between recommendations only, and stop at the ends", () => {
  const topics = buildTopics(
    [],
    null,
    adviceDoc(["s1", "s2", "s3"].map((id) => suggestion(id, { title: id, domain: ["stroke_rhythm", "arm_technique", "body_position"][Number(id[1]) - 1] }))),
    null,
  );
  assert.equal(stepTopic(topics, "s:s1", 1), "s:s2");
  assert.equal(stepTopic(topics, "s:s2", 1), "s:s3");
  assert.equal(stepTopic(topics, "s:s3", 1), null);
  assert.equal(stepTopic(topics, "s:s2", -1), "s:s1");
  assert.equal(stepTopic(topics, "s:s1", -1), null);
});

test("Previous and Next go on from the recommendations to the measured differences", () => {
  const note = {
    id: "n1",
    title: "One left-arm pull depth was measured smaller than the others",
    domain: "arm_technique",
    metric_key: "pull_depth",
    could_mean: "It is a difference between your own stroke cycles, in one cycle. Tracking uncertainty means it is not confirmed that you moved differently.",
    conclusion: "No technique change is recommended from this measurement alone.",
    comparison: { ...comparison(3), metric_key: "pull_depth", caveats: ["The cycle before was not followed clearly."] },
  };
  const topics = buildTopics([], null, adviceDoc([suggestion("s1"), suggestion("s2")], [note]), null);
  assert.deepEqual(findingSequence(topics).map((t) => t.id), ["s:s1", "s:s2", "n:n1"]);
  assert.equal(stepTopic(topics, "s:s2", 1), "n:n1");
  assert.equal(stepTopic(topics, "n:n1", -1), "s:s2");
  assert.equal(stepTopic(topics, "n:n1", 1), null);
  // the observation's card: no instruction, something to look for, one caution, no fault
  const card = cardCopy(topics[2]);
  assert.equal(card.cueLabel, "Look for");
  assert.match(card.cue, /^In stroke 3, watch how deep the hand goes below the shoulder/);
  assert.match(card.caution ?? "", /check the frames before changing anything/);
  assert.ok(!/\b(fault|wrong|should)\b/i.test(`${card.headline} ${card.cue} ${card.caution}`));
  assert.ok(card.numbers);
});

test("a topic opens on its first frame with something drawn on it", () => {
  const advice = parseAdvice(doc.advice)!;
  const frames = parseAdviceFrames(doc.frames)!;
  const topics = buildTopics([], null, advice, frames);
  for (const t of topics) {
    const i = startFrame(t);
    assert.ok(i >= 0 && i < Math.max(t.frames.length, 1));
    if (t.frames.some((f) => f.skeleton && f.skeleton.joints.length >= 2))
      assert.ok(t.frames[i].skeleton && t.frames[i].skeleton!.joints.length >= 2);
  }
  assert.equal(startFrame(null), 0);
});
