"use client";

import type { ReactNode } from "react";

import type { Advice, AdviceStatement } from "@/app/lib/advice";

// What the advice rests on, for the folded details of a result: what was measured in the
// movement, what was repeated well, where the tracking was unsure, and the limits. The
// suggestions themselves are shown with the video (components/ResultCoach.tsx), and the
// library's general practice is not shown on a result at all: it is not about this video.
// Everything here was stored when the video was analysed; nothing calls a model.
export function AdviceEvidence({
  advice,
  onSeek,
}: {
  advice: Advice;
  onSeek?: (seconds: number) => void;
}) {
  return (
    <div className="space-y-5">
      {advice.observations.length > 0 && (
        <Block title="Measured in your movement">
          <Statements items={advice.observations} tone="sky" onSeek={onSeek} />
        </Block>
      )}
      {advice.consistent.length > 0 && (
        <Block title="What you repeated well">
          <Statements items={advice.consistent} tone="teal" onSeek={onSeek} />
        </Block>
      )}
      {advice.dataQuality.length > 0 && (
        <Block title="Where the tracking was unsure">
          <Plain items={advice.dataQuality} />
        </Block>
      )}
      {advice.limitations.length > 0 && (
        <Block title="Limits">
          <Plain items={advice.limitations} />
        </Block>
      )}
    </div>
  );
}

export const hasAdviceEvidence = (a: Advice): boolean =>
  a.observations.length + a.consistent.length + a.dataQuality.length + a.limitations.length > 0;

function Times({ times, onSeek }: { times: number[]; onSeek?: (seconds: number) => void }) {
  if (!onSeek || times.length === 0) return null;
  return (
    <>
      {times.slice(0, 4).map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => onSeek(t)}
          className="rounded-full bg-sky-50 px-2 py-0.5 font-medium text-sky-700 ring-1 ring-inset ring-sky-600/20 hover:bg-sky-100"
        >
          {t.toFixed(1)} s
        </button>
      ))}
    </>
  );
}

function Statements({
  items,
  tone,
  onSeek,
}: {
  items: AdviceStatement[];
  tone: "teal" | "sky";
  onSeek?: (seconds: number) => void;
}) {
  const dot = tone === "teal" ? "bg-teal-500" : "bg-sky-500";
  return (
    <ul className="space-y-2.5">
      {items.map((item) => (
        <li key={item.statement} className="flex items-start gap-2.5 text-sm text-slate-800">
          <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} aria-hidden />
          <span>
            {item.statement}{" "}
            <span className="inline-flex flex-wrap gap-1.5 align-middle text-xs">
              <Times times={item.timesS} onSeek={onSeek} />
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h3 className="mb-2 text-sm font-semibold text-slate-900">{title}</h3>
      {children}
    </div>
  );
}

function Plain({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5 text-sm text-slate-600">
      {items.map((line) => (
        <li key={line}>{line}</li>
      ))}
    </ul>
  );
}
