// NOTE (Phase 10E, 2026-12-02): the result page now shows one recommendation at a time with
// Previous / Next, and measured differences under "Measurement notes" (e2e/coach_10e.spec.ts).
// Assertions here about stacked finding cards were written for the earlier page and need
// updating before this spec is run again; it was not run in 10E (its seed is not at hand).
// The real 9Z result on the result page, as stored (advice 1.7) and checked again by advice
// 1.8 from its stored answer (no model was called). Runs only when asked for, against an
// emulator account seeded beforehand with that private result (it is not in git):
//
//   CLAIMS_10A=/path/to/account.json E2E_PORT=3219 npx playwright test e2e/claims_10a.spec.ts
//
// account.json: { email, password, cases: { as_stored, rechecked } }. Screenshots go to
// docs/private/ui_review/claims-10a/ (ignored by git).
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO, signIn } from "./helpers";

const FILE = process.env.CLAIMS_10A ?? "";
test.skip(!FILE || !existsSync(FILE), "10A claim review not requested");
test.setTimeout(300_000);
test.use({ actionTimeout: 20_000 });

const account = FILE && existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { cases: {} };
const OUT = path.join(REPO, "docs/private/ui_review/claims-10a");

const cards = (page: Page) => page.locator('section[aria-label="Findings"] [data-finding]');
const open = (page: Page) => page.locator('section[aria-label="About this focus"]');

async function show(page: Page, name: string) {
  await page.goto(`/history/${account.cases[name]}`);
  await expect(cards(page)).toHaveCount(4, { timeout: 60_000 });
  await page.waitForTimeout(1200);
}

test("the arm card leads with the claim's cycles; the hip card shows the leg line only as context", async ({
  page,
}) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });

  for (const name of ["as_stored", "rechecked"]) {
    await show(page, name);
    // s1 is open first: cycles 1 and 3 lead, cycle 6's 179.0° is not the headline
    await expect(open(page)).toHaveAttribute("data-finding", "s1");
    const lead = open(page).locator("[data-claim-cycles]");
    await expect(lead).toContainText("Cycle 1");
    await expect(lead).toContainText("Cycle 3");
    await expect(lead).not.toContainText("Cycle 6");
    await expect(open(page)).not.toContainText("Difference");
    await expect(open(page)).not.toContainText("right before this one was not followed");
    await expect(cards(page).nth(0)).not.toContainText("cycle 6");
    await page.screenshot({ path: path.join(OUT, `REAL-${name}-s1-1440.png`), fullPage: true, animations: "disabled" });
  }

  // checked again by 1.8: the hip finding stands on the frames; the leg line is context
  const s3 = cards(page).nth(2);
  await expect(s3).toContainText("Body line bends slightly at the hips");
  await expect(s3.locator("[data-evidence-source]")).toHaveAttribute("data-evidence-source", "visual");
  await s3.locator("[data-open-finding]").click();
  await expect(open(page)).toHaveAttribute("data-finding", "s3");
  const context = open(page).locator("[data-supplementary-measurement]");
  await expect(context).toContainText("context, not confirmation");
  await expect(context).not.toHaveAttribute("open", "");
  await expect(open(page).locator("[data-certainty]")).toHaveAttribute("data-certainty", "possible");
  await expect(open(page)).toContainText("Visibility:");
  await expect(open(page)).toContainText("no measurement of this");
  await expect(open(page)).toContainText("camera turned");
  await page.screenshot({ path: path.join(OUT, "REAL-rechecked-s3-1440.png"), fullPage: true, animations: "disabled" });
  // s2: one cycle's longer reach, measured at that moment: cycle 3 stays the headline
  await cards(page).nth(1).locator("[data-open-finding]").click();
  await expect(open(page)).toHaveAttribute("data-finding", "s2");
  await expect(open(page)).toContainText("Difference");
  await expect(open(page)).toContainText("Cycle 3");
  // the frames the text names are the ones on the stage
  const stage = page.locator('section[aria-label="Your swim"]');
  await expect(stage.getByRole("button", { name: /^Frame at 0:16\.58/ })).toHaveCount(1);
  // areas with nothing suggested say it is not a verdict
  const areas = page.locator('section[aria-label="Measurements by technique area"]');
  await expect(areas.locator("#domain-kick_leg_position")).toContainText("not a statement that this");
  await expect(areas.locator("article ul.divide-y > li")).toHaveCount(12);

  for (const [w, h] of [
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await page.waitForTimeout(800);
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(extra).toBeLessThanOrEqual(1);
    await page.screenshot({ path: path.join(OUT, `REAL-rechecked-${w}.png`), fullPage: true, animations: "disabled" });
  }
  await page.getByRole("button", { name: "Dark mode" }).first().click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, "REAL-rechecked-1440-dark.png"), fullPage: true, animations: "disabled" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(OUT, "REAL-rechecked-390-dark.png"), fullPage: true, animations: "disabled" });
  expect(errors).toEqual([]);
});
