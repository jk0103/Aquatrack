"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";

import { Disclosure } from "@/app/components/kit";
import { Chevron, Fold } from "@/app/components/training/Fold";
import { SessionEditor } from "@/app/components/training/SessionEditor";
import {
  ActivityArt,
  BasisBadge,
  basisShort,
  categoryLabel,
  categoryLook,
  CategoryChip,
  CheckIcon,
  Chip,
  DotsIcon,
  evidenceShort,
  IntensityMark,
  linkClass,
  SessionShape,
} from "@/app/components/training/visuals";
import { Badge, Button } from "@/app/components/ui";
import {
  formatDay,
  isConflict,
  localIso,
  sourceLabel,
  statusLabel,
  statusTone,
  toDraftItems,
  type Activity,
  type PlanItem,
  type TrainingSession,
} from "@/app/lib/training";
import {
  completeSession,
  deleteSession,
  updateSession,
} from "@/app/lib/trainingApi";

type Video = { id: string; file_name: string; recorded_at: string };

const field =
  "mt-1 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-surface px-3 py-2 text-sm text-slate-900";

// The activity a session is mostly about: its longest one that is not a warm-up or cool-down.
function mainCategory(items: PlanItem[]): string {
  const main = items.filter((i) => i.category !== "warm_up" && i.category !== "cool_down");
  const longest = main.reduce<PlanItem | undefined>(
    (best, i) => (!best || i.minutes > best.minutes ? i : best),
    undefined,
  );
  return (longest ?? items[0])?.category ?? "";
}

// One step of a session. Recommended, changed and added activities are never shown alike,
// and what the swimmer typed in is never called a recommendation.
function Step({
  item,
  index,
  last,
  showDone,
}: {
  item: PlanItem;
  index: number;
  last: boolean;
  showDone: boolean;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const more = item.instructions.length > 0 || item.rest || item.equipment.length > 0;
  const evidence = item.activity_id ? evidenceShort(item.evidence_class) : "";
  return (
    <li className="relative flex gap-3 pb-3 last:pb-0">
      {!last && (
        <span aria-hidden="true" className="absolute top-8 bottom-0 left-[13px] w-px bg-slate-200" />
      )}
      <span
        className={`relative z-[1] flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
          showDone && item.done
            ? "bg-sky-700 text-white"
            : `ring-1 ring-inset ${categoryLook(item.category).dot}`
        }`}
      >
        {showDone ? item.done ? <CheckIcon className="h-3.5 w-3.5" /> : "–" : index + 1}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <p className="text-sm font-semibold text-slate-900">
            {item.name}
            {showDone && <span className="sr-only">{item.done ? " (done)" : " (not done)"}</span>}
          </p>
          {item.source !== "recommended" && <Badge tone="slate">{sourceLabel(item.source)}</Badge>}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Chip>{item.minutes} min</Chip>
          {item.sets && <Chip>{item.sets}</Chip>}
          <IntensityMark value={item.intensity} />
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
          {item.category && <span>{categoryLabel(item.category)}</span>}
          {item.category && evidence && <span aria-hidden="true">·</span>}
          {evidence && <span>{evidence}</span>}
        </div>
        {more && (
          <>
            <button
              type="button"
              onClick={() => setOpen(!open)}
              aria-expanded={open}
              aria-controls={id}
              className="mt-1 -ml-1 inline-flex min-h-10 items-center rounded-lg px-1 text-xs font-semibold text-sky-700 hover:text-sky-900 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
            >
              {open ? "Hide how" : "How to do it"}
            </button>
            <div id={id} className="aq-fold" data-open={open} inert={!open}>
              <div>
                <ol className="space-y-1.5 pb-1 text-sm text-slate-700">
                  {item.instructions.map((text, i) => (
                    <li key={text} className="flex gap-2">
                      <span className="w-4 shrink-0 text-right text-xs leading-5 font-semibold text-slate-400 tabular-nums">
                        {i + 1}
                      </span>
                      <span>{text}</span>
                    </li>
                  ))}
                </ol>
                {(item.rest || item.equipment.length > 0) && (
                  <p className="mt-1 text-xs text-slate-500">
                    {item.rest && <>Rest: {item.rest} </>}
                    {item.equipment.length > 0 && (
                      <>Needs: {item.equipment.map((e) => e.replace("_", " ")).join(", ")}</>
                    )}
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </li>
  );
}

// The secondary things a swimmer can do to a session, behind one button. The menu fades in
// and out; while it is closed it is hidden from everything.
function MoreMenu({
  items,
  disabled,
}: {
  items: { label: string; onSelect: () => void }[];
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  return (
    <div ref={box} className="relative ml-auto">
      <button
        type="button"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
        className="flex h-[42px] w-[42px] items-center justify-center rounded-lg border border-slate-300 bg-surface text-slate-600 transition hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none disabled:opacity-60"
      >
        <DotsIcon />
      </button>
      <div
        role="menu"
        className={`absolute right-0 bottom-full z-20 mb-1.5 min-w-44 origin-bottom-right rounded-xl border border-slate-200 bg-surface p-1 shadow-xl transition-[opacity,scale,translate,visibility] duration-150 ease-out motion-reduce:transition-none ${
          open ? "visible scale-100 opacity-100" : "invisible translate-y-1 scale-95 opacity-0"
        }`}
      >
        {items.map((item) => (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              item.onSelect();
            }}
            className={`flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm font-medium hover:bg-slate-100 focus-visible:bg-slate-100 focus-visible:outline-none ${
              item.label.startsWith("Delete") ? "text-red-700" : "text-slate-700"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// A session as a card: closed, it is the day, the kind of practice, the time and its steps
// as chips; opened, the steps in order and everything the swimmer can do to it. It opens and
// closes at the same pace. In a grid of cards (`row`) the card keeps its place and the
// opened part takes the full width under its row, so no card moves sideways; on its own it
// opens in place. A preview session (`readOnly`) has nothing stored yet
// and so no status and no actions. `onChanged` reloads the page's data after any change;
// nothing here changes a session by itself.
export function SessionCard({
  session,
  library = [],
  videos = [],
  onChanged,
  open: controlled,
  onOpenChange,
  defaultOpen = false,
  readOnly = false,
  row = false,
  className = "",
}: {
  session: TrainingSession;
  library?: Activity[];
  videos?: Video[];
  onChanged?: () => void;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  defaultOpen?: boolean;
  readOnly?: boolean;
  row?: boolean;
  className?: string;
}) {
  const id = useId();
  const [own, setOwn] = useState(defaultOpen);
  const open = controlled ?? own;
  const [mode, setMode] = useState<"view" | "edit" | "complete" | "delete">("view");
  const setOpen = (next: boolean) => {
    setOwn(next);
    if (!next) setMode("view");
    onOpenChange?.(next);
  };
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number[]>(session.items.map((_, i) => i));
  const [note, setNote] = useState("");
  const [on, setOn] = useState(localIso(new Date()));
  const [video, setVideo] = useState("");

  async function run(
    call: () => Promise<{ ok: boolean; error?: string; status?: number }>,
  ) {
    setBusy(true);
    setError(null);
    const res = await call();
    setBusy(false);
    if (res.ok) {
      setMode("view");
      onChanged?.();
    } else {
      setError(res.error ?? "That did not work.");
      // Changed in another tab or on another device: show what is stored now.
      if (isConflict(res.status ?? 0)) onChanged?.();
    }
  }
  const setStatus = (status: "planned" | "skipped" | "canceled") =>
    run(() => updateSession(session.id, session.revision, { status }));

  const completed = session.status === "completed";
  const planned = session.status === "planned";
  const canceled = session.status === "canceled";
  const doneCount = session.items.filter((i) => i.done).length;
  const quiet = canceled || session.status === "skipped";
  const main = mainCategory(session.items);
  const steps = session.items.length;

  return (
    <article
      aria-labelledby={id}
      data-status={readOnly ? undefined : session.status}
      data-date={session.date}
      data-session={session.id || undefined}
      className={row ? "contents" : `aq-card @container ${open ? "" : "aq-lift"} ${className}`}
    >
      <div
        id={session.id ? `session-${session.id}` : undefined}
        className={`relative scroll-mt-24 ${
          row
            ? `aq-card mb-4 ${open ? "outline-2 -outline-offset-1 outline-sky-500/70" : "aq-lift"} ${className}`
            : ""
        }`}
      >
        <div className={`transition-opacity duration-200 ${quiet && !open ? "opacity-70" : ""}`}>
        <div className="flex gap-3 p-4 sm:gap-4 sm:p-5">
          <span className="relative shrink-0 self-start">
            <ActivityArt category={main} className="h-12 w-16 sm:h-14 sm:w-20" />
            {completed && (
              <span
                aria-hidden="true"
                className="absolute -right-1.5 -bottom-1.5 flex h-5.5 w-5.5 items-center justify-center rounded-full bg-sky-700 text-white ring-2 ring-surface"
              >
                <CheckIcon className="h-3 w-3" />
              </span>
            )}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500">
              {formatDay(session.date)}
              {session.time ? ` · ${session.time}` : ""}
            </p>
            <h3 id={id} className="text-base leading-snug font-semibold text-slate-900">
              <button
                type="button"
                onClick={() => setOpen(!open)}
                aria-expanded={open}
                className={`rounded text-left after:absolute after:inset-0 after:rounded-[1.25rem] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-sky-600 ${
                  canceled ? "line-through decoration-slate-400" : ""
                }`}
              >
                {session.title}
              </button>
            </h3>
            <p className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm text-slate-600">
              <span className="font-medium text-slate-800 tabular-nums">{session.minutes} min</span>
              {session.distance_m ? (
                <span className="tabular-nums">about {session.distance_m.toLocaleString("en-US")} m</span>
              ) : null}
              <IntensityMark value={session.intensity} />
            </p>
          </div>
          <Chevron open={open} />
        </div>
        <div data-badges className="-mt-1.5 flex flex-wrap items-center gap-1.5 px-4 pb-4 sm:-mt-2 sm:px-5">
          {!readOnly && <Badge tone={statusTone(session.status)}>{statusLabel(session.status)}</Badge>}
          <BasisBadge basis={session.basis} />
          {session.edited && session.origin === "generated" && (
            <Badge tone="slate">Edited by you</Badge>
          )}
        </div>
        {steps > 0 && (
          <Fold open={row || !open} className="pointer-events-none">
            <div className="-mt-1 px-4 pb-4 sm:px-5 sm:pb-5">
              <SessionShape items={session.items} showDone={completed} />
              <p className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-slate-500">
                <CategoryChip category={main} />
                <span className="tabular-nums">
                  {completed ? `${doneCount} of ${steps} done` : `${steps} ${steps === 1 ? "step" : "steps"}`}
                </span>
              </p>
            </div>
          </Fold>
        )}
        </div>
      </div>

      <Fold open={open} className={row ? "col-span-full" : ""}>
        <div className={row ? "pb-4" : ""}>
        <div
          className={
            row
              ? "aq-card @container px-4 pt-4 pb-4 sm:px-5 sm:pb-5"
              : "border-t border-slate-200/80 px-4 pt-4 pb-4 sm:px-5 sm:pb-5"
          }
        >
          <p className="text-sm text-slate-600">{basisShort(session.basis)}</p>
          {session.planned_date && session.planned_date !== session.date && (
            <p className="mt-1 text-xs text-slate-500">
              Moved by you from {formatDay(session.planned_date)}. A new plan will not refill
              that day.
            </p>
          )}

          <Fold open={mode === "edit"}>
            <div className="pt-4">
              <SessionEditor
                key={session.revision}
                initial={{
                  date: session.date,
                  time: session.time,
                  title: session.title,
                  items: toDraftItems(session.items),
                }}
                library={library}
                submitLabel="Save changes"
                onCancel={() => setMode("view")}
                onSubmit={async (draft) => {
                  const res = await updateSession(session.id, session.revision, draft);
                  if (!res.ok) {
                    if (isConflict(res.status)) {
                      setMode("view");
                      setError(res.error);
                      onChanged?.();
                      return null;
                    }
                    return res.error;
                  }
                  setMode("view");
                  onChanged?.();
                  return null;
                }}
              />
            </div>
          </Fold>
          <Fold open={mode !== "edit"}>
            <div className="grid gap-x-8 gap-y-4 pt-4 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              <ol aria-label="Steps">
                {session.items.map((item, i) => (
                  <Step
                    key={`${item.activity_id}-${item.name}-${i}`}
                    item={item}
                    index={i}
                    last={i === session.items.length - 1}
                    showDone={completed}
                  />
                ))}
              </ol>

              <div className="space-y-2.5">
                {completed && session.completion && (
                  <div className="rounded-xl bg-sky-50 px-3.5 py-3 text-sm text-slate-700">
                    <p>You marked this completed on {formatDay(session.completion.completed_on)}.</p>
                    {session.completion.note && (
                      <p className="mt-1">
                        <span className="font-medium">Your note:</span> {session.completion.note}
                      </p>
                    )}
                    {session.linked_video_id && (
                      <Link href={`/history/${session.linked_video_id}`} className={`mt-1 inline-block ${linkClass}`}>
                        Linked video
                      </Link>
                    )}
                    {session.linked_video_removed && (
                      <p className="mt-1 text-xs text-slate-500">
                        The video linked to this session has been deleted.
                      </p>
                    )}
                  </div>
                )}
                {(session.objective || session.explained) && (
                  <Disclosure title="What this session is for" className="rounded-xl bg-slate-50">
                    {session.objective && <p>{session.objective}</p>}
                    {session.explained && (
                      <p className="mt-2">
                        {session.explained}{" "}
                        <span className="text-xs text-slate-500">(Reworded by a language model.)</span>
                      </p>
                    )}
                  </Disclosure>
                )}
                {session.checkpoint && (
                  <Disclosure title={session.checkpoint.title} className="rounded-xl bg-slate-50">
                    <p>{session.checkpoint.what_to_film}</p>
                    {session.checkpoint.note && (
                      <p className="mt-1 text-xs text-slate-500">{session.checkpoint.note}</p>
                    )}
                    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                      <Link href="/analyze" className={linkClass}>
                        Upload a clip
                      </Link>
                      {session.checkpoint.source_video_id && (
                        <Link href={`/history/${session.checkpoint.source_video_id}`} className={linkClass}>
                          See the analysis it comes from
                        </Link>
                      )}
                    </p>
                  </Disclosure>
                )}
                {(session.safety.length > 0 || session.rest_guidance) && (
                  <Disclosure title="Safety and rest" className="rounded-xl bg-slate-50">
                    <ul className="list-disc space-y-1 pl-5">
                      {session.rest_guidance && <li>{session.rest_guidance}</li>}
                      {session.safety.map((text) => (
                        <li key={text}>{text}</li>
                      ))}
                    </ul>
                  </Disclosure>
                )}
              </div>
            </div>
          </Fold>

          <Fold open={mode === "complete"}>
            <form
              className="mt-4 space-y-3 rounded-xl bg-slate-50 p-3.5"
              onSubmit={(e) => {
                e.preventDefault();
                run(() =>
                  completeSession(session.id, {
                    revision: session.revision,
                    completed_on: on,
                    done,
                    note,
                    video_id: video,
                  }),
                );
              }}
            >
              <fieldset>
                <legend className="text-sm font-medium text-slate-700">What did you do?</legend>
                <ul className="mt-1">
                  {session.items.map((item, i) => (
                    <li key={`${item.name}-${i}`}>
                      <label className="flex min-h-10 items-center gap-2.5 text-sm text-slate-700">
                        <input
                          type="checkbox"
                          className="h-4 w-4 rounded border-slate-300 text-sky-700"
                          checked={done.includes(i)}
                          onChange={(e) =>
                            setDone(e.target.checked ? [...done, i] : done.filter((x) => x !== i))
                          }
                        />
                        {item.name} ({item.minutes} min)
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
              <div className="grid gap-3 @md:grid-cols-2">
                <label className="block text-sm font-medium text-slate-700">
                  Date you swam
                  <input type="date" value={on} onChange={(e) => setOn(e.target.value)} className={field} />
                </label>
                {videos.length > 0 && (
                  <label className="block text-sm font-medium text-slate-700">
                    Link one of your videos <span className="font-normal text-slate-500">(optional)</span>
                    <select value={video} onChange={(e) => setVideo(e.target.value)} className={field}>
                      <option value="">No video</option>
                      {videos.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.file_name || "Video"} ({v.recorded_at.slice(0, 10)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <label className="block text-sm font-medium text-slate-700">
                Note <span className="font-normal text-slate-500">(optional, only you see it)</span>
                <textarea
                  value={note}
                  maxLength={300}
                  rows={2}
                  onChange={(e) => setNote(e.target.value)}
                  className={field}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={busy}>
                  {busy ? "Saving…" : "Save as completed"}
                </Button>
                <Button variant="secondary" onClick={() => setMode("view")} disabled={busy}>
                  Cancel
                </Button>
              </div>
            </form>
          </Fold>

          {error && (
            <p role="alert" className="mt-3 text-sm text-red-700">
              {error}
            </p>
          )}

          {!readOnly && (
            <Fold open={mode === "view"} spill>
              <div className="flex flex-wrap items-center gap-2 pt-4">
                {planned && <Button onClick={() => setMode("complete")}>Mark completed</Button>}
                {planned && (
                  <Button variant="secondary" onClick={() => setMode("edit")}>
                    Edit or reschedule
                  </Button>
                )}
                {!planned && session.status !== "replaced" && (
                  <Button variant="secondary" disabled={busy} onClick={() => setStatus("planned")}>
                    {completed ? "Undo completion" : "Plan it again"}
                  </Button>
                )}
                <MoreMenu
                  disabled={busy}
                  items={[
                    ...(planned
                      ? [
                          { label: "Skip", onSelect: () => setStatus("skipped") },
                          { label: "Cancel session", onSelect: () => setStatus("canceled") },
                        ]
                      : []),
                    { label: "Delete…", onSelect: () => setMode("delete") },
                  ]}
                />
              </div>
            </Fold>
          )}
          <Fold open={mode === "delete"}>
            <div
              className="mt-4 rounded-xl border border-slate-200 p-3.5"
              role="group"
              aria-label="Confirm deleting this session"
            >
              <p className="text-sm font-semibold text-slate-900">Delete this session?</p>
              <p className="mt-0.5 text-sm text-slate-600">
                Your videos and analyses are not affected.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => run(() => deleteSession(session.id, session.revision))}
                  className="rounded-lg bg-red-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
                >
                  {busy ? "Deleting…" : "Yes, delete the session"}
                </button>
                <Button variant="secondary" onClick={() => setMode("view")} disabled={busy}>
                  Keep it
                </Button>
              </div>
            </div>
          </Fold>
        </div>
        </div>
      </Fold>
    </article>
  );
}
