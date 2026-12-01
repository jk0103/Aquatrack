// NOTE (Phase 10F): superseded by e2e/results_10f.spec.ts. The numbered chips, the
// "Recommendation n of 3" wording, the badges, "View detailed analysis" and the separate
// measurement notes it asserts were replaced on the owner's instruction of 2026-12-02; this
// spec is kept as the record of 10E and is not run.
// Phase 10E on the result page with the real 9Z result, seeded into the emulator: as stored
// (advice 1.7, frames 1.4), checked again under advice 1.10 / frames 1.6 with the pose
// model's marks, and with hand-placed marks in the model's answer format (a fixture, not a
// model output; the pose points of one frame withheld in the replay). Runs only when asked
// for; the account file and screenshots are private (not in git):
//
//   COACH_10E=/path/to/account.json E2E_PORT=3217 npx playwright test e2e/coach_10e.spec.ts
//
// account.json: { email, password, cases: { as_stored, pose, marked } }.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO, signIn } from "./helpers";

const FILE = process.env.COACH_10E ?? "";
test.skip(!FILE || !existsSync(FILE), "10E coaching review not requested");
test.setTimeout(300_000);
test.use({ actionTimeout: 20_000 });

const account = FILE && existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { cases: {} };
const OUT = path.join(REPO, "docs/private/ui_review/coach-10e");

const card = (page: Page) => page.locator('section[aria-label="About this focus"]');
const nav = (page: Page) => page.locator("[data-navigator]");
const stage = (page: Page) => page.locator('section[aria-label="Your swim"]');
const frameSvg = (page: Page) => stage(page).locator('svg[role="img"][aria-label^="Frame at"]');
const position = (page: Page) => nav(page).locator("[data-position]");
const next = (page: Page) => page.getByRole("button", { name: "Next recommendation" });
const prev = (page: Page) => page.getByRole("button", { name: "Previous recommendation" });

async function show(page: Page, name: string) {
  await page.goto(`/history/${account.cases[name]}`);
  await expect(card(page)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1200);
}

async function frameAt(page: Page, clock: string) {
  await stage(page).getByRole("button", { name: `Frame at ${clock}` }).click();
  await page.waitForTimeout(600);
}

async function shot(page: Page, name: string, what: "stage" | "card" | "page" = "page") {
  const file = path.join(OUT, `${name}.png`);
  if (what === "page") await page.screenshot({ path: file, fullPage: true, animations: "disabled" });
  else await (what === "stage" ? stage(page) : card(page)).screenshot({ path: file, animations: "disabled" });
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

test("one recommendation at a time, short, with Previous / Next driving the stage", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });

  await show(page, "marked");
  // the first recommendation opens; nothing measured-only opens by default
  await expect(position(page)).toHaveText("Recommendation 1 of 3");
  await expect(card(page)).toHaveAttribute("data-finding", "s1");
  await expect(prev(page)).toHaveAttribute("aria-disabled", "true");
  await expect(next(page)).toHaveAttribute("aria-disabled", "false");
  // the card: short, the cue visible, the details folded, no frame ids, one uncertainty word
  const main = [
    await card(page).locator("[data-card-title]").innerText(),
    await card(page).locator("[data-observed]").innerText(),
    await card(page).locator("[data-cue]").innerText(),
  ].join(" ");
  expect(words(main)).toBeLessThanOrEqual(80);
  expect(main).not.toMatch(/\bF\d{2}\b/);
  await expect(card(page).locator("[data-cue]")).toBeVisible();
  await expect(card(page).locator("[data-details]")).not.toHaveAttribute("open", "");
  await expect(card(page).locator("[data-uncertainty]")).toHaveCount(1);
  for (const gone of ["Keep in mind", "Why it is only", "Seen in the video (tentative) and measured"])
    await expect(card(page).getByText(gone, { exact: false }).first()).toBeHidden();
  // the stage opens on the first frame that has something drawn
  const s1Callout = (await frameSvg(page).locator("[data-callout]").textContent()) ?? "";
  await shot(page, "AFTER-marked-s1-1440");
  await shot(page, "AFTER-card-s1", "card");

  // the details hold everything
  await card(page).locator("[data-details] > summary").click();
  await expect(card(page).locator("[data-details]")).toContainText("How sure it is");
  await expect(card(page).locator("[data-details]")).toContainText("Frames the coach cited");
  await expect(card(page).locator("[data-details]")).toContainText("What it may mean");
  await shot(page, "AFTER-card-s1-details", "card");

  // Next: recommendation 2, its own frames, marks and callout; nothing of s1 left on stage
  await next(page).click();
  await expect(position(page)).toHaveText("Recommendation 2 of 3");
  await expect(card(page)).toHaveAttribute("data-finding", "s2");
  await expect(card(page).locator("[data-main-numbers]")).toContainText("0.38 s");
  await expect(card(page).locator("[data-main-numbers]")).toContainText("0.83 s");
  await expect(frameSvg(page).locator("[data-callout]")).not.toHaveText(s1Callout);
  await shot(page, "AFTER-next-s2-1440");
  // the filmstrip moves within the recommendation, never to another one
  const thumbs = stage(page).getByRole("button", { name: /^Frame at / });
  await thumbs.nth(2).click();
  await expect(position(page)).toHaveText("Recommendation 2 of 3");
  await expect(card(page)).toHaveAttribute("data-finding", "s2");
  // Next again, then the end
  await next(page).click();
  await expect(position(page)).toHaveText("Recommendation 3 of 3");
  await expect(card(page)).toHaveAttribute("data-finding", "s3");
  await expect(next(page)).toHaveAttribute("aria-disabled", "true");
  await next(page).click({ force: true }); // does nothing at the end
  await expect(position(page)).toHaveText("Recommendation 3 of 3");
  await shot(page, "AFTER-next-s3-1440");
  // Previous: back to 2 and its own frames, starting on its first drawn frame
  await prev(page).click();
  await expect(position(page)).toHaveText("Recommendation 2 of 3");
  await expect(frameSvg(page).locator("[data-marks]")).toHaveCount(1);
  // the keyboard: arrows on the navigator, Enter on a button
  await prev(page).focus();
  await page.keyboard.press("ArrowRight");
  await expect(position(page)).toHaveText("Recommendation 3 of 3");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expect(position(page)).toHaveText("Recommendation 1 of 3");
  await next(page).focus();
  await page.keyboard.press("Enter");
  await expect(position(page)).toHaveText("Recommendation 2 of 3");

  // a finding chosen in the technique areas moves the navigator with it
  const areas = page.locator('section[aria-label="Measurements by technique area"]');
  await areas.getByRole("button", { name: /Body line bends/ }).first().click();
  await expect(position(page)).toHaveText("Recommendation 3 of 3");
  await expect(card(page)).toHaveAttribute("data-finding", "s3");

  // the marks: coaching model only (pose withheld), hybrid, and the outlined area
  await frameAt(page, "0:15.97");
  await expect(frameSvg(page).locator('[data-marks="gpt_generated"]')).toHaveCount(1);
  await shot(page, "MARKS-gpt-s3", "stage");
  await page.locator('[data-topic-chip="s:s1"] button').click();
  await expect(position(page)).toHaveText("Recommendation 1 of 3");
  await frameAt(page, "0:22.34");
  await expect(frameSvg(page).locator('[data-marks="hybrid"]')).toHaveCount(1);
  await shot(page, "MARKS-hybrid-s1", "stage");
  // at 0:11.98 the two sources disagree and both pass on their own: no point is drawn, the
  // arm's part of the swimmer is outlined and the callout points at it
  await frameAt(page, "0:11.98");
  await expect(frameSvg(page).locator("[data-marks]")).toHaveCount(0);
  await expect(frameSvg(page).locator('[data-highlight="region"]')).toHaveCount(1);
  await expect(frameSvg(page).locator("[data-callout] line")).toHaveCount(1);
  await shot(page, "MARKS-region-fallback-s1", "stage");

  // measurement notes: apart, compact, shown on the video on demand
  const notes = page.locator('section[aria-label="Measurement notes"]');
  await expect(notes).toContainText("no technique change is recommended");
  await expect(page.locator('[data-topic-chip="s:n1"]')).toHaveCount(0);
  await notes.getByRole("button", { name: "Show on video" }).click();
  await expect(stage(page)).toContainText("Measurement note");
  await expect(nav(page)).toContainText("3 recommendations");
  await next(page).click();
  await expect(position(page)).toHaveText("Recommendation 1 of 3");
  await shot(page, "AFTER-notes", "page");

  // the pose model's own marks (the real answer checked again)
  await show(page, "pose");
  await expect(frameSvg(page).locator('[data-marks="pose_estimator"]')).toHaveCount(1);
  await shot(page, "MARKS-pose-s1", "stage");

  // as stored (advice 1.7, frames 1.4): readable, short, nothing drawn
  await show(page, "as_stored");
  await expect(position(page)).toHaveText("Recommendation 1 of 3");
  await expect(frameSvg(page).locator("[data-marks], [data-callout]")).toHaveCount(0);
  await expect(card(page).locator("[data-cue]")).toBeVisible();
  await shot(page, "LEGACY-as-stored-1440");

  // phone and desktop
  for (const [w, h] of [
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await show(page, "marked");
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(extra).toBeLessThanOrEqual(1);
    const box = await next(page).boundingBox();
    expect(box && box.height >= 36 && box.width >= 44).toBeTruthy();
    await shot(page, `AFTER-page-${w}`);
    await next(page).click();
    await expect(position(page)).toHaveText("Recommendation 2 of 3");
    await shot(page, `AFTER-next-s2-${w}`);
  }
  expect(errors).toEqual([]);
});
