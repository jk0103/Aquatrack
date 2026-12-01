// Swims logged without a video (Phase 10G): written through the backend (which checks every
// field; clients can't write swim_logs), read straight from Firestore like the videos (owner
// only), and performance across swims from GET /performance. None of this uploads a file,
// starts a job or calls a model.

import { collection, getDocs, query, where } from "firebase/firestore";

import { api, type ApiResult } from "@/app/lib/api";
import { db } from "@/app/lib/firebase";
import { parsePerformance, parseSwimLog, type PerfGroup, type SwimLog } from "@/app/lib/swimLog";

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

// The swimmer's own logged swims, newest swim first.
export async function listSwimLogs(uid: string): Promise<SwimLog[]> {
  const snap = await getDocs(query(collection(db, "swim_logs"), where("uid", "==", uid)));
  return snap.docs
    .flatMap((d) => {
      const log = parseSwimLog(d.id, d.data());
      return log ? [log] : [];
    })
    .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

export async function fetchPerformance(): Promise<ApiResult<PerfGroup[]>> {
  const res = await api<unknown>("/performance");
  if (!res.ok) return res;
  const groups = parsePerformance(res.data);
  return groups ? { ok: true, data: groups } : UNREADABLE;
}
