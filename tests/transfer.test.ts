import { describe, expect, it, vi } from "vitest";
import { bindField } from "../src/editor/field-binding";
import { exportPackageFile, importJsonObject, importTransferFile, importZip } from "../src/editor/transfer";
import { workspaceJson, MAX_IMPORT_FILE_BYTES } from "../src/editor/export";
import { createStoredZip } from "../src/editor/zip";
import { fakeEditorContext } from "./fake-editor-context";
import { workspaceFixture } from "./fixtures";
import { readFileSync } from "node:fs";
import path from "node:path";
import { rawStorage, requestJson, RequestError, showToast, pruneStaleDrafts, normalizeDraftReporting, normalizeDraftSettings, isCurrentDraft, fetchPublishedAsDraft, unpublishedCount } from "../src/content/draft-flows";
import { savePublishedSnapshot } from "../src/content/snapshots";
import type { AppState } from "../src/content/app";
import { resetBridgeFetch, resetBridgeState, setBridgeFetch } from "../src/bridge-context";

describe("transfer import/export", () => {
  it("imports a workspace JSON document into the fake workspace", () => {
    const source = workspaceFixture();
    const ctx = fakeEditorContext({ workspace: { ...source, dialogues: [], quests: [], armies: [], missions: [] } });
    const imported = importJsonObject(ctx, JSON.parse(workspaceJson(source)));
    expect(imported).toBeGreaterThan(0);
    expect(ctx.workspace.quests).toHaveLength(source.quests.length);
    expect(ctx.workspace.dialogues).toHaveLength(source.dialogues.length);
  });

  it("imports quests from a stored ZIP package", async () => {
    const source = workspaceFixture();
    const ctx = fakeEditorContext({ workspace: { ...source, dialogues: [], quests: [], armies: [], missions: [] } });
    const zip = createStoredZip([{
      path: "meowdieval-content/quests/Definitions.json",
      content: workspaceJson(source)
    }]);
    const imported = importZip(ctx, new Uint8Array(await zip.arrayBuffer()));
    expect(imported).toBeGreaterThan(0);
    expect(ctx.workspace.quests).toHaveLength(source.quests.length);
    expect(ctx.workspace.dialogues).toHaveLength(source.dialogues.length);
    expect(() => importZip(ctx, new Uint8Array())).toThrow();
  });

  it("imports single-format army and mission documents and rejects unknown shapes", () => {
    const source = workspaceFixture();
    const ctx = fakeEditorContext({ workspace: { ...source, armies: [], missions: [] } });
    const armyDoc = { format: "meowedit-army", army: source.armies[0] };
    expect(importJsonObject(ctx, armyDoc)).toBe(1);
    expect(ctx.workspace.armies).toHaveLength(1);
    const missionDoc = { format: "meowedit-mission", mission: source.missions[0] };
    expect(importJsonObject(ctx, missionDoc)).toBe(1);
    expect(ctx.workspace.missions).toHaveLength(1);
    expect(() => importJsonObject(ctx, { nope: true })).toThrow("Choose a MeowEdit workspace");
    expect(() => importJsonObject(ctx, "text")).toThrow("does not contain a MeowEdit content document");
  });

  it("rejects oversize transfer files before parsing", async () => {
    const ctx = fakeEditorContext();
    const big = new File(["x".repeat(MAX_IMPORT_FILE_BYTES + 1)], "big.json", { type: "application/json" });
    await importTransferFile(ctx, big);
    expect(ctx.spies.showToast).toHaveBeenCalledWith("The import file is too large.", "error");
  });

  it("imports a dialogue JSON file and reports the count", async () => {
    const ctx = fakeEditorContext({ workspace: { ...workspaceFixture(), dialogues: [] } });
    const source = workspaceFixture().dialogues[0];
    const file = new File([JSON.stringify(source.sequence)], "dialogue.json", { type: "application/json" });
    await importTransferFile(ctx, file);
    expect(ctx.workspace.dialogues).toHaveLength(1);
    expect(ctx.spies.showToast).toHaveBeenCalledWith(expect.stringContaining("Imported 1 content item"));
  });

  it("exports a packed package through the download stub", async () => {
    const { workspaceToDraft } = await import("../src/editor/convert");
    const { emptyContentSet } = await import("../src/content/factory");
    const ctx = fakeEditorContext();
    const draft = emptyContentSet("test-set", "Test Set");
    workspaceToDraft(draft, ctx.workspace, ctx.capabilities);
    const withDraft = { ...ctx, mountDraft: () => draft };
    const createObjectURL = vi.fn(() => "blob:package");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    await exportPackageFile(withDraft as never);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(ctx.spies.showToast).toHaveBeenCalledWith(expect.stringContaining("Content package test-set-"));
    vi.unstubAllGlobals();
  });
});

describe("field binding", () => {
  function input(bind: string, value: string): HTMLInputElement {
    const element = document.createElement("input");
    element.dataset.bind = bind;
    element.value = value;
    return element;
  }

  it("syncs quest title edits into mission node labels", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "quest";
    ctx.workspace.selectedKey = ctx.workspace.quests[0].key;
    const quest = ctx.workspace.quests[0];
    const mission = ctx.workspace.missions[0];
    const node = mission.floors[0].nodes.find(candidate => candidate.kind === "Quest");
    if (node) {
      node.questId = quest.definition.id;
      node.label = "Use Quest Name";
    }
    bindField(ctx, input("definition.title", "A Renamed Quest"));
    expect(quest.definition.title).toBe("A Renamed Quest");
    if (node) expect(node.label).toBe("A Renamed Quest");
    expect(ctx.spies.schedulePersist).toHaveBeenCalled();
  });

  it("writes locale variants through the locales intercept and syncs the draft", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "quest";
    ctx.workspace.selectedKey = ctx.workspace.quests[0].key;
    bindField(ctx, input("locales.de.definition.title", "Ein Titel"));
    expect(ctx.workspace.quests[0].locales?.["definition.title"]?.de).toBe("Ein Titel");
    expect(ctx.spies.syncDraft).toHaveBeenCalled();
    bindField(ctx, input("locales.de.definition.title", ""));
    expect(ctx.workspace.quests[0].locales?.["definition.title"]?.de).toBeUndefined();
  });

  it("fills the speaker name from the roster on speaker change", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "quest";
    ctx.workspace.selectedKey = ctx.workspace.quests[0].key;
    ctx.roster.units.push({ id: "Peasants/Fighter/1", displayName: "Fighter" } as never);
    const quest = ctx.workspace.quests[0];
    const unit = ctx.roster.units.find(candidate => candidate.id !== quest.definition.speakerUnitId) ?? ctx.roster.units[0];
    bindField(ctx, input("definition.speakerUnitId", unit.id));
    expect(quest.definition.speakerName).toBe(unit.displayName);
  });

  it("renames dialogue node ids across references and clears stale text speed", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "dialogue";
    ctx.workspace.selectedKey = ctx.workspace.dialogues[0].key;
    const sequence = ctx.workspace.dialogues[0].sequence;
    sequence.nodes[0].originalTextSpeed = 42;
    sequence.nodes.push({ ...sequence.nodes[0], id: "second", continueTargetNodeId: sequence.startNodeId, actions: [] });
    bindField(ctx, input("nodes.0.id", "renamed-node"));
    expect(sequence.startNodeId).toBe("renamed-node");
    expect(sequence.nodes[1].continueTargetNodeId).toBe("renamed-node");
    bindField(ctx, input("nodes.0.textSpeed", "fast"));
    expect(sequence.nodes[0].originalTextSpeed).toBeUndefined();
  });

  it("switches quest logic kind with the objective and resets kill-count targets", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "quest";
    ctx.workspace.selectedKey = ctx.workspace.quests[0].key;
    const quest = ctx.workspace.quests[0];
    quest.extension.battleTargets = [];
    bindField(ctx, input("definition.objectiveKind", "Timer"));
    expect(quest.extension.logicKind).toBe("timer-project");
    bindField(ctx, input("definition.objectiveKind", "Battle"));
    expect(quest.extension.logicKind).toBe("standard");
    expect(quest.extension.battleTargets).toHaveLength(1);
    quest.extension.killCount = { targetKind: "unit", targetId: "some-unit", count: 2 };
    bindField(ctx, input("extension.killCount.targetKind", "faction"));
    expect(quest.extension.killCount.targetId).toBe("");
  });

  it("slugs fetched item names and applies battle-shop toggles", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "quest";
    ctx.workspace.selectedKey = ctx.workspace.quests[0].key;
    const quest = ctx.workspace.quests[0];
    quest.extension.fetchItems = [{ id: "old", displayName: "Old", count: 1 }];
    bindField(ctx, input("extension.fetchItems.0.displayName", "Sealed Letter"));
    expect(quest.extension.fetchItems[0].id).toBe("sealed-letter");
    expect(quest.definition.itemId).toBe("sealed-letter");

    const missionCtx = fakeEditorContext();
    missionCtx.workspace.selectedType = "mission";
    missionCtx.workspace.selectedKey = missionCtx.workspace.missions[0].key;
    const battle = missionCtx.workspace.missions[0].floors[0].nodes.find(node => node.kind === "Battle")!;
    const path = `floors.0.nodes.${missionCtx.workspace.missions[0].floors[0].nodes.indexOf(battle)}.battleShopEnabled`;
    const select = document.createElement("input");
    select.dataset.bind = path;
    select.value = "enabled";
    bindField(missionCtx, select);
    expect(battle.battleShopEnabled).toBe(true);
  });
});

describe("draft flow helpers", () => {
  it("reads corrupt local storage as empty and toasts escaped text", () => {
    localStorage.setItem("meowedit.v2.sets.local", "{broken");
    expect(rawStorage()).toEqual({});
    localStorage.removeItem("meowedit.v2.sets.local");
    showToast("<b>hello</b>", "warning");
    const toast = document.querySelector(".toast");
    expect(toast?.textContent).toContain("<b>hello</b>");
    expect(toast?.querySelector("b")).toBeNull();
    toast?.remove();
  });

  it("requestJson rejects without a bridge, surfaces server errors, and rejects empty bodies", async () => {
    resetBridgeState();
    resetBridgeFetch();
    await expect(requestJson("/v1/editor/mission-sets")).rejects.toThrow("Bridge connection is unavailable");
    setBridgeFetch(async () => new Response(JSON.stringify({ error: "boom" }), { status: 500, headers: { "content-type": "application/json" } }));
    await expect(requestJson("/v1/editor/mission-sets")).rejects.toMatchObject({ status: 500, message: "boom" });
    setBridgeFetch(async () => new Response("not json", { status: 200, headers: { "content-type": "application/json" } }));
    await expect(requestJson("/v1/editor/mission-sets")).rejects.toBeInstanceOf(RequestError);
    setBridgeFetch(async () => new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } }));
    await expect(requestJson<{ ok: boolean }>("/v1/editor/mission-sets")).resolves.toEqual({ ok: true });
    resetBridgeFetch();
    resetBridgeState();
  });
});

describe("field binding reconciliations", () => {
  function input(bind: string, value: string): HTMLInputElement {
    const element = document.createElement("input");
    element.dataset.bind = bind;
    element.value = value;
    return element;
  }

  it("clears event scope on mission-start and stale shop offer content on kind change", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "mission";
    ctx.workspace.selectedKey = ctx.workspace.missions[0].key;
    const mission = ctx.workspace.missions[0];
    mission.events = [{ id: "ev", trigger: "before-battle", floorNumber: 1, nodeId: mission.floors[0].nodes.find(node => node.kind === "Battle")!.id, conditions: [{ key: "floor-n", value: 2 }], actions: [] }];
    bindField(ctx, input("events.0.trigger", "mission-start"));
    expect(mission.events[0].floorNumber).toBeUndefined();
    expect(mission.events[0].nodeId).toBeUndefined();
    bindField(ctx, input("events.0.conditions.0.key", "battle-won"));
    expect(mission.events[0].conditions![0].value).toBeNull();
    const shopNode = mission.floors[0].nodes.find(node => node.kind === "Shop" || node.kind === "Battle")!;
    shopNode.shopOffers = [{ kind: "Unit", contentId: "some-unit", price: 3 }];
    const nodeIndex = mission.floors[0].nodes.indexOf(shopNode);
    bindField(ctx, input(`floors.0.nodes.${nodeIndex}.shopOffers.0.kind`, "Blessing"));
    expect(shopNode.shopOffers[0].contentId).toBe("");
  });

  it("syncs battle target kinds, auto-generates army ids, and clears speaker names", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "quest";
    ctx.workspace.selectedKey = ctx.workspace.quests[0].key;
    const quest = ctx.workspace.quests[0];
    quest.extension.battleTargets = [{ id: "battle-1", label: "Battle 1", nodeKind: "Battle", floorOffset: 0, armyId: "" }];
    bindField(ctx, input("extension.battleTargets.0.nodeKind", "Boss"));
    expect(quest.definition.targetNodeKind).toBe("Boss");
    ctx.workspace.selectedType = "army";
    ctx.workspace.selectedKey = ctx.workspace.armies[0].key;
    const army = ctx.workspace.armies[0];
    army.idAuto = true;
    bindField(ctx, input("name", "Village Guards"));
    expect(army.id).toBe("village-guards");
  });
});

describe("draft normalization helpers", () => {
  const validDraft = () => JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8")) as never;

  it("prunes stale cached drafts and keeps current ones", () => {
    const good = validDraft();
    expect(isCurrentDraft(good)).toBe(true);
    expect(isCurrentDraft({ schemaVersion: 99 })).toBe(false);
    expect(isCurrentDraft(null)).toBe(false);
    localStorage.setItem("meowedit.v2.sets.local", JSON.stringify({
      "stale-set": { draft: { schemaVersion: 99 } },
      "good-set": { draft: good }
    }));
    pruneStaleDrafts();
    const stored = JSON.parse(localStorage.getItem("meowedit.v2.sets.local") ?? "{}") as Record<string, unknown>;
    expect(Object.keys(stored)).toEqual(["good-set"]);
    localStorage.removeItem("meowedit.v2.sets.local");
  });

  it("reports normalization changes and defaults legacy mission settings", () => {
    const draft = validDraft() as unknown as { quests: Array<{ sourceSlot: unknown }>; missions: Array<{ settings: Record<string, unknown> }> };
    normalizeDraftReporting(draft as never);
    expect(normalizeDraftReporting(draft as never)).toBe(false);
    (draft.quests[0] as { sourceSlot: unknown }).sourceSlot = 1;
    expect(normalizeDraftReporting(draft as never)).toBe(true);
    expect(draft.quests[0].sourceSlot).toBe("1");
    delete draft.missions[0].settings.blessingsEnabled;
    delete draft.missions[0].settings.restoreArmyAfterLoss;
    normalizeDraftSettings(draft as never);
    expect(draft.missions[0].settings.blessingsEnabled).toBe(true);
    expect(draft.missions[0].settings.restoreArmyAfterLoss).toBe(true);
  });
});

describe("field binding reconciliations (more)", () => {
  function input(bind: string, value: string): HTMLInputElement {
    const element = document.createElement("input");
    element.dataset.bind = bind;
    element.value = value;
    return element;
  }

  it("propagates dialogue sequence renames into quest links", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "dialogue";
    ctx.workspace.selectedKey = ctx.workspace.dialogues[0].key;
    const dialogue = ctx.workspace.dialogues[0];
    const oldId = dialogue.sequence.sequenceId;
    ctx.workspace.quests[0].extension.dialogueLinks.offer = oldId;
    bindField(ctx, input("sequenceId", "renamed-dialogue"));
    expect(dialogue.sequence.sequenceId).toBe("renamed-dialogue");
    expect(dialogue.sequenceIdAuto).toBe(false);
    expect(ctx.workspace.quests[0].extension.dialogueLinks.offer).toBe("renamed-dialogue");
  });

  it("clears battle shop inheritance and sets exact shop mode from pool mode", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "mission";
    ctx.workspace.selectedKey = ctx.workspace.missions[0].key;
    const mission = ctx.workspace.missions[0];
    const battle = mission.floors[0].nodes.find(node => node.kind === "Battle")!;
    const index = mission.floors[0].nodes.indexOf(battle);
    battle.battleShopEnabled = true;
    bindField(ctx, input(`floors.0.nodes.${index}.battleShopEnabled`, "inherit"));
    expect(battle.battleShopEnabled).toBeUndefined();
    bindField(ctx, input(`floors.0.nodes.${index}.shopPoolMode`, "exact"));
    expect(battle.shopOfferMode).toBe("exact");
  });

  it("marks quest ids manual on direct edit", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "quest";
    ctx.workspace.selectedKey = ctx.workspace.quests[0].key;
    const quest = ctx.workspace.quests[0];
    quest.idAuto = true;
    bindField(ctx, input("definition.id", "manual-quest-id"));
    expect(quest.idAuto).toBe(false);
    expect(quest.definition.id).toBe("manual-quest-id");
  });
});

describe("dialogue import defaults", () => {
  it("normalizes a bare dialogue sequence with missing optional fields", () => {
    const ctx = fakeEditorContext({ workspace: { ...workspaceFixture(), dialogues: [] } });
    const imported = importJsonObject(ctx, { sequenceId: "bare-dialogue", nodes: [{ id: "n1" }] });
    expect(imported).toBe(1);
    const record = ctx.workspace.dialogues[0];
    expect(record.sequence.startNodeId).toBe("n1");
    expect(record.sequence.nodes[0].speakers).toEqual([]);
    expect(record.sequence.nodes[0].segments).toEqual([]);
    expect(record.sequence.nodes[0].actions).toEqual([]);
  });
});

describe("published package fetch and unpublished counting", () => {
  const capsJson = () => JSON.parse(readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8")) as never;

  it("returns null for malformed package files and missing packages", async () => {
    resetBridgeState();
    const state = { sets: [{ setId: "s1", publishedPackageId: "pkg-1" }], capabilities: capsJson() } as unknown as AppState;
    setBridgeFetch(async () => new Response(JSON.stringify({ files: [{ path: "set.json", content: "{broken" }] }), { status: 200, headers: { "content-type": "application/json" } }));
    await expect(fetchPublishedAsDraft(state, "s1")).resolves.toBeNull();
    const emptyState = { sets: [], capabilities: capsJson() } as unknown as AppState;
    await expect(fetchPublishedAsDraft(emptyState, "missing")).resolves.toBeNull();
    resetBridgeFetch();
  });

  it("counts unpublished record differences against the published snapshot", () => {
    const published = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8"));
    const current = structuredClone(published);
    current.quests[0].title.default = "Changed title";
    savePublishedSnapshot("s1", published);
    localStorage.setItem("meowedit.v2.sets.local", JSON.stringify({ s1: { draft: current, draftVersion: 2 } }));
    expect(unpublishedCount("s1")).toBe(1);
    expect(unpublishedCount("missing-set")).toBe(0);
    localStorage.removeItem("meowedit.v2.sets.local");
  });

  it("binds logicKind changes back onto the objective kind", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "quest";
    ctx.workspace.selectedKey = ctx.workspace.quests[0].key;
    const quest = ctx.workspace.quests[0];
    const element = document.createElement("input");
    element.dataset.bind = "extension.logicKind";
    element.value = "timer-project";
    bindField(ctx, element);
    expect(quest.definition.objectiveKind).toBe("Timer");
    element.value = "standard";
    bindField(ctx, element);
    expect(quest.definition.objectiveKind).toBe("Battle");
  });
});

describe("dialogue import field passthrough", () => {
  it("preserves speaker defaults, segment performance, and action decisions", () => {
    const ctx = fakeEditorContext({ workspace: { ...workspaceFixture(), dialogues: [] } });
    const imported = importJsonObject(ctx, {
      sequenceId: "rich-dialogue",
      startNodeId: "opening",
      nodes: [{
        id: "opening",
        headline: "Elder",
        speakers: [{
          id: "elder", unitId: "Peasants/Village Elder/1", displayName: "Village Elder", side: "left", mood: "Normal",
          defaultSpeed: { preset: "slow" }, defaultFace: "Sleeping", defaultIdleAnim: "IdleVariant1",
          defaultAnimSpeed: 0.5, defaultVoiceEvent: "event:/Sfx/CatSpeech 6 Single", defaultVoicePitch: 0.8
        }],
        segments: [{
          speakerIds: ["elder"], text: "Hello.",
          speed: { preset: "fast" }, face: "Cute", anim: "Win", idleAnim: "Walk",
          animSpeed: 1.5, voiceEvent: "event:/Sfx/CatSpeech 8", voicePitch: 1.2, vfx: "ElderAura_Cast", vfxLoop: true
        }],
        actions: [{
          label: "Repair it", targetNodeId: "",
          meowEdit: { decision: { id: "bridge-plan", label: "Bridge plan", outcomeId: "repair", outcomeLabel: "Repair the bridge" } }
        }]
      }]
    });
    expect(imported).toBe(1);
    const node = ctx.workspace.dialogues[0].sequence.nodes[0];
    expect(node.speakers[0]).toMatchObject({ defaultFace: "Sleeping", defaultIdleAnim: "IdleVariant1", defaultVoicePitch: 0.8 });
    expect(node.segments[0]).toMatchObject({ face: "Cute", anim: "Win", vfx: "ElderAura_Cast", vfxLoop: true, voicePitch: 1.2 });
    expect(node.actions[0].decision).toMatchObject({ id: "bridge-plan", outcomeId: "repair" });
  });
});
