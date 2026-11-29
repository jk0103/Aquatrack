"use client";

import Link from "next/link";

import { Metric } from "@/app/components/kit";
import { gradeLabel } from "@/app/lib/analysisV1";
import { type VideoFacts } from "@/app/lib/history";

export type SessionRow = {
  videoId: string;
  date: string; // short date, "" when unknown
  fileName: string;
  facts: VideoFacts | null;
};

const SHOWN = 14; // the most recent analyses that fit side by side

// The deep panel: how much has been analysed, and for each analysis how many of its
// measurements passed their checks. Counts come from the stored summary on each video.
export function Overview({
  analyzed,
  videos,
  groups,
  openCheckpoints,
  rows,
  selected,
  onSelect,
}: {
  analyzed: number;
  videos: number;
  groups: number;
  openCheckpoints: number;
  rows: SessionRow[]; // oldest first
  selected: string | null;
  onSelect: (videoId: string, click: boolean) => void;
}) {
  const counted = rows
    .filter((r) => r.facts && r.facts.metricsReliable !== null)
    .slice(-SHOWN);
  const active =
    counted.find((r) => r.videoId === selected) ?? counted[counted.length - 1];
  const latest = rows[rows.length - 1];
  const cells = Math.max(
    1,
    ...counted.map(
      (r) =>
        r.facts!.metricsTotal ??
        (r.facts!.metricsReliable ?? 0) + (r.facts!.metricsLimited ?? 0),
    ),
  );

  return (
    <section
      aria-label="Overview"
      className="aq-card-deep grid gap-x-10 gap-y-7 px-5 py-9 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center"
    >
      <div className="grid grid-cols-2 gap-x-6 gap-y-6">
        <Metric
          onDeep
          label="Swims analyzed"
          value={analyzed}
          note={videos > analyzed ? `of ${videos} uploaded` : undefined}
        />
        <Metric
          onDeep
          label="Comparable groups"
          value={groups}
          note="two or more swims"
        />
        <Metric onDeep label="Open checkpoints" value={openCheckpoints} />
        <div className="min-w-0">
          <p className="text-xs font-medium text-sky-100/80">Latest tracking</p>
          <p className="mt-1 font-[family-name:var(--font-display)] text-xl leading-tight font-semibold text-white">
            {latest?.facts?.grade ? gradeLabel[latest.facts.grade] : "—"}
          </p>
        </div>
      </div>

      {counted.length > 0 && active && (
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 className="text-sm font-semibold text-white">
              Measurements per swim
            </h2>
            <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-sky-100/80">
              <li className="flex items-center gap-1.5">
                <span className="h-2 w-3 rounded-[3px] bg-[#bae6fd]" />
                Passed checks
              </li>
              <li className="flex items-center gap-1.5">
                <span className="h-2 w-3 rounded-[3px] bg-[#bae6fd]/40" />
                Limited
              </li>
              <li className="flex items-center gap-1.5">
                <span className="h-2 w-3 rounded-[3px] ring-1 ring-white/25 ring-inset" />
                Not measurable
              </li>
            </ul>
          </div>
          <div className="mt-3 flex items-end gap-1.5 sm:gap-2">
            {counted.map((r) => {
              const f = r.facts!;
              const reliable = f.metricsReliable ?? 0;
              const limited = f.metricsLimited ?? 0;
              const total = f.metricsTotal ?? reliable + limited;
              const on = r.videoId === active.videoId;
              return (
                <button
                  key={r.videoId}
                  type="button"
                  aria-pressed={on}
                  aria-label={`${r.date || "Swim"}, ${r.fileName || "video"}: ${reliable} passed their checks, ${limited} limited${f.metricsTotal ? `, of ${f.metricsTotal}` : ""}`}
                  onClick={() => onSelect(r.videoId, true)}
                  onPointerEnter={(e) =>
                    e.pointerType === "mouse" && onSelect(r.videoId, false)
                  }
                  className={`flex min-w-0 flex-1 flex-col-reverse gap-[3px] rounded-lg p-1 transition focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none max-w-12 ${
                    on ? "bg-white/15" : "hover:bg-white/10"
                  }`}
                >
                  {Array.from({ length: cells }, (_, i) => (
                    <span
                      key={i}
                      className={`aq-fade h-2 w-full rounded-[3px] ${
                        i < reliable
                          ? "bg-[#bae6fd]"
                          : i < reliable + limited
                            ? "bg-[#bae6fd]/40"
                            : i < total
                              ? "ring-1 ring-white/25 ring-inset"
                              : ""
                      }`}
                      style={{ animationDelay: `${i * 25}ms` }}
                    />
                  ))}
                </button>
              );
            })}
          </div>
          <div
            role="status"
            className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl bg-white/10 px-3.5 py-2.5 text-sm"
          >
            <p className="min-w-0">
              <span className="block truncate font-medium text-white">
                {active.date || "Swim"}
                {active.fileName ? ` · ${active.fileName}` : ""}
              </span>
              <span className="block text-xs text-sky-100/80 tabular-nums">
                {active.facts!.metricsReliable} passed their checks ·{" "}
                {active.facts!.metricsLimited ?? 0} limited
                {active.facts!.metricsTotal
                  ? ` · of ${active.facts!.metricsTotal}`
                  : ""}
                {active.facts!.grade
                  ? ` · ${gradeLabel[active.facts!.grade]}`
                  : ""}
              </span>
            </p>
            <Link
              href={`/history/${active.videoId}`}
              className="inline-flex min-h-10 shrink-0 items-center rounded-full bg-white px-4 text-sm font-semibold text-[#0c4a6e] transition hover:bg-[#e0f2fe] focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a4a7c] focus-visible:outline-none"
            >
              Open result
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}

// Nothing analysed yet: the same panel, an empty set of axes and the one thing to do.
export function Start({ waiting }: { waiting: number }) {
  const w = 420;
  const h = 190;
  return (
    <section className="aq-card-deep grid items-center gap-8 px-6 py-10 sm:px-10 sm:py-12 lg:grid-cols-2">
      <div>
        <h2 className="text-2xl font-semibold text-white sm:text-3xl">
          Your first swim starts the chart
        </h2>
        <p className="mt-2 max-w-sm text-sm text-sky-100/85">
          Each analysis adds its measurements here. Swims filmed the same way
          share a line.
        </p>
        <Link
          href="/analyze"
          className="mt-5 inline-flex min-h-11 items-center rounded-full bg-white px-6 text-sm font-semibold text-[#0c4a6e] transition hover:bg-[#e0f2fe] focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a4a7c] focus-visible:outline-none"
        >
          Analyze a swim
        </Link>
        {waiting > 0 && (
          <p className="mt-3 text-xs text-sky-100/75">
            {waiting} {waiting === 1 ? "upload is" : "uploads are"} not analyzed
            yet.
          </p>
        )}
      </div>
      {/* Axes only: no line, no points, nothing that could be read as a measurement. */}
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="aq-fade w-full"
        role="img"
        aria-label="An empty chart: no swims analyzed yet"
      >
        {[30, 70, 110, 150].map((y) => (
          <line
            key={y}
            x1="8"
            x2={w - 8}
            y1={y}
            y2={y}
            stroke="rgb(186 230 253 / 0.22)"
            strokeDasharray="3 6"
          />
        ))}
        <line x1="8" x2={w - 8} y1="166" y2="166" stroke="rgb(186 230 253 / 0.45)" />
        {["1st swim", "2nd", "3rd", "4th"].map((label, i) => (
          <g key={label}>
            <line
              x1={60 + i * 100}
              x2={60 + i * 100}
              y1="166"
              y2="171"
              stroke="rgb(186 230 253 / 0.45)"
            />
            <text
              x={60 + i * 100}
              y="186"
              textAnchor="middle"
              fontSize="11"
              fill="rgb(224 242 254 / 0.7)"
            >
              {label}
            </text>
          </g>
        ))}
      </svg>
    </section>
  );
}
