// Read-only: how a stored result loads, split into the parts that matter (Phase 10H). Nothing
// is written; no upload, no analysis. Each run is a fresh browser context (cold cache), logged
// in first, then the result page is opened by a full load and watched for 15 seconds.
//
//   DEPLOYED=https://… LIVE_EMAIL=… LIVE_PASSWORD=… LIVE_VIDEO=<id> TIMING_TAG=<tag> \
//     RUNS=3 npx playwright test e2e/live_results_timing.spec.ts
//
// Times are milliseconds from the start of the result page's own navigation:
//   content  the result is on the page (the stage with the header and overview)
//   frame    the first annotated frame's picture is loaded and on the stage
//   thumbs   every filmstrip picture of the open finding is loaded
//   links    the Storage link lookups (first start, last end, how many)
//   images   the frame pictures downloaded (count, bytes)
//   video    the original video's requests before anyone pressed play (count, bytes, end)
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { test, type Request } from "@playwright/test";

import { REPO } from "./helpers";

const BASE = (process.env.DEPLOYED ?? "").replace(/\/$/, "");
const VIDEO = process.env.LIVE_VIDEO ?? "";
const TAG = process.env.TIMING_TAG ?? "timing";
const RUNS = Number(process.env.RUNS ?? "3");
const WIDTH = Number(process.env.TIMING_WIDTH ?? "1440");
const OUT = path.join(REPO, "docs/private/validation/phase10h");
test.skip(!BASE || !VIDEO || !process.env.LIVE_EMAIL, "no timing asked for");
test.setTimeout(3 * 60_000);

// Watches the page from its first script: when the parts appear, once each.
const WATCH = `
  window.__aq = {};
  const mark = (k) => { if (!(k in window.__aq)) window.__aq[k] = Math.round(performance.now()); };
  const tick = () => {
    if (document.querySelector('[data-stage]')) mark('content');
    const img = document.querySelector('[data-stage] svg[role=img] image');
    if (img) { mark('frameEl'); window.__aq.frameHref = img.getAttribute('href'); }
    const th = [...document.querySelectorAll('[data-thumb]')];
    if (th.length) { mark('thumbsEl'); if (th.every((t) => t.dataset.thumb === 'loaded')) mark('thumbs'); }
    if (performance.now() < 30000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
`;

type Seen = { url: string; kind: string; start: number; end: number; bytes: number; range: string };

for (let run = 1; run <= RUNS; run++) {
  test(`result loading, run ${run}`, async ({ page }) => {
    mkdirSync(OUT, { recursive: true });
    await page.setViewportSize({ width: WIDTH, height: WIDTH < 768 ? 844 : 900 });
    await page.goto(`${BASE}/login`);
    await page.getByLabel("Email").fill(process.env.LIVE_EMAIL!);
    await page.getByLabel("Password", { exact: true }).fill(process.env.LIVE_PASSWORD!);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL(`${BASE}/`, { timeout: 30_000 });
    await page.waitForTimeout(1500);

    const seen: Seen[] = [];
    const record = async (req: Request, failed = false) => {
      const url = req.url();
      if (!url.includes("firebasestorage")) return;
      const t = req.timing();
      const sizes = failed ? null : await req.sizes().catch(() => null);
      const res = failed ? null : await req.response().catch(() => null);
      seen.push({
        url,
        kind: url.includes(".mp4") || req.resourceType() === "media"
          ? "video"
          : url.includes("alt=media")
            ? "image"
            : "link",
        start: t.startTime,
        end: t.startTime + Math.max(t.responseEnd, 0),
        bytes: sizes?.responseBodySize ?? 0,
        range: res ? ((await res.headerValue("content-range")) ?? "") : "failed",
      });
    };
    page.on("requestfinished", (r) => void record(r));
    page.on("requestfailed", (r) => void record(r, true));

    // Bytes actually received per request, also for the ones the browser cut short (the
    // video's range requests are aborted part-way, and Playwright reports no size for them).
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Network.enable");
    const urlOf = new Map<string, string>();
    const got = new Map<string, number>();
    // the browser's own priority for each request (first and last), and what asked for it
    const prio = new Map<string, string>();
    cdp.on("Network.requestWillBeSent", (e) => {
      urlOf.set(e.requestId, e.request.url);
      prio.set(e.request.url, `${e.request.initialPriority ?? ""}/${e.initiator?.type ?? ""}`);
    });
    cdp.on("Network.resourceChangedPriority", (e) => {
      const u = urlOf.get(e.requestId);
      if (u) prio.set(u, `${prio.get(u)}>${e.newPriority}`);
    });
    cdp.on("Network.dataReceived", (e) => got.set(e.requestId, (got.get(e.requestId) ?? 0) + e.encodedDataLength));
    cdp.on("Network.loadingFinished", (e) => got.set(e.requestId, Math.max(got.get(e.requestId) ?? 0, e.encodedDataLength)));
    cdp.on("Network.loadingFailed", () => {});

    await page.addInitScript(WATCH);
    await page.goto(`${BASE}/history/${VIDEO}`);
    await page.waitForTimeout(15_000);
    const marks: Record<string, unknown> = await page.evaluate(() => {
      const w = window as unknown as { __aq: Record<string, unknown> };
      const href = w.__aq.frameHref as string | undefined;
      const entry = href
        ? (performance.getEntriesByName(href)[0] as PerformanceResourceTiming | undefined)
        : undefined;
      return {
        origin: performance.timeOrigin,
        ...w.__aq,
        frameHref: undefined,
        frameResponseEnd: entry ? Math.round(entry.responseEnd) : null,
        thumbCount: document.querySelectorAll("[data-thumb]").length,
        thumbNatural: [...document.querySelectorAll("[data-thumb] img")].map(
          (i) => `${(i as HTMLImageElement).naturalWidth}x${(i as HTMLImageElement).naturalHeight}`,
        ),
      };
    });
    const origin = marks.origin as number;
    const rel = (ms: number) => Math.round(ms - origin);
    const name = (u: string) =>
      decodeURIComponent(u.split("/o/")[1]?.split("?")[0] ?? "").split("/").slice(-2).join("/");
    const of = (k: string) => seen.filter((s) => s.kind === k && s.start >= origin);
    const span = (xs: Seen[]) =>
      xs.length
        ? {
            count: xs.length,
            first: rel(Math.min(...xs.map((x) => x.start))),
            last: rel(Math.max(...xs.map((x) => x.end))),
            bytes: xs.reduce((n, x) => n + x.bytes, 0),
          }
        : { count: 0 };
    const frameEl = marks.frameEl as number | undefined;
    const fre = marks.frameResponseEnd as number | null;
    const summary = {
      tag: TAG,
      run,
      width: WIDTH,
      content: marks.content ?? null,
      frame: frameEl === undefined ? null : Math.max(frameEl, fre ?? 0),
      thumbs: marks.thumbs ?? null,
      links: span(of("link")),
      images: span(of("image")),
      video: span(of("video")),
      thumbNatural: marks.thumbNatural,
      requests: [...seen]
        .filter((s) => s.start >= origin)
        .sort((a, b) => a.start - b.start)
        .map((s) => ({ kind: s.kind, what: name(s.url), start: rel(s.start), end: rel(s.end), bytes: s.bytes, range: s.range, priority: prio.get(s.url) ?? "" })),
    };
    const wire = { video: 0, image: 0, link: 0 } as Record<string, number>;
    for (const [rid, n] of got) {
      const u = urlOf.get(rid) ?? "";
      if (!u.includes("firebasestorage")) continue;
      wire[u.includes(".mp4") ? "video" : u.includes("alt=media") ? "image" : "link"] += n;
    }
    (summary as Record<string, unknown>).wireBytes = wire;
    writeFileSync(path.join(OUT, `${TAG}-${run}.json`), JSON.stringify(summary, null, 2));
    console.log(
      `${TAG} run ${run}: content ${summary.content} frame ${summary.frame} thumbs ${summary.thumbs}` +
        ` wire ${JSON.stringify(wire)} links ${JSON.stringify(summary.links)} images ${JSON.stringify(summary.images)} video ${JSON.stringify(summary.video)}`,
    );
  });
}
