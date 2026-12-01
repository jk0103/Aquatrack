// Read-only look at the deployed pages a release could have changed: History with logged
// swims and videos, a logged swim's page, Progress, Home and Training, at 1440 and 390 px.
// Nothing is clicked that writes; no upload, no analysis.
//
//   DEPLOYED=https://… LIVE_EMAIL=… LIVE_PASSWORD=… TIMING_TAG=<tag> npx playwright test e2e/live_readonly_pages.spec.ts
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO } from "./helpers";

const BASE = (process.env.DEPLOYED ?? "").replace(/\/$/, "");
const OUT = path.join(REPO, "docs/private/validation/live_10g");
const TAG = process.env.TIMING_TAG ?? "readonly";
test.skip(!BASE || !process.env.LIVE_EMAIL, "no read-only check asked for");
test.setTimeout(6 * 60_000);

async function shot(page: Page, name: string) {
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, `${TAG}-${name}.png`), animations: "disabled" });
}

test("deployed pages, read only", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  const seen: Record<string, unknown> = {};
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(process.env.LIVE_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.LIVE_PASSWORD!);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 30_000 });

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto(`${BASE}/history`);
    const logs = page.locator("[data-swim-log]");
    await expect(logs.first()).toBeVisible({ timeout: 60_000 });
    seen[`history-${width}`] = {
      logs: await logs.count(),
      cards: await page.locator('a[href^="/history/"]').count(),
      firstLog: (await logs.first().innerText()).replace(/\s+/g, " "),
    };
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    await shot(page, `history-${width}`);
    await logs.first().click();
    const rec = page.locator("[data-swim-record]");
    await expect(rec).toBeVisible({ timeout: 60_000 });
    await expect(page.locator("main video")).toHaveCount(0);
    seen[`record-${width}`] = (await rec.innerText()).replace(/\s+/g, " ");
    await shot(page, `record-${width}`);
    for (const [url, name] of [
      ["/progress", "progress"],
      ["/", "home"],
      ["/training", "training"],
    ] as const) {
      await page.goto(`${BASE}${url}`);
      await page.waitForTimeout(3500);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
      await shot(page, `${name}-${width}`);
    }
  }
  writeFileSync(path.join(OUT, `${TAG}-pages.json`), JSON.stringify({ seen, errors }, null, 2));
  expect(errors).toEqual([]);
});
