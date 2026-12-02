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
// Frames 1.5: `source` says who placed the point: the pose model or the coaching model
// (on a frame it was shown and cited). Both are drawn alike; no number is read from either.
export type PointSource = "pose_estimator" | "gpt_generated";
export type FrameJoint = {
  name: string;
  at: [number, number];
  verified: boolean;
  source: PointSource;
  note: string;
};

// A line or an area the coaching model marked, 0-1 of the image.
export type FrameRegion = { label: string; kind: "line" | "area"; points: [number, number][] };

// Frames 1.5: one short sentence on the frame, pointing at the body part it is about.
// "model": the coaching model wrote it for this frame; "finding": the finding's own text.
export type CalloutTarget = "joint" | "line" | "region" | "swimmer" | "none";
export type FrameCallout = {
  text: string;
  to: [number, number];
  joint: string;
  source: "model" | "finding";
  // Frames 1.6: what it points at; "none" (the swimmer was not found): it points nowhere.
  pointsTo: CalloutTarget;
};

// Frames 1.6: a wide band of the swimmer ("region") or the whole swimmer ("swimmer"),
// outlined when no body point passed the checks. Never a body point.
export type FrameHighlight = {
  kind: "region" | "swimmer";
  box: [number, number, number, number];
  part: string;
};

export type FrameSkeleton = {
  side: string;
  joints: FrameJoint[];
  segments: [string, string][];
  angleAt: string;
  angleDeg: number | null; // as pictured in this frame
  trailOf: string;
  trail: [number, number][]; // the path that joint took up to this frame
  // Frames 1.5: "" on earlier records (the pose model's points, drawn as before).
  source: "" | "pose_estimator" | "gpt_generated" | "hybrid" | "region_only";
  regions: FrameRegion[];
};

// What a frame actually draws, and who placed it (frames 1.7). Decided here from the points,
// lines and areas the page draws, whatever label the stored record carries (an earlier record
// may name the candidates that were considered): "pose_estimator" / "gpt_generated" points
// only, "hybrid" when both models' marks are drawn (a point or an outline), "region_only" when
// only the coaching model's line or area is drawn, "outline" when only the code's fallback
// outline of the swimmer is drawn, "tracked" for the pose drawing of a measured finding, ""
// when nothing is drawn.
export type DrawnMarks =
  | ""
  | "pose_estimator"
  | "gpt_generated"
  | "hybrid"
  | "region_only"
  | "outline"
  | "tracked";

export function drawnMarks(frame: Pick<ProblemFrame, "skeleton" | "highlight">): DrawnMarks {
  const sk = frame.skeleton;
  if (sk && !sk.source) return sk.joints.length >= 2 ? "tracked" : frame.highlight ? "outline" : "";
  const pose = !!sk && sk.joints.some((j) => j.source === "pose_estimator");
  const gptPoints = !!sk && sk.joints.some((j) => j.source === "gpt_generated");
  const outline = !!sk && sk.regions.length > 0;
  if (pose && (gptPoints || outline)) return "hybrid";
  if (pose) return "pose_estimator";
  if (gptPoints) return "gpt_generated";
  if (outline) return "region_only";
  return frame.highlight ? "outline" : "";
}

// One line under the stage on who placed what is drawn on this frame.
export function marksNote(frame: Pick<ProblemFrame, "skeleton" | "highlight">): string {
  const sk = frame.skeleton;
  const outline = !!sk && sk.regions.length > 0;
  switch (drawnMarks(frame)) {
    case "pose_estimator":
      return "Body points from the pose model";
    case "gpt_generated":
      return outline ? "Body points and outline placed by the AI coach" : "Body points placed by the AI coach";
    case "hybrid":
      return sk!.joints.some((j) => j.source === "gpt_generated")
        ? "Body points from the pose model and the AI coach"
        : "Body points from the pose model; the outline from the AI coach";
    case "region_only":
      return "The AI coach's outline; no body point could be placed";
    case "outline":
      return "No body point could be placed reliably: the part of the swimmer is outlined";
    default:
      // a measured finding's pose drawing: the topic's own note says how far it holds
      return "";
  }
}

export type ProblemFrame = {
  itemId: string;
  rank: number | null;
  t: number; // seconds into the video
  frameIndex: number;
  cycleIndex: number; // 1-based
  image: string; // Storage path
  // Frames 1.8: Storage path of a small copy for the filmstrip; "" in earlier documents, whose
  // filmstrip shows `image` itself.
  thumb: string;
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
  callout: FrameCallout | null; // frames 1.5
  highlight: FrameHighlight | null; // frames 1.6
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
    const source: PointSource = jo?.source === "gpt_generated" ? "gpt_generated" : "pose_estimator";
    return jo && at && name
      ? [{ name, at, verified: jo.verified === true, source, note: str(jo.note) }]
      : [];
  });
  const regions = list(o.regions).flatMap((r): FrameRegion[] => {
    const ro = obj(r);
    const kind = ro?.kind === "area" ? "area" : ro?.kind === "line" ? "line" : null;
    const points = list(ro?.points).flatMap((q): [number, number][] => {
      const qo = obj(q);
      const at = point([qo?.x, qo?.y]);
      return at ? [at] : [];
    });
    return ro && kind && points.length >= (kind === "line" ? 2 : 3)
      ? [{ label: str(ro.label), kind, points: points.slice(0, 24) }]
      : [];
  });
  const source =
    o.source === "pose_estimator" ||
    o.source === "gpt_generated" ||
    o.source === "hybrid" ||
    o.source === "region_only"
      ? o.source
      : "";
  // A drawing needs two points, or (frames 1.5) a line or area the coaching model marked.
  if (joints.length < 2 && !(source && regions.length)) return null;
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
    source,
    regions: source ? regions.slice(0, 3) : [],
  };
}

function parseCallout(raw: unknown): FrameCallout | null {
  const o = obj(raw);
  const to = point(o?.to);
  const text = str(o?.text).trim();
  if (!o || !to || !text) return null;
  const targets: CalloutTarget[] = ["joint", "line", "region", "swimmer", "none"];
  const pointsTo = targets.find((x) => x === o.points_to) ?? (str(o.joint) ? "joint" : "line");
  return {
    text,
    to,
    joint: str(o.joint),
    source: o.source === "model" ? "model" : "finding",
    pointsTo,
  };
}

function parseHighlight(raw: unknown): FrameHighlight | null {
  const o = obj(raw);
  const b = list(o?.box).map(num);
  if (!o || (o.kind !== "region" && o.kind !== "swimmer") || b.length !== 4) return null;
  if (!b.every((v) => v !== null && v >= 0 && v <= 1) || b[2]! <= b[0]! || b[3]! <= b[1]!)
    return null;
  return { kind: o.kind, box: b as [number, number, number, number], part: str(o.part) };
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
  const skeleton = parseSkeleton(o.skeleton);
  const callout = parseCallout(o.callout);
  const highlight = parseHighlight(o.highlight);
  // Frames 1.5: a frame of a seen finding is marked (points and a callout) instead of plain.
  const marked = Boolean(skeleton?.source) || callout !== null || highlight !== null;
  if (!arrows.length && !plain && !marked) return [];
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
      thumb: str(o.thumb),
      width: num(o.width) ?? 0,
      height: num(o.height) ?? 0,
      arrows,
      skeleton,
      caption: str(o.caption),
      role: o.role === "start" || o.role === "end" ? o.role : "",
      measure: str(o.measure),
      standsOut: o.stands_out === true,
      frameId: str(o.frame_id),
      plain,
      // The part of the picture the coaching model was shown (frames of a seen finding).
      focus: plain || marked ? focus : null,
      callout,
      highlight,
    },
  ];
}

// ---------- frames for the suggestions of an advice document ----------
//
// videos/{videoId}/frames/advice-{adviceId}. The backend chose every moment from the stroke
// events the suggestion cites. A finding the coaching model saw (frames 1.4) is shown on the
// frames it cited; from 1.5 they carry the pose model's points, the coaching model's own
// points where the pose has none, or both, each point naming its source.

// "visual" (frames 1.4): frames the model cited for what it saw; marked from 1.5.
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
      // Frames of a seen finding are plain (1.4) or marked (1.5); a measured one's never plain.
      .filter(
        (f) => f.itemId === suggestionId && (seen ? f.plain || Boolean(f.skeleton?.source) || f.callout !== null : !f.plain),
      )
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
