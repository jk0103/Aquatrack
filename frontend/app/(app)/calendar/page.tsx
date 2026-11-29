"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";

import { useUser } from "@/app/components/AppShell";
import { HeroPanel, PageIntro, Segmented } from "@/app/components/kit";
import { Fold } from "@/app/components/training/Fold";
import { SessionCard } from "@/app/components/training/SessionCard";
import { SessionEditor } from "@/app/components/training/SessionEditor";
import { ArrowIcon, StatusDot } from "@/app/components/training/visuals";
import { Badge, Button, ButtonLink, LoadingState } from "@/app/components/ui";
import {
  addDays,
  byDate,
  formatDay,
  isIsoDate,
  localIso,
  monthGrid,
  monthTitle,
  sessionMeta,
  statusLabel,
  statusTone,
  weekDates,
  type Activity,
  type CalendarFeed,
} from "@/app/lib/training";
import { createSession, fetchCalendar, fetchTraining } from "@/app/lib/trainingApi";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function CalendarPage() {
  return (
    <Suspense fallback={<LoadingState label="Loading…" />}>
      <Calendar />
    </Suspense>
  );
}

function Calendar() {
  const user = useUser();
  const uid = user?.uid;
  const asked = useSearchParams().get("date") ?? "";
  // The swimmer's own clock decides what "today" is. Read once, on the client.
  const [today] = useState(() => localIso(new Date()));
  const [selected, setSelected] = useState(isIsoDate(asked) ? asked : today);
  const [mode, setMode] = useState<"month" | "week">("month");
  const [feed, setFeed] = useState<CalendarFeed | null>(null);
  const [library, setLibrary] = useState<Activity[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);

  const [year, month] = [Number(selected.slice(0, 4)), Number(selected.slice(5, 7)) - 1];
  const rows = useMemo(
    () => (mode === "month" ? monthGrid(year, month) : [weekDates(selected)]),
    [mode, year, month, selected],
  );
  const from = rows[0][0];
  const to = rows[rows.length - 1][6];

  const reload = useCallback(() => {
    if (!uid) return;
    fetchCalendar(from, to).then((res) => {
      if (res.ok) {
        setFeed(res.data);
        setError(null);
      } else setError(res.error);
    });
  }, [uid, from, to]);
  useEffect(reload, [reload]);
  useEffect(() => {
    if (!uid) return;
    fetchTraining().then((res) => res.ok && setLibrary(res.data.library));
  }, [uid]);

  const sessions = useMemo(() => byDate(feed?.sessions ?? []), [feed]);
  const rest = useMemo(() => byDate(feed?.rest_days ?? []), [feed]);
  const dayOf = sessions.get(selected) ?? [];
  const upcoming = (feed?.sessions ?? []).filter(
    (s) => s.status === "planned" && s.date >= today && s.date !== selected,
  );

  function move(step: number) {
    setAdding(false);
    if (mode === "week") return setSelected(addDays(selected, 7 * step));
    const target = new Date(year, month + step, 1, 12);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0, 12).getDate();
    const day = Math.min(Number(selected.slice(8, 10)), last);
    setSelected(localIso(new Date(target.getFullYear(), target.getMonth(), day, 12)));
  }

  const nav =
    "flex h-10 w-10 items-center justify-center rounded-full bg-[#04213f]/55 text-white ring-1 ring-white/20 backdrop-blur transition ring-inset hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none";
  return (
    <div className="aq-stagger">
      <PageIntro
        title="Calendar"
        action={<ButtonLink href="/training">Make a plan</ButtonLink>}
      />
      {error && (
        <p role="alert" className="mb-4 text-sm text-red-700">
          Couldn&apos;t load your calendar. {error}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)] lg:grid-rows-[auto_1fr]">
        <HeroPanel
          image="pull"
          side="left"
          position="30% 50%"
          className="px-3 pt-8 pb-8 sm:px-6"
          aria-labelledby="calendar-heading"
        >
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-1">
            <h2
              id="calendar-heading"
              className="text-2xl font-semibold text-white [text-shadow:0_1px_10px_rgb(4_30_58/0.9)]"
              aria-live="polite"
            >
              {mode === "month"
                ? monthTitle(year, month)
                : `${formatDay(from, { month: "short", day: "numeric" })} – ${formatDay(to, { month: "short", day: "numeric", year: "numeric" })}`}
            </h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => move(-1)}
                aria-label={mode === "month" ? "Previous month" : "Previous week"}
                className={nav}
              >
                <ArrowIcon back />
              </button>
              <button
                type="button"
                onClick={() => setSelected(today)}
                className="h-10 rounded-full bg-[#04213f]/55 px-3.5 text-sm font-medium text-white ring-1 ring-white/20 backdrop-blur transition ring-inset hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                Today
              </button>
              <button
                type="button"
                onClick={() => move(1)}
                aria-label={mode === "month" ? "Next month" : "Next week"}
                className={nav}
              >
                <ArrowIcon />
              </button>
            </div>
          </div>

          {/* The grid sits on its own deep block: the picture stays a band around it. */}
          <div className="aq-hero-inset mt-4 bg-[#04213f]/62! p-1.5 sm:p-2.5">
          <div className="grid grid-cols-7 gap-1 text-center text-xs font-medium text-sky-100/80">
            {WEEKDAYS.map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {rows.flat().map((day) => {
              const list = sessions.get(day) ?? [];
              const inMonth = mode === "week" || Number(day.slice(5, 7)) - 1 === month;
              const isSelected = day === selected;
              const label =
                formatDay(day, { weekday: "long", month: "long", day: "numeric" }) +
                (list.length
                  ? `, ${list.length} ${list.length === 1 ? "session" : "sessions"}`
                  : rest.has(day)
                    ? ", rest day"
                    : "");
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => {
                    setSelected(day);
                    setAdding(false);
                  }}
                  aria-label={label}
                  aria-current={day === today ? "date" : undefined}
                  aria-pressed={isSelected}
                  className={`flex flex-col items-center rounded-xl px-0.5 py-1.5 transition focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none ${
                    mode === "week" ? "min-h-24" : "min-h-14 sm:min-h-16"
                  } ${
                    isSelected
                      ? "bg-white text-[#062a4d] shadow-lg"
                      : `hover:bg-white/15 ${list.length ? "bg-white/10" : ""} ${
                          inMonth ? "text-white" : "text-white/40"
                        } ${day === today ? "ring-1 ring-sky-200/80 ring-inset" : ""}`
                  }`}
                >
                  <span className="font-[family-name:var(--font-display)] text-lg leading-tight font-semibold tabular-nums">
                    {Number(day.slice(8, 10))}
                  </span>
                  <span className="mt-1 flex flex-wrap justify-center gap-1">
                    {list.slice(0, 3).map((s) => (
                      <StatusDot key={s.id} status={s.status} onLight={isSelected} />
                    ))}
                  </span>
                  {mode === "week" &&
                    list.slice(0, 2).map((s) => (
                      <span
                        key={s.id}
                        className="mt-1 hidden w-full truncate px-1 text-[11px] leading-tight sm:block"
                      >
                        {s.title}
                      </span>
                    ))}
                  {list.length === 0 && rest.has(day) && (
                    <span className={`text-[10px] ${isSelected ? "text-[#0a4a7c]" : "text-sky-100/60"}`}>
                      rest
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-1">
            <ul className="flex flex-wrap gap-x-3.5 gap-y-1 rounded-2xl bg-[#04213f]/60 px-3 py-1.5 text-xs text-sky-50 backdrop-blur">
              {(["planned", "completed", "skipped", "canceled"] as const).map((s) => (
                <li key={s} className="flex items-center gap-1.5">
                  <StatusDot status={s} />
                  {statusLabel(s)}
                </li>
              ))}
            </ul>
            <div className="[&_[role=radiogroup]]:bg-[#04213f]/60 [&_[role=radiogroup]]:backdrop-blur [&_button[aria-checked=false]]:text-sky-100">
              <Segmented
                label="Calendar view"
                value={mode}
                onChange={setMode}
                options={[
                  { id: "month", label: "Month" },
                  { id: "week", label: "Week" },
                ]}
              />
            </div>
          </div>
          {!feed && !error && <p className="mt-3 px-1 text-sm text-sky-100/80">Loading your sessions…</p>}
        </HeroPanel>

          <section
            aria-labelledby="day-heading"
            className="space-y-3 lg:col-start-2 lg:row-span-2 lg:row-start-1"
          >
            <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="day-heading" className="text-xl font-semibold text-slate-900">
                {formatDay(selected, { weekday: "long", month: "long", day: "numeric" })}
              </h2>
              <Button variant="secondary" onClick={() => setAdding(!adding)}>
                {adding ? "Close" : "Add a session"}
              </Button>
            </div>
            <Fold open={adding}>
              <div className="aq-card mt-3 p-4 sm:p-5">
                <p className="mb-3 text-xs text-slate-500">
                  Your own session: nothing in it is marked as recommended.
                </p>
                <SessionEditor
                  key={selected}
                  initial={{ date: selected, time: "", title: "", items: [] }}
                  library={library}
                  submitLabel="Add to calendar"
                  onCancel={() => setAdding(false)}
                  onSubmit={async (draft) => {
                    const res = await createSession(draft);
                    if (!res.ok) return res.error;
                    setAdding(false);
                    setSelected(res.data.date);
                    reload();
                    return null;
                  }}
                />
              </div>
            </Fold>
            </div>
            {dayOf.length === 0 && (
              <div className="aq-card-tint px-5 py-6 text-sm text-slate-600">
                {rest.has(selected) ? (
                  <>
                    <p className="font-semibold text-slate-900">Rest day in your plan</p>
                    <p className="mt-1">{rest.get(selected)![0].guidance}</p>
                  </>
                ) : (
                  <p>Nothing scheduled on this day.</p>
                )}
              </div>
            )}
            {dayOf.map((s) => (
              <SessionCard
                key={s.id + s.status + s.items.length}
                session={s}
                library={library}
                videos={feed?.videos ?? []}
                onChanged={reload}
                defaultOpen
              />
            ))}
          </section>

          {upcoming.length > 0 && (
            <section
              aria-labelledby="upcoming-heading"
              className="aq-card p-4 sm:p-5 lg:col-start-1 lg:row-start-2"
            >
              <h2 id="upcoming-heading" className="text-sm font-semibold text-slate-900">
                Coming up in this {mode}
              </h2>
              <ul className="mt-2 divide-y divide-slate-100">
                {upcoming.slice(0, 5).map((s) => (
                  <li key={s.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(s.date);
                        setAdding(false);
                      }}
                      className="flex min-h-12 w-full items-center justify-between gap-3 rounded-lg py-2 text-left hover:text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-slate-900">
                          {s.title}
                        </span>
                        <span className="block truncate text-xs text-slate-500">
                          {formatDay(s.date)}
                          {s.time ? ` · ${s.time}` : ""} · {sessionMeta(s)}
                        </span>
                      </span>
                      <Badge tone={statusTone(s.status)}>{statusLabel(s.status)}</Badge>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
      </div>
    </div>
  );
}
