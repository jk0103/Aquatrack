// What arrives after "ready". The worker marks a video ready as soon as the measurements
// are stored, and only then writes the interpretation, the feedback, the advice (one model
// call, a minute or more) and the frames that illustrate them. The result page is open by
// then, so it has to pick those up as they land, without a reload:
//
//   the advice    arrives as `latestAdviceId` on the video document the page already
//                 listens to. Nothing is polled for it.
//   the frames    are stored a moment after the document that names them, with no change
//                 to the video document. A read that finds nothing is repeated a few times,
//                 only while the job has just finished.
//
// Nothing here calls a model or asks the backend to do anything: it only reads what the
// worker stores. Once the window has passed (an old result, or a step that failed) the page
// reads once and shows what is there.

// How long after the job finished the rest may still be on its way. The advice call is
// bounded well inside this by the worker.
export const ARRIVAL_WINDOW_MS = 10 * 60 * 1000;

// Waits between repeated reads of a document that is not stored yet.
export const RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 15_000, 30_000, 60_000, 120_000];

export type Arrival = {
  status: string;
  finishedAt: Date | null; // when the job closed (job.finishedAt)
  latestAnalysisId: string | null;
  latestAdviceId: string | null;
  // The analysis the stored advice was made for (adviceSummary.analysisId); null on
  // records written before the summary existed.
  adviceAnalysisId: string | null;
};

// The advice to show: the latest one, unless it was made for an earlier analysis of this
// video (a re-run is ready before its own advice is).
export function currentAdviceId(v: Arrival): string | null {
  if (v.status !== "ready" || !v.latestAdviceId) return null;
  if (v.adviceAnalysisId && v.latestAnalysisId && v.adviceAnalysisId !== v.latestAnalysisId)
    return null;
  return v.latestAdviceId;
}

// When the rest of a just-finished result stops being expected, in ms since the epoch;
// null when nothing more is expected (not ready, or no finish time on record).
export function arrivalDeadline(v: Arrival): number | null {
  if (v.status !== "ready" || !v.finishedAt) return null;
  return v.finishedAt.getTime() + ARRIVAL_WINDOW_MS;
}

export function stillArriving(v: Arrival, nowMs: number): boolean {
  const until = arrivalDeadline(v);
  return until !== null && nowMs < until;
}

// The coaching is being written: the result is ready, its advice is not stored yet, and
// the job finished recently enough that it is still expected.
export function coachingPending(v: Arrival, nowMs: number): boolean {
  return stillArriving(v, nowMs) && currentAdviceId(v) === null;
}

type Timer = (run: () => void, ms: number) => () => void;

const browserTimer: Timer = (run, ms) => {
  const t = setTimeout(run, ms);
  return () => clearTimeout(t);
};

// Reads a stored document that may not be there yet. `load` resolves to null (or fails)
// when it is missing. The first answer is reported at once, null included, so the page
// never waits on something that may not come; while `retryUntilMs` has not passed the read
// is then repeated after each wait, and the document is reported when it is there. With no
// `retryUntilMs` it reads exactly once. Returns the function that stops it; nothing is
// reported after that.
export function loadWhenStored<T>(
  load: () => Promise<T | null>,
  onValue: (value: T | null) => void,
  opts: {
    retryUntilMs: number | null;
    now?: () => number;
    delays?: number[];
    timer?: Timer;
  },
): () => void {
  const now = opts.now ?? Date.now;
  const delays = opts.delays ?? RETRY_DELAYS_MS;
  const timer = opts.timer ?? browserTimer;
  let live = true;
  let cancelWait: (() => void) | null = null;
  const attempt = (n: number) => {
    load()
      .catch(() => null)
      .then((value) => {
        if (!live) return;
        const wait = delays[n];
        const again =
          value === null &&
          wait !== undefined &&
          opts.retryUntilMs !== null &&
          now() + wait <= opts.retryUntilMs;
        if (value !== null || n === 0) onValue(value);
        if (again) cancelWait = timer(() => attempt(n + 1), wait);
      });
  };
  attempt(0);
  return () => {
    live = false;
    cancelWait?.();
  };
}
