// What the visual stage of a result can show: one "topic" per measured priority and per AI
// coaching suggestion, each with the frames the backend stored for it. The two kinds are
// never merged: a topic keeps its kind and its evidence labels, and a suggestion never
// becomes a finding by having frames.
//
// Pure: no Firebase, no React. Tested in tests/stageTopics.test.ts.

import { categoryLabel, type Advice, type AdviceSuggestion } from "./advice.ts";
import type { FeedbackItem } from "./feedback.ts";
import type {
  AdviceFrames,
  FrameEvidence,
  ProblemFrame,
  ProblemFrames,
} from "./problemFrames.ts";

export type TopicKind = "measured" | "ai";
// How a topic is labelled. "measured": found by the measurement rules. The other three are
// AI suggestions: plain, resting on few cycles or frame-limited timing ("tentative"), or on
// joint positions that are not a verified measurement ("exploratory").
export type TopicLabel = "measured" | "ai" | "tentative" | "exploratory";

export type StageTopic = {
  id: string; // unique on the page: "p:<feedback item id>" or "s:<suggestion id>"
  kind: TopicKind;
  label: TopicLabel;
  title: string;
  frames: ProblemFrame[];
  // How far the drawn joints can be relied on (AI topics; measured frames are tracked).
  evidence: FrameEvidence;
  shows: string; // what the frames show, in one sentence ("" when unknown)
  // Why there are no frames, in words for the stage ("" when there are frames).
  note: string;
  suggestion: AdviceSuggestion | null;
  priority: FeedbackItem | null;
};

export const topicIdForSuggestion = (id: string): string => `s:${id}`;
export const topicIdForPriority = (id: string): string => `p:${id}`;

const NO_FRAME_NOTE = {
  no_frame_rule: "This suggestion is about something a single frame can't show",
  no_cycles: "No stroke cycle was measured to take a frame from",
  no_trusted_frame: "Not enough clear frames to show this suggestion",
} as const;

export function suggestionLabel(s: AdviceSuggestion): TopicLabel {
  if (s.evidenceBasis === "exploratory") return "exploratory";
  return s.tentative ? "tentative" : "ai";
}

export function buildTopics(
  priorities: FeedbackItem[],
  problemFrames: ProblemFrames | null | undefined,
  advice: Advice | null,
  adviceFrames: AdviceFrames | null | undefined,
): StageTopic[] {
  const topics: StageTopic[] = priorities.map((p) => {
    const frames = (problemFrames?.frames ?? []).filter((f) => f.itemId === p.id);
    return {
      id: topicIdForPriority(p.id),
      kind: "measured",
      label: "measured",
      title: p.title,
      frames,
      evidence: "tracked",
      shows: "",
      note: frames.length ? "" : "Not enough clear frames to show this",
      suggestion: null,
      priority: p,
    };
  });
  for (const s of advice?.suggestions ?? []) {
    const group = adviceFrames?.suggestions.find((g) => g.suggestionId === s.id);
    const frames = group?.frames ?? [];
    const label = suggestionLabel(s);
    topics.push({
      id: topicIdForSuggestion(s.id),
      kind: "ai",
      label,
      title: s.title,
      frames,
      // An exploratory suggestion stays exploratory whatever its frames were filed as.
      evidence: label === "exploratory" ? "exploratory" : (group?.evidence ?? "tracked"),
      shows: frames.length ? (group?.shows ?? "") : "",
      note: frames.length
        ? ""
        : group
          ? NO_FRAME_NOTE[group.emptyReason || "no_trusted_frame"]
          : "No frames were saved for this suggestion",
      suggestion: s,
      priority: null,
    });
  }
  return topics;
}

// The topic shown when the page opens, or when the chosen one is gone: a measured priority
// that has frames, else the first topic that has frames, else the first topic.
export function defaultTopicId(topics: StageTopic[]): string | null {
  const withFrames = topics.filter((t) => t.frames.length > 0);
  return (
    withFrames.find((t) => t.kind === "measured")?.id ?? withFrames[0]?.id ?? topics[0]?.id ?? null
  );
}

export function currentTopic(topics: StageTopic[], chosen: string | null): StageTopic | null {
  return (
    topics.find((t) => t.id === chosen) ?? topics.find((t) => t.id === defaultTopicId(topics)) ?? null
  );
}

export const LABEL_TEXT: Record<TopicLabel, string> = {
  measured: "Measured",
  ai: "AI suggestion",
  tentative: "AI suggestion · tentative",
  exploratory: "AI suggestion · exploratory",
};

// One line under the stage on how far the drawn joints can be relied on.
export function evidenceNote(topic: StageTopic): string {
  if (!topic.frames.length) return "";
  if (topic.evidence === "exploratory")
    return "Leg positions are the pose model's drawing, not a verified measurement";
  if (topic.evidence === "estimated")
    return "Hollow joints are the pose model's estimate, not verified by the analysis";
  return topic.frames.some((f) => f.skeleton)
    ? "Joints placed from this frame's own pose"
    : "Arrows placed from this frame's pose";
}

// The stage's note when it has no frame to show.
export function stageNote(topics: StageTopic[], topic: StageTopic | null): string {
  if (topic) return topic.note;
  return topics.length ? "" : "No measured issue to mark on the video";
}

// What a label means, in one short sentence: shown on demand next to the label instead of
// a paragraph of explanation on the page.
export const LABEL_HELP: Record<TopicLabel, string> = {
  measured: "Found by AquaTrack's measurements of this video.",
  ai: "Suggested by an AI model from this video's measurements. No coach watched this swim.",
  tentative: "An AI suggestion that rests on only a few strokes. Treat it as a first idea.",
  exploratory:
    "An AI suggestion based on leg positions AquaTrack can't measure reliably yet. Something to look at, not a finding.",
};

// Short names for the topics (the names of the Previous / Next buttons): the area a suggestion is about, or a measured
// priority's own title. Two topics with the same name are numbered.
export function tabNames(topics: StageTopic[]): Record<string, string> {
  const base = topics.map((t) => (t.suggestion ? categoryLabel(t.suggestion.category) : t.title));
  const names: Record<string, string> = {};
  topics.forEach((t, i) => {
    const same = base.filter((b) => b === base[i]).length;
    const nth = base.slice(0, i + 1).filter((b) => b === base[i]).length;
    names[t.id] = same > 1 ? `${base[i]} ${nth}` : base[i];
  });
  return names;
}

// The sentences of a text that carry no number: what a swimmer can read without knowing
// what the measurements mean. The sentences are kept word for word; "" when every sentence
// has a number in it (the full text stays available in the details).
export function plainSentences(text: string): string {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z("“])/)
    .filter((s) => s.trim() && !/\d/.test(s))
    .join(" ")
    .trim();
}

export type CoachCopy = {
  // The one thing to do (an AI suggestion) or what was found (a measured priority).
  lead: string;
  saw: string; // one plain observation; "" when the lead already is it or there is none
  drill: { name: string; how: string } | null;
  // The rest, for whoever wants it: the numbers, the reasons, what to check next time.
  more: { label: string; text: string }[];
};

// The words for a topic, shortest first. Nothing is written here: every sentence is the
// stored advice's or the stored feedback's own. A measured priority has no instruction of
// its own, so none is made up for it.
export function coachCopy(topic: StageTopic): CoachCopy {
  const more: CoachCopy["more"] = [];
  const add = (label: string, text: string) => {
    if (text.trim()) more.push({ label, text });
  };
  const s = topic.suggestion;
  if (s) {
    const plain = plainSentences(s.noticed);
    const lead = s.tryThis || plain || s.noticed;
    const saw = s.tryThis ? plain : "";
    if (s.noticed !== lead && s.noticed !== saw) add("What was measured", s.noticed);
    add("Why it matters", s.whyItMayMatter);
    add("Check next time", s.checkNextTime);
    if (s.tentative) add("Why it is tentative", s.tentativeReasons.join(" "));
    return {
      lead,
      saw,
      drill: s.drillName || s.drillHow ? { name: s.drillName, how: s.drillHow } : null,
      more,
    };
  }
  const p = topic.priority;
  if (!p) return { lead: "", saw: "", drill: null, more };
  const lead = plainSentences(p.text) || p.text;
  if (p.text !== lead) add("What was measured", p.text);
  add("Why it matters", p.whyItMayMatter);
  add("Check next time", p.monitor);
  return { lead, saw: "", drill: null, more };
}
