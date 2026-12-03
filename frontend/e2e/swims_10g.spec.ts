// Phase 10G in a real browser against the emulators: adding a swim with or without a video,
// the mixed History, the swim record page and Progress by comparable swims. A fresh account;
// the video is the public test clip with pose data saved earlier (a DEVELOPMENT FIXTURE, not
// inference). Runs only when asked for; screenshots and the account file are private:
//
//   SWIMS_10G=1 E2E_PORT=3217 npx playwright test e2e/swims_10g.spec.ts
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { adminOwned, HAS_FIXTURE, idToken, newSwimmer, onboard, PUBLIC_CLIP, REPO, signUp } from "./helpers";

test.skip(process.env.SWIMS_10G !== "1", "10G swims review not requested");
test.setTimeout(600_000);
test.use({ actionTimeout: 20_000 });

const OUT = path.join(REPO, "docs/private/ui_review/swims-10g");
const API = `http://localhost:${process.env.API_PORT ?? 8000}`;

async function shot(page: Page, name: string) {
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), animations: "disabled" });
}
async function noSideScroll(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra).toBeLessThanOrEqual(1);
}

async function logSwim(
  page: Page,
  s: { distance?: string; custom?: string; time: string; date?: string; purpose?: string; strokes?: string },
) {
  await page.goto("/analyze?mode=log");
  const form = page.locator("[data-log-form]");
  await expect(form).toBeVisible({ timeout: 60_000 });
  if (s.custom) {
    await form.getByRole("radio", { name: "Other" }).click();
    await form.getByLabel("Swim distance in meters").fill(s.custom);
  } else await form.getByRole("radio", { name: s.distance ?? "50 m", exact: true }).click();
  await form.locator("#swim_time").fill(s.time);
  // Phase 10J: the purpose is chosen every time, next to the distance and time
  await form.locator("#log_purpose").selectOption(s.purpose ?? "endurance");
  if (s.date || s.strokes) {
    await form.locator("[data-more-details] > summary").click();
    if (s.date) await form.locator("#log_date").fill(s.date);
    if (s.strokes) await form.locator("#stroke_count").fill(s.strokes);
  }
  await form.getByRole("button", { name: "Save swim" }).click();
  const saved = page.locator("[data-swim-saved]");
  await expect(saved).toBeVisible({ timeout: 30_000 });
  return saved;
}

test("Phase 10G: add a swim with or without a video, History and Progress", async ({ page }) => {
  test.skip(!HAS_FIXTURE, "the public test clip or its saved pose data is not on this machine");
  mkdirSync(OUT, { recursive: true });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  const swimmer = newSwimmer();
  await signUp(page, swimmer);
  await onboard(page);
  // the local preview account for the owner (emulator only; private, ignored by git)
  writeFileSync(
    path.join(REPO, "docs/private/LOCAL_PREVIEW_10G.json"),
    JSON.stringify({ email: swimmer.email, password: swimmer.password }, null, 2),
  );
  const token = await idToken(page);
  const owner = JSON.parse(Buffer.from(token.split(".")[1], "base64").toString()).user_id;

  // ---------- Add a swim: two tabs, one form at a time ----------
  await page.goto("/analyze");
  await expect(page.getByRole("heading", { name: "Add a swim" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add a swim" }).first()).toBeVisible(); // nav
  await expect(page.locator('input[type="file"]')).toHaveCount(1);
  await expect(page.locator("[data-log-form]")).toHaveCount(0);
  await shot(page, "01-add-analyze-video-1440");
  await page.getByRole("radio", { name: "Log swim" }).click();
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await expect(page.locator("[data-log-form]")).toBeVisible();
  // distance and time are required, and a time that can't be read is refused
  await page.getByRole("button", { name: "Save swim" }).click();
  await expect(page.getByText("Enter both the distance and the time.")).toBeVisible();
  await page.locator("#swim_time").fill("abc");
  await page.getByRole("button", { name: "Save swim" }).click();
  await expect(page.getByText("Enter the time like 48.20 or 1:05.20.")).toBeVisible();
  await page.locator("#swim_time").fill("5.00");
  await page.getByRole("button", { name: "Save swim" }).click();
  await expect(page.getByText(/doesn't fit that distance/)).toBeVisible();
  // Phase 10J: no purpose chosen, nothing saved; the placeholder is not a choice
  await expect(page.locator("#log_purpose")).toHaveValue("");
  await expect(page.locator("#log_purpose option", { hasText: "Not specified" })).toHaveCount(0);
  await page.locator("#swim_time").fill("48.20");
  await page.getByRole("button", { name: "Save swim" }).click();
  await expect(page.getByText("Choose a purpose: Sprint, Endurance or Technique practice.")).toBeVisible();
  expect(await adminOwned("swim_logs", owner)).toHaveLength(0);
  await page.locator("#swim_time").fill("");
  await shot(page, "02-add-log-swim-1440");

  // ---------- a swim logged without a video ----------
  const saved = await logSwim(page, { time: "48.20", date: "2026-11-20" });
  await expect(saved).toContainText("50 m · 48.20 s");
  await expect(saved.locator("[data-saved-pace]")).toHaveText("Pace 1:36.4 / 100m");
  await shot(page, "03-saved-manual-record-1440");
  // one document, and no video, file, job or analysis of any kind
  expect(await adminOwned("swim_logs", owner)).toHaveLength(1);
  expect(await adminOwned("videos", owner)).toHaveLength(0);
  const firstLogId = (await saved.getByRole("link", { name: "View the record" }).getAttribute("href"))!.split("/").pop()!;
  // nobody else can read it, not even through the database directly
  const anon = await page.request.get(
    `http://127.0.0.1:8080/v1/projects/demo-aquatrack/databases/(default)/documents/swim_logs/${firstLogId}`,
  );
  expect(anon.status()).toBe(403);
  expect((await page.request.get(`${API}/swims/${firstLogId}`)).status()).toBe(401);

  await logSwim(page, { time: "47.60", date: "2026-11-25", strokes: "44" });
  await logSwim(page, { time: "40.10", date: "2026-11-26", purpose: "sprint" });
  await logSwim(page, { distance: "400 m", time: "7:05.00", date: "2026-11-27", purpose: "endurance" });
  await logSwim(page, { custom: "150", time: "2:30.00", date: "2026-11-21" });

  // ---------- a video: the swim's distance and time are required, the clip length is not it ----------
  await page.goto("/analyze");
  await page.locator('input[type="file"]').setInputFiles(PUBLIC_CLIP);
  await expect(page.locator("video")).toBeVisible();
  await page.getByRole("button", { name: "Upload and analyze" }).click();
  await expect(page.getByText("Enter both the distance and the time.")).toBeVisible();
  expect(await adminOwned("videos", owner)).toHaveLength(0); // nothing was sent
  await page.locator("#swim_time").fill("47.00");
  // Phase 10J: the upload needs a purpose too, chosen by the swimmer
  await expect(page.locator("#purpose")).toHaveValue("");
  await page.getByRole("button", { name: "Upload and analyze" }).click();
  await expect(page.getByText("Choose a purpose: Sprint, Endurance or Technique practice.")).toBeVisible();
  expect(await adminOwned("videos", owner)).toHaveLength(0);
  await page.locator("#purpose").selectOption("endurance");
  await page.locator("[data-more-details] > summary").click();
  await page.locator("#session_date").fill("2026-11-28");
  await page.getByRole("button", { name: "Upload and analyze" }).click();
  await expect(page.getByRole("heading", { name: "Video uploaded" })).toBeVisible({ timeout: 90_000 });
  const [video] = await adminOwned("videos", owner);
  const f = video.fields as Record<string, { integerValue?: string; doubleValue?: number }>;
  expect(Number(f.swimDistanceM.integerValue ?? f.swimDistanceM.doubleValue)).toBe(50);
  expect(Number(f.swimTimeS.doubleValue ?? f.swimTimeS.integerValue)).toBe(47);
  expect(Number(f.durationSeconds?.doubleValue ?? f.durationSeconds?.integerValue ?? 0)).not.toBe(47);
  expect((video.fields as Record<string, { stringValue?: string }>).swimType.stringValue).toBe("endurance");
  // the existing analysis still runs and shows its result and session details
  await page.getByRole("link", { name: /See the analysis|Open your video/ }).click();
  await expect(page.getByRole("heading", { name: "No clear technique issue in this clip" })).toBeVisible({
    timeout: 120_000,
  });
  await page.getByText("Measurements & evidence").click();
  await page.locator("summary", { hasText: "Session details" }).click();
  await expect(page.getByText("1:34.0 / 100m")).toBeVisible();

  // ---------- History: both kinds, by the day of the swim ----------
  await page.goto("/history");
  const logs = page.locator("[data-swim-log]");
  await expect(logs).toHaveCount(5, { timeout: 30_000 });
  await expect(page.getByText("Swim Record · No Video").first()).toBeVisible();
  await expect(page.locator('a[href^="/history/"]:not([data-swim-log])').filter({ hasText: "front_crawl" })).toHaveCount(1);
  await shot(page, "04-history-mixed-1440");
  // the filter tells them apart; Compare two never offers a swim without a video
  await page.getByRole("radio", { name: "No video" }).click();
  await expect(logs).toHaveCount(5);
  await expect(page.getByText("front_crawl_underwater.webm")).toHaveCount(0);
  await page.getByRole("radio", { name: "All", exact: true }).click();

  // the record page: the swim, no video player, no coaching
  await page.locator(`[data-swim-log="${firstLogId}"]`).click();
  const record = page.locator("[data-swim-record]");
  await expect(record).toContainText("1:36.4");
  await expect(record).toContainText("48.20 s");
  await expect(record).toContainText("50 m");
  await expect(page.locator("video")).toHaveCount(0);
  await expect(page.getByText(/Recommendation|AI coach|Try this/)).toHaveCount(0);
  await page.reload(); // still there after a refresh
  await expect(record).toContainText("1:36.4");
  await shot(page, "05-manual-record-detail-1440");
  // edit, then delete a different one
  await page.getByRole("button", { name: "Edit" }).click();
  await page.locator("#e_notes").fill("Felt smooth");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(record).toContainText("Felt smooth");
  await page.goto("/history");
  await page.locator("[data-swim-log]").filter({ hasText: "150 m" }).click();
  await page.getByRole("button", { name: "Delete…" }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await expect(page).toHaveURL(/\/history$/);
  await expect(page.locator("[data-swim-log]")).toHaveCount(4);

  // ---------- Progress (Phase 10K): one group section, pace among its measurements ----------
  await page.goto("/progress");
  const trend = page.locator("[data-trend-chart]");
  await expect(trend).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("[data-performance]")).toHaveCount(0); // no separate pace panel
  await expect(page.locator("[data-group-label]")).toHaveText("50 m · Freestyle · Endurance");
  await expect(page.locator("[data-group-counts]")).toContainText("3 swims · 1 with video · 1 analysed");
  // pace leads, from the times entered: first to latest in the same words as before
  await expect(page.locator('[data-metric-card="pace"]')).toHaveAttribute("data-active", "true");
  await expect(page.locator('[data-metric-card="pace"]')).toContainText("1:34.0");
  await expect(trend).toContainText("2.4 s faster per 100 m than your first");
  await expect(page.locator('[data-group-swims] tbody tr[data-row-source="log"]')).toHaveCount(2);
  await expect(page.locator('[data-group-swims] tbody tr[data-row-source="video"]')).toHaveCount(1);
  await shot(page, "06-progress-manual-and-video-1440");
  const options = page.getByRole("radiogroup", { name: "Group" }).getByRole("radio");
  await expect(options).toHaveCount(3); // 50 m endurance, 50 m sprint, 400 m endurance: never merged
  await options.filter({ hasText: "Sprint" }).click();
  await expect(page.locator("[data-group-label]")).toContainText("Sprint");
  await expect(page.locator("[data-group-counts]")).toContainText("1 swim · 0 with video · 0 analysed");
  // one swim is one point on the same chart, never a line or a change
  await expect(trend.locator("svg circle")).toHaveCount(1);
  await expect(trend).toContainText("Measured once");
  await expect(page.locator('[data-indicator-missing="Technique"]')).toContainText("No analysed video in this group yet");
  await expect(trend.getByRole("link", { name: "Open record" })).toBeVisible();
  await expect(trend.getByRole("link", { name: "Compare with the swim before" })).toHaveCount(0);
  await shot(page, "09-progress-pace-only-1440");
  await page.getByRole("radiogroup", { name: "Group" }).getByRole("radio").filter({ hasText: "50 m · Freestyle · Endurance" }).click();
  await page.locator('[data-metric-card="distance_per_stroke"]').click();
  await page.locator('[data-group-swims] tbody tr[data-row-source="log"]').nth(0).click(); // the latest log: 47.60 with 44 strokes
  await expect(page.getByRole("status", { name: "Selected swim" })).toContainText("1.14"); // 50 / 44
  await shot(page, "10-progress-more-metrics-1440");

  // the API: pace for every swim, no rhythm for a swim without a video, nothing made up
  const api = await page.request.get(`${API}/performance`, { headers: { Authorization: `Bearer ${await idToken(page)}` } });
  const body = await api.json();
  expect(body.grouping).toBe("distance-stroke-purpose");
  expect(body.incomplete).toEqual([]);
  const groups = body.groups as { label: string; records: { source: string; rhythm: number | null; distance_per_stroke: number | null; pace: number }[] }[];
  for (const g of groups)
    for (const r of g.records) {
      if (r.source === "log") expect(r.rhythm).toBeNull();
      expect(r.pace).toBeGreaterThan(0);
    }
  const main = groups.find((g) => g.label === "50 m · Freestyle · Endurance")!;
  expect(main.records.map((r) => r.pace)).toEqual([96.4, 95.2, 94]);
  expect(main.records.filter((r) => r.distance_per_stroke !== null)).toHaveLength(1);

  // ---------- phone width ----------
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [url, name, sel] of [
    ["/analyze", "01-add-analyze-video-390", "h1"],
    ["/analyze?mode=log", "02-add-log-swim-390", "[data-log-form]"],
    ["/history", "04-history-mixed-390", "[data-swim-log]"],
    [`/history/swim/${firstLogId}`, "05-manual-record-detail-390", "[data-swim-record]"],
    ["/progress", "06-progress-manual-and-video-390", "[data-trend-chart]"],
  ] as const) {
    await page.goto(url);
    await expect(page.locator(sel).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(800);
    await noSideScroll(page);
    await shot(page, name);
  }
  await noSideScroll(page);
  expect(errors).toEqual([]);
});
