// What the visual stage shows for which choice (app/lib/stageTopics.ts). Hand-written
// documents; no model output, no video. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

import { parseAdvice } from "../app/lib/advice.ts";
import { parseAdviceFrames, parseProblemFrames } from "../app/lib/problemFrames.ts";
import {
  LABEL_TEXT,
  buildTopics,
  coachCopy,
  currentTopic,
  defaultTopicId,
  evidenceNote,
  plainSentences,
  stageNote,
  tabNames,
  topicIdForSuggestion,
} from "../app/lib/stageTopics.ts";
import type { FeedbackItem } from "../app/lib/feedback.ts";

const priority = (id = "fb.priority.issue.timing.uneven_rhythm"): FeedbackItem => ({
  id,
  category: "priority",
  personal: true,
  title: "Stroke rhythm varies",
  text: "Your cycle time varied.",
  reworded: false,
  whyItMayMatter: "",
  evidence: [],
  claimIds: [],
  goalKeys: [],
  confidence: "measured",
  limitations: [],
  monitor: "",
  rank: 1,
  factors: [],
});
const arrow = { joint: "right wrist", to: [0.45, 0.7], label_at: [0.4, 0.5], label: "Cycle 2: 1.27 s" };
const frame = (itemId: string, n: number, verified = true) => ({
  item_id: itemId,
  t_s: n,
  frame_index: n * 25,
  cycle_index: n,
  image: `analysis/u/v/a/frames/x/${itemId}-${n}.jpg`,
  width: 1280,
  height: 720,
  arrows: [arrow],
  skeleton: {
    side: "right",
    joints: [
      { name: "shoulder", at: [0.55, 0.4], verified: true },
      { name: "wrist", at: [0.45, 0.7], verified },
    ],
    segments: ["shoulder-wrist"],
  },
});
const suggestion = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: `Suggestion ${id}`,
  category: "timing",
  noticed: "Noticed.",
  why_it_may_matter: "",
  try_this: "Try.",
  ...extra,
});
const advice = (suggestions: unknown[], source = "ai") =>
  parseAdvice({ advice_version: "1.0", source, suggestions });
const adviceFrames = (groups: unknown[]) => parseAdviceFrames({ kind: "advice", suggestions: groups });
const problemFrames = (ids: string[]) =>
  parseProblemFrames({ feedback_id: "f", frames: ids.map((id, n) => frame(id, n + 1)) });

test("each topic only ever has its own frames and its own kind", () => {
  const p = priority();
  const topics = buildTopics(
    [p],
    problemFrames([p.id, p.id]),
    advice([suggestion("s1"), suggestion("s2", { tentative: true })]),
    adviceFrames([
      { suggestion_id: "s1", shows: "The reach.", frames: [frame("s1", 3), frame("s1", 4)] },
      { suggestion_id: "s2", frames: [], empty_reason: "no_frame_rule" },
    ]),
  );
  assert.deepEqual(
    topics.map((t) => [t.kind, t.label, t.frames.length]),
    [
      ["measured", "measured", 2],
      ["ai", "ai", 2],
      ["ai", "tentative", 0],
    ],
  );
  assert.ok(topics[0].frames.every((f) => f.itemId === p.id));
  assert.ok(topics[1].frames.every((f) => f.itemId === "s1"));
  assert.equal(topics[1].shows, "The reach.");
  assert.equal(topics[2].note, "This suggestion is about something a single frame can't show");
  assert.equal(topics[0].suggestion, null);
  assert.equal(topics[1].priority, null);
  // choosing a suggestion shows the suggestion's frames, not the priority's
  const chosen = currentTopic(topics, topicIdForSuggestion("s1"));
  assert.deepEqual(
    chosen?.frames.map((f) => f.t),
    [3, 4],
  );
});

test("the stage opens on a measured priority with frames, else on frames, else on the first", () => {
  const p = priority();
  const s = advice([suggestion("s1")]);
  const withAi = adviceFrames([{ suggestion_id: "s1", frames: [frame("s1", 1)] }]);
  const both = buildTopics([p], problemFrames([p.id]), s, withAi);
  assert.equal(defaultTopicId(both), `p:${p.id}`);
  // the priority has no frame it can trust: the suggestion that has frames is shown first
  const aiOnly = buildTopics([p], problemFrames([]), s, withAi);
  assert.equal(defaultTopicId(aiOnly), "s:s1");
  // no measured priority at all, AI suggestions with frames: those frames, not an empty stage
  const noPriority = buildTopics([], null, s, withAi);
  assert.equal(currentTopic(noPriority, null)?.id, "s:s1");
  assert.equal(stageNote(noPriority, currentTopic(noPriority, null)), "");
  // nothing has frames: the first topic, with its reason
  const none = buildTopics([], null, s, adviceFrames([{ suggestion_id: "s1", frames: [] }]));
  assert.equal(currentTopic(none, null)?.note, "Not enough clear frames to show this suggestion");
  // a choice that no longer exists falls back instead of showing nothing
  assert.equal(currentTopic(both, "s:gone")?.id, `p:${p.id}`);
});

test("with neither a priority nor a suggestion the stage keeps its plain no-issue note", () => {
  for (const a of [null, advice([]), advice([suggestion("s1")], "deterministic")]) {
    const topics = buildTopics([], null, a, null);
    assert.deepEqual(topics, []);
    assert.equal(currentTopic(topics, null), null);
    assert.equal(stageNote(topics, null), "No measured issue to mark on the video");
  }
});

test("suggestions without stored frames stay readable and say so", () => {
  const topics = buildTopics([], null, advice([suggestion("s1")]), null); // older analysis
  assert.equal(topics.length, 1);
  assert.equal(topics[0].frames.length, 0);
  assert.equal(topics[0].note, "No frames were saved for this suggestion");
  assert.equal(topics[0].suggestion?.noticed, "Noticed.");
  assert.equal(evidenceNote(topics[0]), "");
});

test("evidence labels are kept apart and an exploratory suggestion is never upgraded", () => {
  const topics = buildTopics(
    [priority()],
    problemFrames([priority().id]),
    advice([
      suggestion("s1"),
      suggestion("s2", { tentative: true }),
      suggestion("s3", { tentative: true, evidence_basis: "exploratory" }),
    ]),
    adviceFrames([
      { suggestion_id: "s1", frames: [frame("s1", 1, false)] }, // an unverified joint
      { suggestion_id: "s2", frames: [frame("s2", 1)] },
      { suggestion_id: "s3", evidence: "tracked", frames: [frame("s3", 1)] },
    ]),
  );
  assert.deepEqual(
    topics.map((t) => LABEL_TEXT[t.label]),
    ["Measured", "AI suggestion", "AI suggestion · tentative", "AI suggestion · exploratory"],
  );
  assert.deepEqual(
    topics.map((t) => t.evidence),
    ["tracked", "estimated", "tracked", "exploratory"],
  );
  assert.match(evidenceNote(topics[1]), /estimate, not verified/);
  assert.match(evidenceNote(topics[3]), /not a verified measurement/);
  assert.equal(evidenceNote(topics[0]), "Joints placed from this frame's own pose");
});

test("the words for a topic are the stored ones, with the numbers a swimmer needs to see", () => {
  const noticed =
    "Two consecutive cycles took 1.02 and 1.07 s, then the next two both took 1.18 s. You already repeat a beat; it shifted between these pairs.";
  assert.equal(plainSentences(noticed), "You already repeat a beat; it shifted between these pairs.");
  assert.equal(plainSentences("It took 1.2 s. Then 1.4 s."), "");
  const comparison = {
    feature: "front_phase_s",
    label: "Reach to catch",
    unit: "s",
    kind: "elapsed",
    values: [
      { cycle: 1, value: 0.33, flagged: false },
      { cycle: 2, value: 0.38, flagged: false },
      { cycle: 3, value: 0.83, flagged: true },
    ],
    typical: 0.38,
    flagged_cycle: 3,
    flagged_value: 0.83,
    difference: 0.45,
    caveats: ["The stroke cycle right after this one was not followed clearly."],
    summary: "In 2 of the 3 measured stroke cycles the left arm took 0.33 s to 0.38 s.",
  };
  const [ai, tentative, compared] = buildTopics(
    [],
    null,
    advice([
      suggestion("s1", {
        noticed,
        try_this: "Use each hand entry as a beat.",
        drill_name: "Even-effort repeats",
        drill_how: "Swim easy repeats.",
        why_it_may_matter: "Spacing is worth practising.",
        check_next_time: "Compare neighbouring cycles.",
      }),
      suggestion("s2", { try_this: "", tentative: true, tentative_reasons: ["Only 3 cycles."] }),
      suggestion("s3", {
        tentative: true,
        tentative_reasons: [
          "Only 3 cycles.",
          "The value that stands out (cycle 3) may come from the tracking and not from your movement: The stroke cycle right after this one was not followed clearly.",
        ],
        comparison,
      }),
    ]),
    null,
  );
  const copy = coachCopy(ai);
  assert.equal(copy.lead, "Use each hand entry as a beat.");
  assert.equal(copy.saw, noticed); // the whole stored sentence, numbers included
  assert.equal(copy.means, "Spacing is worth practising.");
  assert.equal(copy.comparison, null); // an earlier record: nothing is worked out here
  assert.deepEqual(copy.caveats, []);
  assert.deepEqual(copy.drill, { name: "Even-effort repeats", how: "Swim easy repeats." });
  assert.deepEqual(copy.more, [{ label: "Check next time", text: "Compare neighbouring cycles." }]);
  // no instruction stored: nothing is made up for it
  const t = coachCopy(tentative);
  assert.equal(t.lead, "");
  assert.equal(t.saw, "Noticed.");
  assert.equal(t.drill, null);
  assert.deepEqual(t.more, [{ label: "Why it is tentative", text: "Only 3 cycles." }]);
  // a stored comparison: its values, its typical value and the reasons to doubt it
  const c = coachCopy(compared);
  assert.equal(c.comparison?.typical, 0.38);
  assert.equal(c.comparison?.flaggedCycle, 3);
  assert.equal(c.comparison?.difference, 0.45);
  assert.deepEqual(c.comparison?.values.map((v) => v.flagged), [false, false, true]);
  assert.deepEqual(c.caveats, ["The stroke cycle right after this one was not followed clearly."]);
  // the caveat is on the card, so it is not said again among the reasons
  assert.deepEqual(c.more, [{ label: "Why it is tentative", text: "Only 3 cycles." }]);
  // a measured priority has no instruction of its own
  const [measured] = buildTopics([priority()], null, null, null);
  assert.deepEqual(coachCopy(measured), {
    lead: "Your cycle time varied.",
    saw: "",
    means: "",
    comparison: null,
    caveats: [],
    drill: null,
    more: [],
  });
});

test("topics get short names, numbered when two share one", () => {
  const p = priority();
  const topics = buildTopics(
    [p],
    null,
    advice([suggestion("s1"), suggestion("s2"), suggestion("s3", { category: "legs" })]),
    null,
  );
  assert.deepEqual(Object.values(tabNames(topics)), [
    "Stroke rhythm varies",
    "Rhythm and timing 1",
    "Rhythm and timing 2",
    "Legs and kick",
  ]);
});
