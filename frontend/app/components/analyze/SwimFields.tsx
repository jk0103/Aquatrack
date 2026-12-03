"use client";

import { useState, type ReactNode } from "react";

import { PURPOSE_LABEL, SWIM_DISTANCES } from "@/app/lib/swimLog";
import { STROKES } from "@/app/lib/videos";

// The completed swim, as both ways of adding a swim ask for it (Phase 10G): its distance (a
// common one or a custom number of meters) and its time. Both are required; nothing is taken
// from a video. Uncontrolled inputs named "swim_distance" and "swim_time", read with FormData.

export const inputClass =
  "block min-h-11 w-full rounded-xl border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-900 placeholder:text-slate-500 focus:border-sky-600 focus:outline-none focus:ring-4 focus:ring-sky-600/15";
export const labelClass = "block text-xs font-medium text-slate-600";

export function SwimFields({ note }: { note?: string }) {
  const [choice, setChoice] = useState<string>("50");
  const custom = choice === "custom";
  return (
    <div className="space-y-3" data-swim-fields>
      <fieldset>
        <legend className={`${labelClass} mb-1.5`}>
          Swim distance <span className="text-red-700">*</span>
        </legend>
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Swim distance">
          {[...SWIM_DISTANCES.map(String), "custom"].map((d) => {
            const on = choice === d;
            return (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setChoice(d)}
                className={`min-h-10 rounded-full px-3.5 text-sm font-medium ring-1 transition focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none ${
                  on
                    ? "bg-sky-700 text-white ring-sky-700"
                    : "bg-white text-slate-700 ring-slate-200 hover:ring-sky-300 dark:bg-white/10 dark:text-[#e2e8f0] dark:ring-white/15"
                }`}
              >
                {d === "custom" ? "Other" : `${d} m`}
              </button>
            );
          })}
        </div>
        {custom ? (
          <div className="mt-2 flex items-center gap-2">
            <input
              name="swim_distance"
              inputMode="decimal"
              autoComplete="off"
              placeholder="e.g. 150"
              aria-label="Swim distance in meters"
              className={`${inputClass} max-w-40`}
              autoFocus
            />
            <span className="text-sm text-slate-600">meters</span>
          </div>
        ) : (
          <input type="hidden" name="swim_distance" value={choice} />
        )}
      </fieldset>
      <div className="space-y-1">
        <label htmlFor="swim_time" className={labelClass}>
          Swim time <span className="text-red-700">*</span>
        </label>
        <input
          id="swim_time"
          name="swim_time"
          inputMode="decimal"
          autoComplete="off"
          placeholder="48.20 or 1:05.20"
          className={inputClass}
        />
        {note && <p className="text-xs text-slate-500">{note}</p>}
      </div>
    </div>
  );
}

// The stroke and the purpose, next to the distance and time (Phase 10J): with the swim distance
// they name the swim's Progress group. The purpose starts empty ("Select a purpose") and must be
// chosen: nothing is picked for the swimmer.
export function StrokePurposeFields({
  strokeName = "stroke",
  purposeName = "purpose",
  stroke = "Freestyle",
  purpose = "",
}: {
  strokeName?: string;
  purposeName?: string;
  stroke?: string;
  purpose?: string;
}) {
  return (
    <div className="grid grid-cols-2 gap-3" data-stroke-purpose>
      <div className="min-w-0 space-y-1">
        <label htmlFor={strokeName} className={labelClass}>
          Stroke <span className="text-red-700">*</span>
        </label>
        <select id={strokeName} name={strokeName} className={inputClass} defaultValue={stroke}>
          {STROKES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
      </div>
      <div className="min-w-0 space-y-1">
        <label htmlFor={purposeName} className={labelClass}>
          Purpose <span className="text-red-700">*</span>
        </label>
        <select
          id={purposeName}
          name={purposeName}
          className={inputClass}
          defaultValue={purpose}
          required
          aria-required="true"
        >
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
    </div>
  );
}

// Secondary fields, folded: the form stays two fields long unless the swimmer wants more.
export function MoreDetails({ children }: { children: ReactNode }) {
  return (
    <details className="group rounded-2xl bg-sky-50/60 ring-1 ring-sky-100 dark:bg-white/5 dark:ring-white/10" data-more-details>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-3.5 text-sm font-medium text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none dark:text-[#bae6fd] [&::-webkit-details-marker]:hidden">
        More details
        <span className="text-xs font-normal text-slate-500 group-open:hidden">
          optional
        </span>
        <svg viewBox="0 0 20 20" className="hidden h-4 w-4 group-open:block" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m5 12.5 5-5 5 5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <div className="grid grid-cols-2 gap-3 px-3.5 pt-1 pb-3.5">{children}</div>
    </details>
  );
}

export function StrokeCountField() {
  return (
    <div className="col-span-2 space-y-1">
      <label htmlFor="stroke_count" className={labelClass}>
        Total strokes
      </label>
      <input
        id="stroke_count"
        name="stroke_count"
        inputMode="numeric"
        autoComplete="off"
        placeholder="e.g. 42"
        className={inputClass}
      />
      <p className="text-xs text-slate-500">
        For the whole swim. Count every arm pull as one stroke (left and right each count).
      </p>
    </div>
  );
}
