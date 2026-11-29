"use client";

import Link from "next/link";
import { useState } from "react";

import { Disclosure } from "@/app/components/kit";
import { Fold } from "@/app/components/training/Fold";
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
    if (res.ok) {
      setPreview(res.data);
      // The preview opens under the controls: bring it into view.
      setTimeout(
        () =>
          document
            .getElementById("plan-preview")
            ?.scrollIntoView({ block: "start", behavior: "smooth" }),
        320,
      );
    } else setError(res.error);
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
    discard: () => {
      setPreview(null);
      setConflict(null);
    },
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

// A plan's stored title carries ISO dates ("Week from 2026-11-30"). For display only: a
// week reads as its date range, any other date in its short form.
export function planTitle(plan: { title: string; start_date?: string; end_date?: string }): string {
  if (/^Week from \d{4}-\d{2}-\d{2}$/.test(plan.title) && plan.start_date && plan.end_date)
    return `Week of ${formatDay(plan.start_date, shortDay)} – ${formatDay(plan.end_date, shortDay)}`;
  return plan.title.replace(/\d{4}-\d{2}-\d{2}/g, (iso) => formatDay(iso, shortDay));
}
const shortDay = { month: "short", day: "numeric" } as const;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

// The dates of the preview are taken: what is in the way, in one sentence, and the choices.
function ConflictPanel({ maker, conflict }: { maker: Maker; conflict: Conflict }) {
  const { busy } = maker;
  const week = conflict.kind === "week_overlap";
  const edited = conflict.plans.reduce((n, p) => n + p.edited, 0);
  const untouched = conflict.plans.reduce((n, p) => n + p.unedited, 0);
  const taken = conflict.sessions[0];
  return (
    <div
      className="rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-400/40 dark:bg-amber-400/10"
      role="group"
      aria-label={week ? "These dates already have a plan" : "That day already has a session"}
    >
      <p className="text-base font-semibold text-amber-950 dark:text-amber-100">
        {week ? "These dates already have a plan." : "That day already has a session."}
      </p>
      <p className="mt-0.5 text-sm text-amber-900 dark:text-amber-200">
        {week
          ? `Replacing swaps out ${plural(untouched, "untouched session")}; completed and skipped sessions are always kept.`
          : taken
            ? `${taken.title} is planned on ${formatDay(taken.date)}.`
            : "You can have both on the same day."}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {week ? (
          <>
            <Button onClick={() => maker.save({ confirm: true })} disabled={busy}>
              Replace, keep my edited sessions
            </Button>
            {edited > 0 && (
              <Button
                variant="secondary"
                onClick={() => maker.save({ confirm: true, discard_edits: true })}
                disabled={busy}
              >
                Replace my edited sessions too
              </Button>
            )}
            <Button variant="secondary" onClick={maker.keep} disabled={busy}>
              Keep the current plan
            </Button>
          </>
        ) : (
          <>
            <Button onClick={() => maker.save({ confirm: true })} disabled={busy}>
              Add this one as well
            </Button>
            <Button variant="secondary" onClick={maker.keep} disabled={busy}>
              Don&apos;t add it
            </Button>
          </>
        )}
      </div>
      {week && (
        <Disclosure
          title="What happens to each session"
          className="mt-3 rounded-xl bg-white/60 dark:bg-white/5"
        >
          <ul className="space-y-1.5">
            {conflict.plans.map((p) => (
              <li key={p.id}>
                <span className="font-medium text-slate-900">
                  {planTitle(p)} (version {p.version}):
                </span>{" "}
                {p.recorded} recorded, {p.edited} edited by you, {p.unedited} untouched
              </li>
            ))}
            {conflict.moved.map((m) => (
              <li key={m.id}>
                You moved {m.title} from {formatDay(m.planned_date)} to {formatDay(m.date)}: it is
                kept, and its original day is not filled again.
              </li>
            ))}
            <li>The old version stays in your records.</li>
          </ul>
        </Disclosure>
      )}
    </div>
  );
}

// The plan as it would be saved: its sessions as cards (open one to read its steps), the
// days without swimming, and its limits. Nothing here is stored yet. It folds open when a
// preview arrives and folds away when it is saved or discarded.
export function PlanPreview({ maker }: { maker: Maker }) {
  const { busy } = maker;
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  // What was last previewed stays drawn while the region closes.
  const [last, setLast] = useState(maker.preview);
  if (maker.preview && maker.preview !== last) {
    setLast(maker.preview);
    setOpenIndex(null);
  }
  const [lastConflict, setLastConflict] = useState(maker.conflict);
  if (maker.conflict && maker.conflict !== lastConflict) setLastConflict(maker.conflict);
  const preview = maker.preview ?? last;
  const live = !!maker.preview;
  return (
    <Fold open={live} id="plan-preview" className="scroll-mt-24">
      {preview && (
        <div className="pt-5">
          <section className="aq-card-tint p-4 sm:p-5" aria-live="polite" aria-label="Plan preview">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="amber">Preview, not saved yet</Badge>
              <BasisBadge basis={preview.basis} />
            </div>
            <h2 className="mt-2 text-xl font-semibold text-slate-900">{planTitle(preview)}</h2>
            <p className="mt-1 max-w-3xl text-sm text-slate-700">{preview.summary}</p>
            {preview.explained && (
              <p className="mt-2 max-w-3xl text-sm text-slate-700">
                {preview.explained}{" "}
                <span className="text-xs text-slate-500">(Reworded by a language model.)</span>
              </p>
            )}

            <div className="mt-4 -mb-4 grid grid-flow-row-dense gap-x-3 md:grid-cols-2 xl:grid-cols-3">
              {preview.sessions.map((s, i) => (
                <SessionCard
                  key={s.date + s.title + i}
                  session={s}
                  readOnly
                  row
                  open={openIndex === i}
                  onOpenChange={(next) => setOpenIndex(next ? i : null)}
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

            <Fold open={!!maker.conflict}>
              {lastConflict && (
                <div className="pt-4">
                  <ConflictPanel maker={maker} conflict={lastConflict} />
                </div>
              )}
            </Fold>
            <Fold open={!maker.conflict}>
              <div className="flex flex-wrap gap-2 pt-4">
                <Button
                  onClick={() => maker.save()}
                  disabled={busy || !live || preview.sessions.length === 0}
                >
                  {busy ? "Saving…" : "Save to my calendar"}
                </Button>
                <Button variant="secondary" onClick={maker.discard} disabled={busy || !live}>
                  Discard
                </Button>
              </div>
            </Fold>
          </section>
        </div>
      )}
    </Fold>
  );
}
