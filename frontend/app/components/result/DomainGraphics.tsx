"use client";

import { Badge } from "@/app/components/ui";
import type { AnalysisV1, MetricV1, StrokeCycleV1 } from "@/app/lib/analysisV1";
import type { DomainView } from "@/app/lib/domains";
import { formatValue } from "@/app/lib/measureFormat";

// Phase 10K: a graphic per technique area, ahead of the text, so what is measured is understood
// at a glance. Two kinds, kept apart and labelled:
//  - a fixed explanatory diagram (body line, arm pull, leg line): what the number describes, on
//    a schematic swimmer. It is never the swimmer's pose and has no ideal angle, range or score;
//  - the swimmer's own data where it is stored: the timed stroke cycles of this clip, drawn at
//    their real times and durations (rhythm).
// The values next to a diagram are the stored measurements, with their status; a value that
// could not be measured is "—", never 0.

const KEYS: Record<string, string[]> = {
  body_position: ["body_line_angle", "head_height"],
  arm_technique: ["pull_depth", "elbow_angle_min", "catch_forearm_angle", "pull_path_variation"],
  kick_leg_position: ["leg_line_angle"],
  stroke_rhythm: ["stroke_rate", "cycle_duration", "rhythm_variation"],
};
const SHORT: Record<string, string> = {
  body_line_angle: "Body line",
  head_height: "Head vs trunk line",
  pull_depth: "Pull depth",
  elbow_angle_min: "Elbow bend (2D)",
  catch_forearm_angle: "Forearm at catch (2D)",
  pull_path_variation: "Pull path variation",
  leg_line_angle: "Legs vs trunk line",
  stroke_rate: "Stroke rate",
  cycle_duration: "Time per cycle",
  rhythm_variation: "Rhythm variation",
};

export function DomainGraphic({ domain, analysis }: { domain: DomainView; analysis: AnalysisV1 }) {
  const byKey = new Map(domain.metrics.map((m) => [m.key, m.metric]));
  const values = (KEYS[domain.id] ?? []).filter((k) => byKey.has(k));
  const picture =
    domain.id === "body_position" ? (
      <BodyDiagram />
    ) : domain.id === "arm_technique" ? (
      <ArmDiagram />
    ) : domain.id === "kick_leg_position" ? (
      <LegDiagram />
    ) : domain.id === "stroke_rhythm" ? (
      <CycleTimeline analysis={analysis} />
    ) : null;
  if (!picture) return null;
  return (
    <div
      data-domain-graphic={domain.id}
      className="mt-3 grid grid-cols-1 items-center gap-3 rounded-2xl bg-white/70 p-3 ring-1 ring-sky-100 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] dark:bg-white/5 dark:ring-white/10"
    >
      <figure className="min-w-0">{picture}</figure>
      {values.length > 0 && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-1">
          {values.map((k) => (
            <Value key={k} label={SHORT[k] ?? k} metric={byKey.get(k) ?? null} />
          ))}
        </dl>
      )}
    </div>
  );
}

function Value({ label, metric }: { label: string; metric: MetricV1 | null }) {
  const measured = !!metric && metric.value !== null && Number.isFinite(metric.value) && metric.status !== "unavailable";
  return (
    <div className="min-w-0" data-graphic-value={metric?.key ?? label}>
      <dt className="truncate text-[11px] font-medium text-slate-500">{label}</dt>
      <dd className="flex flex-wrap items-baseline gap-x-1.5">
        <span className={`font-display text-lg leading-tight font-semibold tabular-nums ${measured ? "text-slate-900" : "text-slate-400"}`}>
          {measured ? formatValue(metric!.value as number, metric!.unit) : "—"}
        </span>
        {measured && metric!.status === "limited" && <Badge tone="amber">Limited</Badge>}
        {!measured && <span className="text-[11px] text-slate-500">Not measurable</span>}
      </dd>
    </div>
  );
}

const Caption = ({ children }: { children: React.ReactNode }) => (
  <figcaption className="mt-1 text-[11px] leading-snug text-slate-500">{children}</figcaption>
);

// A schematic swimmer, side view: head, shoulder to hip (the trunk line), legs. Fixed; the same
// for everyone.
function Swimmer({ trunk = true }: { trunk?: boolean }) {
  return (
    <g aria-hidden="true" className="text-slate-400 dark:text-slate-500">
      <circle cx="46" cy="50" r="10" fill="currentColor" opacity="0.35" />
      {trunk && <line x1="62" y1="54" x2="150" y2="66" stroke="currentColor" strokeWidth="9" strokeLinecap="round" opacity="0.35" />}
    </g>
  );
}

function BodyDiagram() {
  return (
    <>
      <svg viewBox="0 0 240 112" className="h-auto w-full" aria-hidden="true">
        <line x1="10" y1="20" x2="230" y2="20" className="stroke-sky-300" strokeDasharray="5 5" strokeWidth="1.5" />
        <text x="12" y="14" className="fill-sky-600 text-[9px]">water surface</text>
        <Swimmer />
        <line x1="150" y1="66" x2="222" y2="74" className="stroke-slate-400/60" strokeWidth="7" strokeLinecap="round" />
        {/* level through the shoulder, and the trunk line: the body line angle is between them */}
        <line x1="60" y1="54" x2="200" y2="54" className="stroke-slate-500" strokeDasharray="3 4" strokeWidth="1.5" />
        <line x1="62" y1="54" x2="150" y2="66" className="stroke-sky-600" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M 120 54 A 58 58 0 0 1 119.5 62" className="stroke-amber-500" fill="none" strokeWidth="2.5" />
        <text x="126" y="51" className="fill-amber-700 text-[9px] font-semibold dark:fill-amber-300">body line</text>
        {/* the trunk line carried forward: the head is measured above or below it */}
        <line x1="62" y1="54" x2="24" y2="49" className="stroke-sky-600" strokeDasharray="2 3" strokeWidth="1.5" />
        <line x1="46" y1="51.5" x2="46" y2="40" className="stroke-amber-500" strokeWidth="2" />
        <text x="20" y="34" className="fill-amber-700 text-[9px] font-semibold dark:fill-amber-300">head</text>
      </svg>
      <Caption>Diagram, not your pose: the trunk line (shoulder to hip) against a level line, and the head above or below that line.</Caption>
    </>
  );
}

function ArmDiagram() {
  return (
    <>
      <svg viewBox="0 0 240 112" className="h-auto w-full" aria-hidden="true">
        <Swimmer />
        {/* the pull: hand path under the body, from the catch to the push */}
        <path d="M 30 62 C 60 100, 130 104, 170 74" className="stroke-sky-400" fill="none" strokeDasharray="4 4" strokeWidth="1.8" />
        <text x="150" y="104" className="fill-sky-600 text-[9px]">hand path</text>
        {/* shoulder, elbow, hand */}
        <polyline points="88,58 104,84 124,96" className="stroke-sky-600" fill="none" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        <circle cx="88" cy="58" r="3" className="fill-white stroke-sky-600" strokeWidth="2" />
        <circle cx="104" cy="84" r="3" className="fill-white stroke-sky-600" strokeWidth="2" />
        <circle cx="124" cy="96" r="3" className="fill-white stroke-sky-600" strokeWidth="2" />
        <path d="M 98 74 A 11 11 0 0 0 113 88" className="stroke-amber-500" fill="none" strokeWidth="2" />
        <text x="66" y="92" className="fill-amber-700 text-[9px] font-semibold dark:fill-amber-300">elbow</text>
        {/* depth: from the shoulder's level down to the hand */}
        <line x1="70" y1="58" x2="150" y2="58" className="stroke-slate-500" strokeDasharray="3 4" strokeWidth="1.2" />
        <line x1="138" y1="59" x2="138" y2="95" className="stroke-amber-500" strokeWidth="2" markerEnd="url(#aq-depth)" />
        <defs>
          <marker id="aq-depth" viewBox="0 0 10 10" refX="5" refY="9" markerWidth="5" markerHeight="5" orient="auto">
            <path d="M0 0 L10 0 L5 10 z" className="fill-amber-500" />
          </marker>
        </defs>
        <text x="143" y="80" className="fill-amber-700 text-[9px] font-semibold dark:fill-amber-300">depth</text>
      </svg>
      <Caption>Diagram, not your pose: the arm nearer the camera, its bend at the elbow, how deep the hand goes below the shoulder and how even its path is.</Caption>
    </>
  );
}

function LegDiagram() {
  return (
    <>
      <svg viewBox="0 0 240 112" className="h-auto w-full" aria-hidden="true">
        <Swimmer />
        {/* the trunk line carried on past the hip, and where the legs lie against it */}
        <line x1="62" y1="54" x2="150" y2="66" className="stroke-sky-600" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="150" y1="66" x2="230" y2="77" className="stroke-sky-600" strokeDasharray="3 4" strokeWidth="1.5" />
        <line x1="150" y1="66" x2="224" y2="90" className="stroke-slate-400/70" strokeWidth="7" strokeLinecap="round" />
        <line x1="150" y1="66" x2="224" y2="90" className="stroke-sky-500" strokeWidth="2" strokeLinecap="round" />
        <path d="M 196 72.5 A 46 46 0 0 1 193.5 80" className="stroke-amber-500" fill="none" strokeWidth="2.5" />
        <text x="174" y="104" className="fill-amber-700 text-[9px] font-semibold dark:fill-amber-300">legs vs trunk</text>
      </svg>
      <Caption>Diagram, not your pose: where the legs lie against the line of the trunk. A position, not the kick itself.</Caption>
    </>
  );
}

// The swimmer's own stroke cycles, as stored: the timed arm's cycles at their real times. A
// cycle that was not trusted is drawn hollow. Nothing is drawn that was not timed.
function CycleTimeline({ analysis }: { analysis: AnalysisV1 }) {
  const arm = analysis.coverage?.cycles.arm ?? null;
  const cycles: StrokeCycleV1[] = analysis.stroke.cycles
    .filter((c) => (!arm || c.arm === arm) && Number.isFinite(c.start) && Number.isFinite(c.end) && c.end > c.start)
    .sort((a, b) => a.start - b.start);
  if (cycles.length === 0)
    return (
      <p className="rounded-xl border border-dashed border-sky-200 px-3 py-4 text-center text-xs text-slate-500 dark:border-white/15">
        No stroke cycle could be timed in this clip, so there is nothing to draw.
      </p>
    );
  const t0 = cycles[0].start;
  const t1 = cycles[cycles.length - 1].end;
  const W = 240;
  const x = (t: number) => 6 + ((t - t0) / Math.max(t1 - t0, 1e-6)) * (W - 12);
  const trusted = cycles.filter((c) => c.trusted);
  const label = `${cycles.length} stroke cycle${cycles.length === 1 ? "" : "s"} of the ${arm ?? ""} arm timed: ${cycles
    .map((c) => `${c.duration.toFixed(2)} s${c.trusted ? "" : " (not trusted)"}`)
    .join(", ")}`;
  return (
    <>
      <svg viewBox={`0 0 ${W} 64`} className="h-auto w-full" role="img" aria-label={label} data-cycle-timeline>
        <line x1="6" y1="44" x2={W - 6} y2="44" className="stroke-slate-300" strokeWidth="1" />
        {cycles.map((c, i) => {
          const a = x(c.start) + 1;
          const b = x(c.end) - 1;
          return (
            <g key={`${c.start}-${i}`}>
              <rect
                x={a}
                y="30"
                width={Math.max(b - a, 2)}
                height="12"
                rx="3"
                className={c.trusted ? "fill-sky-500/70 stroke-sky-600" : "fill-none stroke-slate-400"}
                strokeDasharray={c.trusted ? undefined : "3 2"}
                strokeWidth="1.2"
              />
              {b - a > 26 && (
                <text x={(a + b) / 2} y="24" textAnchor="middle" className="fill-slate-600 text-[9px] tabular-nums dark:fill-slate-300">
                  {c.duration.toFixed(2)} s
                </text>
              )}
            </g>
          );
        })}
        <text x="6" y="58" className="fill-slate-500 text-[9px] tabular-nums">{t0.toFixed(1)} s</text>
        <text x={W - 6} y="58" textAnchor="end" className="fill-slate-500 text-[9px] tabular-nums">{t1.toFixed(1)} s</text>
      </svg>
      <Caption>
        Your clip: each bar is one timed stroke cycle of the {arm ?? "timed"} arm, at its real time.
        {trusted.length < cycles.length ? " Hollow bars were not trusted and are left out of the numbers." : ""}
      </Caption>
    </>
  );
}
