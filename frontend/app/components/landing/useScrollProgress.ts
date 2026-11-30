"use client";

import { useEffect, type RefObject } from "react";

// Calls `onProgress` with how far the page has scrolled through `ref`'s element, from 0 to 1,
// once per animation frame while scrolling (no React re-renders). "pin" measures from the
// element's top reaching the top of the window to its bottom reaching the bottom (a tall
// section with a sticky inside); "pass" from the element entering at the bottom to leaving
// at the top.
export function useScrollProgress(
  ref: RefObject<HTMLElement | null>,
  onProgress: (p: number) => void,
  mode: "pin" | "pass" = "pass",
) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const rect = el.getBoundingClientRect();
      const vh = window.innerHeight;
      const raw =
        mode === "pin"
          ? -rect.top / Math.max(1, rect.height - vh)
          : (vh - rect.top) / Math.max(1, rect.height + vh);
      onProgress(Math.min(1, Math.max(0, raw)));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [ref, onProgress, mode]);
}

export const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;
