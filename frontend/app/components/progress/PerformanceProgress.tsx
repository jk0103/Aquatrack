"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useUser } from "@/app/components/AppShell";
import { SessionChart } from "@/app/components/progress/SessionChart";
import { SWIMS_CHANGED, SwimsNeedingDetails } from "@/app/components/progress/SwimDetails";
import { LoadingState } from "@/app/components/ui";
import {
  availableMetrics,
  changeText,
  dayLabels,
  formatMetric,
  formatPace,
  formatTime,
  METRIC_TEXT,
  metricValue,
  type PerfMetric,
  type PerfView,
} from "@/app/lib/swimLog";
import { fetchPerformance } from "@/app/lib/swimLogApi";

// Progress across the swimmer's own swims (Phase 10G, groups since 10J): one group at a time,
// its swim distance, stroke and purpose ("50 m · Freestyle · Sprint"), with a single "Change"
// control; pace for every swim with a distance and a time (video or not), distance per stroke
// only where strokes were counted, rhythm only where a video measured it. One swim is one point;
// nothing is filled in for a swim that lacks a value. Swims missing one of the three entries are
// listed apart, for the swimmer to complete.
export function PerformanceProgress() {
  const user = useUser();
  const [view, setView] = useState<PerfView | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [metric, setMetric] = useState<PerfMetric>("pace");
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<number | null>(null);

  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    let live = true;
    const load = () =>
      fetchPerformance().then((res) => {
        if (!live) return;
        if (res.ok) setView(res.data);
        else setError(res.error);
      });
    load();
    // details added to a swim below move it into its group without a reload
    window.addEventListener(SWIMS_CHANGED, load);
    return () => {
      live = false;
      window.removeEventListener(SWIMS_CHANGED, load);
    };
  }, [uid]);

  if (error)
    return (
      <section className="aq-card p-5">
        <p role="alert" className="text-sm text-red-700">
          Couldn&apos;t load your swims. {error}
        </p>
      </section>
    );
  if (view === undefined)
    return (
      <section className="aq-card p-5">
        <LoadingState label="Loading your swims…" />
      </section>
    );
  const groups = view?.groups ?? [];
  const needing = <SwimsNeedingDetails swims={view?.incomplete ?? []} />;
  if (groups.length === 0)
    return (
      <>
      <section className="aq-card aq-sky flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6" data-performance-empty>
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Your pace</h2>
          <p className="mt-0.5 text-sm text-slate-600">Add a swim with its distance and time to start your pace line.</p>
        </div>
        <Link href="/analyze?mode=log" className="inline-flex min-h-11 items-center rounded-full bg-sky-700 px-5 text-sm font-semibold text-white hover:bg-sky-800">
          Log a swim
        </Link>
      </section>
      {needing}
      </>
    );

  const group = groups.find((g) => g.key === key) ?? groups[0];
  const metrics = availableMetrics(group);
  const m = metrics.includes(metric) ? metric : "pace";
  const text = METRIC_TEXT[m];
  const withValue = group.records.filter((r) => metricValue(r, m) !== null);
  const values = withValue.map((r) => metricValue(r, m) as number);
  const latest = withValue[withValue.length - 1];
  const labels = dayLabels(withValue.map((r) => r.date));
  const points = withValue.map((r, i) => ({
    label: labels[i],
    value: metricValue(r, m),
    detail: `${r.timeS !== null ? formatTime(r.timeS) : "time not entered"} · ${r.source === "video" ? "with video" : "no video"}`,
  }));
  const shown = picked !== null && picked < withValue.length ? picked : withValue.length - 1;
  const videos = group.records.filter((r) => r.source === "video").length;

  return (
    <>
    <section aria-label="Your swims over time" className="aq-card aq-sky p-4 sm:p-6" data-performance>
      <div className="relative flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900" data-context>
          {group.label}
        </h2>
        {groups.length > 1 && (
          <button
            type="button"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
            aria-controls="perf-groups"
            data-change
            className="inline-flex min-h-9 items-center gap-1 rounded-full bg-white px-3.5 text-sm font-semibold text-sky-800 ring-1 ring-sky-200 hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none dark:bg-white/10 dark:text-[#bae6fd] dark:ring-white/15"
          >
            Change
            <svg viewBox="0 0 20 20" className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="m5 7.5 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
        {open && (
          <div
            id="perf-groups"
            role="radiogroup"
            aria-label="Compare swims of"
            className="aq-pop absolute top-full left-0 z-20 mt-2 w-[min(22rem,calc(100vw-3rem))] rounded-2xl bg-white p-2 shadow-xl ring-1 ring-sky-100 dark:bg-[#0f1d31] dark:ring-white/10"
          >
            {groups.map((g) => {
              const on = g.key === group.key;
              return (
                <button
                  key={g.key}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => {
                    setKey(g.key);
                    setPicked(null);
                    setOpen(false);
                  }}
                  className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 text-left text-sm focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none ${
                    on ? "bg-sky-50 font-semibold text-sky-900 dark:bg-sky-400/15 dark:text-[#e0f2fe]" : "text-slate-700 hover:bg-slate-50 dark:hover:bg-white/5"
                  }`}
                >
                  <span className="min-w-0">{g.label}</span>
                  <span className="shrink-0 text-xs text-slate-500 tabular-nums">
                    {g.records.length} {g.records.length === 1 ? "swim" : "swims"}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {metrics.length > 1 && (
        <div role="radiogroup" aria-label="Measure" className="mt-3 flex flex-wrap gap-1.5" data-metric-tabs>
          {metrics.map((x) => (
            <button
              key={x}
              type="button"
              role="radio"
              aria-checked={x === m}
              onClick={() => {
                setMetric(x);
                setPicked(null);
              }}
              className={`min-h-9 rounded-full px-3.5 text-sm font-medium ring-1 transition focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none ${
                x === m ? "bg-sky-700 text-white ring-sky-700" : "bg-white/80 text-slate-700 ring-slate-200 hover:ring-sky-300 dark:bg-white/10 dark:text-[#e2e8f0] dark:ring-white/15"
              }`}
            >
              {METRIC_TEXT[x].name}
            </button>
          ))}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <p>
          <span className="block text-xs font-medium text-slate-500">{text.name} · latest</span>
          {latest ? (
            <span className="font-display text-4xl leading-none font-semibold text-slate-900 tabular-nums" data-latest-value>
              {formatMetric(m, metricValue(latest, m) as number)}
              <span className="ml-1 text-base font-medium text-slate-500">{text.unit}</span>
            </span>
          ) : (
            <span className="font-display text-2xl leading-none font-semibold text-slate-400" data-latest-value>
              No value
            </span>
          )}
        </p>
        {values.length === 1 && (
          <p className="rounded-full bg-white/80 px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-sky-100 dark:bg-white/10 dark:ring-white/10" data-change-text>
            Measured once
          </p>
        )}
        {values.length > 1 && (
          <p className="rounded-full bg-white/80 px-3 py-1 text-sm font-medium text-slate-700 ring-1 ring-sky-100 dark:bg-white/10 dark:ring-white/10" data-change-text>
            {changeText(m, values[0], values[values.length - 1])}
          </p>
        )}
      </div>

      {withValue.length > 0 ? (
        <div key={`${group.key}-${m}`} className="aq-fade mt-3" data-perf-chart>
          <SessionChart
            points={points}
            unit={text.unit}
            format={(v) => formatMetric(m, v)}
            minSpan={m === "pace" ? 4 : m === "dps" ? 0.2 : 2}
            selected={shown}
            onSelect={setPicked}
            ariaLabel={`${text.name} in ${withValue.length} swims: ${values.map((v) => formatMetric(m, v)).join(", ")}`}
            height={240}
            tickFormat={m === "pace" ? (v) => formatPace(v).replace(/\.0$/, "") : undefined}
          />
        </div>
      ) : (
        <div className="mt-3 flex h-[240px] items-center justify-center rounded-2xl border border-dashed border-sky-200 bg-white/50 px-6 text-center text-sm text-slate-600 dark:border-white/15 dark:bg-white/5" data-perf-empty>
          {m === "pace"
            ? "No swim time was entered for these swims, so there is no pace to draw."
            : "None of these swims has this value."}
        </div>
      )}

      <p className="mt-3 text-xs text-slate-500">
        {group.records.length} {group.records.length === 1 ? "swim" : "swims"}
        {videos > 0 ? `, ${videos} with video` : ""}
        {withValue.length < group.records.length
          ? `, ${group.records.length - withValue.length} without this value`
          : ""}
        . {text.note}
        {values.length === 1 ? " One swim is one point: another swim of this group continues it." : ""}
      </p>
    </section>
    {needing}
    </>
  );
}
