"use client";

import { useState, type ReactNode } from "react";

import { labelTone } from "@/app/components/ProblemFrameStage";
import { Badge } from "@/app/components/ui";
import { formatMeasure, type AdviceComparison } from "@/app/lib/advice";
import { DOMAIN_LABEL } from "@/app/lib/domains";
import { formatDifference } from "@/app/lib/measureFormat";
import { formatClock, type ProblemFrame } from "@/app/lib/problemFrames";
import {
  LABEL_HELP,
  LABEL_TEXT,
  SOURCE_HELP,
  coachCopy,
  evidenceSourceText,
  type StageTopic,
} from "@/app/lib/stageTopics";

// The words of a result, around the visual stage:
//   ResultHeader  above it: which swim this is (stroke, distance, date, camera). It names
//                 the session and never changes with the topic. With nothing to coach it
//                 also says so, briefly.
//   FindingCards  below it: every finding of the result on a card of its own
//                 (recommendations, then observations; no fixed number). The open card
//                 is the one whose frames the stage shows. It gives its kind of evidence,
//                 what was measured with the numbers, what it may mean, and, only for a
//                 recommendation, what to try and the drill.
//   CoachingPending  in the card's place while the coaching is still being written.
//   PlayFromFrame the heading of the original video: the one button that plays the
//                 swimmer's footage from the frame chosen on the stage.
// The open card reads the same topic as the stage, so the frames and the words always
// belong together and nothing is said twice. Every sentence is the stored advice's or feedback's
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

// What kind of finding a card is, in the words on its first line.
const KIND_TEXT: Record<StageTopic["kind"], string> = {
  ai: "AI recommendation",
  noted: "Movement observation",
  measured: "Measured finding",
};

// Every finding of the result, each on a card of its own, in the order the analysis gives
// them: recommendations, then observations. There is no fixed number. One card is open at a
// time, and it is the one whose frames the stage shows: choosing a card chooses its frames.
// A closed card still says what it is about and gives its numbers, so nothing has to be
// opened to see what was found.
export function FindingCards({
  topics,
  selectedId,
  onSelect,
  framesLoading = false,
  frame = 0,
  onFrame,
  onShowFrames,
}: {
  topics: StageTopic[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  framesLoading?: boolean; // frames are still being read: say nothing about them yet
  // The frame chosen on the stage, and how to choose another: a card's numbers point at the
  // frames that show them.
  frame?: number;
  onFrame?: (i: number) => void;
  onShowFrames?: () => void; // bring the stage into view
}) {
  const recommendations = topics.filter((t) => t.kind !== "noted").length;
  const observations = topics.length - recommendations;
  const counts = [
    recommendations && `${recommendations} recommendation${recommendations === 1 ? "" : "s"}`,
    observations && `${observations} observation${observations === 1 ? "" : "s"}`,
  ].filter(Boolean);
  return (
    <section aria-label="Findings">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">Findings</h2>
        <p className="text-sm text-slate-500">{counts.join(" · ")}</p>
      </div>
      <ol className="space-y-3">
        {topics.map((topic) => (
          <li key={topic.id}>
            <FindingCard
              topic={topic}
              open={topic.id === selectedId}
              onOpen={() => onSelect(topic.id)}
              framesLoading={framesLoading}
              frame={frame}
              onFrame={onFrame}
              onShowFrames={onShowFrames}
            />
          </li>
        ))}
      </ol>
    </section>
  );
}

function FindingCard({
  topic,
  open,
  onOpen,
  framesLoading,
  frame,
  onFrame,
  onShowFrames,
}: {
  topic: StageTopic;
  open: boolean;
  onOpen: () => void;
  framesLoading: boolean;
  frame: number;
  onFrame?: (i: number) => void;
  onShowFrames?: () => void;
}) {
  const copy = coachCopy(topic);
  const [help, setHelp] = useState(false);
  // A suggestion and an observation open with what was seen; a measured priority with
  // what was found.
  const ai = Boolean(topic.suggestion) || topic.kind === "noted";
  const rows = Boolean(copy.saw || copy.drill || copy.means || copy.comparison);
  const shownCycle = open ? (topic.frames[frame]?.cycleIndex ?? 0) : 0;
  // The frame that pictures a cycle's value: the last one of that cycle.
  const frameOfCycle = (cycle: number) =>
    topic.frames.reduce((found, f, i) => (f.cycleIndex === cycle ? i : found), -1);
  const note = !framesLoading && topic.frames.length === 0 && Boolean(topic.note);
  const c = copy.comparison;
  const flagged =
    c && c.flaggedCycle !== null && c.flaggedValue !== null && c.difference !== null ? c : null;
  const domain = topic.domain ? DOMAIN_LABEL[topic.domain] : "";
  return (
    <section
      aria-label={open ? "About this focus" : `Finding: ${topic.title}`}
      data-finding={topic.findingId ?? topic.id}
      data-topic={topic.id}
      className={`rounded-2xl glass transition-shadow ${
        open ? "ring-2 ring-sky-500/70" : "hover:ring-1 hover:ring-sky-400/50"
      }`}
    >
      <div className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold tracking-wide text-sky-700 uppercase">
            {KIND_TEXT[topic.kind]}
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
          {domain && <Badge tone="slate">{domain}</Badge>}
          {topic.suggestion && (
            <span title={SOURCE_HELP} data-evidence-source={topic.suggestion.evidenceSource}>
              <Badge tone={topic.suggestion.evidenceSource === "measured" ? "slate" : "teal"}>
                {evidenceSourceText(topic.suggestion)}
              </Badge>
            </span>
          )}
        </div>
        {help && (
          <p className="mt-1.5 text-xs text-slate-600" role="note">
            {LABEL_HELP[topic.label]}
          </p>
        )}
        <button
          type="button"
          onClick={onOpen}
          aria-expanded={open}
          data-open-finding
          className="mt-2 block w-full text-left focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
        >
          <h3 className="text-lg font-semibold tracking-tight text-slate-900 sm:text-xl">
            {topic.title}
          </h3>
          {!open && (
            <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600">
              {flagged && c && (
                <span className="tabular-nums">
                  {c.label}: typical {formatMeasure(c.typical, c.unit)}, cycle {flagged.flaggedCycle}{" "}
                  <strong className="font-semibold text-slate-900">
                    {formatMeasure(flagged.flaggedValue as number, c.unit)}
                  </strong>
                </span>
              )}
              {!flagged && copy.lead && <span className="line-clamp-1">{copy.lead}</span>}
              <span className="text-slate-500">
                {framesLoading
                  ? ""
                  : topic.frames.length
                    ? `${topic.frames.length} frame${topic.frames.length === 1 ? "" : "s"}`
                    : "no frames"}
              </span>
              <span className="font-medium text-sky-700">Open</span>
            </span>
          )}
        </button>
        {open && (
          <div className="feedback-enter">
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
                {note && (
                  <p className={`text-sm text-slate-600 ${rows ? "mt-3" : ""}`}>{topic.note}.</p>
                )}
                {!framesLoading && topic.frames.length > 0 && onShowFrames && (
                  <button
                    type="button"
                    onClick={onShowFrames}
                    className="mt-3 text-sm font-medium text-sky-700 underline-offset-2 hover:text-sky-900 hover:underline focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none lg:hidden"
                  >
                    Show its {topic.frames.length} frame{topic.frames.length === 1 ? "" : "s"}
                  </button>
                )}
                {copy.more.length > 0 && (
                  <details
                    className={`text-sm ${rows || note ? "mt-4 border-t border-slate-200/70 pt-3" : ""}`}
                  >
                    <summary className="cursor-pointer font-medium text-sky-700 hover:text-sky-900">
                      Why this{" "}
                      {topic.kind === "ai"
                        ? "suggestion"
                        : topic.kind === "noted"
                          ? "observation"
                          : "focus"}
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
            value={formatDifference(c.difference as number, c.unit)}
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
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className="mt-0.5 text-slate-800">{children}</dd>
    </div>
  );
}
