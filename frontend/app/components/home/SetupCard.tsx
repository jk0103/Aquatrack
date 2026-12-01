"use client";

import Link from "next/link";

import { ChevronIcon } from "@/app/components/icons";
import { formatMinutes, formatSwimTime, goalLabel, levelLabel, type Profile } from "@/app/lib/profile";
import { DAY_OPTIONS } from "@/app/lib/training";

// What the swimmer told AquaTrack about themselves (their saved profile), as it shapes
// their plans and which findings come first. Their own words and numbers only.
export function SetupCard({ profile }: { profile: Profile }) {
  const goal = profile.primary_goal ?? profile.goals[0] ?? null;
  const otherGoals = profile.goals.filter((g) => g !== goal).length;
  const days = profile.training.days;
  const facts = [
    { label: "Level", value: levelLabel(profile.swim_level) },
    { label: "Sessions a week", value: String(profile.sessions_per_week) },
    { label: "Per session", value: formatMinutes(profile.minutes_per_day) },
  ];
  return (
    <Link
      href="/profile"
      className="aq-card aq-sky aq-lift group flex h-full flex-col p-4 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none sm:p-5"
    >
      <span className="mb-3 flex items-start justify-between gap-3">
        <span className="block text-lg leading-tight font-semibold text-slate-900">Your profile</span>
        <span className="inline-flex min-h-10 shrink-0 items-center gap-0.5 text-sm font-medium text-sky-700 group-hover:text-sky-900">
          Profile <ChevronIcon className="h-4 w-4" />
        </span>
      </span>

      <span className="aq-card-tint block px-3.5 py-3">
        <span className="block text-xs font-medium text-slate-500">Your goal</span>
        <span className="mt-0.5 block text-base font-semibold text-slate-900">
          {goal ? goalLabel(goal) : "None chosen"}
          {otherGoals > 0 && <span className="ml-1.5 text-xs font-medium text-slate-500">+{otherGoals} more</span>}
        </span>
        {profile.target && (
          <span className="mt-1 block text-xs text-slate-600">
            Your target: {profile.target.event} {formatSwimTime(profile.target.seconds)} ({profile.target.pool})
          </span>
        )}
      </span>

      <span className="mt-3 grid grid-cols-3 gap-2">
        {facts.map((f) => (
          <span key={f.label} className="min-w-0">
            <span className="block truncate text-xs font-medium text-slate-500">{f.label}</span>
            <span className="mt-0.5 block truncate font-[family-name:var(--font-display)] text-2xl leading-none font-semibold text-slate-900 tabular-nums">
              {f.value}
            </span>
          </span>
        ))}
      </span>

      {profile.pbs.length > 0 && (
        <span className="mt-4 block">
          <span className="block text-xs font-medium text-slate-500">Your best times</span>
          <span className="mt-1 block space-y-1">
            {profile.pbs.slice(0, 2).map((pb) => (
              <span key={`${pb.event}-${pb.pool}`} className="flex items-baseline justify-between gap-3 text-sm">
                <span className="truncate text-slate-700">
                  {pb.event} <span className="text-xs text-slate-500">({pb.pool})</span>
                </span>
                <span className="font-semibold text-slate-900 tabular-nums">{formatSwimTime(pb.seconds)}</span>
              </span>
            ))}
          </span>
        </span>
      )}

      {days.length > 0 && (
        <span className="mt-auto block pt-4">
          <span className="block text-xs font-medium text-slate-500">Your training days</span>
          <span className="mt-1.5 grid grid-cols-7 gap-1" role="img" aria-label={`Training days: ${DAY_OPTIONS.filter((d) => days.includes(d.value)).map((d) => d.label).join(", ")}`}>
            {DAY_OPTIONS.map((d) => (
              <span
                key={d.value}
                className={`flex h-8 items-center justify-center rounded-lg text-[11px] font-medium ${
                  days.includes(d.value) ? "bg-sky-700 text-white" : "bg-slate-100 text-slate-500"
                }`}
              >
                {d.label.slice(0, 2)}
              </span>
            ))}
          </span>
        </span>
      )}
    </Link>
  );
}
