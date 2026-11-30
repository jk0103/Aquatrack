"use client";

import { useCallback, useRef } from "react";

import {
  prefersReducedMotion,
  useScrollProgress,
} from "@/app/components/landing/useScrollProgress";

// A band of two waves between a deep section and a light one. The waves roll sideways as
// the page scrolls past, the front one faster than the back. `into` is the colour the waves
// fill with (the section that follows); the band's own background is the one before.
function wave(
  width: number,
  height: number,
  phase: number,
  amp: number,
  mid: number,
  length: number,
) {
  let d = `M0 ${height}`;
  for (let x = 0; x <= width; x += 10) {
    const y = mid + amp * Math.sin((2 * Math.PI * x) / length + phase);
    d += ` L${x} ${y.toFixed(1)}`;
  }
  return `${d} L${width} ${height} Z`;
}

const W = 1440;
const H = 120;

export function WaveDivider({
  flip = false,
  className = "",
}: {
  flip?: boolean;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<SVGPathElement>(null);
  const front = useRef<SVGPathElement>(null);

  const onProgress = useCallback((p: number) => {
    if (prefersReducedMotion()) return;
    back.current?.setAttribute("d", wave(W, H, p * 7 + 1.2, 16, 54, 520));
    front.current?.setAttribute("d", wave(W, H, -p * 10, 20, 74, 680));
  }, []);
  useScrollProgress(box, onProgress, "pass");

  return (
    <div
      ref={box}
      aria-hidden="true"
      className={`aq-deep-water relative h-20 w-full sm:h-28 ${className}`}
    >
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className={`absolute inset-0 h-full w-full ${flip ? "rotate-180" : ""}`}
      >
        <path
          ref={back}
          d={wave(W, H, 1.2, 16, 54, 520)}
          className="fill-slate-50"
          opacity="0.45"
        />
        <path
          ref={front}
          d={wave(W, H, 0, 20, 74, 680)}
          className="fill-slate-50"
        />
      </svg>
    </div>
  );
}
