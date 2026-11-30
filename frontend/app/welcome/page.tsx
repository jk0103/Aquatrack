import type { Metadata } from "next";
import Link from "next/link";

import { ChevronIcon } from "@/app/components/icons";
import { AnalysisPreview } from "@/app/components/landing/AnalysisPreview";
import { FeatureSummary } from "@/app/components/landing/FeatureCards";
import { FeatureStory } from "@/app/components/landing/FeatureStory";
import { ProcessLane } from "@/app/components/landing/ProcessLane";
import { Reveal } from "@/app/components/landing/Reveal";
import { WaveDivider } from "@/app/components/landing/WaveDivider";
import { WaveHero } from "@/app/components/landing/WaveHero";
import { Logo } from "@/app/components/Logo";
import { ThemeToggle } from "@/app/components/ThemeToggle";

export const metadata: Metadata = {
  title: "Aquatrack: see your stroke",
  description:
    "Turn one swim video into clear feedback on what to change next. Free swim technique analysis from your own underwater footage.",
};

// The public front page. It shows no results from any swim: what the app does, the tools in
// it, how to use it well, and facts about the service. The picture of the analysis screen is
// an illustration and says so (AnalysisPreview).

const analysis = [
  {
    title: "Tracks every pull",
    note: "Your joints, followed through each stroke.",
  },
  {
    title: "Measures your stroke",
    note: "Each number marked with how sure it is.",
  },
  { title: "Shows the frame", note: "Where it happens, in your own swim." },
  { title: "Gives you a drill", note: "One focus at a time." },
];

const promises = [
  {
    value: "100%",
    label: "Measured, never guessed",
    note: "A number appears only when your video supports it.",
  },
  {
    value: "1:1",
    label: "Compared only with you",
    note: "Never ranked against other swimmers.",
  },
  {
    value: "Yours",
    label: "Private videos",
    note: "Only you can see them. Delete any swim at any time.",
  },
  {
    value: "Free",
    label: "Now and always",
    note: "A noncommercial student project. No ads.",
  },
];

export default function WelcomePage() {
  return (
    <div className="relative isolate flex min-h-screen flex-1 flex-col bg-slate-50 transition-colors duration-300">
      <Backdrop />

      <header className="fixed inset-x-0 top-0 z-40 border-b border-slate-200/50 bg-surface/60 backdrop-blur-md">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <Link
            href="/welcome"
            className="text-sky-800"
            aria-label="Aquatrack home"
          >
            <Logo />
          </Link>
          <nav
            className="flex items-center gap-2 sm:gap-3"
            aria-label="Account"
          >
            <ThemeToggle className="hidden sm:flex" />
            <Link
              href="/login"
              className="inline-flex min-h-10 items-center rounded-full px-3 text-sm font-medium text-slate-700 transition hover:text-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:outline-none"
            >
              Log in
            </Link>
            <Link
              href="/signup"
              className="inline-flex min-h-10 items-center rounded-full bg-sky-700 px-4 text-sm font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-sky-800 focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              Get started
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <WaveHero />

        {/* The main tool, on the deep water the hero ended in */}
        <section
          aria-labelledby="analysis-title"
          className="aq-deep-water text-white"
        >
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 pt-6 pb-10 sm:px-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:items-center lg:gap-14 lg:pt-8">
            <div>
              <Reveal>
                <p className="text-xs font-semibold tracking-[0.2em] text-sky-200 uppercase">
                  The main tool
                </p>
                <h2
                  id="analysis-title"
                  className="mt-3 text-5xl leading-none font-semibold sm:text-6xl"
                >
                  Video analysis
                </h2>
                <p className="mt-3 max-w-md text-lg text-sky-100/85">
                  One length, filmed under water from the side.
                </p>
              </Reveal>
              <Reveal
                as="ul"
                className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-1"
              >
                {analysis.map((a, i) => (
                  <li key={a.title} className="flex items-baseline gap-4">
                    <span className="font-[family-name:var(--font-display)] text-3xl leading-none font-semibold text-sky-300 tabular-nums">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span>
                      <span className="block font-[family-name:var(--font-display)] text-2xl leading-tight font-semibold">
                        {a.title}
                      </span>
                      <span className="block text-sm text-sky-100/75">
                        {a.note}
                      </span>
                    </span>
                  </li>
                ))}
              </Reveal>
            </div>
            {/* The picture comes after the words. */}
            <Reveal className="aq-reveal-late">
              <AnalysisPreview />
            </Reveal>
          </div>
        </section>
        <WaveDivider />

        {/* Key features: one at a time, then all six */}
        <section aria-labelledby="features-title">
          <FeatureStory
            heading={
              <SectionHead
                id="features-title"
                kicker="Everything in one place"
                title="What you can do"
              />
            }
          />
          <div className="mx-auto w-full max-w-6xl px-4 pb-6 sm:px-8">
            <Reveal>
              <p className="text-xs font-semibold tracking-[0.2em] text-sky-700 uppercase">
                All six, at a glance
              </p>
            </Reveal>
            <div className="mt-4">
              <FeatureSummary />
            </div>
          </div>
        </section>

        <div className="mx-auto w-full max-w-6xl space-y-20 px-4 pt-10 pb-12 sm:px-8 lg:space-y-24">
          {/* The process */}
          <section aria-labelledby="process-title">
            <SectionHead
              id="process-title"
              kicker="How it works"
              title="Four steps, then repeat"
            />
            <p className="mt-3 max-w-xl text-lg text-slate-600">
              From a new account to a stroke you can see improving.
            </p>
            <div className="mt-12">
              <ProcessLane />
            </div>
          </section>

          {/* What you can count on */}
          <section aria-labelledby="promise-title">
            <SectionHead
              id="promise-title"
              kicker="Honest by design"
              title="What you can count on"
            />
            <Reveal
              as="ul"
              className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:gap-5"
            >
              {promises.map((p) => (
                <li key={p.label} className="aq-card-tint p-5">
                  <span className="block font-[family-name:var(--font-display)] text-4xl leading-none font-semibold text-sky-700">
                    {p.value}
                  </span>
                  <span className="mt-3 block font-semibold text-slate-900">
                    {p.label}
                  </span>
                  <span className="mt-0.5 block text-sm text-slate-600">
                    {p.note}
                  </span>
                </li>
              ))}
            </Reveal>
          </section>
        </div>

        {/* Closing call, back in deep water */}
        <WaveDivider flip className="aq-pool-deep" />
        <section className="aq-deep-water aq-pool-deep text-white">
          <Reveal className="mx-auto flex w-full max-w-6xl flex-col items-start gap-6 px-4 pt-6 pb-16 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div>
              <h2 className="text-4xl font-semibold sm:text-5xl">
                Your next length starts here.
              </h2>
              <p className="mt-2 text-sky-100/85">
                Make an account, film a length, and see your stroke.
              </p>
            </div>
            <Link
              href="/signup"
              className="inline-flex min-h-12 shrink-0 items-center gap-2 rounded-full bg-white px-6 text-sm font-semibold text-[#075985] shadow-md transition duration-200 hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a4a7c] focus-visible:outline-none"
            >
              Create a free account
              <ChevronIcon className="h-4 w-4" />
            </Link>
          </Reveal>
          <footer className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 border-t border-white/15 px-4 py-6 text-xs text-sky-100/70 sm:px-8">
            <span>
              Aquatrack · a free, noncommercial student research project
            </span>
            <span className="flex items-center gap-4">
              <ThemeToggle className="sm:hidden" />
              <a href="/images/hero/CREDITS.md" className="hover:text-white">
                Photo credits
              </a>
            </span>
          </footer>
        </section>
      </main>
    </div>
  );
}

function SectionHead({
  id,
  kicker,
  title,
}: {
  id: string;
  kicker: string;
  title: string;
}) {
  return (
    <div>
      <p className="text-xs font-semibold tracking-[0.2em] text-sky-700 uppercase">
        {kicker}
      </p>
      <h2
        id={id}
        className="mt-2 text-4xl font-semibold text-slate-900 sm:text-5xl"
      >
        {title}
      </h2>
    </div>
  );
}

// The same soft water colour as inside the app, so the frosted panels have something to blur.
function Backdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden"
    >
      <div className="absolute top-[-8%] left-[18%] h-[440px] w-[440px] rounded-full bg-sky-300/25 blur-3xl dark:bg-sky-500/10" />
      <div className="absolute top-[35%] right-[-6%] h-[480px] w-[480px] rounded-full bg-cyan-300/20 blur-3xl dark:bg-cyan-400/[0.06]" />
      <div className="absolute bottom-[-10%] left-[-4%] h-[400px] w-[400px] rounded-full bg-indigo-300/15 blur-3xl dark:bg-indigo-500/[0.08]" />
    </div>
  );
}
