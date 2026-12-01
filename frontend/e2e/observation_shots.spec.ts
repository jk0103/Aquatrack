// NOTE (Phase 10E, 2026-12-02): the result page now shows one recommendation at a time with
// Previous / Next, and measured differences under "Measurement notes" (e2e/coach_10e.spec.ts).
// Assertions here about stacked finding cards were written for the earlier page and need
// updating before this spec is run again; it was not run in 10E (its seed is not at hand).
// A result with NO suggestion and one measured difference: the header says nothing is
// recommended, and the observation is still shown with its numbers and its frames. Runs
// only when asked for, against an emulator account seeded beforehand:
//
//   OBSERVATION_SHOTS=/path/to/account.json E2E_PORT=3217 \
//     npx playwright test e2e/observation_shots.spec.ts
//
// account.json: { email, password, video }. The seeded advice is a STORED model answer with
// zero suggestions put through the current code (no model is called here). Screenshots go
// to docs/private/ui_review/observation/ (ignored by git).
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { REPO, signIn } from "./helpers";

const FILE = process.env.OBSERVATION_SHOTS ?? "";
test.skip(!FILE || !existsSync(FILE), "observation shots not requested");
test.setTimeout(180_000);

const account = FILE && existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const OUT = path.join(REPO, "docs/private/ui_review/observation");

test("no suggestion: the measured difference is still shown, as an observation", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });
  await page.goto(`/history/${account.video}`);
  const header = page.locator("main header").first();
  const card = page.locator('section[aria-label="About this focus"]');
  const stage = page.locator('section[aria-label="Your swim"]');
  await expect(card.getByRole("heading").first()).toBeVisible({ timeout: 30_000 });

  // 1. The conclusion stays in the header: nothing is recommended.
  await expect(header.getByRole("heading", { level: 2 })).toHaveText(
    "Stroke timing measured, no technique change supported",
  );
  // 2. The observation: named as one, never as a focus or a suggestion.
  await expect(card).toContainText("Movement observation");
  await expect(card).toContainText("Measured difference");
  await expect(card).not.toContainText("Main focus");
  await expect(card).not.toContainText("What to try");
  await expect(card).not.toContainText("Drill");
  await expect(card.getByRole("heading").first()).toContainText("was measured longer");
  // 3. Its numbers, 4. its frames, 5. what it may mean and why it is uncertain, 6. no change.
  const measured = card.locator('[aria-label="What was measured"]');
  await expect(measured).toContainText("Typical");
  await expect(measured).toContainText("Difference");
  await expect(card).toContainText("What it may mean");
  await expect(card).toContainText("Keep in mind");
  await expect(card).toContainText("Recommendation");
  await expect(card).toContainText("No technique change is recommended");
  await expect(stage).not.toContainText("stood out to show on the video");

  // The card's cycle buttons choose the frame, and the frame names the same value.
  const flagged = measured.getByRole("button", { name: /Cycle 3/ });
  await flagged.click();
  await expect(flagged).toHaveAttribute("aria-pressed", "true");
  await expect(stage).toContainText("cycle 3");
  await expect(stage).toContainText("0.83 s after reach");
  await page.waitForTimeout(1200);
  await page.screenshot({ path: path.join(OUT, "observation-1440.png"), fullPage: true, animations: "disabled" });
  await stage.screenshot({ path: path.join(OUT, "stage-flagged-1440.png"), animations: "disabled" });
  await measured.getByRole("button", { name: /Cycle 2/ }).click();
  await expect(stage).toContainText("0.38 s after reach");
  await page.waitForTimeout(800);
  await stage.screenshot({ path: path.join(OUT, "stage-typical-1440.png"), animations: "disabled" });
  // The frames can also be stepped through on the stage itself.
  const thumbs = stage.getByRole("button", { name: /^Frame at / });
  expect(await thumbs.count()).toBe(3);
  await thumbs.nth(1).click();
  await expect(stage).toContainText("cycle 3");
  await card.screenshot({ path: path.join(OUT, "card-1440.png"), animations: "disabled" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(1500);
  await measured.getByRole("button", { name: /Cycle 3/ }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, "observation-390.png"), fullPage: true, animations: "disabled" });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  // The app's own theme switch (the page does not follow the system setting by itself).
  await page.getByRole("button", { name: "Dark mode" }).first().click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, "observation-390-dark.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, "observation-1440-dark.png"), fullPage: false, animations: "disabled" });
  expect(errors).toEqual([]);
});
