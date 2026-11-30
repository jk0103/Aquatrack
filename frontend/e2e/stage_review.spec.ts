// A result page on real pages (topics are changed with Previous / Next in the coaching card):
// what to work on is said first, the frames, the joints drawn
// on them and the words around them always belong to the topic that is chosen, the
// original video sits right under the coaching, and the numbers are folded away. Runs only when asked
// for, against an emulator account seeded beforehand with the cases below:
//
//   STAGE_REVIEW=/path/to/account.json E2E_PORT=3217 npx playwright test e2e/stage_review.spec.ts
//
// account.json: { email, password, videos: { sprint, three, priority, both, noframes, ai,
// off, limited, derived } } (video ids). The seeded analyses use saved pose data (a
// development fixture) or saved local-inference output, stored AI advice (two real answers,
// reused) and, where the file name says so, hand-MODIFIED advice or a SYNTHETIC priority:
// no real clip has produced a measured priority. This spec calls no model.
// Screenshots go to docs/private/ui_review/ (ignored by git).
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { adminDelete, adminGet, adminPatch, REPO, signIn } from "./helpers";

const FILE = process.env.STAGE_REVIEW ?? "";
test.skip(!FILE || !existsSync(FILE), "stage review not requested");
test.setTimeout(180_000);

type Account = {
  email: string;
  password: string;
  videos: Record<string, string>;
};
const account: Account =
  FILE && existsSync(FILE)
    ? JSON.parse(readFileSync(FILE, "utf8"))
    : { email: "", password: "", videos: {} };
const OUT = path.join(REPO, "docs/private/ui_review");
const stage = (page: Page) => page.locator('section[aria-label="Your swim"]');
const detail = (page: Page) =>
  page.locator('section[aria-label="About this focus"]');
// The page's heading names the swim and never changes; the topic's title is in the card.
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const SWIM = "Freestyle · 50 m"; // what every seeded video was stored with
const focus = (page: Page) => detail(page).getByRole("heading", { level: 2 });
const nothing = (page: Page) => header(page).getByRole("heading", { level: 2 });
const header = (page: Page) => page.locator("main header").first();
const evidence = (page: Page) =>
  page.locator("details", { hasText: "Measurements & evidence" }).first();
// The one button that plays the footage from the chosen frame sits on top of the original
// video; its time is the stage's chosen frame's.
const playBar = (page: Page) => page.locator("[data-original-video]");
const play = (page: Page) =>
  playBar(page).getByRole("button", { name: /^Play your video from .* the selected frame$/ });
const seconds = (clock: string) => {
  const [m, sec] = clock.match(/(\d+):(\d+(?:\.\d+)?)/)!.slice(1).map(Number);
  return m * 60 + sec;
};
const stageClock = async (page: Page) =>
  seconds((await stage(page).locator("span.tabular-nums").first().innerText()).split("\n")[0]);
// The button names the chosen frame's time, touches the player, and plays from that time.
async function playsFromChosenFrame(page: Page) {
  const at = await stageClock(page);
  expect(seconds(await play(page).innerText())).toBe(at);
  const gap = await page.evaluate(() => {
    const b = document
      .querySelector("[data-original-video] button")!
      .getBoundingClientRect();
    const v = document.querySelector("main video")!.getBoundingClientRect();
    return v.top - b.bottom;
  });
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(24); // directly on top of the video
  await play(page).scrollIntoViewIfNeeded();
  const top = await play(page).evaluate((el) => el.getBoundingClientRect().top);
  await play(page).click();
  const player = page.locator("main video");
  await expect.poll(() => player.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
  const now = await player.evaluate((v: HTMLVideoElement) => v.currentTime);
  expect(now).toBeGreaterThan(at - 0.05);
  expect(now).toBeLessThan(at + 3);
  await expect(player).toBeInViewport({ ratio: 0.9 });
  await page.waitForTimeout(700);
  // the page moved at most a little: the button and its video were already together
  const moved = Math.abs((await play(page).evaluate((el) => el.getBoundingClientRect().top)) - top);
  expect(moved).toBeLessThan(500);
  await player.evaluate((v: HTMLVideoElement) => v.pause());
}
// Moving between topics happens in the coaching card, never on the stage.
const steps = (page: Page) => detail(page).getByRole("navigation", { name: "Focus points" });
const next = (page: Page) => steps(page).getByRole("button", { name: /^Next focus/ });
const prev = (page: Page) => steps(page).getByRole("button", { name: /^Previous focus/ });
const buttonTop = (page: Page) =>
  next(page).evaluate((el) => Math.round(el.getBoundingClientRect().top));
// The annotated frame (the stats card has gauges that are also labelled SVGs).
const frameSvg = (page: Page) =>
  stage(page).locator("svg[role=img]:has(image)");
const frameImage = (page: Page) => frameSvg(page).locator("image");

async function open(page: Page, key: string) {
  await page.goto(`/history/${account.videos[key]}`);
  await expect(stage(page)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("Measurements & evidence")).toBeVisible();
  await page.waitForTimeout(1500); // frames load after the result; entry animations finish
}

async function shot(page: Page, name: string, full = false) {
  mkdirSync(OUT, { recursive: true });
  if (!full) await stage(page).scrollIntoViewIfNeeded();
  await page.waitForTimeout(900);
  await page.screenshot({
    path: path.join(OUT, `${name}.png`),
    fullPage: full,
  });
}

// Everything drawn on the frame lies on the picture, and the callout inside what is shown.
async function overlayInsidePicture(page: Page) {
  const report = await frameSvg(page).evaluate((svg) => {
    const image = svg.querySelector("image")!;
    const [w, h] = [
      Number(image.getAttribute("width")),
      Number(image.getAttribute("height")),
    ];
    const [bx, by, bw, bh] = svg
      .getAttribute("viewBox")!
      .split(" ")
      .map(Number);
    const circles = [...svg.querySelectorAll("circle")].map((c) => [
      Number(c.getAttribute("cx")),
      Number(c.getAttribute("cy")),
    ]);
    const rects = [...svg.querySelectorAll("rect")].map((r) => [
      Number(r.getAttribute("x")),
      Number(r.getAttribute("y")),
      Number(r.getAttribute("width")),
      Number(r.getAttribute("height")),
    ]);
    const shown = svg.getBoundingClientRect();
    return {
      joints: circles.length,
      onPicture: circles.every(
        ([x, y]) => x >= 0 && x <= w && y >= 0 && y <= h,
      ),
      calloutShown: rects.every(
        ([x, y, rw, rh]) =>
          x >= bx - 1 &&
          x + rw <= bx + bw + 1 &&
          y >= by - 1 &&
          y + rh <= by + bh + 1,
      ),
      // the picture keeps its proportions: the view box has the image's aspect ratio
      undistorted: Math.abs(bw / bh - w / h) < 0.01,
      visible: shown.width > 120 && shown.height > 60,
      loaded: (image.getAttribute("href") ?? "").length > 10,
    };
  });
  expect(report).toMatchObject({
    onPicture: true,
    calloutShown: true,
    undistorted: true,
    visible: true,
    loaded: true,
  });
  expect(report.joints).toBeGreaterThanOrEqual(3);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await signIn(page, {
    email: account.email,
    password: account.password,
    name: "",
  });
});

// What the redesign removed from the default view stays away, and the numbers stay folded.
async function uncluttered(page: Page) {
  for (const gone of [
    "General practice",
    "Coaching suggestions",
    "What looks consistent",
    "Feedback",
  ])
    await expect(page.getByRole("heading", { name: gone, exact: true })).toHaveCount(0);
  await expect(page.getByText(/not a diagnosis/)).toHaveCount(0);
  await expect(evidence(page)).not.toHaveAttribute("open", "");
  await expect(page.getByRole("heading", { name: "Measured in your video" })).toHaveCount(0);
  await expect(page.locator("main video")).toHaveCount(1); // one player, never two
}

test("a real AI suggestion: what to do first, its frames, and the video right under it", async ({
  page,
}) => {
  await open(page, "sprint");
  // what to improve and what to do, before anything else
  await expect(title(page)).toHaveText(SWIM);
  await expect(header(page)).toContainText("Underwater");
  await expect(header(page)).not.toContainText("Carry the same comfortable beat");
  await expect(focus(page)).toHaveText(
    "Carry the same comfortable beat from one cycle to the next",
  );
  await expect(detail(page)).toContainText("Main focus");
  await expect(detail(page).getByText("AI suggestion", { exact: true })).toBeVisible();
  await expect(detail(page)).toContainText("use each right-hand entry as a beat");
  await expect(stage(page).getByRole("tab")).toHaveCount(0);
  await expect(steps(page)).toHaveCount(0); // one suggestion: nothing to step through
  await overlayInsidePicture(page);
  // one plain observation and the drill; the numbers wait behind "Why this suggestion"
  await expect(detail(page)).toContainText("What we saw");
  await expect(detail(page)).toContainText("Even-effort repeats");
  await expect(detail(page).getByText(/1\.02 and 1\.07 s/)).toBeHidden();
  await detail(page).getByText("Why this suggestion").click();
  await expect(detail(page).getByText(/1\.02 and 1\.07 s/)).toBeVisible();
  await detail(page).getByText("Why this suggestion").click();
  // the title is said once on the page
  await expect(
    page.getByText("Carry the same comfortable beat from one cycle to the next", { exact: true }),
  ).toHaveCount(1);
  await uncluttered(page);
  await shot(page, "01-result-top", false);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(OUT, "01-result-first-screen.png") });
  // another frame of the same suggestion
  const first = await frameImage(page).getAttribute("href");
  await stage(page)
    .getByRole("list", { name: "Frames" })
    .getByRole("button")
    .nth(1)
    .click();
  await expect(page.getByText(/Frame 2 of \d from your video/)).toBeVisible();
  expect(await frameImage(page).getAttribute("href")).not.toBe(first);
  await overlayInsidePicture(page);
  // the whole frame, then markings off
  await stage(page)
    .getByRole("button", { name: "Show the whole frame" })
    .click();
  await overlayInsidePicture(page);
  await shot(page, "02-whole-frame");
  await stage(page).getByRole("button", { name: "Hide markings" }).click();
  await expect(frameSvg(page).locator("circle")).toHaveCount(0);
  await expect(page.getByText("Markings hidden")).toBeVisible();
  // one play button, on the original video, for the frame that is chosen (the second)
  await expect(stage(page).getByRole("button", { name: /Play from/ })).toHaveCount(0);
  await expect(detail(page).getByRole("button", { name: /Watch in your video|Play/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Play your video from/ })).toHaveCount(1);
  await expect(playBar(page)).toContainText("Your original video");
  await expect(playBar(page)).toContainText(/Frame 2 of \d above is at/);
  const second = await stageClock(page);
  await playsFromChosenFrame(page);
  await shot(page, "03-play-from-here");
  // back to the first frame: the button's time follows
  await stage(page).getByRole("list", { name: "Frames" }).getByRole("button").nth(0).click();
  expect(await stageClock(page)).not.toBe(second);
  await playsFromChosenFrame(page);
  // nothing but the coaching card stands between the stage and the video
  const gap = await page.evaluate(() => {
    const s = document.querySelector('section[aria-label="Your swim"]')!.getBoundingClientRect();
    const v = document.querySelector("[data-original-video]")!.getBoundingClientRect();
    return v.top - s.bottom;
  });
  expect(gap).toBeLessThan(80);
  const player = page.locator("main video");
  // the numbers: one section, closed until asked for
  await player.evaluate((v: HTMLVideoElement) => v.pause());
  await evidence(page).locator("summary").first().click();
  await evidence(page).getByText("What the coaching is based on").click();
  await expect(evidence(page).getByText("What you repeated well")).toBeVisible();
  await evidence(page).getByText("Measurements", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Measured in your video" })).toBeVisible();
  await evidence(page).scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(OUT, "04-measurements-open.png"), fullPage: true });
});

test("Previous and Next in the coaching card move the frames and the words together", async ({
  page,
}) => {
  await open(page, "three");
  await expect(stage(page).getByRole("tab")).toHaveCount(0);
  await expect(prev(page)).toBeDisabled();
  const cases = [
    ["Carry the same comfortable beat", "AI suggestion", "Main focus"],
    ["MODIFIED TEST: elbow bend", "AI suggestion", "Also worth trying"],
    ["MODIFIED TEST: knee bend", "AI suggestion · exploratory", "Also worth trying"],
  ] as const;
  const seen: string[] = [];
  const tops: number[] = [];
  for (const [n, [heading, label, eyebrow]] of cases.entries()) {
    if (n > 0) {
      // a frame other than the first, to see that the next topic starts at its first one
      const strip = stage(page).getByRole("list", { name: "Frames" }).getByRole("button");
      if ((await strip.count()) > 1) await strip.nth(1).click();
      await next(page).scrollIntoViewIfNeeded();
      const at = await buttonTop(page);
      await next(page).click();
      // the button stays where it was pressed: no jump to the top, no page thrown around
      expect(Math.abs((await buttonTop(page)) - at)).toBeLessThanOrEqual(2);
      await expect(next(page)).toBeInViewport();
    }
    await expect(steps(page)).toContainText(`${n + 1} / 3`);
    await expect(focus(page)).toContainText(heading);
    await expect(title(page)).toHaveText(SWIM); // the page's heading stays the swim
    await expect(header(page)).not.toContainText(heading);
    await expect(detail(page)).toContainText(eyebrow);
    await expect(detail(page).getByText(label, { exact: true })).toBeVisible();
    await expect(stage(page).getByText(label, { exact: true })).toBeVisible();
    await expect(page.getByText(/Frame 1 of \d from your video/)).toBeVisible();
    await expect(detail(page)).toHaveCount(1); // one expanded recommendation at a time
    await page.waitForTimeout(700);
    await overlayInsidePicture(page);
    seen.push((await frameImage(page).getAttribute("href")) ?? "");
    tops.push(await stage(page).evaluate((el) => el.getBoundingClientRect().top + window.scrollY));
    await shot(page, `05-three-suggestions-${n + 1}`);
  }
  expect(new Set(seen).size).toBe(3); // three topics, three different frames
  expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(90);
  // the end of the list: Next does nothing, Previous goes back, and so does the keyboard
  await expect(next(page)).toBeDisabled();
  await next(page).click({ force: true });
  await expect(steps(page)).toContainText("3 / 3");
  await prev(page).click();
  await expect(steps(page)).toContainText("2 / 3");
  await expect(focus(page)).toContainText("MODIFIED TEST: elbow bend");
  // the moment played after a change is the new topic's own
  await playsFromChosenFrame(page);
  const strip = stage(page).getByRole("list", { name: "Frames" }).getByRole("button");
  await strip.nth(1).click();
  await playsFromChosenFrame(page);
  await prev(page).focus();
  await page.keyboard.press("Enter");
  await expect(steps(page)).toContainText("1 / 3");
  await expect(prev(page)).toBeFocused(); // focus is kept at the end of the list
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(steps(page)).toContainText("3 / 3");
  await expect(focus(page)).toContainText("MODIFIED TEST: knee bend");
  await expect(title(page)).toHaveText(SWIM);
  // exploratory: on the label, explained on demand, and the joints are not solid
  await expect(
    page.getByText(
      "Leg positions are the pose model's drawing, not a verified measurement",
    ),
  ).toBeVisible();
  await detail(page).getByText("AI suggestion · exploratory", { exact: true }).click();
  await expect(detail(page).getByRole("note")).toContainText("not a finding");
  expect(
    await frameSvg(page).locator("circle[stroke-dasharray]").count(),
  ).toBeGreaterThan(0);
  await uncluttered(page);
  await shot(page, "06-three-suggestions-page", true);
});

test("a measured priority keeps its own frames and is never mixed with a suggestion", async ({
  page,
}) => {
  await open(page, "priority");
  await expect(steps(page)).toHaveCount(0);
  await expect(focus(page)).toContainText("SYNTHETIC priority");
  await expect(title(page)).toHaveText(SWIM);
  await expect(detail(page).getByText("Measured", { exact: true })).toBeVisible();
  await expect(detail(page).getByText(/AI suggestion/)).toHaveCount(0);
  await overlayInsidePicture(page);
  await shot(page, "07-measured-priority-synthetic");

  await open(page, "both");
  await expect(steps(page)).toContainText("1 / 2"); // measured first
  await expect(detail(page).getByText("Measured", { exact: true })).toBeVisible();
  const measured = await frameImage(page).getAttribute("href");
  await shot(page, "08-both-measured-selected");
  await next(page).click();
  await expect(steps(page)).toContainText("2 / 2");
  await expect(next(page)).toBeDisabled();
  await expect(detail(page).getByText("AI suggestion", { exact: true })).toBeVisible();
  await expect(detail(page).getByText("Measured", { exact: true })).toHaveCount(0);
  await expect(focus(page)).toContainText("Carry the same comfortable beat");
  await expect(title(page)).toHaveText(SWIM);
  await page.waitForTimeout(700);
  await overlayInsidePicture(page);
  expect(await frameImage(page).getAttribute("href")).not.toBe(measured);
  await shot(page, "09-both-ai-selected");
});

test("a suggestion with no trustworthy frame stays readable and nothing is drawn", async ({
  page,
}) => {
  await open(page, "noframes");
  await expect(
    stage(page).getByText(
      "This suggestion is about something a single frame can't show",
    ),
  ).toBeVisible();
  await expect(frameSvg(page)).toHaveCount(0);
  await expect(stage(page).locator("video")).toBeVisible();
  await expect(focus(page)).toContainText("Carry the same comfortable beat");
  await expect(title(page)).toHaveText(SWIM);
  await expect(detail(page)).toContainText("Even-effort repeats");
  await expect(steps(page)).toHaveCount(0);
  // the stage is the player here: the cited moments are offered right on top of it
  await expect(playBar(page)).toHaveCount(0);
  const cited = stage(page).getByRole("button", { name: /^Play your video from/ });
  expect(await cited.count()).toBeGreaterThan(0);
  const at = seconds(await cited.first().innerText());
  await cited.first().click();
  const here = stage(page).locator("video");
  await expect.poll(() => here.evaluate((v: HTMLVideoElement) => !v.paused)).toBe(true);
  expect(await here.evaluate((v: HTMLVideoElement) => v.currentTime)).toBeGreaterThan(at - 0.05);
  await here.evaluate((v: HTMLVideoElement) => v.pause());
  await uncluttered(page); // the stage is the one player
  await shot(page, "10-suggestion-without-frames");
});

test("with nothing to work on the page says so briefly and fills nothing in", async ({
  page,
}) => {
  await open(page, "ai"); // a real answer with no suggestion
  await expect(title(page)).toHaveText(SWIM);
  await expect(nothing(page)).toHaveText("No clear technique issue in this clip");
  await expect(header(page)).toContainText("Your left arm repeated both its reach and its rhythm well");
  await expect(detail(page)).toHaveCount(0);
  await expect(
    // the seeded advice predates observations (advice 1.4), so nothing is claimed about it
    stage(page).getByText("No frames were saved with this result"),
  ).toBeVisible();
  await uncluttered(page);
  await shot(page, "11-ai-found-nothing", true);

  await open(page, "off");
  await expect(title(page)).toHaveText(SWIM);
  await expect(nothing(page)).toHaveText("No clear technique issue in this clip");
  await expect(header(page)).toContainText("AI coaching wasn't run for this video (it is switched off)");
  await expect(page.getByLabel("Training plan")).toBeVisible(); // plans stay reachable
  await expect(page.getByRole("link", { name: /See the plan/ })).toHaveAttribute("href", "/training");
  await uncluttered(page);
  await shot(page, "12-ai-advice-off", true);

  await open(page, "limited");
  await expect(frameSvg(page)).toHaveCount(0);
  await expect(detail(page)).toHaveCount(0);
  await uncluttered(page);
  await shot(page, "13-limited-pose", true);

  await open(page, "derived");
  // saved output of a real local inference run: not the saved-pose fixture, so no notice
  await expect(
    page.getByText(/pose data saved earlier from this\s+exact video/),
  ).toHaveCount(0);
  await expect(title(page)).toHaveText(SWIM);
  await expect(nothing(page)).toHaveText("No clear technique issue in this clip");
  await shot(page, "14-local-inference-output");
});

test("on a phone: the focus, the frames, the words and the video fit, in that order", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const key of ["sprint", "three"]) {
    await open(page, key);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
    await overlayInsidePicture(page);
    // title, stage, card, video: top to bottom
    const order = await page.evaluate(() => {
      const y = (q: string) => document.querySelector(q)!.getBoundingClientRect().top;
      return [
        y("main h1"),
        y('section[aria-label="Your swim"]'),
        y('section[aria-label="About this focus"]'),
        y("main video"),
      ];
    });
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    if (key === "three") {
      // big enough to tap, and the page does not jump when it is tapped
      const size = await next(page).boundingBox();
      expect(size!.height).toBeGreaterThanOrEqual(44);
      expect(size!.width).toBeGreaterThanOrEqual(88);
      for (const n of [2, 3]) {
        await next(page).scrollIntoViewIfNeeded();
        const at = await buttonTop(page);
        await next(page).click();
        await expect(steps(page)).toContainText(`${n} / 3`);
        expect(Math.abs((await buttonTop(page)) - at)).toBeLessThanOrEqual(2);
      }
      await expect(focus(page)).toContainText("MODIFIED TEST: knee bend");
      await expect(title(page)).toHaveText(SWIM);
      await page.screenshot({ path: path.join(OUT, "17-phone-three-next-pressed.png") });
      await page.waitForTimeout(700);
      await overlayInsidePicture(page);
      await playsFromChosenFrame(page); // the third topic's own frame
    } else {
      await stage(page).getByRole("list", { name: "Frames" }).getByRole("button").nth(1).click();
      await playsFromChosenFrame(page);
      await page.screenshot({ path: path.join(OUT, "18-phone-play-from-frame.png") });
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(OUT, `15-phone-${key}-first-screen.png`) });
    await shot(page, `16-phone-${key}-page`, true);
  }
});

// The worker marks a video ready before the advice (one model call, a minute or more) and
// its frames are stored. Replayed here on a stored result by taking the advice and its
// frames away with the emulator's admin access and putting them back in the worker's
// order. Nothing is analysed and no model is called; it shows that the open page follows.
test("coaching stored after the result appears on the open page, frames included", async ({
  page,
}) => {
  const vid = account.videos.sprint;
  const video = (await adminGet(`videos/${vid}`)) as Record<string, never>;
  const adviceId = (video.latestAdviceId as { stringValue: string }).stringValue;
  const framesDoc = `videos/${vid}/frames/advice-${adviceId}`;
  const frames = await adminGet(framesDoc);
  expect(frames, "the seeded video has advice frames").not.toBeNull();
  const job = (video.job as { mapValue: { fields: Record<string, unknown> } }).mapValue.fields;
  const finished = (iso: string) => ({
    job: { mapValue: { fields: { ...job, finishedAt: { timestampValue: iso } } } },
  });
  try {
    // Ready a moment ago, no advice yet.
    await adminDelete(framesDoc);
    await adminPatch(`videos/${vid}`, finished(new Date().toISOString()), [
      "latestAdviceId",
      "adviceSummary",
      "job",
    ]);
    await page.goto(`/history/${vid}`);
    const pending = page.getByRole("status").filter({ hasText: "Preparing your coaching" });
    await expect(pending).toBeVisible();
    await expect(detail(page)).toHaveCount(0);
    await expect(nothing(page)).toHaveCount(0); // "no clear issue" is not claimed meanwhile
    await expect(title(page)).toHaveText(SWIM);
    await page.evaluate(() => ((window as never as { stayed: boolean }).stayed = true));
    await page.screenshot({ path: path.join(OUT, "19-coaching-pending.png") });

    // The advice lands: the card replaces the note, by itself. Its frames are not stored yet.
    await adminPatch(
      `videos/${vid}`,
      { latestAdviceId: video.latestAdviceId, adviceSummary: video.adviceSummary },
      ["latestAdviceId", "adviceSummary"],
    );
    await expect(focus(page)).toBeVisible();
    await expect(pending).toHaveCount(0);
    await expect(stage(page).getByRole("list", { name: "Frames" })).toHaveCount(0);

    // The frames land a moment later and are picked up without a reload.
    await adminPatch(framesDoc, frames!);
    await expect(
      stage(page).getByRole("list", { name: "Frames" }).getByRole("button").first(),
    ).toBeVisible({ timeout: 30_000 });
    await expect(play(page)).toBeVisible();
    await expect(evidence(page)).not.toHaveAttribute("open", "");
    expect(await page.evaluate(() => (window as never as { stayed?: boolean }).stayed)).toBe(true);
    await page.screenshot({ path: path.join(OUT, "20-coaching-arrived.png") });
  } finally {
    // Leave the seeded account as it was found.
    await adminPatch(framesDoc, frames!);
    await adminPatch(
      `videos/${vid}`,
      { latestAdviceId: video.latestAdviceId, adviceSummary: video.adviceSummary, job: video.job },
      ["latestAdviceId", "adviceSummary", "job"],
    );
  }
});
