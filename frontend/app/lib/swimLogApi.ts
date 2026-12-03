// Swims logged without a video (Phase 10G): written and read through the backend, which
// checks every field and the owner (clients can't write swim_logs), and performance across
// swims from GET /performance. None of this uploads a file,
// starts a job or calls a model.

import { api, type ApiResult } from "@/app/lib/api";
import { parsePerformance, parseSwimLog, type PerfView, type SwimLog } from "@/app/lib/swimLog";

export type SwimLogInput = {
  distance_m: number;
  time: string; // as typed: the backend parses it again
  date?: string;
  stroke?: string;
  purpose?: string;
  pool_length?: string;
  stroke_count?: number | null;
  notes?: string;
};

const UNREADABLE = { ok: false as const, status: 0, error: "The server's answer could not be read." };

function asLog(res: ApiResult<unknown>): ApiResult<SwimLog> {
  if (!res.ok) return res;
  const log = parseSwimLog("", res.data);
  return log ? { ok: true, data: log } : UNREADABLE;
}

const body = (method: string, value: unknown): RequestInit => ({ method, body: JSON.stringify(value) });

export async function logSwim(input: SwimLogInput): Promise<ApiResult<SwimLog>> {
  return asLog(await api<unknown>("/swims", body("POST", input)));
}

export async function getSwim(id: string): Promise<ApiResult<SwimLog>> {
  return asLog(await api<unknown>(`/swims/${encodeURIComponent(id)}`));
}

export async function editSwim(id: string, input: SwimLogInput): Promise<ApiResult<SwimLog>> {
  return asLog(await api<unknown>(`/swims/${encodeURIComponent(id)}`, body("PUT", input)));
}

export async function deleteSwim(id: string): Promise<ApiResult<unknown>> {
  return api<unknown>(`/swims/${encodeURIComponent(id)}`, { method: "DELETE" });
}

// The swimmer's own logged swims, newest swim first, from the API (owner checked there).
export async function listSwimLogs(): Promise<SwimLog[]> {
  const res = await api<{ swims?: unknown[] }>("/swims");
  if (!res.ok) throw new Error(res.error);
  return (res.data.swims ?? [])
    .flatMap((d) => {
      const log = parseSwimLog("", d);
      return log ? [log] : [];
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export async function fetchPerformance(): Promise<ApiResult<PerfView>> {
  const res = await api<unknown>("/performance");
  if (!res.ok) return res;
  const view = parsePerformance(res.data);
  return view ? { ok: true, data: view } : UNREADABLE;
}

// Phase 10J: add or correct an earlier upload's swim distance, purpose and (if wanted) time. The
// backend checks that the video is the caller's own and changes only these entries: no job,
// no analysis, no model.
export async function editVideoSwim(
  videoId: string,
  body: { distance_m: number; purpose: string; time?: string },
): Promise<ApiResult<unknown>> {
  return api<unknown>(`/videos/${encodeURIComponent(videoId)}/swim`, {
    method: "PUT",
    body: JSON.stringify(body),
  });
}
