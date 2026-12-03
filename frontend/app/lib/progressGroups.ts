// Phase 10K: one Progress group = the swimmer's swim distance + stroke + purpose (the Phase 10J
// key), holding every swim of it: logged swims, videos and analysed videos. Built here from the
// two stored views the API already gives (GET /performance: the swims; GET /progress: the
// technique measured in analysed videos), without changing either. Pure: tested in
// tests/progressGroups.test.ts.

import type { ProgressMetric, ProgressPoint, ProgressSeries } from "./history.ts";
import { dayLabels, type PerfGroup, type PerfRecord } from "./swimLog.ts";

export type GroupRow = {
  rowId: string; // the video's id, or "log:<id>" for a swim logged without a video
  source: "video" | "log";
  id: string;
  date: string; // YYYY-MM-DD, the day of the swim
  label: string; // "Dec 2", "Dec 2 #1" when a day has several
  name: string; // the video's file name, "" for a logged swim
  timeS: number | null; // as entered; null when never entered (no pace then)
  pace: number | null;
  distancePerStroke: number | null; // only from a stroke count entered for that swim
  analysed: boolean; // has technique measurements (an analysed video)
};

export type ProgressGroup = {
  key: string;
  label: string;
  rows: GroupRow[];
  series: ProgressSeries | null; // its technique measurements, when an analysed video is in it
  metrics: ProgressMetric[]; // pace (and distance per stroke) first, then the technique ones
};

export const PACE_KEY = "pace";
export const DPS_KEY = "distance_per_stroke";

const dayOf = (iso: string) => (iso || "").slice(0, 10);

// A measurement made of the swimmer's own entries: one point per swim that has the value.
function entryMetric(
  key: string,
  label: string,
  unit: string,
  rows: GroupRow[],
  value: (r: GroupRow) => number | null,
): ProgressMetric | null {
  const points: ProgressPoint[] = rows.flatMap((r) => {
    const v = value(r);
    return v !== null && Number.isFinite(v)
      ? [{ videoId: r.rowId, recordedAt: r.date, value: v, cycles: 0, status: "reliable", reason: "", segment: "" }]
      : [];
  });
  return points.length
    ? { metricKey: key, label, unit, points, referencePoints: [], notes: [], overall: null }
    : null;
}

export function buildGroups(series: ProgressSeries[], perf: PerfGroup[]): ProgressGroup[] {
  const keys = [...new Set([...perf.map((g) => g.key), ...series.map((s) => s.key)])];
  return keys.map((key) => {
    const p = perf.find((g) => g.key === key) ?? null;
    const s = series.find((x) => x.key === key) ?? null;
    const analysed = new Set(s?.sessions.map((v) => v.videoId) ?? []);
    // The swims as /performance lists them (oldest first, same-day in the order added) ...
    const raw: Omit<GroupRow, "label">[] = (p?.records ?? []).map((r: PerfRecord) => ({
      rowId: r.source === "log" ? `log:${r.id}` : r.id,
      source: r.source,
      id: r.id,
      date: r.date,
      name: r.label,
      timeS: r.timeS,
      pace: r.pace,
      distancePerStroke: r.distancePerStroke,
      analysed: r.source === "video" && analysed.has(r.id),
    }));
    // ... and any analysed video it does not list (one row per video, never two).
    for (const v of s?.sessions ?? []) {
      if (raw.some((r) => r.source === "video" && r.id === v.videoId)) continue;
      raw.push({
        rowId: v.videoId,
        source: "video",
        id: v.videoId,
        date: dayOf(v.recordedAt),
        name: "",
        timeS: null,
        pace: null,
        distancePerStroke: null,
        analysed: true,
      });
    }
    const ordered = raw
      .map((r, i) => ({ r, i }))
      .sort((a, b) => (a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : a.i - b.i))
      .map(({ r }) => r);
    const labels = dayLabels(ordered.map((r) => r.date));
    const rows = ordered.map((r, i) => ({ ...r, label: labels[i] }));
    const own = [
      entryMetric(PACE_KEY, "Pace", "pace", rows, (r) => r.pace),
      entryMetric(DPS_KEY, "Distance per stroke", "m/stroke", rows, (r) => r.distancePerStroke),
    ].filter((m): m is ProgressMetric => m !== null);
    return {
      key,
      label: p?.label || s?.label || key,
      rows,
      series: s,
      metrics: [...own, ...(s?.metrics ?? [])],
    };
  });
}

// The first and the latest real value of a measurement in a group, and how many there are. The
// latest is the latest swim that has the value, never a value carried over to a later swim.
export function firstAndLatest(m: ProgressMetric): { first: number; latest: number; count: number } | null {
  if (!m.points.length) return null;
  return { first: m.points[0].value, latest: m.points[m.points.length - 1].value, count: m.points.length };
}
