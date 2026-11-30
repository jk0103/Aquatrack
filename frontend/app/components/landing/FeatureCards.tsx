import type { ReactNode } from "react";

import {
  CalendarIcon,
  ChartIcon,
  HistoryIcon,
  PlanIcon,
  UserIcon,
  VideoIcon,
} from "@/app/components/icons";
import { Reveal } from "@/app/components/landing/Reveal";

// The six key features: their words, and a picture for each, a pool photograph
// (public/images/hero/CREDITS.md) with a small drawing of that part of the app on it. The
// pictures carry no results. FeatureStory shows them one at a time as the page scrolls;
// FeatureSummary lists all six afterwards.

const IMG = {
  reach: "/images/hero/underwater-reach.jpg",
  pull: "/images/hero/underwater-pull.jpg",
  free: "/images/hero/freestyle.jpg",
  lanes: "/images/hero/lanes.jpg",
};

export type Feature = {
  title: string;
  note: string; // one line, for the story
  short: string; // a few words, for the summary
  Icon: (p: { className?: string }) => ReactNode;
  image: string;
  pos: string;
  art?: ReactNode;
};

export const features: Feature[] = [
  {
    title: "Video analysis",
    note: "Upload one length. Your joints are tracked and your stroke is measured.",
    short: "Your stroke, measured.",
    Icon: VideoIcon,
    image: "",
    pos: "",
    art: <Skeleton />,
  },
  {
    title: "History & compare",
    note: "Every swim is kept. Put any two side by side.",
    short: "Two swims, side by side.",
    Icon: HistoryIcon,
    image: IMG.pull,
    pos: "60% 50%",
    art: <SideBySide />,
  },
  {
    title: "Progress",
    note: "See how your stroke changes from swim to swim.",
    short: "Your stroke over time.",
    Icon: ChartIcon,
    image: IMG.lanes,
    pos: "50% 40%",
    art: <Trail />,
  },
  {
    title: "Training plans",
    note: "Sessions built around what your analysis found.",
    short: "Built from your analysis.",
    Icon: PlanIcon,
    image: IMG.free,
    pos: "40% 40%",
  },
  {
    title: "Calendar",
    note: "Plan your week, and move sessions when life happens.",
    short: "Your week of sessions.",
    Icon: CalendarIcon,
    image: IMG.lanes,
    pos: "20% 80%",
    art: <Week />,
  },
  {
    title: "Your level & goals",
    note: "Feedback pitched to you, from first lengths to racing.",
    short: "Feedback pitched to you.",
    Icon: UserIcon,
    image: IMG.pull,
    pos: "85% 45%",
  },
];

// One feature's picture, filling its box.
export function FeaturePicture({ f }: { f: Feature }) {
  return (
    <span className="absolute inset-0 isolate overflow-hidden bg-[#062a4d]">
      {f.image ? (
        <span
          aria-hidden="true"
          className="aq-pop-img absolute inset-0 -z-10 bg-cover"
          style={{
            backgroundImage: `url(${f.image})`,
            backgroundPosition: f.pos,
          }}
        />
      ) : (
        f.art
      )}
      <span
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgb(4_30_58/0)_0%,rgb(4_30_58/0.2)_55%,rgb(4_30_58/0.6)_100%)]"
      />
      {f.image && f.art && (
        <span
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center p-6"
        >
          {f.art}
        </span>
      )}
    </span>
  );
}

// All six at a glance, after the story: small tiles that pop up in turn.
export function FeatureSummary() {
  return (
    <Reveal
      as="ul"
      className="aq-pop-grid grid gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-4"
    >
      {features.map((f, i) => (
        <li
          key={f.title}
          className="glass glass-glow aq-lift flex items-center gap-4 rounded-[1.25rem] p-4"
        >
          <span className="relative h-16 w-20 shrink-0 overflow-hidden rounded-xl">
            <FeaturePicture f={f} />
          </span>
          <span className="min-w-0">
            <span className="flex items-baseline gap-2">
              <span className="font-[family-name:var(--font-display)] text-sm font-semibold text-sky-700 tabular-nums">
                {String(i + 1).padStart(2, "0")}
              </span>
              <span className="truncate font-[family-name:var(--font-display)] text-xl leading-tight font-semibold text-slate-900">
                {f.title}
              </span>
            </span>
            <span className="block text-sm text-slate-600">{f.short}</span>
          </span>
        </li>
      ))}
    </Reveal>
  );
}

// The swimmer with tracked joints drawn on the frame. The photograph is inside the drawing
// so the joints stay on the body at any card size.
function Skeleton() {
  const pts: [number, number][] = [
    [142, 168],
    [212, 172],
    [282, 170],
    [405, 206],
    [522, 206],
    [655, 182],
  ];
  return (
    <svg
      viewBox="110 70 600 240"
      preserveAspectRatio="xMidYMid slice"
      className="aq-pop-img absolute inset-0 -z-10 h-full w-full"
    >
      <image
        href="/images/hero/underwater-reach.jpg"
        x="0"
        y="0"
        width="800"
        height="333"
      />
      <polyline
        points={pts.map((p) => p.join(",")).join(" ")}
        fill="none"
        stroke="#fff"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className="aq-draw"
        style={{ ["--len" as string]: 560 }}
      />
      {pts.map(([x, y], i) => (
        <circle
          key={i}
          cx={x}
          cy={y}
          r="6"
          fill="#fff"
          stroke="#0369a1"
          strokeWidth="2.5"
          className="aq-joint"
          style={{ animationDelay: `${i * 0.15}s` }}
        />
      ))}
      <path
        d="M258 171 A 24 24 0 0 1 300 182"
        fill="none"
        stroke="#fbbf24"
        strokeWidth="3.5"
      />
    </svg>
  );
}

function SideBySide() {
  return (
    <span className="flex w-full max-w-xs gap-2">
      {[IMG.reach, IMG.pull].map((src) => (
        <span
          key={src}
          className="h-20 flex-1 rounded-xl bg-cover ring-2 ring-white/70"
          style={{
            backgroundImage: `url(${src})`,
            backgroundPosition: "45% 55%",
          }}
        />
      ))}
    </span>
  );
}

function Trail() {
  return (
    <svg viewBox="0 0 200 60" className="w-full max-w-xs" fill="none">
      <path
        d="M6 44 C 36 40, 46 22, 66 26 S 104 46, 124 32 S 164 14, 194 20"
        stroke="#fff"
        strokeWidth="3"
        strokeLinecap="round"
        className="aq-draw"
        style={{ ["--len" as string]: 260 }}
      />
      {[
        [6, 44],
        [66, 26],
        [124, 32],
        [194, 20],
      ].map(([x, y]) => (
        <circle
          key={x}
          cx={x}
          cy={y}
          r="5"
          fill="#fbbf24"
          stroke="#fff"
          strokeWidth="2"
        />
      ))}
    </svg>
  );
}

function Week() {
  return (
    <span className="grid w-full max-w-xs grid-cols-7 gap-1">
      {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
        <span
          key={i}
          className={`flex h-12 items-center justify-center rounded-lg text-xs font-semibold backdrop-blur ${
            i === 1 || i === 4
              ? "bg-white text-[#075985]"
              : "bg-white/15 text-white ring-1 ring-white/25"
          }`}
        >
          {d}
        </span>
      ))}
    </span>
  );
}
