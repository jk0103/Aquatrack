"use client";

import Link from "next/link";
import { useState } from "react";

import { statusNote, swimDate, swimFigures, StatusDot, SwimTile } from "@/app/components/history/SwimTile";
import { useSwimThumb } from "@/app/components/history/useSwimThumb";
import { useAdvice } from "@/app/components/home/useHomeData";
import { ChevronIcon } from "@/app/components/icons";
import type { Advice } from "@/app/lib/advice";
import { statusLabel, type VideoRecord } from "@/app/lib/videos";

// What the stored advice document says, in one line. Stored words only: the first
// suggestion's own title, or the AI's own summary when it suggested nothing. Phase 10F: no
// label naming which part of the software wrote it; how sure it is stays on the result page.
// Reading the document calls no model.
function coachingLine(advice: Advice): { label: string; text: string; more: number } | null {
  if (advice.source !== "ai") return { label: "", text: "AI coaching wasn't run for this video.", more: 0 };
  const first = advice.suggestions[0];
  if (first) {
    return { label: "First thing to review", text: first.title, more: advice.suggestions.length - 1 };
  }
  return advice.summary ? { label: "AI coaching", text: advice.summary, more: 0 } : null;
}

// The newest finished analysis: the swimmer's own stored frame (when there is one), the
// numbers stored with the result, and the coaching in one line. The whole card opens the result.
export function LatestAnalysis({ video }: { video: VideoRecord }) {
  const advice = useAdvice(video);
  const figures = swimFigures(video).filter((f) => f.label !== "Your time");
  const note = statusNote(video);
  const line = advice ? coachingLine(advice) : null;
  // The picture side is wide when the swim has a stored frame to show, and a narrow labelled
  // tile when it has none (the same read SwimTile makes; answers are shared).
  const { tile, thumb } = useSwimThumb(video);
  // Phase 10F: the figures settle in again each time the pointer (or the keyboard focus)
  // comes onto the card, like they did when the page opened. The key restarts the CSS
  // animations; nothing moves for anyone who prefers reduced motion (globals.css).
  const [replay, setReplay] = useState(0);
  const again = () => setReplay((n) => n + 1);
  return (
    <Link
      href={`/history/${video.id}`}
      onPointerEnter={(e) => e.pointerType === "mouse" && again()}
      onFocus={again}
      data-latest-analysis
      className="aq-card aq-azure aq-lift group flex h-full flex-col overflow-hidden focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none sm:flex-row"
    >
      <div
        ref={tile}
        className={`flex shrink-0 transition-[width] duration-300 motion-reduce:transition-none sm:self-stretch ${
          thumb ? "h-48 sm:h-auto sm:w-64 lg:w-72" : "h-28 sm:h-auto sm:w-40"
        }`}
      >
        <SwimTile video={video} className="h-full w-full sm:min-h-60" />
      </div>
      <span
        key={replay}
        data-replay={replay}
        className={`flex min-w-0 flex-1 flex-col justify-between gap-4 p-4 sm:p-5 ${replay ? "aq-replay" : ""}`}
      >
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-lg leading-tight font-semibold text-slate-900">Latest analysis</span>
            <span className="mt-0.5 block truncate text-xs text-slate-500">
              {[[video.distance, video.stroke].filter(Boolean).join(" "), swimDate(video), video.camera]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-700 transition group-hover:bg-sky-700 group-hover:text-white dark:bg-sky-500/15">
            <ChevronIcon className="h-5 w-5" />
            <span className="sr-only">Open the result</span>
          </span>
        </span>

        {figures.length > 0 && (
          <span className="flex flex-wrap gap-x-8 gap-y-3">
            {figures.map((f) => (
              <span key={f.label} className="min-w-0">
                <span className="block text-xs font-medium text-slate-500">{f.label}</span>
                <span className="mt-0.5 block font-[family-name:var(--font-display)] text-3xl leading-none font-semibold text-slate-900 tabular-nums">
                  {f.value}
                  {f.unit && <span className="ml-1 text-sm font-medium text-slate-500">{f.unit}</span>}
                </span>
              </span>
            ))}
          </span>
        )}
        {note && <span className="block text-sm text-slate-600">{note}</span>}
        <Coverage video={video} />

        <span className="block">
          {advice === undefined ? (
            <span
              aria-hidden="true"
              className="block h-[4.25rem] animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none"
            />
          ) : line ? (
            <span className="aq-fade block rounded-xl bg-white/80 px-3.5 py-3 ring-1 ring-sky-100 dark:bg-sky-500/10 dark:ring-0">
              {line.label && (
                <span className="block text-xs font-medium text-sky-800">
                  {line.label}
                  {line.more > 0 && <span className="text-slate-500"> · {line.more} more</span>}
                </span>
              )}
              <span
                className={`line-clamp-3 text-sm ${line.label ? "mt-0.5 font-semibold text-slate-900" : "text-slate-600"}`}
              >
                {line.text}
              </span>
            </span>
          ) : null}
        </span>
      </span>
    </Link>
  );
}

// How many of this result's measurements passed their own checks, and how many are limited
// (the counts stored with the analysis). A bar of those two counts, and the words.
function Coverage({ video }: { video: VideoRecord }) {
  const reliable = video.summary?.metricsReliable ?? null;
  const limited = video.summary?.metricsLimited ?? 0;
  if (reliable === null || reliable + limited === 0) return null;
  return (
    <span className="block">
      <span className="block text-xs font-medium text-slate-500">Measurements</span>
      <span aria-hidden="true" className="aq-bar mt-1.5 flex h-2 gap-0.5 overflow-hidden rounded-full">
        {reliable > 0 && <span className="rounded-full bg-sky-600" style={{ flexGrow: reliable }} />}
        {limited > 0 && (
          <span className="rounded-full bg-sky-300 dark:bg-sky-800" style={{ flexGrow: limited }} />
        )}
      </span>
      <span className="mt-1.5 block text-xs text-slate-600">
        {reliable} passed their checks{limited > 0 ? ` · ${limited} limited` : ""}
      </span>
    </span>
  );
}

// No finished analysis yet, but an upload exists: its real state, and the way into it.
export function UploadState({ video }: { video: VideoRecord }) {
  const note = statusNote(video);
  return (
    <Link
      href={`/history/${video.id}`}
      className="aq-card aq-lift group flex h-full flex-col overflow-hidden focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none sm:flex-row"
    >
      <SwimTile video={video} className="h-36 w-full shrink-0 sm:h-auto sm:min-h-52 sm:w-52 sm:self-stretch lg:w-60" />
      <span className="flex min-w-0 flex-1 flex-col justify-between gap-4 p-4 sm:p-5">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-lg leading-tight font-semibold text-slate-900">Latest upload</span>
            <span className="mt-0.5 block truncate text-xs text-slate-500">
              {[[video.distance, video.stroke].filter(Boolean).join(" "), swimDate(video), video.camera]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </span>
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-sky-50 text-sky-700 transition group-hover:bg-sky-700 group-hover:text-white dark:bg-sky-500/15">
            <ChevronIcon className="h-5 w-5" />
          </span>
        </span>
        <span className="block">
          <StatusDot status={video.status} label={statusLabel[video.status]} />
          {note && <span className="mt-1 block text-sm text-slate-600">{note}</span>}
        </span>
      </span>
    </Link>
  );
}
