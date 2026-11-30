// The public entry of the app still loads after an integration: what a signed-out visitor
// gets at "/", without page errors. On this branch that is the log-in page; a separate public
// landing page is another branch's work and is not part of this check.
import { expect, test } from "@playwright/test";

test("the entry page loads for a signed-out visitor", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const response = await page.goto("/");
  expect(response?.status()).toBeLessThan(400);
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByLabel("Email")).toBeVisible();
  expect(errors).toEqual([]);
});
