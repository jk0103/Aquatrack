// Phase 10K, read only on the deployed app: Progress is one section per group (no separate Pace
// panel), a result page has the strip, the four area graphics and the practice card, and the
// compare page states its group. Nothing is clicked that writes; no upload, no analysis.
//
//   DEPLOYED=https://… LIVE_EMAIL=… LIVE_PASSWORD=… npx playwright test e2e/live_10k.spec.ts
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO } from "./helpers";

const BASE = (process.env.DEPLOYED ?? "").replace(/\/$/, "");
const OUT = path.join(REPO, "docs/private/validation/live_10k");
test.skip(!BASE || !process.env.LIVE_EMAIL, "no read-only check asked for");
test.setTimeout(6 * 60_000);

const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), animations: "disabled" });
};
const noSideScroll = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(1);

test("10K deployed, read only", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(process.env.LIVE_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.LIVE_PASSWORD!);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 30_000 });

  // the account's videos, newest first as History lists them
  await page.goto(`${BASE}/history`);
  await page.waitForTimeout(4000);
  const ids = [
    ...new Set(
      (await page.locator('a[href^="/history/"]').evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? "")))
        .map((h) => h.match(/^\/history\/([^/?#]+)$/)?.[1] ?? "")
        .filter((id) => id && id !== "swim"),
    ),
  ];
  console.log(`videos listed: ${ids.length}`);

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    // ---- Progress: one section per group, no separate Pace panel ----
    await page.goto(`${BASE}/progress`);
    await page.waitForTimeout(6000);
    await expect(page.locator("[data-performance]")).toHaveCount(0);
    const groups = await page.locator("[data-group-label]").allTextContents();
    const counts = await page.locator("[data-group-counts]").allTextContents();
    console.log(`${width}px progress groups: ${JSON.stringify(groups)} counts: ${JSON.stringify(counts)}`);
    console.log(`${width}px needing details: ${await page.locator("#swim-details").count()}`);
    await noSideScroll(page);
    await shot(page, `progress-${width}`);
  }

  // ---- a result page ----
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const id of ids) {
    await page.goto(`${BASE}/history/${id}`);
    const frame = page.locator('section[aria-label="Your swim"] svg[role="img"][aria-label^="Frame at"]');
    const shown = await frame
      .first()
      .waitFor({ state: "visible", timeout: 90_000 })
      .then(() => true)
      .catch(() => false);
    if (!shown) {
      console.log(`result ${id.slice(0, 6)}…: no frame; h1 ${await page.locator("h1").first().textContent()}`);
      await shot(page, `result-noframe-${id.slice(0, 6)}`);
      continue;
    }
    await expect(page.locator("[data-filmstrip]")).toBeVisible();
    console.log(`result ${id.slice(0, 6)}… strip overflow: ${await page.locator("[data-filmstrip]").getAttribute("data-overflow")}`);
    const measured = page.locator("[data-what-was-measured]");
    await measured.scrollIntoViewIfNeeded();
    console.log(`area graphics: ${await measured.locator("[data-domain-graphic]").count()}`);
    const plan = page.locator("[data-plan-card]");
    if (await plan.isVisible({ timeout: 20_000 }).catch(() => false))
      console.log(`plan sessions: ${await plan.locator("[data-plan-sessions]").getAttribute("data-plan-sessions")}`);
    await noSideScroll(page);
    await shot(page, "result-1440");
    break;
  }

  // ---- compare: the two newest videos ----
  if (ids.length >= 2) {
    await page.goto(`${BASE}/compare?a=${ids[1]}&b=${ids[0]}`);
    const line = page.locator("[data-group-state]");
    await expect(line).toBeVisible({ timeout: 60_000 });
    console.log(`compare group state: ${await line.getAttribute("data-group-state")}`);
    console.log(`compare metric rows: ${await page.locator("[data-compare-metric]").count()}`);
    await noSideScroll(page);
    await shot(page, "compare-1440");
  }
  expect(errors).toEqual([]);
});
