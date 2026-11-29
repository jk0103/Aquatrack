"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { labelTone } from "@/app/components/ProblemFrameStage";
import { Badge } from "@/app/components/ui";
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
}: {
  title: string; // the swim: stroke and distance as stored
  meta: string; // date, camera
  // What to say when there is no topic at all; null when the card below speaks.
  empty: { title: string; lead: string; note: string } | null;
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
}: {
  topic: StageTopic;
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

  const rows = Boolean(copy.saw || copy.drill);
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
            {main ? "Main focus" : "Also worth trying"}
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
        <p className="mt-1.5 text-base text-slate-800">{copy.lead}</p>
        {(rows || note || copy.more.length > 0) && (
          <div className="mt-4">
          <dl className="space-y-3 text-sm">
            {copy.saw && <Row label="What we saw">{copy.saw}</Row>}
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
                Why this {topic.kind === "ai" ? "suggestion" : "focus"}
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
