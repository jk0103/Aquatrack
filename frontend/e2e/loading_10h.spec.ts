// Phase 10H on the emulator: how a result loads, on a result stored before filmstrip copies
// existed (frames 1.7 and earlier) and on one stored with them (frames 1.8). Both are the real
// 9Z result seeded into the emulator (private, not in git); nothing here calls a model.
//
//   REVIEW_10H_OLD=/path/to/account.json REVIEW_10H_NEW=/path/to/account.json \
//     E2E_PORT=3217 npx playwright test e2e/loading_10h.spec.ts
//
// account.json: { email, password, cases: { pose, ... } } (the "pose" case is opened).
import { existsSync, readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { idToken, newSwimmer, signUp } from "./helpers";

const OLD = process.env.REVIEW_10H_OLD ?? "";
const NEW = process.env.REVIEW_10H_NEW ?? "";
test.skip(!existsSync(OLD) || !existsSync(NEW), "10H loading review not requested");
test.setTimeout(240_000);

const read = (f: string) => (existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { cases: {} });
const STORAGE = "http://127.0.0.1:9199/v0/b/demo-aquatrack.appspot.com/o/";

// Records, from the page's first script, when the stage's picture loaded and every video
// element and video request, so the order can be checked afterwards.
const WATCH = `
  window.__aq = { videos: [], media: [] };
  const seen = new WeakSet();
  // the picture's moment from the DOM change itself (a frame callback can come a little late)
  new MutationObserver(() => {
    if (window.__aq.picture === undefined && document.querySelector('[data-stage] svg[data-picture="loaded"]'))
      window.__aq.picture = performance.now();
  }).observe(document, { subtree: true, attributes: true, attributeFilter: ['data-picture'], childList: true });
  const tick = () => {
    for (const v of document.querySelectorAll('video')) {
      if (seen.has(v)) continue;
      seen.add(v);
      window.__aq.videos.push({ at: performance.now(), preload: v.getAttribute('preload'), inStage: !!v.closest('[data-stage]') });
    }
    if (performance.now() < 30000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) if (e.initiatorType === 'video') window.__aq.media.push(e.startTime);
  }).observe({ type: 'resource', buffered: true });
`;

async function login(page: Page, account: { email: string; password: string }) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(account.email);
  await page.getByLabel("Password", { exact: true }).fill(account.password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/localhost:\d+\/$/);
}

const stage = (page: Page) => page.locator('section[aria-label="Your swim"]');
const frameSvg = (page: Page) => stage(page).locator('svg[role="img"][aria-label^="Frame at"]');

async function open(page: Page, video: string) {
  const fetched: string[] = [];
  // Downloads only (status 200). The emulator sends no Cache-Control, so the browser may check
  // a picture it already has again (304, no body); that is not a second download.
  page.on("response", (r) => {
    const u = r.url();
    if (u.includes("alt=media") && u.includes("%2Fframes%2F") && r.status() === 200)
      fetched.push(decodeURIComponent(u.split("/o/")[1].split("?")[0]));
  });
  await page.addInitScript(WATCH);
  await page.goto(`/history/${video}`);
  await expect(frameSvg(page)).toHaveAttribute("data-picture", "loaded", { timeout: 60_000 });
  await expect(stage(page).locator('[data-thumb="loaded"]').first()).toBeVisible();
  await expect.poll(() => stage(page).locator('[data-thumb="loading"]').count(), { timeout: 30_000 }).toBe(0);
  await page.waitForTimeout(2500);
  return fetched;
}

async function checkVideoWaited(page: Page) {
  const w = (await page.evaluate(() => (window as unknown as { __aq: unknown }).__aq)) as {
    picture: number;
    videos: { at: number; preload: string; inStage: boolean }[];
    media: number[];
  };
  expect(w.picture).toBeGreaterThan(0);
  // no video was put on the stage while the frames were read, and the player under the card
  // asked for nothing before the first picture was in
  expect(w.videos.filter((v) => v.inStage)).toEqual([]);
  for (const v of w.videos) if (v.at < w.picture) expect(v.preload).toBe("none");
  // the player's preload changes in the same commit that marks the picture loaded; the
  // observer hears of that commit a moment later, hence the small allowance
  for (const t of w.media) expect(t).toBeGreaterThanOrEqual(w.picture - 25);
  // and it is allowed to load after it (the poster frame, the length)
  await expect(page.locator("main video").first()).toHaveAttribute("preload", "metadata");
}

async function checkPlayFrom(page: Page) {
  const button = page.getByRole("button", { name: /Play your video from .*, the selected frame/ });
  const label = (await button.getAttribute("aria-label")) ?? "";
  const [m, s] = (label.match(/from (\d+):(\d+(?:\.\d+)?)/) ?? ["", "0", "0"]).slice(1).map(Number);
  await button.click();
  const player = page.locator("main video").first();
  await expect.poll(() => player.evaluate((v: HTMLVideoElement) => !v.paused && v.readyState >= 2), { timeout: 30_000 }).toBe(true);
  const at = await player.evaluate((v: HTMLVideoElement) => v.currentTime);
  expect(at).toBeGreaterThanOrEqual(m * 60 + s - 0.1);
  expect(at).toBeLessThan(m * 60 + s + 3);
  await player.evaluate((v: HTMLVideoElement) => v.pause());
}

async function checkNavigation(page: Page) {
  const first = await stage(page).locator("[data-stage-area]").first().textContent();
  await page.getByRole("button", { name: "Next finding" }).click();
  await expect(stage(page).locator("[data-stage-area]").first()).not.toHaveText(first ?? "");
  await expect(frameSvg(page)).toHaveAttribute("data-picture", "loaded", { timeout: 30_000 });
  await expect.poll(() => stage(page).locator('[data-thumb="loading"]').count(), { timeout: 30_000 }).toBe(0);
  await page.getByRole("button", { name: "Previous finding" }).click();
  await expect(stage(page).locator("[data-stage-area]").first()).toHaveText(first ?? "");
}

test("10H: a result stored before filmstrip copies loads as before, the video waits", async ({ page }) => {
  const account = read(OLD);
  await login(page, account);
  const fetched = await open(page, account.cases.pose);
  // the filmstrip shows the stored pictures themselves, once each
  const sizes = await stage(page).locator("[data-thumb] img").evaluateAll((xs) => xs.map((i) => (i as HTMLImageElement).naturalWidth));
  expect(sizes.length).toBeGreaterThan(1);
  for (const w of sizes) expect(w).toBeGreaterThan(256);
  expect(fetched.filter((p) => p.endsWith(".thumb.jpg"))).toEqual([]);
  expect(new Set(fetched).size).toBe(fetched.length);
  await checkVideoWaited(page);
  await checkPlayFrom(page);
  await checkNavigation(page);
});

test("10H: a result with filmstrip copies shows them, keeps the full picture on the stage", async ({ page, browser }) => {
  const account = read(NEW);
  await login(page, account);
  const fetched = await open(page, account.cases.pose);
  const sizes = await stage(page).locator("[data-thumb] img").evaluateAll((xs) => xs.map((i) => (i as HTMLImageElement).naturalWidth));
  expect(sizes.length).toBeGreaterThan(1);
  for (const w of sizes) expect(w).toBe(256);
  const href = (await frameSvg(page).locator("image").getAttribute("href")) ?? "";
  expect(decodeURIComponent(href)).not.toContain(".thumb.jpg"); // the stage keeps the picture
  const full = fetched.filter((p) => !p.endsWith(".thumb.jpg"));
  const small = fetched.filter((p) => p.endsWith(".thumb.jpg"));
  expect(small.length).toBe(sizes.length);
  // the open frame and at most its two neighbours (fetched ahead), not every frame
  expect(full.length).toBeGreaterThanOrEqual(1);
  expect(full.length, full.map((p) => p.split("/").pop()).join(" ")).toBeLessThanOrEqual(3);
  expect(new Set(fetched).size).toBe(fetched.length);
  await checkVideoWaited(page);

  // the next frame was fetched ahead: choosing it shows its picture without a new download
  const before = fetched.length;
  await stage(page).getByRole("button", { name: /^Frame at / }).nth(1).click();
  await expect(frameSvg(page)).toHaveAttribute("data-picture", "loaded", { timeout: 30_000 });
  await page.waitForTimeout(800);
  const after = fetched.slice(before).filter((p) => !p.endsWith(".thumb.jpg"));
  expect(after.length).toBeLessThanOrEqual(1); // only the next neighbour along, if any
  await checkPlayFrom(page);
  await checkNavigation(page);

  // phone width: the strip and stage fit, nothing scrolls sideways
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
  await expect(stage(page).locator('[data-thumb="loaded"]').first()).toBeVisible();

  // the small copies are as private as the pictures: the owner can read one, nobody else
  const path = small[0];
  const owner = await idToken(page);
  const get = (token: string) =>
    fetch(`${STORAGE}${encodeURIComponent(path)}?alt=media`, { headers: { Authorization: `Firebase ${token}` } });
  expect((await get(owner)).status).toBe(200);
  const other = await browser.newPage();
  await signUp(other, newSwimmer());
  expect((await get(await idToken(other))).status).toBe(403);
  expect((await fetch(`${STORAGE}${encodeURIComponent(path)}?alt=media`)).status).toBe(403);
  await other.close();
});
