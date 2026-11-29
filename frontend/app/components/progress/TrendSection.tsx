"use client";

import Link from "next/link";
import { useState } from "react";

import { Disclosure, Segmented } from "@/app/components/kit";
import { SessionChart } from "@/app/components/progress/SessionChart";
import { Badge } from "@/app/components/ui";
import { formatMetric, unitLabel } from "@/app/lib/analysisV1";
import {
  sessionLabels,
  shortMetricLabel,
  stateLabel,
  withUnit,
  type ProgressMetric,
  type ProgressSeries,
} from "@/app/lib/history";

const unitOf = (m: ProgressMetric) => unitLabel[m.unit] ?? m.unit;
const valueOf = (m: ProgressMetric, v: number) =>
  withUnit(formatMetric(v, m.unit), unitOf(m));
const signed = (m: ProgressMetric, v: number) => {
  const text = formatMetric(Math.abs(v), m.unit);
  const sign = Number(text) === 0 ? "" : v > 0 ? "+" : "−";
  return withUnit(`${sign}${text}`, unitOf(m));
};
const clip = (text: string, n = 30) =>
  text.length > n ? `${text.slice(0, n - 1)}…` : text;

// One comparable group: the chart of one measurement over that group's swims, the latest
// value of every measurement, and the swims themselves. Only this group's sessions are on
// the line; a swim where the measurement did not pass its checks is a gap, never a guess.
export function TrendSection({
  series,
  groups,
  onGroup,
  fileNames,
  note,
  goalsNote,
  selected,
  onSelect,
}: {
  series: ProgressSeries;
  groups: { id: string; label: string }[];
  onGroup: (key: string) => void;
  fileNames: Record<string, string>;
  note: string;
  goalsNote: string | null;
  selected: string | null;
  onSelect: (videoId: string) => void;
}) {
  const [metricKey, setMetricKey] = useState<string | null>(null);
  const metric =
    series.metrics.find((m) => m.metricKey === metricKey) ?? series.metrics[0];
  const labels = sessionLabels(series.sessions);
  const groupLabel = groups.find((g) => g.id === series.key)?.label ?? "";
  const one = series.sessions.length === 1;

  const heading = (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold text-slate-900">
          {metric ? metric.label : groupLabel}
        </h2>
        <p className="text-sm text-slate-500">
          {groupLabel}
          {series.camera ? ` · ${series.camera}` : ""} ·{" "}
          {series.sessions.length} {one ? "swim" : "swims"}
        </p>
      </div>
      {groups.length > 1 && (
        <Segmented
          label="Comparable group"
          options={groups}
          value={series.key}
          onChange={onGroup}
        />
      )}
    </div>
  );

  if (!metric)
    return (
      <section className="aq-card p-4 sm:p-6">
        {heading}
        <p className="mt-4 text-sm text-slate-600">
          None of this group&apos;s measurements passed their checks, so nothing
          is drawn.
        </p>
      </section>
    );

  const byVideo = new Map(metric.points.map((p) => [p.videoId, p]));
  const points = series.sessions.map((s, i) => ({
    label: labels[i],
    value: byVideo.get(s.videoId)?.value ?? null,
    detail: clip(fileNames[s.videoId] || labels[i], 26),
  }));
  const measured = series.sessions.filter((s) => byVideo.has(s.videoId));
  const activeId =
    selected && byVideo.has(selected)
      ? selected
      : measured[measured.length - 1].videoId;
  const activeIndex = series.sessions.findIndex((s) => s.videoId === activeId);
  const activeMeasured = measured.findIndex((s) => s.videoId === activeId);
  const previous = activeMeasured > 0 ? measured[activeMeasured - 1] : null;
  const overall = metric.overall;

  return (
    <>
      <section className="aq-card p-4 sm:p-6">
        {heading}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          {series.metrics.length > 1 ? (
            <Segmented
              label="Measurement"
              options={series.metrics.map((m) => ({
                id: m.metricKey,
                label: shortMetricLabel(m),
              }))}
              value={metric.metricKey}
              onChange={setMetricKey}
            />
          ) : (
            <span />
          )}
          <p className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            {overall ? (
              <>
                {overall.change !== null && (
                  <span className="tabular-nums">
                    First to latest {signed(metric, overall.change)}
                  </span>
                )}
                <Badge tone="slate">{stateLabel[overall.state]}</Badge>
              </>
            ) : (
              <Badge tone="slate">
                {one ? "First measurement" : "Measured once"}
              </Badge>
            )}
          </p>
        </div>

        <div key={`${series.key}-${metric.metricKey}`} className="aq-fade mt-3">
          <SessionChart
            points={points}
            unit={unitOf(metric)}
            format={(v) => formatMetric(v, metric.unit)}
            minSpan={(overall?.threshold ?? 0) * 2}
            selected={activeIndex}
            onSelect={(i) => onSelect(series.sessions[i].videoId)}
            ariaLabel={`${metric.label} across ${metric.points.length} ${metric.points.length === 1 ? "swim" : "swims"}: ${metric.points.map((p) => valueOf(metric, p.value)).join(", ")}`}
          />
        </div>

        <div className="aq-card-tint mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3">
          <p className="min-w-0">
            <span className="block truncate text-sm font-medium text-slate-900">
              {labels[activeIndex]}
              {fileNames[activeId] ? ` · ${fileNames[activeId]}` : ""}
            </span>
            <span className="block text-xs text-slate-600 tabular-nums">
              {metric.label}: {valueOf(metric, byVideo.get(activeId)!.value)}
            </span>
          </p>
          <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
            {previous ? (
              <Link
                href={`/compare?a=${previous.videoId}&b=${activeId}`}
                className="inline-flex min-h-10 items-center text-sm font-medium text-sky-700 hover:text-sky-900"
              >
                Compare with the swim before
              </Link>
            ) : (
              one && (
                <span className="text-xs text-slate-500">
                  A second swim filmed the same way starts the line
                </span>
              )
            )}
            <Link
              href={`/history/${activeId}`}
              className="inline-flex min-h-10 items-center rounded-full bg-sky-700 px-4 text-sm font-semibold text-white transition hover:bg-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              Open result
            </Link>
          </span>
        </div>

        <Disclosure title="How to read this" className="-mx-4 mt-2 -mb-3 sm:-mx-5 sm:-mb-4">
          <ul className="space-y-1.5 text-slate-600">
            <li>{note}</li>
            {overall && overall.threshold !== null && (
              <li>
                For {metric.label.toLowerCase()}, differences under{" "}
                {valueOf(metric, overall.threshold)} can&apos;t be told from
                measurement noise.
              </li>
            )}
            {overall?.reasons.map((r) => <li key={r}>{r}</li>)}
            <li>
              A swim with no point did not pass that measurement&apos;s checks.
              Nothing is filled in between swims.
            </li>
            {goalsNote && <li>{goalsNote}</li>}
          </ul>
        </Disclosure>
      </section>

      <section
        aria-label={one ? "This swim's measurements" : "Latest measurements"}
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6"
      >
        {series.metrics.map((m) => {
          const last = m.points[m.points.length - 1];
          return (
            <div key={m.metricKey} className="aq-card flex flex-col p-4">
              <p className="text-xs font-medium text-slate-500">
                {shortMetricLabel(m)}
              </p>
              <p className="mt-1 font-[family-name:var(--font-display)] text-3xl leading-none font-semibold text-slate-900 tabular-nums">
                {formatMetric(last.value, m.unit)}
                {unitOf(m).length <= 2 && (
                  <span className="ml-0.5 text-lg font-medium text-slate-500">
                    {unitOf(m)}
                  </span>
                )}
              </p>
              {unitOf(m).length > 2 && (
                <p className="mt-0.5 text-xs text-slate-500">{unitOf(m)}</p>
              )}
              <p className="mt-auto pt-2 text-[11px] leading-tight text-slate-500">
                {m.overall
                  ? stateLabel[m.overall.state]
                  : one
                    ? "First measurement"
                    : "Measured once"}
              </p>
            </div>
          );
        })}
      </section>

      {!one && (
        <section className="aq-card overflow-hidden">
          <h2 className="px-4 pt-4 text-base font-semibold text-slate-900 sm:px-6 sm:pt-5">
            Swims in this group
          </h2>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-500">
                <tr className="border-b border-slate-200">
                  <th className="py-2 pr-3 pl-4 font-medium sm:pl-6">Swim</th>
                  {series.metrics.map((m) => (
                    <th
                      key={m.metricKey}
                      className={`px-3 py-2 text-right font-medium whitespace-nowrap ${m === metric ? "text-sky-800" : "hidden lg:table-cell"}`}
                    >
                      {shortMetricLabel(m)}
                    </th>
                  ))}
                  <th className="py-2 pr-4 sm:pr-6" />
                </tr>
              </thead>
              <tbody>
                {[...series.sessions].reverse().map((s) => {
                  const i = series.sessions.indexOf(s);
                  const on = s.videoId === activeId;
                  return (
                    <tr
                      key={s.videoId}
                      data-selected={on}
                      onClick={() => onSelect(s.videoId)}
                      className={`cursor-pointer border-b border-slate-100 transition-colors last:border-0 ${on ? "bg-sky-50" : "hover:bg-slate-50"}`}
                    >
                      <td className="w-full max-w-0 py-2.5 pr-3 pl-4 sm:pl-6">
                        <span className="block font-medium text-slate-900">
                          {labels[i]}
                        </span>
                        <span className="block truncate text-xs text-slate-500">
                          {fileNames[s.videoId] ?? ""}
                        </span>
                      </td>
                      {series.metrics.map((m) => {
                        const p = m.points.find((x) => x.videoId === s.videoId);
                        return (
                          <td
                            key={m.metricKey}
                            className={`px-3 py-2.5 text-right whitespace-nowrap tabular-nums ${m === metric ? "font-semibold text-slate-900" : "hidden text-slate-600 lg:table-cell"}`}
                          >
                            {p ? valueOf(m, p.value) : "—"}
                          </td>
                        );
                      })}
                      <td className="py-1 pr-4 text-right sm:pr-6">
                        <Link
                          href={`/history/${s.videoId}`}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex min-h-10 items-center text-sm font-medium text-sky-700 hover:text-sky-900"
                        >
                          Open
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
