// Home at every data volume: an account with many analysed swims, one with a single analysed
// swim, and a new one with nothing. Screenshots at the four review widths, light and dark,
// plus two checks: no horizontal overflow anywhere, and on the one-analysis account at
// 1440x900 the cards reach well down the screen (Home must not look unfinished with one swim).
// Runs only when asked for, against the local emulators:
//
//   HOME_SHOTS=1 HOME_MANY=/path/stage_account.json HOME_ONE=/path/qa_small_account.json \
//     E2E_PORT=3217 npx playwright test e2e/home_shots.spec.ts --output=<dir>
//
// The account files hold { email, password } of seeded emulator accounts; a state whose file
// is missing is skipped. Images go to docs/private/ui_review/home/ (ignored by git). No
// model is called.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Browser, type Page } from "@playwright/test";

import { newSwimmer, onboard, REPO, signIn, signUp, type Swimmer } from "./helpers";

const OUT = path.join(REPO, "docs/private/ui_review/home");
const TAG = process.env.HOME_TAG ? `-${process.env.HOME_TAG}` : "";
const WIDTHS = (process.env.HOME_WIDTHS ?? "1440,1280,768,390").split(",").map(Number);
const SCHEMES = (process.env.HOME_SCHEMES ?? "light,dark").split(",") as ("light" | "dark")[];

test.skip(process.env.HOME_SHOTS !== "1", "Home screenshots not requested");
test.setTimeout(600_000);

function stored(file: string | undefined): Swimmer | null {
  if (!file || !existsSync(file)) return null;
  const a = JSON.parse(readFileSync(file, "utf8"));
  return { email: a.email, password: a.password, name: "" };
}

async function shoot(page: Page, state: string, scheme: string) {
  for (const width of WIDTHS) {
    const height = width < 600 ? 844 : 900;
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Welcome back/ })).toBeVisible();
    await expect(page.getByText("Loading your training…")).toHaveCount(0);
    // Firestore keeps a connection open, so the network never goes idle: wait for the data
    // (advice, progress, frames) and the entrance animations instead.
    await page.waitForTimeout(3000);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, `${state} ${scheme} @${width}: horizontal overflow`).toBeLessThanOrEqual(1);
    if (state === "one" && width === 1440) {
      const bottom = await page.evaluate(() =>
        Math.max(
          ...[...document.querySelectorAll("main .aq-card, main .aq-card-tint")].map(
            (el) => el.getBoundingClientRect().bottom + window.scrollY,
          ),
        ),
      );
      expect(bottom, "one analysis @1440x900: the last card's bottom edge").toBeGreaterThanOrEqual(
        0.7 * height,
      );
    }
    await page.screenshot({ path: path.join(OUT, `${state}-${scheme}-${width}${TAG}-fold.png`), animations: "disabled" });
    await page.screenshot({
      path: path.join(OUT, `${state}-${scheme}-${width}${TAG}.png`),
      fullPage: true,
      animations: "disabled",
    });
  }
}

async function withAccount(
  browser: Browser,
  scheme: "light" | "dark",
  run: (page: Page) => Promise<void>,
) {
  const context = await browser.newContext();
  await context.addInitScript((s) => localStorage.setItem("aquatrack-theme", s), scheme);
  const page = await context.newPage();
  try {
    await run(page);
  } finally {
    await context.close();
  }
}

for (const [state, file] of [
  ["many", process.env.HOME_MANY],
  ["one", process.env.HOME_ONE],
] as const) {
  test(`Home with ${state} analysed: four widths, light and dark`, async ({ browser }) => {
    const account = stored(file);
    test.skip(!account, `no account file for "${state}"`);
    mkdirSync(OUT, { recursive: true });
    for (const scheme of SCHEMES)
      await withAccount(browser, scheme, async (page) => {
        await signIn(page, account!);
        await shoot(page, state, scheme);
      });
  });
}

test("Home with nothing: four widths, light and dark", async ({ browser }) => {
  mkdirSync(OUT, { recursive: true });
  const swimmer = newSwimmer();
  let made = false;
  for (const scheme of SCHEMES)
    await withAccount(browser, scheme, async (page) => {
      if (!made) {
        await signUp(page, swimmer);
        await onboard(page);
        made = true;
      } else await signIn(page, swimmer);
      await expect(page.getByText("No swims yet.")).toBeVisible();
      await expect(page.getByText(/example|sample|demo/i)).toHaveCount(0);
      await shoot(page, "none", scheme);
    });
});
