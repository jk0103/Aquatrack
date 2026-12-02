// Parser tests for problem-frame documents (src/aquatrack/contracts.py, ProblemFrames).
// Hand-written documents in the backend's shape; no real video. Run: npm test
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatClock,
  framesForPriorities,
  parseProblemFrames,
} from "../app/lib/problemFrames.ts";

const arrow = (label = "Longer cycle: 1.44 s (usual 1.20)") => ({
  joint: "right wrist",
  to: [0.45, 0.7],
  label_at: [0.37, 0.5],
  label,
});
const frame = (n: number, extra: Record<string, unknown> = {}) => ({
  item_id: "fb.priority.issue.timing.uneven_rhythm",
  rank: 1,
  t_s: n,
  frame_index: n * 25,
  cycle_index: n,
  image: `analysis/u/v/a/frames/f/${n}.jpg`,
  width: 1280,
  height: 720,
  arrows: [arrow()],
  ...extra,
});

test("frames are read with their arrows, at most five", () => {
  const doc = { feedback_id: "f", frames: [1, 2, 3, 4, 5, 6, 7].map((n) => frame(n)) };
  const parsed = parseProblemFrames(doc);
  assert.ok(parsed);
  assert.equal(parsed.frames.length, 5);
  assert.deepEqual(parsed.frames[0].arrows[0].to, [0.45, 0.7]);
  assert.equal(parsed.emptyReason, "");
});

test("a frame without a usable arrow or image is dropped, and labels are cut to six words", () => {
  const parsed = parseProblemFrames({
    frames: [
      frame(1, { arrows: [] }),
      frame(2, { image: "" }),
      frame(3, { arrows: [{ ...arrow(), to: [1.4, 0.2] }] }), // outside the picture
      frame(4, { arrows: [arrow("one two three four five six seven eight")] }),
    ],
  });
  assert.ok(parsed);
  assert.equal(parsed.frames.length, 1);
  assert.equal(parsed.frames[0].arrows[0].label, "one two three four five six");
});

test("an empty document keeps its reason; an unknown or missing reason reads as no trusted frame", () => {
  assert.equal(parseProblemFrames({ frames: [], empty_reason: "no_issue" })?.emptyReason, "no_issue");
  assert.equal(parseProblemFrames({ frames: [], empty_reason: "nope" })?.emptyReason, "no_trusted_frame");
  assert.equal(parseProblemFrames({ frames: [frame(1, { arrows: [] })] })?.emptyReason, "no_trusted_frame");
  assert.equal(parseProblemFrames(null), null);
  assert.equal(parseProblemFrames({}), null);
});

test("only frames for priorities in this feedback are shown", () => {
  const parsed = parseProblemFrames({
    frames: [frame(1), frame(2, { item_id: "fb.issue.something_else" })],
  });
  assert.deepEqual(
    framesForPriorities(parsed, ["fb.priority.issue.timing.uneven_rhythm"]).map((f) => f.t),
    [1],
  );
  assert.deepEqual(framesForPriorities(parsed, []), []);
  assert.deepEqual(framesForPriorities(null, ["x"]), []);
});

test("timestamps read as minutes and seconds", () => {
  assert.equal(formatClock(3.24), "0:03.24");
  assert.equal(formatClock(65.5), "1:05.50");
});

// ---------- skeletons and the frames of AI suggestions ----------

import { adviceFramesId, parseAdviceFrames, parseSkeleton } from "../app/lib/problemFrames.ts";

const skeleton = (extra: Record<string, unknown> = {}) => ({
  side: "right",
  joints: [
    { name: "shoulder", at: [0.55, 0.4], verified: true },
    { name: "elbow", at: [0.5, 0.55], verified: true },
    { name: "wrist", at: [0.45, 0.7], verified: true },
  ],
  segments: ["shoulder-elbow", "elbow-wrist"],
  angle_at: "elbow",
  angle_deg: 121.4,
  trail_of: "wrist",
  trail: [
    { x: 0.6, y: 0.5 },
    { x: 0.52, y: 0.62 },
    { x: 0.45, y: 0.7 },
  ],
  ...extra,
});

test("a frame stored before skeletons existed is read as before, with none", () => {
  const parsed = parseProblemFrames({ feedback_id: "f", frames: [frame(1)] });
  assert.ok(parsed);
  assert.equal(parsed.frames[0].skeleton, null);
  assert.equal(parsed.frames[0].caption, "");
  assert.equal(parsed.frames[0].role, "");
});

test("a skeleton keeps only joints inside the picture and what can be drawn from them", () => {
  const whole = parseSkeleton(skeleton());
  assert.ok(whole);
  assert.deepEqual(whole.segments, [
    ["shoulder", "elbow"],
    ["elbow", "wrist"],
  ]);
  assert.equal(whole.angleDeg, 121.4);
  assert.deepEqual(whole.trail[2], [0.45, 0.7]);
  // the wrist was placed outside the picture: no line, angle or path may use it
  const cut = parseSkeleton(
    skeleton({
      joints: [
        { name: "shoulder", at: [0.55, 0.4], verified: true },
        { name: "elbow", at: [0.5, 0.55], verified: true },
        { name: "wrist", at: [1.2, 0.7], verified: true },
      ],
    }),
  );
  assert.ok(cut);
  assert.deepEqual(cut.segments, [["shoulder", "elbow"]]);
  assert.deepEqual(cut.trail, []);
  assert.equal(cut.trailOf, "");
  // fewer than two joints, or nonsense: no skeleton at all
  assert.equal(parseSkeleton(skeleton({ joints: [{ name: "wrist", at: [0.4, 0.7] }] })), null);
  assert.equal(parseSkeleton("skeleton"), null);
  // an impossible angle is not shown, and "verified" must be said outright
  const odd = parseSkeleton(
    skeleton({
      angle_deg: 400,
      joints: [
        { name: "shoulder", at: [0.55, 0.4] },
        { name: "elbow", at: [0.5, 0.55], verified: "yes" },
        { name: "wrist", at: [0.45, 0.7], verified: true },
      ],
    }),
  );
  assert.ok(odd);
  assert.equal(odd.angleDeg, null);
  assert.equal(odd.angleAt, "");
  assert.deepEqual(
    odd.joints.map((j) => j.verified),
    [false, false, true],
  );
});

const group = (id: string, extra: Record<string, unknown> = {}) => ({
  suggestion_id: id,
  feature: "front_phase_s",
  shows: "The reach and the catch.",
  evidence: "tracked",
  frames: [1, 2].map((n) => frame(n, { item_id: id, skeleton: skeleton(), role: n === 1 ? "start" : "end" })),
  empty_reason: "",
  ...extra,
});

test("advice frames are read per suggestion, at most three each, never another's", () => {
  const parsed = parseAdviceFrames({
    kind: "advice",
    advice_id: "abc",
    suggestions: [
      group("s1", {
        frames: [1, 2, 3, 4].map((n) => frame(n, { item_id: "s1", skeleton: skeleton() })),
      }),
      group("s2", { frames: [frame(1, { item_id: "s1" }), frame(2, { item_id: "s2" })] }),
      { feature: "x" }, // no suggestion id
    ],
  });
  assert.ok(parsed);
  assert.equal(parsed.adviceId, "abc");
  assert.equal(parsed.suggestions.length, 2);
  assert.equal(parsed.suggestions[0].frames.length, 3);
  assert.deepEqual(
    parsed.suggestions[1].frames.map((f) => f.t),
    [2],
  );
  assert.equal(parsed.suggestions[0].frames[0].skeleton?.joints.length, 3);
  assert.equal(adviceFramesId("abc"), "advice-abc");
});

test("a problem-frames document is not mistaken for advice frames, and the reverse", () => {
  assert.equal(parseAdviceFrames({ feedback_id: "f", frames: [frame(1)] }), null);
  assert.equal(parseAdviceFrames(null), null);
  assert.equal(parseProblemFrames({ kind: "advice", suggestions: [group("s1")] }), null);
});

test("frames with an unverified joint are never passed on as tracked", () => {
  const loose = skeleton({
    joints: [
      { name: "shoulder", at: [0.55, 0.4], verified: true },
      { name: "elbow", at: [0.5, 0.55], verified: false },
      { name: "wrist", at: [0.45, 0.7], verified: false },
    ],
  });
  const parsed = parseAdviceFrames({
    kind: "advice",
    suggestions: [
      group("s1", { frames: [frame(1, { item_id: "s1", skeleton: loose })] }),
      group("s2", { evidence: "exploratory", frames: [frame(1, { item_id: "s2", skeleton: skeleton() })] }),
      group("s3", { frames: [], empty_reason: "no_frame_rule" }),
      group("s4", { frames: [frame(1, { item_id: "s4", arrows: [] })], empty_reason: "" }),
    ],
  });
  assert.ok(parsed);
  assert.deepEqual(
    parsed.suggestions.map((g) => g.evidence),
    ["estimated", "exploratory", "tracked", "tracked"],
  );
  assert.deepEqual(
    parsed.suggestions.map((g) => g.emptyReason),
    ["", "", "no_frame_rule", "no_trusted_frame"],
  );
});

test("frames 1.8: a frame names its filmstrip copy; earlier frames have none", () => {
  const parsed = parseProblemFrames({
    frames: [frame(1, { thumb: "analysis/u/v/a/frames/f/1.thumb.jpg" }), frame(2)],
  });
  assert.ok(parsed);
  assert.equal(parsed.frames[0].thumb, "analysis/u/v/a/frames/f/1.thumb.jpg");
  assert.equal(parsed.frames[0].image, "analysis/u/v/a/frames/f/1.jpg"); // the stage's picture
  assert.equal(parsed.frames[1].thumb, ""); // the filmstrip then shows the picture itself
});
