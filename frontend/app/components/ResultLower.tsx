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
  return (
    <section aria-label="Training plan" data-plan-card className="aq-tint-strong rounded-3xl p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            This week&apos;s practice
          </h2>
          <p className="mt-1 max-w-2xl text-sm text-slate-600" title={basisNote(plan.basis)} data-plan-basis>
            {PLAN_BASIS[plan.basis] ?? basisNote(plan.basis)}
            {plan.inputs.video_id && plan.inputs.video_id !== videoId ? " From your latest analysed swim." : ""}
          </p>
        </div>
        <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">
          <Button onClick={add} disabled={state !== "idle"}>
            {state === "saving"
              ? "Adding…"
              : state === "saved"
                ? `Added ${sessionsWord}`
                : `Add ${sessionsWord} to my calendar`}
          </Button>
          <Link
            href="/training"
            className="inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2.5 text-sm font-semibold text-sky-700 hover:bg-white/60"
          >
            Open Training <ChevronIcon className="h-4 w-4" />
          </Link>
        </div>
      </div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label="Sessions in this plan">
        {plan.sessions.map((s) => (
          <li key={s.id || s.date} className="rounded-2xl bg-white/85 p-4 ring-1 ring-sky-100 dark:bg-white/5 dark:ring-white/10">
            <p className="flex items-baseline justify-between gap-2">
              <span className="font-display text-lg font-semibold text-sky-900 dark:text-[#bae6fd]">{weekday(s.date)}</span>
              <span className="text-xs font-medium text-slate-500 tabular-nums">about {s.minutes} min</span>
            </p>
            <p className="mt-0.5 text-sm font-semibold text-slate-900">{s.title}</p>
            {s.items.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm text-slate-700">
                {s.items.map((it, i) => (
                  <li key={`${it.activity_id}-${i}`} className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0">{it.name}</span>
                    {it.minutes > 0 && <span className="shrink-0 text-xs text-slate-500 tabular-nums">{it.minutes} min</span>}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500" aria-live="polite">
        {state === "saved"
          ? "Added. You'll find these sessions on your Training page and in your Calendar, where you can move, edit or skip them."
          : state === "conflict"
            ? "You already have training planned this week, so nothing was replaced. Choose what to keep on your Training page."
            : `Adding saves these ${sessionsWord} to your Training page and Calendar. You can move, edit or skip them there.`}
      </p>
      {error && (
        <p role="alert" className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </section>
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
