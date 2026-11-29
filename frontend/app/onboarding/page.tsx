"use client";

import { useRouter } from "next/navigation";
import { onAuthStateChanged, type User } from "firebase/auth";
import { useEffect, useState, type FormEvent } from "react";

import { FormError } from "@/app/components/fields";
import { Logo } from "@/app/components/Logo";
import {
  BodyFields,
  GoalFields,
  LevelField,
  PbFields,
  TrainingFields,
} from "@/app/components/ProfileFields";
import { auth, describeFirebaseError } from "@/app/lib/firebase";
import {
  BODY_CHECKS,
  checkDraft,
  checkGoals,
  checkLevel,
  checkPbs,
  emptyDraft,
  fromDraft,
  saveProfile,
  TRAINING_CHECKS,
  type ProfileDraft,
} from "@/app/lib/profile";

const steps = [
  {
    title: "About you",
    Fields: BodyFields,
    check: (d: ProfileDraft) => checkDraft(d, BODY_CHECKS),
  },
  {
    title: "Your swimming",
    Fields: LevelField,
    check: checkLevel,
  },
  {
    title: "Your training",
    Fields: TrainingFields,
    check: (d: ProfileDraft) => checkDraft(d, TRAINING_CHECKS),
  },
  {
    title: "Personal bests",
    Fields: PbFields,
    check: checkPbs,
  },
  {
    title: "Your goals",
    Fields: GoalFields,
    check: checkGoals,
  },
];

// Profile survey shown right after signup. Answers are saved to the user's profile.
export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<ProfileDraft>(emptyDraft);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const { title, Fields, check } = steps[step];
  const last = step === steps.length - 1;

  useEffect(
    () =>
      onAuthStateChanged(auth, (u) => {
        if (u) setUser(u);
        else router.replace("/login");
      }),
    [router],
  );

  function set(changes: Partial<ProfileDraft>) {
    setDraft((d) => ({ ...d, ...changes }));
    setError(null);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    const problem = check(draft);
    if (problem) return setError(problem);
    if (!last) return setStep(step + 1);
    if (!user) return;

    setPending(true);
    try {
      await saveProfile(user.uid, fromDraft(draft));
    } catch (err) {
      setPending(false);
      return setError(describeFirebaseError(err));
    }
    router.replace("/");
  }

  return (
    <div className="flex min-h-screen flex-1 flex-col bg-background">
      <header className="px-4 py-5 sm:px-8">
        <Logo className="text-sky-800" />
      </header>

      <main className="flex flex-1 items-start justify-center px-4 pb-16 sm:items-center sm:px-8">
        <div className="aq-enter w-full max-w-xl">
          {/* The survey as a pool lane: one marker per step, filled up to this one. */}
          <ol className="relative mb-5 flex justify-between" aria-label="Survey steps">
            <span
              aria-hidden="true"
              className="absolute inset-x-4 top-4 border-t-[3px] border-dashed border-sky-200"
            />
            <span
              aria-hidden="true"
              className="absolute left-4 top-4 border-t-[3px] border-sky-600 transition-[width] duration-300"
              style={{ width: `calc((100% - 2rem) * ${step / (steps.length - 1)})` }}
            />
            {steps.map((s, i) => (
              <li
                key={s.title}
                aria-current={i === step ? "step" : undefined}
                className="relative flex w-8 flex-col items-center"
              >
                <span
                  className={`flex h-8 w-8 items-center justify-center rounded-full font-[family-name:var(--font-display)] text-base font-semibold transition-colors ${
                    i < step
                      ? "bg-sky-600 text-white"
                      : i === step
                        ? "bg-sky-700 text-white ring-4 ring-sky-600/20"
                        : "border-2 border-sky-200 bg-surface text-slate-500"
                  }`}
                >
                  {i + 1}
                </span>
                <span
                  className={`mt-1.5 hidden text-xs font-medium whitespace-nowrap sm:block ${i === step ? "text-sky-800" : "text-slate-500"}`}
                >
                  {s.title}
                </span>
              </li>
            ))}
          </ol>

          <form onSubmit={onSubmit} noValidate className="aq-card p-5 sm:p-7">
            <h1 className="text-3xl font-semibold tracking-tight text-slate-900">{title}</h1>
            <p className="text-sm text-slate-500 sm:hidden">
              Step {step + 1} of {steps.length}
            </p>

            <div key={step} className="aq-fade mt-4 space-y-4">
              <FormError message={error} />
              <Fields draft={draft} set={set} />
            </div>

            <div className="mt-6 flex items-center justify-between gap-3">
              {step > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setStep(step - 1);
                  }}
                  className="min-h-11 rounded-full px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                >
                  Back
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => router.replace("/")}
                  className="min-h-11 rounded-full px-4 text-sm font-semibold text-slate-500 hover:bg-slate-100"
                >
                  Skip for now
                </button>
              )}
              <button
                type="submit"
                disabled={pending}
                className="min-h-11 rounded-full bg-sky-700 px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-sky-800 focus:ring-4 focus:ring-sky-600/30 focus:outline-none disabled:opacity-70"
              >
                {pending
                  ? "Saving…"
                  : last
                    ? "Finish"
                    : "Continue"}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
}
