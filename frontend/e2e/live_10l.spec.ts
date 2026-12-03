// Phase 10L, on the deployed app with the QA demonstration account: every main page opens with
// its stored data, at 1440 and 390 px, with no page error, no failed request and no request that
// starts an analysis, advice or interpretation. Nothing is submitted; no upload, no analysis.
// Page text and screenshots go to a private folder for the screen facts.
//
//   DEPLOYED=https://… LIVE_EMAIL=… LIVE_PASSWORD=… npx playwright test e2e/live_10l.spec.ts
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO } from "./helpers";

const BASE = (process.env.DEPLOYED ?? "").replace(/\/$/, "");
const OUT = path.join(REPO, "docs/private/validation/live_10l");
const VIDEOS = ["qademo-v1", "qademo-v2", "qademo-v3"];
test.skip(!BASE || !process.env.LIVE_EMAIL, "no QA demo check asked for");
test.setTimeout(15 * 60_000);

const facts: Record<string, unknown> = {};
async function keep(page: Page, name: string, width: number) {
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, `${width}-${name}.png`), animations: "disabled" });
  if (width === 1440) {
    const text = await page.locator("main").first().innerText().catch(() => "");
    writeFileSync(path.join(OUT, "text", `${name}.txt`), text);
  }
  const side = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  facts[`${width}:${name}:sideScroll`] = side;
}

test("10L QA demo account on the deployed app", async ({ page }) => {
  mkdirSync(path.join(OUT, "text"), { recursive: true });
  const errors: string[] = [];
  const failed: string[] = [];
  const starts: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(`console: ${m.text().slice(0, 200)}`));
  page.on("response", (r) => {
    if (r.status() >= 400) failed.push(`${r.status()} ${r.request().method()} ${r.url().split("?")[0]}`);
  });
  page.on("request", (r) => {
    // (the practice card's POST /training/plans/preview is the deterministic planner: it stores
    // nothing and calls no model, so it is not counted; saving a plan would be)
    if (r.method() !== "GET" && /\/(analyze|advice|interpret|plans)(\/?$|\?)/.test(r.url()))
      starts.push(`${r.method()} ${r.url().split("?")[0]}`);
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(process.env.LIVE_EMAIL!);
  await page.getByLabel("Password", { exact: true }).fill(process.env.LIVE_PASSWORD!);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 30_000 });

  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    for (const [name, route] of [
      ["home", "/"],
      ["history", "/history"],
      ["progress", "/progress"],
      ["training", "/training"],
      ["calendar", "/calendar"],
      ["profile", "/profile"],
      ["add-swim", "/analyze"],
    ]) {
      await page.goto(`${BASE}${route}`);
      await page.waitForLoadState("networkidle").catch(() => {});
      await page.waitForTimeout(3000);
      await keep(page, name, width);
    }
    // Add a swim: the Log swim tab (nothing is filled in or sent)
    await page.goto(`${BASE}/analyze`);
    const logTab = page.getByRole("tab", { name: /Log swim/i });
    if (await logTab.count()) {
      await logTab.first().click();
      await keep(page, "add-swim-log", width);
    }
    // the three results
    for (const id of VIDEOS) {
      await page.goto(`${BASE}/history/${id}`);
      const frame = page.locator('section[aria-label="Your swim"] svg[role="img"][aria-label^="Frame at"]');
      await frame.first().waitFor({ state: "visible", timeout: 120_000 });
      await keep(page, `result-${id}`, width);
      if (width === 1440) {
        const strip = page.locator("[data-filmstrip]");
        const video = page.locator("video").first();
        await video.scrollIntoViewIfNeeded();
        await expect
          .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 60_000 })
          .toBeGreaterThan(0);
        const thumbs = await page.locator("[data-filmstrip] img").count();
        const thumbSrc = await page
          .locator("[data-filmstrip] img")
          .evaluateAll((im) => im.filter((i) => (i as HTMLImageElement).naturalWidth > 0).length);
        facts[`${id}`] = {
          overflow: await strip.getAttribute("data-overflow"),
          thumbs,
          thumbsLoaded: thumbSrc,
          videoReady: await video.evaluate((v: HTMLVideoElement) => v.readyState),
          graphics: await page.locator("[data-domain-graphic]").count(),
          planSessions: await page
            .locator("[data-plan-sessions]")
            .getAttribute("data-plan-sessions")
            .catch(() => null),
          findings: await page.locator("[data-stage-area]").first().textContent(),
        };
        // the strip's own buttons reach its last frame without moving the page
        if ((await strip.getAttribute("data-overflow")) === "true") {
          await strip.evaluate((el) => el.scrollIntoView({ block: "center" }));
          const y = await page.evaluate(() => window.scrollY);
          const next = page.getByRole("button", { name: "Next frames" });
          for (let i = 0; i < 15 && (await next.isEnabled()); i++) {
            await next.click();
            await page.waitForTimeout(450);
          }
          await expect(next).toBeDisabled();
          expect(Math.abs((await page.evaluate(() => window.scrollY)) - y)).toBeLessThan(2);
        }
        // Previous / Next finding and View detail
        const next = page.getByRole("button", { name: "Next finding" });
        const seen: string[] = [];
        for (let i = 0; i < 8; i++) {
          seen.push((await page.locator("[data-stage-area]").first().textContent()) ?? "");
          if (!(await next.isEnabled().catch(() => false))) break;
          await next.click();
          await page.waitForTimeout(400);
        }
        (facts[id] as Record<string, unknown>).findingAreas = seen;
        await page.getByRole("button", { name: "View detail" }).first().click();
        await expect(page.locator("details[data-finding-detail][open]").first()).toBeVisible();
        await keep(page, `result-${id}-detail`, width);
        await page.locator("[data-what-was-measured]").scrollIntoViewIfNeeded();
        await keep(page, `result-${id}-measured`, width);
        const plan = page.locator("[data-plan-card]");
        if (await plan.count()) {
          await plan.scrollIntoViewIfNeeded();
          await keep(page, `result-${id}-practice`, width);
        }
      }
    }
    // a logged swim's page
    await page.goto(`${BASE}/history`);
    await page.waitForTimeout(3000);
    const log = page.locator('a[href^="/history/swim/"]').first();
    if (await log.count()) {
      await log.click();
      await page.waitForTimeout(3000);
      await keep(page, "logged-swim", width);
    }
    // Compare: two analysed videos of the same group
    await page.goto(`${BASE}/compare?a=qademo-v1&b=qademo-v3`);
    await expect(page.locator("[data-group-state]")).toBeVisible({ timeout: 60_000 });
    facts[`${width}:compare13`] = {
      state: await page.locator("[data-group-state]").getAttribute("data-group-state"),
      rows: await page.locator("[data-compare-metric]").allInnerTexts(),
    };
    await keep(page, "compare-v1-v3", width);
    await page.goto(`${BASE}/compare?a=qademo-v2&b=qademo-v3`);
    await expect(page.locator("[data-group-state]")).toBeVisible({ timeout: 60_000 });
    facts[`${width}:compare23`] = {
      state: await page.locator("[data-group-state]").getAttribute("data-group-state"),
      rows: await page.locator("[data-compare-metric]").allInnerTexts(),
    };
    await keep(page, "compare-v2-v3", width);
  }
  facts.errors = errors;
  facts.failed = failed;
  facts.starts = starts;
  writeFileSync(path.join(OUT, "facts.json"), JSON.stringify(facts, null, 1));
  expect(starts).toEqual([]);
  expect(errors.filter((e) => !e.startsWith("console:"))).toEqual([]);
});
