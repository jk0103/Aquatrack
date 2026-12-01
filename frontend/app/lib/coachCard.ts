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
  // At most one indicator of how sure it is; null when there is nothing to say.
  uncertainty: { text: string; why: string } | null;
  numbers: CardNumbers | null;
  // Whether the short texts are the model's own (advice 1.10) or picked from what was stored.
  written: boolean;
};

// The single word on how sure a finding is: the backend's own reading of it.
function uncertaintyOf(topic: StageTopic): CardCopy["uncertainty"] {
  const s = topic.suggestion;
  if (!s) return null;
  if (s.evidenceBasis === "exploratory")
    return { text: "Exploratory", why: "Based on leg positions AquaTrack can't measure reliably yet." };
  const a = s.assessment;
  if (a) {
    return a.interpretation === "likely"
      ? null
      : { text: "Possible reading", why: a.note || "Worth checking on your next video." };
  }
  return s.tentative
    ? { text: "Tentative", why: s.tentativeReasons[0] ?? "Rests on few strokes." }
    : null;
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
      uncertainty: uncertaintyOf(topic),
      numbers: numbersOf(topic),
      written: Boolean(s.headline || s.observed || s.cue),
    };
  }
  const n = topic.noted;
  if (n)
    return {
      area,
      headline: topic.title,
      observed: observedOf(n.comparison.summary),
      cue: "",
      uncertainty: null,
      numbers: numbersOf(topic),
      written: false,
    };
  const p = topic.priority;
  return {
    area,
    headline: topic.title,
    observed: p ? observedOf(p.text) : "",
    cue: "",
    uncertainty: null,
    numbers: null,
    written: false,
  };
}

// The topics the coaching card steps through with Previous / Next: what there is to work on
// (AI recommendations and measured priorities). Measured differences without a
// recommendation are measurement notes, listed apart.
export const recommendations = (topics: StageTopic[]): StageTopic[] =>
  topics.filter((t) => t.kind !== "noted");
export const measurementNotes = (topics: StageTopic[]): StageTopic[] =>
  topics.filter((t) => t.kind === "noted");

// The frame a topic opens on: the first one with something drawn for it (points, a line, an
// outlined part or the coach's own callout), else the first.
export function startFrame(topic: StageTopic | null): number {
  if (!topic) return 0;
  const i = topic.frames.findIndex(
    (f) => (f.skeleton && f.skeleton.joints.length >= 2) || f.callout?.source === "model",
  );
  return i >= 0 ? i : 0;
}

// Previous / Next among the recommendations, from the topic shown (a measurement note
// counts as before the first).
export function stepTopic(topics: StageTopic[], current: string | null, step: -1 | 1): string | null {
  const recs = recommendations(topics);
  const at = recs.findIndex((t) => t.id === current);
  const next = at < 0 ? (step === 1 ? 0 : -1) : at + step;
  return next >= 0 && next < recs.length ? recs[next].id : null;
}
