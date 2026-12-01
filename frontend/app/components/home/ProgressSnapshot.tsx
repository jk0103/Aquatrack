"use client";

import Link from "next/link";

import { CardHead } from "@/app/components/home/parts";
import { ChevronIcon } from "@/app/components/icons";
import { TrendChart, type TrendPoint } from "@/app/components/kit";
import { formatMetric, unitLabel } from "@/app/lib/analysisV1";
import {
  indicators,
  sessionLabels,
  shortMetricLabel,
  stateLabel,
  type ProgressMetric,
  type ProgressSeries,
  type ProgressView,
} from "@/app/lib/history";
import type { VideoRecord } from "@/app/lib/videos";

const unitOf = (m: { unit: string }) => unitLabel[m.unit] ?? m.unit;
// The measurements a small card leads with: the Progress page's three indicators (rhythm
// consistency, body position, stroke rate as pace context; lib/history.ts), then the rest as
// the API lists them.
const ordered = (metrics: ProgressMetric[]) => {
  const lead = indicators(metrics).map((x) => x.metric);
  return [...lead, ...metrics.filter((m) => !lead.includes(m))];
};

type Tile = { label: string; value: string; unit?: string; note?: string };

// Progress in brief, leading to the Progress page. With two or more comparable swims: the
// backend's own series (GET /progress), which only joins swims that may share a line. With
// one: that swim's stored measurements as tiles, not a chart with one dot. Words are neutral:
// a number that moved is never called better or worse.
export function ProgressSnapshot({
  latest,
  analyzed,
  progress,
}: {
  latest: VideoRecord;
  analyzed: number;
  progress: ProgressView | "failed" | null;
}) {
  const view = progress && progress !== "failed" ? progress : null;
  const own = view?.series.find((s) => s.sessions.some((v) => v.videoId === latest.id)) ?? null;
  const trendOf = (s: ProgressSeries | null) => (s?.metrics.some((m) => m.points.length > 1) ? s : null);
  // The latest swim's own group when it has a line; otherwise the group with the most swims.
  const trend =
    trendOf(own) ??
    trendOf([...(view?.series ?? [])].sort((a, b) => b.sessions.length - a.sessions.length)[0] ?? null);

  if (trend) return <Trend series={trend} analyzed={analyzed} />;
  return <Baseline latest={latest} analyzed={analyzed} series={own} loading={progress === null} />;
}

function Trend({ series, analyzed }: { series: ProgressSeries; analyzed: number }) {
  const metrics = ordered(series.metrics);
  const lead = metrics.find((m) => m.points.length > 1) ?? metrics[0];
  const rest = metrics.filter((m) => m !== lead && m.points.length > 1).slice(0, 2);
  const labels = sessionLabels(lead.points);
  const points: TrendPoint[] = lead.points.map((p, i) => ({
    label: labels[i],
    value: p.value,
    detail: `${labels[i]} · ${p.cycles} cycles`,
  }));
  const last = lead.points[lead.points.length - 1];
  const others = analyzed - series.sessions.length;
  return (
    <section className="aq-card aq-sky flex h-full flex-col p-4 sm:p-5">
      <CardHead
        title="Progress"
        hint={[series.distance, series.stroke, series.camera].filter(Boolean).join(" · ")}
        href="/progress"
        link="Progress"
      />
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-1">
        <p>
          <span className="block text-xs font-medium text-slate-500">{shortMetricLabel(lead)} · latest</span>
          <span className="font-[family-name:var(--font-display)] text-4xl leading-none font-semibold text-slate-900 tabular-nums">
            {formatMetric(last.value, lead.unit)}
            <span className="ml-1 text-sm font-medium text-slate-500">{unitOf(lead)}</span>
          </span>
        </p>
        {lead.overall && (
          <p className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
            First to latest: {stateLabel[lead.overall.state].toLowerCase()}
          </p>
        )}
      </div>
      <div className="mt-1">
        <TrendChart
          points={points}
          unit={unitOf(lead)}
          format={(v) => formatMetric(v, lead.unit)}
          height={150}
          ariaLabel={`${lead.label} in ${points.length} comparable swims`}
        />
      </div>
      {rest.length > 0 && (
        <ul className="mt-2 space-y-2">
          {rest.map((m) => (
            <li key={m.metricKey} className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2">
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-slate-700">
                {shortMetricLabel(m)}
              </span>
              <Sparkline
                values={m.points.map((p) => p.value)}
                minSpan={(m.overall?.threshold ?? 0) * 2}
                label={`${m.label} in ${m.points.length} swims`}
              />
              <span className="w-20 shrink-0 text-right font-[family-name:var(--font-display)] text-xl leading-tight font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                {formatMetric(m.points[m.points.length - 1].value, m.unit)}
                <span className="ml-1 text-xs font-medium text-slate-500">{unitOf(m)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-auto pt-3 text-xs text-slate-500">
        {series.sessions.length} comparable swims. A change in a number is not a verdict.
        {others > 0 ? ` ${others} other ${others === 1 ? "swim is" : "swims are"} not on this line.` : ""}
      </p>
    </section>
  );
}

// Real values in order, drawn small. No axis: the Progress page has the full chart. The
// height always spans at least a tenth of the values' own size (and twice the smallest
// difference the comparison can tell from noise), so a difference of a frame or two is
// not drawn as a steep line.
function Sparkline({ values, minSpan, label }: { values: number[]; minSpan: number; label: string }) {
  const [w, h, pad] = [84, 32, 5];
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const mid = (hi + lo) / 2;
  const span = Math.max(hi - lo, Math.abs(mid) * 0.1, minSpan, 1e-6);
  const pts = values.map((v, i) => ({
    x: values.length === 1 ? w / 2 : pad + (i * (w - 2 * pad)) / (values.length - 1),
    y: h / 2 - ((v - mid) / span) * (h - 2 * pad),
  }));
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${w} ${h}`} className="h-8 w-[84px] shrink-0">
      <path
        d={pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ")}
        fill="none"
        className="stroke-sky-600"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {pts.length > 0 && (
        <circle cx={pts[pts.length - 1].x} cy={pts[pts.length - 1].y} r="3" className="fill-sky-600" />
      )}
    </svg>
  );
}

function Baseline({
  latest,
  analyzed,
  series,
  loading,
}: {
  latest: VideoRecord;
  analyzed: number;
  series: ProgressSeries | null;
  loading: boolean;
}) {
  const s = latest.summary ?? null;
  const tiles: Tile[] = [];
  // The measurements of this swim as the progress API returns them (each passed its checks).
  for (const m of ordered(series?.metrics ?? []).slice(0, 4)) {
    const p = m.points.find((x) => x.videoId === latest.id);
    if (p) tiles.push({ label: shortMetricLabel(m), value: formatMetric(p.value, m.unit), unit: unitOf(m) });
  }
  // Until that answer is here (or without it), the stroke rate stored on the video itself.
  if (!tiles.length && s && s.cyclesPerMin !== null)
    tiles.push({ label: "Stroke rate", value: s.cyclesPerMin.toFixed(1), unit: "cycles/min" });
  if (s?.cycleCount !== null && s?.cycleCount !== undefined)
    tiles.push({ label: "Cycles", value: String(s.cycleCount), note: "measured" });
  if (s && s.validPosePct !== null)
    tiles.push({ label: "Pose found", value: String(Math.round(s.validPosePct)), unit: "%", note: "of frames" });

  return (
    <Link
      href="/progress"
      className="aq-card aq-lift group flex h-full flex-col p-4 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none sm:p-5"
    >
      <span className="mb-3 flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-lg leading-tight font-semibold text-slate-900">Your measurements</span>
          <span className="mt-0.5 block truncate text-xs text-slate-500">
            {analyzed === 1 ? "From your one analyzed swim" : "From your latest analyzed swim"}
          </span>
        </span>
        <span className="inline-flex min-h-10 shrink-0 items-center gap-0.5 text-sm font-medium text-sky-700 group-hover:text-sky-900">
          Progress <ChevronIcon className="h-4 w-4" />
        </span>
      </span>

      {tiles.length > 0 ? (
        <span className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {tiles.map((t) => (
            <span key={t.label} className="flex min-w-0 flex-col rounded-xl bg-slate-50 px-3 py-2.5">
              <span className="block truncate text-xs font-medium text-slate-500">{t.label}</span>
              <span className="mt-1 block font-[family-name:var(--font-display)] text-[1.7rem] leading-none font-semibold text-slate-900 tabular-nums">
                {t.value}
                {t.unit && t.unit.length <= 2 && (
                  <span className="ml-0.5 text-base font-medium text-slate-500">{t.unit}</span>
                )}
              </span>
              <span className="mt-1 block min-h-3.5 text-[11px] leading-tight text-slate-500">
                {t.unit && t.unit.length > 2 ? t.unit : (t.note ?? "")}
              </span>
            </span>
          ))}
          {loading &&
            tiles.length < 4 &&
            [0, 1].map((i) => (
              <span
                key={i}
                aria-hidden="true"
                className="min-h-[4.75rem] animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none"
              />
            ))}
        </span>
      ) : (
        <span className="block rounded-xl bg-slate-50 px-3 py-4 text-sm text-slate-600">
          {loading ? "Loading your measurements…" : "Not measurable in this swim."}
        </span>
      )}

      <span className="mt-auto block pt-3 text-xs text-slate-500">
        {analyzed === 1
          ? "A baseline. Film the next swim the same way and a trend starts here."
          : "No two of your swims are comparable yet, so there is no line to draw."}
      </span>
    </Link>
  );
}

// No analysed swim yet: the axis the first measurements will sit on, with nothing on it.
export function ProgressEmpty() {
  return (
    <Link
      href="/progress"
      className="aq-card-tint aq-lift group flex h-full flex-col p-4 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none sm:p-5"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="block text-lg leading-tight font-semibold text-slate-900">Progress</span>
        <ChevronIcon className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-sky-700" />
      </span>
      <svg aria-hidden="true" viewBox="0 0 320 96" className="my-4 max-h-32 w-full flex-1 text-sky-600" preserveAspectRatio="xMidYMid meet">
        {[20, 44, 68].map((y) => (
          <line key={y} x1="8" x2="312" y1={y} y2={y} stroke="currentColor" strokeOpacity="0.22" strokeDasharray="3 6" />
        ))}
        <line x1="8" x2="312" y1="84" y2="84" stroke="currentColor" strokeOpacity="0.45" />
        {[46, 122, 198, 274].map((x) => (
          <g key={x}>
            <line x1={x} x2={x} y1="84" y2="89" stroke="currentColor" strokeOpacity="0.45" />
            <circle cx={x} cy="44" r="6" fill="none" stroke="currentColor" strokeOpacity="0.5" strokeDasharray="3 3" strokeWidth="1.5" />
          </g>
        ))}
      </svg>
      <span className="block text-sm text-slate-600">
        Nothing measured yet. Each analyzed swim adds its own measurements here.
      </span>
    </Link>
  );
}
