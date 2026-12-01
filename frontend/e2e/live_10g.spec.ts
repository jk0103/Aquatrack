// Phase 10G on the DEPLOYED site: swims logged without a video, History, the record page and
// Progress, with a QA account, and a second QA account that must not reach the first one's
// records. Every record written here is a clearly marked test record ("QA 10G test" in its
// notes). No video is uploaded and no analysis or model call is started by this spec.
//
//   DEPLOYED=https://… LIVE_EMAIL=… LIVE_PASSWORD=… OTHER_EMAIL=… OTHER_PASSWORD=… \
//     npx playwright test e2e/live_10g.spec.ts
//
// Output (screenshots, what was read back): docs/private/validation/live_10g/ (ignored).
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Browser, type Page } from "@playwright/test";

import { REPO } from "./helpers";

const BASE = (process.env.DEPLOYED ?? "").replace(/\/$/, "");
const EMAIL = process.env.LIVE_EMAIL ?? "";
const PASSWORD = process.env.LIVE_PASSWORD ?? "";
const OTHER_EMAIL = process.env.OTHER_EMAIL ?? "";
const OTHER_PASSWORD = process.env.OTHER_PASSWORD ?? "";
const OUT = path.join(REPO, "docs/private/validation/live_10g");
const API = "https://aquatrack-api.vercel.app";
const DOCS = "https://firestore.googleapis.com/v1/projects/aquaproject-ac6ab/databases/(default)/documents";

test.skip(!BASE || !EMAIL || !OTHER_EMAIL, "no live 10G check asked for");
test.describe.configure({ retries: 0 });
test.setTimeout(15 * 60_000);
test.use({ actionTimeout: 30_000 });

async function signIn(page: Page, email: string, password: string) {
  await page.goto(`${BASE}/login`);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await page.waitForURL(`${BASE}/`, { timeout: 30_000 });
}

async function token(page: Page): Promise<string> {
  return page.evaluate(
    () =>
      new Promise<string>((resolve, reject) => {
        const open = indexedDB.open("firebaseLocalStorageDb");
        open.onerror = () => reject(new Error("no auth store"));
        open.onsuccess = () => {
          const all = open.result.transaction("firebaseLocalStorage").objectStore("firebaseLocalStorage").getAll();
          all.onsuccess = () => resolve(all.result[0]?.value?.stsTokenManager?.accessToken ?? "");
        };
      }),
  );
}

async function shot(page: Page, name: string) {
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, `${name}.png`), animations: "disabled" });
}

async function noSideScroll(page: Page) {
  const extra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(extra).toBeLessThanOrEqual(1);
}

async function logSwim(
  page: Page,
  s: { distance?: string; time: string; purpose?: string; strokes?: string; note: string },
): Promise<string> {
  await page.goto(`${BASE}/analyze?mode=log`);
  const form = page.locator("[data-log-form]");
  await expect(form).toBeVisible({ timeout: 60_000 });
  await form.getByRole("radio", { name: s.distance ?? "50 m", exact: true }).click();
  await form.locator("#swim_time").fill(s.time);
  await form.locator("[data-more-details] > summary").click();
  if (s.purpose) await form.locator("#log_purpose").selectOption(s.purpose);
  if (s.strokes) await form.locator("#stroke_count").fill(s.strokes);
  await form.locator("#log_notes").fill(s.note);
  await form.getByRole("button", { name: "Save swim" }).click();
  const saved = page.locator("[data-swim-saved]");
  await expect(saved).toBeVisible({ timeout: 30_000 });
  return (await saved.getByRole("link", { name: "View the record" }).getAttribute("href"))!.split("/").pop()!;
}

async function videoCount(page: Page, tok: string, uid: string): Promise<number> {
  const res = await page.request.post(`${DOCS}:runQuery`, {
    headers: { Authorization: `Bearer ${tok}` },
    data: {
      structuredQuery: {
        from: [{ collectionId: "videos" }],
        where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: uid } } },
      },
    },
  });
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as { document?: unknown }[]).filter((r) => r.document).length;
}

async function otherPage(browser: Browser): Promise<Page> {
  const ctx = await browser.newContext();
  const p = await ctx.newPage();
  await signIn(p, OTHER_EMAIL, OTHER_PASSWORD);
  return p;
}

test("logged swims, History, Progress and privacy on the deployed site", async ({ page, browser }) => {
  mkdirSync(OUT, { recursive: true });
  const record: Record<string, unknown> = { at: new Date().toISOString(), base: BASE };
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page, EMAIL, PASSWORD);
  const tok = await token(page);
  const uid = JSON.parse(Buffer.from(tok.split(".")[1], "base64").toString()).user_id as string;
  const videosBefore = await videoCount(page, tok, uid);
  record.videosBefore = videosBefore;

  // ---------- Add a swim: both tabs, required fields, then one 50 m / 48.20 s swim ----------
  await page.goto(`${BASE}/analyze`);
  await expect(page.getByRole("heading", { name: "Add a swim" })).toBeVisible({ timeout: 60_000 });
  await shot(page, "01-add-analyze-video-1440");
  await page.getByRole("radio", { name: "Log swim" }).click();
  await page.getByRole("button", { name: "Save swim" }).click();
  await expect(page.getByText("Enter both the distance and the time.")).toBeVisible();
  await shot(page, "02-add-log-swim-1440");

  const main = await logSwim(page, { time: "48.20", note: "QA 10G test record" });
  await expect(page.locator("[data-saved-pace]")).toHaveText("Pace 1:36.4 / 100m");
  await shot(page, "03-saved-manual-record-1440");
  record.mainLog = main;

  // the backend refuses an impossible swim even if a client skips the form's check
  const bad = await page.request.post(`${API}/swims`, {
    headers: { Authorization: `Bearer ${tok}` },
    data: { distance_m: 50, time: "5.00" },
  });
  expect(bad.status()).toBe(422);

  // ---------- History and the record page ----------
  await page.goto(`${BASE}/history`);
  const card = page.locator(`[data-swim-log="${main}"]`);
  await expect(card).toBeVisible({ timeout: 60_000 });
  await expect(card).toContainText("Swim Record · No Video");
  await expect(card).toContainText("1:36.4");
  await shot(page, "04-history-mixed-1440");
  await card.click();
  const rec = page.locator("[data-swim-record]");
  await expect(rec).toContainText("48.20 s");
  await expect(rec).toContainText("1:36.4");
  await expect(page.locator("main video")).toHaveCount(0);
  await expect(page.getByText(/Try this|Recommendation|AI coach/)).toHaveCount(0);
  await page.getByRole("button", { name: "Edit" }).click();
  await page.locator("#e_notes").fill("QA 10G test record (edited)");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(rec).toContainText("QA 10G test record (edited)");
  await page.reload();
  await expect(rec).toContainText("QA 10G test record (edited)");
  await shot(page, "05-manual-record-detail-1440");

  // ---------- more swims: one comparable, one sprint, one 400 m to delete ----------
  const second = await logSwim(page, { time: "47.60", strokes: "44", note: "QA 10G test record" });
  const sprint = await logSwim(page, { time: "40.10", purpose: "sprint", note: "QA 10G test record" });
  const temp = await logSwim(page, { distance: "400 m", time: "7:05.00", purpose: "endurance", note: "QA 10G test record (to delete)" });
  record.logs = { main, second, sprint, temp };

  // ---------- Progress ----------
  await page.goto(`${BASE}/progress`);
  const perf = page.locator("[data-performance]");
  await expect(perf).toBeVisible({ timeout: 60_000 });
  const perfRes = await page.request.get(`${API}/performance`, { headers: { Authorization: `Bearer ${tok}` } });
  const groups = (await perfRes.json()).groups as {
    label: string;
    records: { id: string; source: string; pace: number; rhythm: number | null; distance_per_stroke: number | null }[];
  }[];
  record.groups = groups.map((g) => ({ label: g.label, records: g.records.map((r) => [r.source, r.pace, r.rhythm, r.distance_per_stroke]) }));
  const fifty = groups.find((g) => g.records.some((r) => r.id === main))!;
  expect(fifty.records.map((r) => r.id)).toEqual(expect.arrayContaining([main, second]));
  expect(fifty.records.some((r) => r.id === sprint)).toBeFalsy(); // a sprint is its own line
  for (const g of groups) for (const r of g.records) if (r.source === "log") expect(r.rhythm).toBeNull();
  expect(fifty.records.find((r) => r.id === main)!.distance_per_stroke).toBeNull(); // no count given
  expect(fifty.records.find((r) => r.id === second)!.distance_per_stroke).toBe(1.14);
  await shot(page, "06-progress-1440");
  if (await perf.locator("[data-change]").count()) {
    await shot(page, "07-progress-selector-closed-1440");
    await perf.locator("[data-change]").click();
    const labels = await perf.locator("#perf-groups [role=radio]").allInnerTexts();
    record.selector = labels;
    await shot(page, "08-progress-selector-open-1440");
    await perf.locator("#perf-groups [role=radio]").filter({ hasText: "Sprint" }).first().click();
    await expect(perf.locator("[data-context]")).toContainText("Sprint");
    await expect(perf.locator("[data-metric-tabs]")).toHaveCount(0);
    await shot(page, "09-progress-pace-only-1440");
  }

  // ---------- nothing was uploaded, queued or analysed by logging ----------
  expect(await videoCount(page, tok, uid)).toBe(videosBefore);

  // ---------- another account cannot read, change or delete it ----------
  const other = await otherPage(browser);
  const otherTok = await token(other);
  const h = { Authorization: `Bearer ${otherTok}` };
  record.otherAccess = {
    get: (await other.request.get(`${API}/swims/${main}`, { headers: h })).status(),
    put: (await other.request.put(`${API}/swims/${main}`, { headers: h, data: { distance_m: 50, time: "30.00" } })).status(),
    del: (await other.request.delete(`${API}/swims/${main}`, { headers: h })).status(),
    firestore: (await other.request.get(`${DOCS}/swim_logs/${main}`, { headers: h })).status(),
    firestoreWrite: (await other.request.patch(`${DOCS}/swim_logs/${main}`, { headers: h, data: { fields: {} } })).status(),
    ownerFirestoreWrite: (await page.request.patch(`${DOCS}/swim_logs/${main}`, { headers: { Authorization: `Bearer ${tok}` }, data: { fields: {} } })).status(),
    listHasIt: JSON.stringify(await (await other.request.get(`${API}/swims`, { headers: h })).json()).includes(main),
  };
  expect(record.otherAccess).toEqual({
    get: 404,
    put: 404,
    del: 404,
    firestore: 403,
    firestoreWrite: 403,
    ownerFirestoreWrite: 403,
    listHasIt: false,
  });
  await other.close();

  // ---------- delete one and see it gone from History and Progress ----------
  await page.goto(`${BASE}/history/swim/${temp}`);
  await page.getByRole("button", { name: "Delete…" }).click();
  await page.getByRole("button", { name: "Yes, delete" }).click();
  await page.waitForURL(`${BASE}/history`);
  await expect(page.locator(`[data-swim-log="${temp}"]`)).toHaveCount(0);
  const after = await (await page.request.get(`${API}/performance`, { headers: { Authorization: `Bearer ${tok}` } })).json();
  expect(JSON.stringify(after).includes(temp)).toBeFalsy();
  expect((await page.request.get(`${API}/swims/${temp}`, { headers: { Authorization: `Bearer ${tok}` } })).status()).toBe(404);

  // ---------- the rest of the app at 1440 and 390 ----------
  for (const [url, name] of [
    ["/", "11-home-1440"],
    ["/training", "12-training-1440"],
  ] as const) {
    await page.goto(`${BASE}${url}`);
    await page.waitForTimeout(3000);
    await shot(page, name);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [url, name, sel] of [
    ["/analyze?mode=log", "02-add-log-swim-390", "[data-log-form]"],
    ["/history", "04-history-mixed-390", "[data-swim-log]"],
    [`/history/swim/${main}`, "05-manual-record-detail-390", "[data-swim-record]"],
    ["/progress", "06-progress-390", "[data-performance]"],
    ["/", "11-home-390", "main"],
  ] as const) {
    await page.goto(`${BASE}${url}`);
    await expect(page.locator(sel).first()).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1500);
    await noSideScroll(page);
    await shot(page, name);
  }
  record.pageErrors = errors;
  writeFileSync(path.join(OUT, "record.json"), JSON.stringify(record, null, 2));
  expect(errors).toEqual([]);
});
