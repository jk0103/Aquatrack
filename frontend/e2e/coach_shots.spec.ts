// NOTE (Phase 10E, 2026-12-02): the result page now shows one recommendation at a time with
// Previous / Next, and measured differences under "Measurement notes" (e2e/coach_10e.spec.ts).
// Assertions here about stacked finding cards were written for the earlier page and need
// updating before this spec is run again; it was not run in 10E (its seed is not at hand).
// The coaching card and the stage for one seeded result, at desktop and phone widths: the
// measured comparison, its link to the frames, the caveats. Runs only when asked for,
// against an emulator account seeded beforehand with a stored result:
//
//   COACH_SHOTS=/path/to/account.json E2E_PORT=3217 npx playwright test e2e/coach_shots.spec.ts
//
// account.json: { email, password, video }. The seeded advice is a STORED model answer put
// through the current checks (no model is called here). Screenshots go to
// docs/private/ui_review/coach/ (ignored by git).
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test } from "@playwright/test";

import { REPO, signIn } from "./helpers";

const FILE = process.env.COACH_SHOTS ?? "";
test.skip(!FILE || !existsSync(FILE), "coach shots not requested");
test.setTimeout(180_000);

const account = FILE && existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
const OUT = path.join(REPO, "docs/private/ui_review/coach");

test("the card states what was measured and points at the frames that show it", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });
  await page.goto(`/history/${account.video}`);
  const card = page.locator('section[aria-label="About this focus"]');
  const stage = page.locator('section[aria-label="Your swim"]');
  await expect(card.getByRole("heading").first()).toBeVisible({ timeout: 30_000 });
  const measured = card.locator('[aria-label="What was measured"]');
  await expect(measured).toBeVisible();
  // The three figures and every cycle's own value, as stored.
  await expect(measured).toContainText("Typical");
  await expect(measured).toContainText("Difference");
  const text = await measured.innerText();
  expect(text).toMatch(/not a video time/);
  // A cycle with a frame is a button; pressing it shows that cycle's frame on the stage,
  // whose own value is then the one the card names.
  const flagged = measured.getByRole("button", { name: /Cycle 3/ });
  await flagged.click();
  await expect(flagged).toHaveAttribute("aria-pressed", "true");
  await expect(stage).toContainText("cycle 3");
  await expect(stage).toContainText("0.83 s after reach");
  await expect(card).toContainText("Keep in mind");
  await expect(card).toContainText("What to try");
  await expect(card).toContainText("In the frames");
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, "coach-1440.png"), fullPage: true, animations: "disabled" });
  await stage.screenshot({ path: path.join(OUT, "stage-flagged-1440.png"), animations: "disabled" });
  const typical = measured.getByRole("button", { name: /Cycle 2/ });
  await typical.click();
  await expect(stage).toContainText("0.38 s after reach");
  await page.waitForTimeout(1000);
  await stage.screenshot({ path: path.join(OUT, "stage-typical-1440.png"), animations: "disabled" });
  await card.screenshot({ path: path.join(OUT, "card-1440.png"), animations: "disabled" });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(1500);
  await measured.getByRole("button", { name: /Cycle 3/ }).click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, "coach-390.png"), fullPage: true, animations: "disabled" });
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(1);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForTimeout(600);
  await card.screenshot({ path: path.join(OUT, "card-390-dark.png"), animations: "disabled" });
  expect(errors).toEqual([]);
});
