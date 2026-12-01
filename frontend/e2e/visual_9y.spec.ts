// NOTE (Phase 10E, 2026-12-02): the result page now shows one recommendation at a time with
// Previous / Next, and measured differences under "Measurement notes" (e2e/coach_10e.spec.ts).
// Assertions here about stacked finding cards were written for the earlier page and need
// updating before this spec is run again; it was not run in 10E (its seed is not at hand).
// A result whose findings rest on what was seen in frames of the video, on what was
// measured, or on both (advice 1.7). Runs only when asked for, against an emulator account
// seeded beforehand:
//
//   VISUAL_9Y=/path/to/account.json E2E_PORT=3219 npx playwright test e2e/visual_9y.spec.ts
//
// account.json: { email, password, video }. The seeded result is TEST DATA: a synthetic
// swimmer, drawn placeholder pictures and a hand-written answer. Nothing in it was seen by a
// model, and this spec calls none. Screenshots go to docs/private/ui_review/visual-9y/.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { REPO, signIn } from "./helpers";

const FILE = process.env.VISUAL_9Y ?? "";
test.skip(!FILE || !existsSync(FILE), "visual findings not requested");
test.setTimeout(240_000);
test.use({ actionTimeout: 20_000 });

const account = FILE && existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const OUT = path.join(REPO, "docs/private/ui_review/visual-9y");

test("findings say where their evidence comes from, and seen ones show plain frames", async ({
  page,
}) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });
  await page.goto(`/history/${account.video}`);
  const cards = page.locator('section[aria-label="Findings"] [data-finding]');
  const open = page.locator('section[aria-label="About this focus"]');
  const stage = page.locator('section[aria-label="Your swim"]');
  await expect(cards).toHaveCount(5, { timeout: 60_000 });
  // every card names its evidence source; seen and measured are told apart
  await expect(cards.locator('[data-evidence-source="visual"]')).toHaveCount(3);
  await expect(cards.locator('[data-evidence-source="both"]')).toHaveCount(1);
  await expect(cards.locator('[data-evidence-source="measured"]')).toHaveCount(1);
  await expect(cards.nth(0)).toContainText("Seen in the video");
  await expect(cards.nth(1)).toContainText("Seen in the video and measured");
  await expect(cards.nth(3)).toContainText("Seen in the video · tentative");
  await expect(cards.nth(4)).toContainText("From the measurements");
  await expect(page.locator("main")).not.toContainText(/no measurement evidence/i);

  // a seen finding: its own frames, marked from the pose model with a callout (frames 1.5)
  await expect(open).toHaveAttribute("data-finding", "s1");
  const thumbs = stage.getByRole("button", { name: /^Frame at / });
  await expect(thumbs).toHaveCount(3);
  await expect(page.getByText("Body points placed by the pose model on this frame")).toBeVisible();
  await expect(stage.locator('svg[aria-label^="Frame at"] [data-marks="pose_estimator"]')).toHaveCount(1);
  await expect(stage.locator('svg[aria-label^="Frame at"] [data-callout]')).toHaveCount(1);
  await expect(open).toContainText("What to try");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, "TESTDATA-visual-1440.png"), fullPage: true, animations: "disabled" });

  // the tentative one says why on the card
  await cards.nth(3).locator("[data-open-finding]").click();
  await expect(open).toHaveAttribute("data-finding", "s4");
  await expect(thumbs).toHaveCount(0); // one frame: no strip to step through
  await expect(stage.locator('svg[aria-label^="Frame at"]')).toHaveCount(1);
  await expect(open).toContainText("one frame only");
  // the measured one keeps its drawn frames
  await cards.nth(4).locator("[data-open-finding]").click();
  await expect(open).toHaveAttribute("data-finding", "s5");
  await expect(stage.locator('svg[aria-label^="Frame at"] circle').first()).toBeVisible();
  await expect(stage.locator('svg[aria-label^="Frame at"] [data-marks]')).toHaveCount(0);
  // seen and measured: the measurement it names is linked from its row
  await cards.nth(1).locator("[data-open-finding]").click();
  await expect(open).toContainText("partly behind the arm");

  // what the model reported area by area, as descriptions
  const areas = page.locator('section[aria-label="Measurements by technique area"]');
  await expect(areas).toContainText("Seen in the frames");
  await expect(areas.locator("[data-area-review]")).toHaveCount(4);
  await expect(areas.locator("#domain-stroke_rhythm")).toContainText("not visible well enough to judge");
  await expect(areas.locator("#domain-body_position")).toContainText("Head position");
  // the experimental level reference sits beside the body line angle, marked as such
  const row = areas.locator('details[data-metric="body_line_angle"]');
  await row.locator("summary").click();
  await expect(row.locator("[data-surface-reference='experimental']")).toContainText("experimental");
  await expect(row.locator("[data-surface-reference='experimental']")).toContainText("3.5°");
  await expect(areas.locator("article ul.divide-y > li")).toHaveCount(12);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(1200);
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await page.screenshot({ path: path.join(OUT, "TESTDATA-visual-390.png"), fullPage: true, animations: "disabled" });
  await page.getByRole("button", { name: "Dark mode" }).first().click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, "TESTDATA-visual-390-dark.png"), fullPage: true, animations: "disabled" });
  expect(errors).toEqual([]);
});
