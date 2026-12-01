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
import { HistoryIcon } from "@/app/components/icons";
import { EmptyState, HeroPanel, Metric, PageIntro, Segmented } from "@/app/components/kit";
import { LoadingState } from "@/app/components/ui";
import {
  formatDistance,
  formatPace,
  formatTime,
  PURPOSE_LABEL,
  type SwimLog,
} from "@/app/lib/swimLog";
import { listSwimLogs } from "@/app/lib/swimLogApi";
import { statusLabel, videoDate, type VideoRecord } from "@/app/lib/videos";

type Group = "all" | "done" | "pending" | "none" | "failed" | "log";
const groupLabel: Record<Group, string> = {
  all: "All",
  done: "Analyzed",
  pending: "In progress",
  none: "Not analyzed",
  failed: "Failed",
  log: "No video",
};
function statusGroup(s: VideoRecord["status"]): Group {
  if (s === "ready") return "done";
  if (s === "failed") return "failed";
  if (s === "uploaded" || s === "canceled") return "none";
  return "pending"; // queued, analyzing, being deleted
}
const ALL_STROKES = "All strokes";

// Every swim the swimmer added, by the day of the swim (Phase 10G): uploaded videos (a card
// opens the analysis) and swims logged without a video (a card opens the record). Filters
// appear only when there is something to tell apart; comparing two analysed swims is a mode,
// and a swim without a video is never offered for it.
type Item = { kind: "video"; video: VideoRecord; day: string } | { kind: "log"; log: SwimLog; day: string };
const dayOf = (v: VideoRecord) => {
  const d = videoDate(v);
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` : "";
};
export default function HistoryPage() {
  const user = useUser();
  const [stroke, setStroke] = useState(ALL_STROKES);
  const [group, setGroup] = useState<Group>("all");
  const [comparing, setComparing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const { uploads, loadError } = useUploads(user?.uid);
  const [logs, setLogs] = useState<SwimLog[] | null>(null);
  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    let live = true;
    listSwimLogs(uid)
      .then((l) => live && setLogs(l))
      .catch(() => live && setLogs([]));
    return () => {
      live = false;
    };
  }, [uid]);

  const all = uploads ?? [];
  const items: Item[] = [
    ...all.map((v): Item => ({ kind: "video", video: v, day: dayOf(v) })),
    ...(logs ?? []).map((l): Item => ({ kind: "log", log: l, day: l.date })),
  ].sort((a, b) => b.day.localeCompare(a.day));
  const strokeOf = (i: Item) => (i.kind === "video" ? i.video.stroke : i.log.stroke);
  const groupOf = (i: Item): Group => (i.kind === "log" ? "log" : statusGroup(i.video.status));
  const strokes = [...new Set(items.map(strokeOf).filter(Boolean))];
  const groups = (["done", "pending", "none", "failed", "log"] as Group[]).filter((g) =>
    items.some((i) => groupOf(i) === g),
  );
  const shown = items.filter(
    (i) =>
      (stroke === ALL_STROKES || strokeOf(i) === stroke) &&
      (group === "all" || groupOf(i) === group) &&
      (!comparing || i.kind === "video"),
  );
  const analyzed = all.filter((v) => v.status === "ready").length;
  const canCompare = analyzed >= 2;
  const latestDay = items[0]?.day ?? "";
  const latest = latestDay ? new Date(`${latestDay}T00:00:00`) : null;

  function togglePick(id: string) {
    setPicked((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id].slice(-2)));
  }
  function stopComparing() {
    setComparing(false);
    setPicked([]);
  }

  return (
    <div className="aq-stagger">
      <PageIntro title="History" />

      {/* What is stored, counted from the uploads themselves, and the one action on them. */}
      {items.length > 0 && (
        <HeroPanel
          image="freestyle"
          side="right"
          position="50% 47%"
          aria-label="Your swims"
          className="mb-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 py-7 sm:px-7"
        >
          <div className="flex gap-7 sm:gap-10">
            <Metric onDeep label={items.length === 1 ? "Swim" : "Swims"} value={items.length} />
            <Metric onDeep label="Analyzed" value={analyzed} />
            {latest && (
              <Metric
                onDeep
                label="Latest swim"
                value={latest.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
              />
            )}
          </div>
          {canCompare && !comparing && (
            <button
              type="button"
              onClick={() => setComparing(true)}
              className="inline-flex min-h-11 items-center rounded-full bg-white px-5 text-sm font-semibold text-[#0a3d68] shadow-lg transition hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a4a7c] focus-visible:outline-none"
            >
              Compare two
            </button>
          )}
        </HeroPanel>
      )}

      {loadError && (
        <p role="alert" className="mb-4 text-sm text-red-700">
          Couldn&apos;t load your uploads. {loadError}
        </p>
      )}

      {comparing && (
        <div className="sticky top-[4.5rem] z-20 mb-4 lg:top-3">
          <div
            role="status"
            className="aq-card flex flex-wrap items-center justify-between gap-3 px-4 py-3 shadow-md"
          >
            <p className="text-sm font-medium text-slate-800">
              {picked.length === 2
                ? "Two swims chosen."
                : `Tap two analyzed swims · ${picked.length} of 2`}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={stopComparing}
                className="inline-flex min-h-10 items-center rounded-full px-3 text-sm font-medium text-slate-600 hover:text-slate-900 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
              >
                Cancel
              </button>
              {picked.length === 2 && (
                <Link
                  href={`/compare?a=${picked[0]}&b=${picked[1]}`}
                  className="inline-flex min-h-10 items-center rounded-full bg-sky-700 px-5 text-sm font-semibold text-white transition hover:bg-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 focus-visible:outline-none"
                >
                  Compare
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {(groups.length > 1 || strokes.length > 1) && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          {groups.length > 1 && (
            <Segmented
              label="Analysis status"
              value={group}
              onChange={setGroup}
              options={(["all", ...groups] as Group[]).map((g) => ({ id: g, label: groupLabel[g] }))}
            />
          )}
          {strokes.length > 1 && (
            <Segmented
              label="Stroke"
              value={stroke}
              onChange={setStroke}
              options={[ALL_STROKES, ...strokes].map((s) => ({ id: s, label: s }))}
            />
          )}
        </div>
      )}

      {uploads === null || logs === null ? (
        !loadError && <LoadingState label="Loading your swims…" />
      ) : items.length === 0 ? (
        <EmptyState
          icon={<HistoryIcon className="h-6 w-6" />}
          title="No swims yet"
          lead="Every swim you add, with a video or without, is kept here."
          href="/analyze"
          action="Add a swim"
        />
      ) : shown.length === 0 ? (
        <p className="aq-card-tint px-5 py-8 text-center text-sm text-slate-600">
          Nothing matches these filters.
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2 lg:gap-4">
          {shown.map((i) =>
            i.kind === "video" ? (
              <li key={i.video.id} className="min-w-0">
                <SwimCard
                  video={i.video}
                  comparing={comparing}
                  picked={picked.includes(i.video.id)}
                  onPick={() => togglePick(i.video.id)}
                />
              </li>
            ) : (
              <li key={`log-${i.log.id}`} className="min-w-0">
                <SwimLogCard log={i.log} />
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

function SwimCard({
  video: v,
  comparing,
  picked,
  onPick,
}: {
  video: VideoRecord;
  comparing: boolean;
  picked: boolean;
  onPick: () => void;
}) {
  const figures = swimFigures(v);
  const note = statusNote(v);
  const body = (
    <>
      <SwimTile
        video={v}
        className="w-28 shrink-0 self-stretch sm:w-40"
      />
      <span className="flex min-w-0 flex-1 flex-col gap-2 p-3 sm:p-4">
        <span className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-slate-900">{swimDate(v)}</span>
          <StatusDot status={v.status} label={statusLabel[v.status]} />
        </span>
        <span className="block truncate text-xs text-slate-500">{v.fileName}</span>
        {figures.length > 0 && (
          <span className="mt-auto flex flex-wrap gap-x-6 gap-y-1 border-t border-slate-100 pt-2">
            {figures.slice(0, 3).map((f) => (
              <span key={f.label} className="min-w-0">
                <span className="block truncate text-[11px] text-slate-500">{f.label}</span>
                <span className="block truncate font-[family-name:var(--font-display)] text-lg leading-tight font-semibold text-slate-900 tabular-nums">
                  {f.value}
                </span>
                {f.unit && <span className="block truncate text-[10px] text-slate-500">{f.unit}</span>}
              </span>
            ))}
          </span>
        )}
        {note && <span className="mt-auto line-clamp-2 text-xs text-slate-600">{note}</span>}
      </span>
    </>
  );
  const shape = "flex h-full min-h-28 w-full overflow-hidden text-left";
  const focus = "focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none";

  if (comparing) {
    const ready = v.status === "ready";
    return (
      <button
        type="button"
        onClick={onPick}
        disabled={!ready}
        aria-pressed={picked}
        className={`aq-card ${shape} ${focus} ${
          picked ? "outline-2 outline-offset-2 outline-sky-600" : ""
        } ${ready ? "cursor-pointer" : "cursor-not-allowed opacity-45"}`}
      >
        {body}
      </button>
    );
  }
  return (
    <Link href={`/history/${v.id}`} className={`aq-card aq-lift ${shape} ${focus}`}>
      {body}
    </Link>
  );
}

// A swim logged without a video: its result, and the way into the record. The picture side is
// a plain lane tile with the distance, so it never looks like a frame of a video.
function SwimLogCard({ log }: { log: SwimLog }) {
  const date = new Date(`${log.date}T00:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const figures = [
    { label: "Time", value: formatTime(log.timeS).replace(/ s$/, ""), unit: log.timeS < 60 ? "s" : "" },
    { label: "Pace", value: formatPace(log.pace), unit: "/ 100m" },
    ...(log.strokeCount ? [{ label: "Strokes", value: String(log.strokeCount), unit: "" }] : []),
  ];
  const meta = [log.stroke, log.purpose ? PURPOSE_LABEL[log.purpose] : "", log.poolLength ? `${log.poolLength} pool` : ""]
    .filter(Boolean)
    .join(" · ");
  return (
    <Link
      href={`/history/swim/${log.id}`}
      data-swim-log={log.id}
      className="aq-card aq-sky aq-lift flex h-full min-h-28 w-full overflow-hidden text-left focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
    >
      <span className="flex w-28 shrink-0 flex-col justify-between self-stretch bg-gradient-to-b from-sky-100 to-cyan-50 p-3 sm:w-40 dark:from-sky-900/40 dark:to-sky-950/40">
        <span className="font-[family-name:var(--font-display)] text-2xl font-semibold text-sky-900 dark:text-[#bae6fd]">
          {formatDistance(log.distanceM)}
        </span>
        <span aria-hidden="true" className="block border-t-2 border-dashed border-sky-300/80" />
        <span className="text-[11px] font-medium text-sky-800 dark:text-[#bae6fd]">No video</span>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-2 p-3 sm:p-4">
        <span className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-slate-900">{date}</span>
          <span className="text-xs font-medium text-sky-800 dark:text-[#bae6fd]">Swim Record · No Video</span>
        </span>
        <span className="block truncate text-xs text-slate-500">{meta || "Swim logged without a video"}</span>
        <span className="mt-auto flex flex-wrap gap-x-6 gap-y-1 border-t border-sky-100 pt-2">
          {figures.map((f) => (
            <span key={f.label} className="min-w-0">
              <span className="block truncate text-[11px] text-slate-500">{f.label}</span>
              <span className="block truncate font-[family-name:var(--font-display)] text-lg leading-tight font-semibold text-slate-900 tabular-nums">
                {f.value}
              </span>
              {f.unit && <span className="block truncate text-[10px] text-slate-500">{f.unit}</span>}
            </span>
          ))}
        </span>
      </span>
    </Link>
  );
}
