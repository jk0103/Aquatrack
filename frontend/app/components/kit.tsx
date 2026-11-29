"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";

// The shared pieces every page outside the result page is built from (styles: the
// "AquaTrack surfaces and motion" block in globals.css):
//   HeroPanel    the page's one deep panel: a swimming photograph under pool-blue water
//   PageIntro    a page's heading and at most one action
//   Disclosure   a titled row that opens what is secondary, with a chevron
//   EmptyState   nothing here yet, and the one thing to do about it
//   Metric       one number with its unit and label
//   Segmented    a small switch between a few views of the same thing
//   TrendChart   real values over sessions; one value is drawn as one point
//   BarStrip     a few real values side by side
// Nothing here holds data: every number shown comes from the caller.

export function PageIntro({
  title,
  lead,
  action,
}: {
  title: string;
  lead?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="text-3xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
          {title}
        </h1>
        {lead && <p className="mt-1 max-w-xl text-sm text-slate-600">{lead}</p>}
      </div>
      {action}
    </header>
  );
}

const chevron = (open: boolean) => (
  <svg
    viewBox="0 0 24 24"
    data-open={open}
    className="aq-chevron h-4 w-4 shrink-0 text-slate-500"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="m6 9 6 6 6-6" />
  </svg>
);

export function Disclosure({
  title,
  hint,
  icon,
  children,
  defaultOpen = false,
  className = "aq-card",
}: {
  title: ReactNode;
  hint?: ReactNode; // a few words shown beside the title while closed
  icon?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className={className}>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls={id}
        className="flex w-full items-center gap-3 rounded-[inherit] px-4 py-3.5 text-left focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none sm:px-5"
      >
        {icon && <span className="shrink-0 text-sky-700">{icon}</span>}
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">{title}</span>
          {hint && <span className="block truncate text-xs text-slate-500">{hint}</span>}
        </span>
        {chevron(open)}
      </button>
      <div id={id} className="aq-fold" data-open={open} inert={!open}>
        <div>
          <div className="px-4 pb-4 text-sm text-slate-700 sm:px-5 sm:pb-5">{children}</div>
        </div>
      </div>
    </section>
  );
}

export function EmptyState({
  icon,
  title,
  lead,
  href,
  action,
  children,
}: {
  icon?: ReactNode;
  title: string;
  lead?: string;
  href?: string;
  action?: string;
  children?: ReactNode;
}) {
  return (
    <div className="aq-card-tint flex flex-col items-center px-6 py-10 text-center">
      {icon && (
        <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-sky-700 shadow-sm dark:bg-white/10">
          {icon}
        </span>
      )}
      <h2 className="text-xl font-semibold text-slate-900">{title}</h2>
      {lead && <p className="mt-1 max-w-sm text-sm text-slate-600">{lead}</p>}
      {href && action && (
        <Link
          href={href}
          className="mt-4 inline-flex min-h-11 items-center rounded-full bg-sky-700 px-5 text-sm font-semibold text-white transition hover:bg-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          {action}
        </Link>
      )}
      {children}
    </div>
  );
}

export function Metric({
  label,
  value,
  unit,
  note,
  onDeep = false,
}: {
  label: string;
  value: ReactNode; // "—" when there is nothing measured
  unit?: string;
  note?: ReactNode;
  onDeep?: boolean; // sits on a deep or mid panel
}) {
  return (
    <div className="min-w-0">
      <p className={`text-xs font-medium ${onDeep ? "text-sky-100/80" : "text-slate-500"}`}>
        {label}
      </p>
      <p
        className={`mt-0.5 font-[family-name:var(--font-display)] text-3xl leading-none font-semibold tabular-nums ${onDeep ? "text-white" : "text-slate-900"}`}
      >
        {value}
        {unit && (
          <span className={`ml-1 text-sm font-medium ${onDeep ? "text-sky-100/80" : "text-slate-500"}`}>
            {unit}
          </span>
        )}
      </p>
      {note && (
        <p className={`mt-1 text-xs ${onDeep ? "text-sky-100/70" : "text-slate-500"}`}>{note}</p>
      )}
    </div>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="inline-flex max-w-full gap-1 overflow-x-auto rounded-full bg-slate-100 p-1"
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={o.id === value}
          onClick={() => onChange(o.id)}
          className={`min-h-[42px] shrink-0 rounded-full px-3.5 text-sm font-medium whitespace-nowrap transition focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none ${
            o.id === value
              ? "bg-white text-sky-800 shadow-sm dark:bg-sky-500/20"
              : "text-slate-600 hover:text-slate-900"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export type TrendPoint = {
  label: string; // what the point is: a date, a session
  value: number | null; // null: not measured in that session (drawn as a gap)
  detail?: string; // shown in the tooltip under the value
  href?: string;
};

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

// Real values, one per session, oldest on the left. A single value is a single point on
// the same axes; nothing is drawn where nothing was measured.
export function TrendChart({
  points,
  unit,
  format = (v: number) => String(Math.round(v * 10) / 10),
  height = 220,
  selected,
  onSelect,
  ariaLabel,
}: {
  points: TrendPoint[];
  unit: string;
  format?: (v: number) => string;
  height?: number;
  selected?: number | null;
  onSelect?: (index: number) => void;
  ariaLabel: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const pad = { l: 44, r: 16, t: 16, b: 30 };
  const w = Math.max(width, 240);
  const innerW = w - pad.l - pad.r;
  const innerH = height - pad.t - pad.b;
  const measured = points.flatMap((p, i) => (p.value === null ? [] : [{ i, v: p.value }]));
  const values = measured.map((m) => m.v);
  const lo = values.length ? Math.min(...values) : 0;
  const hi = values.length ? Math.max(...values) : 1;
  // The axis always spans at least a tenth of the values' own size, so a difference of a
  // frame or two is not drawn as a steep line.
  const mid = (hi + lo) / 2;
  const spread = Math.max(hi - lo, Math.abs(mid) * 0.1, 0.5);
  const y0 = mid - spread * 0.75;
  const y1 = mid + spread * 0.75;
  // Room for at least four sessions, so one or two values are not stretched edge to edge.
  const slots = Math.max(points.length, 4);
  const x = (i: number) => pad.l + (slots === 1 ? innerW / 2 : (innerW * (i + 0.5)) / slots);
  const y = (v: number) => pad.t + innerH * (1 - (v - y0) / (y1 - y0));
  const ticks = [0, 1, 2, 3].map((k) => y0 + ((y1 - y0) * (k + 0.5)) / 4);
  const segments: string[] = [];
  let run: string[] = [];
  points.forEach((p, i) => {
    if (p.value === null) {
      if (run.length > 1) segments.push(run.join(" "));
      run = [];
    } else run.push(`${run.length ? "L" : "M"}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`);
  });
  if (run.length > 1) segments.push(run.join(" "));
  const active = hover ?? selected ?? null;
  const shown = active !== null && points[active]?.value !== null ? active : null;
  const every = Math.max(1, Math.ceil(points.length / Math.max(2, Math.floor(innerW / 64))));

  return (
    <div ref={ref} className="relative w-full" style={{ height }}>
      {width > 0 && (
        <svg
          width={w}
          height={height}
          role="img"
          aria-label={ariaLabel}
          className="block touch-pan-y select-none"
          onPointerLeave={() => setHover(null)}
          onPointerMove={(e) => {
            if (!measured.length) return;
            const box = e.currentTarget.getBoundingClientRect();
            const px = e.clientX - box.left;
            let best = measured[0].i;
            for (const m of measured) if (Math.abs(x(m.i) - px) < Math.abs(x(best) - px)) best = m.i;
            setHover(best);
          }}
          onClick={() => hover !== null && onSelect?.(hover)}
        >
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
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="fill-slate-400 text-[11px] tabular-nums">
                {format(t)}
              </text>
            </g>
          ))}
          {/* Sessions still to come are empty slots on the axis, never invented values. */}
          {Array.from({ length: slots }, (_, i) => (
            <line
              key={i}
              x1={x(i)}
              x2={x(i)}
              y1={height - pad.b}
              y2={height - pad.b + 4}
              className="stroke-slate-300"
            />
          ))}
          {points.map((p, i) =>
            i % every === 0 || i === points.length - 1 ? (
              <text
                key={i}
                x={x(i)}
                y={height - 8}
                textAnchor="middle"
                className="fill-slate-500 text-[11px]"
              >
                {p.label}
              </text>
            ) : null,
          )}
          {segments.map((d, k) => (
            <path
              key={`${k}-${d.length}`}
              d={d}
              fill="none"
              className="aq-draw stroke-sky-600"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={{ ["--len" as string]: String(innerW * 2) }}
            />
          ))}
          {shown !== null && (
            <line
              x1={x(shown)}
              x2={x(shown)}
              y1={pad.t}
              y2={height - pad.b}
              className="stroke-sky-300"
              strokeWidth="1"
            />
          )}
          {measured.map((m) => (
            <circle
              key={m.i}
              cx={x(m.i)}
              cy={y(m.v)}
              r={m.i === shown ? 6 : 4.5}
              className={`aq-fade transition-[r] ${m.i === shown ? "fill-sky-700" : "fill-white stroke-sky-600"}`}
              strokeWidth="2.5"
            />
          ))}
        </svg>
      )}
      {shown !== null && width > 0 && (
        <div
          role="status"
          className="aq-pop pointer-events-none absolute z-10 -translate-x-1/2 rounded-xl bg-slate-900 px-3 py-1.5 text-center text-xs whitespace-nowrap text-white shadow-lg dark:bg-slate-100"
          style={{
            left: Math.min(Math.max(x(shown), 70), w - 70),
            top: Math.max(y(points[shown].value as number) - 54, 0),
          }}
        >
          <span className="block text-sm font-semibold tabular-nums">
            {format(points[shown].value as number)} {unit}
          </span>
          <span className="block text-white/70">
            {points[shown].detail ?? points[shown].label}
          </span>
        </div>
      )}
    </div>
  );
}

// A few real values side by side (one bar per item). `max` fixes the scale when the
// values share one (a percentage); otherwise the largest value fills the height.
export function BarStrip({
  items,
  max,
  format = (v: number) => String(Math.round(v)),
  height = 120,
  ariaLabel,
}: {
  items: { label: string; value: number | null }[];
  max?: number;
  format?: (v: number) => string;
  height?: number;
  ariaLabel: string;
}) {
  const top = max ?? Math.max(1, ...items.map((i) => i.value ?? 0));
  return (
    <div role="img" aria-label={ariaLabel} className="flex items-end gap-2" style={{ height }}>
      {items.map((item, i) => (
        <div key={i} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
          <span className="text-[11px] font-medium text-slate-600 tabular-nums">
            {item.value === null ? "—" : format(item.value)}
          </span>
          <div className="flex w-full max-w-10 flex-1 items-end rounded-md bg-slate-100">
            {item.value !== null && (
              <div
                className="aq-grow w-full rounded-md bg-gradient-to-t from-sky-700 to-sky-400"
                style={{ height: `${Math.max(4, (item.value / top) * 100)}%`, animationDelay: `${i * 40}ms` }}
              />
            )}
          </div>
          <span className="w-full truncate text-center text-[11px] text-slate-500">{item.label}</span>
        </div>
      ))}
    </div>
  );
}

// The pictures a hero can sit on (public/images/hero/, sources in CREDITS.md there).
export const HERO_IMAGES = {
  freestyle: "/images/hero/freestyle.jpg", // a freestyle swimmer at the surface
  reach: "/images/hero/underwater-reach.jpg", // under water, arm at full reach
  pull: "/images/hero/underwater-pull.jpg", // under water, mid-pull, with bubbles
  lanes: "/images/hero/lanes.jpg", // lane ropes from above
} as const;

// The page's one deep panel. The photograph shows on `side` and fades into navy on the
// other, where the words go; on a phone the water covers it evenly. Text inside is white:
// use `text-white`, `text-sky-100/80` for secondary lines and `.aq-hero-inset` for a
// frosted block. `position` is the CSS background-position of the picture.
export function HeroPanel({
  image,
  side = "right",
  position,
  className = "",
  children,
  as: Tag = "section",
  ...rest
}: {
  image: keyof typeof HERO_IMAGES;
  side?: "left" | "right";
  position?: string;
  className?: string;
  children: ReactNode;
  as?: "section" | "div" | "header";
} & Omit<React.HTMLAttributes<HTMLElement>, "className" | "children">) {
  return (
    <Tag className={`aq-hero ${className}`} data-side={side} {...rest}>
      <span
        aria-hidden="true"
        className="aq-hero-photo"
        style={{
          ["--hero" as string]: `url(${HERO_IMAGES[image]})`,
          ...(position ? { ["--hero-pos" as string]: position } : {}),
        }}
      />
      <span aria-hidden="true" className="aq-hero-tint" />
      <span aria-hidden="true" className="aq-hero-water" />
      {children}
    </Tag>
  );
}
