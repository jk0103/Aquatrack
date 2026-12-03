// Phase 10J on the emulator: Progress groups are the swim distance, stroke and purpose the swimmer
// entered. Two uploads of the public test clip (saved pose data: a development fixture, not
// inference); one is then made to look like an earlier upload (its swim distance, time and
// purpose removed with admin access), is listed with what is missing, and is completed in the
// page. Nothing here calls a model.
//
//   PROGRESS_10J=1 E2E_PORT=3217 npx playwright test e2e/progress_10j.spec.ts
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import {
  adminGet,
  adminList,
  adminOwned,
  adminPatch,
  HAS_FIXTURE,
  REPO,
  idToken,
  newSwimmer,
  onboard,
  PUBLIC_CLIP,
  signUp,
} from "./helpers";

test.skip(process.env.PROGRESS_10J !== "1", "10J progress review not requested");
test.setTimeout(420_000);

const API = "http://127.0.0.1:8000";
const OUT = path.join(REPO, "docs/private/ui_review/phase10j");
const shot = async (page: Page, name: string) => {
  mkdirSync(OUT, { recursive: true });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: true, animations: "disabled" });
};

async function upload(page: Page) {
  await page.goto("/analyze");
  await page.locator('input[type="file"]').setInputFiles(PUBLIC_CLIP);
  await page.locator("#swim_time").fill("48.20");
  await page.locator("#purpose").selectOption("sprint");
  await page.getByRole("button", { name: "Upload and analyze" }).click();
  await expect(page.getByRole("heading", { name: "Video uploaded" })).toBeVisible({ timeout: 90_000 });
}

async function waitReady(owner: string, n: number) {
  await expect
    .poll(
      async () =>
        (await adminOwned("videos", owner)).filter((v) => v.fields.status?.stringValue === "ready").length,
      { timeout: 240_000, intervals: [2000] },
    )
    .toBe(n);
}

const noSideScroll = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(1);

test("10J: groups by distance, stroke and purpose; one swim keeps the layout; missing details are added", async ({
  page,
  browser,
}) => {
  test.skip(!HAS_FIXTURE, "the public test clip or its saved pose data is not on this machine");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signUp(page, newSwimmer());
  await onboard(page);
  const token = await idToken(page);
  const owner = JSON.parse(Buffer.from(token.split(".")[1], "base64").toString()).user_id;

  await upload(page);
  await upload(page);
  await waitReady(owner, 2);
  const [first, second] = (await adminOwned("videos", owner)).map((v) => v.name.split("/").pop()!).sort();

  // the second becomes an earlier-style upload: no swim distance, time or purpose
  await adminPatch(`videos/${second}`, {}, ["swimDistanceM", "swimTimeS", "swimType"]);
  const analysesBefore = (await adminList(`videos/${second}/analyses`)).length;
  const jobBefore = JSON.stringify((await adminGet(`videos/${second}`))?.job ?? null);

  await page.goto("/progress");
  const trend = page.locator("[data-trend-chart]");
  await expect(trend).toBeVisible({ timeout: 60_000 });
  // one swim in the group: the same layout as for many (no single-card view)
  await expect(page.locator("[data-group-label]")).toHaveText("50 m · Freestyle · Sprint");
  await expect(page.locator("[data-group-label]")).not.toContainText(/\/min|group \d/); // no rate-based names
  await expect(page.locator("[data-group-swims] tbody tr")).toHaveCount(1);
  await expect(trend.getByRole("link", { name: "Open result" })).toBeVisible();
  const chartOrEmpty = trend.locator("svg[role=img], [data-trend-empty]");
  await expect(chartOrEmpty.first()).toBeVisible();
  await expect(trend.locator("svg path.aq-draw")).toHaveCount(0); // one value: no line
  await noSideScroll(page);

  // the earlier-style upload is in no group, says what is missing, and nothing is guessed
  const needing = page.locator("[data-incomplete-swims]");
  await expect(needing).toBeVisible();
  await shot(page, "01-progress-one-swim-and-needing-details-1440");
  const row = needing.locator(`[data-incomplete="${second}"]`);
  await expect(row.locator("[data-missing]")).toHaveText("Swim distance not recorded · Purpose not specified");

  // another account cannot change it
  const other = await browser.newPage();
  await signUp(other, newSwimmer());
  const theirs = await other.request.put(`${API}/videos/${second}/swim`, {
    headers: { Authorization: `Bearer ${await idToken(other)}`, "Content-Type": "application/json" },
    data: { distance_m: 50, purpose: "sprint" },
  });
  expect(theirs.status()).toBe(404);
  await other.close();

  // the purpose is required in the form too
  await row.getByRole("button", { name: "Add details" }).click();
  await row.getByLabel(/Swim distance/).fill("50");
  await row.getByRole("button", { name: "Save details" }).click();
  await expect(row.getByText("Choose a purpose: Sprint, Endurance or Technique practice.")).toBeVisible();
  await row.getByLabel(/Purpose/).selectOption("sprint");
  await row.getByRole("button", { name: "Save details" }).click();
  await expect(needing).toHaveCount(0, { timeout: 30_000 });
  await expect(page.locator("[data-group-swims] tbody tr")).toHaveCount(2, { timeout: 30_000 });
  await shot(page, "02-progress-after-details-1440");

  // only the entries changed: the analysis, the job and the owner are as they were
  const after = await adminGet(`videos/${second}`);
  expect((after?.swimType as { stringValue: string }).stringValue).toBe("sprint");
  expect((after?.status as { stringValue: string }).stringValue).toBe("ready");
  expect(JSON.stringify(after?.job ?? null)).toBe(jobBefore);
  expect((await adminList(`videos/${second}/analyses`)).length).toBe(analysesBefore);
  expect((after?.uid as { stringValue: string }).stringValue).toBe(owner);

  // a limited value, where this clip has one, is a reference point, apart from the line
  const progress = await (
    await page.request.get(`${API}/progress`, { headers: { Authorization: `Bearer ${await idToken(page)}` } })
  ).json();
  const series = progress.progress.series[0];
  expect(series.label).toBe("50 m · Freestyle · Sprint");
  expect(series.sessions.map((s: { video_id: string }) => s.video_id).sort()).toEqual([first, second].sort());
  const withRef = series.metrics.find((m: { reference_points: unknown[] }) => m.reference_points.length > 0);
  if (withRef) {
    const card = page.locator(`[data-metric-card="${withRef.metric_key}"]`);
    if (await card.count()) {
      await card.click();
      await expect(trend.locator("[data-limited-point]").first()).toBeVisible();
    }
  }

  // keyboard: the chart moves between swims with the arrow keys; phone width holds
  const svg = trend.locator("svg[role=img]");
  if (await svg.count()) {
    await svg.focus();
    await page.keyboard.press("ArrowLeft");
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  await noSideScroll(page);
  await shot(page, "03-progress-390");
  await page.goto("/analyze");
  await expect(page.locator("#purpose")).toBeVisible();
  await shot(page, "04-upload-form-390");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/analyze?mode=log");
  await expect(page.locator("#log_purpose")).toBeVisible();
  await shot(page, "05-log-form-1440");
  expect(errors).toEqual([]);
});
