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
  // All links at once: asked one after another, a few frames took seconds to appear.
  const urls = await linksFor(pictures(parsed.frames));
  // A missing image is left out rather than shown broken.
  const kept = parsed.frames.filter((f) => urls[f.image]);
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
  const urls = await linksFor(pictures(parsed.suggestions.flatMap((g) => g.frames)));
  const suggestions = parsed.suggestions.map((group) => {
    const kept: ProblemFrame[] = group.frames.filter((f) => urls[f.image]);
    return {
      ...group,
      frames: kept,
      emptyReason: kept.length
        ? ("" as const)
        : group.frames.length
          ? ("images_missing" as const) // frames were stored; their pictures cannot be loaded
          : group.emptyReason || ("no_trusted_frame" as const),
    };
  });
  return { ...parsed, suggestions, urls };
}

// Every stored picture of these frames: the picture, and its filmstrip copy when one was
// stored (frames 1.8). A copy without a link is simply not used; the picture is.
function pictures(frames: ProblemFrame[]): string[] {
  return frames.flatMap((f) => (f.thumb ? [f.image, f.thumb] : [f.image]));
}

// A download link for each stored image, fetched together. An image that cannot be linked
// is simply absent from the answer.
async function linksFor(paths: string[]): Promise<Record<string, string>> {
  const unique = [...new Set(paths)];
  const links = await Promise.all(
    unique.map((path) => getDownloadURL(ref(storage, path)).catch(() => null)),
  );
  const urls: Record<string, string> = {};
  unique.forEach((path, i) => {
    if (links[i]) urls[path] = links[i] as string;
  });
  return urls;
}
