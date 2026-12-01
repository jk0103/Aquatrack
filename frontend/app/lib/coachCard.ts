// What a coaching card says first (Phase 10E): the area, one short title, one sentence on
// what was seen, the one thing to try, at most one word on how sure it is, and a number only
// when it is the point. Everything else stays in the card's "View detailed analysis".
//
// Nothing is written here. Advice 1.10 stores the short texts (`headline`, `observed`,
// `cue`), written by the model and checked by the backend. For earlier records the card
// picks whole sentences of what was stored (title, noticed, try_this): it never cuts a
// sentence, never rewords one and never adds one. Frame ids are taken out of the sentence
// shown (the frames are on the stage) and kept in the details. Pure: tested in
// tests/coachCard.test.ts.

import { formatMeasure } from "./advice.ts";
import { DOMAIN_LABEL } from "./domains.ts";
import type { StageTopic } from "./stageTopics.ts";

const SENTENCE_END = /(?<=[.!?])\s+(?=[A-Z("“])/;

export function sentences(text: string): string[] {
  return text
    .split(SENTENCE_END)
    .map((s) => s.trim())
    .filter(Boolean);
}

const FRAME = String.raw`F\d{2,3}(?:\s*[–-]\s*F?\d{2,3})?`;
const FRAME_LIST = String.raw`${FRAME}(?:\s*(?:,|and)\s*(?:F)?\d{2,3}(?:\s*[–-]\s*F?\d{2,3})?)*`;

// A sentence without the frame ids in it (the same rule as the backend's callouts):
// "In F08–F10, the elbow …" → "The elbow …"; "(F12, F14)" and "at F17" go.
export function withoutFrameIds(sentence: string): string {
  let s = sentence.replace(new RegExp(String.raw`\s*\((?:[^()]*\bF\d{2,3}\b[^()]*)\)`, "g"), "");
  s = s.replace(
    new RegExp(String.raw`^(?:In|At|From|Across|Through)\s+(?:frames?\s+)?${FRAME_LIST},\s*`),
    "",
  );
  s = s.replace(
    new RegExp(String.raw`\s*\b(?:in|at|across|through)\s+(?:frames?\s+)?${FRAME_LIST}`, "g"),
    "",
  );
  s = s.replace(/\bF\d{2,3}\b/g, "").replace(/\s{2,}/g, " ").replace(/\s+([,.;])/g, "$1");
  s = s.trim().replace(/^[,;]\s*/, "");
  return s ? s[0].toUpperCase() + s.slice(1) : "";
}

const MEASURED = /\d+\.\d+|\d+\s*(?:°|degrees?|%)/;
const MAX_OBSERVED_WORDS = 40;

// The first whole sentence of the stored observation that reads without its numbers (the
// numbers are on the card or in the details), frame ids out; else the first sentence.
export function observedOf(text: string): string {
  const all = sentences(text).map(withoutFrameIds).filter(Boolean);
  const plain = all.find((s) => !MEASURED.test(s) && s.split(/\s+/).length <= MAX_OBSERVED_WORDS);
  return plain ?? all[0] ?? "";
}

const MAX_CUE_WORDS = 45;

// The cue: the first one or two whole sentences of what to try, as long as they stay short.
export function cueOf(text: string): string {
  const all = sentences(text);
  if (!all.length) return "";
  let out = all[0];
  if (all[1] && `${out} ${all[1]}`.split(/\s+/).length <= MAX_CUE_WORDS) out = `${out} ${all[1]}`;
  return out;
}

export type CardNumbers = { label: string; items: { label: string; value: string }[] };

export type CardCopy = {
  area: string; // the technique area ("Arm technique"), "" when the record does not say
  headline: string;
  observed: string;
  cue: string; // "" for a measured priority, which has no instruction of its own
  // What the cue is: something to try (a recommendation) or something to look for on the
  // video (a measured difference between strokes, which recommends no change).
  cueLabel: "Try this" | "Look for";
  // How sure it is, once, in plain words (Phase 10F: no badge); null when there is nothing
  // to say. The kind of evidence and the four-part certainty stay in the details.
  caution: string | null;
  numbers: CardNumbers | null;
  // Whether the short texts are the model's own (advice 1.10) or picked from what was stored.
  written: boolean;
};

// One plain sentence on how far to rely on a finding: the backend's own reading of it, never
// stronger. Shown once on the card instead of a row of labels.
export function cautionOf(topic: StageTopic): string | null {
  const s = topic.suggestion;
  if (s) {
    if (s.evidenceBasis === "exploratory")
      return "Based on leg positions AquaTrack can't measure reliably yet: something to look at, not a finding.";
    const a = s.assessment;
    if (a) return a.interpretation === "likely" ? null : "A possible reading: confirm it on your next video.";
    return s.tentative ? "Rests on a few strokes: confirm it on your next video." : null;
  }
  const n = topic.noted;
  if (n)
    return n.comparison.caveats.length
      ? "Seen in one stroke, with unclear tracking nearby: check the frames before changing anything."
      : "Seen in one stroke only: check the frames before changing anything.";
  return null;
}

// What to look for on the video for a measured difference between strokes: a check the
// measurement supports (where on the body, at which moment), never a correction. Keyed by
// the measurement or per-cycle value the difference is about (advice_evidence.py).
const LOOK_FOR: Record<string, string> = {
  pull_depth: "how deep the hand goes below the shoulder in the middle of the pull",
  wrist_deepest_below_shoulder: "how deep the hand goes below the shoulder in the middle of the pull",
  elbow_angle_min: "how much the elbow bends as the hand passes under the shoulder",
  min_elbow_angle_in_cycle_deg: "how much the elbow bends as the hand passes under the shoulder",
  elbow_angle_at_mid_pull_deg: "how much the elbow bends as the hand passes under the shoulder",
  catch_forearm_angle: "the angle of the forearm as the hand starts to press back",
  pull_path_variation: "the path the hand takes under the body",
  body_line_angle: "the line from the shoulders through the hips",
  hip_below_shoulder_line: "how low the hips sit against the shoulders",
  head_height: "where the head sits against the line of the trunk",
  head_ahead_of_shoulder: "where the head sits against the line of the trunk",
  leg_line_angle: "how low the legs sit against the trunk",
  front_phase_s: "how long the hand stays out front before the pull starts",
  catch_to_mid_pull_s: "how quickly the hand moves from the catch to under the shoulder",
  mid_pull_to_exit_s: "how quickly the hand finishes the pull",
  wrist_furthest_ahead_of_shoulder: "how far the hand reaches ahead of the shoulder",
  cycle_duration: "whether that whole stroke looks slower or quicker than the others",
  cycle_duration_s: "whether that whole stroke looks slower or quicker than the others",
  stroke_rate: "whether that whole stroke looks slower or quicker than the others",
  rhythm_variation: "whether that whole stroke looks slower or quicker than the others",
};

// The check for a measured difference: which stroke to compare with which, and what to look
// at. The cycles named are ones the stage has a frame of, so the swimmer can do it right away.
export function lookForOf(topic: StageTopic): string {
  const n = topic.noted;
  if (!n) return "";
  const c = n.comparison;
  const what =
    LOOK_FOR[n.metricKey] ??
    (c.kind === "elapsed" ? "how long that part of the stroke takes" : "the same moment of each stroke");
  const cycles = [...new Set(topic.frames.map((f) => f.cycleIndex).filter((x) => x > 0))];
  const other = cycles.find((x) => x !== c.flaggedCycle);
  if (c.flaggedCycle !== null && other !== undefined)
    return `Compare stroke ${c.flaggedCycle} with stroke ${other} in the frames: watch ${what}.`;
  if (c.flaggedCycle !== null) return `In stroke ${c.flaggedCycle}, watch ${what}.`;
  return `Watch ${what}.`;
}

// A number on the card only when it is what the finding is about: the one cycle that stands
// out against the typical value, from a measurement the analysis does not mark as limited.
function numbersOf(topic: StageTopic): CardNumbers | null {
  const s = topic.suggestion;
  const c = s?.comparison ?? topic.noted?.comparison ?? null;
  if (!c || c.flaggedCycle === null || c.flaggedValue === null) return null;
  if (s) {
    if (s.comparisonRole === "supplementary") return null;
    if (s.focusCycles.length && !s.focusCycles.includes(c.flaggedCycle)) return null;
    const status = s.metricStatus[c.metricKey] ?? "";
    if (status === "limited" || status === "unavailable") return null;
  }
  return {
    label: c.label,
    items: [
      { label: "Typical", value: formatMeasure(c.typical, c.unit) },
      { label: `Cycle ${c.flaggedCycle}`, value: formatMeasure(c.flaggedValue, c.unit) },
    ],
  };
}

export function cardCopy(topic: StageTopic): CardCopy {
  const area = topic.domain ? (DOMAIN_LABEL[topic.domain] ?? "") : "";
  const s = topic.suggestion;
  if (s) {
    return {
      area,
      headline: s.headline || s.title,
      observed: s.observed || observedOf(s.noticed),
      cue: s.cue || cueOf(s.tryThis),
      cueLabel: "Try this",
      caution: cautionOf(topic),
      numbers: numbersOf(topic),
      written: Boolean(s.headline || s.observed || s.cue),
    };
  }
  const n = topic.noted;
  if (n)
    return {
      area,
      headline: topic.title,
      // the numbers are on the card; the stored sentence with them stays in the details
      observed: "",
      cue: lookForOf(topic),
      cueLabel: "Look for",
      caution: cautionOf(topic),
      numbers: numbersOf(topic),
      written: false,
    };
  const p = topic.priority;
  return {
    area,
    headline: topic.title,
    observed: p ? observedOf(p.text) : "",
    cue: "",
    cueLabel: "Try this",
    caution: null,
    numbers: null,
    written: false,
  };
}

// Phase 10F: every finding is in one sequence, moved through with Previous / Next: what
// there is to work on first (measured priorities and AI recommendations, in the analysis's
// order), then the measured differences between strokes that recommend no change.
export const recommendations = (topics: StageTopic[]): StageTopic[] =>
  topics.filter((t) => t.kind !== "noted");
export const measurementNotes = (topics: StageTopic[]): StageTopic[] =>
  topics.filter((t) => t.kind === "noted");
export const findingSequence = (topics: StageTopic[]): StageTopic[] => [
  ...recommendations(topics),
  ...measurementNotes(topics),
];

// The frame a topic opens on: the first one with something drawn for it (points, a line, an
// outlined part or the coach's own callout), else the first.
export function startFrame(topic: StageTopic | null): number {
  if (!topic) return 0;
  const i = topic.frames.findIndex(
    (f) => (f.skeleton && f.skeleton.joints.length >= 2) || f.callout?.source === "model",
  );
  return i >= 0 ? i : 0;
}

// Previous / Next through the whole sequence, from the topic shown; null at either end.
export function stepTopic(topics: StageTopic[], current: string | null, step: -1 | 1): string | null {
  const all = findingSequence(topics);
  const at = all.findIndex((t) => t.id === current);
  const next = at < 0 ? (step === 1 ? 0 : -1) : at + step;
  return next >= 0 && next < all.length ? all[next].id : null;
}

// The anchor of a finding's detail in "What was measured" (View detail scrolls to it).
export const detailAnchor = (topicId: string): string =>
  `detail-${topicId.replace(/[^a-zA-Z0-9_-]/g, "-")}`;
