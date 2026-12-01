"use client";

import { Badge } from "@/app/components/ui";
import type { Advice } from "@/app/lib/advice";
import type { AnalysisV1 } from "@/app/lib/analysisV1";
import { DOMAIN_STATUS_TEXT, domainViews, type DomainStatus } from "@/app/lib/domains";
import { formatValue } from "@/app/lib/measureFormat";
import { looksForDifferences, type StageTopic } from "@/app/lib/stageTopics";

// The analysis at a glance, under the heading that names the swim: what could be measured,
// how well the swimmer was followed, how many findings there are and which parts of the
// stroke were looked at. Every figure is a count of what the result stores. There is no
// overall score: the analysis does not compute one, and none is made up here.

const STATUS_TONE = { reliable: "teal", limited: "amber", unavailable: "slate" } as const;
const STATUS_TEXT = { reliable: "Reliable", limited: "Limited", unavailable: "Not measurable" };
const GRADE_TONE = { good: "teal", limited: "amber", insufficient: "slate" } as const;
const GRADE_TEXT = { good: "Good", limited: "Limited", insufficient: "Insufficient" };
const DOT: Record<DomainStatus, string> = {
  measured: "bg-teal-500",
  limited: "bg-amber-500",
  unavailable: "bg-slate-400",
};

export function ResultOverview({
  analysis,
  advice,
  topics,
  pendingCoaching,
}: {
  analysis: AnalysisV1;
  advice: Advice | null;
  topics: StageTopic[];
  pendingCoaching: boolean; // the coaching is still being written: no counts yet
}) {
  const metrics = analysis.metrics;
  const reliable = metrics.filter((m) => m.status === "reliable").length;
  const limited = metrics.filter((m) => m.status === "limited").length;
  const total = Math.max(metrics.length, 12);
  const rate = metrics.find((m) => m.key === "stroke_rate");
  const recommendations = topics.filter((t) => t.kind !== "noted").length;
  const observations = topics.length - recommendations;
  const domains = domainViews(analysis);
  const pose = analysis.quality.swimValidPosePct ?? analysis.quality.validPosePct;
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  return (
    <section aria-label="Analysis overview" className="aq-enter aq-tint mb-4 rounded-3xl p-4 sm:p-5">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-4">
        <Tile label="Stroke rate">
          {rate && rate.value !== null ? (
            <>
              <Figure>{formatValue(rate.value, rate.unit)}</Figure>
              <Badge tone={STATUS_TONE[rate.status]}>{STATUS_TEXT[rate.status]}</Badge>
            </>
          ) : (
            <Figure muted>Not measurable</Figure>
          )}
        </Tile>
        <Tile label="Measured">
          <Figure>
            {reliable + limited}
            <span className="text-base font-medium text-slate-500"> of {total}</span>
          </Figure>
          <span className="text-xs text-slate-600">
            {reliable} passed their checks · {limited} limited
          </span>
        </Tile>
        <Tile label="Tracking">
          <Figure>{GRADE_TEXT[analysis.quality.grade]}</Figure>
          <span className="flex items-center gap-2 text-xs text-slate-600">
            <Badge tone={GRADE_TONE[analysis.quality.grade]}>
              {Math.round(pose)}% of the swim
            </Badge>
          </span>
        </Tile>
        <Tile label="Findings">
          {pendingCoaching ? (
            <Figure muted>Being written</Figure>
          ) : (
            <>
              <Figure>{topics.length}</Figure>
              <span className="text-xs text-slate-600">
                {topics.length === 0
                  ? !advice
                    ? "No coaching stored for this result"
                    : looksForDifferences(advice)
                      ? "Nothing recommended, nothing stood out"
                      : // an earlier result: differences between cycles were not yet looked for
                        "Nothing recommended"
                  : [
                      recommendations && plural(recommendations, "recommendation"),
                      observations && plural(observations, "observation"),
                    ]
                      .filter(Boolean)
                      .join(" · ")}
              </span>
            </>
          )}
        </Tile>
      </dl>
      <nav
        aria-label="Technique areas analyzed"
        className="mt-4 flex flex-wrap gap-2 border-t border-slate-200/70 pt-3 dark:border-white/10"
      >
        {domains.map((d) => (
          <a
            key={d.id}
            href={`#domain-${d.id}`}
            title={DOMAIN_STATUS_TEXT[d.status]}
            className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700 ring-1 ring-slate-200 hover:bg-sky-50 hover:text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none dark:bg-white/10 dark:text-[#e2e8f0] dark:ring-white/15"
          >
            <span aria-hidden="true" className={`h-2 w-2 rounded-full ${DOT[d.status]}`} />
            {d.label}
            <span className="sr-only">: {DOMAIN_STATUS_TEXT[d.status]}</span>
          </a>
        ))}
      </nav>
    </section>
  );
}

function Tile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold tracking-wide text-slate-500 uppercase">{label}</dt>
      <dd className="mt-1 flex flex-col items-start gap-1">{children}</dd>
    </div>
  );
}

function Figure({ children, muted = false }: { children: React.ReactNode; muted?: boolean }) {
  return (
    <span
      className={`font-display font-semibold tracking-tight tabular-nums ${
        muted ? "text-lg text-slate-500" : "text-2xl text-slate-900"
      }`}
    >
      {children}
    </span>
  );
}
