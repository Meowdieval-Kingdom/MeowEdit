import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { resetBridgeFetch, resetBridgeState, setBridgeFetch, setBridgeState } from "../src/bridge-context";
import { mountApp, editorPathsForIssue } from "../src/content/app";
import { draftToWorkspace } from "../src/editor/convert";
import { workspaceContentSnapshot } from "../src/editor/workspace-store";
import { reasonForIssue, validateContentSet } from "../src/content/validation";
import type { ContentSetDocument, GameCapabilities } from "../src/content/types";

const capabilities = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8")
) as GameCapabilities;
const validSet = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8")
) as ContentSetDocument;

const clone = (): ContentSetDocument => structuredClone(validSet);
const namedRef = (id: string) => ({ id, label: { default: id, locales: {} } });

type Case = {
  name: string;
  mutate: (draft: ContentSetDocument) => void;
  reason: string;
  bindPath?: string;
};

const cases: Case[] = [
  {
    name: "sourceSlot range",
    mutate: draft => { (draft.quests[0] as { sourceSlot: unknown }).sourceSlot = "2"; },
    reason: "invalid-value",
    bindPath: "definition.sourceSlot"
  },
  {
    name: "startingNodeCount range",
    mutate: draft => {
      draft.missions[0].settings.continueWithGeneratedFloors = true;
      draft.missions[0].settings.startingNodeCount = 5;
    },
    reason: "invalid-value",
    bindPath: "settings.startingNodeCount"
  },
  {
    name: "Int32 bounds",
    mutate: draft => { draft.missions[0].settings.startingLives = 2147483648; },
    reason: "invalid-value",
    bindPath: "settings.startingLives"
  },
  {
    name: "timer counterTarget",
    mutate: draft => {
      draft.quests[0].meowEdit.logicKind = "timer-project";
      draft.quests[0].meowEdit.timer.counterTarget = 0;
    },
    reason: "invalid-value",
    bindPath: "extension.timer.counterTarget"
  },
  {
    name: "timer countEvent",
    mutate: draft => {
      draft.quests[0].meowEdit.logicKind = "timer-project";
      draft.quests[0].meowEdit.timer.countEvent = "sneezed";
    },
    reason: "invalid-enum",
    bindPath: "extension.timer.countEvent"
  },
  {
    name: "timer paymentResource",
    mutate: draft => {
      draft.quests[0].meowEdit.logicKind = "timer-project";
      draft.quests[0].meowEdit.timer.paymentResource = "gold";
    },
    reason: "invalid-enum",
    bindPath: "extension.timer.paymentResource"
  },
  {
    name: "timer paymentAmount",
    mutate: draft => {
      draft.quests[0].meowEdit.logicKind = "timer-project";
      draft.quests[0].meowEdit.timer.paymentAmount = 2147483648;
    },
    reason: "invalid-value",
    bindPath: "extension.timer.paymentAmount"
  },
  {
    name: "completion-effect target existence",
    mutate: draft => {
      draft.quests[0].meowEdit.completionEffects = [
        { kind: "unlock-path", targetId: namedRef("missing-route"), label: { default: "Bridge", locales: {} } }
      ];
    },
    reason: "missing-reference",
    bindPath: "extension.completionEffects.0.targetId"
  },
  {
    name: "grant-blessings empty list",
    mutate: draft => {
      draft.missions[0].events[0].actions = [{ kind: "grant-blessings", parameters: [{ key: "ids", value: "" }] }];
    },
    reason: "invalid-value",
    bindPath: "events.0.actions.0.ids"
  },
  {
    name: "playerFactionId object ref",
    mutate: draft => { draft.missions[0].settings.playerFactionId = namedRef("missing-faction"); },
    reason: "missing-reference",
    bindPath: "settings.playerFactionId"
  },
  {
    name: "boardPreviewUnitId object ref",
    mutate: draft => { draft.missions[0].boardPreviewUnitId = namedRef("Missing/Unit/1"); },
    reason: "missing-reference",
    bindPath: "boardPreviewUnitId"
  },
  {
    name: "duplicate action parameters",
    mutate: draft => {
      draft.missions[0].events[0].actions = [{
        kind: "replace-player-army",
        parameters: [
          { key: "army", value: namedRef("guards") },
          { key: "army", value: namedRef("guards") }
        ]
      }];
    },
    reason: "invalid-parameter",
    bindPath: "events.0.actions.0.armyId"
  },
  {
    name: "quest-id condition target",
    mutate: draft => {
      draft.missions[0].events[0].conditions = [{ key: "quest-id", value: "missing-quest" }];
    },
    reason: "missing-reference"
  },
  {
    name: "valueless condition with a value",
    mutate: draft => {
      draft.missions[0].events[0].conditions = [{ key: "battle-won", value: "yes" }];
    },
    reason: "invalid-parameter"
  },
  {
    name: "condition argument wrong type",
    mutate: draft => {
      draft.missions[0].events[0].conditions = [{ key: "floor-n", value: "three" }];
    },
    reason: "condition-parameter",
    bindPath: "events.0.conditions.0.value"
  }
];

function respond(requestPath: string, draft: ContentSetDocument) {
  let body: unknown = { sets: [
    { setId: "published-set", draftVersion: 3, publishedPackageId: "published-set-abcdef" }
  ] };
  if (requestPath === "/v1/editor/capabilities") body = capabilities;
  else if (requestPath.includes("/v1/editor/mission-sets/")) body = { setId: "published-set", draftVersion: 3, draft };
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("set-view issue navigation", () => {
  let container: HTMLElement;

  beforeAll(() => {
    document.body.innerHTML = '<div id="app"></div>';
    container = document.querySelector<HTMLElement>("#app")!;
  });

  beforeEach(() => {
    localStorage.clear();
    container.innerHTML = "";
    setBridgeState({ userId: "author-1", canPublish: true, canDeleteSets: false, actions: { signOut: vi.fn() } });
    vi.stubGlobal("confirm", vi.fn(() => true));
  });

  afterEach(() => {
    resetBridgeFetch();
    resetBridgeState();
    vi.unstubAllGlobals();
  });

  it.each(cases)("$name is clickable, highlights the field, blocks publish and shows its reason", async ({ mutate, reason, bindPath }) => {
    const draft = clone();
    mutate(draft);
    setBridgeFetch(async requestPath => respond(requestPath, draft));
    await mountApp(container);

    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector(".content-validation")).not.toBeNull());

    const issue = container.querySelector<HTMLElement>(".validation-issue");
    expect(issue).not.toBeNull();
    expect(issue!.dataset.issuePath).toBeTruthy();
    expect(issue!.querySelector(".validation-issue-reason")!.textContent).toBe(reason);
    // The reason code must be the canonical backend code for the rule.
    expect(reasonForIssue({ path: "", message: "", code: reason })).toBe(reason);
    expect(container.querySelector<HTMLButtonElement>("[data-publish]")!.disabled).toBe(true);

    issue!.querySelector<HTMLButtonElement>("button[data-issue-path]")!.click();
    await vi.waitFor(() => expect(container.querySelector(".issue-focus-flash")).not.toBeNull(), { timeout: 5000 });
    if (bindPath)
      expect(container.querySelector(".issue-focus-flash")!.getAttribute("data-bind")).toBe(bindPath);
  });

  it("lists every validation issue instead of truncating at eight", async () => {
    const draft = clone();
    for (let index = 0; index < 11; index++) draft.quests.push(structuredClone(draft.quests[0]));
    setBridgeFetch(async requestPath => respond(requestPath, draft));
    await mountApp(container);
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector(".content-validation")).not.toBeNull());
    expect(container.querySelectorAll(".validation-issue").length).toBeGreaterThan(8);
  });

  it("anchors a set-level issue fix to the set heading and explains a disabled publish", async () => {
    const draft = clone();
    draft.set.missionOrder = ["missing-mission"];
    setBridgeFetch(async requestPath => respond(requestPath, draft));
    await mountApp(container);
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector(".content-validation")).not.toBeNull());
    expect(container.querySelector<HTMLButtonElement>("[data-publish]")!.title).toContain("Fix the validation issues");
    const button = [...container.querySelectorAll<HTMLButtonElement>("button[data-issue-path]")]
      .find(candidate => candidate.dataset.issuePath?.startsWith("set"));
    expect(button).toBeTruthy();
    button!.click();
    await vi.waitFor(() => expect(container.querySelector(".editor-heading.issue-focus-flash")).not.toBeNull(), { timeout: 5000 });
  });

  it("maps nested content paths onto editor data-bind paths", () => {
    const draft = clone();
    draft.missions[0].events[0].actions = [{ kind: "grant-blessings", parameters: [{ key: "ids", value: "" }] }];
    expect(editorPathsForIssue("quests[0].meowEdit.completionEffects[0].targetId", "quests")[0])
      .toBe("extension.completionEffects.0.targetId");
    expect(editorPathsForIssue("missions[0].floors[0].nodes[1].kind", "missions")[0])
      .toBe("floors.0.nodes.1.kind");
    // Conditions have no dedicated control; the mapping still degrades to the event row.
    expect(editorPathsForIssue("missions[0].events[0].conditions[0].value", "missions")[0])
      .toBe("events.0.conditions.0.value");
    expect(editorPathsForIssue(
      "missions[0].events[0].actions[0].parameters[0].value", "missions", draft
    )[0]).toBe("events.0.actions.0.ids");
  });

  it("revalidates on input without a re-render and keeps Publish out of the record editor", async () => {
    setBridgeFetch(async requestPath => respond(requestPath, clone()));
    await mountApp(container);
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-edit='missions:0']")!.click();
    await vi.waitFor(() => expect(container.querySelector(".app-shell")).not.toBeNull());

    // The record editor's only cloud action is Save to cloud; Publish lives on the set page.
    expect(container.querySelector('[data-action="publish-package"]')).toBeNull();
    expect(container.querySelector('[data-action="save-package"]')!.textContent).toContain("Save to cloud");

    const lives = container.querySelector<HTMLInputElement>('[data-bind="settings.startingLives"]')!;
    expect(lives).not.toBeNull();
    lives.value = "0";
    lives.dispatchEvent(new Event("input", { bubbles: true }));

    // Live revalidation updates the summary + error dot without a full re-render.
    await vi.waitFor(() => expect(container.querySelector(".global-error-dot")).not.toBeNull());
    expect(container.querySelector(".validation-card")?.textContent).toContain("Starting lives");
  });

  it("stays clean when the editor is merely opened and closed", async () => {
    setBridgeFetch(async requestPath => respond(requestPath, clone()));
    await mountApp(container);
    // Let any debounced persist from a previous test's editor fire harmlessly
    // before this test's storage is read (generation guards drop it regardless).
    await new Promise(resolve => setTimeout(resolve, 300));
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-edit='missions:0']")!.click();
    await vi.waitFor(() => expect(container.querySelector(".app-shell")).not.toBeNull(), { timeout: 5000 });
    container.querySelector<HTMLElement>('[data-action="open-content-editor"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    expect(container.querySelector<HTMLButtonElement>("[data-save]")!.disabled).toBe(true);
    expect(container.querySelector(".local-changes")).toBeNull();
    expect(container.querySelector(".status-pill")!.textContent).not.toContain("Unsaved");
    expect(container.querySelector<HTMLButtonElement>("[data-discard-all]")!.disabled).toBe(true);
  });

  it("does not dirty on a no-op field event in the editor", async () => {
    setBridgeFetch(async requestPath => respond(requestPath, clone()));
    await mountApp(container);
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-edit='missions:0']")!.click();
    await vi.waitFor(() => expect(container.querySelector(".app-shell")).not.toBeNull(), { timeout: 5000 });
    const saveButton = container.querySelector<HTMLButtonElement>('[data-action="save-package"]')!;
    expect(saveButton.disabled).toBe(true);

    const lives = container.querySelector<HTMLInputElement>('[data-bind="settings.startingLives"]')!;
    lives.dispatchEvent(new Event("input", { bubbles: true }));
    expect(saveButton.disabled).toBe(true);

    lives.value = "5";
    lives.dispatchEvent(new Event("input", { bubbles: true }));
    expect(saveButton.disabled).toBe(false);
  });

  it("lists local changes on the set page and jumps to the changed record", async () => {
    setBridgeFetch(async requestPath => respond(requestPath, clone()));
    const synced = clone();
    const edited = structuredClone(synced);
    edited.missions[0].name.default = "Edited Mission";
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "published-set": { draft: edited, syncedDraft: synced, draftVersion: 1 }
    }));
    const syncedWorkspace = draftToWorkspace(synced, capabilities);
    const editedWorkspace = draftToWorkspace(edited, capabilities);
    localStorage.setItem("meowedit.workspace.v1.author-1.published-set", JSON.stringify(editedWorkspace));
    localStorage.setItem("meowedit.workspace.v1.author-1.published-set.synced", workspaceContentSnapshot(syncedWorkspace));

    await mountApp(container);
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector(".local-changes")).not.toBeNull());
    expect(container.querySelector(".local-changes")!.textContent).toContain("Edited Mission");
    expect(container.querySelector<HTMLButtonElement>("[data-save]")!.disabled).toBe(false);

    container.querySelector<HTMLElement>("[data-goto-change]")!.click();
    await vi.waitFor(() => expect(container.querySelector(".app-shell")).not.toBeNull(), { timeout: 5000 });
    expect(location.hash).toContain("missions/first-mission");
  });

  it("goes to the offending field from Advanced validation", async () => {
    setBridgeFetch(async requestPath => respond(requestPath, clone()));
    await mountApp(container);
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-edit='missions:0']")!.click();
    await vi.waitFor(() => expect(container.querySelector(".app-shell")).not.toBeNull());

    const lives = container.querySelector<HTMLInputElement>('[data-bind="settings.startingLives"]')!;
    lives.value = "0";
    lives.dispatchEvent(new Event("input", { bubbles: true }));
    await vi.waitFor(() => expect(container.querySelector(".validation-card")?.textContent).toContain("Starting lives"));

    const gotoButton = [...container.querySelectorAll<HTMLButtonElement>('[data-action="validation-goto"]')]
      .find(button => button.dataset.gotoTarget === "settings.startingLives")!;
    expect(gotoButton).toBeTruthy();
    gotoButton.click();

    const relocated = container.querySelector<HTMLInputElement>('[data-bind="settings.startingLives"]')!;
    expect(relocated.classList.contains("issue-focus-flash")).toBe(true);
    expect(document.activeElement).toBe(relocated);
  });

  it("goes to the owning guided step from the Guided review", async () => {
    setBridgeFetch(async requestPath => respond(requestPath, clone()));
    await mountApp(container);
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-edit='missions:0']")!.click();
    await vi.waitFor(() => expect(container.querySelector(".app-shell")).not.toBeNull());
    container.querySelector<HTMLElement>('[data-action="open-guided-editor"]')!.click();
    await vi.waitFor(() => expect(container.querySelector('[data-bind="name"]')).not.toBeNull());

    const name = container.querySelector<HTMLInputElement>('[data-bind="name"]')!;
    name.value = "";
    name.dispatchEvent(new Event("input", { bubbles: true }));

    container.querySelector<HTMLElement>('[data-action="toggle-step-list"]')!.click();
    const reviewStep = [...container.querySelectorAll<HTMLButtonElement>('[data-action="editor-goto-step"]')]
      .find(button => button.textContent?.includes("Review"))!;
    expect(reviewStep).toBeTruthy();
    reviewStep.click();
    await vi.waitFor(() => expect(container.querySelector(".mission-review-validation")?.textContent).toContain("Mission name is required"));

    const gotoButton = [...container.querySelectorAll<HTMLButtonElement>('[data-action="validation-goto"]')]
      .find(button => button.dataset.gotoTarget === "name")!;
    expect(gotoButton).toBeTruthy();
    gotoButton.click();

    await vi.waitFor(() => expect(container.querySelector("#mission-step-title")?.textContent).toBe("Name"));
    const relocated = container.querySelector<HTMLInputElement>('[data-bind="name"]')!;
    expect(relocated.classList.contains("issue-focus-flash")).toBe(true);
    expect(document.activeElement).toBe(relocated);
  });
});

describe("validation entry labels", () => {
  it("names quests with title and unique id instead of a counting index", () => {
    const draft = clone();
    (draft.quests[0] as { sourceSlot: unknown }).sourceSlot = -1;
    const issue = validateContentSet(draft, capabilities).issues.find(item => item.path === "quests.0.sourceSlot");
    expect(issue).toBeDefined();
    expect(issue!.message).toContain("Quest \"");
    expect(issue!.message).toContain("(" + draft.quests[0].id + ")");
    expect(issue!.message).toContain("Source Slot");
    expect(issue!.message).not.toContain("Quest \"0\"");
    expect(issue!.message).not.toContain("Quest \"1\"");
  });

  it("does not fall back to a bare numeric quest label", () => {
    const draft = clone();
    draft.quests[0].id = "";
    draft.quests[0].title.default = "";
    (draft.quests[0] as { sourceSlot: unknown }).sourceSlot = -1;
    const issue = validateContentSet(draft, capabilities).issues.find(item => item.path === "quests.0.sourceSlot");
    expect(issue).toBeDefined();
    expect(issue!.message).toContain("unnamed quest (quests.0)");
    expect(issue!.message).not.toContain("Quest \"0\"");
  });
});
