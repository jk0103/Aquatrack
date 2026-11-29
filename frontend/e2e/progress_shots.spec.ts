// Review pictures and layout checks of the Progress page in its data states. Runs only when
// PROGRESS_SHOTS is set, against the local emulators:
//
//   PROGRESS_SHOTS=1 SHOT_ACCOUNT=/path/many.json SHOT_ONE=/path/one.json E2E_PORT=3217 \
//     npx playwright test e2e/progress_shots.spec.ts --output=<dir>
//
// SHOT_ACCOUNT is a seeded account with several analyses, SHOT_ONE one with a single
// analysed swim ({ email, password }); the empty state signs up a new account here. All of
// it is the accounts' own stored data: nothing is trimmed or injected in the browser.
// Pictures go to docs/private/ui_review/shots/progress-9k-*.png (ignored by git).
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { newSwimmer, onboard, REPO, signIn, signUp } from "./helpers";

const OUT = path.join(REPO, "docs/private/ui_review/shots");
const WIDTHS = [1440, 1280, 768, 390];
test.skip(!process.env.PROGRESS_SHOTS, "only on request");
test.setTimeout(300_000);

const account = (file: string) => {
  const stored = JSON.parse(readFileSync(file, "utf8"));
  return { email: stored.email, password: stored.password, name: "" };
};

async function open(page: Page, width: number, dark = false) {
  await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
  await page.goto("/progress");
  await expect(page.getByText("Training you recorded")).toBeVisible();
  await page.waitForTimeout(2000); // data, the stack placement and the entrance animations
  await page.locator("html").evaluate((el, on) => el.classList.toggle("dark", on), dark);
  await page.waitForTimeout(200);
}

const shot = (page: Page, name: string, full = true) =>
  page.screenshot({
    path: path.join(OUT, `progress-9k-${name}.png`),
    fullPage: full,
    // a full-page capture restarts CSS animations; show them finished instead
    animations: full ? "disabled" : "allow",
  });

async function noOverflow(page: Page, what: string) {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, `horizontal overflow, ${what}`).toBeLessThanOrEqual(1);
}

// The composition check, on a wide screen. Top-level cards are read in page order; a card
// as wide as the page ends a band. Inside a band of side-by-side cards:
//   - the cards together span the page's width (no row that covers only half of it),
//   - every column starts at the same height,
//   - no column ends more than 120 px above the tallest one (no hole beside a tall card),
//   - cards stacked in one column sit a normal gap apart.
async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const main = document.querySelector("main")!;
    const sel = ".aq-card, .aq-card-tint, .aq-hero, section.glass";
    const cards = [...main.querySelectorAll<HTMLElement>(sel)]
      .filter((el) => !el.parentElement!.closest(sel))
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { l: r.left, r: r.right, t: r.top + scrollY, b: r.bottom + scrollY };
      })
      .filter((c) => c.r - c.l > 0 && c.b - c.t > 0)
      .sort((a, b) => a.t - b.t || a.l - b.l);
    const left = Math.min(...cards.map((c) => c.l));
    const right = Math.max(...cards.map((c) => c.r));
    const full = (c: (typeof cards)[number]) => c.r - c.l > (right - left) * 0.95;
    const bands: (typeof cards)[] = [];
    let band: typeof cards = [];
    for (const c of cards) {
      if (full(c)) {
        if (band.length) bands.push(band);
        band = [];
      } else band.push(c);
    }
    if (band.length) bands.push(band);
    const out: string[] = [];
    bands.forEach((b, n) => {
      // one band may hold several rows of tiles: split where a row starts below the last
      const rows: (typeof cards)[] = [];
      for (const c of b) {
        const row = rows[rows.length - 1];
        const columnOf = row?.some((o) => Math.abs(o.l - c.l) < 4);
        const below = row && c.t >= Math.max(...row.map((o) => o.b)) - 1;
        if (!row || (below && !columnOf && Math.abs(c.l - left) < 4)) rows.push([c]);
        else row.push(c);
      }
      rows.forEach((row, k) => {
        const name = `band ${n + 1} row ${k + 1}`;
        const columns = new Map<number, typeof cards>();
        for (const c of row) {
          const key = [...columns.keys()].find((x) => Math.abs(x - c.l) < 4) ?? c.l;
          columns.set(key, [...(columns.get(key) ?? []), c]);
        }
        const covered = [...columns.values()].reduce(
          (sum, col) => sum + Math.max(...col.map((c) => c.r - c.l)),
          0,
        );
        if (covered < (right - left) * 0.9)
          out.push(`${name}: cards cover ${Math.round(covered)} of ${Math.round(right - left)} px`);
        const tops = [...columns.values()].map((col) => Math.min(...col.map((c) => c.t)));
        const ends = [...columns.values()].map((col) => Math.max(...col.map((c) => c.b)));
        if (Math.max(...tops) - Math.min(...tops) > 4)
          out.push(`${name}: columns start at different heights`);
        if (Math.max(...ends) - Math.min(...ends) > 120)
          out.push(
            `${name}: a ${Math.round(Math.max(...ends) - Math.min(...ends))} px hole beside the tallest column`,
          );
        for (const col of columns.values())
          col.slice(1).forEach((c, i) => {
            if (c.t - col[i].b > 40) out.push(`${name}: a ${Math.round(c.t - col[i].b)} px gap in a column`);
          });
      });
    });
    return out;
  });
}
const balanced = async (page: Page, what: string) =>
  expect(await layoutProblems(page), `layout at 1440, ${what}`).toEqual([]);

async function everyWidth(page: Page, state: string) {
  for (const dark of [false, true])
    for (const width of WIDTHS) {
      await open(page, width, dark);
      await noOverflow(page, `${state} @${width}${dark ? " dark" : ""}`);
      if (width === 1440 && !dark) await balanced(page, state);
      await shot(page, `${state}-${dark ? "dark-" : ""}${width}`);
    }
}

test.beforeAll(() => mkdirSync(OUT, { recursive: true }));

test("several analyses: trends, switches, tooltips", async ({ page }) => {
  await signIn(page, account(process.env.SHOT_ACCOUNT!));
  await everyWidth(page, "many");

  // The check itself is checked: recreate the two defects it exists for and see them found.
  await open(page, 1440);
  await page.getByRole("radiogroup", { name: "Measurement" }).evaluate((el) => {
    el.style.width = "50%"; // a tile row that covers half the page
  });
  expect((await layoutProblems(page)).join("; ")).toMatch(/cards cover/);
  await open(page, 1440);
  await page.locator("[data-balanced] > div").last().evaluate((el) => {
    for (const c of [...el.children].slice(1)) (c as HTMLElement).style.display = "none";
    (el.firstElementChild as HTMLElement).style.height = "120px"; // a short card beside a tall stack
    (el.firstElementChild as HTMLElement).style.overflow = "hidden";
  });
  expect((await layoutProblems(page)).join("; ")).toMatch(/hole beside/);

  await open(page, 1280);
  const chart = page.locator("svg[role=img][tabindex]");
  await chart.scrollIntoViewIfNeeded();
  const box = (await chart.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.2, box.y + 80);
  await page.waitForTimeout(400);
  await shot(page, "many-hover-1280", false);
  await page.mouse.click(box.x + box.width * 0.2, box.y + 80);
  await expect(page.locator("tr[data-selected=true]")).toHaveCount(1);
  await page.waitForTimeout(300);
  await shot(page, "many-selected-1280", false);
  await page.getByRole("radio", { name: /Body line/ }).click();
  await expect(page.getByRole("heading", { name: "Body line angle" })).toBeVisible();
  await page.waitForTimeout(1200);
  await shot(page, "many-bodyline-1280");
  // the other comparable group: its own swims, never on the first group's line
  await page.getByRole("radio", { name: /53\/min/ }).click();
  await page.waitForTimeout(1200);
  await noOverflow(page, "second group @1280");
  await shot(page, "many-group2-1280");

  // a phone: a tap on the chart selects the swim and shows its value
  await open(page, 390);
  const small = page.locator("svg[role=img][tabindex]");
  await small.scrollIntoViewIfNeeded();
  const b = (await small.boundingBox())!;
  await page.mouse.click(b.x + b.width * 0.3, b.y + 80);
  await expect(page.getByRole("status").filter({ hasText: /\d/ }).first()).toBeVisible();
  await page.waitForTimeout(300);
  await shot(page, "many-tap-390", false);
  await noOverflow(page, "after a tap @390");
});

test("one analysis: that swim's measurement set, limited and missing marked", async ({ page }) => {
  test.skip(!process.env.SHOT_ONE, "no one-analysis account given");
  await signIn(page, account(process.env.SHOT_ONE!));
  await everyWidth(page, "one");

  await open(page, 1440);
  const set = page.getByRole("region", { name: "This swim's measurements" });
  await expect(set.locator("svg[role=img][tabindex]")).toHaveCount(0); // no one-dot chart
  await expect(page.locator("svg[role=img][tabindex]")).toHaveCount(0);
  const limited = set.locator("[data-status=limited]");
  await expect(limited.first()).toContainText("Limited");
  const missing = set.locator("[data-status=unavailable]");
  if ((await missing.count()) > 0) {
    await expect(missing.first()).toContainText("—");
    await expect(missing.first()).toContainText("Not measurable");
  }
  await set.getByRole("button", { name: /Why some are limited or missing/ }).click();
  await page.waitForTimeout(500);
  await set.scrollIntoViewIfNeeded();
  await shot(page, "one-limited-1440");
});

test("no analyses: the starting state", async ({ page }) => {
  await signUp(page, newSwimmer());
  await onboard(page);
  await everyWidth(page, "zero");
  await expect(page.getByRole("link", { name: "Analyze a swim" }).first()).toBeVisible();
});
