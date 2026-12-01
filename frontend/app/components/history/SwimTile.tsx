"use client";

import { formatDistance, formatPace, formatTime, pacePer100 } from "@/app/lib/swimLog";
import { useState } from "react";

import { useSwimThumb } from "@/app/components/history/useSwimThumb";
import { gradeLabel } from "@/app/lib/analysisV1";
import { formatSwimTime } from "@/app/lib/profile";
import { progressLabel, type VideoRecord, type VideoStatus } from "@/app/lib/videos";

// The picture side of a swim's card. When the video has still frames stored for its coaching,
// the first of them is shown (the swimmer's own frame, read lazily: useSwimThumb). Otherwise,
// and until it has loaded, this is a labelled tile drawn as a lane of the pool, which never
// pretends to be a frame of the video. The labels stay in place either way, so nothing moves.
export function SwimTile({ video, className = "" }: { video: VideoRecord; className?: string }) {
  const { tile, thumb } = useSwimThumb(video);
  const [shown, setShown] = useState<string | null>(null);
  const pictured = thumb !== null && shown === thumb.url;
  return (
    <div
      ref={tile}
      aria-hidden="true"
      data-thumb={pictured ? "frame" : "tile"}
      className={`relative flex flex-col justify-between overflow-hidden p-3 text-white ${className}`}
      style={{ background: "linear-gradient(135deg, #0a4a7c 0%, #0b6aa6 60%, #0e8fc4 100%)" }}
    >
      <span
        className={`absolute inset-x-0 top-1/2 border-t-2 border-dashed border-sky-200/25 transition-opacity duration-300 ${pictured ? "opacity-0" : ""}`}
      />
      {thumb && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- signed Storage link */}
          <img
            src={thumb.url}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={() => setShown(thumb.url)}
            style={{ objectPosition: `${thumb.focusX}% 50%` }}
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 motion-reduce:transition-none ${pictured ? "opacity-100" : "opacity-0"}`}
          />
          {/* keeps the labels readable on any frame */}
          <span
            className={`absolute inset-0 bg-gradient-to-b from-[#04213d]/70 via-transparent to-[#04213d]/80 transition-opacity duration-500 ${pictured ? "opacity-100" : "opacity-0"}`}
          />
        </>
      )}
      <span className="relative font-[family-name:var(--font-display)] text-2xl leading-none font-semibold tracking-wide">
        {video.distance || "Swim"}
      </span>
      <span className="relative min-w-0">
        <span className="block truncate text-sm leading-tight font-semibold">{video.stroke}</span>
        <span className="block truncate text-[11px] leading-tight text-sky-100/85">{video.camera}</span>
      </span>
    </div>
  );
}

const dot: Record<VideoStatus, string> = {
  uploaded: "bg-amber-500",
  queued: "bg-sky-500",
  analyzing: "bg-sky-500 animate-pulse motion-reduce:animate-none",
  ready: "bg-teal-500",
  failed: "bg-slate-400",
  canceled: "bg-slate-400",
  deleting: "bg-slate-400",
};

// The processing status as a dot and its words (colour is never the only signal).
export function StatusDot({ status, label }: { status: VideoStatus; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap text-slate-600">
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dot[status]}`} />
      {label}
    </span>
  );
}

export type Figure = { label: string; value: string; unit?: string };

// The stored numbers worth showing for one swim: only what the backend recorded when the
// analysis finished, plus the time the swimmer typed in (labelled as theirs).
export function swimFigures(v: VideoRecord): Figure[] {
  const out: Figure[] = [];
  // The swim as entered with the video (Phase 10G), first: it is the swimmer's own result.
  if (v.swimDistanceM && v.swimTimeS) {
    out.push({ label: "Time", value: formatTime(v.swimTimeS).replace(/ s$/, ""), unit: formatDistance(v.swimDistanceM) });
    out.push({ label: "Pace", value: formatPace(pacePer100(v.swimDistanceM, v.swimTimeS)), unit: "/ 100m" });
  }
  const s = v.status === "ready" ? v.summary : null;
  // A clip whose stroke could not be measured gets words (statusNote), not a row of dashes.
  if (s && s.cyclesPerMin !== null) {
    out.push({ label: "Stroke rate", value: s.cyclesPerMin.toFixed(1), unit: "cycles/min" });
    if (s.strokeCount !== null) out.push({ label: "Strokes", value: String(s.strokeCount) });
    if (s.grade) out.push({ label: "Tracking", value: gradeLabel[s.grade].replace(" tracking", "") });
  }
  if (v.timeSeconds !== undefined && !v.swimTimeS)
    out.push({ label: "Your time", value: formatSwimTime(v.timeSeconds) });
  return out;
}

// One short line for a swim that has no result to show yet, or none at all.
export function statusNote(v: VideoRecord): string | null {
  if (v.status === "analyzing") return progressLabel(v.job) ?? "Analysis is running";
  if (v.status === "queued") return "It starts on its own. You can leave this page";
  if (v.status === "failed")
    return v.job?.errorMessage ?? "The analysis didn't finish. Open it to see what to do.";
  if (v.status === "uploaded") return "Open it to start the analysis";
  if (v.status === "canceled") return "You cancelled it. Open it to start again";
  if (v.status === "ready" && v.summary && v.summary.cyclesPerMin === null)
    return ["Stroke rate not measurable", v.summary.grade ? gradeLabel[v.summary.grade] : ""]
      .filter(Boolean)
      .join(" · ");
  return null;
}

export function swimDate(v: VideoRecord, year = true): string {
  const d = v.sessionDate ? new Date(`${v.sessionDate}T00:00:00`) : v.createdAt;
  return (
    d?.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(year ? { year: "numeric" } : {}),
    }) ?? "Just now"
  );
}
