"use client";

import { useEffect, useId, useRef, useState } from "react";

export type SessionPoint = {
  label: string; // under the axis
  value: number | null; // null: not measured in that swim, drawn as a gap
  detail: string; // second line of the tooltip
  // Phase 10J: a limited value is a reference point (a hollow diamond), never part of a line;
  // values of different segments (another filming angle, another definition) are never joined.
  limited?: boolean;
  segment?: string;
};

function niceStep(span: number, count: number): number {
  const raw = span / count;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const unit = raw / pow;
  return (unit <= 1 ? 1 : unit <= 2 ? 2 : unit <= 5 ? 5 : 10) * pow;
}

// One measurement over the swims of one comparable group, oldest on the left, in the kit's
// chart style. Each swim keeps its own slot; a swim without a value leaves a gap and the
// line is never carried across it. `minSpan` keeps the scale at least as wide as what the
// measurement can tell apart, so noise is not drawn as a steep line.
export function SessionChart({
  points,
  unit,
  format,
  minSpan = 0,
  selected,
  onSelect,
  ariaLabel,
  height = 280,
  tickFormat,
}: {
  points: SessionPoint[];
  unit: string;
  format: (v: number) => string;
  minSpan?: number;
  selected: number | null;
  onSelect: (index: number) => void;
  ariaLabel: string;
  height?: number;
  tickFormat?: (v: number) => string; // axis labels, when plain numbers would misread (pace)
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const fill = useId();
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) =>
      setWidth(Math.round(e.contentRect.width)),
    );
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  const pad = { l: 48, r: 12, t: 20, b: 32 };
  const w = Math.max(width, 240);
  const innerW = w - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const measured = points.flatMap((p, i) =>
    p.value === null ? [] : [{ i, v: p.value }],
  );
  const values = measured.map((m) => m.v);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = Math.max(
    hi - lo,
    minSpan,
    Math.abs((hi + lo) / 2) * 0.08,
    1e-6,
  );
  const mid = (hi + lo) / 2;
  const step = niceStep(span * 1.5, 4);
  const y0 = Math.floor((mid - span * 0.75) / step) * step;
  const y1 = Math.ceil((mid + span * 0.75) / step) * step;
  const decimals = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  const ticks: number[] = [];
  for (let t = y0; t <= y1 + step / 2; t += step) ticks.push(t);
  // Room for at least four swims, so one or two values are not stretched edge to edge.
  const slots = Math.max(points.length, 4);
  const x = (i: number) => pad.l + (innerW * (i + 0.5)) / slots;
  const y = (v: number) => pad.t + innerH * (1 - (v - y0) / (y1 - y0));
  const base = height - pad.b;

  const runs: { i: number; v: number }[][] = [];
  let run: { i: number; v: number }[] = [];
  let runSegment: string | undefined;
  points.forEach((p, i) => {
    if (p.value === null || p.limited) {
      if (run.length) runs.push(run);
      run = [];
    } else {
      // a line never crosses into another segment, even between neighbouring values
      if (run.length && (p.segment ?? "") !== runSegment) {
        runs.push(run);
        run = [];
      }
      runSegment = p.segment ?? "";
      run.push({ i, v: p.value });
    }
  });
  if (run.length) runs.push(run);
  const lines = runs.filter((r) => r.length > 1);
  const path = (r: { i: number; v: number }[]) =>
    r
      .map((m, k) => `${k ? "L" : "M"}${x(m.i).toFixed(1)} ${y(m.v).toFixed(1)}`)
      .join(" ");

  const active = hover ?? selected;
  const shown =
    active !== null && points[active]?.value != null ? active : null;
  const every = Math.max(
    1,
    Math.ceil(points.length / Math.max(2, Math.floor(innerW / 76))),
  );
  const nearest = (clientX: number, box: DOMRect) => {
    const px = clientX - box.left;
    let best = measured[0].i;
    for (const m of measured)
      if (Math.abs(x(m.i) - px) < Math.abs(x(best) - px)) best = m.i;
    return best;
  };
  const move = (by: number) => {
    const at = measured.findIndex((m) => m.i === (selected ?? -1));
    const next = measured[Math.min(Math.max(at + by, 0), measured.length - 1)];
    if (next) onSelect(next.i);
  };

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg
          width={w}
          height={height}
          role="img"
          aria-label={`${ariaLabel}. Arrow keys move between swims.`}
          tabIndex={0}
          className="block cursor-pointer touch-pan-y rounded-lg select-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
          onPointerLeave={() => setHover(null)}
          onPointerMove={(e) =>
            e.pointerType === "mouse" &&
            setHover(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))
          }
          onClick={(e) =>
            onSelect(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))
          }
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") move(-1);
            if (e.key === "ArrowRight") move(1);
          }}
        >
          <defs>
            <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#0ea5e9" stopOpacity="0.22" />
              <stop offset="1" stopColor="#0ea5e9" stopOpacity="0" />
            </linearGradient>
          </defs>
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={pad.l}
                x2={w - pad.r}
                y1={y(t)}
                y2={y(t)}
                className="stroke-slate-200"
                strokeDasharray="3 5"
              />
              <text
                x={pad.l - 8}
                y={y(t) + 4}
                textAnchor="end"
                className="fill-slate-400 text-[11px] tabular-nums"
              >
                {tickFormat
                  ? tickFormat(t)
                  : Number(t.toFixed(decimals)) === 0
                    ? (0).toFixed(decimals)
                    : t.toFixed(decimals)}
              </text>
            </g>
          ))}
          {/* Swims still to come are empty slots on the axis, never invented values. */}
          {Array.from({ length: slots }, (_, i) => (
            <line
              key={i}
              x1={x(i)}
              x2={x(i)}
              y1={base}
              y2={base + 4}
              className="stroke-slate-300"
            />
          ))}
          {points.map((p, i) =>
            i % every === 0 || i === shown ? (
              <text
                key={i}
                x={x(i)}
                y={height - 8}
                textAnchor="middle"
                className={`text-[11px] ${i === shown ? "fill-sky-800 font-semibold" : "fill-slate-500"}`}
              >
                {p.label}
              </text>
            ) : null,
          )}
          {lines.map((r) => (
            <path
              key={`a${r[0].i}`}
              d={`${path(r)} L${x(r[r.length - 1].i).toFixed(1)} ${base} L${x(r[0].i).toFixed(1)} ${base} Z`}
              fill={`url(#${fill})`}
              className="aq-fade"
            />
          ))}
          {lines.map((r) => (
            <path
              key={`l${r[0].i}`}
              d={path(r)}
              fill="none"
              className="aq-draw stroke-sky-600"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              pathLength={1}
              style={{ ["--len" as string]: "1" }}
            />
          ))}
          {shown !== null && (
            <line
              x1={x(shown)}
              x2={x(shown)}
              y1={pad.t}
              y2={base}
              className="stroke-sky-300"
              strokeWidth="1"
            />
          )}
          {measured.map((m) =>
            points[m.i].limited ? (
              <rect
                key={m.i}
                data-limited-point
                x={x(m.i) - (m.i === shown ? 6 : 4.5)}
                y={y(m.v) - (m.i === shown ? 6 : 4.5)}
                width={m.i === shown ? 12 : 9}
                height={m.i === shown ? 12 : 9}
                transform={`rotate(45 ${x(m.i)} ${y(m.v)})`}
                className={m.i === shown ? "fill-amber-200 stroke-amber-700" : "fill-white stroke-amber-500"}
                strokeWidth="2"
                strokeDasharray={m.i === shown ? undefined : "2 1.5"}
              />
            ) : (
              <circle
                key={m.i}
                cx={x(m.i)}
                cy={y(m.v)}
                r={m.i === shown ? 6.5 : 4.5}
                className={`transition-[r] duration-150 ${m.i === shown ? "fill-sky-700 stroke-white" : "fill-white stroke-sky-600"}`}
                strokeWidth="2.5"
              />
            ),
          )}
        </svg>
      )}
      {shown !== null && width > 0 && (
        <div
          role="status"
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl bg-slate-900 px-3 py-1.5 text-center text-xs whitespace-nowrap text-white shadow-lg transition-[left,top] duration-150 dark:bg-slate-100"
          style={{
            left: Math.min(Math.max(x(shown), 96), w - 96),
            top: Math.max(y(points[shown].value as number) - 58, 0),
          }}
        >
          <span className="block text-sm font-semibold tabular-nums">
            {format(points[shown].value as number)}
            {unit === "°" || unit === "%" ? unit : ` ${unit}`}
          </span>
          <span className="block opacity-70">{points[shown].detail}</span>
        </div>
      )}
    </div>
  );
}
