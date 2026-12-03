// Swim performance (Phase 10G): what the swimmer entered about a completed swim, from a video
// upload or from a swim logged without a video, and plain arithmetic on it. Same rules and
// limits as src/aquatrack/performance.py (the backend checks again). Nothing here is estimated
// from a video: a clip's length is never a swim time, the pose's cycles are never a stroke
// count. Pure: tested in tests/swimLog.test.ts.

export type Purpose = "sprint" | "endurance" | "technique";
export const PURPOSE_LABEL: Record<Purpose, string> = {
  sprint: "Sprint",
  endurance: "Endurance",
  technique: "Technique practice",
};
// Phase 10J: the purpose is required on every new swim (it places the swim in its Progress
// group with the swim distance and stroke). Nothing is assumed when it is missing.
export const PURPOSE_REQUIRED = "Choose a purpose: Sprint, Endurance or Technique practice.";
export function purposeOf(v: unknown): Purpose | null {
  return v === "sprint" || v === "endurance" || v === "technique" ? v : null;
}

export const SWIM_DISTANCES = [25, 50, 100, 200, 400];
const MIN_DISTANCE = 10;
const MAX_DISTANCE = 10_000;
const MIN_PACE = 40; // s per 100 m
const MAX_PACE = 900;
const MAX_TIME = 6 * 3600;

// "31.80", "1:05.20", "1:02:03.5" → seconds; null for anything that can't be read.
export function parseTime(text: string): number | null {
  const parts = text.trim().split(":");
  if (!text.trim() || parts.length > 3) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(parts[parts.length - 1])) return null;
  if (parts.slice(0, -1).some((p) => !/^\d+$/.test(p))) return null;
  if (parts.length > 1 && Number(parts[parts.length - 1]) >= 60) return null;
  if (parts.length === 3 && Number(parts[1]) >= 60) return null;
  const seconds = parts.reduce((total, p) => total * 60 + Number(p), 0);
  if (!(seconds > 0) || seconds > MAX_TIME) return null;
  return Math.round(seconds * 100) / 100;
}

export function parseDistance(text: string): number | null {
  const t = text.trim().toLowerCase().replace(/\s*m$/, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  const d = Number(t);
  return d >= MIN_DISTANCE && d <= MAX_DISTANCE ? Math.round(d * 10) / 10 : null;
}

export const pacePer100 = (distanceM: number, timeS: number): number =>
  Math.round(((timeS * 100) / distanceM) * 100) / 100;

export const distancePerStroke = (distanceM: number, strokes: number | null): number | null =>
  strokes && strokes > 0 ? Math.round((distanceM / strokes) * 100) / 100 : null;

// 96.4 → "1:36.4"
export function formatPace(seconds: number): string {
  const r = Math.round(seconds * 10) / 10;
  const m = Math.floor(r / 60);
  const s = (r - m * 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
}

// 48.2 → "48.20 s", 65.2 → "1:05.20"
export function formatTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds - h * 3600) / 60);
  const s = (seconds - h * 3600 - m * 60).toFixed(2);
  if (h) return `${h}:${String(m).padStart(2, "0")}:${s.padStart(5, "0")}`;
  return m ? `${m}:${s.padStart(5, "0")}` : `${s} s`;
}

export const formatDistance = (m: number): string => `${Number.isInteger(m) ? m : m.toFixed(1)} m`;

export type SwimEntry = { distanceM: number; timeS: number; strokeCount: number | null };

// The required pair and the optional stroke count, checked as the backend checks them. The
// error says what to fix; nothing is filled in.
export function checkSwim(
  distanceText: string,
  timeText: string,
  strokesText = "",
): { ok: true; value: SwimEntry } | { ok: false; error: string } {
  if (!distanceText.trim() || !timeText.trim())
    return { ok: false, error: "Enter both the distance and the time." };
  const distanceM = parseDistance(distanceText);
  if (distanceM === null) return { ok: false, error: "Enter a distance from 10 m to 10,000 m." };
  const timeS = parseTime(timeText);
  if (timeS === null) return { ok: false, error: "Enter the time like 48.20 or 1:05.20." };
  const pace = pacePer100(distanceM, timeS);
  if (pace < MIN_PACE || pace > MAX_PACE)
    return {
      ok: false,
      error: `That time doesn't fit that distance (it would be ${formatPace(pace)} per 100 m). Check both.`,
    };
  let strokeCount: number | null = null;
  if (strokesText.trim()) {
    const n = Number(strokesText.trim());
    if (!Number.isInteger(n) || n < 1 || n > 20_000)
      return { ok: false, error: "Enter the stroke count as a whole number above zero." };
    strokeCount = n;
  }
  return { ok: true, value: { distanceM, timeS, strokeCount } };
}

// A swim logged without a video, as stored (swim_logs/{id}).
export type SwimLog = {
  id: string;
  date: string;
  distanceM: number;
  timeS: number;
  pace: number;
  stroke: string;
  purpose: Purpose | "";
  poolLength: string;
  strokeCount: number | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function parseSwimLog(id: string, raw: unknown): SwimLog | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const distanceM = num(d.distance_m);
  const timeS = num(d.time_s);
  if (!distanceM || !timeS || distanceM <= 0 || timeS <= 0) return null;
  const purpose = str(d.purpose);
  const count = num(d.stroke_count);
  return {
    id: str(d.id) || id,
    date: str(d.date),
    distanceM,
    timeS,
    pace: pacePer100(distanceM, timeS),
    stroke: str(d.stroke),
    purpose: purpose === "sprint" || purpose === "endurance" || purpose === "technique" ? purpose : "",
    poolLength: str(d.pool_length),
    strokeCount: count !== null && Number.isInteger(count) && count > 0 ? count : null,
    notes: str(d.notes),
    createdAt: str(d.created_at),
    updatedAt: str(d.updated_at),
  };
}

// ---------- performance across swims (GET /performance) ----------

export type PerfRecord = {
  id: string;
  source: "video" | "log";
  date: string;
  timeS: number | null; // null: a video whose swim time was never entered (no pace then)
  pace: number | null;
  strokeCount: number | null;
  distancePerStroke: number | null;
  rhythm: number | null;
  label: string;
};
export type PerfGroup = {
  key: string;
  label: string;
  stroke: string;
  distanceM: number;
  purpose: string;
  poolLength: string;
  latest: string;
  records: PerfRecord[];
};
// A swim that is in no group because the swimmer never entered one of the three (Phase 10J):
// listed with what is missing, for the swimmer to add. Nothing is guessed for it.
export type IncompleteSwim = PerfRecord & {
  stroke: string;
  distanceM: number | null;
  purpose: string;
  missing: string[];
};
export type PerfView = { groups: PerfGroup[]; incomplete: IncompleteSwim[] };

function parseRecord(r: unknown): PerfRecord | null {
  if (!r || typeof r !== "object") return null;
  const x = r as Record<string, unknown>;
  const timeS = num(x.time_s);
  const pace = num(x.pace);
  return {
    id: str(x.id),
    source: x.source === "video" ? "video" : "log",
    date: str(x.date),
    timeS,
    pace: timeS === null ? null : pace, // a pace only with a time entered for the swim
    strokeCount: num(x.stroke_count),
    distancePerStroke: num(x.distance_per_stroke),
    rhythm: num(x.rhythm),
    label: str(x.label),
  };
}

export function parsePerformance(raw: unknown): PerfView | null {
  if (!raw || typeof raw !== "object") return null;
  const groups = (raw as { groups?: unknown }).groups;
  if (!Array.isArray(groups)) return null;
  const incomplete = (raw as { incomplete?: unknown }).incomplete;
  return {
    groups: parseGroups(groups),
    incomplete: (Array.isArray(incomplete) ? incomplete : []).flatMap((r): IncompleteSwim[] => {
      const rec = parseRecord(r);
      const x = r as Record<string, unknown>;
      return rec
        ? [
            {
              ...rec,
              stroke: str(x.stroke),
              distanceM: num(x.distance_m),
              purpose: str(x.purpose),
              missing: Array.isArray(x.missing) ? x.missing.map(String) : [],
            },
          ]
        : [];
    }),
  };
}

function parseGroups(groups: unknown[]): PerfGroup[] {
  return groups.flatMap((g): PerfGroup[] => {
    if (!g || typeof g !== "object") return [];
    const o = g as Record<string, unknown>;
    const records = (Array.isArray(o.records) ? o.records : []).flatMap((r): PerfRecord[] => {
      const rec = parseRecord(r);
      return rec ? [rec] : [];
    });
    if (!records.length) return [];
    return [
      {
        key: str(o.key),
        label: str(o.label),
        stroke: str(o.stroke),
        distanceM: num(o.distance_m) ?? 0,
        purpose: str(o.purpose),
        poolLength: str(o.pool_length),
        latest: str(o.latest),
        records,
      },
    ];
  });
}

export type PerfMetric = "pace" | "dps" | "rhythm";

// The metrics a group can show: pace always; distance per stroke only when at least one swim
// has a stroke count; rhythm only when at least one video measured it. Nothing is drawn for
// a metric with no value.
export function availableMetrics(g: PerfGroup): PerfMetric[] {
  const out: PerfMetric[] = ["pace"]; // always offered: a group without times says so
  if (g.records.some((r) => r.distancePerStroke !== null)) out.push("dps");
  if (g.records.some((r) => r.rhythm !== null)) out.push("rhythm");
  return out;
}

export const METRIC_TEXT: Record<PerfMetric, { name: string; unit: string; note: string }> = {
  pace: {
    name: "Pace",
    unit: "/ 100m",
    note: "Time per 100 m from the distance and time you entered. Lower is faster.",
  },
  dps: {
    name: "Distance per stroke",
    unit: "m",
    note: "Distance over the strokes you counted (each arm pull counts as one). Read it with your pace.",
  },
  rhythm: {
    name: "Rhythm",
    unit: "%",
    note: "From video analysis: how evenly one stroke cycle follows the next. Lower means more even.",
  },
};

export const metricValue = (r: PerfRecord, m: PerfMetric): number | null =>
  m === "pace" ? r.pace : m === "dps" ? r.distancePerStroke : r.rhythm;

export function formatMetric(m: PerfMetric, v: number): string {
  if (m === "pace") return formatPace(v);
  if (m === "dps") return v.toFixed(2);
  return v.toFixed(1);
}

// First to latest, in neutral words. A change smaller than a tenth of a second per 100 m (or
// the metric's rounding) is no change.
export function changeText(m: PerfMetric, first: number, last: number): string {
  const step = m === "pace" ? 0.1 : m === "dps" ? 0.01 : 0.1;
  const d = last - first;
  if (Math.abs(d) < step) return "About the same as your first";
  if (m === "pace")
    return `${Math.abs(d) < 60 ? `${Math.abs(d).toFixed(1)} s` : formatPace(Math.abs(d))} ${d < 0 ? "faster" : "slower"} per 100 m than your first`;
  const word = d > 0 ? "higher" : "lower";
  return `${formatMetric(m, Math.abs(d))}${m === "dps" ? " m" : " points"} ${word} than your first`;
}

// Labels for the chart's axis: the day of each swim ("Dec 2"), and when one day has several
// swims, their order that day ("Dec 2 #1", "Dec 2 #2"). Every swim keeps its own point.
export function dayLabels(dates: string[]): string[] {
  const days = dates.map((d) =>
    d ? new Date(`${d}T00:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "Swim",
  );
  const seen: Record<string, number> = {};
  const count = (d: string) => days.filter((x) => x === d).length;
  return days.map((d) => {
    if (count(d) < 2) return d;
    seen[d] = (seen[d] ?? 0) + 1;
    return `${d} #${seen[d]}`;
  });
}
