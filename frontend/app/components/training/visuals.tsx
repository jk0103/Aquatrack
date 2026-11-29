import type { ReactNode } from "react";

import { Badge } from "@/app/components/ui";
import {
  basisLabel,
  basisTone,
  type Basis,
  type EvidenceClass,
  type SessionStatus,
} from "@/app/lib/training";

// The small visual vocabulary of the Training and Calendar pages: activity diagrams, the
// completion ring, status dots, chips and the short forms of the labels. Presentation only:
// every number drawn here is handed in by the caller.

const CATEGORY: Record<string, string> = {
  warm_up: "Warm-up",
  rhythm_awareness: "Rhythm",
  body_position: "Body position",
  breathing: "Breathing",
  arm_coordination: "Arm timing",
  basic_freestyle: "Freestyle",
  endurance: "Endurance",
  cool_down: "Cool-down",
  custom: "Your own",
};

// Each category keeps to one tint of the pool's blues, so a session's make-up can be read
// from its colours: `tile` for the diagram, `dot` for a small mark, `bar` for a solid
// segment. Nothing here ranks one category above another.
type Look = { tile: string; dot: string; bar: string };
const PLAIN: Look = {
  tile: "bg-slate-100 text-slate-500",
  dot: "bg-slate-100 text-slate-600 ring-slate-400/30",
  bar: "bg-slate-400",
};
const LOOK: Record<string, Look> = {
  warm_up: {
    tile: "bg-sky-50 text-sky-700",
    dot: "bg-sky-50 text-sky-800 ring-sky-600/20",
    bar: "bg-sky-300",
  },
  rhythm_awareness: {
    tile: "bg-teal-50 text-teal-700",
    dot: "bg-teal-50 text-teal-700 ring-teal-600/25",
    bar: "bg-teal-500",
  },
  body_position: {
    tile: "bg-indigo-50 text-indigo-700",
    dot: "bg-indigo-50 text-indigo-700 ring-indigo-600/25",
    bar: "bg-indigo-500",
  },
  breathing: {
    tile: "bg-cyan-50 text-cyan-700 dark:bg-cyan-400/10 dark:text-cyan-300",
    dot: "bg-cyan-50 text-cyan-800 ring-cyan-600/25 dark:bg-cyan-400/10 dark:text-cyan-300",
    bar: "bg-cyan-500",
  },
  arm_coordination: {
    tile: "bg-sky-100 text-sky-800",
    dot: "bg-sky-100 text-sky-800 ring-sky-700/25",
    bar: "bg-sky-600",
  },
  basic_freestyle: {
    tile: "bg-blue-50 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300",
    dot: "bg-blue-50 text-blue-800 ring-blue-600/25 dark:bg-blue-400/15 dark:text-blue-300",
    bar: "bg-blue-600 dark:bg-blue-400",
  },
  endurance: {
    tile: "bg-[#0a4a7c] text-sky-100",
    dot: "bg-[#0a4a7c] text-white ring-white/0",
    bar: "bg-[#0a4a7c] dark:bg-sky-200",
  },
  cool_down: {
    tile: "bg-slate-100 text-slate-600",
    dot: "bg-slate-100 text-slate-700 ring-slate-400/30",
    bar: "bg-slate-300 dark:bg-slate-400",
  },
};
export function categoryLook(category: string): Look {
  return LOOK[category] ?? PLAIN;
}

// A category as a small labelled mark in its own tint.
export function CategoryChip({ category }: { category: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-1.5 text-xs font-medium text-slate-600">
      <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${categoryLook(category).bar}`} />
      <span className="truncate">{categoryLabel(category)}</span>
    </span>
  );
}

// The stored intensity word as three rising bars. Only the words the library uses are
// drawn; any other value is shown as the word alone, never guessed into a level.
const LEVEL: Record<string, number> = { easy: 1, moderate: 2, brisk: 3 };
export function IntensityMark({ value, onDeep = false }: { value: string; onDeep?: boolean }) {
  if (!value) return null;
  const level = LEVEL[value.toLowerCase()];
  const on = onDeep ? "bg-white" : "bg-sky-600";
  const off = onDeep ? "bg-white/25" : "bg-slate-300";
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${onDeep ? "text-sky-50" : "text-slate-600"}`}
    >
      {level && (
        <span aria-hidden="true" className="flex items-end gap-[2px]">
          {[1, 2, 3].map((n) => (
            <span
              key={n}
              className={`w-[4px] rounded-[1px] ${n <= level ? on : off}`}
              style={{ height: 4 + n * 3 }}
            />
          ))}
        </span>
      )}
      <span>
        <span className="sr-only">Intensity: </span>
        {value}
      </span>
    </span>
  );
}

// A session's steps as one bar: a segment per activity, as wide as its planned minutes, in
// its category's tint. With `showDone` (a session the swimmer marked completed) the
// activities they did not tick are drawn faint.
export function SessionShape({
  items,
  showDone = false,
  label = "Activities",
}: {
  items: { name: string; minutes: number; category: string; done?: boolean }[];
  showDone?: boolean;
  label?: string;
}) {
  return (
    <ol aria-label={label} className="flex h-2 w-full gap-[3px]">
      {items.map((item, i) => (
        <li
          key={`${item.name}-${i}`}
          title={`${item.name} · ${item.minutes} min`}
          style={{ flexGrow: Math.max(item.minutes, 1) }}
          className={`min-w-1.5 basis-0 rounded-full ${categoryLook(item.category).bar} ${
            showDone && !item.done ? "opacity-25" : ""
          }`}
        >
          <span className="sr-only">
            {item.name}, {item.minutes} min
            {showDone ? (item.done ? ", done" : ", not done") : ""}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function categoryLabel(category: string): string {
  return CATEGORY[category] ?? (category ? category.replace(/_/g, " ") : "Your own");
}

// One line per basis. A plan or activity that does not rest on a finding says so.
export function basisShort(basis: Basis | null): string {
  if (basis === "analysis_based")
    return "Linked to a finding in your analysis: something to look at, not a confirmed fault.";
  if (basis === "goal_based") return "From your goals. No problem was found in your swimming.";
  if (basis === "general")
    return "General practice. No problem was found in your swimming; add goals to shape it.";
  return "You wrote this session yourself.";
}

export function evidenceShort(c: EvidenceClass | null): string {
  if (c === "research_supported") return "Research-supported";
  if (c === "coaching_guidance") return "Coaching guidance";
  if (c === "general_suggestion") return "General suggestion";
  return "";
}

export function BasisBadge({ basis }: { basis: Basis | null }) {
  return <Badge tone={basisTone(basis)}>{basisLabel(basis)}</Badge>;
}

export function Chip({ children, onDeep = false }: { children: ReactNode; onDeep?: boolean }) {
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-xs font-medium ${
        onDeep ? "bg-white/12 text-sky-50" : "bg-slate-100 text-slate-700"
      }`}
    >
      <span className="truncate">{children}</span>
    </span>
  );
}

const line = {
  fill: "none",
  stroke: "currentColor",
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

// The water surface, drawn like the pool's lane line.
const surface = (y: number) => (
  <line x1="6" x2="114" y1={y} y2={y} {...line} strokeWidth="2" strokeDasharray="5 6" opacity="0.35" />
);

function art(category: string): ReactNode {
  switch (category) {
    case "body_position":
      // A level body under the surface, with the dropped-hips line it is compared to.
      return (
        <>
          {surface(22)}
          <line x1="24" y1="36" x2="92" y2="54" {...line} strokeWidth="3" strokeDasharray="2 7" opacity="0.3" />
          <line x1="24" y1="36" x2="88" y2="36" {...line} strokeWidth="8" />
          <circle cx="100" cy="36" r="6" fill="currentColor" />
        </>
      );
    case "breathing":
      // The head turning to the side at the surface, air going out under water.
      return (
        <>
          {surface(34)}
          <circle cx="60" cy="38" r="12" {...line} strokeWidth="4" />
          <path d="M80 30a22 22 0 0 0-14-14" {...line} strokeWidth="3" />
          <path d="m64 12 2 4.5-5 .5" {...line} strokeWidth="3" />
          <circle cx="36" cy="48" r="2.5" fill="currentColor" opacity="0.5" />
          <circle cx="28" cy="56" r="3.5" fill="currentColor" opacity="0.35" />
          <circle cx="40" cy="60" r="2" fill="currentColor" opacity="0.5" />
        </>
      );
    case "arm_coordination":
      // One arm through three moments: reach, pull, recover.
      return (
        <>
          {surface(28)}
          {[22, 60, 98].map((x, i) => (
            <g key={x}>
              <line x1={x - 14} y1="40" x2={x + 6} y2="40" {...line} strokeWidth="6" opacity="0.45" />
              <circle cx={x + 6} cy="40" r="3.5" fill="currentColor" />
              <path
                d={
                  i === 0
                    ? `M${x + 6} 40 L${x + 20} 37`
                    : i === 1
                      ? `M${x + 6} 40 L${x + 10} 50 L${x + 4} 60`
                      : `M${x + 6} 40 L${x - 2} 24 L${x + 8} 18`
                }
                {...line}
                strokeWidth="3.5"
              />
            </g>
          ))}
        </>
      );
    case "rhythm_awareness":
      // Strokes along a length at an even spacing.
      return (
        <>
          <line x1="10" x2="110" y1="46" y2="46" {...line} strokeWidth="3" opacity="0.4" />
          {[18, 35, 52, 69, 86, 103].map((x) => (
            <g key={x}>
              <line x1={x} x2={x} y1="46" y2="30" {...line} strokeWidth="3" />
              <circle cx={x} cy="24" r="4.5" fill="currentColor" />
            </g>
          ))}
        </>
      );
    case "basic_freestyle":
      // A swimmer at the surface: one arm reaching, the other leaving the water.
      return (
        <>
          {surface(30)}
          <line x1="30" y1="42" x2="78" y2="38" {...line} strokeWidth="7" />
          <circle cx="88" cy="36" r="6" fill="currentColor" />
          <path d="M80 39 L104 36" {...line} strokeWidth="3.5" />
          <path d="M70 38 L58 22 L46 20" {...line} strokeWidth="3.5" />
          <path d="M30 42 L16 46 M30 43 L18 52" {...line} strokeWidth="3" opacity="0.55" />
        </>
      );
    case "endurance":
      // Length after length in a lane.
      return (
        <>
          <rect x="10" y="12" width="100" height="48" rx="8" {...line} strokeWidth="2.5" opacity="0.4" />
          <path d="M22 24 H94 a6 6 0 0 1 0 12 H26 a6 6 0 0 0 0 12 H96" {...line} strokeWidth="3.5" />
          <path d="m91 43 6 5-6 5" {...line} strokeWidth="3.5" />
        </>
      );
    case "warm_up":
    case "cool_down": {
      // Effort easing up, or easing off.
      const heights = category === "warm_up" ? [14, 22, 30, 38] : [38, 30, 22, 14];
      return (
        <>
          {heights.map((h, i) => (
            <rect
              key={i}
              x={28 + i * 18}
              y={56 - h}
              width="10"
              height={h}
              rx="5"
              fill="currentColor"
              opacity={0.35 + (h / 38) * 0.65}
            />
          ))}
          <line x1="14" x2="106" y1="60" y2="60" {...line} strokeWidth="2" strokeDasharray="5 6" opacity="0.35" />
        </>
      );
    }
    default:
      // No diagram says anything true about an activity the swimmer typed in: plain water.
      return (
        <>
          <path d="M14 30c10-8 20 8 30 0s20 8 30 0 20 8 30 0" {...line} strokeWidth="3.5" opacity="0.8" />
          <path d="M14 46c10-8 20 8 30 0s20 8 30 0 20 8 30 0" {...line} strokeWidth="3.5" opacity="0.4" />
        </>
      );
  }
}

// A simple line diagram for an activity's category, on a pale tile.
export function ActivityArt({
  category,
  className = "h-14 w-20",
}: {
  category: string;
  className?: string;
}) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-xl ${categoryLook(category).tile} ${className}`}
    >
      <svg viewBox="0 0 120 72" className="h-full w-full" aria-hidden="true">
        {art(category)}
      </svg>
    </span>
  );
}

// Sessions the swimmer marked done, out of the sessions in the period. Nothing is drawn as
// done unless the swimmer recorded it.
export function ProgressRing({
  done,
  total,
  size = 76,
}: {
  done: number;
  total: number;
  size?: number;
}) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const share = total > 0 ? Math.min(1, done / total) : 0;
  return (
    <div
      role="img"
      aria-label={`${done} of ${total} sessions marked done`}
      className="relative shrink-0"
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 72 72" className="h-full w-full -rotate-90">
        <circle cx="36" cy="36" r={r} fill="none" stroke="rgb(255 255 255 / 0.18)" strokeWidth="7" />
        {share > 0 && (
          <circle
            cx="36"
            cy="36"
            r={r}
            fill="none"
            stroke="#7dd3fc"
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={`${c * share} ${c}`}
            className="aq-fade"
          />
        )}
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-[family-name:var(--font-display)] text-xl leading-none font-semibold text-white tabular-nums">
        {done}
        <span className="text-sm font-medium text-sky-100/80">/{total}</span>
      </span>
    </div>
  );
}

// One mark per session on a day. `onLight`: the day is the selected (white) one or the dot
// sits on a white panel.
export function StatusDot({ status, onLight = false }: { status: SessionStatus; onLight?: boolean }) {
  const look = {
    planned: onLight ? "border-2 border-sky-700" : "border-2 border-sky-200",
    completed: onLight ? "bg-sky-700" : "bg-white",
    skipped: onLight ? "bg-amber-500" : "bg-amber-300",
    canceled: onLight ? "bg-slate-300" : "bg-white/30",
    replaced: onLight ? "bg-slate-300" : "bg-white/30",
  }[status];
  return (
    <span
      aria-hidden="true"
      data-status={status}
      className={`block h-2.5 w-2.5 rounded-full ${look}`}
    />
  );
}

export function CheckIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...line} strokeWidth="2.6">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  );
}

export function CloseIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...line} strokeWidth="2.4">
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

export function ArrowIcon({ back = false, className = "h-5 w-5" }: { back?: boolean; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" {...line} strokeWidth="2.4">
      <path d={back ? "m14.5 6-6 6 6 6" : "m9.5 6 6 6-6 6"} />
    </svg>
  );
}

export function DotsIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true" fill="currentColor">
      <circle cx="5" cy="12" r="1.9" />
      <circle cx="12" cy="12" r="1.9" />
      <circle cx="19" cy="12" r="1.9" />
    </svg>
  );
}

// The small text link style used inside cards.
export const linkClass = "font-medium text-sky-700 hover:text-sky-900";
