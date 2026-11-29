"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ChevronIcon } from "@/app/components/icons";
import { Badge, Button } from "@/app/components/ui";
import type { Feedback } from "@/app/lib/feedback";
import { basisLabel, basisNote, basisTone, localIso, type TrainingPlan } from "@/app/lib/training";
import { previewPlan, savePlan } from "@/app/lib/trainingApi";

// Below the coaching on a result: this week's plan as one compact row (the plan itself
// lives on the Training page), and what to film next as a plain list for the details.

const weekday = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString("en-US", { weekday: "short" });

// The plan the training planner would make this week (a preview: nothing is saved until the
// swimmer adds it). Hidden when the planner can't be reached.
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

  const days = plan.sessions.map((s) => weekday(s.date)).join(", ");
  return (
    <section
      aria-label="Training plan"
      className="flex flex-col gap-3 rounded-2xl glass p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
    >
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
          This week&apos;s training plan
          <span title={basisNote(plan.basis)}>
            <Badge tone={basisTone(plan.basis)}>{basisLabel(plan.basis)}</Badge>
          </span>
        </p>
        <p className="mt-0.5 text-sm text-slate-600">
          {plan.sessions.length} {plan.sessions.length === 1 ? "session" : "sessions"} · {days}
          {plan.inputs.video_id && plan.inputs.video_id !== videoId
            ? " · from your latest analysed swim"
            : ""}
        </p>
        {error && (
          <p role="alert" className="mt-1 text-sm text-red-700">
            {error}
          </p>
        )}
        {state === "conflict" && (
          <p className="mt-1 text-sm text-slate-600">
            You already have training planned this week. Choose what to keep on your plans page.
          </p>
        )}
      </div>
      <div className="flex shrink-0 flex-wrap gap-2">
        <Button onClick={add} disabled={state !== "idle"}>
          {state === "saving" ? "Adding…" : state === "saved" ? "Added" : "Add to my training"}
        </Button>
        <Link
          href="/training"
          className="inline-flex items-center justify-center gap-1 rounded-lg px-3 py-2.5 text-sm font-semibold text-sky-700 hover:bg-sky-50"
        >
          See the plan <ChevronIcon className="h-4 w-4" />
        </Link>
      </div>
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
