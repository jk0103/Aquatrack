"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";

import { useUser } from "@/app/components/AppShell";
import { ChevronIcon } from "@/app/components/icons";
import {
  byDate,
  formatDay,
  localIso,
  sessionMeta,
  weekDates,
  type CalendarFeed,
  type TrainingOverview,
} from "@/app/lib/training";
import { fetchCalendar, fetchTraining } from "@/app/lib/trainingApi";

// Today's date in the browser, or null while the page is still the server's HTML. The page
// is prerendered at build time (in UTC, on the build's day), so anything drawn from the
// clock during that first render would differ from what the browser computes and break
// hydration. Until the browser has taken over, the week is drawn without dates.
const noChange = () => () => {};
function useToday(): string | null {
  return useSyncExternalStore(
    noChange,
    () => localIso(new Date()),
    () => null,
  );
}
const DAY_LETTERS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

// Home: the swimmer's own training week from the training API. Seven days, what is on each,
// and the next session. Nothing is shown that was not planned or recorded by the swimmer.
export function WeekStrip() {
  const uid = useUser()?.uid;
  const [view, setView] = useState<TrainingOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feed, setFeed] = useState<CalendarFeed | null>(null);
  const today = useToday();
  const days = today ? weekDates(today) : [];
  const [from, to] = [days[0], days[6]];

  useEffect(() => {
    if (!uid || !from || !to) return;
    let live = true;
    fetchTraining().then((res) => {
      if (!live) return;
      if (res.ok) setView(res.data);
      else setError(res.error);
    });
    fetchCalendar(from, to).then((res) => live && res.ok && setFeed(res.data));
    return () => {
      live = false;
    };
  }, [uid, from, to]);

  const sessions = byDate(feed?.sessions ?? []);
  const rest = new Set((feed?.rest_days ?? []).map((d) => d.date));
  // The next few planned sessions, soonest first (the card has room for three).
  const upcoming = view?.upcoming.slice(0, 3) ?? [];

  return (
    <section className="aq-card flex h-full flex-col p-4 sm:p-5">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">This week</h2>
        {view && (
          <p className="text-xs text-slate-500 tabular-nums">
            {view.week.completed} done · {view.week.planned} planned
            {view.week.skipped ? ` · ${view.week.skipped} skipped` : ""}
          </p>
        )}
      </div>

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
                  isToday ? "bg-sky-700 text-white" : "text-slate-800 hover:bg-slate-100"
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

      <div className="mt-3 flex-1">
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            Couldn&apos;t load your training. {error}
          </p>
        ) : !view ? (
          <p className="text-sm text-slate-500">Loading your training…</p>
        ) : upcoming.length ? (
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
                    <span className="block truncate text-sm font-medium text-slate-900">
                      {next.title}
                    </span>
                    <span className="block truncate text-xs text-slate-500">{sessionMeta(next)}</span>
                  </span>
                  <ChevronIcon className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-sky-700" />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-600">
            No sessions planned.{" "}
            <Link href="/training" className="font-medium text-sky-700 hover:text-sky-900">
              Make a training plan
            </Link>
          </p>
        )}
      </div>
    </section>
  );
}
