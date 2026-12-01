"use client";

import { useState, type ReactNode } from "react";

import { Badge } from "@/app/components/ui";
import { formatMeasure, type AdviceAssessment, type AdviceComparison } from "@/app/lib/advice";
import {
  cardCopy,
  measurementNotes,
  recommendations,
  stepTopic,
} from "@/app/lib/coachCard";
import { DOMAIN_LABEL } from "@/app/lib/domains";
import { formatDifference } from "@/app/lib/measureFormat";
import { formatClock, type ProblemFrame } from "@/app/lib/problemFrames";
import {
  LABEL_HELP,
  SOURCE_HELP,
  coachCopy,
  evidenceSourceText,
  type StageTopic,
} from "@/app/lib/stageTopics";

// The words of a result, around the visual stage:
//   ResultHeader  above it: which swim this is (stroke, distance, date, camera). It names
//                 the session and never changes with the topic. With nothing to coach it
//                 also says so, briefly.
//   CoachPanel    below it (Phase 10E): one recommendation at a time, with Previous / Next
//                 and a chip per recommendation; the card leads with the area, a short title,
//                 what was seen, the one thing to try, one word on how sure it is and a number
//                 only when it is the point; the rest is under "View detailed analysis".
//   MeasurementNotes  measured differences with nothing recommended, compact and apart.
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

// The coaching (Phase 10E): one recommendation at a time, like a coach showing one
// correction. A navigator above the card (Previous · Recommendation 2 of 3 · Next, and a
// numbered chip per recommendation) moves between recommendations; the stage above follows
// the same shared selection, so the frames, the drawn points, the callout and the words
// always belong together. The card leads with the area, a short title, one sentence on what
// was seen, the one thing to try, at most one word on how sure it is and a number only when
// it is the point (lib/coachCard.ts); everything else is under "View detailed analysis".
// Measured differences with nothing recommended are listed apart, as measurement notes.
export function CoachPanel({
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
  framesLoading?: boolean;
  frame?: number;
  onFrame?: (i: number) => void;
  onShowFrames?: () => void;
}) {
  const recs = recommendations(topics);
  if (!recs.length) return null;
  const at = recs.findIndex((t) => t.id === selectedId);
  const topic = at >= 0 ? recs[at] : null;
  const go = (step: -1 | 1) => {
    const id = stepTopic(topics, selectedId, step);
    if (id) onSelect(id);
  };
  const prev = stepTopic(topics, selectedId, -1);
  const next = stepTopic(topics, selectedId, 1);
  return (
    <section aria-label="Coaching" data-coaching>
      <nav
        aria-label="Recommendations"
        data-navigator
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") go(-1);
          if (e.key === "ArrowRight") go(1);
        }}
        className="mb-2 flex items-center justify-between gap-2"
      >
        <NavButton label="Previous" disabled={!prev} onClick={() => go(-1)} dir={-1} />
        <p className="text-center text-sm font-semibold text-slate-700" aria-live="polite" data-position>
          {topic ? `Recommendation ${at + 1} of ${recs.length}` : `${recs.length} recommendation${recs.length === 1 ? "" : "s"}`}
        </p>
        <NavButton label="Next" disabled={!next} onClick={() => go(1)} dir={1} />
      </nav>
      {recs.length > 1 && (
        <ol aria-label="Findings" className="mb-3 flex flex-wrap justify-center gap-1.5">
          {recs.map((t, i) => {
            const active = t.id === selectedId;
            const name = t.domain ? (DOMAIN_LABEL[t.domain] ?? t.title) : t.title;
            return (
              <li key={t.id} data-finding={t.findingId ?? t.id} data-topic-chip={t.id}>
                <button
                  type="button"
                  data-open-finding
                  onClick={() => onSelect(t.id)}
                  aria-current={active ? "true" : undefined}
                  title={t.title}
                  className={`tap-target inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 text-xs font-medium ring-1 transition focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none ${
                    active
                      ? "bg-sky-700 text-white ring-sky-700"
                      : "bg-white/70 text-slate-700 ring-slate-200 hover:ring-sky-400 dark:bg-white/10 dark:text-[#e2e8f0] dark:ring-white/20"
                  }`}
                >
                  <span className="tabular-nums">{i + 1}</span>
                  <span className="max-w-[10rem] truncate">{name}</span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
      {topic ? (
        <CoachCard
          key={topic.id}
          topic={topic}
          framesLoading={framesLoading}
          frame={frame}
          onFrame={onFrame}
          onShowFrames={onShowFrames}
        />
      ) : (
        <p className="rounded-2xl glass p-4 text-sm text-slate-600">
          You are looking at a measurement note. Use Next to go to the recommendations.
        </p>
      )}
    </section>
  );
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
      aria-label={`${label} recommendation`}
      className={`tap-target inline-flex min-h-10 items-center gap-1 rounded-full px-3.5 text-sm font-semibold ring-1 transition focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none ${
        disabled
          ? "cursor-not-allowed bg-slate-100 text-slate-400 ring-slate-200 dark:bg-white/5 dark:text-[#64748b] dark:ring-white/10"
          : "bg-white text-sky-800 ring-sky-200 hover:bg-sky-50 dark:bg-white/10 dark:text-[#bae6fd] dark:ring-white/20"
      }`}
    >
      {dir < 0 && <span aria-hidden="true">‹</span>}
      {label}
      {dir > 0 && <span aria-hidden="true">›</span>}
    </button>
  );
}

function CoachCard({
  topic,
  framesLoading,
  frame,
  onFrame,
  onShowFrames,
}: {
  topic: StageTopic;
  framesLoading: boolean;
  frame: number;
  onFrame?: (i: number) => void;
  onShowFrames?: () => void;
}) {
  const card = cardCopy(topic);
  const [open, setOpen] = useState(false);
  const current = topic.frames[frame];
  return (
    <section
      aria-label="About this focus"
      data-finding={topic.findingId ?? topic.id}
      data-topic={topic.id}
      className="feedback-enter rounded-2xl glass p-4 ring-2 ring-sky-500/60 sm:p-5"
    >
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {card.area && <Badge tone="slate">{card.area}</Badge>}
        {topic.suggestion && (
          <span title={SOURCE_HELP} data-evidence-source={topic.suggestion.evidenceSource}>
            <Badge tone="indigo">AI coach</Badge>
          </span>
        )}
        {card.uncertainty && (
          <button
            type="button"
            data-uncertainty
            title={card.uncertainty.why}
            onClick={() => setOpen(true)}
            className="rounded-full focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
          >
            <Badge tone="amber">{card.uncertainty.text}</Badge>
          </button>
        )}
      </div>
      <h3 className="mt-2 text-lg font-semibold tracking-tight text-slate-900 sm:text-xl" data-card-title>
        {card.headline}
      </h3>
      {card.observed && (
        <p className="mt-1.5 text-base text-slate-700" data-observed>
          {card.observed}
        </p>
      )}
      {!framesLoading && current && (
        <p className="mt-2 text-xs text-slate-500">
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
        <p className="mt-2 text-xs text-slate-500">{topic.note}.</p>
      )}
      {card.cue && (
        <div className="mt-3 rounded-xl bg-sky-50 px-3.5 py-3 dark:bg-sky-400/10" data-cue>
          <p className="text-xs font-semibold tracking-wide text-sky-800 uppercase dark:text-[#bae6fd]">
            Try this
          </p>
          <p className="mt-0.5 text-base font-medium text-slate-900">{card.cue}</p>
        </div>
      )}
      {card.numbers && (
        <dl className="mt-3 flex flex-wrap items-baseline gap-x-4 gap-y-1 text-sm" data-main-numbers>
          <dt className="w-full text-xs text-slate-500">{card.numbers.label}</dt>
          {card.numbers.items.map((x) => (
            <div key={x.label} className="flex items-baseline gap-1.5">
              <dt className="text-slate-500">{x.label}</dt>
              <dd className="font-display text-lg font-semibold text-slate-900 tabular-nums">{x.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <details
        className="mt-4 border-t border-slate-200/70 pt-3 text-sm"
        data-details
        open={open}
        onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
      >
        <summary className="cursor-pointer font-medium text-sky-700 hover:text-sky-900">
          View detailed analysis
        </summary>
        <Details topic={topic} frame={frame} onFrame={onFrame} />
      </details>
    </section>
  );
}

// Everything the analysis stored about one finding, as before Phase 10E: nothing is lost by
// being folded away, and nothing is said twice.
function Details({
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
  return (
    <div className="mt-3 space-y-4">
      <dl className="space-y-3">
        {s && (
          <Row label="Evidence">
            {evidenceSourceText(s)}. {LABEL_HELP[topic.label]}
          </Row>
        )}
        {(s ? copy.saw : copy.lead) && <Row label="What was seen">{s ? copy.saw : copy.lead}</Row>}
        {copy.means && <Row label="What it may mean">{copy.means}</Row>}
        {copy.verdict && <Row label="Recommendation">{copy.verdict}</Row>}
        {s?.tryThis && <Row label="What to try, in full">{s.tryThis}</Row>}
        {copy.drill && (
          <Row label="Drill">
            {copy.drill.name && <span className="font-medium text-slate-900">{copy.drill.name}. </span>}
            {copy.drill.how}
          </Row>
        )}
      </dl>
      {copy.assessment && (
        <div>
          <p className="text-xs font-semibold tracking-wide text-slate-500 uppercase">How sure it is</p>
          <Certainty a={copy.assessment} />
        </div>
      )}
      {copy.caveats.length > 0 && (
        <dl>
          <Row label="Keep in mind">{copy.caveats.join(" ")}</Row>
        </dl>
      )}
      {copy.comparison && (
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
      )}
      <dl className="space-y-3">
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

// Measured differences between the swimmer's own cycles with no technique change recommended:
// kept, with their numbers and frames, but apart from the coaching and compact. Choosing one
// shows its frames on the stage.
export function MeasurementNotes({
  topics,
  selectedId,
  onSelect,
  frame = 0,
  onFrame,
}: {
  topics: StageTopic[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  frame?: number;
  onFrame?: (i: number) => void;
}) {
  const notes = measurementNotes(topics);
  if (!notes.length) return null;
  return (
    <section aria-label="Measurement notes" className="mt-4 rounded-2xl glass p-4 sm:p-5" data-notes>
      <h2 className="text-base font-semibold text-slate-900">
        Measurement notes{" "}
        <span className="font-normal text-slate-500">
          differences between your own strokes; no technique change is recommended from them
        </span>
      </h2>
      <ul className="mt-2 divide-y divide-slate-200/70 dark:divide-white/10">
        {notes.map((t) => {
          const card = cardCopy(t);
          const active = t.id === selectedId;
          return (
            <li key={t.id} data-topic={t.id} data-finding={t.findingId ?? t.id} className="py-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-sm font-medium text-slate-900">{t.title}</p>
                {t.frames.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onSelect(t.id)}
                    aria-pressed={active}
                    className="text-xs font-medium text-sky-700 hover:text-sky-900 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
                  >
                    {active ? "Shown on your video" : "Show on video"}
                  </button>
                )}
              </div>
              {card.numbers && (
                <p className="mt-0.5 text-xs text-slate-600 tabular-nums">
                  {card.numbers.label}:{" "}
                  {card.numbers.items.map((x) => `${x.label.toLowerCase()} ${x.value}`).join(", ")}
                </p>
              )}
              <details className="mt-1 text-sm">
                <summary className="cursor-pointer text-xs text-sky-700 hover:text-sky-900">Details</summary>
                <Details topic={t} frame={active ? frame : 0} onFrame={active ? onFrame : undefined} />
              </details>
            </li>
          );
        })}
      </ul>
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
