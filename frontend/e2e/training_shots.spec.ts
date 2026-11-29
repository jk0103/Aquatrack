// Screenshots of the Training and Calendar pages with a real plan in them, at the widths the
// redesign is reviewed at. Runs only when asked for, against the local emulators:
//
//   TRAINING_SHOTS=1 E2E_PORT=3217 npx playwright test e2e/training_shots.spec.ts
//
// New, disposable emulator accounts are signed up and onboarded here and everything is done
// through the pages themselves, by this test acting as the swimmer: plans previewed and saved,
// sessions opened, completed (and undone), skipped, cancelled, moved, deleted, an own session
// added, both plan conflicts answered. After each change the second test reads the ring, the
// sentence, the week strip, the badges, the recorded totals and the Calendar's dots and holds
// them against each other; it also samples the folding regions frame by frame (opening and
// closing, and reduced motion). Pictures are taken in light and dark; lines starting OVERFLOW
// or SMALL in the output name a horizontal overflow or a control under 40 px.
// Nothing is seeded and no model is called. Images go to
// docs/private/ui_review/shots/ (ignored by git); SHOT_TAG is added to the file names and
// SHOT_WIDTHS defaults to "1440,1280,768,390".
import { mkdirSync } from "node:fs";
import path from "node:path";

import { expect, test, type Locator, type Page } from "@playwright/test";

import { localIso, newSwimmer, onboard, REPO, signUp } from "./helpers";

const WIDTHS = (process.env.SHOT_WIDTHS ?? "1440,1280,768,390").split(",").map(Number);
const TAG = process.env.SHOT_TAG ? `-${process.env.SHOT_TAG}` : "";
const OUT = path.join(REPO, "docs/private/ui_review/shots");

test.skip(!process.env.TRAINING_SHOTS, "set TRAINING_SHOTS=1 to take these pictures");
test.setTimeout(900_000);

type Theme = "light" | "dark";

// The theme the app itself would apply from its stored setting.
async function setTheme(page: Page, theme: Theme) {
  await page.evaluate((t) => {
    localStorage.setItem("aquatrack-theme", t);
    document.documentElement.classList.toggle("dark", t === "dark");
  }, theme);
}

// One picture per width and theme: `<name>-<tag>-<width>.png` and `<name>-dark-<tag>-<width>.png`.
async function shoot(page: Page, name: string, themes: Theme[] = ["light", "dark"]) {
  for (const theme of themes) {
    await setTheme(page, theme);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      await page.waitForTimeout(450);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (overflow > 1) console.log(`OVERFLOW ${name} @${width}: ${overflow}px`);
      // Controls a finger has to hit: at least 40 px in one direction and 24 in the other.
      const small = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("main button, main a, main select, main input")]
          .filter((el) => !el.closest("[inert]") && el.getClientRects().length > 0)
          .map((el) => {
            const r = el.getBoundingClientRect();
            const after = getComputedStyle(el, "::after");
            const covers = after.position === "absolute" && after.content !== "none";
            return { r, covers, text: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40), type: el.getAttribute("type") };
          })
          .filter((x) => !x.covers && x.type !== "checkbox" && x.r.width > 0 && Math.max(x.r.height, x.r.width) >= 1 && x.r.height < 40)
          .map((x) => `${x.text} (${Math.round(x.r.width)}x${Math.round(x.r.height)})`),
      );
      if (small.length) console.log(`SMALL ${name} @${width}: ${[...new Set(small)].join(" | ")}`);
      await page.screenshot({
        path: path.join(OUT, `${name}${theme === "dark" ? "-dark" : ""}${TAG}-${width}.png`),
        fullPage: true,
        animations: "disabled",
      });
    }
  }
  await setTheme(page, "light");
  await page.setViewportSize({ width: 1280, height: 900 });
}

const longDay = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
const LABEL: Record<string, string> = {
  planned: "Planned",
  completed: "Completed",
  skipped: "Skipped",
  canceled: "Cancelled",
};

// What the Training page shows for the week on screen, read from the page itself.
async function readTraining(page: Page) {
  return page.evaluate(() => {
    const region = document.querySelector('section[aria-labelledby="week-heading"]')!;
    const strip: Record<string, string[]> = {};
    region.querySelectorAll("ol > li").forEach((li) => {
      const label = li.firstElementChild!.getAttribute("aria-label") ?? "";
      strip[label.split(", ").slice(0, 2).join(", ")] = [
        ...li.querySelectorAll<HTMLElement>("[data-status]"),
      ].map((d) => d.dataset.status!);
    });
    return {
      ring: region.querySelector("[role=img]")!.getAttribute("aria-label") ?? "",
      line: region.querySelector("#week-heading + p")!.textContent ?? "",
      strip,
      cards: [...document.querySelectorAll<HTMLElement>("article[data-status]")].map((a) => ({
        date: a.dataset.date!,
        status: a.dataset.status!,
        badges: [...a.querySelectorAll("[data-badges] > span")].map((b) => b.textContent ?? ""),
      })),
      recorded: document.body.textContent?.match(/(\d+) completed and (\d+) skipped in total/)?.slice(1, 3).map(Number) ?? null,
    };
  });
}

// The ring, the sentence, the strip's marks and the cards' badges must say the same thing.
// Returns the statuses per day, to hold the Calendar against.
async function trainingAgrees(page: Page, step: string) {
  await page.waitForTimeout(700); // both of the page's reads have come back
  const t = await readTraining(page);
  const counted = t.cards.filter((c) => c.status !== "canceled");
  const done = counted.filter((c) => c.status === "completed").length;
  expect(t.ring, step).toBe(`${done} of ${counted.length} sessions marked done`);
  if (counted.length) expect(t.line, step).toContain(`${done} of ${counted.length} marked done by you`);
  else expect(t.line, step).toContain("nothing planned");
  const byDay: Record<string, string[]> = {};
  for (const c of t.cards) {
    (byDay[c.date] ??= []).push(c.status);
    expect(c.badges, `${step}: badge of ${c.date}`).toContain(LABEL[c.status]);
  }
  for (const [day, marks] of Object.entries(t.strip)) {
    const iso = Object.keys(byDay).find((d) => longDay(d) === day);
    expect([...marks].sort(), `${step}: strip on ${day}`).toEqual([...(iso ? byDay[iso] : [])].sort());
  }
  for (const iso of Object.keys(byDay)) expect(Object.keys(t.strip), step).toContain(longDay(iso));
  if (t.recorded) {
    expect(t.recorded[0], `${step}: recorded total`).toBe(done);
    expect(t.recorded[1], `${step}: skipped total`).toBe(t.cards.filter((c) => c.status === "skipped").length);
  }
  console.log(`AGREE training [${step}] ${t.ring}; ${JSON.stringify(byDay)}`);
  return byDay;
}

// The Calendar's dots and its day cards for the same sessions.
async function calendarAgrees(page: Page, byDay: Record<string, string[]>, step: string) {
  const first = Object.keys(byDay).sort()[0];
  await page.goto(`/calendar?date=${first}`);
  await expect(page.getByRole("heading", { name: "Calendar", level: 1 })).toBeVisible();
  for (const mode of ["Month", "Week"]) {
    await page.getByRole("radio", { name: mode }).click();
    await page.waitForTimeout(700);
    const dots = await page.evaluate(() => {
      const out: Record<string, string[]> = {};
      document
        .querySelectorAll<HTMLElement>('section[aria-labelledby="calendar-heading"] button[aria-pressed]')
        .forEach((b) => {
          out[(b.getAttribute("aria-label") ?? "").split(", ").slice(0, 2).join(", ")] = [
            ...b.querySelectorAll<HTMLElement>("[data-status]"),
          ].map((d) => d.dataset.status!);
        });
      return out;
    });
    for (const [iso, statuses] of Object.entries(byDay))
      expect([...(dots[longDay(iso)] ?? [])].sort(), `${step}: calendar ${mode} ${iso}`).toEqual([...statuses].sort());
    const marked = Object.values(dots).flat().length;
    if (mode === "Week") expect(marked, `${step}: nothing else marked in the week`).toBe(Object.values(byDay).flat().length);
  }
  for (const [iso, statuses] of Object.entries(byDay)) {
    await page.getByRole("button", { name: new RegExp(`^${longDay(iso)}(,|$)`) }).click();
    await expect(page.locator("article[data-status]")).toHaveCount(statuses.length);
    const shown = await page.locator("article[data-status]").evaluateAll((all) =>
      all.map((a) => (a as HTMLElement).dataset.status!),
    );
    expect(shown.sort(), `${step}: calendar cards on ${iso}`).toEqual([...statuses].sort());
    for (const s of statuses)
      await expect(page.getByRole("article").getByText(LABEL[s], { exact: true }).first()).toBeVisible();
  }
  console.log(`AGREE calendar [${step}]`);
  await page.goto("/training");
  await expect(page.getByRole("region", { name: /This week|Week of/ })).toBeVisible();
}

async function openCard(card: Locator) {
  const toggle = card.locator("h3 button");
  if ((await toggle.getAttribute("aria-expanded")) !== "true") await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
}

// Heights of a card's folding region, frame by frame, from the click that toggles it.
async function foldHeights(page: Page, article: string) {
  return page.evaluate(async (sel) => {
    const card = document.querySelector(sel)!;
    const fold = card.querySelector<HTMLElement>(":scope > .aq-fold")!;
    const out: number[] = [];
    card.querySelector<HTMLElement>("h3 button")!.click();
    const start = performance.now();
    while (performance.now() - start < 600) {
      await new Promise((r) => requestAnimationFrame(r));
      out.push(Math.round(fold.getBoundingClientRect().height));
    }
    return out;
  }, article);
}
const between = (h: number[]) => {
  const top = Math.max(...h);
  return h.filter((x) => x > 4 && x < top - 4).length;
};

test("training and calendar with a saved plan", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  await signUp(page, newSwimmer());
  await onboard(page);

  // Nothing yet: the starting state and its one action.
  await page.goto("/training");
  await expect(page.getByRole("heading", { name: "Plan your first week" })).toBeVisible();
  await expect(page.getByText(/No saved plans yet/)).toBeVisible();
  await page.waitForTimeout(1200);
  await shoot(page, "training-empty");

  // Preview: nothing is stored, and it says what it is based on.
  const today = localIso();
  await page.getByLabel("Start date").fill(today);
  await page.getByRole("button", { name: "Plan 7 days" }).click();
  const preview = page.locator("[aria-live=polite]").filter({ hasText: "Preview, not saved yet" });
  await expect(preview).toBeVisible();
  await expect(preview.getByText("Goal-based").first()).toBeVisible();
  await expect(preview.getByText(/not on a detected technique problem/)).toBeVisible();
  await shoot(page, "training-preview");

  await preview.getByRole("button", { name: "Save to my calendar" }).click();
  await expect(page.getByText(/Saved \d sessions? to your calendar/)).toBeVisible();
  const week = page.getByRole("region", { name: /This week|Week of/ });
  await expect(week).toBeVisible();
  await expect(week.getByText(/0 of \d marked done by you/)).toBeVisible();
  await page.waitForTimeout(800);
  await shoot(page, "training-week");

  // Open a session: its steps in order and what can be done to it.
  const first = page.getByRole("article").first();
  await first.getByRole("button").first().click();
  await expect(first.getByRole("list", { name: "Steps" })).toBeVisible();
  await expect(first.getByRole("button", { name: "Mark completed" })).toBeVisible();
  await first.getByRole("button", { name: "How to do it" }).first().click();
  await first.getByRole("button", { name: "More actions" }).click();
  await expect(first.getByRole("menuitem", { name: "Skip" })).toBeVisible();
  await expect(first.getByRole("menuitem", { name: "Cancel session" })).toBeVisible();
  await expect(first.getByRole("menuitem", { name: "Delete…" })).toBeVisible();
  await page.keyboard.press("Escape");
  await shoot(page, "training-session");

  // Completed only because the swimmer (this test) says so; the ring then counts it.
  await first.getByRole("button", { name: "Mark completed" }).click();
  await first.getByRole("button", { name: "Save as completed" }).click();
  await expect(first.getByText("Completed", { exact: true })).toBeVisible();
  await expect(week.getByText(/1 of \d marked done by you/)).toBeVisible();
  await shoot(page, "training-done");

  // An activity from the library, opened.
  await first.getByRole("button").first().click(); // close the session
  const activity = page
    .getByRole("region", { name: "Practice" })
    .getByRole("article")
    .first();
  await activity.getByRole("button").first().click();
  await expect(activity.getByRole("list", { name: "Steps" })).toBeVisible();
  await activity.getByRole("list", { name: "Steps" }).scrollIntoViewIfNeeded();
  await shoot(page, "training-activity");

  await page.goto(`/calendar?date=${today}`);
  await expect(page.getByRole("article").first().getByText("Completed", { exact: true })).toBeVisible();
  await page.waitForTimeout(800);
  await shoot(page, "calendar-plan");

  // Everything else a swimmer can do to a session still works: reschedule, skip, plan
  // again, delete, and add one of their own.
  const planned = page.getByRole("button", { name: /, 1 session/ }).nth(1);
  await planned.click();
  const card = page.getByRole("article").first();
  await card.getByRole("button", { name: "Edit or reschedule" }).click();
  await card.getByLabel(/^Time/).fill("06:30");
  await card.getByRole("button", { name: "Save changes" }).click();
  await expect(card.getByText(/06:30/).first()).toBeVisible();
  await card.getByRole("button", { name: "More actions" }).click();
  await card.getByRole("menuitem", { name: "Skip" }).click();
  await expect(page.getByRole("article").first().getByText("Skipped", { exact: true })).toBeVisible();
  await page.getByRole("article").first().getByRole("button", { name: "Plan it again" }).click();
  await expect(page.getByRole("article").first().getByText("Planned", { exact: true })).toBeVisible();
  await page.getByRole("article").first().getByRole("button", { name: "More actions" }).click();
  await page.getByRole("menuitem", { name: "Delete…" }).click();
  await page.getByRole("button", { name: "Yes, delete the session" }).click();
  await expect(page.getByText("Nothing scheduled on this day.")).toBeVisible();

  await page.getByRole("button", { name: "Add a session" }).click();
  await page.getByLabel("Title").fill("SYNTHETIC own session");
  await page.getByLabel("Add your own activity").fill("Backstroke for fun");
  await page.getByRole("button", { name: "Add", exact: true }).nth(1).click();
  await page.getByRole("button", { name: "Add to calendar" }).click();
  await expect(page.getByRole("article").first().getByText("Created by you")).toBeVisible();
  await expect(page.getByRole("article").first().getByText("Added by you")).toBeVisible();
  await shoot(page, "calendar-own");

  // The whole library, with each category's diagram.
  await page.goto("/training");
  await page.getByRole("radio", { name: /All activities/ }).click();
  await expect(page.getByRole("region", { name: "Practice" }).getByRole("article")).toHaveCount(13);
  await shoot(page, "training-library");
});

test("every action on a session, both ways of folding, and the marks agreeing", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  await signUp(page, newSwimmer());
  await onboard(page);
  await page.goto("/training");
  const today = localIso();
  await page.getByLabel("Start date").fill(today);
  await page.getByRole("button", { name: "Plan 7 days" }).click();
  const preview = page.getByRole("region", { name: "Plan preview" });
  await preview.getByRole("button", { name: "Save to my calendar" }).click();
  await expect(page.getByText(/Saved 3 sessions to your calendar/)).toBeVisible();
  await expect(page.locator("article[data-status]")).toHaveCount(3);
  // The preview folds away after saving.
  await expect(preview).toBeHidden();
  let byDay = await trainingAgrees(page, "saved");
  await calendarAgrees(page, byDay, "saved");

  // --- folding: a session card, an activity card and the menu move both ways
  const cardSel = `article[data-session="${await page.locator("article[data-status]").first().getAttribute("data-session")}"]`;
  const opening = await foldHeights(page, cardSel);
  const closing = await foldHeights(page, cardSel);
  console.log(`FOLD session open ${opening.filter((_, i) => i % 4 === 0).join(",")}`);
  console.log(`FOLD session close ${closing.filter((_, i) => i % 4 === 0).join(",")}`);
  expect(between(opening), "opening is gradual").toBeGreaterThan(3);
  expect(between(closing), "closing is gradual").toBeGreaterThan(3);
  expect(closing[closing.length - 1]).toBe(0);
  // no jump across: the card keeps its place and width while it opens
  const box = () =>
    page.locator(cardSel).evaluate((a) => {
      const r = a.firstElementChild!.getBoundingClientRect();
      return [Math.round(r.left), Math.round(r.top + window.scrollY), Math.round(r.width)];
    });
  const before = await box();
  await page.locator(cardSel).getByRole("button").first().click();
  await page.waitForTimeout(500);
  expect(await box(), "the card stays where it was").toEqual(before);
  await page.locator(cardSel).getByRole("button").first().click();
  await page.waitForTimeout(500);
  await expect(page.locator(cardSel).getByRole("list", { name: "Steps" })).toHaveCount(0);

  const activitySel = 'section[aria-labelledby="practice-heading"] article';
  const aOpen = await foldHeights(page, activitySel);
  const aClose = await foldHeights(page, activitySel);
  console.log(`FOLD activity open ${aOpen.filter((_, i) => i % 4 === 0).join(",")}`);
  console.log(`FOLD activity close ${aClose.filter((_, i) => i % 4 === 0).join(",")}`);
  expect(between(aOpen)).toBeGreaterThan(3);
  expect(between(aClose)).toBeGreaterThan(3);

  const first = page.locator(cardSel);
  await first.getByRole("button").first().click();
  await first.getByRole("button", { name: "More actions" }).click();
  await expect(first.getByRole("menuitem", { name: "Skip" })).toBeVisible();
  const menuFade = await page.evaluate(async (sel) => {
    const menu = document.querySelector<HTMLElement>(`${sel} [role=menu]`)!;
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    const out: number[] = [];
    const start = performance.now();
    while (performance.now() - start < 300) {
      await new Promise((r) => requestAnimationFrame(r));
      out.push(Number(getComputedStyle(menu).opacity));
    }
    return out;
  }, cardSel);
  expect(menuFade.filter((o) => o > 0.02 && o < 0.98).length, "the menu fades out").toBeGreaterThan(1);
  expect(menuFade[menuFade.length - 1]).toBe(0);
  await expect(first.getByRole("menuitem", { name: "Skip" })).toBeHidden();

  // reduced motion: it opens and closes at once
  await page.emulateMedia({ reducedMotion: "reduce" });
  const still = await foldHeights(page, cardSel); // closes
  expect(between(still.slice(1)), "no movement with reduced motion").toBe(0);
  expect(still[still.length - 1]).toBe(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });

  // --- Mark completed, and undo
  await openCard(first);
  await first.getByRole("button", { name: "Mark completed" }).click();
  await expect(first.getByRole("button", { name: "Save as completed" })).toBeVisible();
  await first.getByRole("button", { name: "Cancel", exact: true }).click(); // backing out records nothing
  await expect(first.getByRole("button", { name: "Mark completed" })).toBeVisible();
  await trainingAgrees(page, "backed out of completing");
  await first.getByRole("button", { name: "Mark completed" }).click();
  await first.getByRole("button", { name: "Save as completed" }).click();
  await expect(first.getByText("Completed", { exact: true })).toBeVisible();
  byDay = await trainingAgrees(page, "completed");
  expect(Object.values(byDay).flat().filter((s) => s === "completed")).toHaveLength(1);
  await calendarAgrees(page, byDay, "completed");
  await openCard(first);
  await first.getByRole("button", { name: "Undo completion" }).click();
  await expect(first.getByText("Planned", { exact: true })).toBeVisible();
  byDay = await trainingAgrees(page, "completion undone");
  expect(Object.values(byDay).flat()).toEqual(["planned", "planned", "planned"]);

  // --- Skip the second, cancel the third
  const second = page.locator("article[data-status]").nth(1);
  await openCard(second);
  await second.getByRole("button", { name: "More actions" }).click();
  await second.getByRole("menuitem", { name: "Skip" }).click();
  await expect(second.getByText("Skipped", { exact: true })).toBeVisible();
  await trainingAgrees(page, "skipped");
  const third = page.locator("article[data-status]").nth(2);
  await openCard(third);
  await third.getByRole("button", { name: "More actions" }).click();
  await third.getByRole("menuitem", { name: "Cancel session" }).click();
  await expect(third.getByText("Cancelled", { exact: true })).toBeVisible();
  byDay = await trainingAgrees(page, "cancelled");
  await expect(page.getByText("0 of 2 marked done by you")).toBeVisible();
  await page.locator("article[data-status]").nth(2).getByRole("button").first().click(); // close
  await page.waitForTimeout(400);
  await shoot(page, "training-states");
  await calendarAgrees(page, byDay, "skipped and cancelled");

  // --- Plan both again
  for (const n of [1, 2]) {
    const card = page.locator("article[data-status]").nth(n);
    await openCard(card);
    await card.getByRole("button", { name: "Plan it again" }).click();
    await expect(card.getByText("Planned", { exact: true })).toBeVisible();
  }
  await trainingAgrees(page, "planned again");

  // --- Edit or reschedule: move the second session to the next day
  const moving = page.locator("article[data-status]").nth(1);
  const from = (await moving.getAttribute("data-date"))!;
  const to = localIso(new Date(new Date(`${from}T12:00:00`).getTime() + 86400000));
  await openCard(moving);
  await moving.getByRole("button", { name: "Edit or reschedule" }).click();
  await expect(moving.getByLabel("Date")).toBeVisible();
  await page.waitForTimeout(400);
  await shoot(page, "training-edit", ["light"]);
  await moving.getByLabel("Date").fill(to);
  await moving.getByLabel(/^Time/).fill("06:30");
  await moving.getByRole("button", { name: "Save changes" }).click();
  await expect(page.locator(`article[data-date="${to}"]`)).toHaveCount(1);
  await expect(page.locator(`article[data-date="${from}"]`)).toHaveCount(0);
  const movedCard = page.locator(`article[data-date="${to}"]`);
  await expect(movedCard.getByText("Edited by you")).toBeVisible();
  await expect(movedCard.getByText(/06:30/).first()).toBeVisible();
  byDay = await trainingAgrees(page, "moved a day later");
  expect(byDay[to]).toEqual(["planned"]);
  await calendarAgrees(page, byDay, "moved");

  // --- Delete, with its confirmation: first keep it, then delete it
  const doomed = page.locator(`article[data-date="${to}"]`);
  await openCard(doomed);
  await doomed.getByRole("button", { name: "More actions" }).click();
  await doomed.getByRole("menuitem", { name: "Delete…" }).click();
  const confirm = doomed.getByRole("group", { name: "Confirm deleting this session" });
  await expect(confirm.getByText("Delete this session?")).toBeVisible();
  await page.waitForTimeout(400);
  await shoot(page, "training-delete", ["light"]);
  await confirm.getByRole("button", { name: "Keep it" }).click();
  await expect(doomed.getByRole("button", { name: "Edit or reschedule" })).toBeVisible();
  await expect(page.locator("article[data-status]")).toHaveCount(3);
  await doomed.getByRole("button", { name: "More actions" }).click();
  await doomed.getByRole("menuitem", { name: "Delete…" }).click();
  await confirm.getByRole("button", { name: "Yes, delete the session" }).click();
  await expect(page.locator("article[data-status]")).toHaveCount(2);
  byDay = await trainingAgrees(page, "deleted");
  expect(byDay[to]).toBeUndefined();
  await calendarAgrees(page, byDay, "deleted");

  // --- Preferences open and close in place
  await page.getByRole("button", { name: "Edit preferences" }).click();
  await expect(page.getByRole("button", { name: "Save preferences" })).toBeVisible();
  await page.waitForTimeout(400);
  await shoot(page, "training-prefs");
  await page.getByRole("region", { name: "Your setup" }).getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Save preferences" })).toBeHidden();

  // --- Week navigation on Training
  const week = page.getByRole("region", { name: /This week|Week of/ });
  await week.getByRole("button", { name: "Next week" }).click();
  await expect(week.getByRole("heading", { name: /^Week of / })).toBeVisible();
  await expect(week.getByText(/nothing planned/)).toBeVisible();
  await expect(page.getByText("Nothing planned in these 7 days.")).toBeVisible();
  await trainingAgrees(page, "next week (empty)");
  await week.getByRole("button", { name: "This week" }).click();
  await expect(page.locator("article[data-status]")).toHaveCount(2);
  await week.getByRole("button", { name: "Previous week" }).click();
  await expect(week.getByText(/nothing planned/)).toBeVisible();
  await week.getByRole("button", { name: "Next week" }).click();
  await expect(week.getByRole("heading", { name: "This week" })).toBeVisible();
  await expect(page.locator("article[data-status]")).toHaveCount(2);

  // a day in the strip opens its session, and closes it again
  const stripDay = week.getByRole("button", { name: /, 1 session/ }).first();
  await stripDay.click();
  await expect(stripDay).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("article[data-status]").first().getByRole("list", { name: "Steps" })).toBeVisible();
  await stripDay.click();
  await expect(stripDay).toHaveAttribute("aria-pressed", "false");

  // --- Calendar: an own session, and its navigation
  await page.goto(`/calendar?date=${to}`);
  await expect(page.getByText("Nothing scheduled on this day.")).toBeVisible();
  await page.getByRole("button", { name: "Add a session" }).click();
  await page.getByLabel("Title").fill("SYNTHETIC own session");
  await page.getByRole("button", { name: "Add to calendar" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /activit/i })).toBeVisible(); // refused empty
  await page.getByLabel("Add your own activity").fill("Backstroke for fun");
  await page.getByRole("button", { name: "Add", exact: true }).nth(1).click();
  await page.waitForTimeout(300);
  await shoot(page, "calendar-add", ["light"]);
  await page.getByRole("button", { name: "Add to calendar" }).click();
  const mine = page.locator("article[data-status]").first();
  await expect(mine.getByText("Created by you")).toBeVisible();
  await expect(mine.getByText("Added by you")).toBeVisible();
  await expect(page.getByRole("button", { name: new RegExp(`^${longDay(to)}, 1 session`) })).toBeVisible();
  const title = page.getByRole("heading", { level: 2 }).first();
  const month = (await title.textContent())!;
  await page.getByRole("button", { name: "Next month" }).click();
  await expect(title).not.toHaveText(month);
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect(title).toHaveText(month);
  await page.getByRole("radio", { name: "Week" }).click();
  const weekTitle = (await title.textContent())!;
  await page.getByRole("button", { name: "Next week" }).click();
  await expect(title).not.toHaveText(weekTitle);
  await expect(page.locator('section[aria-labelledby="calendar-heading"] [data-status]:not(li *)')).toHaveCount(0);
  await page.getByRole("button", { name: "Previous week" }).click();
  await expect(title).toHaveText(weekTitle);
  await page.getByRole("button", { name: "Today" }).click();
  await expect(page.getByRole("button", { name: new RegExp(`^${longDay(today)}(,|$)`) })).toHaveAttribute("aria-pressed", "true");
  await shoot(page, "calendar-week");

  // Training shows the own session too, and everything still agrees
  await page.goto("/training");
  await expect(page.locator("article[data-status]")).toHaveCount(3);
  byDay = await trainingAgrees(page, "own session added");
  expect(byDay[to]).toEqual(["planned"]);
  await calendarAgrees(page, byDay, "own session added");

  // --- Conflicts. A 7-day plan over a week that has one.
  await page.getByLabel("Start date").fill(today);
  await page.getByRole("button", { name: "Plan 7 days" }).click();
  await preview.getByRole("button", { name: "Save to my calendar" }).click();
  const weekClash = preview.getByRole("group", { name: "These dates already have a plan" });
  await expect(weekClash.getByText("These dates already have a plan.")).toBeVisible();
  await expect(weekClash.getByRole("button", { name: "Replace, keep my edited sessions" })).toBeVisible();
  await expect(weekClash.getByRole("button", { name: "Keep the current plan" })).toBeVisible();
  await page.waitForTimeout(400);
  console.log(`CONFLICT week: ${(await weekClash.innerText()).replace(/\n+/g, " | ")}`);
  await weekClash.scrollIntoViewIfNeeded();
  await shoot(page, "conflict-week");
  await weekClash.getByRole("button", { name: "Keep the current plan" }).click();
  await expect(preview.getByRole("button", { name: "Save to my calendar" })).toBeVisible();
  await expect(page.locator("article[data-status]")).toHaveCount(3); // nothing changed
  await preview.getByRole("button", { name: "Save to my calendar" }).click();
  await weekClash.getByRole("button", { name: "Replace, keep my edited sessions" }).click();
  await expect(page.getByText(/Saved \d sessions? to your calendar/)).toBeVisible();
  byDay = await trainingAgrees(page, "week replaced");
  await calendarAgrees(page, byDay, "week replaced");

  // A single session on a day that has one.
  const taken = Object.keys(byDay).sort().find((d) => byDay[d].includes("planned"))!;
  await page.getByLabel("Start date").fill(taken);
  await page.getByRole("button", { name: "Plan one session" }).click();
  await preview.getByRole("button", { name: "Save to my calendar" }).click();
  const dayClash = preview.getByRole("group", { name: "That day already has a session" });
  await expect(dayClash.getByText("That day already has a session.")).toBeVisible();
  await page.waitForTimeout(400);
  console.log(`CONFLICT day: ${(await dayClash.innerText()).replace(/\n+/g, " | ")}`);
  await dayClash.scrollIntoViewIfNeeded();
  await shoot(page, "conflict-day");
  const count = await page.locator("article[data-status]").count();
  await dayClash.getByRole("button", { name: "Don't add it" }).click();
  await expect(preview.getByRole("button", { name: "Save to my calendar" })).toBeVisible();
  await preview.getByRole("button", { name: "Save to my calendar" }).click();
  await dayClash.getByRole("button", { name: "Add this one as well" }).click();
  await expect(page.getByText("Saved 1 session to your calendar.")).toBeVisible();
  await expect(page.locator("article[data-status]")).toHaveCount(count + 1);
  byDay = await trainingAgrees(page, "second session on a day");
  expect(byDay[taken]).toHaveLength(2);
  await calendarAgrees(page, byDay, "second session on a day");
  await shoot(page, "training-two-a-day", ["light"]);
});
