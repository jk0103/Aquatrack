"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { labelTone } from "@/app/components/ProblemFrameStage";
import { Badge } from "@/app/components/ui";
import { formatMeasure, type AdviceComparison } from "@/app/lib/advice";
import { formatClock, type ProblemFrame } from "@/app/lib/problemFrames";
import {
  LABEL_HELP,
  LABEL_TEXT,
  coachCopy,
  tabNames,
  type StageTopic,
} from "@/app/lib/stageTopics";

// The words of a result, around the visual stage:
//   ResultHeader  above it: which swim this is (stroke, distance, date, camera). It names
//                 the session and never changes with the topic. With nothing to coach it
//                 also says so, briefly.
//   CoachCard     below it: the chosen topic. Its title, kind of evidence and what to do,
//                 one observation, the drill, and Previous / Next to move between the
//                 topics.
//   CoachingPending  in the card's place while the coaching is still being written.
//   PlayFromFrame the heading of the original video: the one button that plays the
//                 swimmer's footage from the frame chosen on the stage.
// The card reads the same topic as the stage, so the frames and the words always belong
// together and nothing is said twice. Every sentence is the stored advice's or feedback's
// own (lib/stageTopics.ts, coachCopy); the kind of evidence stays on a label.

export function ResultHeader({
  title,
  meta,
  empty,
  onEvidence,
}: {
  title: string; // the swim: stroke and distance as stored
  meta: string; // date, camera
  // What to say when there is no topic at all; null when the card below speaks.
  empty: { title: string; lead: string; note: string } | null;
  // Opens what the coaching looked at (its observations and the reasons it gave), for a
  // result with nothing to work on; absent when there is nothing stored to show.
  onEvidence?: () => void;
}) {
  return (
    <header className="aq-enter mb-5">
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-4xl">
        {title}
      </h1>
      {meta && <p className="mt-1.5 text-sm text-slate-500">{meta}</p>}
      {empty && (
        <div className="mt-4">
          <h2 className="max-w-3xl text-lg font-semibold text-slate-900 sm:text-xl">
            {empty.title}
          </h2>
          <p className="mt-1 max-w-3xl text-base text-slate-700">{empty.lead}</p>
          {empty.note && <p className="mt-1.5 text-sm text-slate-500">{empty.note}</p>}
          {onEvidence && (
            <button
              type="button"
              onClick={onEvidence}
              className="mt-2 text-sm font-medium text-sky-700 underline-offset-2 hover:text-sky-900 hover:underline focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
            >
              See what the coaching looked at
            </button>
          )}
        </div>
      )}
    </header>
  );
}

export function CoachCard({
  topic,
  main,
  topics,
  onTopic,
  framesLoading = false,
  frame = 0,
  onFrame,
}: {
  topic: StageTopic;
  // The frame chosen on the stage, and how to choose another: the card's numbers point at
  // the frames that show them.
  frame?: number;
  onFrame?: (i: number) => void;
  framesLoading?: boolean; // the topic's frames are still being read: say nothing about them yet
  main: boolean; // the first topic: the main thing to work on
  // Every topic of this result, in order: the card is where the swimmer moves between
  // them, and the header and the stage follow.
  topics: StageTopic[];
  onTopic: (id: string) => void;
}) {
  const copy = coachCopy(topic);
  const [help, setHelp] = useState(false);
  const nav = useRef<HTMLElement>(null);
  // Where the buttons were on screen when one was pressed. Another topic's words can be
  // longer or shorter, above and inside this card; the page is moved by that difference
  // so the buttons stay under the finger, and never anywhere else.
  const pressedAt = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (pressedAt.current === null || !nav.current) return;
    const moved = nav.current.getBoundingClientRect().top - pressedAt.current;
    pressedAt.current = null;
    if (Math.abs(moved) > 1) window.scrollBy({ top: moved, behavior: "instant" });
  }, [topic.id]);

  const index = topics.findIndex((t) => t.id === topic.id);
  const count = topics.length;
  const several = count > 1 && index >= 0;
  const names = tabNames(topics);
  function go(step: -1 | 1) {
    const to = topics[index + step];
    if (!to) return;
    pressedAt.current = nav.current?.getBoundingClientRect().top ?? null;
    onTopic(to.id);
  }

  // A suggestion and an observation open with what was seen; a measured priority with
  // what was found.
  const ai = Boolean(topic.suggestion) || topic.kind === "noted";
  const rows = Boolean(copy.saw || copy.drill || copy.means || copy.comparison);
  const shownCycle = topic.frames[frame]?.cycleIndex ?? 0;
  // The frame that pictures a cycle's value: the last one of that cycle.
  const frameOfCycle = (cycle: number) =>
    topic.frames.reduce((found, f, i) => (f.cycleIndex === cycle ? i : found), -1);
  const note = !framesLoading && topic.frames.length === 0 && Boolean(topic.note);
  return (
    <section aria-label="About this focus" className="feedback-enter rounded-2xl glass p-4 sm:p-5">
      {several && (
        <nav
          ref={nav}
          aria-label="Focus points"
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") go(-1);
            if (e.key === "ArrowRight") go(1);
          }}
          className="mb-4 flex items-center justify-between gap-3 border-b border-slate-200/70 pb-4"
        >
          <StepButton
            dir={-1}
            to={topics[index - 1]}
            name={topics[index - 1] ? names[topics[index - 1].id] : ""}
            onGo={go}
          />
          <p className="text-sm font-semibold text-slate-700 tabular-nums" aria-live="polite">
            <span aria-hidden="true">{`${index + 1} / ${count}`}</span>
            <span className="sr-only">{`Focus ${index + 1} of ${count}`}</span>
          </p>
          <StepButton
            dir={1}
            to={topics[index + 1]}
            name={topics[index + 1] ? names[topics[index + 1].id] : ""}
            onGo={go}
          />
        </nav>
      )}
      <div key={topic.id} className="feedback-enter">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold tracking-wide text-sky-700 uppercase">
            {topic.kind === "noted"
              ? "Movement observation"
              : main
                ? "Main focus"
                : "Also worth trying"}
          </span>
          <button
            type="button"
            onClick={() => setHelp(!help)}
            aria-expanded={help}
            title={LABEL_HELP[topic.label]}
            className="rounded-full focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
          >
            <Badge tone={labelTone[topic.label]}>{LABEL_TEXT[topic.label]}</Badge>
          </button>
        </div>
        {help && (
          <p className="mt-1.5 text-xs text-slate-600" role="note">
            {LABEL_HELP[topic.label]}
          </p>
        )}
        <h2 className="mt-2 text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl">
          {topic.title}
        </h2>
        {!ai && <p className="mt-1.5 text-base text-slate-800">{copy.lead}</p>}
        {ai && copy.saw && <p className="mt-1.5 text-base text-slate-800">{copy.saw}</p>}
        {(rows || note || copy.more.length > 0) && (
          <div className="mt-4">
          {copy.comparison && (
            <Comparison
              c={copy.comparison}
              said={copy.saw}
              shownCycle={shownCycle}
              frameOfCycle={frameOfCycle}
              onFrame={onFrame}
            />
          )}
          <dl className="space-y-3 text-sm">
            {!ai && copy.saw && <Row label="What we saw">{copy.saw}</Row>}
            {copy.means && <Row label="What it may mean">{copy.means}</Row>}
            {copy.caveats.length > 0 && (
              <Row label="Keep in mind">{copy.caveats.join(" ")}</Row>
            )}
            {ai && !framesLoading && topic.frames.length > 0 && topic.shows && (
              <Row label="In the frames">{topic.shows}</Row>
            )}
            {copy.verdict && (
              <div className="rounded-xl bg-slate-100 px-3.5 py-3 dark:bg-white/10">
                <dt className="text-xs font-semibold tracking-wide text-slate-600 uppercase dark:text-[#cbd5e1]">
                  Recommendation
                </dt>
                <dd className="mt-0.5 text-base text-slate-900">{copy.verdict}</dd>
              </div>
            )}
            {ai && copy.lead && (
              <div className="rounded-xl bg-sky-50 px-3.5 py-3 dark:bg-sky-400/10">
                <dt className="text-xs font-semibold tracking-wide text-sky-800 uppercase dark:text-[#bae6fd]">
                  What to try
                </dt>
                <dd className="mt-0.5 text-base text-slate-900">{copy.lead}</dd>
              </div>
            )}
            {copy.drill && (
              <Row label="Drill">
                {copy.drill.name && (
                  <span className="font-medium text-slate-900">{copy.drill.name}. </span>
                )}
                {copy.drill.how}
              </Row>
            )}
          </dl>
          {note && <p className={`text-sm text-slate-600 ${rows ? "mt-3" : ""}`}>{topic.note}.</p>}
          {copy.more.length > 0 && (
            <details className={`text-sm ${rows || note ? "mt-4 border-t border-slate-200/70 pt-3" : ""}`}>
              <summary className="cursor-pointer font-medium text-sky-700 hover:text-sky-900">
                Why this {topic.kind === "ai" ? "suggestion" : topic.kind === "noted" ? "observation" : "focus"}
              </summary>
              <dl className="mt-3 space-y-3">
                {copy.more.map((m) => (
                  <Row key={m.label} label={m.label}>
                    {m.text}
                  </Row>
                ))}
              </dl>
            </details>
          )}
          </div>
        )}
      </div>
    </section>
  );
}

// The measured values behind a suggestion, as the backend stored them: each cycle's value,
// the typical one and, when one cycle differs from the rest, that one and by how much. A
// cycle that has a frame on the stage is a button that shows it, so the number and the
// picture are found together. Nothing is computed here.
function Comparison({
  c,
  said,
  shownCycle,
  frameOfCycle,
  onFrame,
}: {
  c: AdviceComparison;
  said: string; // the observation shown above this block
  shownCycle: number;
  frameOfCycle: (cycle: number) => number;
  onFrame?: (i: number) => void;
}) {
  const kind =
    c.kind === "elapsed" ? "time between the two moments, not a video time" : "as measured";
  const flagged = c.flaggedCycle !== null && c.flaggedValue !== null && c.difference !== null;
  // The stored sentence is left out when the observation above already gives both numbers
  // and the figures below repeat them: the same thing is not said three times.
  const repeated =
    flagged &&
    said.includes((c.flaggedValue as number).toFixed(2)) &&
    said.includes(c.typical.toFixed(2));
  return (
    <div
      aria-label="What was measured"
      className="mb-4 rounded-xl border border-slate-200/80 bg-white/60 p-3.5 dark:border-white/10 dark:bg-white/5"
    >
      <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
        {c.label} <span className="font-normal normal-case">({kind})</span>
      </p>
      {flagged && (
        <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
          <Figure label="Typical" value={formatMeasure(c.typical, c.unit)} />
          <Figure
            label={`Cycle ${c.flaggedCycle}`}
            value={formatMeasure(c.flaggedValue as number, c.unit)}
            strong
          />
          <Figure
            label="Difference"
            value={`${(c.difference as number) > 0 ? "+" : "−"}${formatMeasure(Math.abs(c.difference as number), c.unit)}`}
            strong
          />
        </dl>
      )}
      <ul className="mt-2.5 flex flex-wrap gap-1.5">
        {c.values.map((v) => {
          const at = frameOfCycle(v.cycle);
          const text = `Cycle ${v.cycle}: ${formatMeasure(v.value, c.unit)}`;
          const tone = v.flagged
            ? "bg-amber-100 text-amber-900 ring-amber-300 dark:bg-amber-400/25 dark:text-[#fde68a] dark:ring-amber-400/60"
            : "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-white/10 dark:text-[#e2e8f0] dark:ring-white/20";
          const on = v.cycle === shownCycle && at >= 0 ? "ring-2 ring-sky-500" : "ring-1";
          return (
            <li key={v.cycle}>
              {at >= 0 && onFrame ? (
                <button
                  type="button"
                  onClick={() => onFrame(at)}
                  aria-pressed={v.cycle === shownCycle}
                  title="Show this cycle's frame"
                  className={`rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ${tone} ${on} focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none`}
                >
                  {text} <span aria-hidden="true">▸</span>
                </button>
              ) : (
                <span
                  className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ring-1 ${tone}`}
                >
                  {text}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {c.summary && !repeated && <p className="mt-2.5 text-sm text-slate-700">{c.summary}</p>}
    </div>
  );
}

function Figure({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div
      className={`rounded-lg px-2 py-1.5 ${strong ? "bg-amber-50 dark:bg-amber-400/20" : "bg-slate-50 dark:bg-white/5"}`}
    >
      <dt className="text-[11px] text-slate-500">{label}</dt>
      <dd className="font-display text-lg font-semibold text-slate-900 tabular-nums">{value}</dd>
    </div>
  );
}

// Shown in the coaching card's place while the result is ready and its coaching is still
// being written. It says only that; the card replaces it by itself when the advice lands.
export function CoachingPending() {
  return (
    <section
      aria-label="Coaching"
      role="status"
      aria-live="polite"
      className="flex items-center gap-3 rounded-2xl glass p-4 sm:p-5"
    >
      <span
        aria-hidden="true"
        className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-sky-200 border-t-sky-700 motion-reduce:animate-none"
      />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-slate-900">Preparing your coaching</p>
        <p className="text-sm text-slate-600">
          Your measurements are ready. The coaching appears here on its own, usually within a
          couple of minutes.
        </p>
      </div>
    </section>
  );
}

// The heading of the original video, right on top of the player it controls: the one
// place from which the swimmer's own footage is played from the frame chosen on the stage.
// The time is that frame's; choosing another frame or another topic changes it.
export function PlayFromFrame({
  frame,
  index,
  count,
  onPlay,
}: {
  frame: ProblemFrame;
  index: number;
  count: number;
  onPlay: (t: number) => void;
}) {
  const at = formatClock(frame.t);
  return (
    <div className="mb-2 flex flex-wrap-reverse items-center justify-between gap-x-3 gap-y-2 px-1">
      <button
        type="button"
        onClick={() => onPlay(frame.t)}
        aria-label={`Play your video from ${at}, the selected frame`}
        className="tap-target inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-sky-700 px-4 text-sm font-semibold text-white transition hover:bg-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
          <path d="M8 5v14l11-7z" />
        </svg>
        Play from <span className="tabular-nums">{at}</span>
      </button>
      <div className="min-w-0 sm:text-right">
        <p className="text-sm font-semibold text-slate-900">Your original video</p>
        <p className="text-xs text-slate-500" aria-live="polite">
          {count > 1 ? `Frame ${index + 1} of ${count} above` : "The frame above"} is at{" "}
          <span className="font-medium text-slate-700 tabular-nums">{at}</span>
        </p>
      </div>
    </div>
  );
}

// Previous / Next. At either end the button stays in place and focusable (so the keyboard
// focus is not thrown away when the last topic is reached) but is marked disabled and
// does nothing.
function StepButton({
  dir,
  to,
  name,
  onGo,
}: {
  dir: -1 | 1;
  to: StageTopic | undefined;
  name: string;
  onGo: (step: -1 | 1) => void;
}) {
  const word = dir < 0 ? "Previous" : "Next";
  const arrow = (
    <svg
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={dir < 0 ? "m14 6-6 6 6 6" : "m10 6 6 6-6 6"} />
    </svg>
  );
  return (
    <button
      type="button"
      onClick={() => onGo(dir)}
      aria-disabled={!to}
      aria-label={to ? `${word} focus: ${name}` : `${word} focus`}
      title={to ? name : undefined}
      className={`tap-target inline-flex min-h-11 min-w-[6.5rem] items-center justify-center gap-1 rounded-full px-4 text-sm font-semibold ring-1 ring-inset transition focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none ${
        to
          ? "bg-sky-50 text-sky-800 ring-sky-600/25 hover:bg-sky-100"
          : "cursor-not-allowed bg-transparent text-slate-400 ring-slate-300/60"
      }`}
    >
      {dir < 0 && arrow}
      {word}
      {dir > 0 && arrow}
    </button>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className="mt-0.5 text-slate-800">{children}</dd>
    </div>
  );
}
