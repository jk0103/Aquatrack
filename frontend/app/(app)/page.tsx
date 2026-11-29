"use client";

import Link from "next/link";

import { useUser } from "@/app/components/AppShell";
import { useUploads } from "@/app/components/history/useUploads";
import { FilmingGuide, HowItWorks } from "@/app/components/home/FirstSwim";
import { LatestAnalysis, UploadState } from "@/app/components/home/LatestAnalysis";
import { CardSkeleton } from "@/app/components/home/parts";
import { ProgressEmpty, ProgressSnapshot } from "@/app/components/home/ProgressSnapshot";
import { PendingRow, RecentSwims } from "@/app/components/home/RecentSwims";
import { SetupCard } from "@/app/components/home/SetupCard";
import { TrainingCard } from "@/app/components/home/TrainingCard";
import {
  useProfile,
  useProgress,
  useToday,
  useTraining,
} from "@/app/components/home/useHomeData";
import { ChevronIcon, UploadIcon, VideoIcon } from "@/app/components/icons";
import { HeroPanel } from "@/app/components/kit";

// Home: the swimmer's overview, built only from their own stored data. A hero with the one
// action; the latest analysis; their measurements (a trend once two swims are comparable);
// the training week; their other recent swims or their profile. Each card leads to its page.
// A card is drawn only for what exists: an account with one swim gets that swim's real
// numbers, never a placeholder chart or invented values.
export default function HomePage() {
  const user = useUser();
  // An account without a display name is known by its email, which is not a greeting.
  const firstName = user?.name.includes("@") ? "" : user?.name.split(" ")[0];
  const { uploads, loadError } = useUploads(user?.uid);
  const today = useToday();
  const training = useTraining(user?.uid, today);
  const profile = useProfile(user?.uid);

  const analyzed = (uploads ?? []).filter((v) => v.status === "ready");
  const latest = analyzed[0] ?? null;
  const running = (uploads ?? []).filter((v) => v.status === "queued" || v.status === "analyzing");
  const newest = uploads?.[0] ?? null;
  const empty = uploads !== null && uploads.length === 0;
  // The card under the hero is the latest analysis, or the newest upload while nothing has
  // been analysed. Every upload is linked once on this page.
  const featured = latest ?? newest;
  // The newest upload when it has no result (waiting, running, failed, cancelled or never
  // started) is what the swimmer will want to open; otherwise an older one still running.
  const waiting = newest && newest.status !== "ready" ? newest : (running[0] ?? null);
  const pending = waiting && waiting.id !== featured?.id ? waiting : null;
  const alsoRunning = running.filter((v) => v.id !== pending?.id && v.id !== featured?.id).length;
  const others = (uploads ?? [])
    .filter((v) => v.id !== featured?.id && v.id !== pending?.id)
    .slice(0, 4);

  const progress = useProgress(user?.uid, analyzed.map((v) => v.id).join(","));
  // A checkpoint stored with the swimmer's feedback: what to film next. Shown when nothing
  // else is waiting for them.
  const checkpoint =
    !pending && latest && progress && progress !== "failed" ? (progress.openCheckpoints[0] ?? null) : null;

  const showProfile = !!profile && (empty || others.length < 3);
  const side = others.length > 0 || showProfile;

  return (
    <div className="aq-stagger space-y-5 lg:space-y-6">
      <HeroPanel
        image="freestyle"
        position="78% 42%"
        className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-center lg:gap-10"
      >
        <div className="min-w-0">
          <h1 className="text-4xl font-semibold tracking-tight text-white sm:text-5xl">
            {firstName ? `Welcome back, ${firstName}` : "Welcome back"}
          </h1>
          <p className="mt-2 text-sky-50/90">
            {uploads === null ? (
              loadError ? (
                "\u00a0" // the reason is said once, below
              ) : (
                "Loading your swims…"
              )
            ) : empty ? (
              "No swims yet. Start with one freestyle length, filmed under water from the side."
            ) : (
              <Link
                href="/history"
                className="tap-target -my-2 inline-flex min-h-10 items-center gap-1 rounded-lg hover:text-white focus-visible:ring-2 focus-visible:ring-white focus-visible:outline-none"
              >
                {`${uploads.length} ${uploads.length === 1 ? "swim" : "swims"} · ${analyzed.length} analyzed`}
                <ChevronIcon className="h-4 w-4" />
              </Link>
            )}
          </p>
          <Link
            href="/analyze"
            className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-full bg-white px-6 text-sm font-semibold text-[#075985] shadow-md transition duration-200 hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a4a7c] focus-visible:outline-none"
          >
            <UploadIcon className="h-4 w-4" />
            Analyze a swim
          </Link>
        </div>
        {empty && (
          <div className="aq-hero-inset p-5">
            <HowItWorks />
          </div>
        )}
      </HeroPanel>

      {loadError && (
        <p role="alert" className="text-sm text-red-700">
          Couldn&apos;t load your uploads. {loadError}
        </p>
      )}

      {pending && <PendingRow video={pending} more={alsoRunning} />}
      {checkpoint && (
        <Link
          href="/progress"
          className="aq-card-tint aq-lift group flex min-h-14 items-center gap-3 px-4 py-3 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none sm:px-5"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-sky-700 shadow-sm dark:bg-white/10">
            <VideoIcon className="h-4 w-4" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-slate-900">
              Next video checkpoint: {checkpoint.title}
            </span>
            {checkpoint.whatToFilm && (
              <span className="block truncate text-xs text-slate-600">{checkpoint.whatToFilm}</span>
            )}
          </span>
          <ChevronIcon className="h-4 w-4 shrink-0 text-slate-500 group-hover:text-sky-700" />
        </Link>
      )}

      <div className="grid items-stretch gap-5 md:grid-cols-2 lg:grid-cols-12 lg:gap-6">
        {uploads === null && !loadError ? (
          <>
            <CardSkeleton className="min-h-64 md:col-span-2 lg:col-span-7" />
            <CardSkeleton className="min-h-64 lg:col-span-5" />
          </>
        ) : empty ? (
          <>
            <div className="min-w-0 md:col-span-2 lg:col-span-7">
              <FilmingGuide />
            </div>
            <div className="min-w-0 md:col-span-2 lg:col-span-5">
              <ProgressEmpty />
            </div>
          </>
        ) : featured ? (
          <>
            <div className="min-w-0 md:col-span-2 lg:col-span-7">
              {latest ? <LatestAnalysis video={latest} /> : <UploadState video={featured} />}
            </div>
            <div className="min-w-0 lg:col-span-5">
              {latest ? (
                <ProgressSnapshot latest={latest} analyzed={analyzed.length} progress={progress} />
              ) : (
                <ProgressEmpty />
              )}
            </div>
          </>
        ) : null}

        <div
          className={`min-w-0 ${empty && profile ? "lg:col-span-7" : side && !empty ? "lg:col-span-7" : "md:col-span-2 lg:col-span-12"}`}
        >
          <TrainingCard
            today={today}
            days={training.days}
            view={training.view}
            feed={training.feed}
            error={training.error}
          />
        </div>
        {empty && profile && (
          <div className="min-w-0 lg:col-span-5">
            <SetupCard profile={profile} />
          </div>
        )}
        {!empty && side && (
          <div className="flex min-w-0 flex-col gap-5 md:col-span-2 md:flex-row lg:col-span-5 lg:flex-col lg:gap-6">
            {others.length > 0 && (
              <div className="min-w-0 flex-1">
                <RecentSwims videos={others} total={uploads?.length ?? others.length} />
              </div>
            )}
            {showProfile && profile && (
              <div className="min-w-0 flex-1">
                <SetupCard profile={profile} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
