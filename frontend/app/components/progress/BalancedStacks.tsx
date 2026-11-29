"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

const GAP = 20; // gap-5

// Cards of unrelated heights in two independent column stacks (one column below `xl`).
// Which card goes in which stack is decided from the cards' own rendered heights, once per
// set of cards, so that the two stacks end as close to level as the content allows: no card
// is stretched and no tall card leaves a hole beside it. Order inside a stack follows the
// order given. Opening a disclosure later never moves a card.
export function BalancedStacks({
  items,
}: {
  items: { id: string; node: ReactNode }[];
}) {
  const signature = items.map((i) => i.id).join("|");
  const root = useRef<HTMLDivElement>(null);
  const [placed, setPlaced] = useState<{ for: string; right: string[] } | null>(null);
  // Until measured: the first card on the left, the rest on the right.
  const right = new Set(
    placed?.for === signature ? placed.right : items.slice(1).map((i) => i.id),
  );

  useLayoutEffect(() => {
    if (placed?.for === signature) return;
    const heights = items.map(
      (i) =>
        root.current?.querySelector<HTMLElement>(`[data-stack-item="${i.id}"]`)
          ?.offsetHeight ?? 0,
    );
    if (heights.some((h) => h === 0)) return;
    let best = { diff: Infinity, mask: 0 };
    // Every split with the first card on the left; ties go to the earlier split.
    for (let mask = 0; mask < 1 << items.length; mask += 2) {
      let l = -GAP;
      let r = -GAP;
      heights.forEach((h, k) => {
        if (mask & (1 << k)) r += h + GAP;
        else l += h + GAP;
      });
      const diff = Math.abs(l - Math.max(r, 0));
      if (diff < best.diff) best = { diff, mask };
    }
    setPlaced({
      for: signature,
      right: items.filter((_, k) => best.mask & (1 << k)).map((i) => i.id),
    });
  }, [placed, signature, items]);

  if (items.length === 0) return null;
  const stack = (side: { id: string; node: ReactNode }[]) => (
    <div className="flex min-w-0 flex-col gap-5">
      {side.map((i) => (
        <div key={i.id} data-stack-item={i.id}>
          {i.node}
        </div>
      ))}
    </div>
  );
  const left = items.filter((i) => !right.has(i.id));
  const rightItems = items.filter((i) => right.has(i.id));
  return (
    <div
      ref={root}
      data-balanced
      className={`grid items-start gap-5 ${rightItems.length ? "xl:grid-cols-2" : ""}`}
    >
      {stack(left)}
      {rightItems.length > 0 && stack(rightItems)}
    </div>
  );
}
