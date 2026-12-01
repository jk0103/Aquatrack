// Read-only check of stored results on the DEPLOYED site after a web release: nothing is
// uploaded, analysed or changed. Runs only when asked for:
//
//   DEPLOYED=https://… LIVE_EMAIL=… LIVE_PASSWORD=… LIVE_9Z=<video id> LIVE_9X=<id> LIVE_9Q=<id> \
//     npx playwright test e2e/live_10b.spec.ts
//
// Screenshots go to docs/private/validation/live_10b/ (ignored by git).
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO } from "./helpers";

const BASE = (process.env.DEPLOYED ?? "").replace(/\/$/, "");
const EMAIL = process.env.LIVE_EMAIL ?? "";
const PASSWORD = process.env.LIVE_PASSWORD ?? "";
test.skip(!BASE || !EMAIL || !process.env.LIVE_9Z, "live read-back not requested");
test.setTimeout(300_000);
test.use({ actionTimeout: 20_000 });
const OUT = path.join(REPO, "docs/private/validation/live_10b");

const cards = (page: Page) => page.locator('section[aria-label="Findings"] [data-finding]');
const open = (page: Page) => page.locator('section[aria-label="About this focus"]');
const areas = (page: Page) => page.locator('section[aria-label="Measurements by technique area"]');
const stage = (page: Page) => page.locator('section[aria-label="Your swim"]');
// Every picture on the stage has arrived (thumbnails and the frame itself).
async function pictures(page: Page) {
  await page.waitForFunction(
    () => {
      const s = document.querySelector('section[aria-label="Your swim"]');
      if (!s) return false;
      const imgs = [...s.querySelectorAll("img")];
      const svg = [...s.querySelectorAll("image")] as SVGImageElement[];
      return imgs.every((i) => i.complete && i.naturalWidth > 0) && svg.length > 0;
    },
    undefined,
    { timeout: 30_000 },
  );
  await page.waitForTimeout(1500);
}

test("stored results read correctly on the deployed page", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`console: ${m.text().slice(0, 200)}`);
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 30_000 });

  // 9Z: three recommendations and one observation, as stored (advice 1.7)
  await page.goto(`${BASE}/history/${process.env.LIVE_9Z}`);
  await expect(cards(page)).toHaveCount(4, { timeout: 60_000 });
  await expect(areas(page).locator("article")).toHaveCount(4);
  await expect(areas(page).locator("article ul.divide-y > li")).toHaveCount(12);
  await pictures(page);
  // s1 leads with cycles 1 and 3, and its frames are the stored ones
  await expect(open(page)).toHaveAttribute("data-finding", "s1");
  const lead = open(page).locator("[data-claim-cycles]");
  await expect(lead).toContainText("Cycle 1");
  await expect(lead).toContainText("Cycle 3");
  await expect(lead).not.toContainText("Cycle 6");
  await expect(open(page)).not.toContainText("right before this one was not followed");
  await expect(cards(page).nth(0)).toContainText("cycle 1");
  await expect(stage(page).getByRole("button", { name: /^Frame at / })).toHaveCount(6);
  await page.screenshot({ path: path.join(OUT, "9z-s1-1440.png"), fullPage: true, animations: "disabled" });
  // s2: one cycle's longer reach: cycle 3 and its difference stay the headline
  await cards(page).nth(1).locator("[data-open-finding]").click();
  await expect(open(page)).toHaveAttribute("data-finding", "s2");
  await expect(open(page)).toContainText("Difference");
  await expect(open(page)).toContainText("0.83");
  await pictures(page);
  await stage(page).screenshot({ path: path.join(OUT, "9z-s2-stage.png"), animations: "disabled" });
  const sizes = await page.evaluate(() =>
    [...document.querySelectorAll('section[aria-label="Your swim"] img')].map(
      (i) => `${(i as HTMLImageElement).naturalWidth}x${(i as HTMLImageElement).naturalHeight}`,
    ),
  );
  console.log("thumbnail sizes:", sizes.join(" "));
  // s3 as stored by 1.7: seen and measured (the 1.8 reclassification is not applied to it)
  await cards(page).nth(2).locator("[data-open-finding]").click();
  await expect(open(page)).toHaveAttribute("data-finding", "s3");
  await expect(open(page).locator("[data-evidence-source]")).toHaveAttribute(
    "data-evidence-source",
    "both",
  );
  await expect(open(page).locator("[data-certainty]")).toHaveCount(0); // 1.7 has no assessment
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, "9z-s3-1440.png"), fullPage: true, animations: "disabled" });
  // the observation keeps its drawn frames
  await cards(page).nth(3).locator("[data-open-finding]").click();
  await expect(open(page)).toHaveAttribute("data-finding", "n1");
  await expect(open(page)).toContainText("Pull depth");
  for (const [w, h, dark] of [
    [390, 844, false],
    [390, 844, true],
    [1440, 900, true],
  ] as const) {
    await page.setViewportSize({ width: w, height: h });
    if (dark) await page.getByRole("button", { name: "Dark mode" }).first().click();
    await page.waitForTimeout(1200);
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(extra).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: path.join(OUT, `9z-${w}${dark ? "-dark" : ""}.png`),
      fullPage: true,
      animations: "disabled",
    });
  }
  await page.getByRole("button", { name: "Light mode" }).first().click();
  await page.setViewportSize({ width: 1440, height: 900 });

  // 9X (advice 1.6, measurements only): one recommendation, two observations
  await page.goto(`${BASE}/history/${process.env.LIVE_9X}`);
  await expect(cards(page)).toHaveCount(3, { timeout: 60_000 });
  await expect(open(page).locator("[data-evidence-source]")).toHaveAttribute(
    "data-evidence-source",
    "measured",
  );
  await expect(open(page)).toContainText("Cycle 7");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, "9x-1440.png"), fullPage: true, animations: "disabled" });

  // 9Q (advice 1.3): no finding cards, four areas, twelve rows
  await page.goto(`${BASE}/history/${process.env.LIVE_9Q}`);
  await expect(areas(page).locator("article")).toHaveCount(4, { timeout: 60_000 });
  await expect(cards(page)).toHaveCount(0);
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, "9q-1440.png"), fullPage: true, animations: "disabled" });
  console.log("page errors:", JSON.stringify(errors));
  expect(errors.filter((e) => !e.includes("status of 403"))).toEqual([]);
});
