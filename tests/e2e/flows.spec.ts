import { expect, test } from "@playwright/test";

/**
 * End-to-end flow tests against the stubbed Bridge harness:
 * publish round-trip, transfer-dialog file import, and keyboard flow.
 */
test("publishes a valid set through the stubbed bridge", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  page.on("dialog", dialog => void dialog.accept());
  await page.goto("/tests/e2e/harness-app.html");
  await page.locator('[data-open="published-set"]').click();
  await expect(page.locator("[data-publish]")).toBeVisible();
  await page.locator("[data-publish]").click();
  await expect(page.locator("[data-status]")).toContainText("Published published-set-deadbeefcafe1234", { timeout: 10000 });
});

test("imports a workspace JSON through the transfer dialog", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-editor.html?type=armies&mode=full");
  await expect(page.locator("#app .workspace-main")).toBeVisible();
  await page.locator('[data-action="open-transfer"]').click();
  await page.locator("#transfer-file").setInputFiles({
    name: "workspace.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      format: "meowedit-workspace",
      armies: [{ id: "e2e-army", name: "E2E Army", previewFloor: 1, units: [], spellIds: [], blessingIds: [] }]
    }))
  });
  await expect(page.locator(".toast")).toContainText("Imported 1 content item");
});

test("tabbing through guided quest basics moves in field order", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-editor.html?type=quests&mode=guided");
  const title = page.locator('[data-bind="definition.title"]');
  await expect(title).toBeVisible();
  await title.focus();
  await page.keyboard.press("Tab");
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.bind ?? "")).toBe("definition.sourceKind");
  await page.keyboard.press("Tab");
  await expect.poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.bind ?? "")).toBe("definition.description");
});
