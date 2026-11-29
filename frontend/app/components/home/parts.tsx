import Link from "next/link";
import type { ReactNode } from "react";

import { ChevronIcon } from "@/app/components/icons";

// A card's heading and the one place it leads to.
export function CardHead({
  title,
  hint,
  href,
  link,
  aside,
}: {
  title: string;
  hint?: ReactNode;
  href?: string;
  link?: string;
  aside?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg leading-tight font-semibold text-slate-900">{title}</h2>
        {hint && <p className="mt-0.5 truncate text-xs text-slate-500">{hint}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {aside}
        {href && link && <TextLink href={href}>{link}</TextLink>}
      </div>
    </div>
  );
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link
      href={href}
      className="tap-target -my-2 inline-flex min-h-10 items-center gap-0.5 rounded-lg text-sm font-medium whitespace-nowrap text-sky-700 hover:text-sky-900 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
    >
      {children}
      <ChevronIcon className="h-4 w-4" />
    </Link>
  );
}

// A grey block where a card is still loading; it holds the card's place in the grid.
export function CardSkeleton({ className = "" }: { className?: string }) {
  return (
    <div aria-hidden="true" className={`aq-card p-5 ${className}`}>
      <div className="h-5 w-32 animate-pulse rounded bg-slate-100 motion-reduce:animate-none" />
      <div className="mt-4 h-24 animate-pulse rounded-xl bg-slate-100 motion-reduce:animate-none" />
    </div>
  );
}
