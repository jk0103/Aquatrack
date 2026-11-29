"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import type { Advice } from "@/app/lib/advice";
import { loadAdvice } from "@/app/lib/adviceLoad";
import type { ProgressView } from "@/app/lib/history";
import { fetchProgress } from "@/app/lib/historyApi";
import { loadProfile, type Profile } from "@/app/lib/profile";
import { localIso, weekDates, type CalendarFeed, type TrainingOverview } from "@/app/lib/training";
import { fetchCalendar, fetchTraining } from "@/app/lib/trainingApi";
import type { VideoRecord } from "@/app/lib/videos";

// What Home reads besides the list of uploads. Every hook returns stored data as it is:
// nothing is computed here that the backend or the swimmer did not record.

// Today's date in the browser, or null while the page is still the server's HTML. The page
// is prerendered at build time (in UTC, on the build's day), so anything drawn from the
// clock during that first render would differ from what the browser computes and break
// hydration. Until the browser has taken over, the week is drawn without dates.
const noChange = () => () => {};
export function useToday(): string | null {
  return useSyncExternalStore(
    noChange,
    () => localIso(new Date()),
    () => null,
  );
}

// The swimmer's training overview and this week's calendar (the training API).
export function useTraining(uid: string | undefined, today: string | null) {
  const [view, setView] = useState<TrainingOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feed, setFeed] = useState<CalendarFeed | null>(null);
  const days = today ? weekDates(today) : [];
  const [from, to] = [days[0], days[6]];
  useEffect(() => {
    if (!uid || !from || !to) return;
    let live = true;
    fetchTraining().then((res) => {
      if (!live) return;
      if (res.ok) setView(res.data);
      else setError(res.error);
    });
    fetchCalendar(from, to).then((res) => live && res.ok && setFeed(res.data));
    return () => {
      live = false;
    };
  }, [uid, from, to]);
  return { view, feed, error, days };
}

// GET /progress: the comparable groups the backend builds from stored analyses. Asked again
// when the set of analysed swims changes. null: loading; "failed": the Progress page says why.
export function useProgress(uid: string | undefined, analyzedKey: string) {
  const [state, setState] = useState<{ key: string; data: ProgressView | "failed" } | null>(null);
  useEffect(() => {
    if (!uid || !analyzedKey) return;
    let live = true;
    fetchProgress().then(
      (res) => live && setState({ key: analyzedKey, data: res.ok && res.data ? res.data : "failed" }),
    );
    return () => {
      live = false;
    };
  }, [uid, analyzedKey]);
  // An answer for an older set of swims stays on screen until the new one arrives.
  return state?.data ?? null;
}

// The stored advice document of one analysed swim (never calls a model). undefined while
// it is being read; null when the swim has none or it cannot be shown.
const adviceKnown = new Map<string, Advice | null>();
export function useAdvice(video: VideoRecord | null): Advice | null | undefined {
  const adviceId = video?.status === "ready" ? video.latestAdviceId : null;
  const key = video && adviceId ? `${video.id}/${adviceId}` : "";
  const [loaded, setLoaded] = useState<{ key: string; advice: Advice | null } | null>(null);
  useEffect(() => {
    if (!key || !video || !adviceId || adviceKnown.has(key)) return;
    let live = true;
    loadAdvice(video.id, adviceId).then(
      (advice) => {
        adviceKnown.set(key, advice);
        if (live) setLoaded({ key, advice });
      },
      () => live && setLoaded({ key, advice: null }),
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key names the document
  }, [key]);
  if (!key) return null;
  if (adviceKnown.has(key)) return adviceKnown.get(key) ?? null;
  return loaded?.key === key ? loaded.advice : undefined;
}

// The swimmer's own saved profile (profiles/{uid}). undefined while loading.
export function useProfile(uid: string | undefined): Profile | null | undefined {
  const [profile, setProfile] = useState<Profile | null | undefined>(undefined);
  useEffect(() => {
    if (!uid) return;
    let live = true;
    loadProfile(uid).then(
      (p) => live && setProfile(p),
      () => live && setProfile(null),
    );
    return () => {
      live = false;
    };
  }, [uid]);
  return profile;
}
