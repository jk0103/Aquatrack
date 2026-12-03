"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { inputClass, labelClass } from "@/app/components/analyze/SwimFields";
import { FormError } from "@/app/components/fields";
import {
  checkSwim,
  dayLabels,
  formatTime,
  parseDistance,
  PURPOSE_LABEL,
  PURPOSE_REQUIRED,
  purposeOf,
  type IncompleteSwim,
} from "@/app/lib/swimLog";
import { editVideoSwim } from "@/app/lib/swimLogApi";

// Both Progress sections read the swims again when one is completed here.
export const SWIMS_CHANGED = "aq:swims-changed";

// Swims that are in no Progress group because their swim distance, stroke or purpose was never
// entered (Phase 10J; earlier uploads and logs). Each says what is missing; the swimmer adds it.
// A video's entries are changed through the backend, which checks the owner and changes only
// these; a logged swim is completed with its own Edit form. Nothing starts an analysis.
export function SwimsNeedingDetails({ swims }: { swims: IncompleteSwim[] }) {
  if (!swims.length) return null;
  return (
    <section
      id="swim-details"
      aria-label="Swims that need details"
      className="aq-card p-4 sm:p-6"
      data-incomplete-swims
    >
      <h2 className="text-base font-semibold text-slate-900">Swims that need details</h2>
      <p className="mt-0.5 text-sm text-slate-600">
        Progress groups swims by swim distance, stroke and purpose. These are missing one, so
        they are not in a group yet.
      </p>
      <ul className="mt-3 divide-y divide-slate-100">
        {swims.map((s) => (
          <SwimRow key={`${s.source}-${s.id}`} swim={s} />
        ))}
      </ul>
    </section>
  );
}

function SwimRow({ swim }: { swim: IncompleteSwim }) {
  const [open, setOpen] = useState(false);
  const title = [dayLabels([swim.date])[0], swim.source === "video" ? swim.label || "Video" : "Logged swim"]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className="py-3" data-incomplete={swim.id}>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium text-slate-900">{title}</p>
          <p className="text-xs text-amber-800 dark:text-amber-300" data-missing>
            {swim.missing.join(" · ")}
          </p>
        </div>
        {swim.source === "log" ? (
          <Link
            href={`/history/swim/${swim.id}`}
            className="inline-flex min-h-10 items-center rounded-full px-3 text-sm font-semibold text-sky-700 hover:bg-sky-50"
          >
            Add details
          </Link>
        ) : (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="inline-flex min-h-10 items-center rounded-full px-3 text-sm font-semibold text-sky-700 hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
          >
            {open ? "Close" : "Add details"}
          </button>
        )}
      </div>
      {open && swim.source === "video" && <VideoDetailsForm swim={swim} onDone={() => setOpen(false)} />}
    </li>
  );
}

function VideoDetailsForm({ swim, onDone }: { swim: IncompleteSwim; onDone: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const id = (n: string) => `${n}-${swim.id}`;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const distanceText = String(form.get("distance") ?? "").trim();
    const timeText = String(form.get("time") ?? "").trim();
    const distance = parseDistance(distanceText);
    if (distance === null) return setError("Enter a distance from 10 m to 10,000 m.");
    if (timeText) {
      // optional here, but when given it must fit the distance, as on upload
      const check = checkSwim(distanceText, timeText);
      if (!check.ok) return setError(check.error);
    }
    const purpose = purposeOf(form.get("purpose"));
    if (!purpose) return setError(PURPOSE_REQUIRED);
    setError(null);
    setBusy(true);
    const res = await editVideoSwim(swim.id, {
      distance_m: distance,
      purpose,
      ...(timeText ? { time: timeText } : {}),
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onDone();
    window.dispatchEvent(new Event(SWIMS_CHANGED));
  }

  return (
    <form onSubmit={onSubmit} noValidate className="mt-3 grid grid-cols-2 gap-3 rounded-2xl bg-sky-50/60 p-3.5 ring-1 ring-sky-100 dark:bg-white/5 dark:ring-white/10" aria-label="Add swim details">
      <div className="min-w-0 space-y-1">
        <label htmlFor={id("distance")} className={labelClass}>
          Swim distance (m) <span className="text-red-700">*</span>
        </label>
        <input
          id={id("distance")}
          name="distance"
          inputMode="decimal"
          autoComplete="off"
          placeholder="e.g. 50"
          defaultValue={swim.distanceM ?? ""}
          className={inputClass}
        />
      </div>
      <div className="min-w-0 space-y-1">
        <label htmlFor={id("purpose")} className={labelClass}>
          Purpose <span className="text-red-700">*</span>
        </label>
        <select id={id("purpose")} name="purpose" required defaultValue={swim.purpose || ""} className={inputClass}>
          <option value="" disabled>
            Select a purpose
          </option>
          {Object.entries(PURPOSE_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <div className="col-span-2 space-y-1">
        <label htmlFor={id("time")} className={labelClass}>
          Swim time (optional)
        </label>
        <input
          id={id("time")}
          name="time"
          inputMode="decimal"
          autoComplete="off"
          placeholder="48.20 or 1:05.20"
          defaultValue={swim.timeS !== null ? formatTime(swim.timeS).replace(/ s$/, "") : ""}
          className={inputClass}
        />
        <p className="text-xs text-slate-500">
          The whole swim the clip comes from, not the clip&apos;s length. Needed only for pace.
        </p>
      </div>
      <div className="col-span-2">
        <FormError message={error} />
      </div>
      <div className="col-span-2 flex flex-wrap items-center gap-3">
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-11 items-center rounded-full bg-sky-700 px-5 text-sm font-semibold text-white hover:bg-sky-800 focus-visible:ring-4 focus-visible:ring-sky-600/30 focus-visible:outline-none disabled:opacity-60"
        >
          {busy ? "Saving…" : "Save details"}
        </button>
        <span className="text-xs text-slate-500">Only these details change. The analysis stays as it is.</span>
      </div>
    </form>
  );
}
