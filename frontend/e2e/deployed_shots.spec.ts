// Pictures of the DEPLOYED site for visual review, at the review widths, light and dark.
// Read-only: it signs in and opens pages; it uploads nothing and starts no analysis. Runs
// only when asked for:
//
//   DEPLOYED=https://aquatrack-web-beta.vercel.app DEPLOYED_EMAIL=... DEPLOYED_PASSWORD=... \
//   DEPLOYED_PATHS="/,/history" DEPLOYED_TAG=a npx playwright test e2e/deployed_shots.spec.ts
//
// The account is a QA account's own; its credentials come from the environment and are
// never written to a file in the repository. Without DEPLOYED_EMAIL the pages are opened
// signed out (for /login and /signup). Images go to docs/private/ui_review/deployed/.
import { mkdirSync } from "node:fs";
import path from "node:path";

import { test } from "@playwright/test";

import { REPO } from "./helpers";

const BASE = (process.env.DEPLOYED ?? "").replace(/\/$/, "");
const EMAIL = process.env.DEPLOYED_EMAIL ?? "";
const PASSWORD = process.env.DEPLOYED_PASSWORD ?? "";
const PATHS = (process.env.DEPLOYED_PATHS ?? "/").split(",").map((p) => p.trim()).filter(Boolean);
const WIDTHS = (process.env.DEPLOYED_WIDTHS ?? "1440,1280,768,390").split(",").map(Number);
const THEMES = (process.env.DEPLOYED_THEMES ?? "light,dark").split(",");
const TAG = process.env.DEPLOYED_TAG ? `-${process.env.DEPLOYED_TAG}` : "";
const OUT = path.join(REPO, "docs/private/ui_review/deployed");

test.skip(!BASE, "no deployed site named");
test.setTimeout(900_000);

test("deployed pages at the review widths, light and dark", async ({ page }) => {
  mkdirSync(OUT, { recursive: true });
  if (EMAIL) {
    await page.goto(`${BASE}/login`);
    await page.getByLabel("Email").fill(EMAIL);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Log in" }).click();
    await page.waitForURL(`${BASE}/`, { timeout: 30_000 });
  }
  else await page.goto(`${BASE}/login`); // an origin to set the theme on
  const problems: string[] = [];
  let at = "";
  page.on("pageerror", (e) => problems.push(`pageerror at ${at}: ${e.message.slice(0, 90)}`));
  page.on("response", (r) => {
    if (r.status() >= 500) problems.push(`${r.status()} ${new URL(r.url()).pathname}`);
  });
  for (const theme of THEMES) {
    await page.evaluate((t) => localStorage.setItem("aquatrack-theme", t), theme);
    for (const route of PATHS) {
      const name = route.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "-") || "home";
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
        at = `${route} @${width} ${theme}`;
        await page.goto(`${BASE}${route}`);
        await page.waitForTimeout(3500);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        if (overflow > 1) problems.push(`OVERFLOW ${route} @${width} ${theme}: ${overflow}px`);
        await page.screenshot({
          path: path.join(OUT, `${name}${TAG}-${theme}-${width}.png`),
          fullPage: true,
          animations: "disabled",
        });
      }
    }
  }
  for (const p of problems) console.log(p);
});
