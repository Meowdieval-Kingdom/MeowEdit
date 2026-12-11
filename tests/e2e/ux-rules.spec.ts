import { expect, test, type Page, type TestInfo } from "@playwright/test";

/**
 * E2E coverage for the editor's confirmed UX design rules (A–F).
 *
 * These tests encode the product owner's rules as executable checks. They use the
 * existing editor harness (tests/e2e/harness-editor.ts) and the shared fixture at
 * contract/content/fixtures/valid-set.fixture.json, which links:
 *   mission "first-mission" -> quest "find-key" -> dialogue "elder-intro"
 *   mission "first-mission" -> army "guards"
 *
 * Rule F (viewports): layout-heavy rules run on desktop; the failure rules that
 * matter most on small screens also run on mobile. Tablet is covered by desktop.
 */

const TYPES = ["missions", "quests", "dialogues", "armies"] as const;
type ContentType = (typeof TYPES)[number];

const SECTION_NAV = ".advanced-section-nav";
const isDesktop = (info: TestInfo) => info.project.name === "desktop";

async function openFull(page: Page, type: ContentType): Promise<void> {
  await page.goto(`/tests/e2e/harness-editor.html?type=${type}&mode=full`);
  await expect(page.locator("#app .workspace-main")).toBeVisible();
  await expect(page.locator(SECTION_NAV)).toBeVisible();
}

async function openGuided(page: Page, type: ContentType): Promise<void> {
  await page.goto(`/tests/e2e/harness-editor.html?type=${type}&mode=guided`);
  await expect(page.locator("#app .guided-editor")).toBeVisible();
}

/** Ids of the top-level advanced sections for a content type (the jump targets). */
async function navSections(page: Page): Promise<string[]> {
  return page.locator(`${SECTION_NAV} button[data-section]`).evaluateAll(buttons =>
    buttons.map(button => (button as HTMLElement).dataset.section ?? "").filter(Boolean));
}

test.describe("UX design rules", () => {
  // ── Rule A ──────────────────────────────────────────────────────────────────
  test("Rule A — advanced mode is structured and consistent across content types", async ({ page }, info) => {
    if (!isDesktop(info)) return;

    const navTops: string[] = [];
    const firstSections: string[] = [];

    for (const type of TYPES) {
      await openFull(page, type);

      const nav = page.locator(SECTION_NAV);
      // Always-visible section nav: pinned to the top while scrolling.
      const position = await nav.evaluate(element => getComputedStyle(element).position);
      expect(["sticky", "fixed"], `${type}: section nav must stay visible`).toContain(position);
      navTops.push(await nav.evaluate(element => getComputedStyle(element).top));

      const buttons = nav.locator("button[data-section]");
      const count = await buttons.count();
      expect(count, `${type}: every section needs a nav entry`).toBeGreaterThanOrEqual(4);
      firstSections.push((await buttons.first().getAttribute("data-section")) ?? "");

      // One-click reachability of every section, and no layout shift of the nav.
      const startBox = (await nav.boundingBox())!;
      for (let index = 0; index < count; index++) {
        const button = buttons.nth(index);
        const sectionId = (await button.getAttribute("data-section"))!;
        await button.click();
        await expect(page.locator(`#${sectionId}`), `${type}: ${sectionId} reachable in one click`)
          .toBeInViewport({ timeout: 6000 });
      }
      // No layout shift: the nav keeps its size and stays pinned after jumping through
      // every section (its y legitimately pins to the top once the page scrolls).
      const endBox = (await nav.boundingBox())!;
      expect(Math.abs(endBox.width - startBox.width), `${type}: nav width must not shift`).toBeLessThan(2);
      expect(Math.abs(endBox.height - startBox.height), `${type}: nav height must not shift`).toBeLessThan(2);
      await expect(nav).toBeInViewport();
    }

    // Consistency: the same nav component, pinned at the same offset, leading with
    // each type's identity section (Basics / Details / Sequence / Basics).
    expect(new Set(navTops).size, "section nav offset must be identical across types").toBe(1);
    expect(firstSections).toEqual(["mission-basics", "quest-details", "dialogue-sequence", "army-identity"]);
  });

  // ── Rule B ──────────────────────────────────────────────────────────────────
  test("Rule B — guided mode focuses on relevant fields with the rest expandable inline", async ({ page }, info) => {
    if (!isDesktop(info)) return;
    await openGuided(page, "dialogues");
    await expect(page.locator(".guided-step-heading h1")).toHaveText("Speaker");

    // Required fields are always shown (no interaction needed).
    await expect(page.locator('.guided-editor [data-bind="nodes.0.speakers.0.unitId"]')).toBeVisible();
    await expect(page.locator('.guided-editor [data-bind="nodes.0.speakers.0.displayName"]')).toBeVisible();

    // The rest is expandable inline via <details> inside the current step — not a separate page.
    const options = page.locator(".guided-speaker-options");
    await expect(options).toHaveCount(1);
    await expect(options.locator("summary")).toBeVisible();
    expect(await options.evaluate(element => !!element.closest(".guided-step-screen")),
      "extras must live inline in the step, not on a separate page").toBe(true);

    // Voice / animation defaults are reachable inline when expanded.
    const initiallyOpen = (await options.getAttribute("open")) !== null;
    if (!initiallyOpen) await options.locator("summary").click();
    await expect(options.locator('select[data-bind$="defaultVoiceEvent"]')).toBeVisible();
    await expect(options.locator('select[data-bind$="defaultIdleAnim"]')).toBeVisible();

    // Context-dependent extras shown the FIRST time: the first narrator of a dialogue
    // should surface avatar/voice/animation defaults by default, then fold for later moments.
    expect.soft(initiallyOpen, "first narrator must show avatar/voice/animation defaults by default").toBe(true);
  });

  // ── Rule C ──────────────────────────────────────────────────────────────────
  test("Rule C — cross-record flows work (quest ↔ dialogue, mission → quest)", async ({ page }, info) => {
    if (!isDesktop(info)) return;

    // Flow 1: edit a quest -> open its linked dialogue -> finish -> return -> finish the quest.
    await openFull(page, "quests");
    await page.locator(`${SECTION_NAV} button[data-section="quest-dialogues"]`).click();
    await page.locator('[data-action="open-quest-dialogue"]').first().click();
    await expect(page.locator(".topbar-context span").first()).toHaveText("Dialogue");
    await expect(page.locator('[data-action="return-to-parent"]').first()).toBeVisible();

    // "Finish" the dialogue: reach its final section, then return to the quest.
    await page.locator(`${SECTION_NAV} button[data-section="dialogue-preview"]`).click();
    await expect(page.locator("#dialogue-preview")).toBeInViewport({ timeout: 6000 });
    await page.locator('[data-action="return-to-parent"]').first().click();
    await expect(page.locator(".topbar-context span").first()).toHaveText("Quest");

    // Finish the quest: its review section is reachable.
    await page.locator(`${SECTION_NAV} button[data-section="quest-review"]`).click();
    await expect(page.locator("#quest-review")).toBeInViewport({ timeout: 6000 });

    // Flow 2 (another combination): mission -> quest -> return restores the exact step.
    await openGuided(page, "missions");
    await page.locator('[data-action="toggle-step-list"]').click();
    await page.locator(".guided-step-item", { hasText: "Quests" }).first().click();
    await expect(page.locator(".mission-guided-step-heading h1")).toHaveText("Quests");
    await page.locator('[data-action="open-mission-pool-quest"]').first().click();
    await expect(page.locator(".guided-focus-brand")).toHaveText("Quest");
    await page.locator('[data-action="return-to-parent"]').first().click();
    await expect(page.locator(".guided-focus-brand")).toHaveText("Mission");
    await expect(page.locator(".mission-guided-step-heading h1")).toHaveText("Quests");
  });

  // ── Rule D ──────────────────────────────────────────────────────────────────
  test("Rule D — visual juice: focus states, sticky nav, colour accents, readable density", async ({ page }, info) => {
    if (!isDesktop(info)) return;
    await openGuided(page, "dialogues");

    // Sticky step nav + sticky header keep controls in reach.
    // Computed styles are polled: evaluates run immediately after first paint
    // under load, before styles settle, which made this test flaky.
    await expect.poll(async () => page.locator(".guided-editor-header").evaluate(el => getComputedStyle(el).position), { timeout: 5000 })
      .toBe("sticky");
    await expect.poll(async () => page.locator(".workflow-footer").evaluate(el => getComputedStyle(el).position), { timeout: 5000 })
      .toBe("sticky");

    // Clear focus state on a text field.
    const input = page.locator('.guided-editor input[type="text"], .guided-editor input:not([type])').first();
    await input.focus();
    await expect.poll(async () => input.evaluate(el => {
      const style = getComputedStyle(el);
      return style.outlineStyle === "solid" && parseFloat(style.outlineWidth) > 0;
    }), { timeout: 5000 }).toBe(true);

    // Colour accent on the primary action (not a flat transparent button).
    await expect.poll(async () => page.locator(".workflow-footer .button-primary").first()
      .evaluate(el => getComputedStyle(el).backgroundColor), { timeout: 5000 })
      .not.toBe("rgba(0, 0, 0, 0)");

    // Small icons for readability are present in the set context.
    expect(await page.locator(".context-icon").count()).toBeGreaterThan(0);

    // Readable density: base UI text is not tiny.
    await expect.poll(async () => page.locator(".guided-step-screen").evaluate(el => parseFloat(getComputedStyle(el).fontSize)), { timeout: 5000 })
      .toBeGreaterThanOrEqual(12);

    await info.attach("rule-d-guided-dialogue", { body: await page.screenshot({ fullPage: true }), contentType: "image/png" });
  });

  // ── Rule E ──────────────────────────────────────────────────────────────────
  test("Rule E — failure rules: primary action reachable, no duplicate fields, one-click sections", async ({ page }, info) => {
    // Primary guided action must be reachable without scrolling (critical on mobile too).
    for (const type of TYPES) {
      await openGuided(page, type);
      await expect(page.locator('[data-action="editor-next"]').first(),
        `${type}: guided primary action reachable without scrolling`).toBeInViewport({ timeout: 5000 });
    }

    if (!isDesktop(info)) return;

    for (const type of TYPES) {
      await openFull(page, type);

      // No field is duplicated across sections.
      const binds = await page.locator("#app [data-bind]").evaluateAll(elements =>
        elements.map(element => (element as HTMLElement).dataset.bind).filter(Boolean) as string[]);
      const duplicates = binds.filter((bind, index) => binds.indexOf(bind) !== index);
      expect([...new Set(duplicates)], `${type}: no field duplicated across sections`).toEqual([]);

      // Every advanced section is reachable in one click (a nav entry targets it).
      const sections = await navSections(page);
      for (const sectionId of sections) {
        await expect(page.locator(`#${sectionId}`), `${type}: #${sectionId} exists`).toHaveCount(1);
      }
    }
  });
});