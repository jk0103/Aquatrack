"use client";

import Link from "next/link";
import { useState } from "react";

import { Disclosure, Segmented } from "@/app/components/kit";
import { SessionChart } from "@/app/components/progress/SessionChart";
import { Sparkline } from "@/app/components/progress/Sparkline";
import { SwimMeasurements } from "@/app/components/progress/SwimMeasurements";
import { Badge } from "@/app/components/ui";
import { formatMetric, gradeLabel, gradeTone, unitLabel } from "@/app/lib/analysisV1";
import {
  SWIM_KIND,
  indicators,
  missingIndicators,
  sessionLabels,
  shortMetricLabel,
  stateLabel,
  statusCounts,
  withUnit,
  type ProgressMetric,
  type ProgressSeries,
  type VideoFacts,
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
const NO_VALUE =
  "No value: this measurement did not pass its checks in this swim. The swim's result gives the reason.";

// One comparable group. With two or more swims: a card per measurement (latest value, a
// small line of the group's own values, the API's neutral word for the change), the chart
// of the chosen measurement beside the chosen swim, and the swims as a table. With one
// swim there is no line to draw, so that swim's whole measurement set is shown instead.
// Only this group's sessions share a line; a swim where a measurement did not pass its
// checks is a gap, never a guess.
export function TrendSection({
  series,
  groups,
  onGroup,
  fileNames,
  facts,
  note,
  goalsNote,
  selected,
  onSelect,
}: {
  series: ProgressSeries;
  groups: { id: string; label: string }[];
  onGroup: (key: string) => void;
  fileNames: Record<string, string>;
  facts: Record<string, VideoFacts>;
  note: string;
  goalsNote: string | null;
  selected: string | null;
  onSelect: (videoId: string) => void;
}) {
  const [metricKey, setMetricKey] = useState<string | null>(null);
  // Phase 10F: three indicators lead (lib/history.ts, indicators); the rest of the group's
  // measurements stay one click away. The chosen one opens first.
  const lead = indicators(series.metrics);
  const others = series.metrics.filter((m) => !lead.some((x) => x.metric === m));
  const missing = missingIndicators(series.metrics);
  const metric =
    series.metrics.find((m) => m.metricKey === metricKey) ?? lead[0]?.metric ?? series.metrics[0];
  const labels = sessionLabels(series.sessions);
  const groupLabel = groups.find((g) => g.id === series.key)?.label ?? "";
  const one = series.sessions.length === 1;
  const groupSwitch = groups.length > 1 && (
    <Segmented
      label="Comparable group"
      options={groups}
      value={series.key}
      onChange={onGroup}
    />
  );

  if (one) {
    const only = series.sessions[0];
    return (
      <>
        {groupSwitch && <div className="flex justify-end">{groupSwitch}</div>}
        <SwimMeasurements
          videoId={only.videoId}
          facts={facts[only.videoId] ?? null}
          title={[
            labels[0],
            fileNames[only.videoId],
            groupLabel,
            series.camera,
          ]
            .filter(Boolean)
            .join(" · ")}
          fallback={series.metrics}
        />
      </>
    );
  }

  const heading = (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0">
        <h2 className="text-xl font-semibold text-slate-900">{groupLabel}</h2>
        <p className="text-sm text-slate-500">
          {series.camera ? `${series.camera} · ` : ""}
          {series.sessions.length} swims filmed the same way
          {SWIM_KIND[series.swimType] ? `, all ${SWIM_KIND[series.swimType].toLowerCase()}` : ""}
        </p>
      </div>
      {groupSwitch}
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
  const activePoint = byVideo.get(activeId)!;
  const activeFacts = facts[activeId] ?? null;
  const counts = statusCounts(activeFacts);
  const overall = metric.overall;

  return (
    <>
      <section aria-label="Measurements in this group" className="space-y-4">
        {heading}
        <div
          role="radiogroup"
          aria-label="Measurement"
          onKeyDown={(e) => {
            // arrow keys move the choice, as in any radio group
            if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(e.key)) return;
            e.preventDefault();
            const all = [...lead.map((x) => x.metric), ...others];
            const at = all.indexOf(metric!);
            const step = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : -1;
            const next = all[(at + step + all.length) % all.length];
            setMetricKey(next.metricKey);
            requestAnimationFrame(() =>
              document.querySelector<HTMLElement>(`[data-metric-card="${next.metricKey}"]`)?.focus(),
            );
          }}
          className="space-y-3"
        >
          <div className={`grid gap-3 ${lead.length + missing.length >= 3 ? "sm:grid-cols-3" : "sm:grid-cols-2"}`}>
            {lead.map(({ metric: m, title, about }) => {
              const last = m.points[m.points.length - 1];
              const on = m === metric;
              const own = new Map(m.points.map((p) => [p.videoId, p.value]));
              const state = m.overall ? stateLabel[m.overall.state] : "Measured once";
              return (
                <button
                  key={m.metricKey}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  tabIndex={on ? 0 : -1}
                  data-metric-card={m.metricKey}
                  data-active={on}
                  aria-label={`${title}, ${shortMetricLabel(m)}: latest ${valueOf(m, last.value)}, ${state.toLowerCase()}${m.overall && m.overall.change !== null ? `, first to latest ${signed(m, m.overall.change)}` : ""}`}
                  onClick={() => setMetricKey(m.metricKey)}
                  className="aq-card aq-metric flex min-w-0 flex-col p-4 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className={`text-sm font-semibold ${on ? "text-sky-800 dark:text-[#bae6fd]" : "text-slate-800"}`}>
                      {title}
                    </span>
                    {on && (
                      <span className="rounded-full bg-sky-600 px-2 py-0.5 text-[10px] font-semibold text-white">
                        Shown below
                      </span>
                    )}
                  </span>
                  <span className="text-xs text-slate-500">{shortMetricLabel(m)}</span>
                  <span className="mt-2 font-[family-name:var(--font-display)] text-3xl leading-none font-semibold text-slate-900 tabular-nums">
                    {formatMetric(last.value, m.unit)}
                    <span className="ml-1 text-base font-medium text-slate-500">{unitOf(m)}</span>
                  </span>
                  <span className="mt-2 block h-8">
                    <Sparkline
                      values={series.sessions.map((s) => own.get(s.videoId) ?? null)}
                      minSpan={(m.overall?.threshold ?? 0) * 2}
                      active={on}
                    />
                  </span>
                  <span className="mt-2 block text-[11px] leading-tight text-slate-500">
                    {m.overall && m.overall.change !== null && (
                      <span className="block font-medium text-slate-700 tabular-nums">
                        {signed(m, m.overall.change)} since first
                      </span>
                    )}
                    <span className="block">{state}</span>
                  </span>
                  <span className="mt-2 block text-xs text-slate-600">{about}</span>
                </button>
              );
            })}
            {missing.map((x) => (
              <div
                key={x.title}
                data-indicator-missing={x.title}
                className="flex min-w-0 flex-col rounded-[1.25rem] border border-dashed border-sky-200 bg-white/50 p-4 dark:border-white/15 dark:bg-white/5"
              >
                <span className="text-sm font-semibold text-slate-800">{x.title}</span>
                <span className="mt-2 font-[family-name:var(--font-display)] text-xl font-semibold text-slate-400">
                  No value yet
                </span>
                <span className="mt-2 text-xs text-slate-600">{x.why}</span>
              </div>
            ))}
          </div>
          {others.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-xs font-medium text-slate-500">Other measurements</span>
              {others.map((m) => {
                const on = m === metric;
                return (
                  <button
                    key={m.metricKey}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    tabIndex={on ? 0 : -1}
                    data-metric-card={m.metricKey}
                    data-active={on}
                    onClick={() => setMetricKey(m.metricKey)}
                    className={`min-h-9 rounded-full px-3 text-xs font-medium ring-1 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 ${
                      on
                        ? "bg-sky-600 text-white ring-sky-600"
                        : "bg-white/80 text-slate-700 ring-slate-200 hover:bg-sky-50 hover:ring-sky-300 dark:bg-white/10 dark:text-[#e2e8f0] dark:ring-white/15"
                    }`}
                  >
                    {shortMetricLabel(m)}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="aq-card p-4 sm:p-6">
        <div className="grid gap-x-8 gap-y-5 xl:grid-cols-12">
          <div className="min-w-0 xl:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <h2 className="text-xl font-semibold text-slate-900">{metric.label}</h2>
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
                  <Badge tone="slate">Measured once</Badge>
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
                height={260}
              />
            </div>
          </div>

          <div
            role="status"
            aria-label="Selected swim"
            className="aq-card-tint flex min-w-0 flex-col gap-3 p-4 xl:col-span-4"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-slate-900">{labels[activeIndex]}</p>
              <p className="truncate text-xs text-slate-600">
                {fileNames[activeId] ?? ""}
              </p>
            </div>
            <div>
              <p className="text-xs font-medium text-slate-500">
                {shortMetricLabel(metric)}
              </p>
              <p className="font-[family-name:var(--font-display)] text-4xl leading-none font-semibold text-slate-900 tabular-nums">
                {formatMetric(activePoint.value, metric.unit)}
                <span className="ml-1 text-base font-medium text-slate-500">
                  {unitOf(metric)}
                </span>
              </p>
              {activePoint.cycles > 0 && (
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  From {activePoint.cycles}{" "}
                  {activePoint.cycles === 1 ? "cycle" : "cycles"}
                </p>
              )}
            </div>
            {(activeFacts?.grade || counts) && (
              <div className="space-y-2">
                {counts && (
                  <div>
                    <div
                      role="img"
                      aria-label={`${counts.reliable} measurements passed their checks, ${counts.limited} limited${counts.missing !== null ? `, ${counts.missing} not measurable` : ""}`}
                      className="flex gap-[3px]"
                    >
                      {Array.from(
                        { length: counts.total ?? counts.reliable + counts.limited },
                        (_, i) => (
                          <span
                            key={i}
                            className={`h-2 flex-1 rounded-[3px] ${
                              i < counts.reliable
                                ? "bg-sky-600"
                                : i < counts.reliable + counts.limited
                                  ? "bg-sky-600/35"
                                  : "ring-1 ring-slate-300 ring-inset"
                            }`}
                          />
                        ),
                      )}
                    </div>
                    <p className="mt-1.5 text-xs text-slate-600 tabular-nums">
                      {counts.reliable} passed checks · {counts.limited} limited
                      {counts.missing !== null
                        ? ` · ${counts.missing} not measurable`
                        : ""}
                    </p>
                  </div>
                )}
                {activeFacts?.grade && (
                  <Badge tone={gradeTone[activeFacts.grade]}>
                    {gradeLabel[activeFacts.grade]}
                  </Badge>
                )}
              </div>
            )}
            <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
              <Link
                href={`/history/${activeId}`}
                className="inline-flex min-h-10 items-center rounded-full bg-sky-700 px-4 text-sm font-semibold text-white transition hover:bg-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                Open result
              </Link>
              {previous && (
                <Link
                  href={`/compare?a=${previous.videoId}&b=${activeId}`}
                  className="inline-flex min-h-10 items-center text-sm font-medium text-sky-700 hover:text-sky-900"
                >
                  Compare with the swim before
                </Link>
              )}
            </div>
          </div>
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

      <section className="aq-card overflow-hidden">
        <h2 className="px-4 pt-4 text-base font-semibold text-slate-900 sm:px-6 sm:pt-5">
          Swims in this group
        </h2>
        <table className="mt-2 w-full table-fixed text-left text-sm">
          <thead className="text-xs text-slate-500">
            <tr className="border-b border-slate-200">
              <th className="py-2 pr-3 pl-4 font-medium sm:pl-6 xl:w-[30%]">Swim</th>
              {series.metrics.map((m) => (
                <th
                  key={m.metricKey}
                  className={`px-2 py-2 text-right font-medium ${m === metric ? "w-28 text-sky-800 xl:w-auto" : "hidden xl:table-cell"}`}
                >
                  {shortMetricLabel(m)}
                  <span className="hidden font-normal text-slate-400 xl:block">
                    {unitOf(m)}
                  </span>
                </th>
              ))}
              <th className="w-16 py-2 pr-4 sm:w-20 sm:pr-6" />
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
                  <td className="py-2.5 pr-3 pl-4 sm:pl-6">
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
                        className={`px-2 py-2.5 text-right whitespace-nowrap tabular-nums ${m === metric ? "font-semibold text-slate-900" : "hidden text-slate-600 xl:table-cell"}`}
                      >
                        {p ? (
                          <>
                            <span className="xl:hidden">{valueOf(m, p.value)}</span>
                            <span className="hidden xl:inline">
                              {formatMetric(p.value, m.unit)}
                            </span>
                          </>
                        ) : (
                          <span title={NO_VALUE} aria-label={NO_VALUE} className="text-slate-400">
                            —
                          </span>
                        )}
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
      </section>
    </>
  );
}
