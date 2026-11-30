// Still frames from the swimmer's own video that show the feedback's priorities, as the
// backend writes them (src/aquatrack/contracts.py, ProblemFrames). One document at
// videos/{videoId}/frames/{feedbackId}; images are JPEGs in Storage.
//
// Frames only ever illustrate a priority the feedback reported, at the moments its evidence
// names. An empty list is a normal result and carries the reason. Pure parsing: no Firebase.

export type FrameArrow = {
  joint: string; // e.g. "right wrist"
  to: [number, number]; // 0-1 of the image, from that frame's own pose
  labelAt: [number, number];
  label: string;
};

// The few joints a frame is about, as the pose model placed them in that frame. A joint
// with `verified: false` is the model's estimate only (the arm outside a followed pull, the
// far arm, the legs) and must be drawn as such. Never an ideal position.
export type FrameJoint = { name: string; at: [number, number]; verified: boolean };

export type FrameSkeleton = {
  side: string;
  joints: FrameJoint[];
  segments: [string, string][];
  angleAt: string;
  angleDeg: number | null; // as pictured in this frame
  trailOf: string;
  trail: [number, number][]; // the path that joint took up to this frame
};

export type ProblemFrame = {
  itemId: string;
  rank: number | null;
  t: number; // seconds into the video
  frameIndex: number;
  cycleIndex: number; // 1-based
  image: string; // Storage path
  width: number;
  height: number;
  arrows: FrameArrow[];
  skeleton: FrameSkeleton | null; // absent in documents stored before it existed
  caption: string;
  role: "" | "start" | "end";
  // The measured value this frame stands for, in words that say what kind of number it is
  // ("0.83 s after reach"): never a video time, which is `t`. "" on earlier records.
  measure: string;
  standsOut: boolean;
  // Frames 1.3: "<finding id>-<video frame number>", unique in the document. "" before.
  frameId: string; // its cycle is the one the suggestion's comparison flags
  // Frames 1.4: the picture as filmed, with nothing drawn on it (a frame the model was
  // shown and cited). `focus`: the part of the picture to look at, 0-1; null when all of it.
  plain: boolean;
  focus: [number, number, number, number] | null;
};

export type EmptyReason = "" | "no_issue" | "no_frame_rule" | "no_trusted_frame";

export type ProblemFrames = {
  feedbackId: string;
  frames: ProblemFrame[];
  emptyReason: EmptyReason;
};

export const MAX_FRAMES = 5;
const MAX_LABEL_WORDS = 6;

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" ? (v as Obj) : null);
const num = (v: unknown): number | null =>
  typeof v === "number" && Number.isFinite(v) ? v : null;
const str = (v: unknown): string => (typeof v === "string" ? v : "");
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const reasons: EmptyReason[] = ["", "no_issue", "no_frame_rule", "no_trusted_frame"];

// A point inside the picture, or null. Anything outside 0-1 was not placed by the pose.
function point(v: unknown): [number, number] | null {
  const [x, y] = list(v).map(num);
  return x !== null && y !== null && x >= 0 && x <= 1 && y >= 0 && y <= 1 ? [x, y] : null;
}

function parseArrow(raw: unknown): FrameArrow[] {
  const o = obj(raw);
  const to = point(o?.to);
  const labelAt = point(o?.label_at);
  const label = str(o?.label).trim();
  if (!o || !to || !labelAt || !label) return [];
  return [
    {
      joint: str(o.joint),
      to,
      labelAt,
      label: label.split(/\s+/).slice(0, MAX_LABEL_WORDS).join(" "),
    },
  ];
}

const MAX_TRAIL = 32;

// Joints that are not inside the picture are dropped, and with them any line, angle or
// path that needed them: a skeleton is drawn from this frame's own points or not at all.
export function parseSkeleton(raw: unknown): FrameSkeleton | null {
  const o = obj(raw);
  if (!o) return null;
  const joints = list(o.joints).flatMap((j): FrameJoint[] => {
    const jo = obj(j);
    const at = point(jo?.at);
    const name = str(jo?.name);
    return jo && at && name ? [{ name, at, verified: jo.verified === true }] : [];
  });
  if (joints.length < 2) return null;
  const names = new Set(joints.map((j) => j.name));
  // Stored as "shoulder-elbow" (Firestore cannot hold a list of lists).
  const segments = list(o.segments).flatMap((seg): [string, string][] => {
    const [a, b] = str(seg).split("-");
    return a && b && a !== b && names.has(a) && names.has(b) ? [[a, b]] : [];
  });
  const angleAt = names.has(str(o.angle_at)) ? str(o.angle_at) : "";
  const angle = num(o.angle_deg);
  const trail = list(o.trail)
    .flatMap((p): [number, number][] => {
      const po = obj(p);
      const at = point([po?.x, po?.y]);
      return at ? [at] : [];
    })
    .slice(-MAX_TRAIL);
  const trailOf = names.has(str(o.trail_of)) && trail.length >= 3 ? str(o.trail_of) : "";
  return {
    side: str(o.side),
    joints,
    segments,
    angleAt: angle !== null && angle >= 0 && angle <= 180 ? angleAt : "",
    angleDeg: angleAt && angle !== null && angle >= 0 && angle <= 180 ? angle : null,
    trailOf,
    trail: trailOf ? trail : [],
  };
}

function parseFrame(raw: unknown): ProblemFrame[] {
  const o = obj(raw);
  const t = num(o?.t_s);
  const image = str(o?.image);
  const itemId = str(o?.item_id);
  if (!o || t === null || !image || !itemId) return [];
  // An arrow is the whole point of a problem frame; at most two per frame. A plain frame
  // (frames 1.4) is the picture itself and has none.
  const arrows = list(o.arrows).flatMap(parseArrow).slice(0, 2);
  const plain = o.plain === true;
  if (!arrows.length && !plain) return [];
  const f = list(o.focus).map((v) => num(v));
  const focus =
    f.length === 4 && f.every((v) => v !== null && v >= 0 && v <= 1) && f[2]! > f[0]! && f[3]! > f[1]!
      ? (f as [number, number, number, number])
      : null;
  return [
    {
      itemId,
      rank: num(o.rank),
      t,
      frameIndex: num(o.frame_index) ?? 0,
      cycleIndex: num(o.cycle_index) ?? 0,
      image,
      width: num(o.width) ?? 0,
      height: num(o.height) ?? 0,
      arrows,
      skeleton: parseSkeleton(o.skeleton),
      caption: str(o.caption),
      role: o.role === "start" || o.role === "end" ? o.role : "",
      measure: str(o.measure),
      standsOut: o.stands_out === true,
      frameId: str(o.frame_id),
      plain,
      focus: plain ? focus : null,
    },
  ];
}

// ---------- frames for the suggestions of an advice document ----------
//
// videos/{videoId}/frames/advice-{adviceId}. The backend chose every moment from the stroke
// events the suggestion cites; no model picked a frame or a coordinate.

// "visual" (frames 1.4): frames the model cited for what it saw; nothing is drawn on them.
export type FrameEvidence = "tracked" | "estimated" | "exploratory" | "visual";
// "images_missing" is never stored: the page sets it when frames were saved for a finding
// but none of their pictures could be loaded.
export type SuggestionEmptyReason =
  | ""
  | "no_frame_rule"
  | "no_cycles"
  | "no_trusted_frame"
  | "images_missing";

export type SuggestionFrames = {
  // The finding's id ("s1" a recommendation, "n1" an observation): the name is historical.
  suggestionId: string;
  // Frames 1.3; "" on earlier records.
  kind: "recommendation" | "observation" | "";
  domain: string;
  metricKey: string;
  feature: string;
  shows: string;
  evidence: FrameEvidence;
  frames: ProblemFrame[];
  emptyReason: SuggestionEmptyReason;
};

export type AdviceFrames = { adviceId: string; suggestions: SuggestionFrames[] };

export const MAX_FRAMES_PER_SUGGESTION = 3;
// A finding that rests on what was seen is shown with the frames the model cited.
export const MAX_SEEN_FRAMES = 6;
const suggestionReasons: SuggestionEmptyReason[] = [
  "",
  "no_frame_rule",
  "no_cycles",
  "no_trusted_frame",
];
export const adviceFramesId = (adviceId: string): string => `advice-${adviceId}`;

export function parseAdviceFrames(raw: unknown): AdviceFrames | null {
  const o = obj(raw);
  if (!o || o.kind !== "advice" || !Array.isArray(o.suggestions)) return null;
  const suggestions = o.suggestions.flatMap((g): SuggestionFrames[] => {
    const go = obj(g);
    const suggestionId = str(go?.suggestion_id);
    if (!go || !suggestionId) return [];
    // A frame filed under another suggestion is never shown for this one.
    const seen = go.evidence === "visual";
    const frames = list(go.frames)
      .flatMap(parseFrame)
      .filter((f) => f.itemId === suggestionId && f.plain === seen)
      .slice(0, seen ? MAX_SEEN_FRAMES : MAX_FRAMES_PER_SUGGESTION);
    const reason = suggestionReasons.find((r) => r === go.empty_reason) ?? "";
    const evidence: FrameEvidence =
      go.evidence === "exploratory" || go.evidence === "estimated" || seen
        ? (go.evidence as FrameEvidence)
        : "tracked";
    return [
      {
        suggestionId,
        kind: go.kind === "recommendation" || go.kind === "observation" ? go.kind : "",
        domain: str(go.domain),
        metricKey: str(go.metric_key),
        feature: str(go.feature),
        shows: str(go.shows),
        // Frames whose joints are not all verified can never be shown as tracked.
        evidence:
          evidence === "tracked" &&
          frames.some((f) => f.skeleton?.joints.some((j) => !j.verified))
            ? "estimated"
            : evidence,
        frames,
        emptyReason: frames.length ? "" : reason || "no_trusted_frame",
      },
    ];
  });
  return { adviceId: str(o.advice_id), suggestions };
}

export function parseProblemFrames(raw: unknown): ProblemFrames | null {
  const o = obj(raw);
  if (!o || !Array.isArray(o.frames)) return null;
  const frames = o.frames.flatMap(parseFrame).slice(0, MAX_FRAMES);
  const reason = reasons.find((r) => r === o.empty_reason) ?? "";
  return {
    feedbackId: str(o.feedback_id),
    frames,
    emptyReason: frames.length ? "" : reason || "no_trusted_frame",
  };
}

// Only frames for priorities that are in this feedback; never anything else.
export function framesForPriorities(
  frames: ProblemFrames | null,
  priorityIds: string[],
): ProblemFrame[] {
  if (!frames) return [];
  const ids = new Set(priorityIds);
  return frames.frames.filter((f) => ids.has(f.itemId));
}

export function formatClock(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, "0")}`;
}
