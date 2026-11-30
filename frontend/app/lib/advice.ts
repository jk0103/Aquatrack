// Hybrid advice for one analysis, as the backend writes it (src/aquatrack/contracts.py,
// Advice). One document at videos/{videoId}/advice/{adviceId}; an existing one is never
// replaced. Three kinds of content that are never mixed:
//   observations / consistent  what the measurements show (checked against them)
//   suggestions                an AI model's coaching ideas: to try, never confirmed faults
//   generalPractice            library activities that do not depend on a detected problem
// `source` "deterministic" means no AI answer was used; the page then shows the existing
// feedback and only the general practice from here.
// Pure parsing: no Firebase.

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
};

export type AdviceNoted = {
  id: string;
  title: string;
  comparison: AdviceComparison;
  couldMean: string; // a possibility, worded as one
  conclusion: string; // that no technique change is recommended from this alone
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
};

export function formatMeasure(value: number, unit: string): string {
  return unit === "°" ? `${Math.round(value)}°` : `${value.toFixed(2)} ${unit}`;
}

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
  generalPractice: AdvicePractice[];
  limitations: string[];
  createdAt: string;
};

const str = (v: unknown): string => (typeof v === "string" ? v : "");
const strings = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
const numbers = (v: unknown): number[] =>
  Array.isArray(v) ? v.filter((x): x is number => typeof x === "number" && Number.isFinite(x)) : [];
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
    }))
    .filter((s) => s.title && s.noticed)
    .slice(0, 3);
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
    // An AI suggestion is only ever shown from a document the checks marked as AI advice.
    suggestions: source === "ai" ? suggestions : [],
    noted: records(d.noted).flatMap((n) => {
      const comparison = parseComparison(n.comparison);
      return comparison && str(n.id) && str(n.title)
        ? [
            {
              id: str(n.id),
              title: str(n.title),
              comparison,
              couldMean: str(n.could_mean),
              conclusion: str(n.conclusion),
            },
          ]
        : [];
    }),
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
