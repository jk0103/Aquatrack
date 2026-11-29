// Screenshots of the Training and Calendar pages with a real plan in them, at the widths the
// redesign is reviewed at. Runs only when asked for, against the local emulators:
//
//   TRAINING_SHOTS=1 E2E_PORT=3217 npx playwright test e2e/training_shots.spec.ts
//
// A new, disposable emulator account is signed up and onboarded here, a 7-day plan is
// previewed and saved through the page itself, a session is opened and then marked completed
// by this test acting as the swimmer. Nothing is seeded and no model is called. Images go to
// docs/private/ui_review/shots/ (ignored by git); SHOT_TAG is added to the file names and
// SHOT_WIDTHS defaults to "1440,1280,768,390".
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { localIso, newSwimmer, onboard, REPO, signUp } from "./helpers";

const WIDTHS = (process.env.SHOT_WIDTHS ?? "1440,1280,768,390").split(",").map(Number);
const TAG = process.env.SHOT_TAG ? `-${process.env.SHOT_TAG}` : "";
const OUT = path.join(REPO, "docs/private/ui_review/shots");

test.skip(!process.env.TRAINING_SHOTS, "set TRAINING_SHOTS=1 to take these pictures");
test.setTimeout(300_000);

async function shoot(page: Page, name: string) {
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await page.waitForTimeout(600);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    if (overflow > 1) console.log(`OVERFLOW ${name} @${width}: ${overflow}px`);
    await page.screenshot({ path: path.join(OUT, `${name}${TAG}-${width}.png`), fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test("training and calendar with a saved plan", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  await signUp(page, newSwimmer());
  await onboard(page);

  // Nothing yet: the starting state and its one action.
  await page.goto("/training");
  await expect(page.getByRole("heading", { name: "Plan your first week" })).toBeVisible();
  await expect(page.getByText(/No saved plans yet/)).toBeVisible();
  await page.waitForTimeout(1200);
  await shoot(page, "training-empty");

  // Preview: nothing is stored, and it says what it is based on.
  const today = localIso();
  await page.getByLabel("Start date").fill(today);
  await page.getByRole("button", { name: "Plan 7 days" }).click();
  const preview = page.locator("[aria-live=polite]").filter({ hasText: "Preview, not saved yet" });
  await expect(preview).toBeVisible();
  await expect(preview.getByText("Goal-based").first()).toBeVisible();
  await expect(preview.getByText(/not on a detected technique problem/)).toBeVisible();
  await shoot(page, "training-preview");

  await preview.getByRole("button", { name: "Save to my calendar" }).click();
  await expect(page.getByText(/Saved \d sessions? to your calendar/)).toBeVisible();
  const week = page.getByRole("region", { name: /This week|Week of/ });
  await expect(week).toBeVisible();
  await expect(week.getByText(/0 of \d marked done by you/)).toBeVisible();
  await page.waitForTimeout(800);
  await shoot(page, "training-week");

  // Open a session: its steps in order and what can be done to it.
  const first = page.getByRole("article").first();
  await first.getByRole("button").first().click();
  await expect(first.getByRole("list", { name: "Steps" })).toBeVisible();
  await expect(first.getByRole("button", { name: "Mark completed" })).toBeVisible();
  await first.getByRole("button", { name: "How to do it" }).first().click();
  await first.getByRole("button", { name: "More actions" }).click();
  await expect(first.getByRole("menuitem", { name: "Skip" })).toBeVisible();
  await expect(first.getByRole("menuitem", { name: "Cancel session" })).toBeVisible();
  await expect(first.getByRole("menuitem", { name: "Delete…" })).toBeVisible();
  await page.keyboard.press("Escape");
  await shoot(page, "training-session");

  // Completed only because the swimmer (this test) says so; the ring then counts it.
  await first.getByRole("button", { name: "Mark completed" }).click();
  await first.getByRole("button", { name: "Save as completed" }).click();
  await expect(first.getByText("Completed", { exact: true })).toBeVisible();
  await expect(week.getByText(/1 of \d marked done by you/)).toBeVisible();
  await shoot(page, "training-done");

  // An activity from the library, opened.
  await first.getByRole("button").first().click(); // close the session
  const activity = page
    .getByRole("region", { name: "Practice" })
    .getByRole("article")
    .first();
  await activity.getByRole("button").first().click();
  await expect(activity.getByRole("list", { name: "Steps" })).toBeVisible();
  await activity.scrollIntoViewIfNeeded();
  await shoot(page, "training-activity");

  await page.goto(`/calendar?date=${today}`);
  await expect(page.getByRole("article").first().getByText("Completed", { exact: true })).toBeVisible();
  await page.waitForTimeout(800);
  await shoot(page, "calendar-plan");

  // Everything else a swimmer can do to a session still works: reschedule, skip, plan
  // again, delete, and add one of their own.
  const planned = page.getByRole("button", { name: /, 1 session/ }).nth(1);
  await planned.click();
  const card = page.getByRole("article").first();
  await card.getByRole("button", { name: "Edit or reschedule" }).click();
  await card.getByLabel(/^Time/).fill("06:30");
  await card.getByRole("button", { name: "Save changes" }).click();
  await expect(card.getByText(/06:30/).first()).toBeVisible();
  await card.getByRole("button", { name: "More actions" }).click();
  await card.getByRole("menuitem", { name: "Skip" }).click();
  await expect(page.getByRole("article").first().getByText("Skipped", { exact: true })).toBeVisible();
  await page.getByRole("article").first().getByRole("button", { name: "Plan it again" }).click();
  await expect(page.getByRole("article").first().getByText("Planned", { exact: true })).toBeVisible();
  await page.getByRole("article").first().getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await page.getByRole("button", { name: "Yes, delete the session" }).click();
  await expect(page.getByText("Nothing scheduled on this day.")).toBeVisible();

  await page.getByRole("button", { name: "Add a session" }).click();
  await page.getByLabel("Title").fill("SYNTHETIC own session");
  await page.getByLabel("Add your own activity").fill("Backstroke for fun");
  await page.getByRole("button", { name: "Add", exact: true }).nth(1).click();
  await page.getByRole("button", { name: "Add to calendar" }).click();
  await expect(page.getByRole("article").first().getByText("Created by you")).toBeVisible();
  await expect(page.getByRole("article").first().getByText("Added by you")).toBeVisible();
  await shoot(page, "calendar-own");

  // The whole library, with each category's diagram.
  await page.goto("/training");
  await page.getByRole("radio", { name: /All activities/ }).click();
  await expect(page.getByRole("region", { name: "Practice" }).getByRole("article")).toHaveCount(13);
  await shoot(page, "training-library");

  // Dark theme, one width.
  await expect(page.getByRole("region", { name: /This week|Week of/ })).toBeVisible();
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.getByRole("article").first().getByRole("button").first().click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, `training-dark${TAG}-1440.png`), fullPage: true });
});
