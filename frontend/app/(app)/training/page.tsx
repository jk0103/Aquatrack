"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useUser } from "@/app/components/AppShell";
import { Disclosure, HeroPanel, PageIntro, Segmented } from "@/app/components/kit";
import { ActivityCard } from "@/app/components/training/ActivityCard";
import { Fold } from "@/app/components/training/Fold";
import {
  DOSE_NOTE,
  PlanControls,
  PlanPreview,
  planTitle,
  usePlanMaker,
} from "@/app/components/training/PlanMaker";
import { SessionCard } from "@/app/components/training/SessionCard";
import { TrainingPrefsForm } from "@/app/components/training/TrainingPrefsForm";
import {
  ArrowIcon,
  BasisBadge,
  basisShort,
  Chip,
  linkClass,
  ProgressRing,
} from "@/app/components/training/visuals";
import { WeekStrip } from "@/app/components/training/WeekStrip";
import { Badge, Button, ButtonLink, LoadingState } from "@/app/components/ui";
import {
  formatMinutes,
  goalLabel,
  levelLabel,
  loadProfile,
  type Profile,
  type SwimLevel,
} from "@/app/lib/profile";
import {
  addDays,
  byDate,
  DAY_OPTIONS,
  formatDay,
  localIso,
  statusLabel,
  statusTone,
  weekDates,
  weekStart,
  type CalendarFeed,
  type TrainingOverview,
  type TrainingPlan,
} from "@/app/lib/training";
import { fetchCalendar, fetchTraining } from "@/app/lib/trainingApi";

const short = { month: "short", day: "numeric" } as const;
// A darker frosted block for what sits over the picture side of the hero.
const heroInset = "aq-hero-inset bg-[#04213f]/60! p-1.5 sm:p-2";

export default function TrainingPage() {
  const user = useUser();
  const uid = user?.uid;
  const [today] = useState(() => localIso(new Date()));
  const [view, setView] = useState<TrainingOverview | null>(null);
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // The Monday of the week on show. Until the swimmer moves it: this week if it holds a
  // session, otherwise the week of the next planned one.
  const [chosenWeek, setChosenWeek] = useState<string | null>(null);
  const [feed, setFeed] = useState<CalendarFeed | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const reloadView = useCallback(() => {
    if (!uid) return;
    fetchTraining().then((res) => {
      if (res.ok) {
        setView(res.data);
        setError(null);
      } else setError(res.error);
    });
    loadProfile(uid)
      .then(setProfile)
      .catch(() => setProfile(null));
  }, [uid]);
  useEffect(reloadView, [reloadView]);

  const week = useMemo(() => {
    if (chosenWeek) return chosenWeek;
    if (!view) return null;
    const w = view.week;
    const busy = w.planned + w.completed + w.skipped + w.canceled > 0;
    return weekStart(!busy && view.upcoming[0] ? view.upcoming[0].date : today);
  }, [chosenWeek, view, today]);

  const reloadFeed = useCallback(() => {
    if (!uid || !week) return;
    fetchCalendar(week, addDays(week, 6)).then((res) => {
      if (res.ok) setFeed(res.data);
      else setError(res.error);
    });
  }, [uid, week]);
  useEffect(reloadFeed, [reloadFeed]);

  const reload = useCallback(() => {
    reloadView();
    reloadFeed();
  }, [reloadView, reloadFeed]);

  const maker = usePlanMaker((plan) => {
    setOpenId(null);
    const target = weekStart(plan.sessions[0]?.date ?? plan.start_date);
    if (target === week) reloadFeed();
    else setChosenWeek(target);
    reloadView();
  });

  const started =
    !!view && (view.plans.length > 0 || view.upcoming.length > 0 || view.history.length > 0);

  return (
    <div className="aq-stagger space-y-5">
      <PageIntro
        title="Training"
        action={
          <ButtonLink href="/calendar" variant="secondary">
            Open calendar
          </ButtonLink>
        }
      />
      {error && (
        <p role="alert" className="text-sm text-red-700">
          Couldn&apos;t load your training. {error}
        </p>
      )}
      {!view && !error && <LoadingState label="Loading your training…" />}

      {view && started && week && (
        <WeekPanel
          key={week}
          week={week}
          today={today}
          feed={feed}
          view={view}
          openId={openId}
          setOpenId={setOpenId}
          onMove={(step) => {
            setOpenId(null);
            setFeed(null);
            setChosenWeek(addDays(week, 7 * step));
          }}
          onToday={() => {
            setOpenId(null);
            setChosenWeek(weekStart(today));
          }}
          onChanged={reload}
        />
      )}

      <div>
        {view && !started && (
          <HeroPanel
            image="pull"
            side="right"
            position="50% 38%"
            className="px-5 py-9 sm:px-8 sm:py-10"
            aria-labelledby="start-heading"
          >
            <div className="grid items-center gap-7 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <div>
                <h2 id="start-heading" className="text-2xl font-semibold text-white sm:text-3xl">
                  Plan your first week
                </h2>
                <p className="mt-1.5 max-w-md text-sm text-sky-100/90">
                  No saved plans yet. You preview a plan before it is saved.
                </p>
                <div className="mt-5">
                  <PlanControls maker={maker} onDeep />
                </div>
                <div className={`mt-6 max-w-xl ${heroInset}`}>
                  <WeekStrip days={weekDates(today)} sessions={new Map()} rest={new Set()} today={today} />
                </div>
              </div>
            </div>
          </HeroPanel>
        )}
        {view && started && (
          <section className="aq-card-tint flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-4 sm:px-5">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Make a new plan</h2>
              <p className="text-xs text-slate-600">Previewed before it is saved.</p>
            </div>
            <PlanControls maker={maker} />
          </section>
        )}
        <PlanPreview maker={maker} />
      </div>

      {view && (
        <Setup
          view={view}
          profile={profile}
          uid={uid}
          onSaved={reloadView}
        />
      )}
      {view && <Practice view={view} />}
      {view && <Recorded view={view} />}
    </div>
  );
}

// The week on show: its days as a strip, the sessions the swimmer marked done out of the
// sessions in it, and each session as a card underneath.
function WeekPanel({
  week,
  today,
  feed,
  view,
  openId,
  setOpenId,
  onMove,
  onToday,
  onChanged,
}: {
  week: string;
  today: string;
  feed: CalendarFeed | null;
  view: TrainingOverview;
  openId: string | null;
  setOpenId: (id: string | null) => void;
  onMove: (step: number) => void;
  onToday: () => void;
  onChanged: () => void;
}) {
  const days = weekDates(week);
  const all = useMemo(
    () =>
      [...(feed?.sessions ?? [])].sort((a, b) =>
        (a.date + a.time).localeCompare(b.date + b.time),
      ),
    [feed],
  );
  const sessions = useMemo(() => byDate(all), [all]);
  const rest = useMemo(() => new Set((feed?.rest_days ?? []).map((d) => d.date)), [feed]);
  const counted = all.filter((s) => s.status !== "canceled");
  const done = counted.filter((s) => s.status === "completed").length;
  const thisWeek = week === weekStart(today);
  const plan: TrainingPlan | undefined =
    view.plans.find((p) => all.some((s) => s.plan_id === p.id)) ??
    view.plans.find((p) => p.start_date <= days[6] && p.end_date >= days[0]);
  const opened = all.find((s) => s.id === openId);

  function open(id: string | null) {
    setOpenId(id);
    if (id)
      requestAnimationFrame(() =>
        document.getElementById(`session-${id}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }),
      );
  }

  const plannedMinutes = counted.reduce((sum, s) => sum + s.minutes, 0);
  const doneMinutes = counted
    .filter((s) => s.status === "completed")
    .reduce((sum, s) => sum + s.minutes, 0);
  const skipped = counted.filter((s) => s.status === "skipped").length;
  const nav =
    "flex h-10 w-10 items-center justify-center rounded-full bg-[#04213f]/55 text-white ring-1 ring-white/20 backdrop-blur transition ring-inset hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none";
  return (
    <>
      <HeroPanel
        image="pull"
        side="right"
        position="50% 44%"
        className="px-4 pt-8 pb-8 sm:px-7"
        aria-labelledby="week-heading"
      >
        {/* The words, the week and its marks keep to the navy side; the picture has the rest. */}
        <div className="lg:max-w-[62%]">
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4">
            <div className="flex min-w-0 items-center gap-4">
              <ProgressRing done={done} total={counted.length} />
              <div className="min-w-0">
                <h2 id="week-heading" className="text-2xl font-semibold text-white sm:text-3xl" aria-live="polite">
                  {thisWeek ? "This week" : `Week of ${formatDay(days[0], short)}`}
                </h2>
                <p className="text-sm text-sky-100/85">
                  {formatDay(days[0], short)} – {formatDay(days[6], short)} ·{" "}
                  {counted.length === 0
                    ? "nothing planned"
                    : `${done} of ${counted.length} marked done by you`}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => onMove(-1)} aria-label="Previous week" className={nav}>
                <ArrowIcon back />
              </button>
              {!thisWeek && (
                <button
                  type="button"
                  onClick={onToday}
                  className="h-10 rounded-full bg-[#04213f]/55 px-3.5 text-sm font-medium text-white ring-1 ring-white/20 backdrop-blur transition ring-inset hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
                >
                  This week
                </button>
              )}
              <button type="button" onClick={() => onMove(1)} aria-label="Next week" className={nav}>
                <ArrowIcon />
              </button>
            </div>
          </div>

          <div className={`mt-5 ${heroInset}`}>
            <WeekStrip
              days={days}
              sessions={sessions}
              rest={rest}
              today={today}
              selected={opened?.date}
              onSelect={(day) => {
                const first = sessions.get(day)?.[0];
                open(first && first.id !== openId ? first.id : null);
              }}
            />
          </div>

          {counted.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-sky-100/85">
              <span
                role="img"
                aria-label={`${doneMinutes} of ${plannedMinutes} planned minutes in sessions you marked done`}
                className="flex h-1.5 w-28 overflow-hidden rounded-full bg-white/20"
              >
                <span
                  className="rounded-full bg-sky-300 transition-[width] duration-500 motion-reduce:transition-none"
                  style={{ width: `${plannedMinutes ? (doneMinutes / plannedMinutes) * 100 : 0}%` }}
                />
              </span>
              <span aria-hidden="true" className="tabular-nums">
                {doneMinutes} of {plannedMinutes} min marked done
              </span>
              {skipped > 0 && (
                <span className="flex items-center gap-1.5 tabular-nums">
                  <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-300" />
                  {skipped} skipped
                </span>
              )}
            </div>
          )}
          {plan && (
            <p className="mt-3 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-sm text-sky-50/90">
              <BasisBadge basis={plan.basis} />
              <span>{basisShort(plan.basis)}</span>
            </p>
          )}
        </div>
      </HeroPanel>

      {!feed ? (
        <LoadingState label="Loading the week…" />
      ) : all.length === 0 ? (
        <p className="aq-card px-5 py-4 text-sm text-slate-600">
          Nothing planned in these 7 days.
        </p>
      ) : (
        <div className="mb-1 grid grid-flow-row-dense gap-x-4 md:grid-cols-2 xl:grid-cols-3">
          {all.map((s) => (
            <SessionCard
              key={s.id}
              row
              session={s}
              library={view.library}
              videos={feed.videos}
              onChanged={onChanged}
              open={s.id === openId}
              onOpenChange={(next) => open(next ? s.id : null)}
            />
          ))}
        </div>
      )}

      {plan && (
        <Disclosure
          title="About this plan"
          hint={`${planTitle(plan)}${plan.version > 1 ? ` · version ${plan.version}` : ""}`}
        >
          <div className="flex flex-wrap items-center gap-2">
            <BasisBadge basis={plan.basis} />
            {plan.inputs.analysis_removed && (
              <Badge tone="slate">Based on a video you have since deleted</Badge>
            )}
          </div>
          <p className="mt-2">{plan.summary}</p>
          {plan.explained && (
            <p className="mt-2">
              {plan.explained}{" "}
              <span className="text-xs text-slate-500">(Reworded by a language model.)</span>
            </p>
          )}
          <ul className="mt-3 list-disc space-y-1 pl-5 text-slate-600">
            <li>{DOSE_NOTE}</li>
            {[...plan.notes, ...plan.assumptions, ...plan.limitations].map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <p className="mt-3">
            <Link href={`/calendar?date=${plan.start_date}`} className={linkClass}>
              See it in the calendar
            </Link>
          </p>
        </Disclosure>
      )}
    </>
  );
}

// What the planner works from, as chips. Only what the swimmer set is shown as set.
function Setup({
  view,
  profile,
  uid,
  onSaved,
}: {
  view: TrainingOverview;
  profile: Profile | null | undefined;
  uid: string | undefined;
  onSaved: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const s = view.swimmer;
  const chips = [
    s.level ? levelLabel(s.level as SwimLevel) : "",
    ...s.goals.map((g) => goalLabel(g) + (g === s.primary_goal ? " (main)" : "")),
    s.sessions_per_week !== null ? `${s.sessions_per_week} sessions a week` : "",
    s.session_minutes !== null ? formatMinutes(s.session_minutes) : "",
    s.days.length
      ? DAY_OPTIONS.filter((d) => s.days.includes(d.value))
          .map((d) => d.label)
          .join(", ")
      : "",
    s.time_of_day ? `${s.time_of_day} swims` : "",
    s.difficulty ? `${s.difficulty} difficulty` : "",
    s.typical_distance_m ? `about ${s.typical_distance_m} m a session` : "",
    ...s.strokes,
    ...s.equipment.map((e) => e.replace("_", " ")),
  ].filter(Boolean);

  return (
    <section className="aq-card p-4 sm:p-5" aria-labelledby="setup-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="setup-heading" className="text-lg font-semibold text-slate-900">
          Your setup
        </h2>
        {profile && !editing && (
          <Button variant="secondary" onClick={() => setEditing(true)}>
            Edit preferences
          </Button>
        )}
      </div>
      {profile === null ? (
        <p className="mt-2 text-sm text-slate-600">
          Plans use cautious general defaults until you{" "}
          <Link href="/profile" className={linkClass}>
            fill in your profile
          </Link>
          .
        </p>
      ) : (
        <>
          <Fold open={editing}>
            {profile && uid && (
              <div className="pt-4">
                <TrainingPrefsForm
                  uid={uid}
                  profile={profile}
                  onCancel={() => setEditing(false)}
                  onSaved={() => {
                    setEditing(false);
                    onSaved();
                  }}
                />
              </div>
            )}
          </Fold>
          <Fold open={!editing}>
            <ul className="flex flex-wrap gap-1.5 pt-3">
              {chips.map((text) => (
                <li key={text} className="max-w-full">
                  <Chip>{text}</Chip>
                </li>
              ))}
              {s.missing.map((text) => (
                <li key={text} className="max-w-full">
                  <span className="inline-flex max-w-full items-center rounded-full border border-dashed border-slate-300 px-2.5 py-[3px] text-xs font-medium text-slate-500">
                    <span className="truncate">{text}: not set</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2.5 text-xs text-slate-500">
              {s.missing.length > 0 && "Plans use cautious defaults for what is not set. "}
              Level and goals are edited in{" "}
              <Link href="/profile" className={linkClass}>
                your profile
              </Link>
              .
            </p>
          </Fold>
        </>
      )}
    </section>
  );
}

const ANALYSIS_NOTE: Record<TrainingOverview["analysis"]["state"], string> = {
  none: "No analysed video yet. Practice follows your goals.",
  unavailable: "Your latest video could not be measured. Practice follows your goals.",
  no_supported_issue: "Your latest analysis found nothing to correct, so none of this is a correction.",
  supported:
    "Your latest analysis has a supported finding. Linked practice is marked Analysis-based: something to look at, not a confirmed fault.",
};

// Activities as cards: the ones suggested for this swimmer, or the whole curated library.
function Practice({ view }: { view: TrainingOverview }) {
  const [tab, setTab] = useState<"suggested" | "all">("suggested");
  const [openKey, setOpenKey] = useState<string | null>(null);
  const sources = useMemo(() => new Map(view.sources.map((s) => [s.id, s])), [view.sources]);
  const library = useMemo(() => new Map(view.library.map((a) => [a.id, a])), [view.library]);
  const toggle = (key: string) => setOpenKey(openKey === key ? null : key);
  // Every suggestion is general when no goal is chosen and no finding is behind them.
  const generalOnly =
    view.recommendations.length > 0 && view.recommendations.every((r) => r.basis === "general");

  return (
    <section aria-labelledby="practice-heading" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 id="practice-heading" className="text-xl font-semibold text-slate-900">
            Practice
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600">
            Short drills and swims to choose from. Open one for its steps.
          </p>
        </div>
        <Segmented
          label="Which activities"
          value={tab}
          onChange={(next) => {
            setTab(next);
            setOpenKey(null);
          }}
          options={[
            { id: "suggested", label: `Suggested (${view.recommendations.length})` },
            { id: "all", label: `All activities (${view.library.length})` },
          ]}
        />
      </div>

      {tab === "suggested" && view.recommendations.length === 0 ? (
        <p className="aq-card px-5 py-4 text-sm text-slate-600">
          No practice matches your level and equipment yet.
        </p>
      ) : (
        <div className="-mb-1 grid grid-flow-row-dense gap-x-4 sm:grid-cols-2 xl:grid-cols-3">
          {tab === "suggested"
            ? view.recommendations.map((r) => (
                <ActivityCard
                  key={r.id}
                  activity={library.get(r.activity_id)}
                  recommendation={r}
                  sources={sources}
                  open={openKey === r.id}
                  onToggle={() => toggle(r.id)}
                />
              ))
            : view.library.map((a) => (
                <ActivityCard
                  key={a.id}
                  activity={a}
                  sources={sources}
                  open={openKey === a.id}
                  onToggle={() => toggle(a.id)}
                />
              ))}
        </div>
      )}
      {/* What every card would otherwise repeat, said once for the page (Phase 10F). */}
      <div className="aq-tint flex gap-3 rounded-2xl px-4 py-3.5 text-sm text-slate-700" data-practice-about>
        <span
          aria-hidden="true"
          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
            view.analysis.state === "supported" ? "bg-sky-600" : "border-2 border-sky-400"
          }`}
        />
        <div className="min-w-0 space-y-1">
          {generalOnly && (
            <p>
              You haven&apos;t chosen a goal yet, so these are general freestyle practices.{" "}
              <Link href="/profile" className={linkClass}>
                Add a goal
              </Link>{" "}
              to get practice built around it.
            </p>
          )}
          <p>
            {ANALYSIS_NOTE[view.analysis.state]}{" "}
            {view.analysis.video_id && (
              <Link href={`/history/${view.analysis.video_id}`} className={linkClass}>
                Open your latest analysis
              </Link>
            )}
          </p>
          <p className="text-xs text-slate-500">
            Plans use only these activities, chosen by fixed rules{view.llm_enabled ? "" : ", with no AI"}.
          </p>
        </div>
      </div>
    </section>
  );
}

// What the swimmer recorded: a record of practice, kept apart from what videos measure.
function Recorded({ view }: { view: TrainingOverview }) {
  const empty = view.history.length === 0;
  return (
    <Disclosure
      title="Recorded sessions"
      hint={
        empty
          ? "Nothing recorded yet."
          : `${view.totals.completed} completed and ${view.totals.skipped} skipped in total`
      }
    >
      {empty ? (
        <p>Sessions appear here once you mark them completed, skipped or cancelled.</p>
      ) : (
        <>
        {view.totals.completed + view.totals.skipped > 0 && (
          <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
            <span aria-hidden="true" className="flex h-2 w-40 max-w-full gap-[3px]">
              {view.totals.completed > 0 && (
                <span className="rounded-full bg-sky-600" style={{ flexGrow: view.totals.completed }} />
              )}
              {view.totals.skipped > 0 && (
                <span className="rounded-full bg-amber-400" style={{ flexGrow: view.totals.skipped }} />
              )}
            </span>
            <span className="flex items-center gap-1.5 tabular-nums">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-sky-600" />
              {view.totals.completed} completed
            </span>
            <span className="flex items-center gap-1.5 tabular-nums">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-amber-400" />
              {view.totals.skipped} skipped
            </span>
          </div>
        )}
        <ul className="divide-y divide-slate-100">
          {view.history.map((s) => (
            <li key={s.id}>
              <Link
                href={`/calendar?date=${s.date}`}
                className="flex min-h-12 flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2 hover:text-sky-800"
              >
                <span className="min-w-0">
                  <span className="block truncate font-medium text-slate-900">{s.title}</span>
                  <span className="block text-xs text-slate-500">
                    {formatDay(s.completion?.completed_on || s.date)}
                    {s.status === "completed"
                      ? ` · ${s.items.filter((i) => i.done).length} of ${s.items.length} activities`
                      : ""}
                  </span>
                </span>
                <Badge tone={statusTone(s.status)}>{statusLabel(s.status)}</Badge>
              </Link>
            </li>
          ))}
        </ul>
        </>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Counted only when you mark a session. A record of practice, kept apart from what your
        videos measure.
      </p>
    </Disclosure>
  );
}
