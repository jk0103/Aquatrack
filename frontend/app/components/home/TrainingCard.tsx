"use client";

import Link from "next/link";

import { CardHead, TextLink } from "@/app/components/home/parts";
import { ChevronIcon, PlanIcon } from "@/app/components/icons";
import {
  byDate,
  formatDay,
  sessionMeta,
  type CalendarFeed,
  type TrainingOverview,
} from "@/app/lib/training";

const DAY_LETTERS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

// The swimmer's own training week from the training API: seven days, what is on each, how
// many sessions they marked done, and the next ones. Nothing is shown that was not planned
// or recorded by the swimmer.
export function TrainingCard({
  today,
  days,
  view,
  feed,
  error,
}: {
  today: string | null;
  days: string[];
  view: TrainingOverview | null;
  feed: CalendarFeed | null;
  error: string | null;
}) {
  const sessions = byDate(feed?.sessions ?? []);
  const rest = new Set((feed?.rest_days ?? []).map((d) => d.date));
  const upcoming = view?.upcoming.slice(0, 2) ?? [];
  const week = view?.week ?? null;
  // Of this week's sessions, the ones the swimmer marked done. Cancelled ones are not counted.
  const total = week ? week.planned + week.completed + week.skipped : 0;

  return (
    <section className="aq-card aq-aqua flex h-full flex-col p-4 sm:p-5">
      <CardHead
        title="This week"
        hint={
          week ? (
            <span className="tabular-nums">
              {week.completed} done · {week.planned} planned
              {week.skipped ? ` · ${week.skipped} skipped` : ""}
            </span>
          ) : undefined
        }
        aside={week && total > 0 ? <DoneRing done={week.completed} total={total} /> : undefined}
        href="/calendar"
        link="Calendar"
      />

      <ol className="grid grid-cols-7 gap-1">
        {!today &&
          DAY_LETTERS.map((letter) => (
            // Same box as a day below, without its number: nothing moves when the dates arrive.
            <li key={letter} aria-hidden="true">
              <span className="flex min-h-[4.25rem] flex-col items-center justify-between rounded-xl py-2">
                <span className="text-[11px] font-medium text-slate-500">{letter}</span>
                <span className="font-[family-name:var(--font-display)] text-lg leading-none font-semibold">
                  &nbsp;
                </span>
                <span className="h-2.5" />
              </span>
            </li>
          ))}
        {days.map((day) => {
          const list = (sessions.get(day) ?? []).filter((s) => s.status !== "canceled");
          const isToday = day === today;
          const done = list.length > 0 && list.every((s) => s.status === "completed");
          const planned = list.some((s) => s.status === "planned");
          const state = done
            ? "completed"
            : planned
              ? `${list.length} planned`
              : list.length
                ? "skipped"
                : rest.has(day)
                  ? "rest day"
                  : "nothing planned";
          return (
            <li key={day}>
              <Link
                href={`/calendar?date=${day}`}
                aria-current={isToday ? "date" : undefined}
                aria-label={`${formatDay(day, { weekday: "long" })} ${Number(day.slice(8))}: ${state}`}
                className={`flex min-h-[4.25rem] flex-col items-center justify-between rounded-xl py-2 transition focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none ${
                  isToday ? "bg-sky-700 text-white" : "bg-slate-50 text-slate-800 hover:bg-slate-100"
                }`}
              >
                <span className={`text-[11px] font-medium ${isToday ? "text-white/80" : "text-slate-500"}`}>
                  {formatDay(day, { weekday: "short" }).slice(0, 2)}
                </span>
                <span className="font-[family-name:var(--font-display)] text-lg leading-none font-semibold tabular-nums">
                  {Number(day.slice(8))}
                </span>
                {/* filled: completed; ring: planned; dash: skipped; nothing: free or rest */}
                <span aria-hidden="true" className="flex h-2.5 items-center">
                  {done ? (
                    <span className={`h-2 w-2 rounded-full ${isToday ? "bg-white" : "bg-sky-600"}`} />
                  ) : planned ? (
                    <span
                      className={`h-2 w-2 rounded-full border-2 ${isToday ? "border-white" : "border-sky-600"}`}
                    />
                  ) : list.length ? (
                    <span className={`h-0.5 w-2.5 rounded ${isToday ? "bg-white/70" : "bg-slate-400"}`} />
                  ) : null}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>

      <div className="mt-3 flex flex-1 flex-col">
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            Couldn&apos;t load your training. {error}
          </p>
        ) : !view ? (
          <p className="text-sm text-slate-500">Loading your training…</p>
        ) : upcoming.length ? (
          <>
            <ul className="space-y-2">
              {upcoming.map((next, i) => (
                <li key={next.id}>
                  <Link
                    href={`/calendar?date=${next.date}`}
                    className="aq-lift group flex min-h-11 items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs text-slate-500">
                        {i === 0 ? "Next · " : ""}
                        {formatDay(next.date)}
                        {next.time ? ` · ${next.time}` : ""}
                      </span>
                      <span className="block truncate text-sm font-medium text-slate-900">{next.title}</span>
                      <span className="block truncate text-xs text-slate-500">{sessionMeta(next)}</span>
                    </span>
                    <ChevronIcon className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-sky-700" />
                  </Link>
                </li>
              ))}
            </ul>
            <div className="mt-auto flex justify-end pt-2">
              <TextLink href="/training">Training</TextLink>
            </div>
          </>
        ) : (
          <div className="aq-card-tint flex flex-1 items-center gap-3 px-4 py-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-sky-700 shadow-sm dark:bg-white/10">
              <PlanIcon className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-900">No sessions planned.</p>
              <TextLink href="/training">Make a training plan</TextLink>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

// How many of this week's sessions the swimmer marked done. Drawn only when the week has
// sessions; an empty week has no ring rather than a ring at zero.
function DoneRing({ done, total }: { done: number; total: number }) {
  const r = 17;
  const c = 2 * Math.PI * r;
  return (
    <span
      role="img"
      aria-label={`${done} of ${total} sessions this week marked done`}
      className="relative flex h-11 w-11 items-center justify-center"
    >
      <svg viewBox="0 0 44 44" className="absolute inset-0 -rotate-90" aria-hidden="true">
        <circle cx="22" cy="22" r={r} fill="none" strokeWidth="5" className="stroke-slate-200" />
        <circle
          cx="22"
          cy="22"
          r={r}
          fill="none"
          strokeWidth="5"
          strokeLinecap="round"
          className="stroke-sky-600"
          strokeDasharray={`${(c * done) / total} ${c}`}
        />
      </svg>
      <span aria-hidden="true" className="text-[11px] font-semibold text-slate-800 tabular-nums">
        {done}/{total}
      </span>
    </span>
  );
}
