// ONE real analysis on the DEPLOYED service, through the real upload page, and a copy of
// everything it stored, for validation. This costs money (a Cloud Run execution and one
// model call): it runs only when asked for, uploads exactly one file, and is never retried.
//
//   DEPLOYED=https://… CLOUD_FILE=/path/clip.mp4 CLOUD_NAME=A_openwater \
//   CLOUD_EMAIL=… CLOUD_PASSWORD=… CLOUD_SWIM_TIME=48.20 [CLOUD_SWIM_DISTANCE=50] \
//   [CLOUD_SWIM_NOTE=…] [CLOUD_SIGNUP=1] npx playwright test e2e/cloud_run.spec.ts
//
// The account is a QA account's own (its credentials come from the environment). Output:
// docs/private/validation/<CLOUD_NAME>/ (ignored by git): the timeline the open page went
// through, the stored documents as the Firestore REST API returns them to their owner, the
// pose files, and pictures of the result page. Nothing here is mocked or cached.
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { REPO } from "./helpers";

const BASE = (process.env.DEPLOYED ?? "").replace(/\/$/, "");
const FILE = process.env.CLOUD_FILE ?? "";
const NAME = process.env.CLOUD_NAME ?? "run";
const EMAIL = process.env.CLOUD_EMAIL ?? "";
const PASSWORD = process.env.CLOUD_PASSWORD ?? "";
const SIGNUP = process.env.CLOUD_SIGNUP === "1";
// Set to read back a video that was already analysed: nothing is uploaded or started.
const EXISTING = process.env.CLOUD_VIDEO_ID ?? "";
const OUT = path.join(REPO, "docs/private/validation", NAME);
const SWIM_DISTANCE = process.env.CLOUD_SWIM_DISTANCE ?? "50";
const SWIM_TIME = process.env.CLOUD_SWIM_TIME ?? "";
const SWIM_NOTE = process.env.CLOUD_SWIM_NOTE ?? "";
const PROJECT = "aquaproject-ac6ab";
const BUCKET = "aquaproject-ac6ab.firebasestorage.app";

test.skip(!BASE || !(FILE || EXISTING) || !EMAIL, "no cloud run asked for");
test.skip(!!FILE && !EXISTING && !SWIM_TIME, "an upload needs CLOUD_SWIM_TIME (Phase 10G)");
test.describe.configure({ retries: 0 });
test.setTimeout(30 * 60_000);

const stamp = () => new Date().toISOString();

async function idToken(page: Page): Promise<{ token: string; uid: string }> {
  return page.evaluate(
    () =>
      new Promise<{ token: string; uid: string }>((resolve, reject) => {
        const open = indexedDB.open("firebaseLocalStorageDb");
        open.onerror = () => reject(new Error("no auth store"));
        open.onsuccess = () => {
          const all = open.result
            .transaction("firebaseLocalStorage")
            .objectStore("firebaseLocalStorage")
            .getAll();
          all.onsuccess = () => {
            const v = all.result[0]?.value;
            resolve({ token: v?.stsTokenManager?.accessToken ?? "", uid: v?.uid ?? "" });
          };
        };
      }),
  );
}

test("one real cloud analysis, recorded", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  const timeline: { at: string; what: string }[] = [];
  const pageErrors: string[] = [];
  page.on("pageerror", (e) => pageErrors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") pageErrors.push(`console: ${m.text().slice(0, 300)}`);
  });
  const note = (what: string) => {
    timeline.push({ at: stamp(), what });
    console.log(`${stamp()} ${what}`);
  };

  await page.setViewportSize({ width: 1440, height: 900 });
  if (SIGNUP) {
    await page.goto(`${BASE}/signup`);
    await page.getByLabel("Name").fill("QA Swimmer");
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByLabel("Confirm password").fill(PASSWORD);
    await page.getByRole("button", { name: "Create account" }).click();
    await page.waitForURL(/\/onboarding/, { timeout: 30_000 });
    await page.getByRole("button", { name: /Skip for now/ }).click();
    await page.waitForURL(`${BASE}/`, { timeout: 30_000 });
    note("account registered");
  } else {
    await page.goto(`${BASE}/login`);
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL(`${BASE}/`, { timeout: 30_000 });
  }

  let videoId = EXISTING;
  if (EXISTING) {
    await page.goto(`${BASE}/history/${EXISTING}`);
    note(`reading back video ${EXISTING}; nothing uploaded`);
  } else {
    await page.goto(`${BASE}/analyze`);
    await page.locator('input[type="file"]').setInputFiles(FILE);
    await page.locator("#stroke").selectOption("Freestyle");
    // Phase 10G: the completed swim's distance and time are required on every upload. When
    // the real values are not known, the run says so in the notes: they are form input for
    // the test, not the swimmer's result.
    if (SWIM_DISTANCE && SWIM_DISTANCE !== "50") {
      await page.getByRole("radio", { name: "Other" }).click();
      await page.getByLabel("Swim distance in meters").fill(SWIM_DISTANCE);
    }
    await page.locator("#swim_time").fill(SWIM_TIME);
    // Phase 10J: the purpose is required; the run names it (CLOUD_SWIM_PURPOSE), never a default
    await page.locator("#purpose").selectOption(process.env.CLOUD_SWIM_PURPOSE ?? "");
    if (SWIM_NOTE) {
      await page.locator("[data-more-details] > summary").click();
      await page.locator("#comments").fill(SWIM_NOTE);
    }
    note(`file chosen: ${path.basename(FILE)}; swim ${SWIM_DISTANCE} m in ${SWIM_TIME}${SWIM_NOTE ? " (marked as form test)" : ""}`);
    await page.getByRole("button", { name: "Upload and analyze" }).click();
    note("upload started");
    const open = page.getByRole("link", { name: /See the analysis|Open your video/ }).first();
    await expect(open).toBeVisible({ timeout: 5 * 60_000 });
    note("upload finished, analysis requested");
    await open.click();
    await page.waitForURL(/\/history\/.+/);
    videoId = page.url().split("/history/")[1].split(/[?#]/)[0];
    note(`video ${videoId}`);
  }

  // What the open page shows, as it changes, with no reload.
  await page.evaluate(() => {
    const w = window as unknown as { __log: [string, string][]; __state: string };
    w.__log = [];
    w.__state = "";
    const snap = () => {
      const m = document.querySelector("main");
      if (!m) return;
      const s = JSON.stringify({
        stage: /Waiting to start|Starting|Loading your video|Checking the video|Finding your body[^.\n]*|Measuring your stroke|Saving the result/.exec(
          m.innerText,
        )?.[0]?.replace(/frame \d+ of \d+/, "frame n of N"),
        failed: /couldn.t finish|couldn.t be analy[sz]ed|Analysis failed/i.test(m.innerText),
        result: !!m.querySelector('section[aria-label="Your swim"]'),
        pending: /Preparing your coaching/.test(m.innerText),
        empty: m.querySelector("header h2")?.textContent ?? null,
        card: m.querySelector('section[aria-label="About this focus"] h3')?.textContent ?? null,
        cards: m.querySelectorAll("[data-finding]").length,
        frames: [...m.querySelectorAll("img")].filter(
          (i) => i.complete && i.naturalWidth > 0,
        ).length,
      });
      if (s !== w.__state) {
        w.__state = s;
        w.__log.push([new Date().toISOString(), s]);
      }
    };
    new MutationObserver(snap).observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
    snap();
  });

  // Wait for the result or a failure. The job itself is bounded by the worker.
  const done = await page
    .waitForFunction(
      () => {
        const m = document.querySelector("main");
        if (!m) return false;
        if (/couldn.t finish|couldn.t be analy[sz]ed|Analysis failed/i.test(m.innerText))
          return "failed";
        return m.querySelector('section[aria-label="Your swim"]') ? "result" : false;
      },
      undefined,
      { timeout: 22 * 60_000, polling: 2000 },
    )
    .then((h) => h.jsonValue() as Promise<string>);
  note(`page shows: ${done}`);
  if (done === "result") {
    // The coaching and its frames land a minute or two later, on their own.
    await page
      .waitForFunction(() => !/Preparing your coaching/.test(document.body.innerText), undefined, {
        timeout: 8 * 60_000,
        polling: 2000,
      })
      .catch(() => note("coaching still pending after 8 minutes"));
    note("coaching no longer pending");
    await page.waitForTimeout(25_000); // frames are stored and read a few seconds after
  }
  const log = await page.evaluate(
    () => (window as unknown as { __log: [string, string][] }).__log,
  );
  const navigations = await page.evaluate(
    () => performance.getEntriesByType("navigation").length,
  );

  // Everything stored for this video, read as its owner.
  const { token, uid } = await idToken(page);
  const stored = await page.evaluate(
    async ({ token, videoId, PROJECT }) => {
      const base = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
      const get = async (p: string) => {
        const r = await fetch(`${base}/${p}`, { headers: { Authorization: `Bearer ${token}` } });
        return r.ok ? r.json() : { _status: r.status };
      };
      // The rules let an owner read a document by its id, not list a subcollection: the
      // ids come from the video document.
      const video = await get(`videos/${videoId}`);
      const id = (k: string) => video?.fields?.[k]?.stringValue as string | undefined;
      const out: Record<string, unknown> = { video };
      const wanted: [string, string | undefined][] = [
        ["analyses", id("latestAnalysisId")],
        ["interpretations", id("latestInterpretationId")],
        ["feedback", id("latestFeedbackId")],
        ["advice", id("latestAdviceId")],
        ["frames", id("latestAdviceId") && `advice-${id("latestAdviceId")}`],
        ["frames", id("latestFeedbackId")],
      ];
      for (const [sub, docId] of wanted) {
        if (!docId) continue;
        const doc = await get(`videos/${videoId}/${sub}/${docId}`);
        const list = ((out[sub] as { documents: unknown[] }) ??= { documents: [] });
        if (!doc._status) list.documents.push(doc);
      }
      return out;
    },
    { token, videoId, PROJECT },
  );
  writeFileSync(path.join(OUT, "stored.json"), JSON.stringify(stored, null, 1));

  // The pose files named by the analysis document (owner-readable in Storage).
  const text = JSON.stringify(stored);
  const poseFiles = [
    ...new Set(text.match(new RegExp(`analysis/${uid}/${videoId}/[^"]+?\\.npz`, "g")) ?? []),
  ];
  for (const file of poseFiles) {
    // Asked for from here rather than from the page: the bucket allows no cross-origin
    // download by script. Same token, same owner-only rule.
    const res = await page.request.get(
      `https://firebasestorage.googleapis.com/v0/b/${BUCKET}/o/${encodeURIComponent(file)}?alt=media`,
      { headers: { Authorization: `Firebase ${token}` } },
    );
    if (!res.ok()) note(`pose file not read: ${path.basename(file)} status ${res.status()}`);
    else writeFileSync(path.join(OUT, path.basename(file)), await res.body());
  }

  // Pictures of the result page as it stands.
  const shot = (name: string, fullPage = true) =>
    page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage, animations: "disabled" });
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot("result-1440");
  if (done === "result") {
    // Every finding's card is opened in turn; the stage must then show that finding's own
    // frames. A page with no finding still has its stage.
    const stage = page.locator('section[aria-label="Your swim"]');
    const cards = page.locator('section[aria-label="Findings"] [data-finding]');
    const count = await cards.count();
    const perFinding: { finding: string | null; title: string; frames: number; stage: string[] }[] = [];
    for (let c = 0; c < Math.max(count, 1); c++) {
      let finding: string | null = null;
      let title = "";
      if (count) {
        const card = cards.nth(c);
        finding = await card.getAttribute("data-finding");
        if ((await card.getAttribute("aria-label")) !== "About this focus")
          await card.locator("[data-open-finding]").click();
        await page.waitForTimeout(1200);
        title = ((await card.locator("h3").first().textContent()) ?? "").trim();
      }
      const frames = stage.locator('[aria-label^="Frame at"]').and(page.getByRole("button"));
      const n = await frames.count();
      const said: string[] = [];
      for (let i = 0; i < n; i++) {
        await frames.nth(i).click();
        await page.waitForTimeout(1200);
        said.push((await stage.innerText()).split("\n").slice(0, 6).join(" | "));
        await stage.screenshot({
          path: path.join(OUT, `finding-${c + 1}-frame-${i + 1}.png`),
          animations: "disabled",
        });
      }
      if (!n) await stage.screenshot({ path: path.join(OUT, `finding-${c + 1}-no-frames.png`), animations: "disabled" });
      perFinding.push({ finding, title, frames: n, stage: said });
    }
    note(`finding cards: ${count}; frames per finding: ${perFinding.map((f) => f.frames).join(", ")}`);
    writeFileSync(path.join(OUT, "findings.json"), JSON.stringify(perFinding, null, 1));
    const areas = page.locator('section[aria-label="Measurements by technique area"]');
    note(
      `technique areas: ${await areas.locator("article").count()}; measurement rows: ${await areas
        .locator("article ul.divide-y > li")
        .count()}`,
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(1500);
    await shot("result-390");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    note(`horizontal overflow at 390: ${overflow}px`);
    await page.getByRole("button", { name: "Dark mode" }).first().click();
    await page.waitForTimeout(1000);
    await shot("result-390-dark");
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.waitForTimeout(1500);
    await shot("result-1440-dark");
    await page.getByRole("button", { name: "Light mode" }).first().click();
    await page.waitForTimeout(800);
    await page.evaluate(() =>
      document.querySelectorAll("main details").forEach((d) => ((d as HTMLDetailsElement).open = true)),
    );
    await page.waitForTimeout(800);
    await shot("result-evidence-1440");
    writeFileSync(
      path.join(OUT, "page-text.txt"),
      await page.locator("main").innerText(),
    );
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(1500);
    await shot("result-evidence-390");
  }
  writeFileSync(
    path.join(OUT, "run.json"),
    JSON.stringify(
      { name: NAME, file: path.basename(FILE), videoId, uid, outcome: done, navigations, timeline, pageLog: log, pageErrors },
      null,
      1,
    ),
  );
  if (!EXISTING) expect(navigations, "the result page was never reloaded").toBe(1);
});
