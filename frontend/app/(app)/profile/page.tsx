"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";

import { useUser } from "@/app/components/AppShell";
import { FormError } from "@/app/components/fields";
import { UserIcon } from "@/app/components/icons";
import { EmptyState, HeroPanel, Metric, PageIntro } from "@/app/components/kit";
import { DeleteAccount } from "@/app/components/profile/DeleteAccount";
import {
  BodyFields,
  GoalFields,
  LevelField,
  PbFields,
  TrainingFields,
} from "@/app/components/ProfileFields";
import { LoadingState } from "@/app/components/ui";
import { describeFirebaseError } from "@/app/lib/firebase";
import {
  BODY_CHECKS,
  checkDraft,
  checkGoals,
  checkLevel,
  checkPbs,
  emptyDraft,
  formatMinutes,
  formatSwimTime,
  fromDraft,
  goalLabel,
  levelLabel,
  loadProfile,
  saveProfile,
  toDraft,
  TRAINING_CHECKS,
  type Profile,
  type ProfileDraft,
} from "@/app/lib/profile";
import { listVideos, videoDate } from "@/app/lib/videos";

// What the swimmer has stored: counted from their own uploads, nothing estimated.
type Activity = { uploads: number; analyzed: number; latest: Date | null };

export default function ProfilePage() {
  const user = useUser();
  // undefined while loading, null when the survey hasn't been filled in.
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ProfileDraft>(emptyDraft);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  // null while loading or when the uploads couldn't be read: then no numbers are shown.
  const [activity, setActivity] = useState<Activity | null>(null);

  const uid = user?.uid;
  useEffect(() => {
    if (!uid) return;
    loadProfile(uid)
      .then(setProfile)
      .catch((err) => setLoadError(describeFirebaseError(err)));
    listVideos(uid)
      .then((videos) =>
        setActivity({
          uploads: videos.length,
          analyzed: videos.filter((v) => v.status === "ready").length,
          latest: videos
            .map(videoDate)
            .reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null),
        }),
      )
      .catch(() => setActivity(null));
  }, [uid]);

  const name = user?.name ?? "";
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

  function startEditing() {
    setDraft(profile ? toDraft(profile) : emptyDraft);
    setError(null);
    setEditing(true);
  }

  function set(changes: Partial<ProfileDraft>) {
    setDraft((d) => ({ ...d, ...changes }));
    setError(null);
  }

  async function onSave(event: FormEvent) {
    event.preventDefault();
    if (pending || !uid) return;
    const problem =
      checkDraft(draft, BODY_CHECKS) ??
      checkLevel(draft) ??
      checkDraft(draft, TRAINING_CHECKS) ??
      checkPbs(draft) ??
      checkGoals(draft);
    if (problem) return setError(problem);

    setPending(true);
    const saved = fromDraft(draft);
    try {
      await saveProfile(uid, saved);
    } catch (err) {
      return setError(describeFirebaseError(err));
    } finally {
      setPending(false);
    }
    setProfile(saved);
    setEditing(false);
  }

  return (
    <div className="aq-stagger space-y-4 sm:space-y-5">
      <PageIntro
        title={editing ? "Edit profile" : "Profile"}
        action={
          !editing &&
          profile && (
            <button
              type="button"
              onClick={startEditing}
              className="min-h-10 rounded-full border border-slate-300 bg-surface px-4 text-sm font-semibold text-slate-700 transition hover:border-sky-400 hover:text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
            >
              Edit profile
            </button>
          )
        }
      />

      {!editing && (
        <HeroPanel
          image="lanes"
          side="right"
          position="80% 62%"
          aria-label="Your account"
          className="flex flex-wrap items-center gap-x-10 gap-y-6 px-5 py-9 sm:px-8"
        >
          <div className="flex min-w-0 flex-1 basis-64 items-center gap-4 sm:basis-80">
            <span className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full bg-white/15 font-[family-name:var(--font-display)] text-2xl font-semibold ring-2 ring-white/30">
              {initials}
            </span>
            <div className="min-w-0">
              <p className="truncate font-[family-name:var(--font-display)] text-2xl font-semibold tracking-wide">
                {name}
              </p>
              {user?.email && user.email !== name && (
                <p className="truncate text-sm text-sky-100/80">{user.email}</p>
              )}
              {profile && (
                <span className="mt-2 inline-block rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-medium">
                  {levelLabel(profile.swim_level)} swimmer
                </span>
              )}
            </div>
          </div>
          {activity && (
            <div className="aq-hero-inset aq-fade flex gap-7 bg-[#04213f]/60! px-4 py-3.5 sm:gap-9 sm:px-5">
              <Metric onDeep label="Videos uploaded" value={activity.uploads} />
              <Metric onDeep label="Analyzed" value={activity.analyzed} />
              {activity.latest && (
                <Metric
                  onDeep
                  label="Latest swim"
                  value={activity.latest.toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                  })}
                />
              )}
            </div>
          )}
        </HeroPanel>
      )}

      {loadError ? (
        <FormError message={loadError} />
      ) : profile === undefined ? (
        <LoadingState label="Loading your profile…" />
      ) : editing ? (
        <form onSubmit={onSave} noValidate className="max-w-3xl space-y-4">
          <FormError message={error} />
          <Group title="About you">
            <BodyFields draft={draft} set={set} />
          </Group>
          <Group title="Your swimming">
            <LevelField draft={draft} set={set} />
          </Group>
          <Group title="Your training">
            <TrainingFields draft={draft} set={set} />
          </Group>
          <Group title="Personal bests">
            <PbFields draft={draft} set={set} />
          </Group>
          <Group title="Your goals">
            <GoalFields draft={draft} set={set} />
          </Group>
          <div className="sticky bottom-20 z-10 flex justify-end gap-2 rounded-full border border-slate-200 bg-surface/95 p-2 shadow-lg backdrop-blur sm:bottom-4">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="min-h-11 rounded-full px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={pending}
              className="min-h-11 rounded-full bg-sky-700 px-5 text-sm font-semibold text-white transition hover:bg-sky-800 disabled:opacity-60"
            >
              {pending ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
      ) : profile === null ? (
        <EmptyState
          icon={<UserIcon className="h-6 w-6" />}
          title="No swimming profile yet"
          lead="A one-minute survey: your level, training and goals."
          href="/onboarding"
          action="Start the survey"
        />
      ) : (
        <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
          <Group title="Swimming profile" className="lg:col-span-2">
            <div className="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
              <Metric label="Level" value={levelLabel(profile.swim_level)} />
              <Metric label="Times a week" value={profile.sessions_per_week} />
              <Metric label="Time per day" value={formatMinutes(profile.minutes_per_day)} />
              <Metric label="Age" value={profile.age} />
              <Metric label="Height" value={profile.height_cm} unit="cm" />
              <Metric label="Weight" value={profile.weight_kg} unit="kg" />
            </div>
          </Group>

          <Group title="Personal bests" note="Times you entered">
            {profile.pbs.length ? (
              <ul className="divide-y divide-slate-100">
                {profile.pbs.map((pb) => (
                  <li
                    key={`${pb.event}|${pb.pool}`}
                    className="flex items-baseline justify-between gap-4 py-2 first:pt-0 last:pb-0"
                  >
                    <span className="min-w-0 text-sm text-slate-600">
                      {pb.event} <span className="text-slate-500">· {pb.pool}</span>
                    </span>
                    <span className="font-[family-name:var(--font-display)] text-2xl font-semibold text-slate-900 tabular-nums">
                      {formatSwimTime(pb.seconds)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">None added.</p>
            )}
          </Group>

          <Group title="Goals">
            {profile.goals.length ? (
              <ul className="flex flex-wrap gap-2">
                {profile.goals.map((g) => (
                  <li
                    key={g}
                    className={`rounded-full px-3 py-1 text-sm font-medium ${
                      g === profile.primary_goal
                        ? "bg-sky-700 text-white"
                        : "bg-sky-50 text-sky-800"
                    }`}
                  >
                    {goalLabel(g)}
                    {g === profile.primary_goal ? " · main goal" : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-slate-500">None chosen.</p>
            )}
            {profile.target && (
              <p className="mt-3 text-sm text-slate-600">
                Aiming for{" "}
                <span className="font-semibold text-slate-900 tabular-nums">
                  {formatSwimTime(profile.target.seconds)}
                </span>{" "}
                in the {profile.target.event} ({profile.target.pool}).
              </p>
            )}
            {profile.weak_note && (
              <p className="mt-2 text-sm text-slate-600">Your note: {profile.weak_note}</p>
            )}
            {profile.goals.length > 0 && (
              <p className="mt-3 text-xs text-slate-500">
                Goals set what is shown first. They don&apos;t make something measurable that
                a video can&apos;t show.
              </p>
            )}
          </Group>
        </div>
      )}

      {!editing && <DeleteAccount />}
    </div>
  );
}

function Group({
  title,
  note,
  className = "",
  children,
}: {
  title: string;
  note?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`aq-card p-4 sm:p-5 ${className}`}>
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        {note && <span className="text-xs text-slate-500">{note}</span>}
      </div>
      {children}
    </section>
  );
}
