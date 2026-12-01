"use client";

import type { ReactNode } from "react";

import { formatMeasure, type AdviceAssessment, type AdviceComparison } from "@/app/lib/advice";
import { cardCopy, findingSequence, sentences, stepTopic } from "@/app/lib/coachCard";
import { DOMAIN_LABEL } from "@/app/lib/domains";
import { formatDifference } from "@/app/lib/measureFormat";
import { formatClock, type ProblemFrame } from "@/app/lib/problemFrames";
import {
  LABEL_HELP,
  coachCopy,
  evidenceSourceText,
  type StageTopic,
} from "@/app/lib/stageTopics";

// The words of a result, around the visual stage:
//   ResultHeader     above it: which swim this is (stroke, distance, date, camera). It names
//                    the session and never changes with the finding. With nothing to coach it
//                    also says so, briefly.
//   FindingNavigator under it (Phase 10F): the technique area in large type and Previous /
//                    Next through every finding (recommendations, then measured differences).
//   CoachCard        the finding: short title, what was seen, the one thing to try or to look
//                    for, a number only when it is the point, one plain sentence on how sure
//                    it is, and "View detail".
//   VideoCard        beside it: the original video and "Play from" the chosen frame.
//   FindingDetail    everything stored about a finding, in "What was measured".
//   CoachingPending  in the card's place while the coaching is still being written.
// The card reads the same finding as the stage, so the frames and the words always belong
// together and nothing is said twice. Every sentence is the stored advice's or feedback's own
// (lib/stageTopics.ts, coachCopy); the kind of evidence is kept and explained in the detail.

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

// The coaching (Phase 10F): every finding in one sequence, one at a time. A navigator bar
// across the top names the technique area being discussed, in large type, and moves through
// the findings with Previous / Next (what to work on first, then measured differences between
// strokes); the stage above and the card below follow the same shared selection, so the
// frames, the drawn points, the callout and the words always belong together. The card leads
// with a short title, one sentence on what was seen, the one thing to try (or to look for) and
// a number only when it is the point (lib/coachCard.ts). "View detail" goes to the finding's
// own detail in "What was measured". No internal labels: how sure a finding is is said once,
// in plain words, and the kind of evidence stays in the detail.
export function FindingNavigator({
  topics,
  selectedId,
  onSelect,
}: {
  topics: StageTopic[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const all = findingSequence(topics);
  if (!all.length) return null;
  const at = all.findIndex((t) => t.id === selectedId);
  const topic = at >= 0 ? all[at] : null;
  const go = (step: -1 | 1) => {
    const id = stepTopic(topics, selectedId, step);
    if (id) onSelect(id);
  };
  const prev = stepTopic(topics, selectedId, -1);
  const next = stepTopic(topics, selectedId, 1);
  const area = topic ? areaName(topic) : "";
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-3" data-finding-bar>
      <div className="min-w-0" aria-live="polite">
        <p className="text-xs font-medium text-sky-700 dark:text-[#7dd3fc]">
          {all.length === 1 ? "What to review in this swim" : "What to review, one at a time"}
        </p>
        <h2
          key={topic?.id ?? "none"}
          data-area-label
          className="aq-swap mt-0.5 font-display text-3xl font-semibold tracking-tight text-sky-950 sm:text-4xl dark:text-[#e0f2fe]"
        >
          {area}
        </h2>
      </div>
      {all.length > 1 && (
        <nav
          aria-label="Findings"
          data-navigator
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft") go(-1);
            if (e.key === "ArrowRight") go(1);
          }}
          className="inline-flex items-stretch overflow-hidden rounded-full bg-white/85 shadow-sm ring-1 ring-sky-200 dark:bg-white/10 dark:ring-white/15"
        >
          <NavButton label="Previous" disabled={!prev} onClick={() => go(-1)} dir={-1} />
          <div className="flex min-w-[6.5rem] flex-col items-center justify-center border-x border-sky-100 px-3 dark:border-white/10">
            <p className="text-sm font-semibold text-slate-900 tabular-nums" data-position>
              {topic ? `${at + 1} of ${all.length}` : `${all.length} findings`}
            </p>
            <span aria-hidden="true" className="mt-1 flex gap-1">
              {all.map((t, i) => (
                <span
                  key={t.id}
                  className={`h-1.5 rounded-full transition-all duration-300 ${
                    i === at ? "w-4 bg-sky-600" : "w-1.5 bg-sky-200 dark:bg-white/25"
                  }`}
                />
              ))}
            </span>
          </div>
          <NavButton label="Next" disabled={!next} onClick={() => go(1)} dir={1} />
        </nav>
      )}
    </div>
  );
}

// The technique area a finding is about, as the page names it in large type.
export function areaName(topic: StageTopic): string {
  return (topic.domain && DOMAIN_LABEL[topic.domain]) || "Your swim";
}

function NavButton({
  label,
  disabled,
  onClick,
  dir,
}: {
  label: string;
  disabled: boolean;
  onClick: () => void;
  dir: -1 | 1;
}) {
  // At either end the button stays in place and focusable (the keyboard focus is not thrown
  // away) but is marked disabled and does nothing.
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onClick}
      aria-disabled={disabled}
      aria-label={`${label} finding`}
      className={`tap-target inline-flex min-h-11 items-center gap-1.5 px-4 text-sm font-semibold transition focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none focus-visible:ring-inset ${
        disabled
          ? "cursor-not-allowed text-slate-400 dark:text-[#64748b]"
          : "text-sky-800 hover:bg-sky-50 active:bg-sky-100 dark:text-[#bae6fd] dark:hover:bg-white/10"
      }`}
    >
      {dir < 0 && (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M12.5 4.5 7 10l5.5 5.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      <span className="max-sm:sr-only">{label}</span>
      {dir > 0 && (
        <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M7.5 4.5 13 10l-5.5 5.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}

export function CoachCard({
  topic,
  framesLoading,
  frame,
  onShowFrames,
  onDetail,
}: {
  topic: StageTopic;
  framesLoading: boolean;
  frame: number;
  onShowFrames?: () => void;
  onDetail?: () => void; // go to this finding's detail in "What was measured"
}) {
  const card = cardCopy(topic);
  const current = topic.frames[frame];
  return (
    <section
      aria-label="About this focus"
      data-finding={topic.findingId ?? topic.id}
      data-topic={topic.id}
      className="feedback-enter flex h-full flex-col rounded-3xl bg-white/90 p-5 shadow-sm ring-1 ring-sky-200/80 sm:p-6 dark:bg-white/5 dark:ring-white/15"
    >
      <h3 className="text-xl font-semibold tracking-tight text-slate-900 sm:text-2xl" data-card-title>
        {card.headline}
      </h3>
      {card.observed && (
        <p className="mt-2 text-base text-slate-700" data-observed>
          {card.observed}
        </p>
      )}
      {card.numbers && (
        <dl className="mt-3 flex flex-wrap items-stretch gap-2 text-sm" data-main-numbers>
          <dt className="sr-only">{card.numbers.label}</dt>
          {card.numbers.items.map((x, i) => (
            <div
              key={x.label}
              className={`rounded-xl px-3 py-1.5 ${i ? "bg-amber-50 ring-1 ring-amber-200 dark:bg-amber-400/15 dark:ring-amber-400/30" : "bg-sky-50 dark:bg-white/5"}`}
            >
              <dt className="text-[11px] text-slate-500">
                {card.numbers!.label} · {x.label.toLowerCase()}
              </dt>
              <dd className="font-display text-lg font-semibold text-slate-900 tabular-nums">{x.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {!framesLoading && current && (
        <p className="mt-3 text-sm text-slate-500">
          <button
            type="button"
            onClick={onShowFrames}
            className="font-medium text-sky-700 underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
          >
            On your video
          </button>{" "}
          at <span className="tabular-nums">{formatClock(current.t)}</span>
          {current.cycleIndex > 0 && <> · stroke {current.cycleIndex}</>}
          {topic.frames.length > 1 && (
            <>
              {" "}
              · frame {frame + 1} of {topic.frames.length}
            </>
          )}
        </p>
      )}
      {!framesLoading && !topic.frames.length && topic.note && (
        <p className="mt-3 text-sm text-slate-500">{topic.note}.</p>
      )}
      {card.cue && (
        <div className="mt-4 rounded-2xl bg-gradient-to-br from-sky-50 to-cyan-50 px-4 py-3.5 ring-1 ring-sky-100 dark:from-sky-400/10 dark:to-cyan-400/10 dark:ring-white/10" data-cue>
          <p className="text-xs font-semibold text-sky-800 dark:text-[#bae6fd]">{card.cueLabel}</p>
          <p className="mt-0.5 text-base font-medium text-slate-900">{card.cue}</p>
        </div>
      )}
      {card.caution && (
        <p className="mt-3 flex gap-2 text-sm text-slate-600" data-caution>
          <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" fill="currentColor" aria-hidden="true">
            <path d="M10 2a8 8 0 1 0 0 16 8 8 0 0 0 0-16Zm-.75 4.5h1.5v1.5h-1.5V6.5Zm0 3h1.5v4.5h-1.5V9.5Z" />
          </svg>
          {card.caution}
        </p>
      )}
      {onDetail && (
        <div className="mt-auto pt-4">
          <button
            type="button"
            onClick={onDetail}
            data-view-detail
            className="group inline-flex min-h-10 items-center gap-1.5 rounded-full px-1 text-sm font-semibold text-sky-700 hover:text-sky-900 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none dark:text-[#7dd3fc]"
          >
            View detail
            <svg viewBox="0 0 20 20" className="h-4 w-4 transition-transform group-hover:translate-y-0.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M10 4v12m0 0 5-5m-5 5-5-5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>
      )}
    </section>
  );
}

// Everything the analysis stored about one finding (Phase 10F: shown in "What was
// measured", where "View detail" leads): nothing is lost by the card being short, and
// nothing is said twice. A measured difference between strokes leads with what changed and
// says once, in one place, why it is not a technique change.
export function FindingDetail({
  topic,
  frame,
  onFrame,
}: {
  topic: StageTopic;
  frame: number;
  onFrame?: (i: number) => void;
}) {
  const copy = coachCopy(topic);
  const s = topic.suggestion;
  const shownCycle = topic.frames[frame]?.cycleIndex ?? 0;
  const frameOfCycle = (cycle: number) =>
    topic.frames.reduce((found, f, i) => (f.cycleIndex === cycle ? i : found), -1);
  const cited = s?.visualFrames ?? [];
  const comparison = copy.comparison && (
    <div>
      {copy.comparisonRole === "supplementary" && (
        <p className="mb-1.5 text-xs text-slate-600" data-supplementary-measurement>
          Related measurement · context, not confirmation: {copy.comparison.label} does not
          measure the moment or the cycles described above.
        </p>
      )}
      <Comparison
        c={copy.comparison}
        said={copy.saw}
        shownCycle={shownCycle}
        frameOfCycle={frameOfCycle}
        onFrame={onFrame}
        focus={copy.focusCycles}
        plain={copy.comparisonRole === "supplementary"}
      />
    </div>
  );
  if (topic.noted) {
    // The stored "could mean" without its sentence about tracking when the reasons to doubt
    // the value are listed below anyway: the same caution is not read twice.
    const means = sentences(copy.means)
      .filter((x) => !(copy.caveats.length && /tracking/i.test(x)))
      .join(" ");
    return (
      <div className="space-y-4 text-sm">
        {comparison}
        <dl className="space-y-3">
          {means && <Row label="What it could mean">{means}</Row>}
          {topic.frames.length > 0 && topic.shows && <Row label="In the frames">{topic.shows}</Row>}
          {(copy.verdict || copy.caveats.length > 0) && (
            <Row label="Before you change anything">
              {[copy.verdict, ...copy.caveats].filter(Boolean).join(" ")}
            </Row>
          )}
        </dl>
      </div>
    );
  }
  return (
    <div className="space-y-4 text-sm">
      <dl className="space-y-3">
        {(s ? copy.saw : copy.lead) && <Row label="What was seen">{s ? copy.saw : copy.lead}</Row>}
      </dl>
      {comparison}
      <dl className="space-y-3">
        {copy.means && <Row label="What it may mean">{copy.means}</Row>}
        {s?.tryThis && <Row label="What to try">{s.tryThis}</Row>}
        {copy.drill && (
          <Row label="Drill">
            {copy.drill.name && <span className="font-medium text-slate-900">{copy.drill.name}. </span>}
            {copy.drill.how}
          </Row>
        )}
      </dl>
      {copy.assessment && (
        <div>
          <p className="text-xs font-semibold text-slate-500">How sure it is</p>
          <Certainty a={copy.assessment} />
        </div>
      )}
      <dl className="space-y-3">
        {copy.caveats.length > 0 && <Row label="Keep in mind">{copy.caveats.join(" ")}</Row>}
        {s && (
          <Row label="Evidence">
            {evidenceSourceText(s)}. {LABEL_HELP[topic.label]}
          </Row>
        )}
        {topic.frames.length > 0 && topic.shows && <Row label="In the frames">{topic.shows}</Row>}
        {cited.length > 0 && (
          <Row label="Frames the coach cited">
            <span className="tabular-nums">{cited.join(", ")}</span>
          </Row>
        )}
        {copy.more.map((m) => (
          <Row key={m.label} label={m.label}>
            {m.text}
          </Row>
        ))}
      </dl>
    </div>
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
  focus = [],
  plain = false,
}: {
  c: AdviceComparison;
  said: string; // the observation shown above this block
  shownCycle: number;
  frameOfCycle: (cycle: number) => number;
  onFrame?: (i: number) => void;
  // Advice 1.8: the cycles the claim is about. When they do not include the outlier, the
  // outlier is not put forward: those cycles' values lead, the rest are listed after.
  focus?: number[];
  plain?: boolean; // context only: nothing is emphasised
}) {
  const kind =
    c.kind === "elapsed" ? "time between the two moments, not a video time" : "as measured";
  const outlierIsClaim =
    !plain && (!focus.length || (c.flaggedCycle !== null && focus.includes(c.flaggedCycle)));
  const flagged =
    outlierIsClaim && c.flaggedCycle !== null && c.flaggedValue !== null && c.difference !== null;
  const lead =
    !plain && !flagged && focus.length ? c.values.filter((v) => focus.includes(v.cycle)) : [];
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
      {lead.length > 0 && (
        <dl className="mt-2 grid grid-cols-3 gap-2 text-center" data-claim-cycles>
          {lead.slice(0, 3).map((v) => (
            <Figure
              key={v.cycle}
              label={`Cycle ${v.cycle}`}
              value={formatMeasure(v.value, c.unit)}
              strong
            />
          ))}
        </dl>
      )}
      {lead.length > 0 && c.values.length > lead.length && (
        <p className="mt-2 text-xs text-slate-500">
          The cycles described above. Other measured cycles, for comparison:
        </p>
      )}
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
        {c.values
          .filter((v) => !lead.some((x) => x.cycle === v.cycle))
          .map((v) => {
          const at = frameOfCycle(v.cycle);
          const text = `Cycle ${v.cycle}: ${formatMeasure(v.value, c.unit)}`;
          const tone = v.flagged && outlierIsClaim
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
      {c.summary && !repeated && outlierIsClaim && (
        <p className="mt-2.5 text-sm text-slate-700">{c.summary}</p>
      )}
    </div>
  );
}

// How sure a finding seen in the frames is, in four short parts that are kept apart: how
// visible that part of the body was, how strong the frames are as evidence, whether a
// measurement of the same moment exists, and how certain the reading is. Words from the
// backend's own assessment; nothing is judged here.
const VISIBILITY_TEXT = {
  clear: "clearly visible",
  partial: "partly visible",
  not_visible: "not visible",
  unknown: "not stated",
} as const;
const STRENGTH_TEXT = {
  strong: "several cycles",
  moderate: "a few frames",
  weak: "one frame or moment",
} as const;
const MEASURED_TEXT = {
  direct_reliable: "measured, reliable",
  direct_limited: "measured, limited",
  none: "no measurement of this",
} as const;

function Certainty({ a }: { a: AdviceAssessment }) {
  const items: [string, string][] = [
    ["Visibility", VISIBILITY_TEXT[a.visibility]],
    ["Seen in", STRENGTH_TEXT[a.visualStrength]],
    ["Measurement", MEASURED_TEXT[a.measurement]],
    ["Reading", a.interpretation === "likely" ? "likely" : "possible, to check"],
  ];
  return (
    <div className="mt-2.5" data-certainty={a.interpretation}>
      <dl className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600">
        {items.map(([k, v]) => (
          <div key={k} className="flex gap-1">
            <dt className="text-slate-500">{k}:</dt>
            <dd className="font-medium text-slate-800">{v}</dd>
          </div>
        ))}
      </dl>
      {a.note && <p className="mt-1 text-xs text-slate-500">{a.note}</p>}
      {a.doubts.length > 0 && (
        <details className="mt-1 text-xs text-slate-600">
          <summary className="cursor-pointer text-sky-700 hover:text-sky-900">
            Why it is only {a.interpretation === "likely" ? "likely" : "a possible reading"}
          </summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-4">
            {a.doubts.map((d) => (
              <li key={d}>{d}</li>
            ))}
          </ul>
        </details>
      )}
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

// The original video in its own card beside the coaching card (Phase 10F): its heading, the
// one button that plays the swimmer's footage from the frame chosen on the stage, and the
// player at its own aspect ratio. The time is that frame's; choosing another frame or
// finding changes it.
export function VideoCard({
  frame,
  index,
  count,
  onPlay,
  children,
}: {
  frame: ProblemFrame | null;
  index: number;
  count: number;
  onPlay: (t: number) => void;
  children: ReactNode; // the player
}) {
  const at = frame ? formatClock(frame.t) : "";
  return (
    <section
      aria-label="Your original video"
      className="flex h-full flex-col rounded-3xl bg-gradient-to-b from-sky-50/90 to-white/90 p-4 shadow-sm ring-1 ring-sky-200/80 sm:p-5 dark:from-white/5 dark:to-white/5 dark:ring-white/15"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <p className="text-base font-semibold text-slate-900">Your original video</p>
          {frame && (
            <p className="text-xs text-slate-500" aria-live="polite">
              {count > 1 ? `Frame ${index + 1} of ${count} above` : "The frame above"} is at{" "}
              <span className="font-medium text-slate-700 tabular-nums">{at}</span>
            </p>
          )}
        </div>
        {frame && (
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
        )}
      </div>
      <div className="flex flex-1 items-center">
        <div className="w-full">{children}</div>
      </div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-slate-500">{label}</dt>
      <dd className="mt-0.5 text-slate-800">{children}</dd>
    </div>
  );
}
