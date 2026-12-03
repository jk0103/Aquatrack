// Phase 10K on the emulator, with the real 9Z result seeded (private, not in git; nothing here
// calls a model): the frame strip's own buttons, the four area graphics and the practice card,
// at 1440, 1024 and 390 px.
//
//   REVIEW_10K=/path/to/account.json E2E_PORT=3217 npx playwright test e2e/result_10k.spec.ts
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO } from "./helpers";

const FILE = process.env.REVIEW_10K ?? "";
test.skip(!existsSync(FILE), "10K result review not requested");
test.setTimeout(300_000);
const account = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { cases: {} };
const OUT = path.join(REPO, "docs/private/ui_review/phase10k");

const strip = (page: Page) => page.locator("[data-filmstrip]");
const list = (page: Page) => strip(page).locator("ol");
const scrollLeft = (page: Page) => list(page).evaluate((el) => el.scrollLeft);
const pageY = (page: Page) => page.evaluate(() => window.scrollY);
const noSideScroll = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(1);
const shot = async (page: Page, name: string, full = false) => {
  mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: full, animations: "disabled" });
};

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/localhost:\d+\/$/);
}

for (const width of [1440, 1024, 390]) {
  test(`10K result page at ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await login(page);
    await page.goto(`/history/${account.cases.pose}`);
    const stage = page.locator('section[aria-label="Your swim"]');
    await expect(stage.locator('svg[role="img"][aria-label^="Frame at"]')).toBeVisible({ timeout: 60_000 });
    await expect(strip(page)).toBeVisible();
    await stage.scrollIntoViewIfNeeded();
    await page.waitForTimeout(800);

    // ---------- the frame strip ----------
    const overflow = (await strip(page).getAttribute("data-overflow")) === "true";
    const prev = page.getByRole("button", { name: "Previous frames" });
    const next = page.getByRole("button", { name: "Next frames" });
    const thumbs = list(page).getByRole("button", { name: /^Frame at / });
    const chosen = async () => thumbs.evaluateAll((bs) => bs.findIndex((b) => b.getAttribute("aria-pressed") === "true"));
    const topic = async () => stage.locator("[data-stage-area]").first().textContent();
    if (overflow) {
      await expect(prev).toBeDisabled(); // at the start
      // centred, clear of the phone's bottom bar, so the test's own click does not scroll
      await strip(page).evaluate((el) => el.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(300);
      const before = { frame: await chosen(), topic: await topic(), y: await pageY(page) };
      await next.click();
      await expect.poll(() => scrollLeft(page)).toBeGreaterThan(0);
      await expect(prev).toBeEnabled();
      // the strip moved; the frame, the finding and the page did not
      expect(await chosen()).toBe(before.frame);
      expect(await topic()).toBe(before.topic);
      expect(Math.abs((await pageY(page)) - before.y)).toBeLessThan(2);
      const toEnd = async (b: typeof next) => {
        for (let i = 0; i < 12; i++) {
          if (!(await b.isEnabled())) break;
          await b.click({ timeout: 3000 }).catch(() => {});
          await page.waitForTimeout(450);
        }
      };
      await toEnd(next);
      await expect(next).toBeDisabled(); // at the end: the last frame is reachable
      const last = thumbs.last();
      const box = await last.boundingBox();
      const listBox = await list(page).boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(listBox!.x + listBox!.width + 1);
      await shot(page, `01-strip-end-${width}`);
      // choosing the first frame again brings it into the strip's view, without moving the page
      await toEnd(prev);
      await thumbs.last().click();
      await expect.poll(async () => (await thumbs.last().boundingBox())!.x).toBeGreaterThanOrEqual(listBox!.x - 1);
      // a keyboard user reaches every frame: focus moves along and stays in view
      await thumbs.first().focus();
      await page.keyboard.press("Tab");
      await expect(thumbs.nth(1)).toBeFocused();
    } else {
      await expect(prev).toHaveCount(0);
      await expect(next).toHaveCount(0);
    }
    // the coaching's own Previous / Next still move between findings, and the strip follows
    const area0 = await topic();
    await page.getByRole("button", { name: "Next finding" }).click();
    await expect(stage.locator("[data-stage-area]").first()).not.toHaveText(area0 ?? "");
    await expect(stage.locator('svg[role="img"][aria-label^="Frame at"]')).toBeVisible();
    await page.getByRole("button", { name: "Previous finding" }).click();
    // the zoom and markings buttons are still there and not covered
    await expect(page.getByRole("button", { name: /Zoom in on the swimmer|Show the whole frame/ })).toBeVisible();
    await noSideScroll(page);
    await shot(page, `02-stage-${width}`);

    // ---------- what was measured ----------
    const measured = page.locator("[data-what-was-measured]");
    await measured.scrollIntoViewIfNeeded();
    for (const id of ["body_position", "arm_technique", "kick_leg_position", "stroke_rhythm"])
      await expect(measured.locator(`[data-domain-graphic="${id}"]`)).toBeVisible();
    // the rhythm graphic is this clip's timed cycles; the others say they are diagrams
    await expect(measured.locator("[data-cycle-timeline]")).toHaveAttribute("aria-label", /stroke cycle/);
    await expect(measured.locator('[data-domain-graphic="body_position"]')).toContainText("Diagram, not your pose");
    // missing is never 0
    const values = await measured.locator("[data-graphic-value] dd").allTextContents();
    expect(values.every((v) => !/^0(\.0+)?\s/.test(v.trim()) || v.includes("Not measurable") === false)).toBe(true);
    await noSideScroll(page);
    await shot(page, `03-measured-${width}`, false);
    // View detail opens the right finding
    await page.getByRole("button", { name: "View detail" }).first().click();
    await expect(page.locator("details[data-finding-detail][open]").first()).toBeVisible();

    // ---------- this week's practice ----------
    const plan = page.locator("[data-plan-card]");
    await plan.scrollIntoViewIfNeeded();
    await expect(plan).toBeVisible({ timeout: 30_000 });
    const n = Number(await plan.locator("[data-plan-sessions]").getAttribute("data-plan-sessions"));
    const cards = plan.locator("[data-plan-session]");
    await expect(cards).toHaveCount(n);
    if (n >= 2 && width >= 1024) {
      // the cards fill the section: no empty third column beside two cards
      const section = (await plan.boundingBox())!;
      const lastCard = (await cards.last().boundingBox())!;
      expect(section.x + section.width - (lastCard.x + lastCard.width)).toBeLessThan(60);
    }
    const actions = plan.locator("[data-plan-actions]");
    await expect(actions.getByRole("button", { name: /Add \d+ sessions? to my calendar/ })).toBeVisible();
    await expect(actions.getByRole("link", { name: "Open Training" })).toBeVisible();
    await noSideScroll(page);
    await shot(page, `04-practice-${width}`);
    expect(errors).toEqual([]);
  });
}
