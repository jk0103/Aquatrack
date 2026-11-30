"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

// A landing-page section that rises into place the first time it scrolls into view. Its
// children animate one after another (styles: "Landing page" in globals.css). Without
// JavaScript, or with reduced motion, everything simply shows.
export function Reveal({
  children,
  className = "",
  as: Tag = "div",
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "ul" | "ol";
}) {
  const ref = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setShown(true);
          observer.disconnect();
        }
      },
      { rootMargin: "0px 0px -12% 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    // @ts-expect-error: one ref type for the few tags this takes
    <Tag ref={ref} data-shown={shown} className={`aq-reveal ${className}`}>
      {children}
    </Tag>
  );
}
