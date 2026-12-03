"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";

import {
  Badge,
  ButtonLink,
  Card,
  LoadingState,
  PageHeader,
} from "@/app/components/ui";
import {
  formatMetric,
  gradeLabel,
  unitLabel,
  type QualityGrade,
} from "@/app/lib/analysisV1";
import {
  shortDate,
  stateLabel,
  stateTone,
  SWIM_KIND,
  type SessionComparison,
  type SessionSummary,
} from "@/app/lib/history";
import { fetchComparison } from "@/app/lib/historyApi";

// Two of the swimmer's own videos side by side. The earlier one is always on the left.
// A number that moved is reported as moved; nothing here says better or worse.
export default function ComparePage() {
  return (
    <Suspense fallback={<LoadingState label="Loading…" />}>
      <Compare />
    </Suspense>
  );
}

function Compare() {
  const params = useSearchParams();
  const a = params.get("a");
  const b = params.get("b");
  const [state, setState] = useState<{
    key: string;
    data?: SessionComparison | null;
    error?: string;
  } | null>(null);
  const key = `${a}|${b}`;

  useEffect(() => {
    if (!a || !b) return;
    let live = true;
    fetchComparison(a, b).then((res) => {
      if (live)
        setState(res.ok ? { key, data: res.data } : { key, error: res.error });
    });
    return () => {
      live = false;
    };
  }, [a, b, key]);
  const current = state && state.key === key ? state : null;

  return (
    <>
      <PageHeader
        title="Compare two videos"
        action={<ButtonLink href="/history">Back to history</ButtonLink>}
      />
      {!a || !b ? (
        <Card>
          <p className="text-sm text-slate-600">
            Choose two analyzed videos on the History page to compare them.
          </p>
        </Card>
      ) : current?.error ? (
        <Card>
          <p role="alert" className="text-sm text-red-700">
            Couldn&apos;t compare these videos. {current.error}
          </p>
        </Card>
      ) : !current ? (
        <LoadingState label="Comparing…" />
      ) : !current.data ? (
        <Card>
          <p className="text-sm text-slate-600">
            The comparison is in a format this page can&apos;t show.
          </p>
        </Card>
      ) : (
        <Result c={current.data} />
      )}
    </>
  );
}

function Result({ c }: { c: SessionComparison }) {
  return (
    <div className="space-y-6">
      <GroupLine c={c} />
      <div className="grid gap-4 sm:grid-cols-2">
        <SessionCard title="Earlier" s={c.previous} />
        <SessionCard title="Later" s={c.current} />
      </div>

      <Card title="What changed">
        <p className="mb-4 text-sm text-slate-600">{c.summary}</p>
        {/* Phase 10K: every measurement keeps its row, with its values and its own reason; an
            earlier API that ruled the pair out as a whole still only gives its reasons */}
        {(c.groupState !== "" || c.sessionReasons.length === 0) && (
          <ul className="divide-y divide-slate-100" data-compare-metrics>
            {c.metrics.map((m) => {
              const unit = unitLabel[m.unit] ?? m.unit;
              const value = (v: number | null) =>
                v === null
                  ? "not measured"
                  : `${formatMetric(v, m.unit)}${unit === "°" ? unit : ` ${unit}`}`;
              return (
                <li key={m.metricKey} className="py-4 first:pt-0 last:pb-0" data-compare-metric={m.metricKey} data-state={m.state}>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <h3 className="text-sm font-medium text-slate-900">
                      {m.label}
                    </h3>
                    <Badge tone={stateTone[m.state]}>
                      {stateLabel[m.state]}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-slate-600 tabular-nums">
                    {value(m.previous)} then, {value(m.current)} now
                    {m.change !== null
                      ? `: a difference of ${formatMetric(m.change, m.unit)}${unit === "°" ? unit : ` ${unit}`}${m.relativePct !== null ? ` (${m.relativePct > 0 ? "+" : ""}${m.relativePct.toFixed(1)}%)` : ""}.`
                      : "."}
                  </p>
                  {m.threshold !== null && (
                    <p className="mt-0.5 text-xs text-slate-500">
                      Differences under {formatMetric(m.threshold, m.unit)}
                      {unit === "°" ? unit : ` ${unit}`} can&apos;t be told from
                      measurement noise.
                    </p>
                  )}
                  {m.reasons.map((text) => (
                    <p key={text} className="mt-1 text-sm text-slate-600">
                      {text}
                    </p>
                  ))}
                </li>
              );
            })}
          </ul>
        )}
        <p className="mt-4 text-xs text-slate-500">
          &ldquo;Increased&rdquo; and &ldquo;decreased&rdquo; say which way a
          number moved. They don&apos;t say whether it is better, or why it
          moved.
        </p>
      </Card>
    </div>
  );
}

// The group condition first, in one line: same group, or what differs or is missing.
function GroupLine({ c }: { c: SessionComparison }) {
  if (!c.groupState) return null;
  if (c.groupState === "same")
    return (
      <p className="rounded-2xl bg-sky-50 px-4 py-3 text-sm text-sky-900 ring-1 ring-sky-100 dark:bg-sky-400/10 dark:text-[#e0f2fe] dark:ring-white/10" data-group-state="same">
        <span className="font-semibold">Same group: {c.groupLabel}.</span> Each measurement below says whether it can be
        compared.
      </p>
    );
  return (
    <div className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200 dark:bg-amber-400/10 dark:text-amber-200 dark:ring-amber-400/25" data-group-state={c.groupState}>
      <p className="font-semibold">
        {c.groupState === "different" ? "Different groups: nothing is compared." : "A swim is missing a detail: nothing is compared."}
      </p>
      <ul className="mt-1 space-y-0.5">
        {(c.groupDifferences.length ? c.groupDifferences : c.sessionReasons).map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      <p className="mt-1.5">
        {c.groupState === "incomplete" ? (
          <Link href="/progress#swim-details" className="font-semibold text-sky-700 hover:text-sky-900">
            Add the missing detail
          </Link>
        ) : (
          <Link href="/progress" className="font-semibold text-sky-700 hover:text-sky-900">
            Choose two swims of one group on Progress
          </Link>
        )}
      </p>
    </div>
  );
}

const isGrade = (g: string): g is QualityGrade =>
  g === "good" || g === "limited" || g === "insufficient";

function SessionCard({ title, s }: { title: string; s: SessionSummary }) {
  const rows: [string, string][] = [
    ["Date", shortDate(s.recordedAt) || "Not recorded"],
    ["Swim distance", s.swimDistanceM !== null ? `${s.swimDistanceM} m` : "Not recorded"],
    ["Stroke", s.stroke || "Not given"],
    ["Purpose", SWIM_KIND[s.swimType] ?? "Not specified"],
    ["Distance shown in the clip", s.distance || "Not given"],
    ["Pool length", s.poolLength || "Not given"],
    ["Filming angle", s.camera || "Not given"],
    [
      "Following the swimmer",
      isGrade(s.trackingGrade) ? gradeLabel[s.trackingGrade] : "Not recorded",
    ],
    [
      "Camera view",
      s.viewStatus === "changing"
        ? "Changed during the clip"
        : s.viewStatus === "steady"
          ? "Steady"
          : "Can't tell",
    ],
    [
      "Stroke rate",
      s.strokeRate !== null
        ? `${s.strokeRate.toFixed(1)} cycles/min`
        : "Not measured",
    ],
  ];
  return (
    <Card title={title}>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-slate-500">{label}</dt>
            <dd className="text-slate-900">{value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-sm">
        <Link
          href={`/history/${s.videoId}`}
          className="font-medium text-sky-700 hover:text-sky-900"
        >
          Open this video and its analysis
        </Link>
      </p>
    </Card>
  );
}
