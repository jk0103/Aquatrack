// NOTE (Phase 10E, 2026-12-02): the result page now shows one recommendation at a time with
// Previous / Next, and measured differences under "Measurement notes" (e2e/coach_10e.spec.ts).
// Assertions here about stacked finding cards were written for the earlier page and need
// updating before this spec is run again; it was not run in 10E (its seed is not at hand).
// The result page of Phase 9U against seeded results: the overview, the findings (any number
// of recommendations and observations, each tied to its own frames), and the four technique
// areas with all twelve measurements. Runs only when asked for, against an emulator account
// seeded beforehand:
//
//   RESULTS_9U=/path/to/account.json E2E_PORT=3218 npx playwright test e2e/results_9u.spec.ts
//
// account.json: { email, password, cases: { name: videoId } }. Cases without the REAL- prefix
// are TEST DATA: a synthetic swimmer through the analysis code, per-cycle values put in by
// hand and a fake model answer; their screenshots are named TESTDATA-… and are never a swim.
// REAL- cases are a private clip's stored result and stay on this machine. No model is
// called. Screenshots go to docs/private/ui_review/results-9u/ (ignored by git).
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO, signIn } from "./helpers";

const FILE = process.env.RESULTS_9U ?? "";
test.skip(!FILE || !existsSync(FILE), "9U result cases not requested");
test.setTimeout(900_000);
test.use({ actionTimeout: 20_000 });

const account = FILE && existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : { cases: {} };
const cases = account.cases as Record<string, string>;
const OUT = path.join(REPO, process.env.RESULTS_9U_OUT ?? "docs/private/ui_review/results-9u");
const WIDTHS = [1440, 1280, 768, 390];
const shot = (name: string, tag: string) =>
  path.join(OUT, `${name.startsWith("REAL-") ? name : `TESTDATA-${name}`}-${tag}.png`);

const overview = (page: Page) => page.locator('section[aria-label="Analysis overview"]');
const findings = (page: Page) => page.locator('section[aria-label="Findings"]');
const areas = (page: Page) => page.locator('section[aria-label="Measurements by technique area"]');
const stage = (page: Page) => page.locator('section[aria-label="Your swim"]');

async function open(page: Page, name: string) {
  await page.goto(`/history/${cases[name]}`);
  await expect(overview(page)).toBeVisible({ timeout: 60_000 });
  await expect(areas(page).locator("article")).toHaveCount(4);
  await page.waitForTimeout(1500);
}

async function noOverflow(page: Page) {
  const wide = await page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    if (document.documentElement.scrollWidth - w <= 1) return [];
    return [...document.querySelectorAll("main *")]
      .filter((el) => el.getBoundingClientRect().right > w + 1)
      .slice(0, 6)
      .map((el) => `${el.tagName}.${String(el.className).slice(0, 80)} ${Math.round(el.getBoundingClientRect().right)}`);
  });
  expect(wide).toEqual([]);
}

// What each case must show: recommendations, observations.
const EXPECT: Record<string, [number, number]> = {
  "zero-findings": [0, 0],
  "one-observation": [0, 1],
  "multi-across-domains": [2, 1],
  "five-recommendations-shared-metric-long-text": [4, 0],
  "observations-only": [0, 3],
  "broken-images": [0, 3],
  "some-images-missing": [0, 3],
  "no-frames": [0, 3],
  "all-unavailable": [0, 0],
  "one-domain-unavailable": [0, 0],
  "REAL-pool-clip-9t-replay": [0, 1],
};

test("every case: overview, findings, four areas, twelve measurements, no overflow", async ({
  page,
}) => {
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });
  for (const name of Object.keys(cases)) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, name);
    // Four areas, by name, and one row for each of the twelve measurements.
    for (const label of ["Body Position", "Arm Technique", "Kick & Leg Position", "Stroke Rhythm & Consistency"])
      await expect(areas(page).getByRole("heading", { name: label, exact: true })).toBeVisible();
    await expect(areas(page).locator("article ul.divide-y > li")).toHaveCount(12);
    await expect(areas(page)).toContainText("not a statement of scientific accuracy");
    await expect(areas(page)).toContainText("The kick itself is not measured");
    await expect(page.locator("main")).not.toContainText("No measured issue to mark on the video");
    const want = EXPECT[name];
    if (want) {
      const [recs, obs] = want;
      if (recs + obs === 0) await expect(findings(page)).toHaveCount(0);
      else {
        await expect(findings(page).locator("[data-finding]")).toHaveCount(recs + obs);
        await expect(
          findings(page).locator("[data-finding]").filter({ hasText: "Movement observation" }),
        ).toHaveCount(obs);
        await expect(
          findings(page).locator("[data-finding]").filter({ hasText: "AI recommendation" }),
        ).toHaveCount(recs);
        // exactly one card is open, and it is the one the stage shows
        await expect(page.locator('section[aria-label="About this focus"]')).toHaveCount(1);
      }
    }
    for (const w of WIDTHS) {
      await page.setViewportSize({ width: w, height: w < 500 ? 844 : 900 });
      await page.waitForTimeout(700);
      await noOverflow(page);
      await page.screenshot({ path: shot(name, String(w)), fullPage: true, animations: "disabled" });
    }
  }
  expect(errors).toEqual([]);
});

test("findings and frames belong together; areas link to their findings", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });
  await open(page, "multi-across-domains");
  const cards = findings(page).locator("[data-finding]");
  const open1 = page.locator('section[aria-label="About this focus"]');
  // Each card, when chosen, becomes the open one and the stage shows that finding's frames.
  const seen: string[] = [];
  for (let i = 0; i < 3; i++) {
    const card = cards.nth(i);
    const id = await card.getAttribute("data-finding");
    if ((await card.getAttribute("aria-label")) !== "About this focus")
      await card.locator("[data-open-finding]").click();
    await expect(open1).toHaveAttribute("data-finding", id!);
    await expect(stage(page).getByRole("button", { name: /^Frame at / })).toHaveCount(3);
    await page.waitForTimeout(500);
    seen.push(await stage(page).innerText());
  }
  expect(new Set(seen).size).toBe(3);
  // A cycle of the comparison chooses that cycle's frame on the stage.
  const cycle = open1.locator('[aria-label="What was measured"]').getByRole("button").first();
  if (await cycle.count()) {
    await cycle.click();
    await expect(cycle).toHaveAttribute("aria-pressed", "true");
  }
  await page.screenshot({ path: shot("multi-across-domains", "third-finding-1440"), fullPage: true, animations: "disabled" });
  // From an area to its finding.
  const link = areas(page).locator("article#domain-body_position button", { hasText: "Recommendation" }).first();
  await link.click();
  await expect(open1).toContainText("body line angle");
  // A measurement opens to its meaning, limits and the finding about it.
  const row = areas(page).locator('details[data-metric="body_line_angle"]');
  await row.locator("summary").click();
  await expect(row).toContainText("Recommendation");
  await expect(row).toContainText("°");
  // Overview: an area pill goes to its area.
  await overview(page).getByRole("link", { name: /Stroke Rhythm/ }).click();
  await expect(page).toHaveURL(/#domain-stroke_rhythm$/);
  expect(errors).toEqual([]);
});

test("states with nothing to recommend are told apart", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });
  await open(page, "observations-only");
  await expect(overview(page)).toContainText("3 observations");
  await expect(findings(page)).not.toContainText("What to try");
  await expect(page.locator('section[aria-label="About this focus"]')).toContainText(
    "No technique change is recommended",
  );
  await open(page, "zero-findings");
  await expect(overview(page)).toContainText("Nothing recommended, nothing stood out");
  await open(page, "all-unavailable");
  await expect(overview(page)).toContainText("0 of 12");
  await expect(areas(page).getByText("Not measurable")).not.toHaveCount(0);
  await open(page, "one-domain-unavailable");
  const arm = areas(page).locator("article#domain-arm_technique");
  await expect(arm).toContainText("could not be followed");
  await expect(arm.locator("details")).toHaveCount(4);
  // A finding without frames says so and still shows its numbers.
  await open(page, "no-frames");
  await expect(page.locator('section[aria-label="About this focus"]')).toContainText("Typical");
  await expect(stage(page)).toContainText("Not enough clear frames to show this observation");
  await expect(stage(page).locator("[data-frame-missing]")).toHaveCount(0);
  // Pictures that cannot be loaded do not break the page: the stage says so, keeps the
  // frame's joints and value, and the frames can still be stepped through.
  await open(page, "broken-images");
  await expect(findings(page).locator("[data-finding]")).toHaveCount(3);
  // (frames were stored, so this is not "not enough clear frames")
  await expect(stage(page)).toContainText("The frames saved for this observation could not be loaded");
  await expect(page.locator('section[aria-label="About this focus"]')).toContainText("Typical");
  // Only some pictures missing: the frames that have one are shown and can be stepped
  // through; the others are left out instead of shown broken.
  if (cases["some-images-missing"]) {
    await open(page, "some-images-missing");
    const some = stage(page).getByRole("button", { name: /^Frame at / });
    const n = await some.count();
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(3);
    await expect(some.locator("img")).toHaveCount(n);
    await some.nth(n - 1).click();
    await expect(some.nth(n - 1)).toHaveAttribute("aria-pressed", "true");
  }
});

test("one measurement, one number: the finding and its table row agree", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });
  await open(page, "multi-across-domains");
  const card = page.locator('section[aria-label="About this focus"]');
  await expect(card).toContainText("body line angle");
  const typical = card.locator('[aria-label="What was measured"]').getByText("4.5°").first();
  await expect(typical).toBeVisible();
  const row = areas(page).locator('details[data-metric="body_line_angle"] summary');
  await expect(row).toContainText("4.5°");
  // the same for the observation about the legs
  await findings(page).locator("[data-finding]").nth(2).locator("[data-open-finding]").click();
  await expect(card).toContainText("-9.5°");
  await expect(areas(page).locator('details[data-metric="leg_line_angle"] summary')).toContainText("-9.5°");
  // Two suggestions about one measurement: the analysis keeps one, and the page shows no
  // card twice.
  await open(page, "five-recommendations-shared-metric-long-text");
  const titles = await findings(page).locator("[data-finding] h3").allTextContents();
  expect(titles.length).toBe(4);
  expect(new Set(titles).size).toBe(4);
});

test("an earlier stored result still loads; dark mode and reduced motion", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });
  if (cases["REAL-historical-as-stored"]) {
    await open(page, "REAL-historical-as-stored");
    await expect(page.locator("main header").first().getByRole("heading", { level: 2 })).toBeVisible();
    await expect(areas(page).locator("article")).toHaveCount(4);
    // differences between cycles were not looked for then: the page does not claim none
    await expect(overview(page)).not.toContainText("nothing stood out");
  }
  await page.getByRole("button", { name: "Dark mode" }).first().click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  for (const name of ["multi-across-domains", "observations-only", "all-unavailable", "REAL-pool-clip-9t-replay", "REAL-historical-as-stored"]) {
    if (!cases[name]) continue;
    for (const w of [1440, 390]) {
      await page.setViewportSize({ width: w, height: w < 500 ? 844 : 900 });
      await open(page, name);
      await noOverflow(page);
      await page.screenshot({ path: shot(name, `${w}-dark`), fullPage: true, animations: "disabled" });
    }
  }
  expect(errors).toEqual([]);
});

test("a picture whose link fails in the browser is marked, and the page keeps working", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  // The links are given out, but the pictures themselves do not arrive.
  await page.route(/\/o\/analysis%2F.*\.jpg.*alt=media/, (route) => route.abort());
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, { email: account.email, password: account.password, name: "" });
  await open(page, "multi-across-domains");
  const thumbs = stage(page).getByRole("button", { name: /^Frame at / });
  await expect(thumbs).toHaveCount(3);
  await expect(thumbs.locator("[data-frame-missing]")).toHaveCount(3);
  await expect(stage(page)).toContainText("picture could not be loaded");
  // the frame's own joints and value are still there, and the frames can be stepped through
  await thumbs.nth(1).click();
  await expect(thumbs.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(stage(page)).toContainText("picture could not be loaded");
  await findings(page).locator("[data-finding]").nth(1).locator("[data-open-finding]").click();
  await expect(page.locator('section[aria-label="About this focus"]')).toHaveAttribute(
    "data-finding",
    "s2",
  );
  await page.screenshot({ path: shot("multi-across-domains", "pictures-fail-1440"), animations: "disabled" });
  expect(errors).toEqual([]);
});
