"use client";

import Link from "next/link";
import { useState } from "react";

import { statusNote, swimDate, swimFigures, StatusDot } from "@/app/components/history/SwimTile";
import { useSwimThumb } from "@/app/components/history/useSwimThumb";
import { CardHead } from "@/app/components/home/parts";
import { ChevronIcon } from "@/app/components/icons";
import { statusLabel, type VideoRecord } from "@/app/lib/videos";

// The swimmer's other recent uploads (the latest analysis has its own card), each opening
// its result. The picture is the swim's own stored frame when it has one.
export function RecentSwims({ videos, total }: { videos: VideoRecord[]; total: number }) {
  return (
    <section className="aq-card flex h-full flex-col p-4 sm:p-5">
      <CardHead
        title="Recent swims"
        hint={`${videos.length} of ${total}`}
        href="/history"
        link="History"
      />
      <ul className="-mx-1.5 space-y-0.5">
        {videos.map((v) => (
          <li key={v.id}>
            <SwimRow video={v} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function SwimRow({ video }: { video: VideoRecord }) {
  const rate = swimFigures(video).find((f) => f.label === "Stroke rate");
  const note = statusNote(video);
  return (
    <Link
      href={`/history/${video.id}`}
      className="group flex min-h-14 items-center gap-3 rounded-xl px-1.5 py-1.5 transition hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
    >
      <Thumb video={video} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold text-slate-900">
            {[video.distance, video.stroke].filter(Boolean).join(" ") || "Swim"}
          </span>
          <span className="shrink-0 text-xs text-slate-500">{swimDate(video, false)}</span>
        </span>
        <span className="flex items-center gap-2">
          <StatusDot status={video.status} label={statusLabel[video.status]} />
          {(rate || note) && (
            <span className="truncate text-xs text-slate-500">
              {rate ? `${rate.value} ${rate.unit}` : note}
            </span>
          )}
        </span>
      </span>
      <ChevronIcon className="h-4 w-4 shrink-0 text-slate-400 group-hover:text-sky-700" />
    </Link>
  );
}

// A small square: the stored frame, or a lane of the pool that never pretends to be one.
function Thumb({ video }: { video: VideoRecord }) {
  const { tile, thumb } = useSwimThumb(video);
  const [shown, setShown] = useState<string | null>(null);
  const pictured = thumb !== null && shown === thumb.url;
  return (
    <div
      ref={tile}
      aria-hidden="true"
      className="relative h-12 w-16 shrink-0 overflow-hidden rounded-lg"
      style={{ background: "linear-gradient(135deg, #0a4a7c 0%, #0b6aa6 60%, #0e8fc4 100%)" }}
    >
      <span className="absolute inset-x-0 top-1/2 border-t-2 border-dashed border-sky-200/30" />
      {thumb && (
        // eslint-disable-next-line @next/next/no-img-element -- signed Storage link
        <img
          src={thumb.url}
          alt=""
          loading="lazy"
          decoding="async"
          onLoad={() => setShown(thumb.url)}
          style={{ objectPosition: `${thumb.focusX}% 50%` }}
          className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 motion-reduce:transition-none ${pictured ? "opacity-100" : "opacity-0"}`}
        />
      )}
    </div>
  );
}

// One upload that needs the swimmer's attention or is on its way: waiting, running, failed,
// cancelled or never started. One row that opens it.
export function PendingRow({ video, more }: { video: VideoRecord; more: number }) {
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
