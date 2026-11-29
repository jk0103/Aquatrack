"use client";

import { useEffect, useState, type ReactNode } from "react";

// A region that opens and closes at the same pace (the `.aq-fold` grid-rows transition from
// globals.css). Its content is kept in the page while it closes and taken out once it has
// closed, so nothing hidden can be reached. With reduced motion there is no transition: it
// opens and closes at once and the closed content simply stays inert.
// `spill`: once open, let a menu inside it reach outside the region.
export function Fold({
  open,
  id,
  spill = false,
  className = "",
  children,
}: {
  open: boolean;
  id?: string;
  spill?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [keep, setKeep] = useState(open);
  if (open && !keep) setKeep(true);
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!open || !spill) return;
    const timer = setTimeout(() => setSettled(true), 320);
    return () => {
      clearTimeout(timer);
      setSettled(false);
    };
  }, [open, spill]);
  return (
    <div
      id={id}
      className={`aq-fold ${className}`}
      data-open={open}
      inert={!open}
      onTransitionEnd={(e) => {
        if (e.target === e.currentTarget && e.propertyName === "grid-template-rows" && !open)
          setKeep(false);
      }}
    >
      <div className={open && settled ? "!overflow-visible" : ""}>
        {open || (keep && !reducedMotion()) ? children : null}
      </div>
    </div>
  );
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

// The arrow that says a card opens, turned over while it is open.
export function Chevron({ open, className = "" }: { open: boolean; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={`pointer-events-none flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 ${className}`}
    >
      <svg
        viewBox="0 0 24 24"
        className="aq-chevron h-4 w-4"
        data-open={open}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </span>
  );
}
