"use client";

import { useEffect, useState } from "react";

import { describeFirebaseError } from "@/app/lib/firebase";
import { listVideos, type VideoRecord } from "@/app/lib/videos";

// How often a list looks again while one of its videos is waiting or being analysed.
const REFRESH_MS = 8_000;

// The swimmer's uploads, newest first; null while loading. A list is read once, except
// while a video on it is waiting or being analysed: then it is read again every few
// seconds (only while the tab is visible), so a card does not keep saying "Analyzing"
// after the result is there. A refresh that fails is skipped; the list keeps what it had.
export function useUploads(uid: string | undefined) {
  const [uploads, setUploads] = useState<VideoRecord[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!uid) return;
    let live = true;
    listVideos(uid)
      .then((videos) => live && setUploads(videos))
      .catch((err) => live && setLoadError(describeFirebaseError(err)));
    return () => {
      live = false;
    };
  }, [uid]);

  const waiting = (uploads ?? []).some((v) => v.status === "queued" || v.status === "analyzing");
  useEffect(() => {
    if (!uid || !waiting) return;
    let live = true;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      listVideos(uid)
        .then((videos) => live && setUploads(videos))
        .catch(() => {});
    }, REFRESH_MS);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [uid, waiting]);

  return { uploads, loadError };
}
