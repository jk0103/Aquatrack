"use client";

import {
  useEffect,
  useId,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

// The pieces the result page's stage is built from (ProblemFrameStage.tsx): the pill row,
// the pool backdrop, the gauges and the round buttons. They draw what they are given;
// there is no sample data in here.

// The pill row itself, shared by the example and real results: [label, value] pairs.
export function PillRow({ pills }: { pills: [string, string][] }) {
  return (
    <ul className="flex gap-2 overflow-x-auto pt-1 pb-2">
      {pills.map(([label, value]) => (
        <li
          key={label}
          className="group relative flex shrink-0 cursor-default items-center gap-1.5 overflow-hidden rounded-full border border-slate-200 bg-surface px-3.5 py-1.5 text-sm shadow-sm transition duration-300 ease-out hover:-translate-y-0.5 hover:border-sky-300 hover:bg-sky-50 hover:shadow-md hover:shadow-sky-900/10"
        >
          {/* A soft ripple of light sweeps across on hover */}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 -skew-x-12 bg-gradient-to-r from-transparent via-white/80 to-transparent opacity-0 transition-[left,opacity] duration-700 ease-out group-hover:left-full group-hover:opacity-100"
          />
          <span className="relative text-slate-500 transition-colors duration-300 group-hover:text-sky-700">
            {label}
          </span>
          <span className="relative font-display text-base font-semibold text-slate-900 tabular-nums transition-colors duration-300 group-hover:text-sky-900">
            {value}
          </span>
        </li>
      ))}
    </ul>
  );
}

// Lane progress: a smooth bar that fills on load (bar-fill in globals.css).
export function LaneProgress({
  title,
  value,
  pct,
  left,
  right,
}: {
  title: string;
  value: string;
  pct: number;
  left: string;
  right: string;
}) {
  return (
    <div className="rounded-xl bg-slate-50 p-3">
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium text-slate-800">{title}</span>
        <span className="text-slate-500">
          <span className="font-semibold text-slate-900">{value}</span> {pct}%
        </span>
      </div>
      <div className="relative mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200 ring-1 ring-slate-300/70 ring-inset">
        <div
          className="bar-fill h-full rounded-full bg-gradient-to-r from-sky-600 to-cyan-400"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-2 flex justify-between text-xs text-slate-500">
        <span>{left}</span>
        <span>{right}</span>
      </div>
    </div>
  );
}

export function GaugeTile({
  title,
  badge,
  children,
}: {
  title: string;
  badge?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col rounded-xl bg-slate-50 p-3">
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-slate-700">{title}</span>
        {badge}
      </div>
      {children}
    </div>
  );
}

// Speedometer-style gauge, 0 to 70 strokes per minute, with the target band marked when
// there is one.
export function RateGauge({ value: target_value, target }: { value: number; target?: [number, number] }) {
  // Needle and arc sweep up from 0 when the page opens.
  const value = useCountUp(target_value);
  const max = 70;
  const start = 135;
  const sweep = 270;
  const angle = (v: number) => ((start + (v / max) * sweep) * Math.PI) / 180;
  const point = (v: number, r: number) => [
    50 + r * Math.cos(angle(v)),
    50 + r * Math.sin(angle(v)),
  ];
  const arc = (from: number, to: number, r: number) => {
    const [x1, y1] = point(from, r);
    const [x2, y2] = point(to, r);
    const large = ((to - from) / max) * sweep > 180 ? 1 : 0;
    return `M${x1} ${y1} A${r} ${r} 0 ${large} 1 ${x2} ${y2}`;
  };
  const [nx, ny] = point(value, 30);
  return (
    <div className="flex flex-1 flex-col items-center justify-center">
      <svg
        viewBox="0 0 100 88"
        className="w-full max-w-[150px]"
        role="img"
        aria-label={`${target_value} strokes per minute`}
      >
        <path
          d={arc(0, max, 40)}
          fill="none"
          className="stroke-slate-300"
          strokeWidth="7"
          strokeLinecap="round"
        />
        {target && (
          <path d={arc(target[0], target[1], 40)} fill="none" stroke="#2dd4bf" strokeWidth="7" />
        )}
        {value > 0.5 && (
          <path
            d={arc(0, value, 40)}
            fill="none"
            className="stroke-sky-600"
            strokeWidth="3"
            strokeLinecap="round"
          />
        )}
        {[0, 10, 20, 30, 40, 50, 60, 70].map((t) => {
          const [x1, y1] = point(t, 31);
          const [x2, y2] = point(t, 34);
          const [tx, ty] = point(t, 24);
          return (
            <g key={t}>
              <line x1={x1} y1={y1} x2={x2} y2={y2} className="stroke-slate-400" strokeWidth="1" />
              <text x={tx} y={ty + 2} textAnchor="middle" fontSize="5.5" className="fill-slate-500">
                {t}
              </text>
            </g>
          );
        })}
        <line
          x1="50"
          y1="50"
          x2={nx}
          y2={ny}
          className="stroke-slate-900"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle cx="50" cy="50" r="3.5" className="fill-slate-900" />
        <text
          x="50"
          y="84"
          textAnchor="middle"
          fontSize="13"
          fontWeight="700"
          className="fill-slate-900 font-display"
        >
          {Math.round(value)}/min
        </text>
      </svg>
    </div>
  );
}

// Round tank that fills with water to the score. The water rises on load, then two wave
// layers drift past each other and a few bubbles float up (animations in globals.css).
export function WaterGauge({
  value,
  caption = "out of 100",
  label = `Technique score ${value}`,
}: {
  value: number;
  caption?: string;
  label?: string;
}) {
  // The card can render twice (laptop and phone layouts), so SVG ids must be unique.
  const id = useId();
  const level = 86 - (value / 100) * 72; // y of the water surface inside the circle
  // One wave period is 50 units; the path is 4 periods long so sliding it by 50 loops cleanly.
  const wave = (y: number, amp: number) =>
    `M-50 ${y} Q-37.5 ${y - amp} -25 ${y} T0 ${y} T25 ${y} T50 ${y} T75 ${y} T100 ${y} T125 ${y} T150 ${y} V120 H-50 Z`;
  return (
    <div className="flex flex-1 flex-col items-center justify-center">
      <svg
        viewBox="0 0 100 100"
        className="w-full max-w-[130px]"
        role="img"
        aria-label={label}
      >
        <defs>
          <clipPath id={`${id}-circle`}>
            <circle cx="50" cy="50" r="36" />
          </clipPath>
          <linearGradient id={`${id}-water`} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" />
            <stop offset="100%" stopColor="#0369a1" />
          </linearGradient>
        </defs>
        <circle
          cx="50"
          cy="50"
          r="42"
          fill="none"
          className="stroke-slate-300"
          strokeWidth="4"
          strokeDasharray="2 3"
        />
        <circle cx="50" cy="50" r="36" className="fill-slate-50" />
        <g clipPath={`url(#${id}-circle)`}>
          <g className="water-rise" style={{ "--rise": `${100 - level}px` } as CSSProperties}>
            <g className="water-bob">
              {/* Back wave: lighter, slower, drifting the other way */}
              <path
                className="wave-slide wave-slide-back"
                d={wave(level - 2, 3)}
                fill="#7dd3fc"
                opacity="0.6"
              />
              <path className="wave-slide" d={wave(level, 4)} fill={`url(#${id}-water)`} />
            </g>
            {[
              [38, 0],
              [57, 1.4],
              [47, 2.6],
            ].map(([cx, delay]) => (
              <circle
                key={cx}
                className="water-bubble"
                cx={cx}
                cy="84"
                r="1.6"
                fill="#e0f2fe"
                style={{ animationDelay: `${delay}s` }}
              />
            ))}
          </g>
        </g>
        <text
          x="50"
          y="47"
          textAnchor="middle"
          fontSize="24"
          fontWeight="700"
          className={`font-display ${value > 55 ? "fill-white" : "fill-slate-900"}`}
        >
          {value}
        </text>
        <text
          x="50"
          y="60"
          textAnchor="middle"
          fontSize="7"
          className={value > 45 ? "fill-sky-50/90" : "fill-slate-500"}
        >
          {caption}
        </text>
      </svg>
    </div>
  );
}

export function RoundButton({
  label,
  children,
  onClick,
  active = false,
}: {
  label: string;
  children: ReactNode;
  onClick?: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      title={label}
      className={`tap-target flex h-9 w-9 items-center sm:h-10 sm:w-10 justify-center rounded-full shadow-md transition ${
        active
          ? "bg-white text-[#075985]"
          : "bg-white/20 text-white backdrop-blur hover:bg-white/30"
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className="h-5 w-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {children}
      </svg>
    </button>
  );
}

export function PoolBackdrop() {
  return (
    <svg
      aria-hidden="true"
      className="absolute inset-0 h-full w-full"
      preserveAspectRatio="none"
      viewBox="0 0 100 100"
    >
      {Array.from({ length: 12 }, (_, i) => (
        <line
          key={i}
          x1={i * 9}
          x2={i * 9}
          y1="0"
          y2="100"
          stroke="#ffffff"
          strokeOpacity="0.05"
          strokeWidth="0.3"
        />
      ))}
      {[6, 94].map((y) => (
        <line
          key={y}
          x1="0"
          x2="100"
          y1={y}
          y2={y}
          stroke="#67e8f9"
          strokeOpacity="0.45"
          strokeWidth="1.2"
          strokeDasharray="3 2"
        />
      ))}
    </svg>
  );
}

// Counts from 0 up to `target` over `ms`, easing out, then stays there. Skipped when the
// visitor prefers reduced motion.
function useCountUp(target: number, ms = 1400) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    const duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : ms;
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const t = duration ? Math.min(1, (now - start) / duration) : 1;
      setValue(target * (1 - Math.pow(1 - t, 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, ms]);
  return value;
}
