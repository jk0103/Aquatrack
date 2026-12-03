"use client";

import { FindingDetail } from "@/app/components/ResultCoach";
import { DomainGraphic } from "@/app/components/result/DomainGraphics";
import { Badge } from "@/app/components/ui";
import type { AdviceAreaReview } from "@/app/lib/advice";
import type { AnalysisV1, MetricV1, SurfaceReference } from "@/app/lib/analysisV1";
import { detailAnchor, findingSequence } from "@/app/lib/coachCard";
import { DOMAIN_STATUS_TEXT, domainViews, type DomainView } from "@/app/lib/domains";
import { formatValue, unitMeaning } from "@/app/lib/measureFormat";
import type { StageTopic } from "@/app/lib/stageTopics";

// Everything the analysis measures, in its four technique areas, and the detailed layer of
// the coaching above (Phase 10F): each finding has its own detail here, under its area, which
// the card's "View detail" opens. All four areas are always here and every one of the twelve
// measurements has its row, also when it could not be measured: then the row says why, and no
// value is shown in its place. A measurement is not a confirmation of a finding seen in the
// frames: findings and measurements are listed apart in each area.

const STATUS_TONE = { reliable: "teal", limited: "amber", unavailable: "slate" } as const;
const STATUS_TEXT = { reliable: "Reliable", limited: "Limited", unavailable: "Not measurable" };
const DOMAIN_TONE = { measured: "teal", limited: "amber", unavailable: "slate" } as const;

type Pick = { selectedId: string | null; frame: number; onFrame: (topicId: string, i: number) => void };

export function DomainBreakdown({
  analysis,
  topics,
  onFinding,
  review = [],
  framesShown = 0,
  selectedId = null,
  frame = 0,
  onFrame = () => {},
}: {
  analysis: AnalysisV1;
  topics: StageTopic[];
  onFinding: (topicId: string) => void; // choose a finding (and bring its card into view)
  // What the AI model reported area by area after looking at frames of the video (advice
  // 1.7), and how many frames it was shown. Empty / 0 on earlier results.
  review?: AdviceAreaReview[];
  framesShown?: number;
  // The finding shown on the stage and its frame: a cycle in a detail's comparison that has a
  // frame is a button that shows it.
  selectedId?: string | null;
  frame?: number;
  onFrame?: (topicId: string, i: number) => void;
}) {
  const domains = domainViews(analysis);
  const pick: Pick = { selectedId, frame, onFrame };
  const ordered = findingSequence(topics);
  const known = new Set(domains.map((d) => d.id as string));
  const elsewhere = ordered.filter((t) => !t.domain || !known.has(t.domain));
  return (
    <section aria-label="Measurements by technique area" className="mt-8" data-what-was-measured>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div>
          <h2 className="font-display text-2xl font-semibold tracking-tight text-slate-900">
            What was measured
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            The detail behind each finding, and every measurement, by area of the stroke.
          </p>
        </div>
        <Legend framesShown={framesShown} />
      </div>
      {elsewhere.length > 0 && (
        <article aria-label="Other findings" className="mb-4 rounded-3xl glass p-4 sm:p-5">
          <h3 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
            Findings
          </h3>
          <FindingDetails findings={elsewhere} pick={pick} onFinding={onFinding} />
        </article>
      )}
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        {domains.map((d) => (
          <DomainCard
            key={d.id}
            domain={d}
            findings={ordered.filter((t) => t.domain === d.id)}
            topics={topics}
            analysis={analysis}
            onFinding={onFinding}
            review={review.filter((r) => r.domain === d.id)}
            surface={analysis.surfaceReference}
            pick={pick}
          />
        ))}
      </div>
    </section>
  );
}

// What the labels on this section mean: one short line each, opened on demand.
function Legend({ framesShown }: { framesShown: number }) {
  return (
    <details className="group relative text-sm" data-legend>
      <summary className="inline-flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-full bg-white/80 px-3.5 text-sm font-medium text-sky-800 ring-1 ring-sky-200 hover:bg-sky-50 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none dark:bg-white/10 dark:text-[#bae6fd] dark:ring-white/15 [&::-webkit-details-marker]:hidden">
        What the labels mean
        <svg viewBox="0 0 20 20" className="h-4 w-4 transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="m5 7.5 5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </summary>
      <dl className="mt-2 grid max-w-xl grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2.5 rounded-2xl bg-white/90 p-4 shadow-sm ring-1 ring-sky-100 dark:bg-white/5 dark:ring-white/10">
        <dt><Badge tone="teal">Reliable</Badge></dt>
        <dd className="text-slate-700">Passed AquaTrack&rsquo;s measurement checks for this video.</dd>
        <dt><Badge tone="amber">Limited</Badge></dt>
        <dd className="text-slate-700">Measured, but some tracking or measurement limits remain.</dd>
        <dt>
          <span className="inline-block rounded-full bg-teal-50 px-2.5 py-0.5 text-xs font-semibold text-teal-800 ring-1 ring-teal-200 dark:bg-teal-400/10 dark:text-[#99f6e4] dark:ring-teal-400/25">
            Seen in the frames
          </span>
        </dt>
        <dd className="text-slate-700">
          A visual observation from {framesShown > 0 ? `${framesShown} frames of the video` : "frames of the video"}, not a
          numerical measurement.
        </dd>
      </dl>
    </details>
  );
}

// The detail of each finding in an area, in the order of the coaching above. Each is the
// destination of the card's "View detail" (its id is the anchor).
function FindingDetails({
  findings,
  pick,
  onFinding,
}: {
  findings: StageTopic[];
  pick: Pick;
  onFinding: (topicId: string) => void;
}) {
  return (
    <ul className="mt-3 space-y-2" aria-label="Findings in this area">
      {findings.map((t) => {
        const active = t.id === pick.selectedId;
        return (
          <li key={t.id}>
            <details
              id={detailAnchor(t.id)}
              data-finding-detail={t.findingId ?? t.id}
              className="group scroll-mt-24 rounded-2xl bg-sky-50/70 ring-1 ring-sky-200/70 open:bg-white/90 dark:bg-sky-400/10 dark:ring-sky-400/25 dark:open:bg-white/5"
            >
              <summary className="flex cursor-pointer list-none items-start gap-2 rounded-2xl px-3.5 py-3 text-sm font-semibold text-slate-900 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                <svg viewBox="0 0 20 20" className="mt-0.5 h-4 w-4 shrink-0 text-sky-700 transition-transform group-open:rotate-90" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M7.5 4.5 13 10l-5.5 5.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="min-w-0 flex-1">{t.title}</span>
              </summary>
              <div className="px-3.5 pb-4">
                <FindingDetail
                  topic={t}
                  frame={active ? pick.frame : -1}
                  onFrame={(i) => pick.onFrame(t.id, i)}
                />
                {t.frames.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onFinding(t.id)}
                    className="mt-3 inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-sky-700 hover:text-sky-900 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
                  >
                    {active ? "Back to it on your video" : "Show it on your video"}
                  </button>
                )}
              </div>
            </details>
          </li>
        );
      })}
    </ul>
  );
}

function DomainCard({
  domain,
  findings,
  topics,
  analysis,
  onFinding,
  review,
  surface,
  pick,
}: {
  domain: DomainView;
  findings: StageTopic[];
  topics: StageTopic[];
  analysis: AnalysisV1;
  onFinding: (topicId: string) => void;
  review: AdviceAreaReview[];
  surface: SurfaceReference | null;
  pick: Pick;
}) {
  return (
    <article
      id={`domain-${domain.id}`}
      aria-label={domain.label}
      className="min-w-0 scroll-mt-24 rounded-3xl glass p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
          {domain.label}
        </h3>
        <Badge tone={DOMAIN_TONE[domain.status]}>{DOMAIN_STATUS_TEXT[domain.status]}</Badge>
      </header>
      <p className="mt-1 text-sm text-slate-700">{domain.about}</p>
      <DomainGraphic domain={domain} analysis={analysis} />
      <p className="mt-2 text-xs text-slate-500">{domain.limits}</p>
      {findings.length > 0 && <FindingDetails findings={findings} pick={pick} onFinding={onFinding} />}
      {review.length > 0 && (
        <div
          data-area-review
          className="mt-3 rounded-2xl bg-teal-50/70 px-3.5 py-3 ring-1 ring-teal-200/70 dark:bg-teal-400/10 dark:ring-teal-400/25"
        >
          <p className="text-xs font-semibold text-teal-800 dark:text-[#99f6e4]">Seen in the frames</p>
          <ul className="mt-1 space-y-1.5">
            {review.map((r) => (
              <li key={r.area} className="text-sm text-slate-700">
                {/* the observation stays readable; a long one opens in full on demand */}
                <details className="group">
                  <summary className="cursor-pointer list-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
                    <span className="font-medium text-slate-900">{AREA_LABEL[r.area] ?? r.area}</span>
                    <span className="text-slate-500"> · {VISIBILITY_TEXT[r.visibility]}</span>
                    {r.seen && <span className="block line-clamp-2 group-open:line-clamp-none">{r.seen}</span>}
                    {r.seen && r.seen.length > 140 && (
                      <span className="text-xs font-medium text-sky-700 group-open:hidden">Read all</span>
                    )}
                  </summary>
                </details>
              </li>
            ))}
          </ul>
          {findings.length === 0 && (
            <p className="mt-1.5 text-xs text-slate-500">No change is suggested here from these frames.</p>
          )}
        </div>
      )}
      <ul className="mt-3 divide-y divide-slate-200/70 dark:divide-white/10">
        {domain.metrics.map(({ key, metric }) => (
          <li key={key}>
            <MetricRow
              metricKey={key}
              metric={metric}
              related={topics.filter((t) => t.metricKeys?.includes(key))}
              surface={key === "body_line_angle" ? surface : null}
            />
          </li>
        ))}
      </ul>
    </article>
  );
}

const AREA_LABEL: Record<string, string> = {
  body_alignment: "Body alignment",
  head_position: "Head position",
  arm_technique: "Arm movement",
  kick_leg_position: "Legs and kick",
  stroke_rhythm: "Rhythm and coordination",
};
const VISIBILITY_TEXT = {
  clear: "clearly visible",
  partial: "partly visible",
  not_visible: "not visible well enough to judge",
} as const;

// The label a measurement has when the result does not hold it at all (a result from before
// that measurement existed).
const FALLBACK_LABEL: Record<string, string> = {
  body_line_angle: "Body line angle",
  head_height: "Head against the trunk line",
  pull_depth: "Pull depth",
  elbow_angle_min: "Elbow bend in the pull (2D)",
  catch_forearm_angle: "Forearm angle at the catch (2D)",
  pull_path_variation: "Pull path variation",
  leg_line_angle: "Legs against the trunk line",
  stroke_rate: "Stroke rate",
  cycle_duration: "Time per stroke cycle",
  cycle_count: "Stroke cycles counted",
  rhythm_variation: "Rhythm variation",
  cycle_time_change: "Cycle time, start to end",
};

function MetricRow({
  metricKey,
  metric,
  related,
  surface,
}: {
  metricKey: string;
  metric: MetricV1 | null;
  related: StageTopic[];
  surface: SurfaceReference | null; // for the body line only (schema 1.4, experimental)
}) {
  const label = metric?.label || FALLBACK_LABEL[metricKey] || metricKey;
  if (!metric)
    return (
      <div className="flex items-baseline justify-between gap-3 py-2.5">
        <span className="text-sm font-medium text-slate-800">{label}</span>
        <span className="text-sm text-slate-500">Not in this result</span>
      </div>
    );
  const measured = metric.value !== null && metric.status !== "unavailable";
  const range =
    measured && metric.low !== null && metric.high !== null && metric.low !== metric.high
      ? `${formatValue(metric.low, metric.unit)} to ${formatValue(metric.high, metric.unit)} across cycles`
      : "";
  return (
    <details className="group py-2.5" data-metric={metric.key}>
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block text-sm font-medium text-slate-800">{label}</span>
          {!measured && metric.reason && (
            <span className="mt-0.5 line-clamp-2 block text-xs text-slate-500 group-open:hidden">
              {metric.reason}
            </span>
          )}
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1">
          <span
            className={`font-display font-semibold tabular-nums ${
              measured ? "text-lg text-slate-900" : "text-sm text-slate-500"
            }`}
          >
            {measured ? formatValue(metric.value as number, metric.unit) : "Not measurable"}
          </span>
          {measured && <Badge tone={STATUS_TONE[metric.status]}>{STATUS_TEXT[metric.status]}</Badge>}
        </span>
      </summary>
      <div className="mt-2 space-y-1.5 text-sm text-slate-700">
        {metric.description && <p>{metric.description}</p>}
        {measured && (
          <p className="text-xs text-slate-500">
            {[
              unitMeaning(metric.unit) && `This is ${unitMeaning(metric.unit)}.`,
              metric.cycles > 0 &&
                `From ${metric.cycles} stroke cycle${metric.cycles === 1 ? "" : "s"}.`,
              range && `${range[0].toUpperCase()}${range.slice(1)}.`,
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
        )}
        {metric.reason && (
          <p>
            <span className="font-medium text-slate-900">
              {measured ? "Why it is limited: " : "Why not: "}
            </span>
            {metric.reason}
          </p>
        )}
        {surface && (
          <p
            data-surface-reference={surface.status}
            className="rounded-lg bg-slate-100/80 px-2.5 py-2 text-xs text-slate-600 dark:bg-white/5"
          >
            <span className="font-medium text-slate-900">
              Against the pool&rsquo;s lines at your position (experimental):{" "}
            </span>
            {surface.value !== null
              ? `${formatValue(surface.value, "deg")} over ${surface.cycles} of ${surface.cyclesOfSwim} stroke cycles. `
              : `not available. ${surface.reason} `}
            {surface.note}
          </p>
        )}
        {metric.limitations.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5 text-xs text-slate-600">
            {metric.limitations.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        )}
        {related.length > 0 && (
          <ul className="space-y-1 pt-1 text-xs">
            {related.map((t) => (
              <li key={t.id}>
                <span className="text-slate-500">Related finding: </span>
                <a
                  href={`#${detailAnchor(t.id)}`}
                  onClick={(e) => {
                    const el = document.getElementById(detailAnchor(t.id));
                    if (!el) return;
                    e.preventDefault();
                    if (el instanceof HTMLDetailsElement) el.open = true;
                    el.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                  className="font-medium text-sky-700 hover:text-sky-900 hover:underline"
                >
                  {t.title}
                </a>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
