import { expect, test } from "@playwright/test";

/**
 * Screenshot baselines for the main creative surfaces (desktop only).
 * Baselines live next to this spec (visual.spec.ts-snapshots/) and are
 * regenerated with: npx playwright test visual --update-snapshots
 * Small pixel tolerance absorbs font-antialiasing variation between machines.
 */
test("dashboard visual baseline", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop" || process.platform !== "win32") return;
  await page.goto("/tests/e2e/harness-app.html");
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#app")).toHaveScreenshot("dashboard.png", { animations: "disabled", maxDiffPixelRatio: 0.02 });
});

test("guided dialogue visual baseline", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop" || process.platform !== "win32") return;
  await page.goto("/tests/e2e/harness-editor.html?type=dialogues&mode=guided");
  await expect(page.locator("#app .guided-editor")).toBeVisible();
  await expect(page.locator("#app")).toHaveScreenshot("dialogue-guided.png", { animations: "disabled", maxDiffPixelRatio: 0.02 });
});

test("full mission editor visual baseline", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop" || process.platform !== "win32") return;
  await page.goto("/tests/e2e/harness-editor.html?type=missions&mode=full");
  await expect(page.locator("#app .workspace-main")).toBeVisible();
  await expect(page.locator("#app")).toHaveScreenshot("mission-full.png", { animations: "disabled", maxDiffPixelRatio: 0.02 });
});

test("full army editor visual baseline", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop" || process.platform !== "win32") return;
  await page.goto("/tests/e2e/harness-editor.html?type=armies&mode=full");
  await expect(page.locator("#app .workspace-main")).toBeVisible();
  await expect(page.locator("#app")).toHaveScreenshot("army-full.png", { animations: "disabled", maxDiffPixelRatio: 0.02 });
});

test("dashboard mobile visual baseline", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "mobile" || process.platform !== "win32") return;
  await page.goto("/tests/e2e/harness-app.html");
  await expect(page.locator("#app")).toBeVisible();
  await expect(page.locator("#app")).toHaveScreenshot("dashboard-mobile.png", { animations: "disabled", maxDiffPixelRatio: 0.02 });
});

test("guided dialogue mobile visual baseline", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "mobile" || process.platform !== "win32") return;
  await page.goto("/tests/e2e/harness-editor.html?type=dialogues&mode=guided");
  await expect(page.locator("#app .guided-editor")).toBeVisible();
  await expect(page.locator("#app")).toHaveScreenshot("dialogue-guided-mobile.png", { animations: "disabled", maxDiffPixelRatio: 0.02 });
});
