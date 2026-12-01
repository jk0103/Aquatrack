// Read-only: how the frame pictures of a stored result load on the deployed page (resource
// timings), to find the slow part before changing anything. Nothing is written.
//
//   DEPLOYED=https://… LIVE_EMAIL=… LIVE_PASSWORD=… LIVE_VIDEO=<id> \
//     npx playwright test e2e/live_frames_timing.spec.ts
import { writeFileSync } from "node:fs";
import path from "node:path";

import { test } from "@playwright/test";

import { REPO } from "./helpers";

const BASE = (process.env.DEPLOYED ?? "").replace(/\/$/, "");
const VIDEO = process.env.LIVE_VIDEO ?? "";
test.skip(!BASE || !VIDEO || !process.env.LIVE_EMAIL, "no timing asked for");
test.setTimeout(5 * 60_000);

test("frame loading on the live result", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(process.env.LIVE_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.LIVE_PASSWORD!);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 30_000 });
  const t0 = Date.now();
  await page.goto(`${BASE}/history/${VIDEO}`);
  await page.waitForTimeout(12_000);
  const out = await page.evaluate(() => {
    const nav = performance.timeOrigin;
    const res = performance.getEntriesByType("resource") as PerformanceResourceTiming[];
    const storage = res.filter((r) => r.name.includes("firebasestorage"));
    const imgs = [...document.querySelectorAll('section[aria-label="Your swim"] img')] as HTMLImageElement[];
    const thumbs = [...document.querySelectorAll("[data-thumb]")].map((t) => (t as HTMLElement).dataset.thumb);
    return {
      timeOrigin: nav,
      requests: storage.map((r) => ({
        kind: r.name.includes("alt=media") ? "image" : "link",
        // the object's folder and file name only (no token): which picture it is
        what: decodeURIComponent(r.name.split("/o/")[1]?.split("?")[0] ?? "").split("/").slice(-2).join("/"),
        initiator: r.initiatorType,
        start: Math.round(r.startTime),
        end: Math.round(r.responseEnd),
        bytes: r.encodedBodySize,
      })),
      images: imgs.map((i) => ({
        loading: i.loading,
        complete: i.complete,
        natural: `${i.naturalWidth}x${i.naturalHeight}`,
        shown: `${Math.round(i.getBoundingClientRect().width)}x${Math.round(i.getBoundingClientRect().height)}`,
        x: Math.round(i.getBoundingClientRect().x),
      })),
      thumbs,
      firestore: res.filter((r) => r.name.includes("firestore")).map((r) => [Math.round(r.startTime), Math.round(r.responseEnd)]),
    };
  });
  // the pace chart's axis: same-day swims must read apart
  await page.goto(`${BASE}/progress`);
  await page.locator("[data-performance] svg").first().waitFor({ timeout: 60_000 });
  const axis = await page.locator("[data-performance] svg text").evaluateAll((ts) => ts.map((t) => t.textContent));
  (out as Record<string, unknown>).axis = axis;
  writeFileSync(path.join(REPO, `docs/private/validation/live_10g/frames_timing${process.env.TIMING_TAG ? `_${process.env.TIMING_TAG}` : ""}.json`), JSON.stringify({ wall: Date.now() - t0, ...out }, null, 2));
});
