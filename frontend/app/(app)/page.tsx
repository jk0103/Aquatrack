"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { useUser } from "@/app/components/AppShell";
import {
  StatusDot,
  statusNote,
  swimDate,
  swimFigures,
  SwimTile,
} from "@/app/components/history/SwimTile";
import { useUploads } from "@/app/components/history/useUploads";
import { WeekStrip } from "@/app/components/home/WeekStrip";
import { ChevronIcon, UploadIcon } from "@/app/components/icons";
import { Metric, TrendChart, type TrendPoint } from "@/app/components/kit";
import { shortDate, type ProgressView } from "@/app/lib/history";
import { fetchProgress } from "@/app/lib/historyApi";
import { statusLabel, type VideoRecord } from "@/app/lib/videos";

// Home: what the swimmer has, built only from their own stored data. One action (analyze a
// swim), the latest analysis with the numbers stored for it, stroke rate across their
// analysed swims, and their training week.
export default function HomePage() {
  const user = useUser();
  // An account without a display name is known by its email, which is not a greeting.
  const firstName = user?.name.includes("@") ? "" : user?.name.split(" ")[0];
  const { uploads, loadError } = useUploads(user?.uid);

  const analyzed = (uploads ?? []).filter((v) => v.status === "ready");
  const latest = analyzed[0] ?? null;
  const running = (uploads ?? []).filter((v) => v.status === "queued" || v.status === "analyzing");
  // The newest upload when it has no result (waiting, running, failed, cancelled or never
  // started) is what the swimmer will want to open; otherwise an older one still running.
  const newest = uploads?.[0] ?? null;
  const pending = newest && newest.status !== "ready" ? newest : (running[0] ?? null);
  const alsoRunning = running.filter((v) => v.id !== pending?.id).length;
  const empty = uploads !== null && uploads.length === 0;

  return (
    <div className="aq-stagger space-y-5 lg:space-y-6">
      <section className="aq-card-deep grid gap-6 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] lg:items-center lg:gap-10">
        <div className="min-w-0">
          <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
            {firstName ? `Welcome back, ${firstName}` : "Welcome back"}
          </h1>
          <p className="mt-2 text-sky-50/90">
            {uploads === null
              ? loadError
                ? "\u00a0" // the reason is said once, below
                : "Loading your swims…"
              : empty
                ? "No swims yet. Start with one freestyle length, filmed under water from the side."
                : `${uploads.length} ${uploads.length === 1 ? "swim" : "swims"} · ${analyzed.length} analyzed`}
          </p>
          <Link
            href="/analyze"
            className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-6 text-sm font-semibold text-[#075985] shadow-md transition duration-200 hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a4a7c] focus-visible:outline-none"
          >
            <UploadIcon className="h-4 w-4" />
            Analyze a swim
          </Link>
        </div>

        {latest ? <LatestAnalysis video={latest} /> : empty ? <HowItWorks /> : null}
      </section>

      {loadError && (
        <p role="alert" className="text-sm text-red-700">
          Couldn&apos;t load your uploads. {loadError}
        </p>
      )}

      {pending && <PendingRow video={pending} more={alsoRunning} />}

      {/* Two or more analysed swims: the line across them leads. With one there is no line
          yet, so the week leads and a small card says how the line starts. */}
      <div className="grid items-stretch gap-5 lg:grid-cols-3 lg:gap-6">
        {analyzed.length > 1 && (
          <div className="min-w-0 lg:col-span-2">
            <StrokeRateTrend latestId={analyzed[0].id} analyzed={analyzed.length} />
          </div>
        )}
        <div
          className={`min-w-0 ${analyzed.length > 1 ? "" : analyzed.length === 1 ? "lg:col-span-2" : "lg:col-span-3"}`}
        >
          <WeekStrip />
        </div>
        {analyzed.length === 1 && (
          <div className="min-w-0">
            <FirstLine />
          </div>
        )}
      </div>
    </div>
  );
}

// One analysed swim: where the line over time will start. The filled mark is that swim;
// the open one is a place for the next, not a measurement.
function FirstLine() {
  return (
    <Link
      href="/analyze"
      className="aq-card-tint aq-lift group flex h-full flex-col justify-between gap-4 p-4 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none sm:p-5"
    >
      <span>
        <span className="block text-lg font-semibold text-slate-900">Your stroke over time</span>
        <span className="mt-1 block text-sm text-slate-600">
          One analyzed swim so far. Film the next one the same way and a line starts here.
        </span>
      </span>
      <span aria-hidden="true" className="relative flex items-center justify-between px-6">
        <span className="absolute inset-x-8 top-1/2 border-t-2 border-dashed border-sky-600/40" />
        <span className="relative h-3.5 w-3.5 rounded-full bg-sky-600" />
        <span className="relative flex h-9 w-9 items-center justify-center rounded-full border-2 border-dashed border-sky-600 bg-surface text-sky-700 transition group-hover:border-solid">
          <UploadIcon className="h-4 w-4" />
        </span>
      </span>
    </Link>
  );
}

// The newest finished analysis, inside the deep panel: the whole block opens its result.
// Its picture side is the same tile History uses (a stored frame of the swim when there is one).
function LatestAnalysis({ video }: { video: VideoRecord }) {
  const figures = swimFigures(video).filter((f) => f.label !== "Your time");
  const note = statusNote(video);
  return (
    <Link
      href={`/history/${video.id}`}
      className="group flex overflow-hidden rounded-2xl bg-white/10 ring-1 ring-white/20 transition duration-200 hover:bg-white/15 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
    >
      <SwimTile video={video} className="w-24 shrink-0 self-stretch sm:w-40" />
      <span className="flex min-w-0 flex-1 flex-col justify-between gap-3 p-4 sm:p-5">
        <span className="flex items-center justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-base leading-tight font-semibold whitespace-nowrap sm:text-lg">
              Latest analysis
            </span>
            <span className="block truncate text-xs text-sky-100/80">{swimDate(video)}</span>
          </span>
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/15 transition group-hover:bg-white group-hover:text-[#075985] sm:h-10 sm:w-10">
            <ChevronIcon className="h-5 w-5" />
            <span className="sr-only">Open the result</span>
          </span>
        </span>
        {figures.length > 0 && (
          <span className="flex flex-wrap gap-x-8 gap-y-3">
            {figures.map((f) => (
              <Metric key={f.label} onDeep label={f.label} value={f.value} unit={f.unit} />
            ))}
          </span>
        )}
        {note && <span className="block text-sm text-sky-50/90">{note}</span>}
      </span>
    </Link>
  );
}

// A new account: the three things that happen, drawn as a lane with three marks.
function HowItWorks() {
  const steps = ["Film a length", "Upload it", "See what to work on"];
  return (
    <ol className="relative grid grid-cols-3 gap-2 text-center" aria-label="How it works">
      <span
        aria-hidden="true"
        className="absolute top-5 right-[16.6%] left-[16.6%] border-t-2 border-dashed border-sky-200/40"
      />
      {steps.map((step, i) => (
        <li key={step} className="relative flex flex-col items-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white font-[family-name:var(--font-display)] text-lg font-semibold text-[#075985]">
            {i + 1}
          </span>
          <span className="text-sm leading-tight font-medium text-sky-50">{step}</span>
        </li>
      ))}
    </ol>
  );
}

// A swim that is waiting, running, or has no result yet: one row that opens it.
function PendingRow({ video, more }: { video: VideoRecord; more: number }) {
  const note = statusNote(video);
  return (
    <Link
      href={`/history/${video.id}`}
      className="aq-card aq-lift group flex min-h-14 items-center gap-3 px-4 py-3 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none sm:px-5"
    >
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
          <span className="truncate text-sm font-semibold text-slate-900">
            {[video.distance, video.stroke].filter(Boolean).join(" ")} · {swimDate(video, false)}
          </span>
          <StatusDot status={video.status} label={statusLabel[video.status]} />
        </span>
        {(note || more > 0) && (
          <span className="block truncate text-xs text-slate-500">
            {[note, more > 0 ? `${more} more in progress` : ""].filter(Boolean).join(" · ")}
          </span>
        )}
      </span>
      <ChevronIcon className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-sky-700" />
    </Link>
  );
}

// Stroke rate over the swimmer's own analysed swims. The series comes from the backend
// (GET /progress), which only joins swims that may share a line: same stroke, distance,
// filming angle and a similar effort. Swims that don't fit are counted, never drawn. The
// chart says which way a number moved and nothing about better or worse.
function StrokeRateTrend({ latestId, analyzed }: { latestId: string; analyzed: number }) {
  const [state, setState] = useState<ProgressView | null | "failed">(null);
  useEffect(() => {
    let live = true;
    fetchProgress().then((res) => live && setState(res.ok && res.data ? res.data : "failed"));
    return () => {
      live = false;
    };
  }, [latestId]);
  if (state === "failed") return null; // the Progress page reports the problem in full
  const series =
    state?.series.find((s) => s.sessions.some((v) => v.videoId === latestId)) ??
    state?.series.at(-1) ??
    null;
  const rate = series?.metrics.find((m) => m.metricKey === "stroke_rate") ?? null;
  const points: TrendPoint[] = (rate?.points ?? []).map((p) => ({
    label: shortDate(p.recordedAt) || "Swim",
    value: p.value,
    detail: `${shortDate(p.recordedAt) || "Swim"} · ${p.cycles} cycles`,
  }));
  const others = state ? analyzed - points.length : 0;
  // Values closer together than the axis steps need a second decimal to stay distinct.
  const values = points.map((p) => p.value ?? 0);
  const decimals = values.length > 1 && Math.max(...values) - Math.min(...values) < 0.5 ? 2 : 1;

  return (
    <section className="aq-card flex h-full flex-col p-4 sm:p-5">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold text-slate-900">Stroke rate</h2>
          <p className="text-xs text-slate-500">
            {series
              ? [series.distance, series.stroke, series.camera, "cycles/min"].filter(Boolean).join(" · ")
              : "cycles/min"}
          </p>
        </div>
        <Link
          href="/progress"
          className="tap-target inline-flex items-center gap-1 text-sm font-medium text-sky-700 hover:text-sky-900"
        >
          Progress <ChevronIcon className="h-4 w-4" />
        </Link>
      </div>
      {state === null ? (
        <div className="flex h-[200px] items-center justify-center text-sm text-slate-500">
          Loading your measurements…
        </div>
      ) : points.length > 0 ? (
        <TrendChart
          points={points}
          unit="cycles/min"
          format={(v) => v.toFixed(decimals)}
          height={200}
          ariaLabel={`Stroke rate in ${points.length} comparable ${points.length === 1 ? "swim" : "swims"}`}
        />
      ) : (
        <p className="flex h-[200px] items-center justify-center text-sm text-slate-500">
          Not measurable in your analyzed swims yet.
        </p>
      )}
      {state && (
        <p className="mt-2 text-xs text-slate-500">
          {points.length === 1 ? "One comparable swim so far: a baseline. " : ""}
          {points.length > 1 ? "Comparable swims only. A change in the number is not a verdict. " : ""}
          {others > 0
            ? `${others} ${others === 1 ? "swim" : "swims"} not on this line (filmed or swum differently, or not measurable).`
            : ""}
        </p>
      )}
    </section>
  );
}
