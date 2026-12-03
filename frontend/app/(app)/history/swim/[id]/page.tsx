"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";

import { inputClass, labelClass } from "@/app/components/analyze/SwimFields";
import { useUser } from "@/app/components/AppShell";
import { FormError } from "@/app/components/fields";
import { ButtonLink, LoadingState } from "@/app/components/ui";
import {
  checkSwim,
  distancePerStroke,
  formatDistance,
  formatPace,
  formatTime,
  PURPOSE_LABEL,
  PURPOSE_REQUIRED,
  purposeOf,
  type SwimLog,
} from "@/app/lib/swimLog";
import { deleteSwim, editSwim, getSwim } from "@/app/lib/swimLogApi";
import { POOL_LENGTHS, STROKES } from "@/app/lib/videos";

// One swim logged without a video (Phase 10G): the swim itself, and editing or deleting it.
// There is no video, so there is no player, no frames and no coaching here, and nothing
// says there should be.
export default function SwimRecordPage() {
  const { id } = useParams<{ id: string }>();
  const user = useUser();
  const router = useRouter();
  // undefined while loading, null when there is no such record (or it is someone else's)
  const [log, setLog] = useState<SwimLog | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  const uid = user?.uid;
  useEffect(() => {
    if (!uid || !id) return;
    let live = true;
    getSwim(id).then((res) => {
      if (!live) return;
      if (res.ok) setLog(res.data);
      else if (res.status === 404) setLog(null);
      else setError(res.error);
    });
    return () => {
      live = false;
    };
  }, [uid, id]);

  const back = (
    <nav className="mb-4 text-sm">
      <Link href="/history" className="text-sky-700 hover:text-sky-900">
        History
      </Link>
      <span className="mx-2 text-slate-500">/</span>
      <span className="text-slate-500">Swim record</span>
    </nav>
  );

  if (log === null)
    return (
      <div className="mx-auto max-w-lg py-10 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Swim not found</h1>
        <p className="mt-2 text-slate-600">It may have been deleted, or it belongs to another account.</p>
        <div className="mt-6 flex justify-center">
          <ButtonLink href="/history">Back to history</ButtonLink>
        </div>
      </div>
    );
  if (log === undefined)
    return (
      <>
        {back}
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            Couldn&apos;t load this swim. {error}
          </p>
        ) : (
          <LoadingState label="Loading your swim…" />
        )}
      </>
    );

  async function remove() {
    setBusy(true);
    const res = await deleteSwim(log!.id);
    if (res.ok) return router.replace("/history");
    setBusy(false);
    setError(res.error);
  }

  const date = new Date(`${log.date}T00:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const dps = distancePerStroke(log.distanceM, log.strokeCount);
  const details: [string, string][] = [
    ["Stroke", log.stroke],
    ["Purpose", log.purpose ? PURPOSE_LABEL[log.purpose] : "Purpose not specified: add it with Edit"],
    ["Pool length", log.poolLength],
    ["Strokes", log.strokeCount ? `${log.strokeCount} (each arm pull)` : ""],
    ["Distance per stroke", dps !== null ? `${dps.toFixed(2)} m` : ""],
  ].filter((r): r is [string, string] => Boolean(r[1]));

  return (
    <div className="aq-stagger mx-auto max-w-2xl">
      {back}
      <section className="aq-card aq-azure overflow-hidden p-5 sm:p-7" aria-label="Swim record" data-swim-record>
        <p className="text-xs font-medium text-sky-800 dark:text-[#bae6fd]">Swim Record · No Video</p>
        <h1 className="mt-1 text-sm text-slate-600">{date}</h1>
        <div className="mt-4 flex flex-wrap items-end gap-x-10 gap-y-4">
          <Big label="Distance" value={formatDistance(log.distanceM)} />
          <Big label="Time" value={formatTime(log.timeS)} />
          <Big label="Pace" value={formatPace(log.pace)} unit="/ 100m" />
        </div>
        {details.length > 0 && (
          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-sky-100 pt-4 sm:grid-cols-3">
            {details.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-xs text-slate-500">{k}</dt>
                <dd className="mt-0.5 text-sm font-medium text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
        )}
        {log.notes && (
          <blockquote className="mt-4 rounded-xl bg-white/70 px-4 py-3 text-sm text-slate-700 dark:bg-white/5">
            “{log.notes}”
          </blockquote>
        )}
      </section>

      {editing ? (
        <EditSwim
          log={log}
          onCancel={() => setEditing(false)}
          onSaved={(next) => {
            setLog(next);
            setEditing(false);
          }}
        />
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="min-h-11 rounded-full bg-sky-700 px-5 text-sm font-semibold text-white hover:bg-sky-800 focus-visible:ring-4 focus-visible:ring-sky-600/30 focus-visible:outline-none"
          >
            Edit
          </button>
          <Link href="/progress" className="inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-sky-700 hover:bg-sky-50">
            See Progress
          </Link>
          <span className="flex-1" />
          {confirming ? (
            <span className="flex flex-wrap items-center gap-2" role="group" aria-label="Confirm deletion">
              <span className="text-sm text-slate-600">Delete this swim? This can&apos;t be undone.</span>
              <button
                type="button"
                onClick={remove}
                disabled={busy}
                className="min-h-10 rounded-full bg-red-700 px-4 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
              >
                {busy ? "Deleting…" : "Yes, delete"}
              </button>
              <button type="button" onClick={() => setConfirming(false)} className="min-h-10 rounded-full px-3 text-sm font-medium text-slate-600 hover:text-slate-900">
                Keep it
              </button>
            </span>
          ) : (
            <button type="button" onClick={() => setConfirming(true)} className="min-h-10 rounded-full px-3 text-sm font-medium text-slate-600 hover:text-red-700">
              Delete…
            </button>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

function Big({ label, value, unit }: { label: string; value: string; unit?: string }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-0.5 font-[family-name:var(--font-display)] text-4xl leading-none font-semibold text-slate-900 tabular-nums">
        {value}
        {unit && <span className="ml-1 text-base font-medium text-slate-500">{unit}</span>}
      </p>
    </div>
  );
}

function EditSwim({
  log,
  onCancel,
  onSaved,
}: {
  log: SwimLog;
  onCancel: () => void;
  onSaved: (log: SwimLog) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const swim = checkSwim(String(form.get("e_distance")), String(form.get("e_time")), String(form.get("e_strokes") ?? ""));
    if (!swim.ok) return setError(swim.error);
    // Phase 10J: an edit needs the stroke and purpose too (an earlier swim may lack the
    // purpose: choosing it here places the swim in its Progress group).
    const purpose = purposeOf(form.get("e_purpose"));
    if (!purpose) return setError(PURPOSE_REQUIRED);
    setBusy(true);
    const res = await editSwim(log.id, {
      distance_m: swim.value.distanceM,
      time: String(form.get("e_time")).trim(),
      date: String(form.get("e_date") || "") || undefined,
      stroke: String(form.get("e_stroke") || ""),
      purpose,
      pool_length: String(form.get("e_pool") || "") || undefined,
      stroke_count: swim.value.strokeCount,
      notes: String(form.get("e_notes") || "").trim() || undefined,
    });
    setBusy(false);
    if (!res.ok) return setError(res.error);
    onSaved(res.data);
  }
  const field = (name: string, label: string, input: React.ReactNode, wide = false) => (
    <div className={`min-w-0 space-y-1 ${wide ? "col-span-2" : ""}`}>
      <label htmlFor={name} className={labelClass}>
        {label}
      </label>
      {input}
    </div>
  );
  return (
    <form onSubmit={onSubmit} noValidate className="aq-card mt-4 grid grid-cols-2 gap-3 p-4 sm:p-5" aria-label="Edit swim">
      {field("e_distance", "Distance (m)", <input id="e_distance" name="e_distance" inputMode="decimal" defaultValue={String(log.distanceM)} className={inputClass} />)}
      {field("e_time", "Time", <input id="e_time" name="e_time" inputMode="decimal" defaultValue={formatTime(log.timeS).replace(/ s$/, "")} className={inputClass} />)}
      {field("e_date", "Date", <input id="e_date" name="e_date" type="date" defaultValue={log.date} className={inputClass} />)}
      {field(
        "e_stroke",
        "Stroke",
        <select id="e_stroke" name="e_stroke" defaultValue={log.stroke || "Freestyle"} className={inputClass}>
          {STROKES.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>,
      )}
      {field(
        "e_purpose",
        "Purpose",
        <select id="e_purpose" name="e_purpose" defaultValue={log.purpose || ""} required className={inputClass}>
          <option value="" disabled>
            Select a purpose
          </option>
          {Object.entries(PURPOSE_LABEL).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>,
      )}
      {field(
        "e_pool",
        "Pool length",
        <select id="e_pool" name="e_pool" defaultValue={log.poolLength} className={inputClass}>
          <option value="">Not specified</option>
          {POOL_LENGTHS.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>,
      )}
      {field("e_strokes", "Total strokes (each arm pull)", <input id="e_strokes" name="e_strokes" inputMode="numeric" defaultValue={log.strokeCount ?? ""} className={inputClass} />, true)}
      {field("e_notes", "Notes", <textarea id="e_notes" name="e_notes" rows={2} maxLength={500} defaultValue={log.notes} className={`${inputClass} resize-y`} />, true)}
      <div className="col-span-2">
        <FormError message={error} />
      </div>
      <div className="col-span-2 flex gap-2">
        <button type="submit" disabled={busy} className="min-h-11 rounded-full bg-sky-700 px-5 text-sm font-semibold text-white hover:bg-sky-800 disabled:opacity-60">
          {busy ? "Saving…" : "Save changes"}
        </button>
        <button type="button" onClick={onCancel} className="min-h-11 rounded-full px-4 text-sm font-medium text-slate-600 hover:text-slate-900">
          Cancel
        </button>
      </div>
    </form>
  );
}
