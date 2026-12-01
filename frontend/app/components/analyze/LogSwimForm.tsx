"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import {
  inputClass,
  labelClass,
  MoreDetails,
  StrokeCountField,
  SwimFields,
} from "@/app/components/analyze/SwimFields";
import { FormError } from "@/app/components/fields";
import { ButtonLink } from "@/app/components/ui";
import {
  checkSwim,
  formatDistance,
  formatPace,
  formatTime,
  PURPOSE_LABEL,
  type SwimLog,
} from "@/app/lib/swimLog";
import { logSwim } from "@/app/lib/swimLogApi";
import { POOL_LENGTHS, STROKES } from "@/app/lib/videos";

// "Log swim" (Phase 10G): a completed swim without a video. Distance and time are all that is
// needed; the rest is folded under "More details". Saving writes one record through the
// backend: no upload, no analysis, no AI.
export function LogSwimForm({ today }: { today: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<SwimLog | null>(null);
  const [formKey, setFormKey] = useState(0);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const swim = checkSwim(
      String(form.get("swim_distance") ?? ""),
      String(form.get("swim_time") ?? ""),
      String(form.get("stroke_count") ?? ""),
    );
    if (!swim.ok) return setError(swim.error);
    const date = String(form.get("log_date") ?? "");
    if (date && today && date > today) return setError("The swim date can't be in the future.");
    setError(null);
    setBusy(true);
    const res = await logSwim({
      distance_m: swim.value.distanceM,
      time: String(form.get("swim_time")).trim(),
      date: date || undefined,
      stroke: String(form.get("log_stroke") ?? "") || undefined,
      purpose: String(form.get("log_purpose") ?? "") || undefined,
      pool_length: String(form.get("log_pool") ?? "") || undefined,
      stroke_count: swim.value.strokeCount,
      notes: String(form.get("log_notes") ?? "").trim() || undefined,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    setSaved(res.data);
  }

  if (saved)
    return (
      <div className="aq-card aq-sky aq-enter flex max-w-xl flex-col items-center px-6 py-9 text-center" role="status" data-swim-saved>
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-sky-100 text-sky-700">
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m5 12.5 4.5 4.5L19 7.5" />
          </svg>
        </span>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-900">Swim saved</h2>
        <p className="mt-3 font-[family-name:var(--font-display)] text-3xl font-semibold text-slate-900 tabular-nums">
          {formatDistance(saved.distanceM)} · {formatTime(saved.timeS)}
        </p>
        <p className="mt-1 text-sm text-slate-600 tabular-nums" data-saved-pace>
          Pace {formatPace(saved.pace)} / 100m
        </p>
        <p className="mt-3 text-xs text-slate-500">In your History and Progress. No video, so no analysis.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <ButtonLink href={`/history/swim/${saved.id}`}>View the record</ButtonLink>
          <Link href="/progress" className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-sky-700 hover:bg-sky-50">
            See Progress
          </Link>
          <button
            type="button"
            onClick={() => {
              setSaved(null);
              setFormKey((k) => k + 1);
            }}
            className="min-h-11 rounded-full px-4 text-sm font-medium text-slate-600 hover:text-slate-900"
          >
            Log another
          </button>
        </div>
      </div>
    );

  return (
    <form key={formKey} onSubmit={onSubmit} noValidate className="aq-card max-w-xl space-y-4 p-4 sm:p-6" data-log-form>
      <div>
        <h2 className="text-lg font-semibold text-slate-900">Log a swim</h2>
        <p className="mt-0.5 text-sm text-slate-600">Your distance and time. No video needed.</p>
      </div>
      <SwimFields />
      <MoreDetails>
        <div className="min-w-0 space-y-1">
          <label htmlFor="log_date" className={labelClass}>
            Date
          </label>
          <input id="log_date" name="log_date" type="date" key={today} defaultValue={today} max={today || undefined} className={inputClass} />
        </div>
        <div className="space-y-1">
          <label htmlFor="log_stroke" className={labelClass}>
            Stroke
          </label>
          <select id="log_stroke" name="log_stroke" className={inputClass} defaultValue="Freestyle">
            <option value="">Not specified</option>
            {STROKES.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="log_purpose" className={labelClass}>
            Purpose
          </label>
          <select id="log_purpose" name="log_purpose" className={inputClass} defaultValue="">
            <option value="">Not specified</option>
            {Object.entries(PURPOSE_LABEL).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="log_pool" className={labelClass}>
            Pool length
          </label>
          <select id="log_pool" name="log_pool" className={inputClass} defaultValue="">
            <option value="">Not specified</option>
            {POOL_LENGTHS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </div>
        <StrokeCountField />
        <div className="col-span-2 space-y-1">
          <label htmlFor="log_notes" className={labelClass}>
            Notes
          </label>
          <textarea id="log_notes" name="log_notes" rows={2} maxLength={500} placeholder="How did it feel?" className={`${inputClass} resize-y`} />
        </div>
      </MoreDetails>
      <FormError message={error} />
      <button
        type="submit"
        disabled={busy}
        className="flex min-h-12 w-full items-center justify-center rounded-full bg-sky-700 px-5 font-semibold text-white shadow-sm transition hover:bg-sky-800 focus-visible:ring-4 focus-visible:ring-sky-600/30 focus-visible:outline-none disabled:opacity-60"
      >
        {busy ? "Saving…" : "Save swim"}
      </button>
    </form>
  );
}
