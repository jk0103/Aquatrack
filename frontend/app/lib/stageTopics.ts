// What the visual stage of a result can show: one "topic" per measured priority and per AI
// coaching suggestion, each with the frames the backend stored for it. The two kinds are
// never merged: a topic keeps its kind and its evidence labels, and a suggestion never
// becomes a finding by having frames.
//
// Pure: no Firebase, no React. Tested in tests/stageTopics.test.ts.

import {
  categoryLabel,
  type Advice,
  type AdviceAssessment,
  type AdviceComparison,
  type AdviceNoted,
  type AdviceSuggestion,
} from "./advice.ts";
import type { FeedbackItem } from "./feedback.ts";
import type {
  AdviceFrames,
  FrameEvidence,
  ProblemFrame,
  ProblemFrames,
} from "./problemFrames.ts";

// "noted": a measured difference between the swimmer's own stroke cycles, shown as an
// observation. Not a finding and not a recommendation.
export type TopicKind = "measured" | "ai" | "noted";
// How a topic is labelled. "measured": found by the measurement rules. The other three are
// AI suggestions: plain, resting on few cycles or frame-limited timing ("tentative"), or on
// joint positions that are not a verified measurement ("exploratory").
export type TopicLabel = "measured" | "ai" | "tentative" | "exploratory" | "noted";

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
  noted?: AdviceNoted | null;
  // The finding's id in the advice document ("s1", "n1"): also the id of its frame group.
  // Absent for a measured priority.
  findingId?: string;
  // The technique domain (lib/domains.ts) and the measurements it is about: "" / [] when the
  // record does not say (advice before 1.5, or a finding that belongs to no domain).
  domain?: string;
  metricKeys?: string[];
};

export const topicIdForSuggestion = (id: string): string => `s:${id}`;
export const topicIdForPriority = (id: string): string => `p:${id}`;
export const topicIdForNoted = (id: string): string => `n:${id}`;
// Is there anything to work on (a measured priority or a suggestion)? Observations alone
// leave the page's conclusion to the header: nothing is recommended.
export const hasRecommendation = (topics: StageTopic[]): boolean =>
  topics.some((t) => t.kind !== "noted");

const NO_FRAME_NOTE = {
  no_frame_rule: "This suggestion is about something a single frame can't show",
  no_cycles: "No stroke cycle was measured to take a frame from",
  no_trusted_frame: "Not enough clear frames to show this suggestion",
  images_missing: "The frames saved for this suggestion could not be loaded",
} as const;

const NO_FRAME_NOTE_OBSERVATION = {
  no_frame_rule: "This observation is about something a single frame can't show",
  no_cycles: "No stroke cycle was measured to take a frame from",
  no_trusted_frame: "Not enough clear frames to show this observation",
  images_missing: "The frames saved for this observation could not be loaded",
} as const;

// Where a suggestion's evidence comes from, in a few words (advice 1.7). What was seen and
// what was measured are named apart: a finding seen in the video is not "without
// measurement evidence", it has another kind of evidence. Confidence in what was seen is
// said here too; it is not a measurement's reliability.
export function evidenceSourceText(s: AdviceSuggestion | null): string {
  if (!s) return "";
  const unsure = s.visualConfidence === "tentative";
  if (s.evidenceSource === "visual")
    return unsure ? "Seen in the video · tentative" : "Seen in the video";
  if (s.evidenceSource === "both")
    return unsure ? "Seen in the video (tentative) and measured" : "Seen in the video and measured";
  return "From the measurements";
}

export const SOURCE_HELP =
  "Seen in the video: an AI model's reading of still frames of your swim. From the measurements: numbers the analysis computed from the tracked pose. Neither is a proof of accuracy.";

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
  // The findings of the advice document, in the order it gives them (`advice.findings`:
  // recommendations, then observations). Each is tied to its own frame group by its id,
  // never by its place in a list.
  const findings = new Map<string, StageTopic>();
  for (const s of advice?.suggestions ?? []) {
    const group = adviceFrames?.suggestions.find((g) => g.suggestionId === s.id);
    const frames = group?.frames ?? [];
    const label = suggestionLabel(s);
    findings.set(s.id, {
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
      findingId: s.id,
      domain: s.domain,
      metricKeys: s.metricKeys,
    });
  }
  for (const n of advice?.noted ?? []) {
    const group = adviceFrames?.suggestions.find((g) => g.suggestionId === n.id);
    const frames = group?.frames ?? [];
    findings.set(n.id, {
      id: topicIdForNoted(n.id),
      kind: "noted",
      label: "noted",
      title: n.title,
      frames,
      evidence: group?.evidence ?? "tracked",
      shows: frames.length ? (group?.shows ?? "") : "",
      note: frames.length
        ? ""
        : group
          ? NO_FRAME_NOTE_OBSERVATION[group.emptyReason || "no_trusted_frame"]
          : "No frames were saved for this observation",
      suggestion: null,
      priority: null,
      noted: n,
      findingId: n.id,
      domain: n.domain,
      metricKeys: n.metricKey ? [n.metricKey] : [],
    });
  }
  for (const f of advice?.findings ?? []) {
    const topic = findings.get(f.id);
    if (topic) topics.push(topic);
    findings.delete(f.id);
  }
  topics.push(...findings.values()); // nothing is dropped for not being listed
  return topics;
}

// The topic shown when the page opens, or when the chosen one is gone (Phase 10E): the
// first recommendation, in the order the analysis ranks them (measured priorities, then the
// AI's). A measured difference with nothing recommended is never opened by itself: with no
// recommendation nothing is chosen, and the page says so.
// Phase 10F: measured differences are part of the same sequence, so with no recommendation
// the first of them opens (the header still says that nothing is recommended).
export function defaultTopicId(topics: StageTopic[]): string | null {
  return (topics.find((t) => t.kind !== "noted") ?? topics[0])?.id ?? null;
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
  noted: "Measured difference",
};

// One line under the stage on how far the drawn joints can be relied on.
export function evidenceNote(topic: StageTopic): string {
  if (!topic.frames.length) return "";
  if (topic.evidence === "visual") return seenNote(topic.frames);
  if (topic.evidence === "exploratory")
    return "Leg positions are the pose model's drawing, not a verified measurement";
  if (topic.evidence === "estimated")
    return "Hollow joints are the pose model's estimate, not verified by the analysis";
  return topic.frames.some((f) => f.skeleton)
    ? "Joints placed from this frame's own pose"
    : "Arrows placed from this frame's pose";
}

// What is drawn on the frames of a finding the AI coach saw (frames 1.5): who placed the
// points, said plainly. Earlier records have nothing drawn on them.
export function seenNote(frames: StageTopic["frames"]): string {
  const kinds = new Set(frames.map((f) => f.skeleton?.source ?? "").filter(Boolean));
  if (!kinds.size && frames.some((f) => f.highlight))
    return "No body point could be placed reliably: the part of the swimmer is outlined";
  if (!kinds.size)
    return frames.some((f) => f.callout)
      ? "What the AI coach pointed out, on your video"
      : "Your video as filmed: nothing is drawn on these frames";
  if (kinds.size > 1 || kinds.has("hybrid"))
    return "Body points from the pose model and the AI coach, as each placed them";
  return kinds.has("gpt_generated")
    ? "Body points placed by the AI coach on this frame"
    : "Body points placed by the pose model on this frame";
}

// The stage's note when it has no frame to show.
// `looked`: the result was made by an analysis that looks for measured differences to show
// (advice 1.4 on). An earlier result was not, so nothing can be said about what stood out.
export function stageNote(
  topics: StageTopic[],
  topic: StageTopic | null,
  looked = true,
): string {
  if (topic) return topic.note;
  if (topics.length) return "";
  return looked
    ? "Nothing in the measurements stood out to show on the video"
    : "No frames were saved with this result";
}

// Does this advice document come from an analysis that stores observations (1.4 on)?
export function looksForDifferences(advice: Advice | null): boolean {
  const minor = Number(advice?.version.split(".")[1]);
  return !!advice && advice.version.startsWith("1.") && Number.isFinite(minor) && minor >= 4;
}

// What a label means, in one short sentence: shown on demand next to the label instead of
// a paragraph of explanation on the page.
export const LABEL_HELP: Record<TopicLabel, string> = {
  measured: "Found by AquaTrack's measurements of this video.",
  ai: "Suggested by an AI model from this video's measurements. No coach watched this swim.",
  tentative: "An AI suggestion that rests on only a few strokes. Treat it as a first idea.",
  exploratory:
    "An AI suggestion based on leg positions AquaTrack can't measure reliably yet. Something to look at, not a finding.",
  noted:
    "A difference between your own stroke cycles, found by AquaTrack's measurements. It is not a technique fault and not a recommendation.",
};

// Short names for the topics (the names of the Previous / Next buttons): the area a suggestion is about, or a measured
// priority's own title. Two topics with the same name are numbered.
export function tabNames(topics: StageTopic[]): Record<string, string> {
  const base = topics.map((t) =>
    t.suggestion ? categoryLabel(t.suggestion.category) : t.kind === "noted" ? "Observation" : t.title,
  );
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
  // What was noticed, in the stored words and with their numbers: a swimmer has to be able
  // to see what was measured. "" when the lead already is it or there is none.
  saw: string;
  // What that could mean for the movement (an AI suggestion's own "why", a possibility).
  means: string;
  // The measured values behind it, computed by the backend; null when the record has none.
  comparison: AdviceComparison | null;
  // Where the comparison belongs (advice 1.8): the headline ("primary") or context
  // ("supplementary"), and the cycles of it the claim is about. "" / [] for a measured
  // priority, an observation, and a measured suggestion (shown as before).
  comparisonRole: "" | "primary" | "supplementary";
  focusCycles: number[];
  // How sure an AI suggestion seen in the frames is, in four parts; null otherwise.
  assessment: AdviceAssessment | null;
  // Reasons from the tracking to doubt the value that stands out. Shown on the card, not
  // folded away: a swimmer should read them before acting on the number.
  caveats: string[];
  // For an observation: the stored statement that nothing is recommended from it.
  verdict: string;
  drill: { name: string; how: string } | null;
  // The rest, for whoever wants it: what to check next time, why it is tentative.
  more: { label: string; text: string }[];
};

// The words for a topic. Nothing is written here: every sentence is the stored advice's or
// the stored feedback's own, and every number is one the backend stored. A measured
// priority has no instruction of its own, so none is made up for it.
export function coachCopy(topic: StageTopic): CoachCopy {
  const more: CoachCopy["more"] = [];
  const add = (label: string, text: string) => {
    if (text.trim()) more.push({ label, text });
  };
  const s = topic.suggestion;
  if (s) {
    const measured = s.evidenceSource === "measured";
    // The outlier's caveats belong to the card only when the outlier is what it is about.
    const outlierShown =
      s.comparisonRole !== "supplementary" &&
      (!s.focusCycles.length ||
        (s.comparison?.flaggedCycle != null && s.focusCycles.includes(s.comparison.flaggedCycle)));
    // What was seen: its doubts and limits are on the card, not folded away.
    const caveats = measured
      ? (s.comparison?.caveats ?? [])
      : [
          ...new Set([
            // 1.8 keeps its doubts in the assessment, shown in short beside the reading
            ...(s.assessment ? [] : s.tentativeReasons),
            // an earlier record stored the outlier's caveats among the limits: they are
            // about that cycle, and go with it
            ...s.limitations.filter((l) => outlierShown || !s.comparison?.caveats.includes(l)),
            ...(outlierShown && !s.assessment ? (s.comparison?.caveats ?? []) : []),
          ]),
        ];
    add("Check next time", s.checkNextTime);
    // What the comparison already says on the card is not repeated among the reasons.
    const reasons = s.tentativeReasons.filter((r) => !caveats.some((c) => r.includes(c)));
    if (s.tentative && measured) add("Why it is tentative", reasons.join(" "));
    return {
      lead: s.tryThis,
      saw: s.noticed,
      means: s.whyItMayMatter,
      comparison: s.comparison,
      comparisonRole: measured ? "" : s.comparisonRole,
      focusCycles: measured ? [] : s.focusCycles,
      assessment: s.assessment,
      caveats,
      verdict: "",
      drill: s.drillName || s.drillHow ? { name: s.drillName, how: s.drillHow } : null,
      more,
    };
  }
  const n = topic.noted;
  if (n)
    return {
      lead: "",
      saw: n.comparison.summary,
      means: n.couldMean,
      comparison: n.comparison,
      comparisonRole: "",
      focusCycles: [],
      assessment: null,
      caveats: n.comparison.caveats,
      verdict: n.conclusion,
      drill: null,
      more,
    };
  const p = topic.priority;
  const none = {
    means: "",
    comparison: null,
    comparisonRole: "" as const,
    focusCycles: [],
    assessment: null,
    caveats: [],
    verdict: "",
    drill: null,
  };
  if (!p) return { lead: "", saw: "", ...none, more };
  const lead = plainSentences(p.text) || p.text;
  if (p.text !== lead) add("What was measured", p.text);
  add("Why it matters", p.whyItMayMatter);
  add("Check next time", p.monitor);
  return { lead, saw: "", ...none, more };
}
