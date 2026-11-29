// Temporary review pictures of the Progress page's interactive states. Runs only when
// PROGRESS_SHOTS is set; SHOT_ACCOUNT is a seeded emulator account ({ email, password }).
// The "one" pictures trim the real /progress answer to its first analysis in the browser,
// to look at the single-analysis layout: a view of real data, not a fixture.
import { readFileSync } from "node:fs";
import path from "node:path";

import { test } from "@playwright/test";

import { REPO, signIn } from "./helpers";

const OUT = path.join(REPO, "docs/private/ui_review/shots");
test.skip(!process.env.PROGRESS_SHOTS, "only on request");
test.setTimeout(240_000);

test("progress states", async ({ page }) => {
  const stored = JSON.parse(readFileSync(process.env.SHOT_ACCOUNT!, "utf8"));
  await signIn(page, { email: stored.email, password: stored.password, name: "" });
  const shot = (name: string, full = false) =>
    page.screenshot({
      path: path.join(OUT, `progress-prog-${name}.png`),
      fullPage: full,
      // a full-page capture restarts CSS animations; show them finished instead
      animations: full ? "disabled" : "allow",
    });

  for (const width of [1440, 1280, 768, 390]) {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await page.goto("/progress");
    await page.waitForTimeout(2500);
    await shot(`full-${width}`, true);
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/progress");
  await page.waitForTimeout(2500);
  const chart = page.locator("svg[role=img][tabindex]");
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + 80);
  await page.waitForTimeout(400);
  await shot("hover-1280");
  await page.mouse.click(box.x + box.width * 0.2, box.y + 80);
  await page.getByRole("radio", { name: "Body line" }).click();
  await page.waitForTimeout(2500);
  await shot("bodyline-1280");
  await page.getByRole("radio", { name: /53\/min/ }).click();
  await page.waitForTimeout(1200);
  await shot("group2-1280", true);
  await page.getByRole("button", { name: /kari_underwater/ }).hover();
  await page.waitForTimeout(300);
  await shot("coverage-hover-1280");

  await page.locator("html").evaluate((el) => el.classList.add("dark"));
  await page.waitForTimeout(300);
  await shot("dark-1280", true);
  await page.locator("html").evaluate((el) => el.classList.remove("dark"));

  await page.route("**/progress", async (route) => {
    if (route.request().resourceType() === "document") return route.continue();
    const res = await route.fetch();
    const body = await res.json();
    const first = body.progress.series[0];
    const id = first.sessions[0].video_id;
    first.sessions = first.sessions.slice(0, 1);
    for (const m of first.metrics) {
      m.points = m.points.filter((p: { video_id: string }) => p.video_id === id);
      m.overall = null;
    }
    first.metrics = first.metrics.filter((m: { points: unknown[] }) => m.points.length);
    body.progress.series = [first];
    body.progress.not_in_any_series = [];
    body.progress.repeated_limitations = [];
    body.progress.videos = body.progress.analyzed = 1;
    body.history = body.history.filter((h: { video_id: string }) => h.video_id === id);
    body.latest_video_id = id;
    body.followups = [];
    await route.fulfill({ response: res, json: body });
  });
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/progress");
    await page.waitForTimeout(2500);
    await shot(`one-${width}`, true);
  }
});
