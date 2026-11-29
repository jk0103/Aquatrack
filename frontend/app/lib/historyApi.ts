import { collection, getDocs, query, where } from "firebase/firestore";

import { api, type ApiResult } from "@/app/lib/api";
import { db } from "@/app/lib/firebase";
import {
  parseComparison,
  parseProgress,
  parseVideoFacts,
  type VideoFacts,
  type ProgressView,
  type SessionComparison,
} from "@/app/lib/history";

export async function fetchProgress(): Promise<ApiResult<ProgressView | null>> {
  const res = await api<unknown>("/progress");
  return res.ok ? { ok: true, data: parseProgress(res.data) } : res;
}

export async function fetchComparison(
  a: string,
  b: string,
): Promise<ApiResult<SessionComparison | null>> {
  const res = await api<unknown>(
    `/videos/${encodeURIComponent(a)}/compare/${encodeURIComponent(b)}`,
  );
  return res.ok ? { ok: true, data: parseComparison(res.data) } : res;
}

// Deletes one of the swimmer's own videos and everything stored for it. Safe to repeat.
export function deleteVideo(
  id: string,
): Promise<ApiResult<{ deleted: boolean }>> {
  return api<{ deleted: boolean }>(`/videos/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// The swimmer's own video documents, read for the few stored facts the Progress page draws
// (file name and `analysisSummary`). Read-only; keyed by video id.
export async function fetchVideoFacts(
  uid: string,
): Promise<Record<string, VideoFacts>> {
  const snap = await getDocs(
    query(collection(db, "videos"), where("uid", "==", uid)),
  );
  return Object.fromEntries(
    snap.docs.map((d) => [d.id, parseVideoFacts(d.id, d.data())]),
  );
}
