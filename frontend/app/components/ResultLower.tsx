"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ChevronIcon } from "@/app/components/icons";
import { Button } from "@/app/components/ui";
import type { Feedback } from "@/app/lib/feedback";
import { basisNote, localIso, type TrainingPlan } from "@/app/lib/training";
import { previewPlan, savePlan } from "@/app/lib/trainingApi";

// Below the coaching on a result: this week's plan as one compact row (the plan itself
// lives on the Training page), and what to film next as a plain list for the details.

const weekday = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { weekday: "short" });

// What this week's plan is made of, in one sentence that says where it comes from: never
// "personal" unless a supported finding of the swimmer's own analysis is behind it.
const PLAN_BASIS: Record<string, string> = {
  analysis_based: "Built around a finding in your own analysis.",
  goal_based: "Built from the goals you chose, not from a problem in this swim.",
  general: "General freestyle practice: no goal is set and no finding from an analysis is behind it.",
};

// The plan the training planner would make this week (a preview: nothing is saved until the
// swimmer adds it). Phase 10F: the sessions and their activities are shown, so the button
// says exactly what it adds and where it goes. Hidden when the planner can't be reached.
export function SuggestedPlanCard({ videoId }: { videoId: string }) {
  const [plan, setPlan] = useState<TrainingPlan | null | undefined>(undefined);
  const [state, setState] = useState<"idle" | "saving" | "saved" | "conflict">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    previewPlan("week", localIso(new Date())).then((res) => {
      if (live) setPlan(res.ok ? res.data : null);
    });
    return () => {
      live = false;
    };
  }, []);

  if (!plan || !plan.sessions.length) return null;

  async function add() {
    if (!plan) return;
    setState("saving");
    setError(null);
    const res = await savePlan(plan.kind, plan.start_date, plan.token);
    if (!res.ok) {
      setError(res.error);
      return setState("idle");
    }
    setState(res.data.saved ? "saved" : "conflict");
  }

  const n = plan.sessions.length;
  const sessionsWord = `${n} ${n === 1 ? "session" : "sessions"}`;
  // Phase 10K: the cards share the section's width by how many there are (two never sit in
  // the left two thirds of a three-column grid), and the actions sit together under them.
  const cols = n === 1 ? "" : n === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3";
  return (
    <section aria-label="Training plan" data-plan-card className="aq-tint-strong rounded-3xl p-5 sm:p-6">
      <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900">This week&apos;s practice</h2>
      <p className="mt-1 max-w-3xl text-sm text-slate-600" title={basisNote(plan.basis)} data-plan-basis>
        {PLAN_BASIS[plan.basis] ?? basisNote(plan.basis)}
        {plan.inputs.video_id && plan.inputs.video_id !== videoId ? " From your latest analysed swim." : ""}
      </p>
      <ul className={`mt-4 grid grid-cols-1 gap-3 ${cols}`} aria-label="Sessions in this plan" data-plan-sessions={n}>
        {plan.sessions.map((s) => (
          <PlanSessionCard key={s.id || s.date} session={s} />
        ))}
      </ul>
      <div className="mt-4 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between" data-plan-actions>
        <p className="min-w-0 text-xs text-slate-500 sm:max-w-md" aria-live="polite">
          {state === "saved"
            ? "Added. You'll find these sessions on your Training page and in your Calendar, where you can move, edit or skip them."
            : state === "conflict"
              ? "You already have training planned this week, so nothing was replaced. Choose what to keep on your Training page."
              : `Adding saves these ${sessionsWord} to your Training page and Calendar. You can move, edit or skip them there.`}
        </p>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button onClick={add} disabled={state !== "idle"}>
            {state === "saving" ? "Adding…" : state === "saved" ? `Added ${sessionsWord}` : `Add ${sessionsWord} to my calendar`}
          </Button>
          <Link
            href="/training"
            className="inline-flex min-h-11 items-center justify-center gap-1 rounded-lg px-3 text-sm font-semibold text-sky-700 hover:bg-white/60 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
          >
            Open Training <ChevronIcon className="h-4 w-4" />
          </Link>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
  );
}

const PHASE_TONE: Record<string, string> = {
  warm_up: "bg-sky-300",
  cool_down: "bg-sky-200",
};
const phaseTone = (category: string) => PHASE_TONE[category] ?? "bg-sky-600";

// One planned session: its day, name and length, the order of its activities and, when every
// activity has its minutes, a bar whose parts are those minutes. Nothing is added or estimated.
function PlanSessionCard({ session: s }: { session: TrainingPlan["sessions"][number] }) {
  const timed = s.items.length > 0 && s.items.every((it) => it.minutes > 0);
  const total = s.items.reduce((n, it) => n + (it.minutes > 0 ? it.minutes : 0), 0);
  const date = new Date(`${s.date}T00:00:00`);
  return (
    <li className="flex min-w-0 flex-col rounded-2xl bg-white/85 p-4 ring-1 ring-sky-100 dark:bg-white/5 dark:ring-white/10" data-plan-session>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-display text-lg leading-tight font-semibold text-sky-900 dark:text-[#bae6fd]">
            {weekday(s.date)}
            <span className="ml-1.5 text-sm font-medium text-slate-500">
              {date.toLocaleDateString("en-US", { month: "short", day: "numeric" })}
            </span>
          </p>
          <p className="mt-0.5 text-sm font-semibold break-words text-slate-900">{s.title}</p>
        </div>
        <p className="shrink-0 text-right">
          <span className="font-display text-xl font-semibold text-slate-900 tabular-nums">{s.minutes}</span>
          <span className="ml-0.5 text-xs text-slate-500">min</span>
        </p>
      </div>
      {timed && (
        <div
          className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10"
          role="img"
          aria-label={`Time split: ${s.items.map((it) => `${it.name} ${it.minutes} min`).join(", ")}`}
          data-plan-bar
        >
          {s.items.map((it, i) => (
            <span
              key={`${it.activity_id}-${i}`}
              className={`h-full ${phaseTone(it.category)} ${i > 0 ? "border-l-2 border-white dark:border-[#0f1d31]" : ""}`}
              style={{ width: `${(100 * it.minutes) / Math.max(total, 1)}%` }}
            />
          ))}
        </div>
      )}
      {s.items.length > 0 && (
        <ol className="mt-3 space-y-1.5 text-sm text-slate-700">
          {s.items.map((it, i) => (
            <li key={`${it.activity_id}-${i}`} className="flex items-center gap-2.5">
              <ActivityIcon category={it.category} />
              <span className="min-w-0 flex-1 break-words">{it.name}</span>
              {it.minutes > 0 && <span className="shrink-0 text-xs text-slate-500 tabular-nums">{it.minutes} min</span>}
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

// A small sign for what kind of activity it is (warm-up, a focus of the practice, cool-down).
// The activity's name is always written next to it.
function ActivityIcon({ category }: { category: string }) {
  const path: Record<string, string> = {
    warm_up: "M4 14c2-3 4-3 6 0s4 3 6 0M10 4v6m-3-3 3-3 3 3",
    cool_down: "M4 8c2 3 4 3 6 0s4-3 6 0M10 16v-6m-3 3 3 3 3-3",
    body_position: "M3 11h14M6 8.5a1.5 1.5 0 1 0 0 .01",
    arm_coordination: "M4 14c3-8 9-8 12 0",
    rhythm_awareness: "M4 10h2m3 0h2m3 0h2M5 6v8m5-8v8m5-8v8",
    breathing: "M7 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0M13 6a1.5 1.5 0 1 0 0 .01",
    endurance: "M5 10a5 5 0 1 0 2-4M7 3v3H4",
  };
  return (
    <span aria-hidden="true" className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${category === "warm_up" || category === "cool_down" ? "bg-sky-100 text-sky-700" : "bg-sky-600 text-white"} dark:bg-white/10 dark:text-[#bae6fd]`}>
      <svg viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={path[category] ?? "M3 11c2.5-3 4.5-3 7 0s4.5 3 7 0"} />
      </svg>
    </span>
  );
}

export function NextVideoList({ feedback }: { feedback: Feedback }) {
  if (!feedback.checkpoints.length && !feedback.recordingTips.length) return null;
  return (
    <div className="space-y-3 text-sm text-slate-700">
      <ul className="space-y-2">
        {feedback.checkpoints.map((c) => (
          <li key={c.id}>
            <span className="font-medium text-slate-900">{c.title}</span>
            {c.whatToFilm && <span className="text-slate-600"> · {c.whatToFilm}</span>}
          </li>
        ))}
      </ul>
      {feedback.recordingTips.length > 0 && (
        <ul className="list-disc space-y-1 pl-5 text-slate-600">
          {feedback.recordingTips.map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
