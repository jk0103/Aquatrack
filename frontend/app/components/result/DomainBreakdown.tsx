"use client";

import { Badge } from "@/app/components/ui";
import type { AdviceAreaReview } from "@/app/lib/advice";
import type { AnalysisV1, MetricV1, SurfaceReference } from "@/app/lib/analysisV1";
import { DOMAIN_STATUS_TEXT, domainViews, type DomainView } from "@/app/lib/domains";
import { formatValue, unitMeaning } from "@/app/lib/measureFormat";
import type { StageTopic } from "@/app/lib/stageTopics";

// Everything the analysis measures, in its four technique areas. All four are always here
// and every one of the twelve measurements has its row, also when it could not be measured:
// then the row says why, and no value is shown in its place. A measurement that a finding is
// about links to that finding. Nothing is interpreted here beyond the stored description of
// what each number means.

const STATUS_TONE = { reliable: "teal", limited: "amber", unavailable: "slate" } as const;
const STATUS_TEXT = { reliable: "Reliable", limited: "Limited", unavailable: "Not measurable" };
const DOMAIN_TONE = { measured: "teal", limited: "amber", unavailable: "slate" } as const;

export function DomainBreakdown({
  analysis,
  topics,
  onFinding,
  review = [],
  framesShown = 0,
}: {
  analysis: AnalysisV1;
  topics: StageTopic[];
  onFinding: (topicId: string) => void; // choose a finding (and bring it into view)
  // What the AI model reported area by area after looking at frames of the video (advice
  // 1.7), and how many frames it was shown. Empty / 0 on earlier results.
  review?: AdviceAreaReview[];
  framesShown?: number;
}) {
  const domains = domainViews(analysis);
  return (
    <section aria-label="Measurements by technique area" className="mt-8">
      <div className="mb-3">
        <h2 className="text-lg font-semibold tracking-tight text-slate-900">What was measured</h2>
        <p className="mt-1 max-w-3xl text-sm text-slate-600">
          Twelve measurements in four areas of the stroke. <strong>Reliable</strong> means a
          measurement passed AquaTrack&rsquo;s own checks for this clip (enough stroke cycles,
          the joints seen often enough). It is not a statement of scientific accuracy.{" "}
          <strong>Limited</strong> means it was measured with a stated weakness.
          {framesShown > 0 && (
            <>
              {" "}
              <strong>Seen in the frames</strong> is what an AI model reported after looking at{" "}
              {framesShown} still frames of this video: a description, not a measurement.
            </>
          )}
        </p>
      </div>
      <div className="grid grid-cols-1 items-start gap-4 md:grid-cols-2">
        {domains.map((d) => (
          <DomainCard
            key={d.id}
            domain={d}
            findings={topics.filter((t) => t.domain === d.id)}
            topics={topics}
            onFinding={onFinding}
            review={review.filter((r) => r.domain === d.id)}
            surface={analysis.surfaceReference}
          />
        ))}
      </div>
    </section>
  );
}

function DomainCard({
  domain,
  findings,
  topics,
  onFinding,
  review,
  surface,
}: {
  domain: DomainView;
  findings: StageTopic[];
  topics: StageTopic[];
  onFinding: (topicId: string) => void;
  review: AdviceAreaReview[];
  surface: SurfaceReference | null;
}) {
  return (
    <article
      id={`domain-${domain.id}`}
      aria-label={domain.label}
      className="min-w-0 scroll-mt-24 rounded-2xl glass p-4 sm:p-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-base font-semibold tracking-tight text-slate-900 sm:text-lg">
          {domain.label}
        </h3>
        <Badge tone={DOMAIN_TONE[domain.status]}>{DOMAIN_STATUS_TEXT[domain.status]}</Badge>
      </header>
      <p className="mt-1 text-sm text-slate-700">{domain.about}</p>
      <p className="mt-1 text-xs text-slate-500">{domain.limits}</p>
      {findings.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label={`Findings in ${domain.label}`}>
          {findings.map((t) => (
            <li key={t.id} className="max-w-full min-w-0">
              <FindingLink topic={t} onFinding={onFinding} />
            </li>
          ))}
        </ul>
      )}
      {review.length > 0 && (
        <div
          data-area-review
          className="mt-3 rounded-xl bg-teal-50/70 px-3 py-2.5 ring-1 ring-teal-200/70 dark:bg-teal-400/10 dark:ring-teal-400/25"
        >
          <p className="text-xs font-semibold tracking-wide text-teal-800 uppercase dark:text-[#99f6e4]">
            Seen in the frames
          </p>
          <ul className="mt-1 space-y-1.5">
            {review.map((r) => (
              <li key={r.area} className="text-sm text-slate-700">
                <span className="font-medium text-slate-900">{AREA_LABEL[r.area] ?? r.area}</span>
                <span className="text-slate-500"> · {VISIBILITY_TEXT[r.visibility]}</span>
                {r.seen && <span className="block">{r.seen}</span>}
              </li>
            ))}
          </ul>
          {findings.length === 0 && (
            <p className="mt-1.5 text-xs text-slate-500">
              No change is suggested here from these frames. That is not a statement that this
              part of the stroke is ideal.
            </p>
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
              onFinding={onFinding}
              surface={key === "body_line_angle" ? surface : null}
            />
          </li>
        ))}
      </ul>
    </article>
  );
}

function FindingLink({
  topic,
  onFinding,
}: {
  topic: StageTopic;
  onFinding: (topicId: string) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onFinding(topic.id)}
      className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-sky-50 px-2.5 py-1 text-left text-xs font-medium text-sky-800 ring-1 ring-sky-200 hover:bg-sky-100 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none dark:bg-sky-400/10 dark:text-[#bae6fd] dark:ring-sky-400/30"
    >
      <span className="shrink-0 font-semibold">
        {topic.kind === "noted" ? "Observation" : "Recommendation"}
      </span>
      <span className="min-w-0 truncate">{topic.title}</span>
    </button>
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
  onFinding,
  surface,
}: {
  metricKey: string;
  metric: MetricV1 | null;
  related: StageTopic[];
  onFinding: (topicId: string) => void;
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
          <ul className="flex flex-wrap gap-1.5 pt-1">
            {related.map((t) => (
              <li key={t.id} className="max-w-full min-w-0">
                <FindingLink topic={t} onFinding={onFinding} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
