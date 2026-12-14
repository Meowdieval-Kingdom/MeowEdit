import { expect, test } from "@playwright/test";

test("guided step stays near the top and does not move vertically when context folds", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-editor.html?type=missions&mode=guided");
  const step = page.locator(".mission-guided-screen");
  await expect(step).toBeVisible();
  const before = await step.boundingBox();
  expect(before!.y).toBeLessThan(400);

  await page.locator('[data-action="toggle-context"]').first().click();
  await expect(page.locator(".app-layout.context-collapsed")).toHaveCount(1);
  const after = await step.boundingBox();
  expect(Math.abs(after!.y - before!.y)).toBeLessThan(10);
});

test("switching tabs keeps their order and marks the active context branch", async ({ page }) => {
  await page.goto("/tests/e2e/harness-editor.html");
  await expect(page.locator(".editor-tab")).toHaveCount(4);
  await page.locator('.editor-tab[data-key="find-key"]').click();
  await expect(page.locator(".editor-tab").first()).toHaveAttribute("data-key", "elder-intro");
  await expect(page.locator('.editor-tab[data-key="find-key"]')).toHaveClass(/is-active/);
  await expect(page.locator('.context-toggle[data-group="missions"]')).toHaveClass(/has-active/);
});

test("mobile context starts folded and opens as an overlay", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "mobile") return;
  await page.goto("/tests/e2e/harness-editor.html?type=missions&mode=guided");
  await expect(page.locator(".app-layout.context-collapsed")).toHaveCount(1);
  const sidebar = page.locator(".context-sidebar");
  expect(await sidebar.boundingBox()).toBeNull();
  await page.locator('[data-action="toggle-context"]').first().click();
  await expect(page.locator(".app-layout.context-collapsed")).toHaveCount(0);
  const opened = await sidebar.boundingBox();
  expect(opened).not.toBeNull();
  expect(opened!.x).toBeGreaterThanOrEqual(0);
});

test("hovering a battle node links its army in context", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-editor.html?type=missions&mode=full");
  const node = page.locator('[data-mission-node][data-node-id="battle-1"]');
  await expect(node).toBeVisible();
  await node.hover();
  await expect(page.locator('.context-sidebar .is-linked[data-key="guards"]')).toBeVisible();
});

test("hovering a context army links its battle node on the map", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-editor.html?type=missions&mode=full");
  const entry = page.locator('.context-sidebar .context-item[data-key="guards"]');
  await expect(entry).toBeVisible();
  await entry.hover();
  await expect(page.locator('[data-mission-node][data-node-id="battle-1"]')).toHaveClass(/is-linked/);
});

test("dragging an army placement to an empty cell moves it", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-editor.html?type=armies&mode=full");
  const placement = page.locator("[data-army-placement]").first();
  await expect(placement).toBeVisible();
  const beforeTitle = await placement.getAttribute("title");
  const target = page.locator('[data-army-cell][data-x="2"][data-y="2"]');
  await expect(target).toBeVisible();
  const placementBox = (await placement.boundingBox())!;
  const targetBox = (await target.boundingBox())!;
  await page.mouse.move(placementBox.x + placementBox.width / 2, placementBox.y + placementBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(targetBox.x + targetBox.width / 2, targetBox.y + targetBox.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(placement).toHaveAttribute("title", /Cell 3, 3/);
  expect(beforeTitle).not.toContain("Cell 3, 3");
});

test("dragging a mission plug to an already-connected node reports the duplicate", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-editor.html?type=missions&mode=full");
  const output = page.locator('[data-mission-port="output"][data-node-id="battle-1"]');
  const input = page.locator('[data-mission-port="input"][data-node-id="start"]');
  await output.scrollIntoViewIfNeeded();
  await expect(output).toBeVisible();
  const outBox = (await output.boundingBox())!;
  const inBox = (await input.boundingBox())!;
  await page.mouse.move(outBox.x + outBox.width / 2, outBox.y + outBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(inBox.x + inBox.width / 2, inBox.y + inBox.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(page.locator(".toast")).toContainText("already connected");
});

test("dragging a mission node on the canvas moves it", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-editor.html?type=missions&mode=full");
  const node = page.locator('[data-mission-node][data-node-id="battle-1"]');
  await node.scrollIntoViewIfNeeded();
  await expect(node).toBeVisible();
  const select = node.locator(".mission-node-select");
  const beforeLabel = await select.getAttribute("aria-label");
  await node.evaluate(nodeElement => {
    const canvas = document.querySelector<HTMLElement>("[data-mission-canvas]")!;
    const rect = canvas.getBoundingClientRect();
    const snap = Number(canvas.dataset.snap ?? 120);
    const offsetX = Number(canvas.dataset.offsetX ?? 0);
    const offsetY = Number(canvas.dataset.offsetY ?? 0);
    const dataTransfer = new DataTransfer();
    nodeElement.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
    const clientX = rect.left + offsetX + snap + 10;
    const clientY = rect.top + offsetY - snap + 10;
    canvas.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer, clientX, clientY }));
    canvas.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer, clientX, clientY }));
  });
  await expect(select).toHaveAttribute("aria-label", /grid cell 1, 1/);
  expect(beforeLabel).toContain("grid cell 1, 0");
});

test("moving a connected node far repaints its route with a draggable corner", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-editor.html?type=missions&mode=full");
  const node = page.locator('[data-mission-node][data-node-id="battle-1"]');
  await node.scrollIntoViewIfNeeded();
  await expect(node).toBeVisible();
  await node.evaluate(nodeElement => {
    const canvas = document.querySelector<HTMLElement>("[data-mission-canvas]")!;
    const rect = canvas.getBoundingClientRect();
    const snap = Number(canvas.dataset.snap ?? 120);
    const offsetX = Number(canvas.dataset.offsetX ?? 0);
    const offsetY = Number(canvas.dataset.offsetY ?? 0);
    const dataTransfer = new DataTransfer();
    nodeElement.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
    const clientX = rect.left + offsetX + snap + 10;
    const clientY = rect.top + offsetY - 2 * snap + 10;
    canvas.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer, clientX, clientY }));
    canvas.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer, clientX, clientY }));
  });
  await expect(node.locator(".mission-node-select")).toHaveAttribute("aria-label", /grid cell 1, 2/);

  const handle = page.locator(".mission-route-point").first();
  await expect(handle).toBeVisible();
  const beforeStyle = await handle.getAttribute("style");
  await handle.evaluate(handleElement => {
    const canvas = document.querySelector<HTMLElement>("[data-mission-canvas]")!;
    const rect = canvas.getBoundingClientRect();
    const snap = Number(canvas.dataset.snap ?? 120);
    const offsetX = Number(canvas.dataset.offsetX ?? 0);
    const offsetY = Number(canvas.dataset.offsetY ?? 0);
    const left = Number.parseInt(handleElement.style.left, 10);
    const currentX = Math.round((left - offsetX) / snap);
    const targetX = currentX === 0 ? 1 : 0;
    const dataTransfer = new DataTransfer();
    handleElement.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
    const clientX = rect.left + offsetX + targetX * snap + 10;
    const clientY = rect.top + offsetY - snap + 10;
    canvas.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer, clientX, clientY }));
    canvas.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer, clientX, clientY }));
  });
  await expect(handle).not.toHaveAttribute("style", beforeStyle ?? "");
});

test("clicking a context leaf does not fold its group", async ({ page }, testInfo) => {
  if (testInfo.project.name !== "desktop") return;
  await page.goto("/tests/e2e/harness-editor.html");
  const group = page.locator('[data-context-group="missions"]');
  await expect(group).toBeVisible();
  await page.locator('.context-item').filter({ hasText: "Village Guards" }).first().click();
  await expect(page.locator('.context-toggle[data-group="missions"]')).toHaveAttribute("aria-expanded", "true");
  await expect(group).toBeVisible();
});
