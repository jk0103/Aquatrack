"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";

import {
  FeaturePicture,
  features,
} from "@/app/components/landing/FeatureCards";
import { useScrollProgress } from "@/app/components/landing/useScrollProgress";

// The six features, one at a time. The section is pinned while it scrolls: each stretch of
// scrolling brings the next feature in, its picture rising into place as the last one lifts
// away, its words sliding in beside it, and a lane of six marks showing how far along you
// are. With reduced motion the features switch without movement.

export function FeatureStory({ heading }: { heading: ReactNode }) {
  const section = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const fill = useRef<HTMLSpanElement>(null);

  const onProgress = useCallback((p: number) => {
    const n = features.length;
    // Leave a little at each end so the first and last feature are held for a moment.
    const t = Math.min(0.9999, Math.max(0, (p - 0.04) / 0.92));
    setActive(Math.floor(t * n));
    if (fill.current) fill.current.style.transform = `scaleX(${t.toFixed(3)})`;
  }, []);
  useScrollProgress(section, onProgress, "pin");

  return (
    <section
      ref={section}
      aria-label="Features, one at a time"
      className="relative"
      style={{ height: `${features.length * 75 + 25}vh` }}
    >
      <div className="sticky top-0 flex h-[100svh] flex-col justify-center gap-6 overflow-hidden pt-16 pb-6 lg:gap-8">
        <div className="mx-auto w-full max-w-6xl px-4 sm:px-8">{heading}</div>
        <div className="mx-auto grid w-full max-w-6xl items-center gap-6 px-4 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-14">
          {/* The words */}
          <div className="relative order-2 min-h-[14rem] lg:order-1 lg:min-h-[20rem]">
            {features.map((f, i) => (
              <div
                key={f.title}
                data-state={i === active ? "on" : i < active ? "past" : "next"}
                aria-hidden={i !== active}
                className="aq-story-text absolute inset-0 flex flex-col justify-center"
              >
                <span className="font-[family-name:var(--font-display)] text-lg font-semibold tracking-[0.2em] text-sky-700 tabular-nums">
                  {String(i + 1).padStart(2, "0")}
                  <span className="text-slate-400">
                    {" "}
                    / {String(features.length).padStart(2, "0")}
                  </span>
                </span>
                <h3 className="mt-2 flex items-center gap-3 text-5xl leading-[1.02] font-semibold text-slate-900 sm:text-6xl">
                  {f.title}
                </h3>
                <p className="mt-4 max-w-sm text-lg text-slate-600">{f.note}</p>
              </div>
            ))}
          </div>

          {/* The pictures */}
          <div className="relative order-1 aspect-[16/10] w-full lg:order-2">
            {features.map((f, i) => (
              <div
                key={f.title}
                data-state={i === active ? "on" : i < active ? "past" : "next"}
                aria-hidden="true"
                className="aq-story-pic absolute inset-0 overflow-hidden rounded-[1.75rem] shadow-[0_30px_60px_-30px_rgb(3_60_110/0.6)]"
              >
                <FeaturePicture f={f} />
                <span className="absolute top-4 left-4 flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 text-white ring-1 ring-white/25 backdrop-blur">
                  <f.Icon className="h-5 w-5" />
                </span>
              </div>
            ))}
          </div>

          {/* How far along: six marks on a lane */}
          <div className="order-3 lg:col-span-2">
            <div className="relative flex items-center justify-between">
              <span
                aria-hidden="true"
                className="absolute inset-x-0 top-1/2 h-0 border-t-2 border-dashed border-sky-300/60"
              />
              <span
                ref={fill}
                aria-hidden="true"
                className="absolute inset-x-0 top-1/2 h-0 origin-left border-t-2 border-sky-600"
                style={{ transform: "scaleX(0)" }}
              />
              {features.map((f, i) => (
                <span
                  key={f.title}
                  className={`relative z-10 hidden rounded-full px-3 py-1 text-xs font-semibold transition-colors duration-300 sm:inline-block ${
                    i <= active
                      ? "bg-sky-700 text-white"
                      : "bg-surface text-slate-500 ring-1 ring-slate-200"
                  }`}
                >
                  {f.title}
                </span>
              ))}
              {features.map((f, i) => (
                <span
                  key={`dot-${f.title}`}
                  className={`relative z-10 h-3 w-3 rounded-full transition-colors duration-300 sm:hidden ${
                    i <= active ? "bg-sky-700" : "bg-slate-300"
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
