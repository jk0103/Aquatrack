"use client";

import { useCallback, useRef, type ReactNode } from "react";

import {
  prefersReducedMotion,
  useScrollProgress,
} from "@/app/components/landing/useScrollProgress";

// The process as a lane running down the page: each step is a mark on the lane line with
// its words on the left and a picture of that part of the app on the right. A swimmer's
// marker moves down the lane as you scroll and lights each step it reaches. The pictures
// are drawn for this page and carry no results.

const steps: { title: string; note: string; picture: ReactNode }[] = [
  {
    title: "Set your level and goals",
    note: "Tell Aquatrack how you swim and what you want from it. Your feedback is pitched to you, from first lengths to racing.",
    picture: <ProfilePicture />,
  },
  {
    title: "Film one length",
    note: "Under water, from the side, camera level. Keep your whole body in the picture for six or more strokes.",
    picture: <FilmingPicture />,
  },
  {
    title: "Read your main focus",
    note: "Start with the one thing at the top. Open the frame where it shows in your own swim.",
    picture: <FocusPicture />,
  },
  {
    title: "Train it, then film again",
    note: "Take the drill to the pool, then upload your next swim to see what changed.",
    picture: <TrainPicture />,
  },
];

export function ProcessLane() {
  const box = useRef<HTMLOListElement>(null);

  const onProgress = useCallback((p: number) => {
    const el = box.current;
    if (!el) return;
    // "pass" runs from the list entering at the bottom to leaving at the top; the lane is
    // swum while its middle part crosses the window.
    const t = prefersReducedMotion()
      ? 1
      : Math.min(1, Math.max(0, (p - 0.2) / 0.55));
    el.style.setProperty("--lane", t.toFixed(3));
    // A step lights once the swimmer has reached its mark on the lane.
    const reach = t * el.clientHeight;
    el.querySelectorAll<HTMLElement>("[data-step]").forEach((s) => {
      s.dataset.on = String(t > 0 && s.offsetTop <= reach + 2);
    });
  }, []);
  useScrollProgress(box, onProgress, "pass");

  return (
    <ol
      ref={box}
      className="aq-vlane relative"
      style={{ ["--lane" as string]: 0 }}
    >
      <span aria-hidden="true" className="aq-vlane-line" />
      <span aria-hidden="true" className="aq-vlane-fill" />
      <span aria-hidden="true" className="aq-vlane-swimmer" />
      {steps.map((s, i) => (
        <li
          key={s.title}
          data-step
          data-on="false"
          className="aq-vlane-step relative grid gap-6 pb-16 pl-10 last:pb-0 sm:pl-14 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center lg:gap-14 lg:pb-24"
        >
          <span aria-hidden="true" className="aq-vlane-dot" />
          <div className="aq-vlane-text">
            <span className="font-[family-name:var(--font-display)] text-lg font-semibold tracking-[0.2em] text-sky-700 tabular-nums">
              {String(i + 1).padStart(2, "0")}
            </span>
            <h3 className="mt-2 text-4xl leading-[1.02] font-semibold text-slate-900 sm:text-5xl">
              {s.title}
            </h3>
            <p className="mt-4 max-w-md text-base text-slate-600 sm:text-lg">
              {s.note}
            </p>
          </div>
          <div className="aq-vlane-picture">{s.picture}</div>
        </li>
      ))}
    </ol>
  );
}

// A frosted app window to hold each picture.
function Window({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="glass overflow-hidden rounded-2xl shadow-[0_24px_48px_-28px_rgb(3_60_110/0.45)]">
      <div className="flex items-center gap-2 border-b border-slate-200/70 px-4 py-2.5">
        <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
        <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
        <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
        <span className="ml-2 text-xs font-medium text-slate-500">{title}</span>
      </div>
      <div className="p-4 sm:p-5">{children}</div>
    </div>
  );
}

function Chip({ children, on = false }: { children: ReactNode; on?: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ${
        on
          ? "bg-sky-700 text-white ring-sky-700"
          : "bg-surface text-slate-700 ring-slate-200"
      }`}
    >
      {children}
    </span>
  );
}

function ProfilePicture() {
  return (
    <Window title="Profile">
      <p className="text-xs font-semibold text-slate-500">Your level</p>
      <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {["Beginner", "Hobby", "Masters", "Competitive"].map((l) => (
          <span
            key={l}
            className={`rounded-xl px-3 py-3 text-center text-sm font-semibold ring-1 ${
              l === "Masters"
                ? "bg-sky-50 text-sky-800 ring-sky-400"
                : "bg-surface text-slate-700 ring-slate-200"
            }`}
          >
            {l}
          </span>
        ))}
      </div>
      <p className="mt-5 text-xs font-semibold text-slate-500">
        What you want to work on
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Chip on>Swimming speed</Chip>
        <Chip>Stroke consistency</Chip>
        <Chip on>Body alignment</Chip>
        <Chip>Breathing</Chip>
        <Chip>Arm technique</Chip>
        <Chip>Endurance</Chip>
      </div>
    </Window>
  );
}

function FilmingPicture() {
  return (
    <Window title="Filming your swim">
      <div className="relative overflow-hidden rounded-xl">
        <div
          className="aspect-[16/7] bg-cover"
          style={{
            backgroundImage: "url(/images/hero/underwater-reach.jpg)",
            backgroundPosition: "45% 60%",
          }}
        />
        {/* The frame the whole body should fit in */}
        <span className="absolute inset-y-[22%] right-[8%] left-[12%] rounded-lg border-2 border-dashed border-white/90" />
        <span className="absolute top-2 left-2 rounded-full bg-[#062a4d]/80 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur">
          Whole body in the picture
        </span>
      </div>
      <ul className="mt-4 grid gap-2 sm:grid-cols-3">
        {[
          ["Under water", "from the side"],
          ["Camera level", "no zoom"],
          ["Six strokes", "or more"],
        ].map(([a, b]) => (
          <li key={a} className="aq-card-tint flex items-center gap-2.5 p-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-700 text-white">
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m5 12 5 5 9-10" />
              </svg>
            </span>
            <span className="text-sm leading-tight">
              <span className="block font-semibold text-slate-900">{a}</span>
              <span className="block text-xs text-slate-500">{b}</span>
            </span>
          </li>
        ))}
      </ul>
    </Window>
  );
}

function FocusPicture() {
  return (
    <Window title="Your result">
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div>
          <span className="inline-flex rounded-full bg-sky-100 px-2.5 py-1 text-[11px] font-semibold text-sky-800">
            Main focus · 1 of 3
          </span>
          <span className="mt-3 block h-3 w-11/12 rounded-full bg-slate-200" />
          <span className="mt-2 block h-3 w-8/12 rounded-full bg-slate-200" />
          <span className="mt-4 block h-2 w-full rounded-full bg-slate-100" />
          <span className="mt-1.5 block h-2 w-10/12 rounded-full bg-slate-100" />
          <span className="mt-1.5 block h-2 w-9/12 rounded-full bg-slate-100" />
          <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white">
            Show me the frame
          </span>
        </div>
        <div className="relative overflow-hidden rounded-xl">
          <svg
            viewBox="200 110 420 150"
            className="block h-full w-full"
            aria-hidden="true"
            preserveAspectRatio="xMidYMid slice"
          >
            <image
              href="/images/hero/underwater-reach.jpg"
              x="0"
              y="0"
              width="800"
              height="333"
            />
            <g
              fill="none"
              stroke="#fff"
              strokeWidth="3.5"
              strokeLinecap="round"
            >
              <path d="M212 172 L282 170 L405 206 L522 206 L605 190" />
            </g>
            <path
              d="M258 171 A 24 24 0 0 1 300 182"
              fill="none"
              stroke="#fbbf24"
              strokeWidth="4"
            />
            {[
              [212, 172],
              [282, 170],
              [405, 206],
              [522, 206],
            ].map(([x, y]) => (
              <circle
                key={x}
                cx={x}
                cy={y}
                r="5.5"
                fill="#fff"
                stroke="#0369a1"
                strokeWidth="2"
              />
            ))}
          </svg>
          <span className="absolute right-2 bottom-2 rounded-full bg-amber-300 px-2.5 py-1 text-[11px] font-semibold text-[#3b2600]">
            Where it shows
          </span>
        </div>
      </div>
    </Window>
  );
}

function TrainPicture() {
  const days = ["M", "T", "W", "T", "F", "S", "S"];
  return (
    <Window title="Training">
      <div className="grid grid-cols-7 gap-1.5">
        {days.map((d, i) => (
          <span
            key={i}
            className={`flex flex-col items-center gap-1.5 rounded-xl py-2 text-xs font-semibold ring-1 ${
              i === 1 || i === 4
                ? "bg-sky-50 text-sky-800 ring-sky-300"
                : "bg-surface text-slate-500 ring-slate-200"
            }`}
          >
            {d}
            <span
              className={`h-1.5 w-1.5 rounded-full ${i === 1 || i === 4 ? "bg-sky-600" : "bg-transparent"}`}
            />
          </span>
        ))}
      </div>
      <div className="aq-card-tint mt-4 flex items-center gap-3 p-3">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-sky-700 shadow-sm dark:bg-white/10">
          <svg
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M3 15c2 0 2-2 4.5-2S10 15 12 15s2-2 4.5-2S19 15 21 15M3 19c2 0 2-2 4.5-2S10 19 12 19s2-2 4.5-2S19 19 21 19" />
            <circle cx="15" cy="6" r="2" />
          </svg>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">
            Drill for your main focus
          </span>
          <span className="mt-1 block h-2 w-8/12 rounded-full bg-sky-200/70" />
        </span>
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-dashed border-sky-300 px-3 py-3">
        <span className="text-sm font-medium text-slate-700">
          Ready for the next swim?
        </span>
        <span className="inline-flex items-center rounded-full bg-sky-700 px-3 py-1.5 text-xs font-semibold text-white">
          Upload a swim
        </span>
      </div>
    </Window>
  );
}
