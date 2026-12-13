import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * Accessibility smoke checks (WCAG 2 A/AA) on the main surfaces.
 * Only serious/critical violations fail: the editor is a dense professional
 * tool, so moderate findings are tracked here as regression signal, not gates.
 */
async function expectNoSeriousA11y(page: import("@playwright/test").Page, label: string, exclude?: string, info?: import("@playwright/test").TestInfo): Promise<void> {
  const builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]);
  // The guided dialogue map is dimmed + inert while writing (inactive UI
  // component, exempt from contrast rules); the same content is reachable
  // in the Preview step and the full editor.
  if (exclude) builder.exclude(exclude);
  const results = await builder.analyze();
  for (const violation of results.violations) {
    if (violation.impact === "moderate" || violation.impact === "minor")
      info?.annotations.push({ type: `axe-${violation.impact}`, description: `${violation.id}: ${violation.nodes.length} node(s)` });
  }
  const blocking = results.violations.filter(violation => violation.impact === "serious" || violation.impact === "critical");
  expect(
    blocking.map(violation => `${violation.id}: ${violation.nodes.slice(0, 3).map(node => `${node.target.join(" ")} (${(node.failureSummary ?? "").split("\n").slice(-1)[0]?.trim() ?? ""})`).join("; ")}`),
    `${label} serious/critical a11y violations`
  ).toEqual([]);
}

test("dashboard has no serious accessibility violations", async ({ page }, testInfo) => {
  await page.goto("/tests/e2e/harness-app.html");
  await expect(page.locator("#app")).toBeVisible();
  await expectNoSeriousA11y(page, "dashboard", undefined, testInfo);
});

for (const type of ["dialogues", "missions", "armies", "quests"] as const) {
  test(`${type} editor (full) has no serious accessibility violations`, async ({ page }, testInfo) => {
    await page.goto(`/tests/e2e/harness-editor.html?type=${type}&mode=full`);
    await expect(page.locator("#app .workspace-main")).toBeVisible();
    await expectNoSeriousA11y(page, `${type} full editor`, undefined, testInfo);
  });
}

test("dialogue guided editor has no serious accessibility violations", async ({ page }, testInfo) => {
  await page.goto("/tests/e2e/harness-editor.html?type=dialogues&mode=guided");
  await expect(page.locator("#app .guided-editor")).toBeVisible();
  await expectNoSeriousA11y(page, "dialogue guided editor", ".guided-map-context", testInfo);
});
