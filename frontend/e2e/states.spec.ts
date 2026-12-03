// State QA: every state the upload, analysis, sign-in and history screens can be in, reached
// and photographed at a desktop and a phone width. Runs only when asked for, against the
// local emulators:
//
//   STATES=1 E2E_PORT=3217 npx playwright test e2e/states.spec.ts --output=<a scratch dir>
//
// How each state is reached is said where it is reached:
//   real UI        the app itself was driven into the state;
//   LOCAL FIXTURE  a video document was put into the state with the emulator's admin access
//                  (never possible outside the emulator), because the state cannot be held
//                  still otherwise. The fixture document is put back afterwards.
// The one real analysis here uses saved pose data (a development fixture, not inference).
// No model is called. Generated test files live in a temporary directory, never the repo.
// Screenshots: docs/private/ui_review/states/<name>-<width>.png (ignored by git).
//
// STATES_SEEDED=/path/account.json ({ email, password, videos: { sprint, off, ... } }, the
// account seeded for e2e/stage_review.spec.ts) adds the states that need stored AI coaching
// and a longer history; it is only read. STATES_REVIEW=1 also photographs Home, History,
// Analyze and the sign-in pages at the four review widths in light and dark.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import {
  adminGet,
  adminPatch,
  HAS_FIXTURE,
  newSwimmer,
  onboard,
  PUBLIC_CLIP,
  REPO,
  signIn,
  signUp,
  type Swimmer,
} from "./helpers";

test.skip(process.env.STATES !== "1", "state QA not requested");
test.describe.configure({ mode: "serial" });
test.setTimeout(300_000);

const OUT = path.join(REPO, "docs/private/ui_review/states");
const WIDTHS = [1440, 390];
const SEEDED_FILE = process.env.STATES_SEEDED ?? "";
const seeded: { email: string; password: string; videos: Record<string, string> } | null =
  SEEDED_FILE && existsSync(SEEDED_FILE) ? JSON.parse(readFileSync(SEEDED_FILE, "utf8")) : null;

// One disposable account for the whole file, and the two videos it uploads.
const swimmer: Swimmer = newSwimmer();
let analysed = ""; // the public clip: uploaded and analysed for real (saved pose data)
let unfinished = ""; // a generated clip nothing can analyse: the document the fixtures use

let tmp = "";
function generated(name: string, seconds: number): string | null {
  tmp ||= mkdtempSync(path.join(os.tmpdir(), "aquatrack-states-"));
  const file = path.join(tmp, name);
  if (existsSync(file)) return file;
  try {
    // A flat-colour clip, 1 frame a second: a few KB however long it is.
    execFileSync(
      "ffmpeg",
      ["-v", "error", "-f", "lavfi", "-i", `color=c=0x0b6aa6:s=64x64:r=1`, "-t", String(seconds),
        "-pix_fmt", "yuv420p", "-y", file],
      { stdio: "ignore" },
    );
    return file;
  } catch {
    return null; // ffmpeg is not installed
  }
}

async function setWidth(page: Page, width: number) {
  await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
  await page.waitForTimeout(350);
}

// The state as it stands, at each width, without reloading (a reload would lose it).
async function shots(page: Page, name: string, opts: { full?: boolean } = {}) {
  mkdirSync(OUT, { recursive: true });
  for (const width of WIDTHS) {
    await setWidth(page, width);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${name} @${width}: horizontal overflow`).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: path.join(OUT, `${name}-${width}.png`),
      fullPage: opts.full ?? true,
      animations: "disabled",
    });
  }
  await setWidth(page, 1280);
}

// ---------- Firestore values for the LOCAL FIXTURE writes ----------
type Value = Record<string, unknown>;
const str = (v: string): Value => ({ stringValue: v });
const int = (v: number): Value => ({ integerValue: String(v) });
const bool = (v: boolean): Value => ({ booleanValue: v });
const time = (d: Date): Value => ({ timestampValue: d.toISOString() });
const nul: Value = { nullValue: null };
const map = (fields: Record<string, Value>): Value => ({ mapValue: { fields } });

type JobState = {
  status: "queued" | "analyzing" | "failed" | "canceled";
  job: Record<string, Value>;
};
// LOCAL FIXTURE: what the backend itself writes for each state (src/aquatrack/api/jobs.py),
// reduced to the fields the pages read plus the lease that keeps the local worker away.
function fixture(kind: "queued" | "running" | "failed-retry" | "failed-final" | "canceled"): JobState {
  const now = new Date();
  const base: Record<string, Value> = {
    attempts: int(1),
    errorCode: nul,
    errorMessage: nul,
    retryable: nul,
    progress: nul,
    cancelRequested: bool(false),
    queuedAt: time(now),
    leaseOwner: nul,
    leaseExpiresAt: nul,
    finishedAt: nul,
  };
  if (kind === "queued") return { status: "queued", job: base };
  if (kind === "running")
    return {
      status: "analyzing",
      job: {
        ...base,
        startedAt: time(now),
        heartbeatAt: time(now),
        // A lease that is alive for an hour: the embedded worker will not take the job.
        leaseOwner: str("local-fixture"),
        leaseExpiresAt: time(new Date(now.getTime() + 3_600_000)),
        progress: map({ stage: str("pose"), done: int(420), total: int(1260), at: time(now) }),
      },
    };
  if (kind === "failed-retry")
    return {
      status: "failed",
      job: {
        ...base,
        finishedAt: time(now),
        errorCode: str("worker_memory"),
        errorMessage: str("Something went wrong while analysing this video."),
        retryable: bool(true),
      },
    };
  if (kind === "failed-final")
    return {
      status: "failed",
      job: {
        ...base,
        finishedAt: time(now),
        errorCode: str("video_too_long"),
        errorMessage: str(
          "This video is too long. Upload a clip of up to 180 seconds (3 minutes). Nothing was cut off or analysed.",
        ),
        retryable: bool(false),
      },
    };
  return { status: "canceled", job: { ...base, finishedAt: time(now), cancelRequested: bool(true) } };
}

async function put(videoId: string, state: JobState) {
  await adminPatch(`videos/${videoId}`, { status: str(state.status), job: map(state.job) }, [
    "status",
    "job",
  ]);
}

async function storedStatus(videoId: string): Promise<string> {
  const doc = (await adminGet(`videos/${videoId}`)) as Record<string, { stringValue?: string }> | null;
  return doc?.status?.stringValue ?? "";
}

const card = (page: Page, videoId: string) => page.locator(`a[href="/history/${videoId}"]`);
// Messages of the page itself (Next.js keeps an empty role="alert" announcer of its own).
const alerts = (page: Page) => page.locator("main").getByRole("alert").filter({ hasText: /\S/ });
const settled = (videoId: string) =>
  expect.poll(() => storedStatus(videoId), { timeout: 120_000 }).toMatch(/^(failed|ready|canceled)$/);

// The lists read the videos once when they open. In-app navigation (no reload) is quick
// enough to read a fixture before the local worker's next look at the queue.
async function openList(page: Page, name: "Home" | "History") {
  const other = name === "Home" ? "Profile" : "Home";
  await page.getByRole("link", { name: other, exact: true }).first().click();
  await page.waitForURL(name === "Home" ? /\/profile/ : /localhost:\d+\/$/);
  return async () => {
    await page.getByRole("link", { name, exact: true }).first().click();
    await page.waitForURL(name === "Home" ? /localhost:\d+\/$/ : /\/history$/);
  };
}

// ---------------------------------------------------------------------------------------

test("auth: signed out, sign-up errors, log out, log-in errors", async ({ page }) => {
  // real UI: a visitor who is not signed in opens a page of the app
  await page.goto("/history");
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await shots(page, "auth-signed-out-history");

  // real UI: sign-up problems, one at a time
  await page.goto("/signup");
  const fill = async (password: string, confirm: string, email = swimmer.email) => {
    await page.getByLabel("Name").fill(swimmer.name);
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByLabel("Confirm password").fill(confirm);
    await page.getByRole("button", { name: "Create account" }).click();
  };
  const alert = alerts(page);
  await fill("short1", "short1");
  await expect(alert).toHaveText("That password is too short. Use at least 8 characters.");
  await shots(page, "auth-signup-short-password");
  await fill(swimmer.password, `${swimmer.password}x`);
  await expect(alert).toHaveText("The two passwords don't match. Type them again.");
  await shots(page, "auth-signup-mismatch");

  // real UI: the account every later test uses
  await signUp(page, swimmer);
  await onboard(page);

  // real UI: log out
  await page.getByRole("button", { name: "Log out" }).first().click();
  await expect(page).toHaveURL(/\/login/);
  await shots(page, "auth-logged-out");
  await page.goto("/history"); // and the session really is gone
  await expect(page).toHaveURL(/\/login/);

  // real UI: an email that already has an account
  await page.goto("/signup");
  await fill(swimmer.password, swimmer.password);
  await expect(alert).toHaveText("An account with this email already exists. Log in instead.");
  await shots(page, "auth-signup-email-in-use");

  // real UI: wrong password, then an email nobody signed up with. The same words for both:
  // the page must not say which accounts exist.
  await page.goto("/login");
  const login = async (email: string, password: string) => {
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Log in" }).click();
  };
  await login(swimmer.email, "not-the-password");
  await expect(alert).toHaveText("Incorrect email or password. Check both and try again.");
  await shots(page, "auth-login-wrong-password");
  await login(`nobody-${Date.now()}@example.test`, swimmer.password);
  await expect(alert).toHaveText("Incorrect email or password. Check both and try again.");
  await shots(page, "auth-login-unknown-email");
});

test("an account with nothing: Home and History", async ({ page }) => {
  await signIn(page, swimmer);
  // real UI
  await expect(page.getByText("No swims yet.")).toBeVisible();
  await expect(page.getByRole("list", { name: "How it works" })).toBeVisible();
  await page.waitForTimeout(1200);
  await shots(page, "home-empty");
  await page.goto("/history");
  await expect(page.getByRole("heading", { name: "No swims yet" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Add a swim" }).last()).toBeVisible();
  await page.waitForTimeout(800);
  await shots(page, "history-empty");
});

test("upload: refused files, a chosen file, progress, done", async ({ page }) => {
  test.skip(!HAS_FIXTURE, "the public test clip is not on this machine");
  await signIn(page, swimmer);
  await page.goto("/analyze");
  const input = page.locator("#video");
  const alert = alerts(page);

  // real UI: no file at all
  await page.locator("#swim_time").fill("48.20"); // Phase 10G: the swim's time is required
  await page.locator("#purpose").selectOption("sprint"); // Phase 10J: required
  await page.getByRole("button", { name: "Upload and analyze" }).click();
  await expect(alert).toHaveText("Choose a video first.");

  // real UI: a file that is not a video
  await input.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("x") });
  await expect(alert).toHaveText("That file isn't a video. Choose an MP4, MOV or WebM file.");
  await shots(page, "upload-invalid-type");

  // CONSTRUCTED in the page, not a real 500 MB file: a File object whose `size` reports
  // 612 MB is dropped on the drop zone. The page's own check (lib/videos.ts checkVideoFile,
  // file.size > 500 MB) refuses it exactly as it would a real one; nothing is uploaded.
  await page.evaluate(() => {
    const file = new File(["x"], "whole_session.mp4", { type: "video/mp4" });
    Object.defineProperty(file, "size", { value: 612 * 1024 * 1024 });
    const drop = new Event("drop", { bubbles: true, cancelable: true });
    Object.defineProperty(drop, "dataTransfer", { value: { files: [file] } });
    document.querySelector("#video")!.nextElementSibling!.dispatchEvent(drop);
  });
  await expect(alert).toContainText("This file is 612.0 MB. The limit is 500 MB");
  await shots(page, "upload-too-large");

  // real UI: a real 200-second clip (generated flat colour, a few KB) is chosen
  const long = generated("long_200s.mp4", 200);
  if (long) {
    await input.setInputFiles(long);
    await expect(alert).toContainText("This clip is 3:20 long. Clips over 180 seconds aren't analyzed");
    await shots(page, "upload-too-long");
    // and it is not sent: the form stays, with the warning
    await page.locator("#swim_time").fill("48.20"); // Phase 10G: the swim's time is required
    await page.locator("#purpose").selectOption("sprint"); // Phase 10J: required
    await page.getByRole("button", { name: "Upload and analyze" }).click();
    await page.waitForTimeout(800);
    await expect(page.getByRole("heading", { name: "Video uploaded" })).toHaveCount(0);
    await expect(page.getByRole("progressbar")).toHaveCount(0);
    await expect(alert).toContainText("Clips over 180 seconds aren't analyzed");
  } else console.log("NOT REACHED upload-too-long: ffmpeg is not installed");

  // real UI: the public clip is chosen
  await input.setInputFiles(PUBLIC_CLIP);
  await expect(page.locator("video")).toBeVisible();
  await expect(page.getByText(path.basename(PUBLIC_CLIP))).toBeVisible();
  await expect(page.getByText(/^\d+(\.\d)? MB · \d:\d\d$/)).toBeVisible(); // size and length
  await expect(alert).toHaveCount(0);
  await page.waitForTimeout(600);
  await shots(page, "upload-file-selected");

  // real UI, held still: the upload's own requests to the Storage emulator are paused at
  // the fourth piece of the file, photographed, and then let through.
  let pieces = 0;
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  await page.route("**/v0/b/**", async (route) => {
    const command = route.request().headers()["x-goog-upload-command"] ?? "";
    if (command.includes("upload") && ++pieces >= 4) await gate;
    await route.continue().catch(() => {});
  });
  await page.locator("#swim_time").fill("48.20"); // Phase 10G: the swim's time is required
  await page.locator("#purpose").selectOption("sprint"); // Phase 10J: required
  await page.getByRole("button", { name: "Upload and analyze" }).click();
  const bar = page.getByRole("progressbar", { name: "Upload progress" });
  await expect(bar).toBeVisible();
  await expect
    .poll(async () => Number(await bar.getAttribute("aria-valuenow")), { timeout: 30_000 })
    .toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: /^Uploading… \d+%$/ })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
  await shots(page, "upload-in-progress");
  release();

  // real UI: done
  await expect(page.getByRole("heading", { name: "Video uploaded" })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Analysis has started.")).toBeVisible();
  const link = page.getByRole("link", { name: "See the analysis" });
  analysed = (await link.getAttribute("href"))!.split("/").pop()!;
  await page.unroute("**/v0/b/**", undefined).catch(() => {});
  await shots(page, "upload-completed");

  // real UI: a second upload that the local backend cannot analyse (no saved pose data for
  // a generated clip), so the account also has a video whose analysis really failed.
  const short = generated("short_8s.mp4", 8);
  test.skip(!short, "ffmpeg is not installed: no second video for the analysis states");
  await page.getByRole("button", { name: "Upload another" }).click();
  await input.setInputFiles(short!);
  await page.locator("#swim_time").fill("48.20"); // Phase 10G: the swim's time is required
  await page.locator("#purpose").selectOption("sprint"); // Phase 10J: required
  await page.getByRole("button", { name: "Upload and analyze" }).click();
  await expect(page.getByRole("heading", { name: "Video uploaded" })).toBeVisible({ timeout: 60_000 });
  unfinished = (await page.getByRole("link", { name: /See the analysis|Open your video/ }).getAttribute("href"))!
    .split("/")
    .pop()!;
});

test("analysis: completed for real, and a real failure", async ({ page }) => {
  test.skip(!analysed, "nothing was uploaded");
  await signIn(page, swimmer);
  // real UI: the worker analysed the public clip from saved pose data
  await expect.poll(() => storedStatus(analysed), { timeout: 120_000 }).toBe("ready");
  await page.goto(`/history/${analysed}`);
  await expect(page.locator('section[aria-label="Your swim"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Measurements & evidence")).toBeVisible();
  await page.waitForTimeout(2500);
  await shots(page, "analysis-completed");

  if (!unfinished) return;
  // real UI: the generated clip's analysis failed by itself; the page says why
  await expect.poll(() => storedStatus(unfinished), { timeout: 120_000 }).toBe("failed");
  await page.goto(`/history/${unfinished}`);
  await expect(page.getByText("The analysis couldn't finish.")).toBeVisible();
  await expect(page.getByText("Your upload is still saved.")).toBeVisible();
  await page.waitForTimeout(800);
  await shots(page, "analysis-failed-real");
});

test("analysis: waiting, running, failed and cancelled, on the video's page and as cards", async ({
  page,
}) => {
  test.skip(!unfinished, "no second video to put into a state");
  await signIn(page, swimmer);
  const original = (await adminGet(`videos/${unfinished}`)) as Record<string, Value>;
  const row = card(page, unfinished);
  try {
    // ----- running: LOCAL FIXTURE (status analyzing, stage "pose" 420 of 1260, live lease)
    await put(unfinished, fixture("running"));
    await page.goto(`/history/${unfinished}`);
    await expect(page.getByText("Analyzing your swim. This page updates when it's done.")).toBeVisible();
    await expect(page.getByText("Finding your body position: frame 420 of 1260.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
    await page.waitForTimeout(800);
    await shots(page, "analysis-running");
    await page.goto("/history");
    await expect(row).toContainText("Analyzing");
    await expect(row).toContainText("Finding your body position: frame 420 of 1260");
    await page.waitForTimeout(800);
    await shots(page, "history-card-running");
    await page.goto("/");
    await expect(row).toContainText("Finding your body position: frame 420 of 1260");
    await page.waitForTimeout(1500);
    await shots(page, "home-card-running");
    // A list with a running video looks again by itself: the card follows without a reload.
    await put(unfinished, fixture("failed-retry"));
    await expect(row).toContainText("Analysis failed", { timeout: 25_000 });
    await put(unfinished, fixture("running"));

    // ----- waiting: LOCAL FIXTURE (status queued). The local worker takes a queued job
    // within seconds, so the open page is taken offline the moment it shows the state
    // (it then cannot follow the worker), and a list is tried again if the worker won.
    await page.goto(`/history/${unfinished}`);
    await expect(page.getByText("Analyzing your swim.")).toBeVisible();
    await put(unfinished, fixture("queued"));
    await expect(page.getByText("Waiting to start…")).toBeVisible();
    await page.context().setOffline(true);
    await expect(page.getByRole("button", { name: "Cancel analysis" })).toBeVisible();
    await shots(page, "analysis-queued");
    await page.context().setOffline(false);
    for (const [name, file] of [["History", "history-card-queued"], ["Home", "home-card-queued"]] as const) {
      await page.goto("/");
      await expect(async () => {
        const open = await openList(page, name);
        await put(unfinished, fixture("running")); // out of the worker's reach first
        await put(unfinished, fixture("queued"));
        await open();
        await expect(row).toContainText("Waiting to analyze", { timeout: 4_000 });
        await expect(row).toContainText("It starts on its own", { timeout: 1_000 });
        await page.context().setOffline(true); // the list looks again while a video waits
      }).toPass({ timeout: 90_000 });
      await page.waitForTimeout(1200);
      await shots(page, file);
      await page.context().setOffline(false);
    }
    // If the worker took the fixture it fails again by itself; wait so it writes nothing later.
    await settled(unfinished);

    // ----- failed, can be tried again: LOCAL FIXTURE (retryable: true)
    await put(unfinished, fixture("failed-retry"));
    await page.goto(`/history/${unfinished}`);
    await expect(page.getByText("The analysis couldn't finish.")).toBeVisible();
    await expect(page.getByText("Something went wrong while analysing this video.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
    await page.waitForTimeout(800);
    await shots(page, "analysis-failed-retryable");

    // ----- failed for good: LOCAL FIXTURE (retryable: false, the backend's own too-long message)
    await put(unfinished, fixture("failed-final"));
    await expect(page.getByText("This video is too long. Upload a clip of up to 180 seconds")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toHaveCount(0);
    await expect(page.getByText("Trying again won't help for this file.")).toBeVisible();
    await shots(page, "analysis-failed-final");
    await page.goto("/history");
    await expect(row).toContainText("Analysis failed");
    await expect(row).toContainText("This video is too long.");
    await page.waitForTimeout(800);
    await shots(page, "history-card-failed");
    await page.goto("/");
    await expect(row).toContainText("Analysis failed");
    await page.waitForTimeout(1500);
    await shots(page, "home-card-failed");

    // ----- cancelled: LOCAL FIXTURE (status canceled)
    await put(unfinished, fixture("canceled"));
    await page.goto(`/history/${unfinished}`);
    await expect(page.getByText("You cancelled the analysis.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Analyze this video" })).toBeVisible();
    await page.waitForTimeout(800);
    await shots(page, "analysis-canceled");
    await page.goto("/history");
    await expect(row).toContainText("Analysis cancelled");
    await page.waitForTimeout(800);
    await shots(page, "history-card-canceled");
  } finally {
    await page.context().setOffline(false);
    // Put the video back as its real analysis left it.
    if ((await storedStatus(unfinished)) === "queued") await settled(unfinished).catch(() => {});
    await adminPatch(`videos/${unfinished}`, { status: original.status, job: original.job }, ["status", "job"]);
  }
});

test("coaching: pending, and not run", async ({ page }) => {
  test.skip(!analysed, "nothing was analysed");
  await signIn(page, swimmer);
  const doc = `videos/${analysed}`;
  const video = (await adminGet(doc)) as Record<string, Value>;
  const job = (video.job as { mapValue: { fields: Record<string, Value> } }).mapValue.fields;

  // real UI: the local backend has no AI provider, so this result's coaching was not run
  await page.goto(`/history/${analysed}`);
  await expect(page.locator('section[aria-label="Your swim"]')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("main header").first()).toContainText("AI coaching wasn't run for this video");
  await page.waitForTimeout(1500);
  await shots(page, "coaching-not-run", { full: false });

  // LOCAL FIXTURE: ready a moment ago with no advice stored yet, as the worker leaves a
  // video between the measurements and the advice (the same replay as stage_review.spec.ts).
  try {
    await adminPatch(doc, { job: map({ ...job, finishedAt: time(new Date()) }) }, [
      "latestAdviceId",
      "adviceSummary",
      "job",
    ]);
    const pending = page.getByRole("status").filter({ hasText: "Preparing your coaching" });
    await expect(pending).toBeVisible();
    await expect(pending).toContainText("The coaching appears here on its own");
    await shots(page, "coaching-pending", { full: false });
    // As cards, a ready video with coaching on its way is an analysed video like any other.
    await page.goto("/history");
    await expect(card(page, analysed)).toContainText("Analyzed");
  } finally {
    await adminPatch(
      doc,
      { latestAdviceId: video.latestAdviceId, adviceSummary: video.adviceSummary, job: video.job },
      ["latestAdviceId", "adviceSummary", "job"],
    );
  }

  // The account as it is left: one analysed swim and one that failed. Kept for the review
  // screenshots of a small account.
  if (process.env.STATES_ACCOUNT_OUT)
    writeFileSync(
      process.env.STATES_ACCOUNT_OUT,
      JSON.stringify({ ...swimmer, videos: { analysed, unfinished } }),
    );
});

test("seeded account: coaching available, coaching not run, a longer history with pictures", async ({
  page,
}) => {
  test.skip(!seeded, "STATES_SEEDED not given");
  await signIn(page, { email: seeded!.email, password: seeded!.password, name: "" });

  // stored data, read only: a result with stored AI coaching and its frames
  await page.goto(`/history/${seeded!.videos.sprint}`);
  const focus = page.locator('section[aria-label="About this focus"]');
  await expect(focus.getByRole("heading", { level: 2 })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole("status").filter({ hasText: "Preparing your coaching" })).toHaveCount(0);
  await page.waitForTimeout(2500);
  await shots(page, "coaching-available", { full: false });

  // stored data, read only: a stored advice whose source is not "ai"
  await page.goto(`/history/${seeded!.videos.off}`);
  await expect(page.locator("main header").first()).toContainText(
    "AI coaching wasn't run for this video (it is switched off)",
  );
  await expect(focus).toHaveCount(0);
  await page.waitForTimeout(1500);
  await shots(page, "coaching-not-run-seeded", { full: false });

  // stored data, read only: History with several swims. A card of a video with stored
  // coaching frames shows the first of them; the others keep the drawn tile.
  for (const scheme of ["light", "dark"] as const) {
    await page.addInitScript((s) => localStorage.setItem("aquatrack-theme", s), scheme);
    await page.goto("/history");
    const withFrames = card(page, seeded!.videos.sprint);
    const without = card(page, seeded!.videos.off);
    await expect(withFrames.locator('[data-thumb="frame"] img')).toBeVisible({ timeout: 20_000 });
    await expect(without.locator('[data-thumb="tile"]')).toBeVisible();
    await expect(without.locator("img")).toHaveCount(0);
    // the picture is the stored frame itself, served from the swimmer's own analysis folder
    const src = await withFrames.locator("img").getAttribute("src");
    expect(decodeURIComponent(src!)).toContain(`/${seeded!.videos.sprint}/`);
    expect(decodeURIComponent(src!)).toContain("/frames/advice-");
    // one link per card, and the card did not change size when the picture arrived
    await expect(withFrames).toHaveCount(1);
    const [a, b] = await Promise.all([withFrames.boundingBox(), without.boundingBox()]);
    expect(Math.abs(a!.height - b!.height)).toBeLessThanOrEqual(1);
    await page.waitForTimeout(1200);
    await shots(page, `history-several-${scheme}`);
  }
  await page.addInitScript(() => localStorage.setItem("aquatrack-theme", "light"));
});

// Part C: the pages as a whole, at the four review widths, light and dark.
test("review: Home, History, Analyze and sign-in at four widths, light and dark", async ({ page }) => {
  test.skip(process.env.STATES_REVIEW !== "1", "review screenshots not requested");
  const dir = path.join(OUT, "review");
  mkdirSync(dir, { recursive: true });
  const tag = process.env.STATES_REVIEW_TAG ?? "r";
  const widths = (process.env.STATES_REVIEW_WIDTHS ?? "1440,1280,768,390").split(",").map(Number);
  const pass = async (who: string, routes: string[]) => {
    for (const scheme of ["light", "dark"] as const) {
      await page.addInitScript((s) => localStorage.setItem("aquatrack-theme", s), scheme);
      for (const route of routes) {
        const name = route.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-") || "home";
        for (const width of widths) {
          await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
          await page.goto(route);
          await page.waitForTimeout(2800);
          const overflow = await page.evaluate(
            () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
          );
          expect(overflow, `${route} @${width} ${scheme}`).toBeLessThanOrEqual(1);
          await page.screenshot({
            path: path.join(dir, `${tag}-${who}-${name}-${scheme}-${width}.png`),
            fullPage: true,
            animations: "disabled",
          });
        }
      }
    }
  };
  await pass("out", ["/login", "/signup"]);
  if (analysed) {
    await signIn(page, swimmer);
    await pass("small", ["/", "/history", "/analyze"]);
  }
  if (seeded) {
    await page.addInitScript(() => localStorage.setItem("aquatrack-theme", "light"));
    await page.setViewportSize({ width: 1280, height: 900 });
    if (analysed) {
      await page.goto("/");
      await page.getByRole("button", { name: "Log out" }).first().click();
      await expect(page).toHaveURL(/\/login/);
    }
    await signIn(page, { email: seeded.email, password: seeded.password, name: "" });
    await pass("many", ["/", "/history"]);
  }
});
