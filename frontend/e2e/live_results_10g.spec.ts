// The deployed result of one real analysis (Phase 10G release), read and clicked through by
// its owner: Previous / Next across every finding, the drawn marks and callouts, View detail,
// the markings toggle, the original video, and Progress / Home / Training. Nothing is
// uploaded, started or written.
//
//   DEPLOYED=https://… LIVE_EMAIL=… LIVE_PASSWORD=… LIVE_VIDEO=<id> \
//     npx playwright test e2e/live_results_10g.spec.ts
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO } from "./helpers";

const BASE = (process.env.DEPLOYED ?? "").replace(/\/$/, "");
const EMAIL = process.env.LIVE_EMAIL ?? "";
const PASSWORD = process.env.LIVE_PASSWORD ?? "";
const VIDEO = process.env.LIVE_VIDEO ?? "";
const OUT = path.join(REPO, "docs/private/validation/live_10g");

test.skip(!BASE || !EMAIL || !VIDEO, "no live result check asked for");
test.describe.configure({ retries: 0 });
test.setTimeout(10 * 60_000);
test.use({ actionTimeout: 30_000 });

const card = (p: Page) => p.locator('section[aria-label="About this focus"]');
const stage = (p: Page) => p.locator('section[aria-label="Your swim"]');
const frameSvg = (p: Page) => stage(p).locator('svg[role="img"][aria-label^="Frame at"]');
const next = (p: Page) => p.getByRole("button", { name: "Next finding" });

async function shot(page: Page, name: string) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), animations: "disabled" });
}

test("the live result, clicked through", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const seen: Record<string, unknown>[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 30_000 });

  // Home: the latest analysis card does not replay anything on hover
  const latest = page.locator("[data-latest-analysis]");
  await expect(latest).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(2500);
  await latest.hover();
  await page.waitForTimeout(100);
  const running = await latest.evaluate(
    (el) => el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSAnimation && a.playState === "running").length,
  );
  expect(running).toBe(0);
  await expect(page.locator(".aq-replay, [data-replay]")).toHaveCount(0);
  await shot(page, "13-home-hover-1440");

  await page.goto(`${BASE}/history/${VIDEO}`);
  await expect(card(page)).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(1500);
  const total = Number((await page.locator("[data-position]").innerText()).split(" of ")[1]);
  for (let i = 1; i <= total; i++) {
    await expect(page.locator("[data-position]")).toHaveText(`${i} of ${total}`);
    const marks = await frameSvg(page).locator("[data-marks]").getAttribute("data-marks").catch(() => null);
    seen.push({
      i,
      area: await page.locator("[data-area-label]").innerText(),
      finding: await card(page).getAttribute("data-finding"),
      title: await card(page).locator("[data-card-title]").innerText(),
      cue: await card(page).locator("[data-cue]").innerText().catch(() => ""),
      caution: await card(page).locator("[data-caution]").innerText().catch(() => ""),
      marks,
      callout: (await frameSvg(page).locator("[data-callout]").textContent().catch(() => "")) ?? "",
      highlight: await frameSvg(page).locator("[data-highlight]").count(),
      frames: await stage(page).getByRole("button", { name: /^Frame at / }).count(),
    });
    for (const gone of ["AI coach", "Possible reading", "Tentative", "Exploratory", "Measurement note"])
      await expect(card(page).getByText(gone, { exact: true })).toHaveCount(0);
    await shot(page, `20-result-finding-${i}-1440`);
    // every frame of the finding: what is drawn on it
    const thumbs = stage(page).getByRole("button", { name: /^Frame at / });
    const n = await thumbs.count();
    for (let k = 0; k < n; k++) {
      await thumbs.nth(k).click();
      await page.waitForTimeout(250);
      (seen[seen.length - 1].perFrame ??= []) as unknown[];
      (seen[seen.length - 1].perFrame as unknown[]).push({
        at: await thumbs.nth(k).getAttribute("aria-label"),
        marks: await frameSvg(page).locator("[data-marks]").getAttribute("data-marks").catch(() => null),
        note: await page.locator("[data-marks-note]").innerText().catch(() => ""),
        joints: await frameSvg(page).locator("circle[data-source]").evaluateAll((cs) => cs.map((c) => c.getAttribute("data-source"))),
        outline: await frameSvg(page).locator("[data-marks] polyline, [data-marks] polygon").count(),
        callout: ((await frameSvg(page).locator("[data-callout]").textContent().catch(() => "")) ?? "").slice(0, 120),
        highlight: await frameSvg(page).locator("[data-highlight]").count(),
      });
    }
    if (i < total) await next(page).click();
  }
  await expect(next(page)).toHaveAttribute("aria-disabled", "true");

  // View detail lands on this finding's own detail
  const last = (await card(page).getAttribute("data-finding"))!;
  await card(page).locator("[data-view-detail]").click();
  const detail = page.locator(`[data-finding-detail="${last}"]`);
  await expect(detail).toHaveAttribute("open", "");
  await expect(detail).toBeInViewport();
  await shot(page, "21-result-view-detail-1440");

  // markings off and on, and the original video plays
  await page.getByRole("button", { name: "Previous finding" }).click();
  await stage(page).scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "Hide markings" }).click();
  await expect(frameSvg(page).locator("[data-callout]")).toHaveCount(0);
  await shot(page, "22-result-markings-hidden-1440");
  await page.getByRole("button", { name: "Show markings" }).click();
  await page.getByRole("button", { name: /^Play your video from/ }).click();
  await expect
    .poll(() => page.locator("main video").first().evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 20_000 })
    .toBeGreaterThan(0);

  // Progress: the video's entered swim (form-test values) and the rhythm it measured
  await page.goto(`${BASE}/progress`);
  const perf = page.locator("[data-performance]");
  await expect(perf).toBeVisible({ timeout: 60_000 });
  const metrics: string[] = await perf.locator("[data-metric-tabs] [role=radio]").allInnerTexts().catch(() => []);
  const axis = await perf.locator("svg text").allInnerTexts();
  seen.push({ progressContext: await perf.locator("[data-context]").innerText(), metrics, axis });
  await shot(page, "23-progress-with-video-1440");
  if (metrics.includes("Rhythm")) {
    await perf.getByRole("radio", { name: "Rhythm" }).click();
    await shot(page, "24-progress-rhythm-1440");
  }
  await page.goto(`${BASE}/training`);
  await page.waitForTimeout(3000);
  await shot(page, "25-training-1440");

  // an older stored result (advice of 2026-11-29) still reads
  if (process.env.LIVE_OLDER) {
    await page.goto(`${BASE}/history/${process.env.LIVE_OLDER}`);
    await expect(page.locator('section[aria-label="Measurements by technique area"]')).toBeVisible({ timeout: 90_000 });
    seen.push({ older: process.env.LIVE_OLDER, areas: await page.locator("article[id^=domain-]").count() });
    await shot(page, "29-older-result-1440");
  }

  // phone width
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/history/${VIDEO}`);
  await expect(card(page)).toBeVisible({ timeout: 90_000 });
  await page.waitForTimeout(1500);
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra).toBeLessThanOrEqual(1);
  await shot(page, "26-result-390");
  await page.locator("[data-finding-bar]").scrollIntoViewIfNeeded();
  await shot(page, "27-result-card-390");
  await page.goto(`${BASE}/progress`);
  await expect(page.locator("[data-performance]")).toBeVisible({ timeout: 60_000 });
  await page.locator("[data-change]").click().catch(() => {});
  await shot(page, "28-progress-selector-390");

  writeFileSync(path.join(OUT, `result_walkthrough${process.env.TIMING_TAG ? `_${process.env.TIMING_TAG}` : ""}.json`), JSON.stringify({ seen, errors }, null, 2));
  expect(errors).toEqual([]);
});
