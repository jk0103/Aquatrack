// Phase 10F on the real 9Z result seeded into the emulator (the same three cases as
// coach_10e.spec.ts: as stored, the real answer checked again, and hand-placed marks that are
// a fixture, not a model output), plus the Training, Progress and Home pages of that account.
// Runs only when asked for; the account file and the screenshots are private (not in git):
//
//   REVIEW_10F=/path/to/account.json E2E_PORT=3217 npx playwright test e2e/results_10f.spec.ts
//
// account.json: { email, password, cases: { as_stored, pose, marked } }.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO, signIn } from "./helpers";

const FILE = process.env.REVIEW_10F ?? "";
test.skip(!FILE || !existsSync(FILE), "10F review not requested");
test.setTimeout(420_000);
test.use({ actionTimeout: 20_000 });

const account = FILE && existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { cases: {} };
const OUT = path.join(REPO, "docs/private/ui_review/owner-feedback-2026-12-02-result");

const card = (page: Page) => page.locator('section[aria-label="About this focus"]');
const video = (page: Page) => page.locator('section[aria-label="Your original video"]');
const area = (page: Page) => page.locator("[data-area-label]");
const position = (page: Page) => page.locator("[data-position]");
const stage = (page: Page) => page.locator('section[aria-label="Your swim"]');
const frameSvg = (page: Page) => stage(page).locator('svg[role="img"][aria-label^="Frame at"]');
const next = (page: Page) => page.getByRole("button", { name: "Next finding" });
const prev = (page: Page) => page.getByRole("button", { name: "Previous finding" });

async function noSideScroll(page: Page) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(extra).toBeLessThanOrEqual(1);
}

async function shot(page: Page, name: string) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), animations: "disabled" });
}

async function scrollTo(page: Page, selector: string, offset = 16) {
  await page.evaluate(
    ([sel, off]) => {
      const el = document.querySelector(sel as string);
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - (off as number) });
    },
    [selector, offset],
  );
  await page.waitForTimeout(300);
}

async function openResult(page: Page, name: string) {
  await page.goto(`/history/${account.cases[name]}`);
  await expect(card(page)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1200);
}

test("Phase 10F: one finding sequence, View detail, plan, practice, progress, home", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });

  // ---------- results: the first finding ----------
  await openResult(page, "marked");
  await expect(position(page)).toHaveText("1 of 4");
  await expect(area(page)).toHaveText("Arm Technique");
  await expect(prev(page)).toHaveAttribute("aria-disabled", "true");
  await expect(page.locator("[data-topic-chip]")).toHaveCount(0); // the numbered chips are gone
  for (const gone of ["AI coach", "Possible reading", "AI suggestion", "Measurement note", "Tentative", "Exploratory"])
    await expect(card(page).getByText(gone, { exact: true })).toHaveCount(0);
  await expect(stage(page).getByText("AI coach", { exact: true })).toHaveCount(0);
  await expect(card(page).locator("[data-caution]")).toHaveCount(1); // said once, in words
  await expect(card(page).locator("details")).toHaveCount(0); // no accordion in the card
  // the card and the video card: top edges aligned, heights in proportion
  const [c, v] = [await card(page).boundingBox(), await video(page).boundingBox()];
  expect(c && v).toBeTruthy();
  expect(Math.abs(c!.y - v!.y)).toBeLessThanOrEqual(2);
  expect(Math.abs(c!.height - v!.height)).toBeLessThanOrEqual(2); // one row, stretched alike
  await scrollTo(page, "[data-stage]", -260);
  await shot(page, "01-results-first-1440");
  await scrollTo(page, "[data-finding-bar]");
  await shot(page, "04-results-card-video-aligned-1440");

  // ---------- Next: the stage, the card and the area move together ----------
  const s1Callout = (await frameSvg(page).locator("[data-callout]").textContent()) ?? "";
  await next(page).click();
  await expect(position(page)).toHaveText("2 of 4");
  await expect(area(page)).toHaveText("Stroke Rhythm & Consistency");
  await expect(card(page)).toHaveAttribute("data-finding", "s2");
  await expect(card(page).locator("[data-main-numbers]")).toContainText("0.38 s");
  await expect(card(page).locator("[data-main-numbers]")).toContainText("0.83 s");
  await expect(frameSvg(page).locator("[data-callout]")).not.toHaveText(s1Callout);
  await scrollTo(page, "[data-stage]", -260);
  await shot(page, "02-results-after-next-1440");
  // the filmstrip moves within the finding
  await stage(page).getByRole("button", { name: /^Frame at / }).nth(2).click();
  await expect(position(page)).toHaveText("2 of 4");

  // ---------- the measured difference, in the same sequence ----------
  await next(page).click();
  await expect(area(page)).toHaveText("Body Position");
  await next(page).click();
  await expect(position(page)).toHaveText("4 of 4");
  await expect(area(page)).toHaveText("Arm Technique");
  await expect(card(page)).toHaveAttribute("data-finding", "n1");
  await expect(next(page)).toHaveAttribute("aria-disabled", "true");
  await expect(card(page).locator("[data-cue]")).toContainText("Look for");
  await expect(card(page).locator("[data-cue]")).toContainText("how deep the hand goes below the shoulder");
  await expect(card(page)).not.toContainText("No technique change is recommended");
  await expect(card(page)).not.toContainText("Tracking uncertainty");
  await expect(frameSvg(page)).toHaveCount(1); // its own frames on the stage
  await expect(page.locator('section[aria-label="Measurement notes"]')).toHaveCount(0);
  await scrollTo(page, "[data-stage]", -260);
  await shot(page, "03-results-measurement-observation-1440");

  // ---------- View detail: the finding's own detail in What was measured ----------
  await card(page).locator("[data-view-detail]").click();
  const detail = page.locator('[data-finding-detail="n1"]');
  await expect(detail).toHaveAttribute("open", "");
  await expect(detail).toBeInViewport();
  await expect(detail).toContainText("Before you change anything");
  await expect(detail).toContainText("No technique change is recommended from this measurement alone.");
  // the tracking caution is said once, not twice
  expect(((await detail.innerText()).match(/tracking/gi) ?? []).length).toBeLessThanOrEqual(2);
  await expect(detail.locator('[aria-label="What was measured"]')).toContainText("Cycle 6");
  await page.waitForTimeout(400);
  await shot(page, "06-view-detail-destination-1440");
  // the detail of a finding seen in the frames holds what was seen, without a made-up number
  await prev(page).click(); // card follows (3 of 4)
  await expect(position(page)).toHaveText("3 of 4");
  await card(page).locator("[data-view-detail]").click();
  const s3 = page.locator('[data-finding-detail="s3"]');
  await expect(s3).toHaveAttribute("open", "");
  await expect(s3).toContainText("What was seen");
  await expect(s3).toBeInViewport();
  // the keyboard: arrows on the navigator
  await scrollTo(page, "[data-finding-bar]");
  await prev(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(position(page)).toHaveText("2 of 4");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(position(page)).toHaveText("4 of 4");

  // ---------- the marks of 10D / 10E are still drawn ----------
  for (let i = 0; i < 3; i++) await prev(page).click();
  await expect(position(page)).toHaveText("1 of 4");
  await stage(page).getByRole("button", { name: "Frame at 0:22.34" }).click();
  await expect(frameSvg(page).locator('[data-marks="hybrid"]')).toHaveCount(1);
  await stage(page).getByRole("button", { name: "Frame at 0:11.98" }).click();
  await expect(frameSvg(page).locator('[data-highlight="region"]')).toHaveCount(1);
  await page.getByRole("button", { name: "Hide markings" }).click();
  await expect(frameSvg(page).locator("[data-callout]")).toHaveCount(0);
  await page.getByRole("button", { name: "Show markings" }).click();

  // ---------- the plan above What was measured, and the legend ----------
  const planY = (await page.locator("[data-plan-card]").boundingBox())!.y;
  const measuredY = (await page.locator("[data-what-was-measured]").boundingBox())!.y;
  expect(planY).toBeLessThan(measuredY);
  await expect(page.locator("[data-plan-card]")).toContainText("to my calendar");
  await expect(page.locator("[data-plan-card] li").first()).toBeVisible();
  await scrollTo(page, "[data-plan-card]", 40);
  await shot(page, "07-training-plan-above-details-1440");
  await page.locator("[data-legend] > summary").click();
  await expect(page.locator("[data-legend]")).toContainText("Passed AquaTrack");
  await scrollTo(page, "[data-what-was-measured]", 24);
  await shot(page, "05-what-was-measured-legend-1440");
  expect(errors).toEqual([]);

  // ---------- training: each card describes its own activity ----------
  await page.goto("/training");
  await expect(page.locator("#practice-heading")).toBeVisible({ timeout: 60_000 });
  const purposes = page.locator("[data-activity-purpose]");
  await expect(purposes.first()).toBeVisible();
  for (const text of await purposes.allInnerTexts()) expect(text).not.toMatch(/not chosen a goal/i);
  await expect(page.locator("[data-practice-about]")).toContainText("haven't chosen a goal");
  await scrollTo(page, "#practice-heading", 24);
  await shot(page, "08-training-practice-1440");

  // ---------- progress: the indicators, and the chosen one stays marked ----------
  await page.goto("/progress");
  const cards = page.locator("[data-metric-card]");
  await expect(cards.first()).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-metric-card="rhythm_variation"]')).toHaveAttribute("data-active", "true");
  await scrollTo(page, '[aria-label="Measurements in this group"]', 24);
  await shot(page, "09-progress-indicators-1440");
  await page.locator('[data-metric-card="stroke_rate"]').click();
  await page.mouse.move(5, 5); // away from the card: the marking must not depend on hover
  await page.locator("body").click({ position: { x: 5, y: 5 } }); // and not on focus
  await expect(page.locator('[data-metric-card="stroke_rate"]')).toHaveAttribute("data-active", "true");
  await expect(page.locator('[data-metric-card="rhythm_variation"]')).toHaveAttribute("data-active", "false");
  await expect
    .poll(() =>
      page.locator('[data-metric-card="stroke_rate"]').evaluate((el) => getComputedStyle(el).borderColor),
    )
    .toBe("rgb(2, 132, 199)");
  await expect(page.getByRole("heading", { name: "Stroke rate", level: 2 })).toBeVisible();
  await shot(page, "10-progress-selected-active-1440");
  // the keyboard moves the choice too
  await page.locator('[data-metric-card="stroke_rate"]').focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator('[data-metric-card="rhythm_variation"]')).toHaveAttribute("data-active", "true");

  // ---------- home: blue cards; the latest analysis animates on load only ----------
  await page.goto("/");
  const latest = page.locator("[data-latest-analysis]");
  await expect(latest).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  await shot(page, "11-home-blue-cards-1440");
  const body = latest.locator(":scope > span").last();
  const marker = await body.evaluate((el) => {
    (el as HTMLElement).dataset.probe = "same";
    return el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSAnimation && a.playState === "running").length;
  });
  expect(marker).toBe(0); // the entrance has finished
  await latest.hover();
  await latest.focus();
  await page.waitForTimeout(100);
  // nothing replays: the same element, no keyframe animation running (the existing hover
  // colour and lift transitions are not animations of the content)
  await expect(body).toHaveAttribute("data-probe", "same");
  expect(
    await body.evaluate((el) => el.getAnimations({ subtree: true }).filter((a) => a instanceof CSSAnimation && a.playState === "running").length),
  ).toBe(0);
  await expect(page.locator(".aq-replay")).toHaveCount(0);
  await latest.screenshot({ path: path.join(OUT, "12-home-latest-hover-1440.png") });
  await page.mouse.move(5, 5);

  // ---------- phone width ----------
  await page.setViewportSize({ width: 390, height: 844 });
  await openResult(page, "marked");
  await noSideScroll(page);
  const nb = await next(page).boundingBox();
  expect(nb && nb.height >= 40 && nb.width >= 40).toBeTruthy();
  await scrollTo(page, "[data-finding-bar]");
  await shot(page, "01-results-first-390");
  await next(page).click();
  await expect(position(page)).toHaveText("2 of 4");
  await shot(page, "02-results-after-next-390");
  await next(page).click();
  await next(page).click();
  await expect(position(page)).toHaveText("4 of 4");
  await shot(page, "03-results-measurement-observation-390");
  await scrollTo(page, '[aria-label="Your original video"]');
  await shot(page, "04-results-video-390");
  await card(page).locator("[data-view-detail]").click();
  await expect(page.locator('[data-finding-detail="n1"]')).toBeInViewport();
  await shot(page, "06-view-detail-destination-390");
  await scrollTo(page, "[data-plan-card]", 16);
  await shot(page, "07-training-plan-390");
  await page.locator("[data-legend] > summary").click();
  await scrollTo(page, "[data-what-was-measured]", 16);
  await shot(page, "05-what-was-measured-legend-390");
  await noSideScroll(page);
  for (const [url, name, sel] of [
    ["/training", "08-training-practice-390", "#practice-heading"],
    ["/progress", "09-progress-indicators-390", '[aria-label="Measurements in this group"]'],
    ["/", "11-home-blue-cards-390", "[data-latest-analysis]"],
  ] as const) {
    await page.goto(url);
    await expect(page.locator(sel)).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1200);
    await noSideScroll(page);
    await scrollTo(page, sel, 16);
    await shot(page, name);
  }
  expect(errors).toEqual([]);
});
