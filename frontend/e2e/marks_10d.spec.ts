// NOTE (Phase 10E, 2026-12-02): the result page now shows one recommendation at a time with
// Previous / Next, and measured differences under "Measurement notes" (e2e/coach_10e.spec.ts).
// Assertions here about stacked finding cards were written for the earlier page and need
// updating before this spec is run again; it was not run in 10E (its seed is not at hand).
// Frames 1.5 on the result page with the real 9Z result, seeded into the emulator: as stored
// (advice 1.7, frames shown plain), checked again with the pose model's marks, and with
// hand-placed marks in the model's answer format (a fixture, not a model output) on real
// frames: s1's frame at 22.34 s has no usable left elbow from the pose model (hybrid), and
// for s3's frame at 15.97 s the pose points were withheld in the replay (marks from the
// coaching model only). Runs only when asked for; the account file and screenshots are
// private (not in git):
//
//   MARKS_10D=/path/to/account.json E2E_PORT=3217 npx playwright test e2e/marks_10d.spec.ts
//
// account.json: { email, password, cases: { as_stored, pose, marked } }.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO, signIn } from "./helpers";

const FILE = process.env.MARKS_10D ?? "";
test.skip(!FILE || !existsSync(FILE), "10D marks review not requested");
test.setTimeout(300_000);
test.use({ actionTimeout: 20_000 });

const account = FILE && existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { cases: {} };
const OUT = path.join(REPO, "docs/private/ui_review/marks-10d");

const cards = (page: Page) => page.locator('section[aria-label="Findings"] [data-finding]');
const open = (page: Page) => page.locator('section[aria-label="About this focus"]');
const stage = (page: Page) => page.locator('section[aria-label="Your swim"]');
const shown = (page: Page) => stage(page).locator('svg[role="img"][aria-label^="Frame at"]');

async function show(page: Page, name: string) {
  await page.goto(`/history/${account.cases[name]}`);
  await expect(cards(page)).toHaveCount(4, { timeout: 60_000 });
  await page.waitForTimeout(1200);
}

async function frameAt(page: Page, clock: string) {
  await stage(page).getByRole("button", { name: `Frame at ${clock}` }).click();
  await page.waitForTimeout(700);
}

async function shot(page: Page, name: string) {
  await stage(page).screenshot({ path: path.join(OUT, `${name}.png`), animations: "disabled" });
}

// The callout points at one of the drawn points (or a marked line), never somewhere else.
async function calloutOnAPoint(page: Page) {
  return shown(page).evaluate((svg) => {
    const callout = svg.querySelector("[data-callout] circle");
    if (!callout) return "no pointer";
    const [cx, cy] = [Number(callout.getAttribute("cx")), Number(callout.getAttribute("cy"))];
    const points = [...svg.querySelectorAll("[data-marks] circle")].map((c) => [
      Number(c.getAttribute("cx")),
      Number(c.getAttribute("cy")),
    ]);
    return points.some(([x, y]) => Math.hypot(x - cx, y - cy) < 0.5) ? "on a point" : "off";
  });
}

test("seen findings are drawn: pose model, coaching model, both; legacy frames as before", async ({
  page,
}) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });

  // Legacy (advice 1.7 / frames 1.4): the frames as filmed, nothing drawn, page unchanged.
  await show(page, "as_stored");
  await expect(open(page)).toHaveAttribute("data-finding", "s1");
  await expect(shown(page).locator("[data-marks]")).toHaveCount(0);
  await expect(shown(page).locator("[data-callout]")).toHaveCount(0);
  await expect(page.getByText("nothing is drawn on these frames")).toBeVisible();
  await shot(page, "legacy-s1-1440");

  // Pose model only (the real answer checked again): its points and the finding's sentence.
  await show(page, "pose");
  await expect(shown(page).locator('[data-marks="pose_estimator"]')).toHaveCount(1);
  await expect(shown(page).locator('[data-callout="finding"]')).toHaveCount(1);
  expect(await calloutOnAPoint(page)).toBe("on a point");
  await expect(page.getByText("Body points placed by the pose model on this frame")).toBeVisible();
  await shot(page, "pose-s1-1440");

  // Marked: s1 at 0:11.98 keeps the pose model's points with the coach's callout ...
  await show(page, "marked");
  await frameAt(page, "0:11.98");
  await expect(shown(page).locator('[data-marks="pose_estimator"]')).toHaveCount(1);
  await expect(shown(page).locator('[data-callout="model"]')).toContainText("left elbow opens");
  expect(await calloutOnAPoint(page)).toBe("on a point");
  // ... and at 0:22.34, where the pose model has no usable elbow, both together.
  await frameAt(page, "0:22.34");
  await expect(shown(page).locator('[data-marks="hybrid"]')).toHaveCount(1);
  const sources = await shown(page)
    .locator("[data-marks] circle")
    .evaluateAll((c) => c.map((x) => x.getAttribute("data-source")));
  expect(sources).toEqual(["pose_estimator", "gpt_generated", "gpt_generated", "gpt_generated"]);
  await expect(shown(page).locator('[data-callout="model"]')).toContainText("bends again");
  expect(await calloutOnAPoint(page)).toBe("on a point");
  await expect(
    page.getByText("Body points from the pose model and the AI coach, as each placed them"),
  ).toBeVisible();
  await shot(page, "hybrid-s1-1440");
  // The original frame on demand, the marks back by default on the next frame.
  await page.getByRole("button", { name: "Hide markings" }).click();
  await expect(shown(page).locator("[data-marks], [data-callout]")).toHaveCount(0);
  await shot(page, "hybrid-s1-original-1440");
  await page.getByRole("button", { name: "Show markings" }).click();

  // s3: the frame the coaching model marked, with the pose withheld there.
  await cards(page).nth(2).locator("[data-open-finding]").click();
  await expect(open(page)).toHaveAttribute("data-finding", "s3");
  await frameAt(page, "0:15.97");
  await expect(shown(page).locator('[data-marks="gpt_generated"]')).toHaveCount(1);
  await expect(shown(page).locator("[data-marks] polyline")).toHaveCount(1); // the trunk line
  await expect(shown(page).locator('[data-callout="model"]')).toContainText("legs rise above");
  expect(await calloutOnAPoint(page)).toBe("on a point");
  await shot(page, "gpt-s3-1440");

  // s2: a cycle in the card is a button to its frame; the stage follows.
  await cards(page).nth(1).locator("[data-open-finding]").click();
  await expect(open(page)).toHaveAttribute("data-finding", "s2");
  const cycle3 = open(page).getByRole("button", { name: /Cycle 3/ }).first();
  if (await cycle3.count()) {
    await cycle3.click();
    await page.waitForTimeout(600);
    await expect(stage(page).locator("span").filter({ hasText: /cycle 3$/ }).first()).toBeVisible();
  }
  await shot(page, "pose-s2-1440");

  // Phone width: readable callout, no sideways scrolling.
  for (const [w, h] of [
    [390, 844],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width: w, height: h });
    await show(page, "marked");
    await frameAt(page, "0:22.34");
    const extra = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(extra).toBeLessThanOrEqual(1);
    // the callout box stays inside the frame's view
    const inside = await shown(page).evaluate((svg) => {
      const [vx, vy, vw, vh] = (svg.getAttribute("viewBox") ?? "").split(" ").map(Number);
      const r = svg.querySelector("[data-callout] rect");
      if (!r) return false;
      const [x, y, rw, rh] = ["x", "y", "width", "height"].map((a) => Number(r.getAttribute(a)));
      return x >= vx - 0.5 && y >= vy - 0.5 && x + rw <= vx + vw + 0.5 && y + rh <= vy + vh + 0.5;
    });
    expect(inside).toBe(true);
    await shot(page, `hybrid-s1-${w}`);
    await cards(page).nth(2).locator("[data-open-finding]").click();
    await frameAt(page, "0:15.97");
    await shot(page, `gpt-s3-${w}`);
    await page.screenshot({ path: path.join(OUT, `page-${w}.png`), fullPage: true, animations: "disabled" });
  }
  expect(errors).toEqual([]);
});
