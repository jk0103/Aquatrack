"use client";

import { placeCallout, wrapWords } from "@/app/lib/callout";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  GaugeTile,
  LaneProgress,
  PillRow,
  PoolBackdrop,
  RateGauge,
  RoundButton,
  WaterGauge,
} from "@/app/components/FeedbackStage";
import { Badge } from "@/app/components/ui";
import { DOMAIN_LABEL } from "@/app/lib/domains";
import type { AnalysisV1, MetricV1 } from "@/app/lib/analysisV1";
import {
  drawnMarks,
  formatClock,
  marksNote,
  type FrameSkeleton,
  type ProblemFrame,
} from "@/app/lib/problemFrames";
import {
  currentTopic,
  evidenceNote,
  stageNote,
  type StageTopic,
} from "@/app/lib/stageTopics";
import type { VideoRecord } from "@/app/lib/videos";

// The real result in the example page's layout (/feedback/a-1042): the pool-blue stage with
// the floating card, but the drawn swimmer is replaced by still frames from the swimmer's
// own video, chosen by the backend for the feedback's priorities and for the advice's AI
// suggestions (lib/problemFrames.ts, lib/stageTopics.ts). One topic is shown at a time, and
// its kind (measured / AI suggestion / tentative / exploratory) is always written on it.
// The words for the chosen topic are the page's (components/ResultCoach.tsx): above the
// stage what to do, below it the rest and the original video.
// Every number comes from the stored analysis; anything it did not measure is left out.

const ENTER_STAGGER_MS = 60; // the example's feedback-list stagger
const ENTER_MS = 350; // feedback-enter duration in globals.css

function metric(a: AnalysisV1, key: string): MetricV1 | null {
  const m = a.metrics.find((x) => x.key === key);
  return m && m.value !== null && m.status !== "unavailable" ? m : null;
}

const statusTone = { reliable: "teal", limited: "amber", unavailable: "slate" } as const;
const statusText = { reliable: "Reliable", limited: "Limited", unavailable: "Not measured" };
const gradeTone = { good: "teal", limited: "amber", insufficient: "slate" } as const;
const gradeText = { good: "Good", limited: "Limited", insufficient: "Too little" };

// Pills: only what this analysis measured. No score, lap, distance per stroke, breaths or
// kick: none of those is measured.
export function measuredPills(a: AnalysisV1): [string, string][] {
  const out: [string, string][] = [];
  const rate = metric(a, "stroke_rate");
  if (rate?.value != null) out.push(["Stroke rate", `${rate.value.toFixed(1)}/min`]);
  const cycle = metric(a, "cycle_duration");
  if (cycle?.value != null) out.push(["Cycle", `${cycle.value.toFixed(2)} s`]);
  const count = metric(a, "cycle_count");
  if (count?.value != null) out.push(["Cycles", `${Math.round(count.value)}`]);
  return out;
}

export function ResultPills({ analysis }: { analysis: AnalysisV1 }) {
  const pills = measuredPills(analysis);
  return pills.length ? <PillRow pills={pills} /> : null;
}

export function ProblemFrameStage({
  video,
  analysis,
  topics,
  topicId,
  frame,
  onFrame,
  urls,
  loading,
  videoUrl,
  onPlayFrom,
  looked = true,
  onPicture,
}: {
  // Told once the stage's picture has loaded (or could not be): the page waits for it before
  // it lets the original video load (Phase 10H).
  onPicture?: () => void;
  // Whether this result's analysis looks for measured differences to show (stageNote).
  looked?: boolean;
  video: VideoRecord;
  analysis: AnalysisV1;
  // What can be shown: measured priorities and AI suggestions, each with its own frames
  // (lib/stageTopics.ts). The stage only ever shows the chosen topic's frames.
  topics: StageTopic[];
  // Chosen in the coaching card under the stage (ResultCoach.tsx); the stage only follows.
  topicId: string | null;
  // The frame chosen within the topic (kept by the page: the original video's "Play
  // from" button under the stage starts at this frame's time).
  frame: number;
  onFrame: (i: number) => void;
  urls: Record<string, string>;
  loading: boolean; // frames are still being fetched
  videoUrl: string | null;
  onPlayFrom: (t: number) => void;
}) {
  const [overlay, setOverlay] = useState(true);
  // Close-up of the joints a frame is about (the swimmer is often small in the picture);
  // the other state is the whole frame, as before.
  const [closeUp, setCloseUp] = useState(true);
  const [cardOpen, setCardOpen] = useState(true);
  const topic = currentTopic(topics, topicId);
  const shown = topic?.frames ?? [];
  const selected = Math.max(0, Math.min(frame, shown.length - 1));
  // With no frame to show, the stage is the player: the moments the suggestion cites are
  // offered right on top of it.
  const cited = shown.length === 0 ? (topic?.suggestion?.timesS ?? []).slice(0, 4) : [];
  const current = shown[selected];
  const note = loading ? null : stageNote(topics, topic, looked);

  // With a filmstrip of small copies (frames 1.8) the full pictures are no longer downloaded
  // by the strip, so once the stage's picture is in, the frames either side of it are fetched
  // ahead: moving one frame on then shows at once. Earlier analyses already have them.
  const [pictureIn, setPictureIn] = useState(false);
  const topicKey = topic?.id ?? "";
  useEffect(() => {
    if (!pictureIn) return;
    for (const f of [shown[selected - 1], shown[selected + 1]]) {
      const link = f?.thumb ? urls[f.image] : "";
      if (link) {
        const ahead = new Image();
        ahead.fetchPriority = "low";
        ahead.src = link;
      }
    }
    // the frames of the open topic, by their pictures
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pictureIn, selected, topicKey, urls]);

  return (
    <>
      <section
        aria-label="Your swim"
        data-stage
        className="relative overflow-hidden rounded-3xl bg-gradient-to-b from-sky-800 to-cyan-800 shadow-sm"
      >
        <PoolBackdrop />

        <div className="relative aspect-[4/3] w-full sm:aspect-[16/8] lg:aspect-auto lg:h-[520px]">
          {/* Frames sit where the example's swimmer does, to the right of the card */}
          <div
            className="absolute top-4 right-14 bottom-4 left-2 sm:right-16 lg:top-8 lg:right-20 lg:bottom-8 lg:left-[41%]"
          >
            {current && topic ? (
              <div className="flex h-full flex-col gap-2 sm:gap-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <span className="rounded-full bg-white/90 px-2.5 py-1 font-display text-sm font-semibold text-slate-900 tabular-nums dark:bg-white/90 dark:text-[#0f172a]">
                      {formatClock(current.t)}
                      {current.cycleIndex > 0 && (
                        <span className="ml-1.5 font-sans text-xs font-medium text-[#475569]">
                          cycle {current.cycleIndex}
                        </span>
                      )}
                    </span>
                    {/* The value this frame stands for, apart from the video time beside it */}
                    {current.measure && (
                      <span
                        className={`rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums ${
                          current.standsOut
                            ? "bg-amber-300 text-[#422006]"
                            : "bg-white/20 text-white"
                        }`}
                      >
                        {current.measure}
                      </span>
                    )}
                    <StageArea topic={topic} />
                  </span>
                </div>
                <div className="relative min-h-0 flex-1">
                  <AnnotatedFrame
                    key={`${topic.id}-${current.image}-${current.role}`}
                    frame={current}
                    url={urls[current.image] ?? ""}
                    overlay={overlay}
                    closeUp={closeUp}
                    delayMs={ENTER_MS}
                    onPicture={() => {
                      setPictureIn(true);
                      onPicture?.();
                    }}
                  />
                </div>
                {shown.length > 1 && (
                  <Filmstrip
                    key={topic.id}
                    frames={shown}
                    urls={urls}
                    selected={selected}
                    onSelect={onFrame}
                  />
                )}
              </div>
            ) : (
              <div className="flex h-full flex-col gap-2">
                {(note || topic) && (
                  <span className="flex flex-wrap items-center gap-1.5 self-start">
                    {topic && <StageArea topic={topic} />}
                    {note && (
                      <span className="rounded-full bg-white/90 px-2.5 py-1 text-xs font-semibold text-[#0f172a]">
                        {note}
                      </span>
                    )}
                  </span>
                )}
                {videoUrl && cited.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-white">
                    <span className="font-medium text-white/85">Play from</span>
                    {cited.map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => onPlayFrom(t)}
                        aria-label={`Play your video from ${formatClock(t)}`}
                        className="tap-target rounded-full bg-white/20 px-3 py-1 font-semibold tabular-nums backdrop-blur transition hover:bg-white/30"
                      >
                        {formatClock(t)}
                      </button>
                    ))}
                  </div>
                )}
                {loading ? (
                  // While the frames are still being read the stage does not put the video
                  // up for a moment (Phase 10H): that started downloading the file, then the
                  // frames replaced it.
                  <p className="flex flex-1 items-center justify-center text-sm text-white/80" data-stage-loading>
                    Loading the frames…
                  </p>
                ) : videoUrl ? (
                  <video
                    src={videoUrl}
                    controls
                    playsInline
                    preload="metadata"
                    aria-label={`${video.distance} ${video.stroke} video`}
                    className="min-h-0 w-full flex-1 rounded-2xl bg-black/30 object-contain"
                  />
                ) : (
                  <p className="flex flex-1 items-center justify-center text-sm text-white/80">
                    Video unavailable
                  </p>
                )}
              </div>
            )}
          </div>

          {current && (
            <div className="absolute right-2.5 bottom-2.5 flex flex-col gap-1.5 sm:right-4 sm:bottom-4 sm:gap-2">
              {focusBox(current) && (
                <RoundButton
                  label={closeUp ? "Show the whole frame" : "Zoom in on the swimmer"}
                  active={closeUp}
                  onClick={() => setCloseUp(!closeUp)}
                >
                  <circle cx="11" cy="11" r="6" />
                  <path d="m20 20-4.5-4.5M8.5 11h5M11 8.5v5" />
                </RoundButton>
              )}
              <RoundButton
                label={overlay ? "Hide markings" : "Show markings"}
                active={overlay}
                onClick={() => setOverlay(!overlay)}
              >
                <path d="m12 4 8 4-8 4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4" />
              </RoundButton>
            </div>
          )}

          {cardOpen ? (
            <div
              className="absolute top-5 bottom-5 left-5 hidden w-[min(39%,440px)] lg:block"
            >
              <ResultStatsCard
                video={video}
                analysis={analysis}
                onClose={() => setCardOpen(false)}
              />
            </div>
          ) : (
            <button
              onClick={() => setCardOpen(true)}
              className="absolute top-5 left-5 hidden rounded-full bg-white px-4 py-2 text-sm font-semibold text-[#075985] shadow-lg lg:block"
            >
              Show stats
            </button>
          )}
        </div>
      </section>
      <div className="mt-2 flex flex-wrap justify-between gap-2 px-1 text-xs text-slate-500">
        <span>
          {current
            ? `Frame ${selected + 1} of ${shown.length} at ${formatClock(current.t)} in your video${
                current.caption ? `. ${current.caption}` : ""
              }`
            : "Your video, no markings"}
        </span>
        {current && topic && (
          <span data-marks-note>
            {!overlay
              ? "Markings hidden"
              : marksNote(current) ||
                (topic.evidence === "visual"
                  ? current.callout
                    ? "What the AI coach pointed out, on your video"
                    : "Your video as filmed: nothing is drawn on this frame"
                  : evidenceNote(topic))}
          </span>
        )}
      </div>
    </>
  );
}

// On the stage, the technique area the frames are about (Phase 10F: no label for which part
// of the software found it; that is kept in the finding's detail).
function StageArea({ topic }: { topic: StageTopic }) {
  const area = topic.domain ? DOMAIN_LABEL[topic.domain] : "";
  if (!area) return null;
  return (
    <span className="rounded-full bg-sky-950/55 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur" data-stage-area>
      {area}
    </span>
  );
}

export const labelTone = {
  measured: "sky",
  ai: "indigo",
  tentative: "amber",
  exploratory: "amber",
  noted: "sky",
} as const;

// One frame, drawn in an SVG the size of the image so everything stays on the body points
// whatever size it is shown at. The callout uses the example's yellow highlight; the joints
// the frame is about are drawn under it in white, from that frame's own pose.
function AnnotatedFrame({
  frame,
  url,
  overlay,
  closeUp,
  delayMs,
  onPicture,
}: {
  frame: ProblemFrame;
  url: string;
  overlay: boolean;
  closeUp: boolean;
  delayMs: number;
  onPicture?: () => void;
}) {
  const w = frame.width || 1280;
  const h = frame.height || 720;
  // The part of the picture shown: all of it, or the box around what the frame is about.
  // Only the view changes; every mark keeps its place on the image.
  const box = (closeUp && focusBox(frame)) || { x: 0, y: 0, w, h };
  const k = box.w / 400; // the example's callout is drawn on a 400-unit-wide frame
  const said = [...frame.arrows.map((a) => a.label), frame.callout?.text ?? ""]
    .filter(Boolean)
    .join("; ");
  // A picture that cannot be loaded (no link for it, or the link fails) is said to be
  // missing; the joints and the measured value of that frame are still drawn in its place.
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(false);
  const missing = !url || failed;
  // The picture on the stage first (Phase 10H, measured online): an SVG image cannot carry a
  // fetch priority, and its request was made at the browser's low priority, sharing the
  // connection evenly with the filmstrip's pictures. The picture is fetched as a high-priority
  // image instead and handed to the SVG once it is in; both use the browser's one in-memory
  // copy, as the filmstrip and the stage always have, so nothing is downloaded twice.
  const [fetched, setFetched] = useState("");
  useEffect(() => {
    if (!url) return;
    let live = true;
    const picture = new Image();
    picture.fetchPriority = "high";
    picture.onload = () => live && setFetched(url);
    picture.onerror = () => live && setFailed(true);
    picture.src = url;
    return () => {
      live = false;
    };
  }, [url]);
  // How many picture units one screen pixel is, so that a callout keeps a readable size on
  // a phone, where the whole frame is a few hundred pixels wide.
  useEffect(() => {
    if (missing) onPicture?.(); // nothing to wait for
  }, [missing, onPicture]);
  const svgRef = useRef<SVGSVGElement>(null);
  const [unit, setUnit] = useState(0);
  useEffect(() => {
    const el = svgRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const scale = Math.min(el.clientWidth / box.w, el.clientHeight / box.h);
      setUnit(scale > 0 ? 1 / scale : 0);
    };
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    return () => seen.disconnect();
  }, [box.w, box.h]);
  return (
    <svg
      ref={svgRef}
      viewBox={`${box.x} ${box.y} ${box.w} ${box.h}`}
      className="feedback-enter h-full w-full"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      data-picture={missing ? "missing" : shown ? "loaded" : "loading"}
      aria-label={`Frame at ${formatClock(frame.t)}: ${said || frame.caption || "your video as filmed"}`}
    >
      <defs>
        <marker
          id={`head-${frame.frameIndex}`}
          viewBox="0 0 10 10"
          refX="8"
          refY="5"
          markerWidth="4"
          markerHeight="4"
          orient="auto-start-reverse"
        >
          <path d="M0 0 L10 5 L0 10 z" fill="#fbbf24" />
        </marker>
        <marker
          id={`trail-${frame.frameIndex}`}
          viewBox="0 0 10 10"
          refX="7"
          refY="5"
          markerWidth="5"
          markerHeight="5"
          orient="auto"
        >
          <path d="M0 0 L10 5 L0 10 z" fill="#7dd3fc" />
        </marker>
      </defs>
      {missing ? (
        <g data-frame-missing>
          <rect width={w} height={h} fill="#0c4a6e" opacity="0.55" />
          <text
            x={box.x + box.w / 2}
            y={box.y + 22 * k}
            textAnchor="middle"
            fontSize={11 * k}
            fill="#e0f2fe"
          >
            This frame&rsquo;s picture could not be loaded. Its joints and value are still shown.
          </text>
        </g>
      ) : (
        fetched === url && <image
          href={url}
          width={w}
          height={h}
          preserveAspectRatio="xMidYMid meet"
          onLoad={() => {
            setShown(true);
            onPicture?.();
          }}
          onError={() => {
            setFailed(true);
            onPicture?.();
          }}
        />
      )}
      {overlay && frame.skeleton?.source && (
        <MarkedOverlay skeleton={frame.skeleton} w={w} h={h} k={k} delayMs={delayMs / 2} />
      )}
      {overlay && frame.highlight && (
        <HighlightBox highlight={frame.highlight} w={w} h={h} k={k} delayMs={delayMs / 2} />
      )}
      {overlay && frame.callout && (
        <Callout
          callout={frame.callout}
          skeleton={frame.skeleton}
          highlight={frame.highlight}
          box={box}
          unit={unit}
          w={w}
          h={h}
          k={k}
          delayMs={delayMs}
        />
      )}
      {overlay && frame.skeleton && !frame.skeleton.source && (
        <SkeletonOverlay
          skeleton={frame.skeleton}
          w={w}
          h={h}
          k={k}
          markerId={`trail-${frame.frameIndex}`}
          // The callout already states the angle: the arc is drawn without repeating it.
          angleSaid={frame.skeleton.angleDeg !== null && said.includes(`${Math.round(frame.skeleton.angleDeg)}°`)}
          delayMs={delayMs / 2}
        />
      )}
      {overlay &&
        frame.arrows.map((a, n) => {
          const [tx, ty] = [a.to[0] * w, a.to[1] * h];
          const [lx, ly] = [a.labelAt[0] * w, a.labelAt[1] * h];
          const boxW = (a.label.length * 5.9 + 18) * k;
          const boxH = 26 * k;
          const bx = Math.min(
            Math.max(lx - boxW / 2, box.x + 4 * k),
            box.x + box.w - boxW - 4 * k,
          );
          const by = ly - boxH / 2;
          // Stop the line short of the joint dot so the arrowhead stays visible.
          const dx = tx - lx;
          const dy = ty - (ly > ty ? by : by + boxH);
          const len = Math.hypot(dx, dy) || 1;
          const end = Math.max(len - 9 * k, 0) / len;
          const sy = ly > ty ? by : by + boxH;
          return (
            <g
              key={n}
              className="feedback-enter"
              style={{ animationDelay: `${delayMs + n * ENTER_STAGGER_MS}ms` }}
            >
              <line
                x1={lx}
                y1={sy}
                x2={lx + dx * end}
                y2={sy + dy * end}
                stroke="#fbbf24"
                strokeWidth={1.5 * k}
                markerEnd={`url(#head-${frame.frameIndex})`}
              />
              <circle cx={tx} cy={ty} r={5 * k} fill="#fbbf24" stroke="#fff" strokeWidth={1.5 * k} />
              <rect x={bx} y={by} width={boxW} height={boxH} rx={6 * k} fill="#fbbf24" />
              <text
                x={bx + boxW / 2}
                y={by + boxH / 2 + 4 * k}
                textAnchor="middle"
                fontSize={11 * k}
                fontWeight={600}
                fill="#0f172a"
              >
                {a.label}
              </text>
            </g>
          );
        })}
    </svg>
  );
}

const FOCUS_MIN_SHARE = 0.4; // never closer than this share of the picture's width
const FOCUS_MAX_SHARE = 0.85; // wider than this and a close-up would change nothing

// The box around everything a frame marks (joints, path, callout), with room around it, in
// the picture's own proportions and inside the picture. null when the frame has no joints
// or they already fill the picture.
export function focusBox(
  frame: ProblemFrame,
): { x: number; y: number; w: number; h: number } | null {
  const w = frame.width || 1280;
  const h = frame.height || 720;
  if (frame.focus) {
    // A frame of a seen finding: the part of the picture the coaching model was shown, so
    // that its marks sit where it placed them.
    const [x0, y0, x1, y1] = frame.focus;
    return x1 - x0 >= 0.98 && y1 - y0 >= 0.98
      ? null
      : { x: x0 * w, y: y0 * h, w: (x1 - x0) * w, h: (y1 - y0) * h };
  }
  if (!frame.skeleton) return null;
  const points = [
    ...frame.skeleton.joints.map((j) => j.at),
    ...frame.skeleton.trail,
    ...frame.arrows.flatMap((a) => [a.to, a.labelAt]),
  ].map(([x, y]) => [x * w, y * h]);
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // Room for the callout box and the body around the joints.
  let bw = Math.max((x1 - x0) * 1.9, (y1 - y0) * 1.7 * (w / h), FOCUS_MIN_SHARE * w);
  if (bw >= FOCUS_MAX_SHARE * w) return null;
  bw = Math.min(bw, w);
  const bh = bw * (h / w);
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return {
    x: Math.min(Math.max(cx - bw / 2, 0), w - bw),
    y: Math.min(Math.max(cy - bh / 2, 0), h - bh),
    w: bw,
    h: bh,
  };
}

// The joints a frame is about and the lines between them, where the pose model placed them
// in this frame. Verified joints are solid; joints the analysis does not stand behind are
// hollow with dashed lines. Nothing ideal or corrected is ever drawn.
function SkeletonOverlay({
  skeleton,
  w,
  h,
  k,
  markerId,
  angleSaid,
  delayMs,
}: {
  skeleton: FrameSkeleton;
  w: number;
  h: number;
  k: number;
  markerId: string;
  angleSaid: boolean;
  delayMs: number;
}) {
  const at = new Map(skeleton.joints.map((j) => [j.name, j] as const));
  const px = (p: [number, number]): [number, number] => [p[0] * w, p[1] * h];
  const arc = angleArc(skeleton, w, h, 15 * k);
  return (
    <g className="feedback-enter" style={{ animationDelay: `${delayMs}ms` }}>
      {skeleton.trail.length >= 3 && (
        <polyline
          points={skeleton.trail.map((p) => px(p).join(",")).join(" ")}
          fill="none"
          stroke="#7dd3fc"
          strokeWidth={1.6 * k}
          strokeDasharray={`${3 * k} ${3 * k}`}
          strokeLinecap="round"
          strokeLinejoin="round"
          markerEnd={`url(#${markerId})`}
        />
      )}
      {skeleton.segments.map(([a, b]) => {
        const ja = at.get(a);
        const jb = at.get(b);
        if (!ja || !jb) return null;
        const [x1, y1] = px(ja.at);
        const [x2, y2] = px(jb.at);
        const solid = ja.verified && jb.verified;
        return (
          <g key={`${a}-${b}`}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#0c4a6e" strokeOpacity={0.45} strokeWidth={4.2 * k} strokeLinecap="round" />
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="#fff"
              strokeWidth={2.2 * k}
              strokeLinecap="round"
              strokeDasharray={solid ? undefined : `${4 * k} ${4 * k}`}
              strokeOpacity={solid ? 1 : 0.9}
            />
          </g>
        );
      })}
      {arc && (
        <g>
          <path d={arc.d} fill="none" stroke="#fff" strokeWidth={1.4 * k} />
          {!angleSaid && skeleton.angleDeg !== null && (
            <text
              x={arc.tx}
              y={arc.ty}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={10 * k}
              fontWeight={700}
              fill="#fff"
              stroke="#0c4a6e"
              strokeWidth={2.4 * k}
              paintOrder="stroke"
            >
              {Math.round(skeleton.angleDeg)}°
            </text>
          )}
        </g>
      )}
      {skeleton.joints.map((j) => {
        const [cx, cy] = px(j.at);
        return j.verified ? (
          <circle key={j.name} cx={cx} cy={cy} r={3.6 * k} fill="#fff" stroke="#0284c7" strokeWidth={1.6 * k} />
        ) : (
          <circle
            key={j.name}
            cx={cx}
            cy={cy}
            r={3.8 * k}
            fill="#0c4a6e"
            fillOpacity={0.35}
            stroke="#fff"
            strokeWidth={1.4 * k}
            strokeDasharray={`${2 * k} ${1.6 * k}`}
          />
        );
      })}
    </g>
  );
}

// Frames 1.5: the marks on a frame of a seen finding. Points from the pose model and from
// the coaching model are drawn alike (the source is kept in the data, not ranked here); a
// line or an area the coaching model marked is drawn under them. No angle is drawn.
function MarkedOverlay({
  skeleton,
  w,
  h,
  k,
  delayMs,
}: {
  skeleton: FrameSkeleton;
  w: number;
  h: number;
  k: number;
  delayMs: number;
}) {
  const at = new Map(skeleton.joints.map((j) => [j.name, j] as const));
  const px = (p: [number, number]): [number, number] => [p[0] * w, p[1] * h];
  return (
    <g
      className="feedback-enter"
      style={{ animationDelay: `${delayMs}ms` }}
      data-marks={drawnMarks({ skeleton, highlight: null })}
    >
      {skeleton.regions.map((r, n) => {
        const pts = r.points.map((p) => px(p).join(",")).join(" ");
        return r.kind === "area" ? (
          <polygon
            key={n}
            points={pts}
            fill="#fbbf24"
            fillOpacity={0.22}
            stroke="#fbbf24"
            strokeWidth={1.6 * k}
            strokeLinejoin="round"
          />
        ) : (
          <polyline
            key={n}
            points={pts}
            fill="none"
            stroke="#fbbf24"
            strokeWidth={2 * k}
            strokeDasharray={`${5 * k} ${4 * k}`}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}
      {skeleton.segments.map(([a, b]) => {
        const ja = at.get(a);
        const jb = at.get(b);
        if (!ja || !jb) return null;
        const [x1, y1] = px(ja.at);
        const [x2, y2] = px(jb.at);
        return (
          <g key={`${a}-${b}`}>
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#0c4a6e" strokeOpacity={0.45} strokeWidth={4.2 * k} strokeLinecap="round" />
            <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#fff" strokeWidth={2.2 * k} strokeLinecap="round" />
          </g>
        );
      })}
      {skeleton.joints.map((j) => {
        const [cx, cy] = px(j.at);
        return (
          <circle
            key={j.name}
            cx={cx}
            cy={cy}
            r={3.8 * k}
            fill="#fff"
            stroke="#0284c7"
            strokeWidth={1.6 * k}
            data-source={j.source}
          >
            <title>{j.note ? `${j.name}: ${j.note}` : j.name}</title>
          </circle>
        );
      })}
    </g>
  );
}

const PART_TEXT: Record<string, string> = {
  arm: "Arm area",
  legs: "Legs area",
  body: "Body area",
  head: "Head area",
};

// Frames 1.6: the part of the swimmer a finding is about, outlined when no body point passed
// the checks. Dashed and labelled as an area, so it never reads as a tracked joint.
function HighlightBox({
  highlight,
  w,
  h,
  k,
  delayMs,
}: {
  highlight: NonNullable<ProblemFrame["highlight"]>;
  w: number;
  h: number;
  k: number;
  delayMs: number;
}) {
  const [x0, y0, x1, y1] = highlight.box;
  const label = highlight.kind === "swimmer" ? "Swimmer" : (PART_TEXT[highlight.part] ?? "Area");
  return (
    <g className="feedback-enter" style={{ animationDelay: `${delayMs}ms` }} data-highlight={highlight.kind}>
      <rect
        x={x0 * w}
        y={y0 * h}
        width={(x1 - x0) * w}
        height={(y1 - y0) * h}
        rx={14 * k}
        fill="#fbbf24"
        fillOpacity={0.12}
        stroke="#fbbf24"
        strokeWidth={2 * k}
        strokeDasharray={`${7 * k} ${5 * k}`}
      />
      <text
        x={x0 * w + 8 * k}
        y={y1 * h - 8 * k}
        fontSize={10.5 * k}
        fontWeight={700}
        fill="#fde68a"
        stroke="#0c4a6e"
        strokeWidth={2.4 * k}
        paintOrder="stroke"
      >
        {label}
      </text>
    </g>
  );
}

const CALLOUT_CHARS = 30; // characters per line before wrapping
const CALLOUT_LINES = 4;

function Callout({
  callout,
  skeleton,
  highlight,
  box,
  unit,
  w,
  h,
  k,
  delayMs,
}: {
  callout: NonNullable<ProblemFrame["callout"]>;
  skeleton: FrameSkeleton | null;
  highlight: ProblemFrame["highlight"];
  box: { x: number; y: number; w: number; h: number };
  unit: number; // picture units per screen pixel (0 before it is measured)
  w: number;
  h: number;
  k: number;
  delayMs: number;
}) {
  // Bigger type when the view is narrow (a phone), so it stays readable.
  // At least 11 screen pixels, and as large as the frame allows on a wide screen.
  const font = Math.max(12.5 * k, 11 * unit);
  const pad = font * 0.64;
  const fits = Math.floor((box.w * 0.9 - 2 * pad) / (font * 0.53));
  const all = wrapWords(callout.text, Math.max(18, Math.min(CALLOUT_CHARS, fits)));
  const lines =
    all.length > CALLOUT_LINES
      ? [...all.slice(0, CALLOUT_LINES - 1), `${all.slice(CALLOUT_LINES - 1).join(" ")}`]
      : all;
  const longest = Math.max(...lines.map((l) => l.length));
  const size = {
    w: Math.min(longest * font * 0.53 + 2 * pad, box.w * 0.92),
    h: lines.length * font * 1.25 + 2 * pad - font * 0.25,
  };
  const anchor: [number, number] = [callout.to[0] * w, callout.to[1] * h];
  const ys = [
    ...(skeleton?.joints ?? []).map((j) => j.at[1] * h),
    ...(skeleton?.regions ?? []).flatMap((r) => r.points.map((p) => p[1] * h)),
    ...(highlight ? [highlight.box[1] * h, highlight.box[3] * h] : []),
    anchor[1],
  ];
  // Pointing nowhere (the swimmer was not found): the box sits at the top of the view.
  const body =
    callout.pointsTo === "none"
      ? { y0: box.y + box.h, y1: box.y + box.h }
      : { y0: Math.min(...ys), y1: Math.max(...ys) };
  const at = placeCallout(box, body, anchor, size, 14 * k);
  // A line to the body point, the marked line or the outlined part; the whole swimmer's
  // outline needs none, and nothing is pointed at when the swimmer was not found.
  const pointer = ["joint", "line", "region"].includes(callout.pointsTo);
  const fromY = at.above ? at.y + size.h : at.y;
  const fromX = Math.min(Math.max(anchor[0], at.x + 10 * k), at.x + size.w - 10 * k);
  return (
    <g
      className="feedback-enter"
      style={{ animationDelay: `${delayMs}ms` }}
      data-callout={callout.source}
    >
      {pointer && (
        <>
          <line x1={fromX} y1={fromY} x2={anchor[0]} y2={anchor[1]} stroke="#fbbf24" strokeWidth={1.6 * k} />
          <circle cx={anchor[0]} cy={anchor[1]} r={5 * k} fill="#fbbf24" stroke="#fff" strokeWidth={1.5 * k} />
        </>
      )}
      <rect x={at.x} y={at.y} width={size.w} height={size.h} rx={7 * k} fill="#fbbf24" />
      <text x={at.x + pad} y={at.y + pad + font * 0.82} fontSize={font} fontWeight={600} fill="#0f172a">
        {lines.map((l, n) => (
          <tspan key={n} x={at.x + pad} dy={n ? font * 1.25 : 0}>
            {l}
          </tspan>
        ))}
      </text>
    </g>
  );
}

// The arc of the pictured angle at its joint, between the two segments that meet there.
function angleArc(
  skeleton: FrameSkeleton,
  w: number,
  h: number,
  r: number,
): { d: string; tx: number; ty: number } | null {
  if (!skeleton.angleAt || skeleton.angleDeg === null) return null;
  const i = skeleton.joints.findIndex((j) => j.name === skeleton.angleAt);
  const mid = skeleton.joints[i];
  const a = skeleton.joints[i - 1];
  const b = skeleton.joints[i + 1];
  if (!mid || !a || !b) return null;
  const [mx, my] = [mid.at[0] * w, mid.at[1] * h];
  const ua = Math.atan2(a.at[1] * h - my, a.at[0] * w - mx);
  const ub = Math.atan2(b.at[1] * h - my, b.at[0] * w - mx);
  let sweep = ub - ua;
  while (sweep > Math.PI) sweep -= 2 * Math.PI;
  while (sweep < -Math.PI) sweep += 2 * Math.PI;
  const [x1, y1] = [mx + r * Math.cos(ua), my + r * Math.sin(ua)];
  const [x2, y2] = [mx + r * Math.cos(ub), my + r * Math.sin(ub)];
  const half = ua + sweep / 2;
  return {
    d: `M ${x1} ${y1} A ${r} ${r} 0 0 ${sweep > 0 ? 1 : 0} ${x2} ${y2}`,
    tx: mx + r * 1.9 * Math.cos(half),
    ty: my + r * 1.9 * Math.sin(half),
  };
}

function Filmstrip({
  frames,
  urls,
  selected,
  onSelect,
}: {
  frames: ProblemFrame[];
  urls: Record<string, string>;
  selected: number;
  onSelect: (i: number) => void;
}) {
  // Phase 10K: the strip scrolls on its own (a mouse could not reach frames past the edge: a
  // vertical wheel does not move a horizontal list, and macOS hides the scrollbar). Buttons
  // appear only when it overflows; they move the strip, never the chosen frame or finding.
  const list = useRef<HTMLOListElement>(null);
  const [edges, setEdges] = useState({ overflow: false, start: true, end: true });
  const measure = useCallback(() => {
    const el = list.current;
    if (!el) return;
    const overflow = el.scrollWidth > el.clientWidth + 1;
    const next = {
      overflow,
      start: el.scrollLeft <= 1,
      end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 1,
    };
    setEdges((e) =>
      e.overflow === next.overflow && e.start === next.start && e.end === next.end ? e : next,
    );
  }, []);
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    measure();
    const seen = new ResizeObserver(measure);
    seen.observe(el);
    for (const child of Array.from(el.children)) seen.observe(child);
    return () => seen.disconnect();
  }, [measure, frames.length]);

  // Keep a frame inside the strip without scrolling the page (scrollIntoView would).
  const reveal = useCallback((i: number, smooth: boolean) => {
    const el = list.current;
    const item = el?.children[i] as HTMLElement | undefined;
    if (!el || !item) return;
    const pad = 8;
    const left = item.offsetLeft - el.offsetLeft;
    const right = left + item.offsetWidth;
    let to: number | null = null;
    if (left - pad < el.scrollLeft) to = Math.max(0, left - pad);
    else if (right + pad > el.scrollLeft + el.clientWidth) to = right + pad - el.clientWidth;
    if (to !== null) el.scrollTo({ left: to, behavior: smooth && !reducedMotion() ? "smooth" : "auto" });
  }, []);
  // the chosen frame comes into view when it changes (a click, a key, another finding)
  useEffect(() => {
    reveal(selected, true);
  }, [selected, reveal, frames]);

  const page = (direction: -1 | 1) => {
    const el = list.current;
    if (!el) return;
    el.scrollBy({
      left: direction * Math.max(el.clientWidth * 0.8, 80),
      behavior: reducedMotion() ? "auto" : "smooth",
    });
  };
  const arrow = (direction: -1 | 1) => (
    <button
      type="button"
      onClick={() => page(direction)}
      disabled={direction < 0 ? edges.start : edges.end}
      aria-label={direction < 0 ? "Previous frames" : "Next frames"}
      data-strip-button={direction < 0 ? "previous" : "next"}
      className="flex h-12 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-950/55 text-white ring-1 ring-white/20 backdrop-blur transition hover:bg-sky-950/75 focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:outline-none disabled:cursor-default disabled:opacity-30 sm:h-16"
    >
      <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
        <path d={direction < 0 ? "m12.5 5-5 5 5 5" : "m7.5 5 5 5-5 5"} strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  );

  return (
    <div className="flex min-w-0 shrink-0 items-center gap-1.5" data-filmstrip data-overflow={edges.overflow}>
      {edges.overflow && arrow(-1)}
      <ol
        ref={list}
        onScroll={measure}
        className="aq-strip flex min-w-0 flex-1 gap-1.5 overflow-x-auto overscroll-x-contain pb-1 sm:gap-2"
        aria-label="Frames"
      >
        {frames.map((f, i) => (
          <li
            key={f.image}
            className="feedback-enter shrink-0 py-0.5 first:pl-0.5 last:pr-0.5"
            style={{ animationDelay: `${i * ENTER_STAGGER_MS}ms` }}
          >
            <button
              type="button"
              onClick={() => onSelect(i)}
              onFocus={() => reveal(i, false)}
              aria-pressed={i === selected}
              aria-label={`Frame at ${formatClock(f.t)}`}
              className={`block overflow-hidden rounded-lg ring-2 transition duration-300 focus-visible:ring-sky-300 focus-visible:outline-none ${
                i === selected ? "ring-amber-400" : "ring-white/20 hover:ring-white/60"
              }`}
            >
              <Thumb
                // the small copy stored for the filmstrip (frames 1.8), else the picture itself
                url={(f.thumb && urls[f.thumb]) || urls[f.image] || ""}
                time={formatClock(f.t)}
                // the chosen frame and its neighbours first; the stage shows the same file
                priority={Math.abs(i - selected) <= 1 ? "high" : "low"}
                onReady={measure}
              />
            </button>
          </li>
        ))}
      </ol>
      {edges.overflow && arrow(1)}
    </div>
  );
}

function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

// A frame's small picture, or its time when the picture cannot be loaded. Since frames 1.8 it is
// a 256 px copy stored for the filmstrip; for analyses stored before, it is the same file the
// stage shows (nothing extra is downloaded for them).
// Loaded at once, not lazily: a finding has a handful of frames, and a lazy picture in a strip
// that scrolls sideways is fetched late, one after another. The box keeps its size while the
// picture arrives, so nothing moves.
function Thumb({
  url,
  time,
  priority,
  onReady,
}: {
  url: string;
  time: string;
  priority: "high" | "low";
  onReady?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  if (!url || failed)
    return (
      <span
        data-frame-missing
        className="flex h-12 w-20 items-center justify-center bg-sky-950/60 text-[11px] font-medium text-sky-100 tabular-nums sm:h-16 sm:w-28"
      >
        {time}
      </span>
    );
  return (
    <span className="relative block h-12 w-20 bg-sky-950/50 sm:h-16 sm:w-28" data-thumb={loaded ? "loaded" : "loading"}>
      {!loaded && (
        <span className="absolute inset-0 flex items-center justify-center text-[11px] font-medium text-sky-100/80 tabular-nums">
          {time}
        </span>
      )}
      {/* eslint-disable-next-line @next/next/no-img-element -- signed Storage link */}
      <img
        src={url}
        alt=""
        className={`relative h-full w-full object-cover transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
        loading="eager"
        decoding="async"
        fetchPriority={priority}
        onLoad={() => {
          setLoaded(true);
          onReady?.();
        }}
        onError={() => {
          setFailed(true);
          onReady?.();
        }}
      />
    </span>
  );
}

// The example's floating card, filled from the real analysis. A block is left out when the
// analysis has nothing measured for it.
function ResultStatsCard({
  video,
  analysis,
  onClose,
}: {
  video: VideoRecord;
  analysis: AnalysisV1;
  onClose?: () => void;
}) {
  const rate = metric(analysis, "stroke_rate");
  const clip = analysis.clipDuration;
  const followed =
    analysis.swimStart !== null && analysis.swimEnd !== null && clip > 0
      ? Math.max(0, analysis.swimEnd - analysis.swimStart)
      : null;
  const pct = followed !== null ? Math.min(100, Math.round((followed / clip) * 100)) : 0;
  // Of the swim itself where the analysis says so (engine 0.3.0); of the whole clip before.
  const tracked = Math.round(
    analysis.quality.swimValidPosePct ?? analysis.quality.validPosePct,
  );
  return (
    <div className="flex h-full flex-col gap-3 rounded-2xl bg-surface p-4 shadow-xl ring-1 ring-sky-900/5">
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-700">
          <svg
            viewBox="0 0 24 24"
            className="h-6 w-6"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="16" cy="6" r="2" />
            <path d="m4 13 5-3 3 2 4-3M2 18c2 0 2-1.5 4-1.5S8 18 10 18s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5" />
          </svg>
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-lg font-semibold text-slate-900">
            {[video.distance, video.stroke].filter(Boolean).join(" ")}
          </p>
          <p className="text-sm text-slate-500">
            {video.camera}
            {clip > 0 ? ` · ${clip.toFixed(1)} s clip` : ""}
          </p>
        </div>
        {onClose && (
          <button
            onClick={onClose}
            aria-label="Hide stats"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        )}
      </div>

      {followed !== null && (
        <LaneProgress
          title="Swimming followed"
          value={`${followed.toFixed(1)} s`}
          pct={pct}
          left={`From ${formatClock(analysis.swimStart ?? 0)}`}
          right={`to ${formatClock(analysis.swimEnd ?? 0)}`}
        />
      )}

      <div className={`grid flex-1 gap-3 ${rate ? "grid-cols-2" : "grid-cols-1"}`}>
        {rate?.value != null && (
          <GaugeTile
            title="Stroke rate"
            badge={<Badge tone={statusTone[rate.status]}>{statusText[rate.status]}</Badge>}
          >
            <RateGauge value={Math.round(rate.value)} />
          </GaugeTile>
        )}
        <GaugeTile
          title="Tracking"
          badge={
            <Badge tone={gradeTone[analysis.quality.grade]}>
              {gradeText[analysis.quality.grade]}
            </Badge>
          }
        >
          <WaterGauge
            value={tracked}
            caption="% pose found"
            label={`Pose found in ${tracked}% of frames`}
          />
        </GaugeTile>
      </div>

    </div>
  );
}
