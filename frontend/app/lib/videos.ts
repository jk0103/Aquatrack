// Swim videos: the file goes to Firebase Storage at videos/{uid}/{id}.{ext}, and a Firestore
// document at videos/{id} records who uploaded it and what they told us about it.
//
// Fields added after the first uploads (pool length, time, session date, clip length,
// analysis) are optional, so older records still load; `toRecord` fills in the gaps.

import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  type DocumentData,
} from "firebase/firestore";
import {
  getDownloadURL,
  ref,
  uploadBytesResumable,
  type UploadTask,
} from "firebase/storage";

import { parseAnalysis, type AnalysisResult } from "@/app/lib/analysis";
import { api, type ApiResult } from "@/app/lib/api";
import { db, storage } from "@/app/lib/firebase";

export const MAX_VIDEO_BYTES = 500 * 1024 * 1024; // keep in sync with storage.rules
export const SUGGESTED_MAX_SECONDS = 120;
export const VIDEO_EXTENSIONS = ["mp4", "mov", "m4v", "webm"];

// Freestyle is the only stroke the measurements have been checked on.
export const SUPPORTED_STROKE = "Freestyle";
export const FILMING_TIPS = [
  "Film under water, from the side, with the camera level.",
  "Keep the whole swimmer in the picture, head to feet.",
  "Move the camera along with the swimmer or keep it still. Avoid zooming, and avoid a swimmer coming toward the camera or swimming away from it.",
  "Include at least six full strokes of one arm (about 8 to 15 seconds). Longer is better.",
  "Clear water and good light help; splash, bubbles and other swimmers in front hide the body.",
];
export const STROKES = ["Freestyle", "Backstroke", "Breaststroke", "Butterfly"];
// `support` says what the analysis can do with each view today. Adding a view later means
// changing its entry here; the upload form and its guidance read from this list.
export const CAMERAS = [
  {
    value: "Underwater",
    note: "Side view below the surface",
    support: "full",
    detail:
      "The view the analysis is built for: stroke timing, body position and the arm nearer the camera.",
  },
  {
    value: "Overhead",
    note: "From the deck or above the pool",
    support: "limited",
    detail:
      "Not checked yet. Stroke timing may be measured and is marked limited; body position and arm measurements are not made.",
  },
  {
    value: "Side (deck level)",
    note: "Walking alongside on the pool deck",
    support: "limited",
    detail:
      "Above the water, splash and the waterline hide most of the body. Expect few or no measurements; a phone filming from the deck does not show what an underwater camera shows.",
  },
  {
    value: "Front",
    note: "Facing the swimmer, head on",
    support: "limited",
    detail:
      "Stroke cycles and body position can't be measured from the front yet.",
  },
];
export const DISTANCES = ["25 m", "50 m", "100 m", "200 m", "400 m"];
export const POOL_LENGTHS = ["25 m", "50 m", "25 yd"];

// Set by the backend (src/aquatrack/api/jobs.py); clients can't change it.
export type VideoStatus =
  | "uploaded"
  | "queued"
  | "analyzing"
  | "ready"
  | "failed"
  | "canceled"
  | "deleting";

// Where the latest analysis request stands. Messages are written for the swimmer.
export type AnalysisJob = {
  attempts: number;
  errorCode: string | null;
  errorMessage: string | null;
  retryable: boolean;
  // How far a running analysis has got, as the worker reports it. Null when not running.
  progress: { stage: string; done: number | null; total: number | null } | null;
};

// What the worker's stage names mean to a swimmer.
export function progressLabel(job: AnalysisJob | null): string | null {
  const p = job?.progress;
  if (!p) return null;
  if (p.stage === "pose" && p.done !== null && p.total)
    return `Finding your body position: frame ${p.done} of ${p.total}`;
  return (
    {
      starting: "Starting",
      downloading: "Loading your video",
      checking: "Checking the video",
      pose: "Finding your body position in each frame",
      measuring: "Measuring your stroke",
      saving: "Saving the result",
    }[p.stage] ?? null
  );
}

export type SwimType = "sprint" | "endurance" | "technique";
// Phase 10J: no "Not specified" for a new swim; the swimmer chooses one.
export const SWIM_TYPE_OPTIONS: [SwimType, string][] = [
  ["sprint", "Sprint"],
  ["endurance", "Endurance"],
  ["technique", "Technique practice"],
];
export const SWIM_TYPE_LABEL: Record<SwimType, string> = {
  sprint: "Sprint",
  endurance: "Endurance",
  technique: "Technique practice",
};
const positive = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;

export function swimTypeOf(v: unknown): SwimType | "" {
  return v === "sprint" || v === "endurance" || v === "technique" ? v : "";
}

export type VideoDetails = {
  stroke: string;
  camera: string;
  distance: string;
  comments: string;
  wantFeedback: boolean;
  wantPlan: boolean;
  // Optional: missing on records uploaded before these were asked for.
  poolLength?: string;
  // The purpose (Phase 10F; required on new uploads since 10J, the Firestore rules check it):
  // sprint, endurance or technique. Absent on earlier uploads, never guessed. With the swim
  // distance and stroke it places the swim in its Progress group; never a measurement.
  swimType?: SwimType;
  // The completed swim the clip comes from, as entered (Phase 10G): required on new uploads
  // (the Firestore rules check it), absent on earlier ones. Never the clip's own length.
  swimDistanceM?: number;
  swimTimeS?: number;
  strokeCount?: number; // every arm pull counted, for the whole swim
  timeSeconds?: number;
  sessionDate?: string; // YYYY-MM-DD, the day of the swim
  durationSeconds?: number; // clip length read from the file in the browser
};

export type VideoRecord = VideoDetails & {
  id: string;
  fileName: string;
  sizeBytes: number;
  contentType: string;
  storagePath: string;
  status: VideoStatus;
  createdAt: Date | null;
  // Legacy inline result field (never written by the current backend); kept so old
  // records still parse.
  analysis: AnalysisResult | null;
  job: AnalysisJob | null;
  // Document id under videos/{id}/analyses, set when the status is "ready".
  latestAnalysisId: string | null;
  latestInterpretationId: string | null;
  latestFeedbackId: string | null;
  // Hybrid advice (videos/{id}/advice); null for videos analysed before it existed.
  latestAdviceId: string | null;
  // The analysis that advice was made for, and when the job closed: what tells the result
  // page whether more is still on its way (lib/coachingArrival.ts).
  adviceAnalysisId: string | null;
  finishedAt: Date | null;
  // The few numbers the backend copies onto the video when an analysis finishes
  // (`analysisSummary`, src/aquatrack/api/jobs.py), so lists need not open every analysis.
  // Null for a video with no finished analysis or one analysed before the summary existed.
  summary?: AnalysisSummary | null;
};

export type AnalysisSummary = {
  grade: "good" | "limited" | "insufficient" | null; // tracking grade
  validPosePct: number | null;
  strokeMeasurable: boolean;
  cyclesPerMin: number | null; // null: not measurable in that clip
  strokeCount: number | null;
  cycleCount: number | null;
  metricsReliable: number | null;
  metricsLimited: number | null;
};

function toSummary(raw: unknown): AnalysisSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  return {
    grade:
      s.grade === "good" || s.grade === "limited" || s.grade === "insufficient" ? s.grade : null,
    // of the swim itself where the analysis recorded it (engine 0.3.0), else of the clip
    validPosePct: num(s.swimValidPosePct) ?? num(s.validPosePct),
    strokeMeasurable: s.strokeMeasurable === true,
    cyclesPerMin: num(s.cyclesPerMin),
    strokeCount: num(s.strokeCount),
    cycleCount: num(s.cycleCount),
    metricsReliable: num(s.metricsReliable),
    metricsLimited: num(s.metricsLimited),
  };
}

export const statusLabel: Record<VideoStatus, string> = {
  uploaded: "Not analyzed yet",
  queued: "Waiting to analyze",
  analyzing: "Analyzing",
  ready: "Analyzed",
  failed: "Analysis failed",
  canceled: "Analysis cancelled",
  deleting: "Being deleted",
};

export const statusTone = {
  uploaded: "amber",
  queued: "sky",
  analyzing: "sky",
  ready: "teal",
  failed: "slate",
  canceled: "slate",
  deleting: "slate",
} as const;

export function fileExtension(name: string): string {
  return name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
}

// Why this file can't be uploaded, or null if it can.
export function checkVideoFile(file: File): string | null {
  const ext = fileExtension(file.name);
  if (!file.type.startsWith("video/") && !VIDEO_EXTENSIONS.includes(ext)) {
    return "That file isn't a video. Choose an MP4, MOV or WebM file.";
  }
  if (file.size === 0) return "That file is empty.";
  if (file.size > MAX_VIDEO_BYTES) return "Videos must be under 500 MB.";
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function contentTypeFor(file: File): string {
  if (file.type.startsWith("video/")) return file.type;
  const ext = fileExtension(file.name);
  return ext === "mov"
    ? "video/quicktime"
    : ext === "webm"
      ? "video/webm"
      : "video/mp4";
}

// Uploads the file, then saves its record. `onTask` hands back the upload so it can be
// cancelled; cancelling rejects with a `storage/canceled` error.
export async function uploadVideo(
  uid: string,
  file: File,
  details: VideoDetails,
  onProgress: (fraction: number) => void,
  onTask?: (task: UploadTask) => void,
): Promise<string> {
  const record = doc(collection(db, "videos"));
  const ext = fileExtension(file.name) || "mp4";
  const storagePath = `videos/${uid}/${record.id}.${ext}`;
  const contentType = contentTypeFor(file);

  const task = uploadBytesResumable(ref(storage, storagePath), file, {
    contentType,
  });
  onTask?.(task);
  await new Promise<void>((resolve, reject) => {
    task.on(
      "state_changed",
      (snap) => onProgress(snap.bytesTransferred / snap.totalBytes),
      reject,
      resolve,
    );
  });

  // Firestore rejects undefined values, so leave out optional fields that weren't given.
  const optional = Object.fromEntries(
    Object.entries(details).filter(([, value]) => value !== undefined),
  );
  await setDoc(record, {
    ...optional,
    uid,
    storagePath,
    fileName: file.name,
    sizeBytes: file.size,
    contentType,
    status: "uploaded",
    createdAt: serverTimestamp(),
  });
  return record.id;
}

const knownStatuses: VideoStatus[] = [
  "uploaded",
  "queued",
  "analyzing",
  "ready",
  "failed",
  "canceled",
  "deleting",
];

function toJob(raw: unknown): AnalysisJob | null {
  if (!raw || typeof raw !== "object") return null;
  const j = raw as Record<string, unknown>;
  return {
    attempts: typeof j.attempts === "number" ? j.attempts : 0,
    errorCode: typeof j.errorCode === "string" ? j.errorCode : null,
    errorMessage: typeof j.errorMessage === "string" ? j.errorMessage : null,
    retryable: j.retryable === true,
    progress: toProgress(j.progress),
  };
}

function toProgress(raw: unknown): AnalysisJob["progress"] {
  if (!raw || typeof raw !== "object") return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.stage !== "string") return null;
  const count = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
  return { stage: p.stage, done: count(p.done), total: count(p.total) };
}

function toRecord(id: string, v: DocumentData): VideoRecord {
  return {
    id,
    stroke: v.stroke ?? "Unknown stroke",
    camera: v.camera ?? "Unknown view",
    distance: v.distance ?? "",
    comments: v.comments ?? "",
    wantFeedback: v.wantFeedback ?? false,
    wantPlan: v.wantPlan ?? false,
    poolLength: typeof v.poolLength === "string" ? v.poolLength : undefined,
    swimType: swimTypeOf(v.swimType) || undefined,
    swimDistanceM: positive(v.swimDistanceM),
    swimTimeS: positive(v.swimTimeS),
    strokeCount: positive(v.strokeCount),
    timeSeconds: typeof v.timeSeconds === "number" ? v.timeSeconds : undefined,
    sessionDate: typeof v.sessionDate === "string" ? v.sessionDate : undefined,
    durationSeconds:
      typeof v.durationSeconds === "number" ? v.durationSeconds : undefined,
    fileName: v.fileName ?? "Video",
    sizeBytes: v.sizeBytes ?? 0,
    contentType: v.contentType ?? "video/mp4",
    storagePath: v.storagePath ?? "",
    status: knownStatuses.includes(v.status) ? v.status : "uploaded",
    createdAt: v.createdAt instanceof Timestamp ? v.createdAt.toDate() : null,
    analysis: parseAnalysis(id, v.analysis),
    job: toJob(v.job),
    latestAnalysisId:
      typeof v.latestAnalysisId === "string" ? v.latestAnalysisId : null,
    latestInterpretationId:
      typeof v.latestInterpretationId === "string"
        ? v.latestInterpretationId
        : null,
    latestFeedbackId:
      typeof v.latestFeedbackId === "string" ? v.latestFeedbackId : null,
    latestAdviceId:
      typeof v.latestAdviceId === "string" ? v.latestAdviceId : null,
    adviceAnalysisId:
      typeof v.adviceSummary?.analysisId === "string" ? v.adviceSummary.analysisId : null,
    finishedAt: v.job?.finishedAt instanceof Timestamp ? v.job.finishedAt.toDate() : null,
    summary: toSummary(v.analysisSummary),
  };
}

// The user's uploads, newest first.
export async function listVideos(uid: string): Promise<VideoRecord[]> {
  const snap = await getDocs(
    query(collection(db, "videos"), where("uid", "==", uid)),
  );
  return snap.docs
    .map((d) => toRecord(d.id, d.data()))
    .sort(
      (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0),
    );
}

// One upload, or null if it doesn't exist. Someone else's video fails with permission-denied.
export async function getVideo(id: string): Promise<VideoRecord | null> {
  const snap = await getDoc(doc(db, "videos", id));
  return snap.exists() ? toRecord(snap.id, snap.data()) : null;
}

// Live updates for one upload, so status changes made by the backend show up on their own.
// Calls back with null when the video doesn't exist. Returns the function that stops it.
export function watchVideo(
  id: string,
  onChange: (record: VideoRecord | null) => void,
  onError: (err: unknown) => void,
): () => void {
  return onSnapshot(
    doc(db, "videos", id),
    (snap) => onChange(snap.exists() ? toRecord(snap.id, snap.data()) : null),
    onError,
  );
}

export type AnalysisRequest = {
  id: string;
  status: VideoStatus;
  started: boolean;
  attempts: number;
};

// Asks the backend to analyze one of the swimmer's own uploads. Asking again while a job is
// waiting or running is harmless: the backend returns that job instead of starting another.
export function requestAnalysis(
  id: string,
): Promise<ApiResult<AnalysisRequest>> {
  return api<AnalysisRequest>(`/videos/${encodeURIComponent(id)}/analyze`, {
    method: "POST",
  });
}

// Stops the swimmer's own waiting or running analysis. Nothing it produced is kept.
export function cancelAnalysis(
  id: string,
): Promise<ApiResult<{ id: string; status: VideoStatus }>> {
  return api<{ id: string; status: VideoStatus }>(
    `/videos/${encodeURIComponent(id)}/cancel`,
    { method: "POST" },
  );
}

// A short-lived link to play the file; Storage rules only allow the owner.
export function getVideoUrl(record: VideoRecord): Promise<string> {
  return getDownloadURL(ref(storage, record.storagePath));
}

// The day to show for an upload: the swim's date if given, else when it was uploaded.
export function videoDate(v: VideoRecord): Date | null {
  return v.sessionDate ? new Date(`${v.sessionDate}T00:00:00`) : v.createdAt;
}
