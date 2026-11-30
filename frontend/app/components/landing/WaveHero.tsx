"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, type ReactNode } from "react";

import { ChevronIcon } from "@/app/components/icons";
import {
  prefersReducedMotion,
  useScrollProgress,
} from "@/app/components/landing/useScrollProgress";

// The landing page's opening, after The Ocean Agency's: one photograph of pool lanes is
// fixed behind the whole screen. A pale veil lies over it, and shapes cut in that veil
// (a tall slot, a square, a circle, a half-moon, a wave) are holes that show the lanes
// clearly. The one-sentence description runs across them in large type, on ruled lines.
// Scrolling pins the screen while the pool itself rolls in from the right behind a moving
// wave edge: the lanes the holes showed, now whole, and the words turn white over them.
//
// Every hole's picture is the same fixed photograph, so the holes line up as true windows
// onto one pool. That needs no transform on any of their ancestors (a transform would
// detach a fixed background), so only the words drift.
//
// Two copies sit on top of each other: the veiled one underneath (the real, readable one)
// and the pool one, cut to the wave's shape. The deep copy ignores the pointer and is
// hidden from assistive technology, so links always reach the real ones.

const AMPLITUDE = 34; // px, how far the wave edge swings either side
const WAVELENGTH = 260; // px between crests down the edge

function wavePath(width: number, height: number, progress: number) {
  const amp = AMPLITUDE * (1 - progress * 0.5);
  // From fully off to the right (0) to fully over the left edge (1).
  const base = width + amp + 2 - (width + 2 * amp + 4) * progress;
  const phase = progress * Math.PI * 5;
  const step = 12;
  let d = `M${width + 2} 0 L${(base + amp * Math.sin(phase)).toFixed(1)} 0`;
  for (let y = step; y <= height + step; y += step) {
    const x = base + amp * Math.sin((2 * Math.PI * y) / WAVELENGTH + phase);
    d += ` L${x.toFixed(1)} ${Math.min(y, height + 2)}`;
  }
  return `${d} L${width + 2} ${height + 2} Z`;
}

// Each hole: where it rests (left/top in % of the screen, size in vw or vh), how far it
// drifts left while the water rolls in (vw; the holes travel at different speeds, so they
// slide past each other and past the words), and where it starts when the page loads,
// small and scattered, before it flies to its place.
type Hole = {
  x: number;
  y: number;
  w: number;
  h: number;
  hUnit: "vw" | "vh";
  drift: number;
  from: [number, number];
  shape: string;
};

const DESKTOP: Hole[] = [
  {
    x: 54,
    y: 7,
    w: 9,
    h: 34,
    hUnit: "vh",
    drift: -16,
    from: [70, 60],
    shape: "",
  },
  {
    x: 2.5,
    y: 42,
    w: 7.5,
    h: 7.5,
    hUnit: "vw",
    drift: -9,
    from: [24, 12],
    shape: "",
  },
  {
    x: 35,
    y: 57,
    w: 8.5,
    h: 8.5,
    hUnit: "vw",
    drift: -12,
    from: [52, 82],
    shape: "rounded-full",
  },
  {
    x: 93,
    y: 36,
    w: 7,
    h: 28,
    hUnit: "vh",
    drift: -30,
    from: [86, 14],
    shape: "rounded-l-full",
  },
  {
    x: 72,
    y: 71,
    w: 17,
    h: 14,
    hUnit: "vh",
    drift: -22,
    from: [12, 76],
    shape: "aq-wave-mask",
  },
];
const PHONE: Hole[] = [
  {
    x: 76,
    y: 10,
    w: 18,
    h: 20,
    hUnit: "vh",
    drift: -14,
    from: [30, 60],
    shape: "",
  },
  {
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    hUnit: "vw",
    drift: 0,
    from: [0, 0],
    shape: "hidden",
  },
  {
    x: 8,
    y: 12,
    w: 22,
    h: 22,
    hUnit: "vw",
    drift: -8,
    from: [60, 40],
    shape: "rounded-full",
  },
  {
    x: 0,
    y: 0,
    w: 0,
    h: 0,
    hUnit: "vw",
    drift: 0,
    from: [0, 0],
    shape: "hidden",
  },
  {
    x: 8,
    y: 80,
    w: 40,
    h: 9,
    hUnit: "vh",
    drift: -6,
    from: [50, 20],
    shape: "aq-wave-mask",
  },
];

// While they fly in, the holes flick through the other pool photographs before settling
// on the lanes, as the reference's do.
const FLICKER = [
  "/images/hero/underwater-pull.jpg",
  "/images/hero/freestyle.jpg",
  "/images/hero/underwater-reach.jpg",
];
const INTRO_MS = 1500;

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t: number) =>
  t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

export function WaveHero() {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const deep = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const deepWords = useRef<HTMLDivElement>(null);
  const cue = useRef<HTMLDivElement>(null);
  const state = useRef({ intro: 0, scroll: 0 });

  // Puts every hole (both copies) where the load animation and the scroll say. Holes move
  // by left/top, never by transform, so their fixed photograph stays lined up.
  const place = useCallback(() => {
    const root = stage.current;
    if (!root) return;
    const { intro, scroll } = state.current;
    const holes = window.innerWidth < 640 ? PHONE : DESKTOP;
    const fly = easeOut(intro);
    root.querySelectorAll<HTMLElement>("[data-hole]").forEach((el) => {
      const i = Number(el.dataset.hole);
      const h = holes[i]!;
      if (h.shape === "hidden") {
        el.style.display = "none";
        return;
      }
      el.style.display = "";
      el.className = `aq-hole ${h.shape}`;
      const x = h.from[0] + (h.x - h.from[0]) * fly;
      const y = h.from[1] + (h.y - h.from[1]) * fly;
      const size = 0.35 + 0.65 * fly;
      el.style.left = `calc(${x.toFixed(2)}% + ${(h.drift * scroll).toFixed(2)}vw)`;
      el.style.top = `${y.toFixed(2)}%`;
      el.style.width = `${(h.w * size).toFixed(2)}vw`;
      el.style.height = `${(h.h * size).toFixed(2)}${h.hUnit}`;
      el.style.opacity = intro === 0 ? "0" : "1";
      // Flick through the other photographs while flying in.
      const step = Math.floor(intro * 9 + i) % (FLICKER.length + 1);
      el.style.backgroundImage =
        intro < 0.8 && step < FLICKER.length ? `url(${FLICKER[step]})` : "";
    });
  }, []);

  // The load animation.
  useEffect(() => {
    if (prefersReducedMotion()) {
      state.current.intro = 1;
      place();
      return;
    }
    let frame = 0;
    const start = performance.now() + 150;
    const tick = (now: number) => {
      state.current.intro = Math.min(
        1,
        Math.max(0.001, (now - start) / INTRO_MS),
      );
      place();
      if (state.current.intro < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    const onResize = () => place();
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", onResize);
    };
  }, [place]);

  const onProgress = useCallback(
    (raw: number) => {
      const el = deep.current;
      if (!el) return;
      if (prefersReducedMotion()) {
        el.style.clipPath = "inset(0 0 0 100%)";
        return;
      }
      // A short pause before the water comes in, then an eased roll across.
      const t = Math.min(1, Math.max(0, (raw - 0.08) / 0.78));
      const eased = easeInOut(t);
      el.style.clipPath = `path("${wavePath(el.clientWidth, el.clientHeight, eased)}")`;
      // The holes slide left at their own speeds; the words drift the other way.
      state.current.scroll = eased;
      place();
      const drift = window.innerWidth < 640 ? 0 : 4;
      const offset = `translate3d(${(drift * eased).toFixed(2)}vw, 0, 0)`;
      if (words.current) words.current.style.transform = offset;
      if (deepWords.current) deepWords.current.style.transform = offset;
      if (cue.current)
        cue.current.style.opacity = String(Math.max(0, 1 - raw * 6));
    },
    [place],
  );
  useScrollProgress(section, onProgress, "pin");

  return (
    <section
      ref={section}
      className="aq-wavehero relative"
      aria-labelledby="hero-title"
    >
      <div ref={stage} className="sticky top-0 h-[100svh] overflow-hidden">
        {/* The pool, fixed, under a pale veil, with holes cut in the veil. */}
        <div aria-hidden="true" className="aq-lanes-fixed absolute inset-0" />
        <div aria-hidden="true" className="aq-veil absolute inset-0" />
        <Holes />
        <div ref={words} className="relative h-full">
          <HeroContent tone="light" />
        </div>

        <div
          ref={cue}
          aria-hidden="true"
          className="pointer-events-none absolute bottom-6 left-4 flex items-center gap-3 text-xs font-semibold tracking-[0.2em] text-slate-700 uppercase sm:left-8"
        >
          Scroll
          <svg
            viewBox="0 0 48 12"
            className="aq-cue-wave h-3 w-12"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          >
            <path d="M0 6 Q6 0 12 6 T24 6 T36 6 T48 6" />
          </svg>
        </div>

        {/* The pool itself, cut to the wave edge: the lanes the holes showed, now whole. */}
        <div
          ref={deep}
          aria-hidden="true"
          className="aq-lanes-fixed pointer-events-none absolute inset-0"
          style={{ clipPath: "inset(0 0 0 100%)" }}
        >
          <div className="aq-lanes-scrim absolute inset-0" />
          <div ref={deepWords} className="relative h-full">
            <HeroContent tone="deep" />
          </div>
        </div>
      </div>
    </section>
  );
}

// The holes; `place` sets where each one is.
function Holes() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      {DESKTOP.map((h, i) => (
        <span
          key={i}
          data-hole={i}
          className={`aq-hole ${h.shape}`}
          style={{ opacity: 0 }}
        />
      ))}
    </div>
  );
}

function HeroContent({ tone }: { tone: "light" | "deep" }) {
  const deep = tone === "deep";
  const ink = deep ? "text-white" : "text-slate-950";
  const rule = deep ? "border-white/25" : "border-slate-900/15";
  const Heading = deep ? "p" : "h1";
  return (
    <div className="mx-auto flex h-full w-full max-w-6xl flex-col justify-center px-4 pt-14 sm:px-8">
      <p
        className={`text-xs font-semibold tracking-[0.2em] uppercase ${deep ? "text-sky-200" : "text-sky-800"}`}
      >
        Swim technique feedback · free
      </p>
      <Heading
        id={deep ? undefined : "hero-title"}
        className={`mt-3 font-[family-name:var(--font-display)] text-[clamp(2.7rem,7.6vw,7rem)] leading-[1.02] font-bold tracking-tight [text-wrap:wrap] ${ink}`}
      >
        <Line rule={rule}>Turn one swim video</Line>
        <Line rule={rule} className="sm:pl-[1.6em]">
          into clear feedback
        </Line>
        <Line rule={rule}>on what to change</Line>
        <Line rule={rule} className="sm:justify-end sm:pr-[8%]">
          next.
        </Line>
      </Heading>
      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-4">
        <p
          className={`max-w-md text-base font-medium sm:text-lg ${deep ? "text-sky-100/90" : "text-slate-800"}`}
        >
          Film a length under water. Aquatrack tracks every pull and shows you
          what to work on.
        </p>
        <div className="flex flex-wrap gap-3">
          <HeroLink href="/signup" primary deep={deep}>
            Analyze your first swim
            <ChevronIcon className="h-4 w-4" />
          </HeroLink>
          <HeroLink href="/login" deep={deep}>
            Log in
          </HeroLink>
        </div>
      </div>
    </div>
  );
}

function Line({
  children,
  rule,
  className = "",
}: {
  children: ReactNode;
  rule: string;
  className?: string;
}) {
  return (
    <span
      className={`flex border-b py-[0.04em] sm:whitespace-nowrap ${rule} ${className}`}
    >
      {children}
    </span>
  );
}

function HeroLink({
  href,
  children,
  primary = false,
  deep,
}: {
  href: string;
  children: ReactNode;
  primary?: boolean;
  deep: boolean;
}) {
  const look = primary
    ? deep
      ? "bg-white text-[#075985]"
      : "bg-sky-700 text-white hover:bg-sky-800"
    : deep
      ? "text-white ring-1 ring-white/40"
      : "bg-white/70 text-slate-900 ring-1 ring-slate-300 backdrop-blur hover:bg-white";
  return (
    <Link
      href={href}
      tabIndex={deep ? -1 : undefined}
      className={`inline-flex min-h-12 items-center gap-2 rounded-full px-6 text-sm font-semibold shadow-sm transition duration-200 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 focus-visible:outline-none ${look}`}
    >
      {children}
    </Link>
  );
}
