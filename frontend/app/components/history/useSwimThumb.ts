"use client";

import { doc, getDoc } from "firebase/firestore";
import { getDownloadURL, ref } from "firebase/storage";
import { useEffect, useRef, useState } from "react";

import { db, storage } from "@/app/lib/firebase";
import { adviceFramesId, parseAdviceFrames } from "@/app/lib/problemFrames";
import type { VideoRecord } from "@/app/lib/videos";

// A picture for a swim's card, taken from what is already stored: the first still frame the
// worker saved for that video's coaching (videos/{id}/frames/advice-{adviceId}). It is the
// swimmer's own frame, exactly as the result page shows it. Nothing is generated and the
// video is never downloaded. A video without stored frames has no picture.
//
// Cost for a card that comes on screen: one document read and one download link, then the
// one JPEG. A video with no advice costs nothing. Answers are kept for the session, "no
// frames" included, so going back to a list reads nothing again.

export type SwimThumb = {
  url: string;
  // Where the swimmer is in the frame (0-100, from that frame's own stored joints), so a
  // narrow crop keeps them in view.
  focusX: number;
};

const known = new Map<string, SwimThumb | null>();
const loading = new Map<string, Promise<SwimThumb | null>>();

async function read(videoId: string, adviceId: string): Promise<SwimThumb | null> {
  const snap = await getDoc(doc(db, "videos", videoId, "frames", adviceFramesId(adviceId)));
  const frames = snap.exists() ? parseAdviceFrames(snap.data()) : null;
  const first = frames?.suggestions.flatMap((s) => s.frames)[0];
  if (!first) return null;
  const url = await getDownloadURL(ref(storage, first.image));
  const xs = (first.skeleton?.joints ?? []).map((j) => j.at[0]);
  const mid = xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0.5;
  return { url, focusX: Math.round(Math.min(1, Math.max(0, mid)) * 100) };
}

function load(key: string, videoId: string, adviceId: string): Promise<SwimThumb | null> {
  let run = loading.get(key);
  if (!run) {
    run = read(videoId, adviceId).then(
      (thumb) => {
        known.set(key, thumb);
        return thumb;
      },
      () => {
        loading.delete(key); // a failed read is not an answer: the next visit asks again
        return null;
      },
    );
    loading.set(key, run);
  }
  return run;
}

// `tile` goes on the element the picture fills; the read starts when it nears the screen.
export function useSwimThumb(video: VideoRecord) {
  const adviceId = video.status === "ready" ? video.latestAdviceId : null;
  const key = adviceId ? `${video.id}/${adviceId}` : "";
  const tile = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState<{ key: string; thumb: SwimThumb | null } | null>(null);

  useEffect(() => {
    const el = tile.current;
    if (!key || !adviceId || !el || known.has(key)) return;
    let live = true;
    const start = () =>
      load(key, video.id, adviceId).then((thumb) => live && setLoaded({ key, thumb }));
    if (typeof IntersectionObserver === "undefined") {
      start();
      return () => {
        live = false;
      };
    }
    const seen = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        seen.disconnect();
        start();
      },
      { rootMargin: "200px" },
    );
    seen.observe(el);
    return () => {
      live = false;
      seen.disconnect();
    };
  }, [key, adviceId, video.id]);

  const thumb = !key ? null : (known.get(key) ?? (loaded?.key === key ? loaded.thumb : null));
  return { tile, thumb };
}
