// Hybrid advice for one analysis, as the backend writes it (src/aquatrack/contracts.py,
// Advice). One document at videos/{videoId}/advice/{adviceId}; an existing one is never
// replaced. Three kinds of content that are never mixed:
//   observations / consistent  what the measurements show (checked against them)
//   suggestions                an AI model's coaching ideas: to try, never confirmed faults
//   generalPractice            library activities that do not depend on a detected problem
// `source` "deterministic" means no AI answer was used; the page then shows the existing
// feedback and only the general practice from here.
// Pure parsing: no Firebase.

import { formatValue } from "./measureFormat.ts";

export type AdviceStatement = { statement: string; evidenceRefs: string[]; timesS: number[] };

export type AdviceSuggestion = {
  id: string;
  title: string;
  category: string;
  noticed: string;
  whyItMayMatter: string;
  tryThis: string;
  drillId: string;
  drillName: string;
  drillHow: string;
  checkNextTime: string;
  confidence: "low" | "medium" | "high";
  cyclesSupporting: number;
  evidenceRefs: string[];
  timesS: number[];
  // Decided by the backend's checks from the sample itself (few cycles, frame-limited
  // timing), not by the model.
  tentative: boolean;
  tentativeReasons: string[];
  // "exploratory": rests on raw joint positions that are not a verified measurement.
  evidenceBasis: "measured" | "exploratory";
  // The measured values the suggestion rests on, computed by the backend from the stroke
  // cycles (advice 1.3). null on earlier records: nothing is worked out for them here.
  comparison: AdviceComparison | null;
  // Advice 1.5, set by the backend's checks; "" / empty on earlier records.
  domain: string; // the technique domain (lib/domains.ts)
  metricKeys: string[]; // which of the twelve measurements it cites
  metricStatus: Record<string, string>; // their reliability in this clip
  // Advice 1.7, set by the backend's checks. Where the evidence comes from: the analysis's
  // numbers ("measured", and every earlier record), frames of the video the model was
  // shown ("visual"), or both. `visualConfidence` says how well the frames show it; it is
  // not a measurement's reliability, and neither decides the other.
  evidenceSource: "measured" | "visual" | "both";
  bodyPart: string;
  visualFrames: string[];
  visualConfidence: "" | "clear" | "tentative";
  agreement: "" | "agrees" | "disagrees" | "no_measurement";
  limitations: string[];
  // Advice 1.8, set by the backend's code. The stroke cycles the claim is about; how each
  // measurement it names relates to it; whether its comparison is the card's headline or
  // only context, and which of its cycles to emphasise; how sure it is, in four parts.
  // For earlier records `claimCycles`, `comparisonRole` and `focusCycles` are worked out
  // from the stored text and frames when the page reads them (`placeComparison`).
  claimCycles: number[];
  measurementLinks: { key: string; relation: "direct" | "context" | "unrelated"; why: string }[];
  comparisonRole: "" | "primary" | "supplementary";
  focusCycles: number[];
  assessment: AdviceAssessment | null;
  // Advice 1.10: what the card leads with, written for the swimmer and checked by the
  // backend. "" on earlier records: the card then uses title, noticed and tryThis as stored.
  headline: string;
  observed: string;
  cue: string;
};

export type AdviceAssessment = {
  visibility: "clear" | "partial" | "not_visible" | "unknown";
  visualStrength: "strong" | "moderate" | "weak";
  measurement: "direct_reliable" | "direct_limited" | "none";
  interpretation: "likely" | "possible";
  doubts: string[];
  note: string;
};

// What the model reported for one area of the stroke after looking at the frames (advice
// 1.7): a description, never a finding.
export type AdviceAreaReview = {
  area: string;
  domain: string;
  visibility: "clear" | "partial" | "not_visible";
  seen: string;
  frames: string[];
};

export type AdviceNoted = {
  id: string;
  title: string;
  comparison: AdviceComparison;
  couldMean: string; // a possibility, worded as one
  conclusion: string; // that no technique change is recommended from this alone
  domain: string; // 1.5
  metricKey: string; // 1.5: the measurement it is about, "" for a timing between pull events
};

// One entry of the document's findings, in display order (advice 1.5). Its id is the id of
// the suggestion or observation and of its group in the frames document.
export type AdviceFinding = {
  id: string;
  kind: "recommendation" | "observation";
  domain: string;
  title: string;
  metricKeys: string[];
  order: number;
};

export type AdviceComparison = {
  label: string; // "Reach to catch"
  unit: string;
  // What the numbers are: a time between two moments of the stroke (never a video time),
  // an angle or a distance.
  kind: "elapsed" | "angle" | "distance";
  values: { cycle: number; value: number; flagged: boolean }[];
  typical: number;
  flaggedCycle: number | null;
  flaggedValue: number | null;
  difference: number | null;
  caveats: string[];
  summary: string;
  // Advice 1.5: the measurement compared ("" for a timing between pull events), that
  // measurement's reliability in this clip, and the technique domain.
  metricKey: string;
  status: string;
  domain: string;
};

// The shared rule for writing a measured value (lib/measureFormat.ts): the figures on a card
// then agree with the backend's own sentences and frame captions.
export const formatMeasure = formatValue;

function parseComparison(raw: unknown): AdviceComparison | null {
  if (!raw || typeof raw !== "object") return null;
  const c = raw as Record<string, unknown>;
  const kind = str(c.kind);
  if (kind !== "elapsed" && kind !== "angle" && kind !== "distance") return null;
  if (typeof c.typical !== "number" || !str(c.label)) return null;
  const values = records(c.values).flatMap((v) =>
    typeof v.cycle === "number" && typeof v.value === "number"
      ? [{ cycle: v.cycle, value: v.value, flagged: v.flagged === true }]
      : [],
  );
  if (values.length < 2) return null;
  const n = (x: unknown) => (typeof x === "number" ? x : null);
  return {
    label: str(c.label),
    unit: str(c.unit),
    kind,
    values,
    typical: c.typical,
    flaggedCycle: n(c.flagged_cycle),
    flaggedValue: n(c.flagged_value),
    difference: n(c.difference),
    caveats: strings(c.caveats),
    summary: str(c.summary),
    metricKey: str(c.metric_key),
    status: str(c.status),
    domain: str(c.domain),
  };
}

export type AdvicePractice = {
  activityId: string;
  name: string;
  purpose: string;
  instructions: string[];
  reason: string;
};

export type Advice = {
  version: string;
  source: "ai" | "deterministic";
  fallbackReason: string;
  model: string;
  trustedCycles: number;
  summary: string;
  dataQuality: string[];
  observations: AdviceStatement[];
  consistent: AdviceStatement[];
  suggestions: AdviceSuggestion[];
  // Measured differences shown as observations of their own, with or without a suggestion
  // (advice 1.4). Written by the backend's code from the measurements; empty on earlier
  // records, and nothing is worked out for those here.
  noted: AdviceNoted[];
  // Every finding in display order: the stored list (advice 1.5), or for an earlier record
  // the suggestions and then the observations, as it holds them.
  findings: AdviceFinding[];
  generalPractice: AdvicePractice[];
  limitations: string[];
  // Advice 1.7: how many frames of the video the model was shown (0: none, and on every
  // earlier record), and what it reported area by area.
  framesShown: number;
  areaReview: AdviceAreaReview[];
  createdAt: string;
};

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const numbers = (v: unknown): number[] =>
  Array.isArray(v) ? v.filter((x): x is number => typeof x === "number" && Number.isFinite(x)) : [];
const stringMap = (v: unknown): Record<string, string> =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(
        Object.entries(v as Record<string, unknown>).filter(
          (e): e is [string, string] => typeof e[1] === "string",
        ),
      )
    : {};
const obj = (v: unknown): Record<string, unknown> | null =>
  typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;

function parseAssessment(raw: unknown): AdviceAssessment | null {
  const a = obj(raw);
  if (!a) return null;
  const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
    allowed.includes(v as T) ? (v as T) : fallback;
  return {
    visibility: pick(a.visibility, ["clear", "partial", "not_visible", "unknown"] as const, "unknown"),
    visualStrength: pick(a.visual_strength, ["strong", "moderate", "weak"] as const, "weak"),
    measurement: pick(a.measurement, ["direct_reliable", "direct_limited", "none"] as const, "none"),
    // anything not stated as "likely" is read as the more careful "possible"
    interpretation: a.interpretation === "likely" ? "likely" : "possible",
    doubts: Array.isArray(a.doubts) ? a.doubts.filter((x): x is string => typeof x === "string") : [],
    note: typeof a.note === "string" ? a.note : "",
  };
}

// The frames a sentence names, ranges written out ("F08–F10" is F08, F09, F10).
export function namedFrames(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\bF(\d{2,3})\s*[–-]\s*F?(\d{2,3})\b|\bF(\d{2,3})\b/g)) {
    const [from, to] = m[1] ? [Number(m[1]), Number(m[2])] : [Number(m[3]), Number(m[3])];
    const width = (m[1] ?? m[3]).length;
    for (let n = from; n <= to && n - from < 50; n++) {
      const id = `F${String(n).padStart(width, "0")}`;
      if (!out.includes(id)) out.push(id);
    }
  }
  return out;
}

// The cycles a sentence names ("cycle 3", "cycles 2 and 7").
export function namedCycles(text: string): number[] {
  const out = new Set<number>();
  for (const m of text.matchAll(/\bcycles?\s+((?:\d+(?!\.\d|\d)(?:\s*(?:,|and|&|or)\s*)?)+)/gi))
    for (const n of m[1].match(/\d+/g) ?? []) out.add(Number(n));
  return [...out].sort((a, b) => a - b);
}

// Advice 1.8 stores where a comparison belongs on the card. For earlier records the same
// rule is applied here to the stored words and frames, so that a number about another
// cycle is never the headline of a claim seen in the frames (9Z: a card about cycles 1
// and 3 headed by cycle 6). Nothing stored is changed or re-worded.
export function placeComparison(
  s: AdviceSuggestion,
  frameCycle: Map<string, number | null>,
): AdviceSuggestion {
  if (s.comparisonRole || !s.comparison || s.evidenceSource === "measured") return s;
  const text = `${s.title} ${s.noticed}`;
  const named = new Set(namedCycles(text));
  for (const f of namedFrames(text)) {
    const c = frameCycle.get(f);
    if (typeof c === "number") named.add(c);
  }
  if (!named.size)
    for (const f of s.visualFrames) {
      const c = frameCycle.get(f);
      if (typeof c === "number") named.add(c);
    }
  const claim = [...named].sort((a, b) => a - b);
  const focus = s.comparison.values.map((v) => v.cycle).filter((c) => named.has(c));
  const role = focus.length ? "primary" : "supplementary";
  return { ...s, claimCycles: claim, comparisonRole: role, focusCycles: focus };
}

const records = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v)
    ? v.filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null)
    : [];

function statements(v: unknown): AdviceStatement[] {
  return records(v)
    .map((s) => ({
      statement: str(s.statement),
      evidenceRefs: strings(s.evidence_refs),
      timesS: numbers(s.times_s),
    }))
    .filter((s) => s.statement);
}

// Null when the document is not advice this page can show.
export function parseAdvice(raw: unknown): Advice | null {
  if (typeof raw !== "object" || raw === null) return null;
  const d = raw as Record<string, unknown>;
  const version = str(d.advice_version);
  if (!version.startsWith("1.")) return null;
  const source = d.source === "ai" ? "ai" : d.source === "deterministic" ? "deterministic" : null;
  if (!source) return null;
  const suggestions = records(d.suggestions)
    .map((s, n) => ({
      id: str(s.id) || `s${n + 1}`,
      title: str(s.title),
      category: str(s.category),
      noticed: str(s.noticed),
      whyItMayMatter: str(s.why_it_may_matter),
      tryThis: str(s.try_this),
      drillId: str(s.drill_id),
      drillName: str(s.drill_name),
      drillHow: str(s.drill_how),
      checkNextTime: str(s.check_next_time),
      confidence: (["low", "medium", "high"].includes(str(s.confidence))
        ? str(s.confidence)
        : "low") as AdviceSuggestion["confidence"],
      cyclesSupporting: typeof s.cycles_supporting === "number" ? s.cycles_supporting : 0,
      evidenceRefs: strings(s.evidence_refs),
      timesS: numbers(s.times_s),
      tentative: s.tentative === true,
      evidenceBasis: (s.evidence_basis === "exploratory" ? "exploratory" : "measured") as AdviceSuggestion["evidenceBasis"],
      tentativeReasons: strings(s.tentative_reasons),
      comparison: parseComparison(s.comparison),
      domain: str(s.domain),
      metricKeys: strings(s.metric_keys),
      metricStatus: stringMap(s.metric_status),
      evidenceSource: (["visual", "both"].includes(str(s.evidence_source))
        ? str(s.evidence_source)
        : "measured") as AdviceSuggestion["evidenceSource"],
      bodyPart: str(s.body_part),
      visualFrames: strings(s.visual_frames),
      visualConfidence: (["clear", "tentative"].includes(str(s.visual_confidence))
        ? str(s.visual_confidence)
        : "") as AdviceSuggestion["visualConfidence"],
      agreement: (["agrees", "disagrees", "no_measurement"].includes(str(s.agreement))
        ? str(s.agreement)
        : "") as AdviceSuggestion["agreement"],
      limitations: strings(s.limitations),
      claimCycles: numbers(s.claim_cycles),
      measurementLinks: records(s.measurement_links).flatMap((l) =>
        str(l.key) && ["direct", "context", "unrelated"].includes(str(l.relation))
          ? [
              {
                key: str(l.key),
                relation: str(l.relation) as "direct" | "context" | "unrelated",
                why: str(l.why),
              },
            ]
          : [],
      ),
      comparisonRole: (["primary", "supplementary"].includes(str(s.comparison_role))
        ? str(s.comparison_role)
        : "") as AdviceSuggestion["comparisonRole"],
      focusCycles: numbers(s.focus_cycles),
      assessment: parseAssessment(s.assessment),
      headline: str(s.headline).trim(),
      observed: str(s.observed).trim(),
      cue: str(s.cue).trim(),
    }))
    // Every suggestion that passed the backend's checks: there is no fixed number.
    .filter((s) => s.title && s.noticed);
  // An AI suggestion is only ever shown from a document the checks marked as AI advice.
  const frameCycle = new Map(
    records(obj(d.visual)?.frames).flatMap((f) =>
      str(f.id) ? [[str(f.id), typeof f.cycle === "number" ? f.cycle : null] as const] : [],
    ),
  );
  const shown = source === "ai" ? suggestions.map((s) => placeComparison(s, frameCycle)) : [];
  const noted = records(d.noted).flatMap((n) => {
      const comparison = parseComparison(n.comparison);
      return comparison && str(n.id) && str(n.title)
        ? [
            {
              id: str(n.id),
              title: str(n.title),
              comparison,
              couldMean: str(n.could_mean),
              conclusion: str(n.conclusion),
              domain: str(n.domain) || comparison.domain,
              metricKey: str(n.metric_key) || comparison.metricKey,
            },
          ]
        : [];
    });
  return {
    version,
    source,
    fallbackReason: str(d.fallback_reason),
    model: str(d.model),
    trustedCycles: typeof d.trusted_cycles === "number" ? d.trusted_cycles : 0,
    summary: str(d.summary),
    dataQuality: strings(d.data_quality),
    observations: statements(d.observations),
    consistent: statements(d.consistent),
    suggestions: shown,
    noted,
    findings: parseFindings(d.findings, shown, noted),
    generalPractice: records(d.general_practice)
      .map((p) => ({
        activityId: str(p.activity_id),
        name: str(p.name),
        purpose: str(p.purpose),
        instructions: strings(p.instructions),
        reason: str(p.reason),
      }))
      .filter((p) => p.name),
    limitations: strings(d.limitations),
    framesShown: source === "ai" ? (records([d.visual]).map((v) => v.images).find((n) => typeof n === "number") as number | undefined) ?? 0 : 0,
    areaReview:
      source === "ai"
        ? records(d.area_review).flatMap((a): AdviceAreaReview[] =>
            str(a.area)
              ? [
                  {
                    area: str(a.area),
                    domain: str(a.domain),
                    visibility: (["clear", "not_visible"].includes(str(a.visibility))
                      ? str(a.visibility)
                      : "partial") as AdviceAreaReview["visibility"],
                    seen: str(a.seen),
                    frames: strings(a.frames),
                  },
                ]
              : [],
          )
        : [],
    createdAt: str(d.created_at),
  };
}

const CATEGORY_LABEL: Record<string, string> = {
  timing: "Rhythm and timing",
  arm_path: "Arm pull",
  body_alignment: "Body position",
  legs: "Legs and kick",
  head: "Head position",
  breathing: "Breathing",
  other: "Other",
};
export const categoryLabel = (c: string): string => CATEGORY_LABEL[c] ?? "Other";

// Evidence references are internal names; show something a swimmer can read.
export function evidenceLabel(ref: string): string {
  const last = ref.split(".").pop() ?? ref;
  return last
    .replace(/_(s|deg)$/, "")
    .replace(/_/g, " ")
    .replace(/^\w/, (c) => c.toUpperCase());
}

// What the top of a result says when there is nothing to work on. Three different cases,
// none of them filled with general practice:
//   the clip could not be measured  -> say so, with the filming tip the feedback carries
//   the AI read it and suggests nothing -> its own short summary
//   no AI answer                      -> the measurements found nothing; say AI was not run
// How much the result rests on when there is nothing to work on:
//   "thin"    fewer than three clear stroke cycles: too little to judge anything;
//   "partial" the stroke could be timed over three or more cycles, but the swimmer was not
//             followed cleanly enough to stand behind a technique recommendation;
//   "clear"   followed well, measured, and nothing stands out.
export type EmptyEvidence = "thin" | "partial" | "clear";

export function emptyEvidence(trackingGrade: string, reliableCycles: number): EmptyEvidence {
  if (reliableCycles < 3) return "thin";
  return trackingGrade === "good" ? "clear" : "partial";
}

const EMPTY_COPY: Record<EmptyEvidence, { title: string; nothing: string }> = {
  thin: {
    title: "Too little clear swimming to judge technique",
    nothing:
      "Nothing stands out in the few strokes that could be followed. That is too little to say there is no issue.",
  },
  partial: {
    title: "Stroke timing measured, no technique change supported",
    nothing:
      "The stroke could be timed, but the swimmer was not followed cleanly enough to recommend a change.",
  },
  clear: {
    title: "No clear technique issue in this clip",
    nothing: "Nothing measured in this clip stands out as something to fix.",
  },
};

export function emptyHeadline(
  advice: Advice | null,
  measurable: boolean,
  filmingTip: string,
  // `true` is the earlier name for "thin".
  evidence: EmptyEvidence | boolean = "clear",
): { title: string; lead: string; note: string } {
  if (!measurable)
    return {
      title: "Not enough clear swimming to coach from",
      lead: "This clip didn't show enough clear strokes to measure.",
      note: filmingTip,
    };
  const kind: EmptyEvidence = evidence === true ? "thin" : evidence === false ? "clear" : evidence;
  const { title, nothing } = EMPTY_COPY[kind];
  if (advice?.source === "ai")
    return {
      title,
      lead:
        advice.summary ||
        (kind === "clear" ? "Nothing in this clip stands out as something to fix." : nothing),
      note: "",
    };
  return {
    title,
    lead: nothing,
    note: advice ? `AI coaching wasn't run for this video${aiOffReason(advice.fallbackReason)}.` : "",
  };
}

function aiOffReason(reason: string): string {
  if (reason.includes("not enabled")) return " (it is switched off)";
  if (reason.includes("no stroke cycle")) return " (no stroke cycle could be measured)";
  if (reason) return " (the AI step did not produce a usable answer)";
  return "";
}

// The findings in display order. The stored list is used when it names exactly the findings
// the document holds; otherwise (an earlier record, or a list that does not match) it is the
// suggestions and then the observations, in their own order. An entry is never made up: one
// that names a finding the document does not hold is left out.
function parseFindings(
  raw: unknown,
  suggestions: AdviceSuggestion[],
  noted: AdviceNoted[],
): AdviceFinding[] {
  const known = new Map<string, AdviceFinding>();
  suggestions.forEach((s) =>
    known.set(s.id, {
      id: s.id,
      kind: "recommendation",
      domain: s.domain,
      title: s.title,
      metricKeys: s.metricKeys,
      order: 0,
    }),
  );
  noted.forEach((n) =>
    known.set(n.id, {
      id: n.id,
      kind: "observation",
      domain: n.domain,
      title: n.title,
      metricKeys: n.metricKey ? [n.metricKey] : [],
      order: 0,
    }),
  );
  const listed = records(raw)
    .map((f) => ({ id: str(f.id), order: typeof f.order === "number" ? f.order : 0 }))
    .filter((f) => known.has(f.id))
    .sort((a, b) => a.order - b.order)
    .map((f) => f.id);
  const ids = [...new Set(listed)];
  for (const id of known.keys()) if (!ids.includes(id)) ids.push(id);
  return ids.map((id, i) => ({ ...(known.get(id) as AdviceFinding), order: i + 1 }));
}
