"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Disclosure } from "@/app/components/kit";
import { Badge } from "@/app/components/ui";
import {
  formatMetric,
  gradeLabel,
  gradeTone,
  groupTitle,
  statusLabel,
  unitLabel,
  type MetricGroup,
  type MetricV1,
} from "@/app/lib/analysisV1";
import { loadAnalysis } from "@/app/lib/analysisLoad";
import {
  shortMetricLabel,
  tileGrid,
  type ProgressMetric,
  type VideoFacts,
} from "@/app/lib/history";

const ORDER: MetricGroup[] = ["timing", "body", "arm", "consistency"];

type Tile = {
  key: string;
  label: string;
  value: number | null;
  unit: string;
  status: MetricV1["status"];
  cycles: number;
  reason: string;
};

function TileView({ t, className }: { t: Tile; className: string }) {
  const unit = unitLabel[t.unit] ?? t.unit;
  const inline = unit.length <= 2;
  const status = (
    <>
      {t.status === "limited" && (
        <>
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
          <span className="font-medium text-amber-800 dark:text-amber-300">
            {statusLabel.limited}
          </span>
        </>
      )}
      {t.status === "unavailable" && statusLabel.unavailable}
      {t.status === "reliable" &&
        (t.cycles > 0
          ? `From ${t.cycles} ${t.cycles === 1 ? "cycle" : "cycles"}`
          : statusLabel.reliable)}
    </>
  );
  const number = t.value === null ? "—" : formatMetric(t.value, t.unit);
  const tone = t.value === null ? "text-slate-400" : "text-slate-900";
  return (
    <div
      data-status={t.status}
      className={`min-w-0 rounded-xl bg-slate-50 px-3.5 py-2.5 sm:p-3.5 ${className}`}
    >
      {/* A phone: one row per measurement, the value on the right. */}
      <div className="flex items-center justify-between gap-3 sm:hidden">
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-700">{t.label}</p>
          <p className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-500">
            {status}
          </p>
        </div>
        <p
          className={`shrink-0 text-right font-[family-name:var(--font-display)] text-2xl leading-none font-semibold tabular-nums ${tone}`}
        >
          {number}
          {t.value !== null && (
            <span
              className={`font-sans font-medium text-slate-500 ${inline ? "ml-0.5 text-base" : "mt-0.5 block text-[11px]"}`}
            >
              {unit}
            </span>
          )}
        </p>
      </div>
      <div className="hidden h-full flex-col sm:flex">
        <p className="text-xs font-medium text-slate-500">{t.label}</p>
        <p
          className={`mt-1 font-[family-name:var(--font-display)] text-3xl leading-none font-semibold tabular-nums ${tone}`}
        >
          {number}
          {t.value !== null && inline && (
            <span className="ml-0.5 text-lg font-medium text-slate-500">{unit}</span>
          )}
        </p>
        {t.value !== null && !inline && (
          <p className="mt-0.5 text-xs text-slate-500">{unit}</p>
        )}
        <p className="mt-auto flex items-center gap-1.5 pt-2.5 text-[11px] leading-tight text-slate-500">
          {status}
        </p>
      </div>
    </div>
  );
}

// One swim's whole stored measurement set, grouped the way the analysis groups it. Read
// from that swim's own analysis document: a limited value is marked, a missing one is "—"
// with the stored reason one tap away. Until (or unless) the document can be read, the
// values the progress API returned for this swim are shown instead.
export function SwimMeasurements({
  videoId,
  facts,
  title,
  fallback,
  embedded = false,
}: {
  videoId: string;
  facts: VideoFacts | null;
  title: string; // "Nov 30 · file name"
  fallback: ProgressMetric[];
  // Phase 10J: shown inside the group's layout (a fold under the swims): no card, heading or
  // "Open result" of its own, which the layout already has.
  embedded?: boolean;
}) {
  const analysisId = facts?.analysisId ?? null;
  const [loaded, setLoaded] = useState<{ id: string; metrics: MetricV1[] } | null>(null);
  useEffect(() => {
    if (!analysisId) return;
    let live = true;
    loadAnalysis(videoId, analysisId)
      .then((a) => live && setLoaded({ id: videoId, metrics: a?.metrics ?? [] }))
      .catch(() => live && setLoaded({ id: videoId, metrics: [] }));
    return () => {
      live = false;
    };
  }, [videoId, analysisId]);

  const metrics = loaded?.id === videoId ? loaded.metrics : [];
  const groups = ORDER.map((g) => ({
    id: g,
    tiles: metrics
      .filter((m) => m.group === g)
      .map(
        (m): Tile => ({
          key: m.key,
          label: shortMetricLabel({ metricKey: m.key, label: m.label }),
          value: m.value,
          unit: m.unit,
          status: m.status,
          cycles: m.cycles,
          reason: m.reason || m.limitations[0] || "",
        }),
      ),
  })).filter((g) => g.tiles.length > 0);
  // Until the analysis document is read: the values the progress API returned for this swim,
  // a limited one marked with its reason (Phase 10J), never as if it had passed.
  const flat: Tile[] = fallback.flatMap((m) => {
    const p =
      m.points.find((x) => x.videoId === videoId) ??
      m.referencePoints.find((x) => x.videoId === videoId);
    return p
      ? [
          {
            key: m.metricKey,
            label: shortMetricLabel(m),
            value: p.value,
            unit: m.unit,
            status: p.status,
            cycles: p.cycles,
            reason: p.reason,
          },
        ]
      : [];
  });
  const noted = groups
    .flatMap((g) => g.tiles)
    .filter((t) => t.status !== "reliable" && t.reason);
  const limited = noted.filter((t) => t.status === "limited").length;
  const missing = noted.length - limited;
  const flatGrid = tileGrid(flat.length);

  return (
    <section
      aria-label="This swim's measurements"
      className={embedded ? "" : "aq-card p-4 sm:p-6"}
      data-swim-measurements
    >
      <div className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-3 ${embedded ? "hidden" : ""}`}>
        <div className="min-w-0">
          <h2 className="text-xl font-semibold text-slate-900">
            This swim&apos;s measurements
          </h2>
          <p className="truncate text-sm text-slate-500">{title}</p>
        </div>
        <div className="flex items-center gap-3">
          {facts?.grade && (
            <Badge tone={gradeTone[facts.grade]}>{gradeLabel[facts.grade]}</Badge>
          )}
          <Link
            href={`/history/${videoId}`}
            className="inline-flex min-h-10 items-center rounded-full bg-sky-700 px-4 text-sm font-semibold text-white transition hover:bg-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            Open result
          </Link>
        </div>
      </div>

      {groups.length > 0 ? (
        <div className={`aq-fade flex flex-wrap gap-x-8 gap-y-6 ${embedded ? "" : "mt-5"}`}>
          {groups.map((g) => {
            const grid = tileGrid(g.tiles.length);
            return (
              <div
                key={g.id}
                role="group"
                aria-label={groupTitle[g.id]}
                className="min-w-0"
                style={{ flex: `${g.tiles.length} 1 ${g.tiles.length * 132}px` }}
              >
                <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                  <span aria-hidden="true" className="h-3.5 w-1 rounded-full bg-sky-500" />
                  {groupTitle[g.id]}
                </h3>
                <div className={`mt-2.5 flex flex-col gap-2 sm:grid sm:gap-2.5 ${grid.grid}`}>
                  {g.tiles.map((t, i) => (
                    <TileView key={t.key} t={t} className={grid.span(i)} />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : analysisId && loaded?.id !== videoId ? (
        <div className="mt-5 h-40" aria-busy="true" />
      ) : flat.length > 0 ? (
        <div className={`aq-fade mt-5 flex flex-col gap-2 sm:grid sm:gap-2.5 ${flatGrid.grid}`}>
          {flat.map((t, i) => (
            <TileView key={t.key} t={t} className={flatGrid.span(i)} />
          ))}
        </div>
      ) : (
        <p className="mt-4 text-sm text-slate-600">
          None of this swim&apos;s measurements passed their checks.
        </p>
      )}

      <div className={`aq-card-tint mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 ${embedded ? "hidden" : ""}`}>
        <p className="flex min-w-0 items-center gap-3 text-sm text-slate-700">
          <svg viewBox="0 0 64 20" className="h-5 w-16 shrink-0" aria-hidden="true">
            <line x1="2" x2="62" y1="10" y2="10" className="stroke-sky-300" strokeDasharray="2 4" />
            <circle cx="8" cy="10" r="4" className="fill-sky-600" />
            {[24, 40, 56].map((cx) => (
              <circle
                key={cx}
                cx={cx}
                cy="10"
                r="3.5"
                fill="none"
                className="stroke-sky-400"
                strokeDasharray="2 2.5"
              />
            ))}
          </svg>
          Another swim of the same distance, stroke and purpose continues the line
        </p>
        <Link
          href="/analyze"
          className="inline-flex min-h-10 items-center text-sm font-medium text-sky-700 hover:text-sky-900"
        >
          Add a swim
        </Link>
      </div>

      {noted.length > 0 && (
        <Disclosure
          title="Why some are limited or missing"
          hint={[
            limited ? `${limited} limited` : "",
            missing ? `${missing} not measurable` : "",
          ]
            .filter(Boolean)
            .join(" · ")}
          className="-mx-4 mt-2 -mb-3 sm:-mx-5 sm:-mb-4"
        >
          <ul className="space-y-1.5 text-slate-600">
            {noted.map((t) => (
              <li key={t.key}>
                <span className="font-medium text-slate-900">{t.label}:</span> {t.reason}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </section>
  );
}
