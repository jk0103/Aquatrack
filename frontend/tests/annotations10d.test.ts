// Frames 1.5 on the result page: frames of a finding the AI coach saw carry the pose model's
// points, the coach's own points where the pose has none, or both, with a callout. Hand-made
// documents in the stored shape (nothing here was produced by a model). Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

import { placeCallout, wrapWords } from "../app/lib/callout.ts";
import { drawnMarks, marksNote, parseAdviceFrames, parseSkeleton } from "../app/lib/problemFrames.ts";
import { seenNote } from "../app/lib/stageTopics.ts";

const joint = (name: string, x: number, y: number, source = "pose_estimator") => ({
  name,
  at: [x, y],
  verified: source === "pose_estimator",
  source,
  note: source === "gpt_generated" ? "as seen" : "",
});

const frame = (n: number, skeleton: unknown, extra: Record<string, unknown> = {}) => ({
  item_id: "s1",
  t_s: 10 + n,
  frame_index: 600 + n,
  cycle_index: 1,
  image: `${600 + n}.jpg`,
  width: 1920,
  height: 1080,
  arrows: [],
  skeleton,
  caption: "stroke cycle 1",
  role: "",
  measure: "",
  stands_out: false,
  frame_id: `s1-${600 + n}`,
  plain: false,
  focus: [0.1, 0.2, 0.8, 0.8],
  callout: { text: "The left elbow looks almost straight here.", to: [0.5, 0.5], joint: "left elbow", source: "model" },
  ...extra,
});

const doc = (frames: unknown[]) => ({
  kind: "advice",
  advice_id: "a",
  suggestions: [{ suggestion_id: "s1", kind: "recommendation", evidence: "visual", frames }],
});

test("pose, coach and hybrid marks are read with each point's source", () => {
  const parsed = parseAdviceFrames(
    doc([
      frame(1, {
        side: "left",
        source: "pose_estimator",
        joints: [joint("shoulder", 0.4, 0.4), joint("elbow", 0.5, 0.5), joint("wrist", 0.6, 0.6)],
        segments: ["shoulder-elbow", "elbow-wrist"],
      }),
      frame(2, {
        side: "left",
        source: "gpt_generated",
        joints: [joint("elbow", 0.5, 0.5, "gpt_generated"), joint("hand", 0.6, 0.6, "gpt_generated")],
        segments: ["elbow-hand"],
        regions: [{ label: "hips", kind: "line", points: [{ x: 0.3, y: 0.5 }, { x: 0.6, y: 0.6 }] }],
      }),
      frame(3, {
        side: "left",
        source: "hybrid",
        joints: [joint("shoulder", 0.4, 0.4), joint("elbow", 0.5, 0.5, "gpt_generated")],
        segments: ["shoulder-elbow"],
      }),
    ]),
  )!;
  const [g] = parsed.suggestions;
  assert.equal(g.frames.length, 3);
  assert.deepEqual(
    g.frames.map((f) => f.skeleton?.source),
    ["pose_estimator", "gpt_generated", "hybrid"],
  );
  assert.deepEqual(
    g.frames[2].skeleton?.joints.map((j) => j.source),
    ["pose_estimator", "gpt_generated"],
  );
  assert.equal(g.frames[1].skeleton?.joints[0].note, "as seen");
  assert.equal(g.frames[1].skeleton?.regions.length, 1);
  assert.ok(g.frames.every((f) => f.callout?.source === "model" && f.focus !== null));
  assert.equal(seenNote(g.frames), "Body points from the pose model and the AI coach, as each placed them");
  assert.equal(seenNote(g.frames.slice(1, 2)), "Body points placed by the AI coach on this frame");
});

test("a frame with only a line the coach marked, or only a callout, is still shown", () => {
  const onlyRegion = frame(1, {
    side: "",
    source: "gpt_generated",
    joints: [],
    regions: [{ label: "", kind: "area", points: [{ x: 0.3, y: 0.5 }, { x: 0.6, y: 0.6 }, { x: 0.4, y: 0.7 }] }],
  });
  const onlyCallout = frame(2, null);
  const [g] = parseAdviceFrames(doc([onlyRegion, onlyCallout]))!.suggestions;
  assert.equal(g.frames.length, 2);
  assert.equal(g.frames[0].skeleton?.regions[0].kind, "area");
  assert.equal(g.frames[1].skeleton, null);
  assert.equal(seenNote(g.frames.slice(1)), "What the AI coach pointed out, on your video");
});

test("frames 1.4 records (plain, nothing drawn) still render as before", () => {
  const plain = frame(1, null, { plain: true, callout: undefined });
  const [g] = parseAdviceFrames(doc([plain]))!.suggestions;
  assert.equal(g.frames.length, 1);
  assert.ok(g.frames[0].plain && g.frames[0].callout === null && g.frames[0].skeleton === null);
  assert.equal(seenNote(g.frames), "Your video as filmed: nothing is drawn on these frames");
});

test("points outside the picture and unknown sources are not trusted", () => {
  const bad = frame(1, {
    side: "left",
    source: "something_else",
    joints: [joint("elbow", 1.4, 0.5), joint("wrist", 0.6, 0.6, "gpt_generated")],
  });
  const [g] = parseAdviceFrames(doc([bad]))!.suggestions;
  // one point is left, which is no drawing; the frame keeps its callout
  assert.equal(g.frames[0].skeleton, null);
  assert.ok(g.frames[0].callout);
});

test("callout lines wrap and the box keeps off the marked body", () => {
  assert.deepEqual(wrapWords("The left elbow looks almost straight here.", 21), [
    "The left elbow looks",
    "almost straight here.",
  ]);
  const view = { x: 0, y: 0, w: 400, h: 225 };
  // body low in the view: the box goes above it, and stays inside the view
  const up = placeCallout(view, { y0: 120, y1: 200 }, [390, 150], { w: 180, h: 50 }, 14);
  assert.ok(up.above && up.y + 50 <= 120 && up.x + 180 <= 400);
  // body high in the view: below it
  const down = placeCallout(view, { y0: 10, y1: 80 }, [20, 50], { w: 180, h: 50 }, 14);
  assert.ok(!down.above && down.y >= 80 && down.x >= 0);
});

// Phase 10F follow-up (frames 1.7): the label is what is drawn, not what was considered.
test("the marks label and note follow what the frame draws", () => {
  const joint = (name: string, source: string) => ({ name, at: [0.4, 0.5], verified: true, source });
  const line = { kind: "line", label: "waist", points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.4 }] };
  const sk = (o: Record<string, unknown>) => parseSkeleton({ side: "left", segments: [], ...o });
  // stored as "hybrid" (a candidate was considered) but only pose points and the coach's line are drawn
  const real = { skeleton: sk({ source: "hybrid", joints: [joint("hip", "pose_estimator"), joint("knee", "pose_estimator")], regions: [line] }), highlight: null };
  assert.equal(drawnMarks(real), "hybrid");
  assert.equal(marksNote(real), "Body points from the pose model; the outline from the AI coach");
  // stored as "hybrid", but nothing of the coach's is drawn
  const poseOnly = { skeleton: sk({ source: "hybrid", joints: [joint("hip", "pose_estimator"), joint("knee", "pose_estimator")], regions: [] }), highlight: null };
  assert.equal(drawnMarks(poseOnly), "pose_estimator");
  assert.equal(marksNote(poseOnly), "Body points from the pose model");
  const gpt = { skeleton: sk({ source: "gpt_generated", joints: [joint("wrist", "gpt_generated"), joint("hand", "gpt_generated")] }), highlight: null };
  assert.equal(drawnMarks(gpt), "gpt_generated");
  const mixed = { skeleton: sk({ source: "hybrid", joints: [joint("wrist", "pose_estimator"), joint("hand", "gpt_generated")] }), highlight: null };
  assert.equal(marksNote(mixed), "Body points from the pose model and the AI coach");
  // only the coach's outline (stored by 1.6 as "gpt_generated", by 1.7 as "region_only")
  for (const source of ["gpt_generated", "region_only"]) {
    const region = { skeleton: sk({ source, joints: [], regions: [line] }), highlight: null };
    assert.equal(drawnMarks(region), "region_only", source);
    assert.match(marksNote(region), /no body point could be placed/);
  }
  const fallback = { skeleton: null, highlight: { kind: "region" as const, box: [0.1, 0.1, 0.5, 0.5] as [number, number, number, number], part: "arm" } };
  assert.equal(drawnMarks(fallback), "outline");
  assert.equal(drawnMarks({ skeleton: null, highlight: null }), "");
});
