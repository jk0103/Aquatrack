"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useUser } from "@/app/components/AppShell";
import { Disclosure } from "@/app/components/kit";
import { BalancedStacks } from "@/app/components/progress/BalancedStacks";
import {
  Overview,
  Start,
  type SessionRow,
} from "@/app/components/progress/Overview";
import { SWIMS_CHANGED, SwimsNeedingDetails } from "@/app/components/progress/SwimDetails";
import { TrendSection } from "@/app/components/progress/TrendSection";
import { Badge, LoadingState } from "@/app/components/ui";
import { gradeLabel, gradeTone } from "@/app/lib/analysisV1";
import {
  followUpLabel,
  recordViews,
  seriesLabels,
  shortDate,
  statusCounts,
  type ProgressMetric,
  type ProgressSeries,
  type ProgressView,
  type VideoFacts,
} from "@/app/lib/history";
import { fetchProgress, fetchVideoFacts } from "@/app/lib/historyApi";
import { buildGroups } from "@/app/lib/progressGroups";
import type { PerfView } from "@/app/lib/swimLog";
import { fetchPerformance } from "@/app/lib/swimLogApi";
import {
  formatSwimTime,
  goalLabel,
  loadProfile,
  type Profile,
} from "@/app/lib/profile";

const RECENT = 6;

// The swimmer's own progress (Phase 10K: one place for all of it): their swims grouped by swim
// distance, stroke and purpose (GET /performance), with the technique measured in their analysed
// videos (GET /progress) in the same groups, pace among the measurements, and the summary the
// backend keeps on each analysed video. There is no example data in here: with nothing stored,
// nothing is drawn. Either source may fail without hiding what the other one has.
export function ProgressPanel() {
  const user = useUser();
  const uid = user?.uid;
  const [view, setView] = useState<ProgressView | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  // the swims (pace, logged swims, swims needing details): undefined while loading
  const [perf, setPerf] = useState<PerfView | null | undefined>(undefined);
  const [perfError, setPerfError] = useState<string | null>(null);
  // undefined until the profile has been read (or could not be): goals order the chart.
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [facts, setFacts] = useState<Record<string, VideoFacts>>({});
  const [groupKey, setGroupKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    let live = true;
    const load = () => {
      fetchProgress().then((res) => {
        if (!live) return;
        if (res.ok) setView(res.data);
        else setError(res.error);
      });
      fetchPerformance().then((res) => {
        if (!live) return;
        if (res.ok) setPerf(res.data);
        else {
          setPerf(null);
          setPerfError(res.error);
        }
      });
    };
    load();
    // a swim's details added on this page move it into its group
    window.addEventListener(SWIMS_CHANGED, load);
    loadProfile(uid)
      .then((p) => live && setProfile(p))
      .catch(() => live && setProfile(null));
    // Without these the page still stands: the per-swim counts are simply not drawn.
    fetchVideoFacts(uid)
      .then((f) => live && setFacts(f))
      .catch(() => {});
    return () => {
      live = false;
      window.removeEventListener(SWIMS_CHANGED, load);
    };
  }, [uid]);

  const series = useMemo(
    () =>
      (view?.series ?? []).map(
        (s): ProgressSeries => ({
          ...s,
          metrics: orderForGoals(s.metrics, profile ?? null),
        }),
      ),
    [view, profile],
  );

  const groups = useMemo(
    () => buildGroups(series, perf?.groups ?? []),
    [series, perf],
  );

  if (error && perf === null)
    return (
      <section className="aq-card p-5">
        <p role="alert" className="text-sm text-red-700">
          Couldn&apos;t load your progress. {error}
        </p>
      </section>
    );
  if ((view === undefined && !error) || perf === undefined || profile === undefined)
    return (
      <section className="aq-card p-5">
        <LoadingState label="Loading your progress…" />
      </section>
    );
  const records = profile ? recordViews(profile.pbs, profile.target) : [];
  const times = (
    <YourTimes records={records} target={profile?.target ?? null} />
  );
  const needing = <SwimsNeedingDetails swims={perf?.incomplete ?? []} />;
  const partial = (error || perfError) && (
    <p role="status" className="rounded-2xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:bg-amber-400/10 dark:text-amber-200">
      {error
        ? `Technique from your videos couldn't be loaded (${error}). Your swims are shown.`
        : `Your swim times couldn't be loaded (${perfError}). Technique from your videos is shown.`}
    </p>
  );
  // Nothing analysed yet: the start, and still every logged swim in its group.
  if (!view || view.analyzed === 0) {
    const first = groups[0];
    return (
      <>
        {partial}
        {view === null && !error && (
          <p className="text-sm text-slate-600">Your progress is in a format this page can&apos;t show.</p>
        )}
        <Start waiting={view?.videos ?? 0} />
        {first && (
          <TrendSection
            key={groups.find((g) => g.key === groupKey)?.key ?? first.key}
            group={groups.find((g) => g.key === groupKey) ?? first}
            groups={groups.map((g) => ({ id: g.key, label: g.label }))}
            onGroup={(key) => {
              setGroupKey(key);
              setSelected(null);
            }}
            fileNames={{}}
            facts={facts}
            note={view?.note ?? ""}
            goalsNote={null}
            selected={selected}
            onSelect={setSelected}
          />
        )}
        {needing}
        {records.length > 0 && times}
      </>
    );
  }

  const rows: SessionRow[] = view.history.map((h) => ({
    videoId: h.videoId,
    date: shortDate(h.recordedAt),
    fileName: h.fileName || facts[h.videoId]?.fileName || "",
    facts: facts[h.videoId] ?? null,
  }));
  const fileNames = Object.fromEntries(
    rows.filter((r) => r.fileName).map((r) => [r.videoId, r.fileName]),
  );
  const names = seriesLabels(series);
  // The group shown first is the one the latest analysis belongs to, else the fullest.
  const current =
    groups.find((g) => g.key === groupKey) ??
    groups.find((g) => g.rows.some((r) => r.rowId === view.latestVideoId)) ??
    [...groups].sort((a, b) => b.rows.length - a.rows.length)[0];
  // Pointing at a swim highlights it; choosing it also brings up the group it belongs to.
  const select = (videoId: string, click: boolean) => {
    setSelected(videoId);
    if (!click) return;
    const home = groups.find((g) => g.rows.some((r) => r.rowId === videoId));
    if (home && home.key !== current?.key) setGroupKey(home.key);
  };
  const goalsNote =
    profile && profile.goals.length > 0
      ? `Your goals (${profile.goals.map(goalLabel).join(", ")}) decide what is shown first; they are not evidence that anything needs fixing.`
      : null;
  const recent = [...view.history].reverse();
  // Swims missing a detail are listed once, with the way to add it (SwimsNeedingDetails); this
  // fold keeps the filming notes.
  const left = view.repeatedLimitations.length;

  const analyses = recent.length > 0 && (
    <section className="aq-card p-4 sm:p-6">
      <h2 className="text-base font-semibold text-slate-900">
        What each analysis found
      </h2>
      <ol className="mt-2">
        {recent.slice(0, RECENT).map((h, i) => (
          <AnalysisRow
            key={h.videoId}
            h={h}
            facts={facts[h.videoId]}
            last={i === Math.min(recent.length, RECENT) - 1}
          />
        ))}
      </ol>
      {recent.length > RECENT && (
        <Disclosure
          title={`${recent.length - RECENT} earlier`}
          className="-mx-4 -mb-3 sm:-mx-5 sm:-mb-4"
        >
          <ol>
            {recent.slice(RECENT).map((h, i) => (
              <AnalysisRow
                key={h.videoId}
                h={h}
                facts={facts[h.videoId]}
                last={i === recent.length - RECENT - 1}
              />
            ))}
          </ol>
        </Disclosure>
      )}
    </section>
  );

  const checkpoints = (view.followups.length > 0 ||
    view.openCheckpoints.length > 0) && (
    <section className="aq-card-tint p-4 sm:p-6">
      <h2 className="text-base font-semibold text-slate-900">Checkpoints</h2>
      <ul className="mt-3 space-y-3">
        {view.openCheckpoints.map((c) => (
          <li key={c.id} className="flex gap-3">
            <span
              aria-hidden="true"
              className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full border-2 border-sky-600"
            />
            <div className="min-w-0 text-sm">
              <p className="font-medium text-slate-900">{c.title}</p>
              <p className="text-slate-600">{c.whatToFilm}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                For your next video ·{" "}
                {followUpLabel.not_yet_evaluated.toLowerCase()}
              </p>
            </div>
          </li>
        ))}
        {view.followups.map((f) => (
          <li key={f.checkpointId} className="flex gap-3">
            <span
              aria-hidden="true"
              className="mt-1 h-3.5 w-3.5 shrink-0 rounded-full bg-sky-600"
            />
            <div className="min-w-0 text-sm">
              <p className="font-medium text-slate-900">{f.title}</p>
              <p className="text-slate-600">{f.explanation}</p>
              <p className="mt-1">
                <Badge tone="slate">{followUpLabel[f.state]}</Badge>
              </p>
            </div>
          </li>
        ))}
      </ul>
      {view.openCheckpoints.length > 0 && view.latestVideoId && (
        <Link
          href={`/history/${view.latestVideoId}`}
          className="mt-2 inline-flex min-h-10 items-center text-sm font-medium text-sky-700 hover:text-sky-900"
        >
          Open the video they came from
        </Link>
      )}
    </section>
  );

  const leftOut = left > 0 && (
    <Disclosure
      title="Filming notes"
      hint={`${view.repeatedLimitations.length} ${view.repeatedLimitations.length === 1 ? "note" : "notes"}`}
    >
      <ul className="space-y-2.5">
        {view.repeatedLimitations.map((text) => (
          <li key={text} className="text-slate-600">
            {text}
          </li>
        ))}
      </ul>
    </Disclosure>
  );

  const lower = [
    { id: "analyses", node: analyses },
    { id: "checkpoints", node: checkpoints },
    { id: "left-out", node: leftOut },
    { id: "times", node: times },
  ].filter((i) => i.node);

  return (
    <>
      <Overview
        analyzed={view.analyzed}
        videos={view.videos}
        groups={series.filter((s) => s.sessions.length >= 2).length}
        openCheckpoints={view.openCheckpoints.length}
        rows={rows}
        selected={selected}
        onSelect={select}
      />

      {partial}
      {current && (
        <TrendSection
          key={current.key}
          group={current}
          groups={groups.map((g) => ({ id: g.key, label: names[g.key] ?? g.label }))}
          onGroup={(key) => {
            setGroupKey(key);
            setSelected(null);
          }}
          fileNames={fileNames}
          facts={facts}
          note={view.note}
          goalsNote={goalsNote}
          selected={selected}
          onSelect={setSelected}
        />
      )}

      {needing}
      <BalancedStacks items={lower} />
    </>
  );
}

// One analysis on the timeline: when, what it found, and how much of it could be measured.
function AnalysisRow({
  h,
  facts,
  last,
}: {
  h: ProgressView["history"][number];
  facts: VideoFacts | undefined;
  last: boolean;
}) {
  const flagged = [...h.priorities, ...h.issueCandidates];
  const counts = statusCounts(facts);
  return (
    <li className="relative pl-6">
      {!last && (
        <span
          aria-hidden="true"
          className="absolute top-7 bottom-[-1.1rem] left-[5px] w-px bg-slate-200"
        />
      )}
      <span
        aria-hidden="true"
        className={`absolute top-[1.15rem] left-0 h-[11px] w-[11px] rounded-full border-2 ${
          flagged.length > 0
            ? "border-sky-700 bg-sky-700"
            : "border-sky-600 bg-surface"
        }`}
      />
      <Link
        href={`/history/${h.videoId}`}
        className="group flex min-h-12 items-center gap-3 py-2.5"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-slate-900 group-hover:text-sky-800">
            {h.fileName || "Video"}
          </span>
          <span className="block truncate text-xs text-slate-500">
            {shortDate(h.recordedAt) || "Video"} · {h.observations}{" "}
            {h.observations === 1 ? "observation" : "observations"} ·{" "}
            {flagged.length > 0
              ? `${h.priorities.length > 0 ? "Priority" : "Worth a look"}: ${flagged.join("; ")}`
              : "nothing flagged"}
          </span>
        </span>
        {counts && (
          <span
            role="img"
            aria-label={`${counts.reliable} measurements passed their checks, ${counts.limited} limited${counts.missing !== null ? `, ${counts.missing} not measurable` : ""}`}
            className="hidden w-24 shrink-0 gap-[2px] sm:flex"
          >
            {Array.from(
              { length: counts.total ?? counts.reliable + counts.limited },
              (_, i) => (
                <span
                  key={i}
                  className={`h-3 flex-1 rounded-[2px] ${
                    i < counts.reliable
                      ? "bg-sky-600"
                      : i < counts.reliable + counts.limited
                        ? "bg-sky-600/35"
                        : "ring-1 ring-slate-300 ring-inset"
                  }`}
                />
              ),
            )}
          </span>
        )}
        {facts?.grade && (
          <span className="hidden w-[9.5rem] shrink-0 text-right md:block xl:hidden 2xl:block">
            <Badge tone={gradeTone[facts.grade]}>{gradeLabel[facts.grade]}</Badge>
          </span>
        )}
      </Link>
    </li>
  );
}

// Times the swimmer typed in on their profile. They stay apart from everything measured.
function YourTimes({
  records,
  target,
}: {
  records: ReturnType<typeof recordViews>;
  target: Profile["target"];
}) {
  return (
    <section className="aq-card p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Your times</h2>
        <Badge tone="slate">Entered by you</Badge>
      </div>
      {records.length > 0 ? (
        <ul className="mt-3 grid grid-cols-2 gap-3">
          {records.map((r) => (
            <li key={`${r.event}|${r.pool}`} className="rounded-xl bg-slate-50 p-3.5">
              <p className="text-xs text-slate-500">
                {r.event} · {r.pool}
              </p>
              <p className="mt-0.5 font-[family-name:var(--font-display)] text-2xl font-semibold text-slate-900 tabular-nums">
                {formatSwimTime(r.best)}
              </p>
              {r.target !== null && r.gap !== null && (
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  Your target {formatSwimTime(r.target)}
                  {r.gap > 0 ? ` · ${r.gap.toFixed(2)} s away` : " · reached"}
                </p>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-sm text-slate-600">
          No times yet.{" "}
          <Link href="/profile" className="font-medium text-sky-700 hover:text-sky-900">
            Add them on your profile
          </Link>
        </p>
      )}
      {target && !records.some((r) => r.target !== null) && (
        <p className="mt-3 text-sm text-slate-600 tabular-nums">
          Your target: {formatSwimTime(target.seconds)} · {target.event} (
          {target.pool})
        </p>
      )}
      <p className="mt-3 text-xs text-slate-500">
        Not measured from video and not linked to any technique measurement.
      </p>
    </section>
  );
}

// Metrics that belong to a goal the swimmer chose come first. Nothing is added or hidden.
const goalMetrics: Record<string, string[]> = {
  stroke_consistency: ["rhythm_variation", "cycle_duration"],
  body_alignment: ["body_line_angle", "leg_line_angle", "head_height"],
  speed: ["stroke_rate", "cycle_duration"],
  endurance: ["cycle_duration"],
};
function orderForGoals(
  metrics: ProgressMetric[],
  profile: Profile | null,
): ProgressMetric[] {
  const first = new Set(
    (profile?.goals ?? []).flatMap((g) => goalMetrics[g] ?? []),
  );
  return [...metrics].sort(
    (a, b) => Number(first.has(b.metricKey)) - Number(first.has(a.metricKey)),
  );
}
