import { doc, getDoc } from "firebase/firestore";
import { getDownloadURL, ref } from "firebase/storage";

import { db, storage } from "@/app/lib/firebase";
import {
  adviceFramesId,
  parseAdviceFrames,
  parseProblemFrames,
  type AdviceFrames,
  type ProblemFrame,
  type ProblemFrames,
} from "@/app/lib/problemFrames";

export type LoadedFrames = ProblemFrames & { urls: Record<string, string> };

// The frames chosen for one feedback document, with a link for each image. null when the
// worker has not stored any for this feedback (an older analysis, or a re-run without video).
export async function loadProblemFrames(
  videoId: string,
  feedbackId: string,
): Promise<LoadedFrames | null> {
  const snap = await getDoc(doc(db, "videos", videoId, "frames", feedbackId));
  const parsed = snap.exists() ? parseProblemFrames(snap.data()) : null;
  if (!parsed) return null;
  const urls: Record<string, string> = {};
  const kept = [];
  for (const f of parsed.frames) {
    try {
      urls[f.image] = await getDownloadURL(ref(storage, f.image));
      kept.push(f);
    } catch {
      // A missing image is left out rather than shown broken.
    }
  }
  return {
    ...parsed,
    frames: kept,
    emptyReason: kept.length ? "" : parsed.emptyReason || "no_trusted_frame",
    urls,
  };
}

export type LoadedAdviceFrames = AdviceFrames & { urls: Record<string, string> };

// The frames stored for one advice document's suggestions, with a link for each image. null
// when there are none stored (an older analysis, advice that was generated again, or the
// frame step failed): the suggestions are then shown as text only. An image that cannot be
// loaded is left out, and a suggestion that loses all its frames says so.
export async function loadAdviceFrames(
  videoId: string,
  adviceId: string,
): Promise<LoadedAdviceFrames | null> {
  const snap = await getDoc(doc(db, "videos", videoId, "frames", adviceFramesId(adviceId)));
  const parsed = snap.exists() ? parseAdviceFrames(snap.data()) : null;
  if (!parsed) return null;
  const urls: Record<string, string> = {};
  const failed = new Set<string>();
  const suggestions = [];
  for (const group of parsed.suggestions) {
    const kept: ProblemFrame[] = [];
    for (const f of group.frames) {
      if (!urls[f.image] && !failed.has(f.image)) {
        try {
          urls[f.image] = await getDownloadURL(ref(storage, f.image));
        } catch {
          failed.add(f.image);
        }
      }
      if (urls[f.image]) kept.push(f);
    }
    suggestions.push({
      ...group,
      frames: kept,
      emptyReason: kept.length ? ("" as const) : group.emptyReason || ("no_trusted_frame" as const),
    });
  }
  return { ...parsed, suggestions, urls };
}
