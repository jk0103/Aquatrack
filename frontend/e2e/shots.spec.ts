// Screenshots of chosen pages at the widths the redesign is reviewed at. Runs only when
// asked for, against the local emulators:
//
//   SHOTS="/,/history" SHOT_ACCOUNT=/path/account.json E2E_PORT=3217 npx playwright test e2e/shots.spec.ts
//
// SHOT_ACCOUNT is a seeded emulator account ({ email, password }) or "new" for a fresh
// account with no uploads (signed up and onboarded here). SHOT_WIDTHS defaults to
// "1440,1280,768,390"; SHOT_TAG is added to the file names. Images go to
// docs/private/ui_review/shots/ (ignored by git). No model is called.
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { test } from "@playwright/test";

import { newSwimmer, onboard, REPO, signIn, signUp } from "./helpers";

const PATHS = (process.env.SHOTS ?? "").split(",").map((p) => p.trim()).filter(Boolean);
const ACCOUNT = process.env.SHOT_ACCOUNT ?? "";
const WIDTHS = (process.env.SHOT_WIDTHS ?? "1440,1280,768,390").split(",").map(Number);
const TAG = process.env.SHOT_TAG ? `-${process.env.SHOT_TAG}` : "";
const OUT = path.join(REPO, "docs/private/ui_review/shots");

test.skip(PATHS.length === 0, "no pages asked for");
test.setTimeout(240_000);

test("pages at the review widths", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  if (ACCOUNT === "new") {
    const swimmer = newSwimmer();
    await signUp(page, swimmer);
    await onboard(page);
  } else if (ACCOUNT && existsSync(ACCOUNT)) {
    const stored = JSON.parse(readFileSync(ACCOUNT, "utf8"));
    await signIn(page, { email: stored.email, password: stored.password, name: "" });
  }
  for (const route of PATHS) {
    const name = route.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-") || "home";
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      await page.goto(route);
      // Firestore keeps a connection open, so the network never goes idle: wait for the
      // data and the entrance animations instead.
      await page.waitForTimeout(2500);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      if (overflow > 1) console.log(`OVERFLOW ${route} @${width}: ${overflow}px`);
      await page.screenshot({
        path: path.join(OUT, `${name}${TAG}-${width}.png`),
        fullPage: true,
        animations: "disabled", // a full-page capture restarts CSS animations mid-draw
      });
    }
  }
});
