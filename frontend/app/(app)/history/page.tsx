"use client";

import Link from "next/link";
import { useState } from "react";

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
import { statusLabel, videoDate, type VideoRecord } from "@/app/lib/videos";

type Group = "all" | "done" | "pending" | "none" | "failed";
const groupLabel: Record<Group, string> = {
  all: "All",
  done: "Analyzed",
  pending: "In progress",
  none: "Not analyzed",
  failed: "Failed",
};
function statusGroup(s: VideoRecord["status"]): Group {
  if (s === "ready") return "done";
  if (s === "failed") return "failed";
  if (s === "uploaded" || s === "canceled") return "none";
  return "pending"; // queued, analyzing, being deleted
}
const ALL_STROKES = "All strokes";

// The swimmer's own uploads, newest first. A card is the link to its result. Filters appear
// only when there is something to tell apart; comparing two analysed swims is a mode.
export default function HistoryPage() {
  const user = useUser();
  const [stroke, setStroke] = useState(ALL_STROKES);
  const [group, setGroup] = useState<Group>("all");
  const [comparing, setComparing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const { uploads, loadError } = useUploads(user?.uid);

  const all = uploads ?? [];
  const strokes = [...new Set(all.map((v) => v.stroke))];
  const groups = (["done", "pending", "none", "failed"] as Group[]).filter((g) =>
    all.some((v) => statusGroup(v.status) === g),
  );
  const shown = all.filter(
    (v) =>
      (stroke === ALL_STROKES || v.stroke === stroke) &&
      (group === "all" || statusGroup(v.status) === group),
  );
  const analyzed = all.filter((v) => v.status === "ready").length;
  const canCompare = analyzed >= 2;
  const latest = all
    .map(videoDate)
    .reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null);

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
      {all.length > 0 && (
        <HeroPanel
          image="freestyle"
          side="right"
          position="50% 47%"
          aria-label="Your swims"
          className="mb-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 py-7 sm:px-7"
        >
          <div className="flex gap-7 sm:gap-10">
            <Metric onDeep label={all.length === 1 ? "Swim" : "Swims"} value={all.length} />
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

      {uploads === null ? (
        !loadError && <LoadingState label="Loading your uploads…" />
      ) : all.length === 0 ? (
        <EmptyState
          icon={<HistoryIcon className="h-6 w-6" />}
          title="No swims yet"
          lead="Every video you upload is kept here with its result."
          href="/analyze"
          action="Analyze a swim"
        />
      ) : shown.length === 0 ? (
        <p className="aq-card-tint px-5 py-8 text-center text-sm text-slate-600">
          Nothing matches these filters.
        </p>
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2 lg:gap-4">
          {shown.map((v) => (
            <li key={v.id} className="min-w-0">
              <SwimCard
                video={v}
                comparing={comparing}
                picked={picked.includes(v.id)}
                onPick={() => togglePick(v.id)}
              />
            </li>
          ))}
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
