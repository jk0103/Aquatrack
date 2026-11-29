"use client";

import { useId } from "react";

import { Disclosure } from "@/app/components/kit";
import { Chevron, Fold } from "@/app/components/training/Fold";
import {
  ActivityArt,
  BasisBadge,
  basisShort,
  categoryLabel,
  Chip,
  evidenceShort,
  linkClass,
} from "@/app/components/training/visuals";
import { Badge } from "@/app/components/ui";
import type { Activity, Recommendation, TrainingSource } from "@/app/lib/training";

// One activity from the curated library as a card: its diagram, what it is, and how it is
// labelled in the data (research-supported, coaching guidance or a general suggestion).
// With a `recommendation` it also says why it is suggested and on what basis; that reason
// is the planner's own sentence, never rewritten here. Opened, it shows the steps in order
// and, folded, why, the sources and the limits.
export function ActivityCard({
  activity,
  recommendation,
  sources,
  open,
  onToggle,
}: {
  activity: Activity | undefined;
  recommendation?: Recommendation;
  sources: Map<string, TrainingSource>;
  open: boolean;
  onToggle: () => void;
}) {
  const id = useId();
  const name = activity?.name ?? recommendation?.activity_name ?? "";
  const evidence = evidenceShort(recommendation?.evidence_class ?? activity?.evidence_class ?? null);
  const sourceIds = activity?.source_ids ?? recommendation?.source_ids ?? [];
  const limits = [
    ...(recommendation ? [...recommendation.assumptions, ...recommendation.limitations] : []),
    ...(activity?.limitations ?? []),
  ].filter((text, i, all) => all.indexOf(text) === i);
  const watch = recommendation?.watch_for || activity?.watch_for;
  const later = recommendation?.video_can_measure || activity?.video_can_measure;

  return (
    <article
      aria-labelledby={id}
      className="contents"
    >
      <div
        className={`aq-card relative mb-4 overflow-hidden ${
          open ? "outline-2 -outline-offset-1 outline-sky-500/70" : "aq-lift"
        }`}
      >
        <div className={`transition-opacity duration-200 ${activity?.not_offered && !open ? "opacity-70" : ""}`}>
        <ActivityArt category={activity?.category ?? ""} className="h-20 w-full rounded-none" />
        <div className="flex gap-3 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-500">
              {categoryLabel(activity?.category ?? "")}
              {activity ? ` · ${activity.min_minutes}–${activity.max_minutes} min` : ""}
            </p>
            <h3 id={id} className="text-base leading-snug font-semibold text-slate-900">
              <button
                type="button"
                onClick={onToggle}
                aria-expanded={open}
                className="rounded text-left after:absolute after:inset-0 after:rounded-[1.25rem] focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-sky-600"
              >
                {name}
              </button>
            </h3>
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {recommendation && <BasisBadge basis={recommendation.basis} />}
              {evidence && <Badge tone="slate">{evidence}</Badge>}
              {activity?.not_offered && <Badge tone="amber">Not available for you</Badge>}
            </div>
          </div>
          <Chevron open={open} />
        </div>
        <div className="-mt-2 px-4 pb-4">
          <p className="line-clamp-2 text-sm text-slate-600">
            {recommendation ? recommendation.reason : activity?.purpose}
          </p>
        </div>
        </div>
      </div>

      <Fold open={open} className="col-span-full">
        <div className="pb-4">
        <div className="aq-card px-4 pt-4 pb-4 sm:px-5 sm:pb-5">
          <div className="grid gap-x-8 gap-y-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div>
              <p className="text-sm font-semibold text-slate-900">{name}</p>
              <p className="mt-1 text-sm text-slate-700">
                {recommendation ? recommendation.reason : activity?.purpose}
              </p>
              {activity?.not_offered && (
                <p className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  {activity.not_offered}
                </p>
              )}
              {activity && activity.instructions.length > 0 && (
                <ol aria-label="Steps" className="mt-4 space-y-2.5">
                  {activity.instructions.map((text, i) => (
                    <li key={text} className="flex gap-3 text-sm text-slate-700">
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-sky-50 text-xs font-semibold text-sky-800 ring-1 ring-sky-600/20 ring-inset">
                        {i + 1}
                      </span>
                      <span className="pt-0.5">{text}</span>
                    </li>
                  ))}
                </ol>
              )}
              {activity && (
                <div className="mt-4 flex flex-wrap gap-1.5">
                  <Chip>
                    {activity.min_minutes}–{activity.max_minutes} min
                  </Chip>
                  {activity.intensity && <Chip>{activity.intensity}</Chip>}
                  {activity.equipment.map((e) => (
                    <Chip key={e}>{e.replace("_", " ")}</Chip>
                  ))}
                </div>
              )}
              {activity?.rest && <p className="mt-2 text-xs text-slate-500">Rest: {activity.rest}</p>}
            </div>

            <div className="space-y-2.5">
              <Disclosure title="Why, and what to notice" className="rounded-xl bg-slate-50">
                <dl className="space-y-2">
                  {recommendation && (
                    <div>
                      <dt className="font-medium text-slate-900">Basis</dt>
                      <dd>{basisShort(recommendation.basis)}</dd>
                    </div>
                  )}
                  {recommendation && recommendation.inputs_used.length > 0 && (
                    <div>
                      <dt className="font-medium text-slate-900">Used</dt>
                      <dd>{recommendation.inputs_used.join(", ")}</dd>
                    </div>
                  )}
                  {recommendation && recommendation.finding_titles.length > 0 && (
                    <div>
                      <dt className="font-medium text-slate-900">Finding</dt>
                      <dd>{recommendation.finding_titles.join("; ")}</dd>
                    </div>
                  )}
                  {activity && recommendation && (
                    <div>
                      <dt className="font-medium text-slate-900">Purpose</dt>
                      <dd>{activity.purpose}</dd>
                    </div>
                  )}
                  {watch && (
                    <div>
                      <dt className="font-medium text-slate-900">What you can notice</dt>
                      <dd>{watch}</dd>
                    </div>
                  )}
                  {later && (
                    <div>
                      <dt className="font-medium text-slate-900">What a later video can measure</dt>
                      <dd>{later}</dd>
                    </div>
                  )}
                </dl>
              </Disclosure>
              <Disclosure
                title="Sources and limits"
                hint={sourceIds.length ? undefined : "No source behind this one"}
                className="rounded-xl bg-slate-50"
              >
                {sourceIds.length > 0 && (
                  <ul className="mb-3 space-y-2.5">
                    {sourceIds.map((sid) => {
                      const s = sources.get(sid);
                      return s ? (
                        <li key={sid}>
                          {s.url ? (
                            <a href={s.url} target="_blank" rel="noreferrer" className={linkClass}>
                              {s.title}
                            </a>
                          ) : (
                            <span className="font-medium text-slate-900">{s.title}</span>
                          )}{" "}
                          <span className="text-slate-500">
                            ({s.publisher}
                            {s.year ? `, ${s.year}` : ""};{" "}
                            {s.read === "abstract" ? "abstract read" : "coaching page read"})
                          </span>
                          <span className="mt-0.5 block">{s.says}</span>
                          <span className="block text-slate-500">{s.limits}</span>
                        </li>
                      ) : null;
                    })}
                  </ul>
                )}
                <ul className="list-disc space-y-1 pl-5 text-slate-600">
                  {[...(activity?.safety ?? []), ...limits].map((text) => (
                    <li key={text}>{text}</li>
                  ))}
                </ul>
              </Disclosure>
            </div>
          </div>
        </div>
        </div>
      </Fold>
    </article>
  );
}
