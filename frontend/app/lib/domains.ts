// The four technique domains of a result and the measurements each one holds
// (docs/analysis-9t/FRONTEND_INTEGRATION_CONTRACT.md, section 2). From analysis 1.3 the
// result stores them (`analysis.domains`, `metrics[].domain`); for an earlier result the same
// fixed mapping groups its measurements, which is all the stored summary would have said.
// Nothing here is measured or judged: it is how the twelve measurements are laid out.
//
// Pure. Tested in tests/domains.test.ts.

import type { AnalysisV1, MetricV1 } from "./analysisV1.ts";

export type DomainId = "body_position" | "arm_technique" | "kick_leg_position" | "stroke_rhythm";
export type DomainStatus = "measured" | "limited" | "unavailable";

export type DomainInfo = {
  id: DomainId;
  label: string;
  // What this part of the analysis looks at, in a sentence.
  about: string;
  // What it does not measure or cannot tell: shown with the domain, not hidden in details.
  limits: string;
  metricKeys: string[];
};

export const DOMAINS: DomainInfo[] = [
  {
    id: "body_position",
    label: "Body Position",
    about: "How level your body lies in the water and where your head sits against your trunk.",
    limits:
      "The body line is measured against a level taken from the picture: when the camera tilts or moves, that level moves with it.",
    metricKeys: ["body_line_angle", "head_height"],
  },
  {
    id: "arm_technique",
    label: "Arm Technique",
    about: "The shape and depth of the underwater pull of the arm nearer the camera.",
    limits:
      "Angles are the angle in the picture from one camera, not the true angle of the joint. Force and efficiency in the water are not measured.",
    metricKeys: ["pull_depth", "elbow_angle_min", "catch_forearm_angle", "pull_path_variation"],
  },
  {
    id: "kick_leg_position",
    label: "Kick & Leg Position",
    about: "Where your legs lie against the line of your trunk.",
    limits:
      "The kick itself is not measured: no kick rate, timing, propulsion or ankle movement. This is leg position only.",
    metricKeys: ["leg_line_angle"],
  },
  {
    id: "stroke_rhythm",
    label: "Stroke Rhythm & Consistency",
    about: "How fast you turn your arms over and how evenly one stroke cycle follows the next.",
    limits: "Timed to the nearest video frame, from the stroke cycles that could be followed.",
    metricKeys: [
      "stroke_rate",
      "cycle_duration",
      "cycle_count",
      "rhythm_variation",
      "cycle_time_change",
    ],
  },
];

export const DOMAIN_LABEL: Record<string, string> = Object.fromEntries(
  DOMAINS.map((d) => [d.id, d.label]),
);

export const METRIC_DOMAIN: Record<string, DomainId> = Object.fromEntries(
  DOMAINS.flatMap((d) => d.metricKeys.map((k) => [k, d.id])),
);

export const isDomainId = (v: unknown): v is DomainId =>
  typeof v === "string" && v in DOMAIN_LABEL;

export type DomainView = DomainInfo & {
  status: DomainStatus;
  reliable: number;
  limited: number;
  unavailable: number;
  // In display order. A measurement the result does not have at all is null: it is still
  // listed, as not available, and never left out.
  metrics: { key: string; metric: MetricV1 | null }[];
};

// All four domains, always, in the fixed order, each with its measurements as this result
// has them. The counts are taken from the measurements shown, so the two always agree.
export function domainViews(analysis: AnalysisV1): DomainView[] {
  const byKey = new Map(analysis.metrics.map((m) => [m.key, m]));
  return DOMAINS.map((d) => {
    const metrics = d.metricKeys.map((key) => ({ key, metric: byKey.get(key) ?? null }));
    const count = (s: string) => metrics.filter((m) => m.metric?.status === s).length;
    const reliable = count("reliable");
    const limited = count("limited");
    const status: DomainStatus = reliable ? "measured" : limited ? "limited" : "unavailable";
    return {
      ...d,
      status,
      reliable,
      limited,
      unavailable: metrics.length - reliable - limited,
      metrics,
    };
  });
}

export const DOMAIN_STATUS_TEXT: Record<DomainStatus, string> = {
  measured: "Measured",
  limited: "Measured with limits",
  unavailable: "Not measurable in this clip",
};
