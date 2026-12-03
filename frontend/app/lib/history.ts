// Comparisons between a swimmer's own sessions and their progress over time, as the backend
// computes them from stored analyses (src/aquatrack/analysis/comparison.py). Nothing here is
// stored: each view is recomputed from the analyses it names. Pure code: no Firebase.
//
// The words are neutral on purpose. "Increased" and "decreased" say which way a number
// moved, never whether that is good.

export type ChangeState =
  | "increased"
  | "decreased"
  | "no_clear_change"
  | "insufficient_evidence"
  | "not_comparable";

export type MetricComparison = {
  metricKey: string;
  label: string;
  unit: string;
  state: ChangeState;
  previous: number | null;
  current: number | null;
  change: number | null;
  relativePct: number | null;
  threshold: number | null;
  reasons: string[];
  limitations: string[];
};

export type SessionSummary = {
  videoId: string;
  recordedAt: string;
  stroke: string;
  camera: string;
  distance: string;
  poolLength: string;
  schemaVersion: string;
  trackingGrade: string;
  viewStatus: string;
  strokeRate: number | null;
  // Phase 10K: the swim as its video record names it now (never the clip's distance)
  swimDistanceM: number | null;
  swimType: string;
  groupLabel: string;
  missing: string[];
};

export type SessionComparison = {
  previous: SessionSummary;
  current: SessionSummary;
  comparable: boolean;
  sessionReasons: string[];
  metrics: MetricComparison[];
  summary: string;
  // Phase 10K: "same" (one Progress group: each measurement says its own reason), "different",
  // "incomplete", or "" from an API before 10K
  groupState: "same" | "different" | "incomplete" | "";
  groupLabel: string;
  groupDifferences: string[];
};

export type ProgressPoint = {
  videoId: string;
  recordedAt: string;
  value: number;
  cycles: number;
  // Phase 10J: "limited" points are reference only (never in a line, a change or a statistic),
  // with the stored reason; points of different segments are never joined.
  status: "reliable" | "limited";
  reason: string;
  segment: string;
};
export type ProgressMetric = {
  metricKey: string;
  label: string;
  unit: string;
  points: ProgressPoint[]; // reliable values only: the line
  referencePoints: ProgressPoint[]; // limited values, for reference (Phase 10J)
  notes: string[]; // why some points are not joined (Phase 10J)
  overall: MetricComparison | null;
};
export type ProgressSeries = {
  key: string; // Phase 10J: "<swim distance>|<stroke>|<purpose>"
  label: string; // "50 m · Freestyle · Sprint"
  stroke: string;
  camera: string; // "" when the group's swims were filmed from different angles
  distance: string; // the swim distance, "50 m" (not the clip's)
  swimType: string; // the purpose: "sprint" / "endurance" / "technique"
  sessions: SessionSummary[];
  metrics: ProgressMetric[];
};

export type FollowUpState =
  | "not_yet_evaluated"
  | "comparable_measurement_available"
  | "measurable_change_observed"
  | "no_clear_measurable_change"
  | "cannot_evaluate";
export type FollowUp = {
  checkpointId: string;
  title: string;
  sourceVideoId: string;
  state: FollowUpState;
  explanation: string;
};

export type ProgressView = {
  videos: number;
  analyzed: number;
  baseline: boolean;
  series: ProgressSeries[];
  notIncluded: { session: SessionSummary; reasons: string[] }[];
  repeatedLimitations: string[];
  note: string;
  history: {
    videoId: string;
    recordedAt: string;
    fileName: string;
    observations: number;
    issueCandidates: string[];
    priorities: string[];
  }[];
  latestVideoId: string | null;
  openCheckpoints: {
    id: string;
    title: string;
    whatToFilm: string;
    reason: string;
  }[];
  followups: FollowUp[];
};

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null =>
  v && typeof v === "object" ? (v as Obj) : null;
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const strings = (v: unknown): string[] => list(v).map(str).filter(Boolean);
const states: ChangeState[] = [
  "increased",
  "decreased",
  "no_clear_change",
  "insufficient_evidence",
  "not_comparable",
];
const followStates: FollowUpState[] = [
  "not_yet_evaluated",
  "comparable_measurement_available",
  "measurable_change_observed",
  "no_clear_measurable_change",
  "cannot_evaluate",
];

function parseMetric(raw: unknown): MetricComparison[] {
  const m = obj(raw);
  const state = states.find((s) => s === m?.state);
  if (!m || !state || !str(m.metric_key)) return [];
  const moved =
    state === "increased" ||
    state === "decreased" ||
    state === "no_clear_change";
  return [
    {
      metricKey: str(m.metric_key),
      label: str(m.label),
      unit: str(m.unit),
      state,
      previous: num(m.previous),
      current: num(m.current),
      // A change is only a number when the two values could actually be compared.
      change: moved ? num(m.change) : null,
      relativePct: moved ? num(m.relative_pct) : null,
      threshold: moved ? num(m.threshold) : null,
      reasons: strings(m.reasons),
      limitations: strings(m.limitations),
    },
  ];
}

function parseSession(raw: unknown): SessionSummary {
  const s = obj(raw) ?? {};
  return {
    videoId: str(s.video_id),
    recordedAt: str(s.recorded_at),
    stroke: str(s.stroke),
    camera: str(s.camera),
    distance: str(s.distance),
    poolLength: str(s.pool_length),
    schemaVersion: str(s.schema_version),
    trackingGrade: str(s.tracking_grade),
    viewStatus: str(s.view_status),
    strokeRate: num(s.stroke_rate),
    swimDistanceM: num(s.swim_distance_m),
    swimType: str(s.swim_type),
    groupLabel: str(s.group_label),
    missing: strings(s.missing),
  };
}

export function parseComparison(raw: unknown): SessionComparison | null {
  const c = obj(raw);
  if (
    !c ||
    !str(c.comparison_version).startsWith("1.") ||
    !obj(c.previous) ||
    !obj(c.current)
  )
    return null;
  const metrics = list(c.metrics).flatMap(parseMetric);
  return {
    previous: parseSession(c.previous),
    current: parseSession(c.current),
    comparable: metrics.some((m) => m.change !== null),
    sessionReasons: strings(c.session_reasons),
    metrics,
    summary: str(c.summary),
    groupState:
      c.group_state === "same" || c.group_state === "different" || c.group_state === "incomplete"
        ? c.group_state
        : "",
    groupLabel: str(c.group_label),
    groupDifferences: strings(c.group_differences),
  };
}

export function parseFollowUps(raw: unknown): FollowUp[] {
  return list(raw).flatMap((x): FollowUp[] => {
    const f = obj(x);
    const state = followStates.find((s) => s === f?.state);
    return f && state && str(f.title)
      ? [
          {
            checkpointId: str(f.checkpoint_id),
            title: str(f.title),
            sourceVideoId: str(f.source_video_id),
            state,
            explanation: str(f.explanation),
          },
        ]
      : [];
  });
}

export function parseProgress(raw: unknown): ProgressView | null {
  const top = obj(raw);
  const p = obj(top?.progress);
  if (!top || !p || !str(p.progress_version).startsWith("1.")) return null;
  const reasons = obj(p.not_included_reasons) ?? {};
  const series = list(p.series).flatMap((x): ProgressSeries[] => {
    const s = obj(x);
    if (!s) return [];
    const sessions = list(s.sessions).map(parseSession);
    const known = new Set(sessions.map((v) => v.videoId));
    return [
      {
        key: str(s.key),
        label: str(s.label),
        stroke: str(s.stroke),
        camera: str(s.camera),
        distance: str(s.distance),
        swimType: str(s.swim_type),
        sessions,
        metrics: list(s.metrics).flatMap((y): ProgressMetric[] => {
          const m = obj(y);
          if (!m) return [];
          // A point must belong to a session of this series: nothing is drawn from elsewhere,
          // and a value that is not a finite number is no point (never a 0).
          const read = (raw: unknown, status: ProgressPoint["status"]) =>
            list(raw).flatMap((z): ProgressPoint[] => {
              const pt = obj(z);
              const value = num(pt?.value);
              return pt && value !== null && Number.isFinite(value) && known.has(str(pt.video_id))
                ? [
                    {
                      videoId: str(pt.video_id),
                      recordedAt: str(pt.recorded_at),
                      value,
                      cycles: num(pt.n_cycles ?? pt.cycles) ?? 0,
                      status,
                      reason: str(pt.reason),
                      segment: str(pt.segment),
                    },
                  ]
                : [];
            });
          const points = read(m.points, "reliable");
          const referencePoints = read(m.reference_points, "limited");
          return points.length || referencePoints.length
            ? [
                {
                  metricKey: str(m.metric_key),
                  label: str(m.label),
                  unit: str(m.unit),
                  points,
                  referencePoints,
                  notes: strings(m.notes),
                  overall:
                    points.length >= 2
                      ? (parseMetric(m.overall)[0] ?? null)
                      : null,
                },
              ]
            : [];
        }),
      },
    ];
  });
  return {
    videos: num(p.videos) ?? 0,
    analyzed: num(p.analyzed) ?? 0,
    // A baseline unless some series really has two sessions, whatever the document says.
    baseline: !series.some((s) => s.sessions.length >= 2),
    series,
    notIncluded: list(p.not_in_any_series).map((x) => {
      const session = parseSession(x);
      return { session, reasons: strings(reasons[session.videoId]) };
    }),
    repeatedLimitations: strings(p.repeated_limitations),
    note: str(p.note),
    history: list(top.history).flatMap((x) => {
      const h = obj(x);
      return h
        ? [
            {
              videoId: str(h.video_id),
              recordedAt: str(h.recorded_at),
              fileName: str(h.file_name),
              observations: num(h.observations) ?? 0,
              issueCandidates: strings(h.issue_candidates),
              priorities: strings(h.priorities),
            },
          ]
        : [];
    }),
    latestVideoId: str(top.latest_video_id) || null,
    openCheckpoints: list(top.open_checkpoints).flatMap((x) => {
      const c = obj(x);
      return c && str(c.title)
        ? [
            {
              id: str(c.id),
              title: str(c.title),
              whatToFilm: str(c.what_to_film),
              reason: str(c.reason),
            },
          ]
        : [];
    }),
    followups: parseFollowUps(top.followups),
  };
}

export const stateLabel: Record<ChangeState, string> = {
  increased: "Increased",
  decreased: "Decreased",
  no_clear_change: "No clearly measurable change",
  insufficient_evidence: "Insufficient evidence",
  not_comparable: "Not comparable",
};
// One tone for both directions: a rise is not shown as good or a fall as bad.
export const stateTone = {
  increased: "indigo",
  decreased: "indigo",
  no_clear_change: "slate",
  insufficient_evidence: "slate",
  not_comparable: "slate",
} as const;

export const followUpLabel: Record<FollowUpState, string> = {
  not_yet_evaluated: "Not yet evaluated",
  comparable_measurement_available: "Comparable measurement available",
  measurable_change_observed: "Measurable change observed",
  no_clear_measurable_change: "No clear measurable change",
  cannot_evaluate: "Cannot evaluate from this video",
};

// Where to draw each point of a small trend chart. Points are spaced evenly in the order
// given (oldest first): two sessions a day apart and two a year apart are both "next".
export function chartPoints(
  values: number[],
  width: number,
  height: number,
  pad = 12,
): { x: number; y: number }[] {
  if (values.length === 0) return [];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  return values.map((v, i) => ({
    x:
      values.length === 1
        ? width / 2
        : pad + (i * (width - 2 * pad)) / (values.length - 1),
    y: hi === lo ? height / 2 : pad + ((hi - v) / span) * (height - 2 * pad),
  }));
}

// Records the swimmer typed in themselves, for one event: best time and the gap to a target.
export type RecordView = {
  event: string;
  pool: string;
  best: number;
  target: number | null;
  gap: number | null;
};
export function recordViews(
  pbs: { event: string; pool: string; seconds: number }[],
  target: { event: string; pool: string; seconds: number } | null,
): RecordView[] {
  return pbs
    .filter((p) => p.event && Number.isFinite(p.seconds))
    .map((p) => {
      // A target only applies to the same event in the same pool length.
      const same =
        target && target.event === p.event && target.pool === p.pool
          ? target.seconds
          : null;
      return {
        event: p.event,
        pool: p.pool,
        best: p.seconds,
        target: same,
        gap: same === null ? null : Math.round((p.seconds - same) * 100) / 100,
      };
    });
}

export function shortDate(iso: string): string {
  const t = Date.parse(iso);
  return Number.isNaN(t)
    ? ""
    : new Date(t).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
      });
}

// ---- Presentation helpers for the Progress page. Nothing below changes what the API said.

// A few facts the backend keeps on each analysed video document (`analysisSummary`, written
// by the worker when a job finishes). Every field is optional: older documents lack them.
export type VideoFacts = {
  videoId: string;
  fileName: string;
  // The stored analysis this summary was written from (videos/{id}/analyses/{analysisId}).
  analysisId: string | null;
  grade: "good" | "limited" | "insufficient" | null;
  validPosePct: number | null;
  metricsReliable: number | null;
  metricsLimited: number | null;
  // How many measurements that result's schema defines; null when this page does not know.
  metricsTotal: number | null;
  cycleCount: number | null;
};

// Result schema 1.2 defines 12 measurements (docs/BIOMECHANICS_METRICS.md). Other versions
// are shown by their counts alone, without a total.
const METRICS_IN_SCHEMA: Record<string, number> = { "1.2": 12 };

export function parseVideoFacts(id: string, raw: unknown): VideoFacts {
  const v = obj(raw) ?? {};
  const s = obj(v.analysisSummary) ?? {};
  const grade = (["good", "limited", "insufficient"] as const).find(
    (g) => g === s.grade,
  );
  const reliable = num(s.metricsReliable);
  const limited = num(s.metricsLimited);
  const total = METRICS_IN_SCHEMA[str(s.schemaVersion)] ?? null;
  return {
    videoId: id,
    fileName: str(v.fileName),
    analysisId: str(v.latestAnalysisId) || null,
    grade: grade ?? null,
    // of the swim itself where the analysis recorded it (engine 0.3.0), else of the clip
    validPosePct: num(s.swimValidPosePct) ?? num(s.validPosePct),
    metricsReliable: reliable,
    metricsLimited: limited,
    metricsTotal:
      total !== null && (reliable ?? 0) + (limited ?? 0) <= total ? total : null,
    cycleCount: num(s.cycleCount),
  };
}

// Short names for the switch above the chart; the full label stays on the chart itself.
const shortMetric: Record<string, string> = {
  stroke_rate: "Stroke rate",
  cycle_duration: "Cycle time",
  rhythm_variation: "Rhythm",
  body_line_angle: "Body line",
  leg_line_angle: "Leg line",
  head_height: "Head",
  pull_depth: "Pull depth",
  cycle_count: "Cycles counted",
  elbow_angle_min: "Elbow bend (2D)",
  catch_forearm_angle: "Forearm at catch (2D)",
  pull_path_variation: "Pull path variation",
  cycle_time_change: "Cycle time, start to end",
};
export const shortMetricLabel = (m: { metricKey: string; label: string }) =>
  shortMetric[m.metricKey] ?? m.label;

// One name per comparable group. Two groups of the same stroke, distance and camera are
// told apart by the stroke rate their own swims were measured at, never by a guess.
// Phase 10J: a group's name is its swim distance, stroke and purpose, as the backend names it
// ("50 m · Freestyle · Sprint"). Nothing measured (no stroke rate, no group number) is added: two
// groups never share these three, so their names never clash.
export function seriesLabels(series: ProgressSeries[]): Record<string, string> {
  return Object.fromEntries(
    series.map((s) => [
      s.key,
      s.label ||
        [s.distance, s.stroke || "Swim", SWIM_KIND[s.swimType] ?? ""].filter(Boolean).join(" · "),
    ]),
  );
}

// What to write under each session on a chart: its date, numbered when a day repeats.
export function sessionLabels(sessions: { recordedAt: string }[]): string[] {
  const days = sessions.map((s) => shortDate(s.recordedAt) || "Swim");
  const repeats = new Set(days.filter((d, i) => days.indexOf(d) !== i));
  const seen: Record<string, number> = {};
  return days.map((d) => {
    if (!repeats.has(d)) return d;
    seen[d] = (seen[d] ?? 0) + 1;
    return `${d} #${seen[d]}`;
  });
}

// A value with its unit, as it is written everywhere on the page.
export function withUnit(text: string, unit: string): string {
  return unit === "°" || unit === "%" ? `${text}${unit}` : `${text} ${unit}`;
}

// How many of a swim's measurements passed their checks, are limited, or could not be made.
// `missing` is null when the total is not known, so it is never guessed.
export function statusCounts(f: VideoFacts | null | undefined): {
  reliable: number;
  limited: number;
  missing: number | null;
  total: number | null;
} | null {
  if (!f || f.metricsReliable === null) return null;
  const reliable = f.metricsReliable;
  const limited = f.metricsLimited ?? 0;
  return {
    reliable,
    limited,
    missing: f.metricsTotal === null ? null : f.metricsTotal - reliable - limited,
    total: f.metricsTotal,
  };
}

// Grid classes for a row of n equal tiles that always fills its rows: no orphan tile and
// no half-empty row at any width. Returns the container classes and, per tile, its span.
export function tileGrid(n: number): { grid: string; span: (i: number) => string } {
  const none = () => "";
  const lastWide = (i: number) =>
    i === n - 1 ? "col-span-2 sm:col-span-1" : "";
  if (n <= 1) return { grid: "grid-cols-1", span: none };
  if (n === 2) return { grid: "grid-cols-2", span: none };
  if (n === 3) return { grid: "grid-cols-2 sm:grid-cols-3", span: lastWide };
  if (n === 4) return { grid: "grid-cols-2 sm:grid-cols-4", span: none };
  if (n === 5)
    return {
      grid: "grid-cols-2 sm:grid-cols-6 xl:grid-cols-5",
      span: (i) =>
        `${i === 4 ? "col-span-2" : ""} ${i < 3 ? "sm:col-span-2" : "sm:col-span-3"} xl:col-span-1`,
    };
  if (n === 6) return { grid: "grid-cols-2 sm:grid-cols-3 xl:grid-cols-6", span: none };
  // Seven or more: rows of four (two on a phone); the last row's tiles share its width.
  const rest = n % 4;
  return {
    grid: "grid-cols-2 sm:grid-cols-12",
    span: (i) =>
      `${n % 2 === 1 && i === n - 1 ? "col-span-2" : ""} ${
        rest !== 0 && i >= n - rest
          ? rest === 1
            ? "sm:col-span-12"
            : rest === 2
              ? "sm:col-span-6"
              : "sm:col-span-4"
          : "sm:col-span-3"
      }`,
  };
}

// The kind of swim a series is, as the swimmer said at upload (Phase 10F).
export const SWIM_KIND: Record<string, string> = {
  sprint: "Sprint",
  endurance: "Endurance",
  technique: "Technique practice",
};

// The three indicators the Progress page leads with (Phase 10F). Chosen for what a swimmer can
// read across comparable swims, from what the analysis measures reliably:
//   - rhythm consistency: how evenly one stroke cycle follows the next, comparable across
//     swims of any pace;
//   - body position: where the legs (else the head, else the body line) sit against the trunk,
//     a picture measurement for side-on swims filmed the same way;
//   - stroke rate: kept as pace context only. It follows effort and the kind of swim, so it is
//     compared within one kind of swim and is never a score. Time per stroke cycle is 60 /
//     stroke rate and so says nothing more; it stays among the other measurements.
// None of these is better in one direction; the words for a change stay neutral.
export type Indicator = { metric: ProgressMetric; title: string; about: string };
const INDICATORS: { keys: string[]; title: string; about: Record<string, string> }[] = [
  {
    keys: ["rhythm_variation"],
    title: "Rhythm consistency",
    about: {
      rhythm_variation:
        "How evenly one stroke cycle follows the next: a lower value means more even timing.",
    },
  },
  {
    keys: ["leg_line_angle", "head_height", "body_line_angle"],
    title: "Body position",
    about: {
      leg_line_angle: "Where your legs sit against the line of your trunk.",
      head_height: "Where your head sits against the line of your trunk.",
      body_line_angle: "How level your body lies, from shoulders to hips.",
    },
  },
  {
    keys: ["stroke_rate"],
    title: "Stroke rate",
    about: {
      stroke_rate:
        "Pace context, not a score: it follows effort and the kind of swim, so compare it within one kind.",
    },
  },
];

export function indicators(metrics: ProgressMetric[]): Indicator[] {
  return INDICATORS.flatMap((ind) => {
    const metric = ind.keys
      .map((k) => metrics.find((m) => m.metricKey === k))
      .find((m): m is ProgressMetric => !!m);
    return metric ? [{ metric, title: ind.title, about: ind.about[metric.metricKey] ?? "" }] : [];
  });
}

// The indicators this group has no value for, with why, so the page says so instead of
// leaving a gap or putting another number in their place.
export function missingIndicators(metrics: ProgressMetric[]): { title: string; why: string }[] {
  return INDICATORS.filter((ind) => !ind.keys.some((k) => metrics.some((m) => m.metricKey === k))).map(
    (ind) => ({
      title: ind.title,
      why:
        ind.title === "Body position"
          ? "Not compared yet: no body position measurement passed its checks in these swims. A steady, side-on camera helps."
          : "Not compared yet: this measurement did not pass its checks in these swims.",
    }),
  );
}
