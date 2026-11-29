import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ARRIVAL_WINDOW_MS,
  arrivalDeadline,
  coachingPending,
  currentAdviceId,
  loadWhenStored,
  type Arrival,
} from "../app/lib/coachingArrival.ts";

// The delayed delivery of the advice and its frames, with a FAKE clock and FAKE loaders.
// Nothing here reads Firestore or calls a model.

const T0 = Date.UTC(2026, 10, 29, 16, 26, 44);
const ready = (over: Partial<Arrival> = {}): Arrival => ({
  status: "ready",
  finishedAt: new Date(T0),
  latestAnalysisId: "a1",
  latestAdviceId: null,
  adviceAnalysisId: null,
  ...over,
});

test("coaching is pending between the result and its advice, and only for a while", () => {
  assert.equal(coachingPending(ready(), T0 + 30_000), true);
  assert.equal(coachingPending(ready(), T0 + ARRIVAL_WINDOW_MS + 1), false);
  // The advice landed: no longer pending, and it is the one to show.
  const landed = ready({ latestAdviceId: "adv1", adviceAnalysisId: "a1" });
  assert.equal(coachingPending(landed, T0 + 90_000), false);
  assert.equal(currentAdviceId(landed), "adv1");
});

test("nothing is pending for a result that is not ready or has no finish time", () => {
  assert.equal(coachingPending(ready({ status: "analyzing" }), T0 + 1), false);
  assert.equal(coachingPending(ready({ finishedAt: null }), T0 + 1), false);
  assert.equal(arrivalDeadline(ready({ finishedAt: null })), null);
});

test("advice made for an earlier analysis is not shown with a re-run", () => {
  const rerun = ready({ latestAnalysisId: "a2", latestAdviceId: "adv1", adviceAnalysisId: "a1" });
  assert.equal(currentAdviceId(rerun), null);
  assert.equal(coachingPending(rerun, T0 + 1_000), true);
  // Records from before the summary existed keep their advice.
  assert.equal(currentAdviceId(ready({ latestAdviceId: "old" })), "old");
});

function fakeClock() {
  let now = T0;
  const waits: { at: number; run: () => void; off: boolean }[] = [];
  return {
    now: () => now,
    timer: (run: () => void, ms: number) => {
      const w = { at: now + ms, run, off: false };
      waits.push(w);
      return () => {
        w.off = true;
      };
    },
    // Runs the next scheduled wait, moving the clock to it. False when none is left.
    async next() {
      const w = waits.shift();
      if (!w) return false;
      now = w.at;
      if (!w.off) w.run();
      await settle();
      return true;
    },
    pending: () => waits.filter((w) => !w.off).length,
  };
}
const settle = () => new Promise((r) => setTimeout(r, 0));

test("frames stored after the advice are picked up without a reload", async () => {
  const clock = fakeClock();
  let reads = 0;
  const seen: (string | null)[] = [];
  loadWhenStored(
    async () => (++reads >= 3 ? "frames" : null), // stored by the third read
    (v) => seen.push(v),
    { retryUntilMs: T0 + ARRIVAL_WINDOW_MS, now: clock.now, timer: clock.timer },
  );
  await settle();
  assert.deepEqual(seen, [null]); // the page is told at once that nothing is there yet
  await clock.next();
  await clock.next();
  assert.deepEqual(seen, [null, "frames"]);
  assert.equal(reads, 3);
  assert.equal(clock.pending(), 0); // and it stops reading once it has them
});

test("an old result is read exactly once", async () => {
  const clock = fakeClock();
  let reads = 0;
  const seen: (string | null)[] = [];
  loadWhenStored(async () => (reads++, null), (v) => seen.push(v), {
    retryUntilMs: null,
    now: clock.now,
    timer: clock.timer,
  });
  await settle();
  assert.deepEqual(seen, [null]);
  assert.equal(reads, 1);
  assert.equal(clock.pending(), 0);
});

test("reads stop at the end of the window when the frames never come", async () => {
  const clock = fakeClock();
  let reads = 0;
  const seen: (string | null)[] = [];
  loadWhenStored(
    async () => {
      reads++;
      throw new Error("permission-denied"); // a missing document can read as denied
    },
    (v) => seen.push(v),
    { retryUntilMs: T0 + 20_000, now: clock.now, timer: clock.timer },
  );
  await settle();
  while (await clock.next());
  assert.deepEqual(seen, [null]);
  assert.equal(reads, 4); // at 0, 2, 6 and 14 s; the next wait would pass the window
});

test("leaving the page stops the reads and reports nothing more", async () => {
  const clock = fakeClock();
  const seen: (string | null)[] = [];
  let reads = 0;
  const stop = loadWhenStored(async () => (++reads > 1 ? "late" : null), (v) => seen.push(v), {
    retryUntilMs: T0 + ARRIVAL_WINDOW_MS,
    now: clock.now,
    timer: clock.timer,
  });
  await settle();
  stop();
  while (await clock.next());
  assert.deepEqual(seen, [null]);
  assert.equal(reads, 1);
});
