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
  await page.locator(".topbar-actions .topbar-menu-summary").click();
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

test("context bar entries open their records from the mission editor", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-app.html");
  await page.locator('[data-open="published-set"]').click();
  await page.locator('[data-edit="missions:0"]').click();
  await expect(page.locator(".mission-editor")).toBeVisible();

  const armyLeaf = page.locator('.context-item[data-section="armies"][data-key="guards"]');
  await armyLeaf.hover();
  await expect.poll(() => armyLeaf.evaluate(element => getComputedStyle(element, "::after").content)).toContain("↗");
  await armyLeaf.click();
  await expect(page.locator(".army-editor")).toBeVisible();
  await expect(page.locator('.context-item[data-section="armies"][data-key="guards"]')).toHaveClass(/is-active/);

  await page.locator('.context-toggle[data-section="quests"][data-key="find-key"]').click();
  await expect(page.getByRole("heading", { name: "Find the Key", level: 1 })).toBeVisible();
  await expect(page.locator('.context-toggle[data-section="quests"][data-key="find-key"]')).toHaveClass(/is-active/);

  const dialogueLeaf = page.locator('.context-item[data-section="dialogues"][data-key="elder-intro"]');
  await dialogueLeaf.click();
  await expect(page.locator('.context-item[data-section="dialogues"][data-key="elder-intro"]')).toHaveClass(/is-active/);
  await expect(page.locator(".advanced-editor-content")).toBeVisible();
});
