"use client";

import Link from "next/link";
import { useState } from "react";

import { Disclosure } from "@/app/components/kit";
import { SessionCard } from "@/app/components/training/SessionCard";
import { BasisBadge, linkClass } from "@/app/components/training/visuals";
import { Badge, Button } from "@/app/components/ui";
import {
  formatDay,
  isConflict,
  localIso,
  type SaveResult,
  type TrainingPlan,
} from "@/app/lib/training";
import { previewPlan, savePlan } from "@/app/lib/trainingApi";

type Conflict = Extract<SaveResult, { saved: false }>["conflict"];

// Durations and repeats are the planner's own choices, not a source's. Said once per plan.
export const DOSE_NOTE =
  "Durations, repeats and rest are AquaTrack's own conservative choices. No source shows that an activity changes a particular swimmer's technique or times.";

// Making a plan: preview first, and nothing is stored until the swimmer saves it. The
// preview's token goes back with the save, so a plan is never saved in a form the swimmer
// has not seen.
export function usePlanMaker(onSaved: (plan: TrainingPlan) => void) {
  const [start, setStart] = useState(localIso(new Date()));
  const [preview, setPreview] = useState<TrainingPlan | null>(null);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);

  async function generate(kind: "session" | "week") {
    setBusy(true);
    setError(null);
    setConflict(null);
    setSaved(null);
    const res = await previewPlan(kind, start);
    setBusy(false);
    if (res.ok) setPreview(res.data);
    else setError(res.error);
  }

  async function save(opts: { confirm?: boolean; discard_edits?: boolean } = {}) {
    if (!preview) return;
    setBusy(true);
    setError(null);
    const res = await savePlan(preview.kind, preview.start_date, preview.token, opts);
    setBusy(false);
    if (!res.ok) {
      // The schedule changed since this preview: it no longer shows what would be saved.
      if (isConflict(res.status)) {
        setPreview(null);
        setConflict(null);
        onSaved(preview);
      }
      return setError(res.error);
    }
    if (!res.data.saved) return setConflict(res.data.conflict);
    const count = res.data.plan.sessions.length;
    setPreview(null);
    setConflict(null);
    setSaved(`Saved ${count} ${count === 1 ? "session" : "sessions"} to your calendar.`);
    onSaved(res.data.plan);
  }

  return {
    start,
    setStart,
    preview,
    conflict,
    error,
    busy,
    saved,
    generate,
    save,
    discard: () => setPreview(null),
    keep: () => setConflict(null),
  };
}

type Maker = ReturnType<typeof usePlanMaker>;

// The start date and the two things that can be planned. `onDeep`: drawn on the deep panel.
export function PlanControls({ maker, onDeep = false }: { maker: Maker; onDeep?: boolean }) {
  return (
    <div>
      <div className="flex flex-wrap items-end gap-2.5">
        <label className={`block text-xs font-medium ${onDeep ? "text-sky-100" : "text-slate-600"}`}>
          Start date
          <input
            type="date"
            value={maker.start}
            onChange={(e) => maker.setStart(e.target.value)}
            className={`mt-1 block h-[42px] rounded-lg border px-3 text-sm ${
              onDeep
                ? "border-white/25 bg-white/10 text-white [color-scheme:dark]"
                : "border-slate-300 bg-surface text-slate-900"
            }`}
          />
        </label>
        <button
          type="button"
          onClick={() => maker.generate("week")}
          disabled={maker.busy || !maker.start}
          className={`inline-flex h-[42px] items-center rounded-lg px-4 text-sm font-semibold shadow-sm transition focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60 ${
            onDeep
              ? "bg-white text-[#0a3d68] hover:bg-sky-50 focus-visible:ring-white focus-visible:ring-offset-[#0a4a7c]"
              : "bg-sky-700 text-white hover:bg-sky-800 focus-visible:ring-sky-600"
          }`}
        >
          Plan 7 days
        </button>
        <button
          type="button"
          onClick={() => maker.generate("session")}
          disabled={maker.busy || !maker.start}
          className={`inline-flex h-[42px] items-center rounded-lg border px-4 text-sm font-semibold transition focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60 ${
            onDeep
              ? "border-white/35 text-white hover:bg-white/10 focus-visible:ring-white"
              : "border-slate-300 bg-surface text-slate-700 hover:bg-slate-50 focus-visible:ring-sky-600"
          }`}
        >
          Plan one session
        </button>
      </div>
      {maker.error && (
        <p role="alert" className={`mt-3 text-sm ${onDeep ? "text-amber-200" : "text-red-700"}`}>
          {maker.error}
        </p>
      )}
      {maker.saved && (
        <p role="status" className={`mt-3 text-sm ${onDeep ? "text-sky-50" : "text-slate-700"}`}>
          {maker.saved}{" "}
          <Link href="/calendar" className={onDeep ? "font-medium underline" : linkClass}>
            Open calendar
          </Link>
        </p>
      )}
    </div>
  );
}

// The plan as it would be saved: its sessions as cards (open one to read its steps), the
// days without swimming, and its limits. Nothing here is stored yet.
export function PlanPreview({ maker }: { maker: Maker }) {
  const { preview, conflict, busy } = maker;
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  if (!preview) return null;
  return (
    <section className="aq-card-tint aq-pop p-4 sm:p-5" aria-live="polite" aria-label="Plan preview">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="amber">Preview, not saved yet</Badge>
        <BasisBadge basis={preview.basis} />
      </div>
      <h2 className="mt-2 text-xl font-semibold text-slate-900">{preview.title}</h2>
      <p className="mt-1 max-w-3xl text-sm text-slate-700">{preview.summary}</p>
      {preview.explained && (
        <p className="mt-2 max-w-3xl text-sm text-slate-700">
          {preview.explained}{" "}
          <span className="text-xs text-slate-500">(Reworded by a language model.)</span>
        </p>
      )}

      <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {preview.sessions.map((s, i) => (
          <SessionCard
            key={s.date + s.title + i}
            session={s}
            readOnly
            open={openIndex === i}
            onOpenChange={(next) => setOpenIndex(next ? i : null)}
            className={openIndex === i ? "md:col-span-2 xl:col-span-3" : ""}
          />
        ))}
      </div>
      {preview.rest_days.length > 0 && (
        <p className="mt-3 text-sm text-slate-600">
          No swimming on{" "}
          {preview.rest_days
            .map((d) => formatDay(d.date, { weekday: "short", day: "numeric" }))
            .join(", ")}
          .
        </p>
      )}
      <Disclosure title="Limits of this plan" className="mt-3 rounded-xl bg-white/70 dark:bg-white/5">
        <ul className="list-disc space-y-1 pl-5">
          <li>{DOSE_NOTE}</li>
          {preview.rest_days[0]?.guidance && <li>{preview.rest_days[0].guidance}</li>}
          {[...preview.notes, ...preview.assumptions, ...preview.limitations].map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      </Disclosure>

      {conflict ? (
        <div
          className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3.5"
          role="group"
          aria-label="These dates already have a plan"
        >
          {conflict.kind === "week_overlap" ? (
            <>
              <p className="text-sm font-semibold text-amber-900">These dates already have a plan.</p>
              <ul className="mt-1.5 flex flex-wrap gap-1.5 text-xs text-amber-900">
                {conflict.plans.map((p) => (
                  <li key={p.id} className="rounded-full bg-white/60 px-2.5 py-1 dark:bg-white/10">
                    {p.title} (version {p.version}): {p.recorded} recorded, {p.edited} edited by
                    you, {p.unedited} untouched
                  </li>
                ))}
              </ul>
              {conflict.moved.length > 0 && (
                <p className="mt-1.5 text-sm text-amber-900">
                  You moved{" "}
                  {conflict.moved
                    .map((m) => `${m.title} from ${formatDay(m.planned_date)} to ${formatDay(m.date)}`)
                    .join("; ")}
                  . Moved sessions are kept and their original day is not filled again.
                </p>
              )}
              <p className="mt-1.5 text-sm text-amber-900">
                Completed and skipped sessions are always kept. The old version stays in your
                records.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button onClick={() => maker.save({ confirm: true })} disabled={busy}>
                  Replace, keep my edited sessions
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => maker.save({ confirm: true, discard_edits: true })}
                  disabled={busy}
                >
                  Replace my edited sessions too
                </Button>
                <Button variant="secondary" onClick={maker.keep} disabled={busy}>
                  Keep the current plan
                </Button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-amber-900">
                You already have a session planned that day
                {conflict.sessions[0] ? `: ${conflict.sessions[0].title}` : ""}.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button onClick={() => maker.save({ confirm: true })} disabled={busy}>
                  Add this one as well
                </Button>
                <Button variant="secondary" onClick={maker.keep} disabled={busy}>
                  Don&apos;t add it
                </Button>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button onClick={() => maker.save()} disabled={busy || preview.sessions.length === 0}>
            {busy ? "Saving…" : "Save to my calendar"}
          </Button>
          <Button variant="secondary" onClick={maker.discard} disabled={busy}>
            Discard
          </Button>
        </div>
      )}
    </section>
  );
}
