import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ContentSetDocument, GameCapabilities } from "../src/content/types";
import { validateContentSet } from "../src/content/validation";
import { draftToWorkspace, workspaceToDraft } from "../src/editor/convert";
import { packContentSet } from "../src/content/packer";
import { normalizeDraft } from "../src/content/draft-flows";
import { addMission } from "../src/editor/record-factories";
import { renderApp } from "../src/editor/view";
import { catalog, dialogueFixture, workspaceFixture } from "./fixtures";
import { fakeEditorContext } from "./fake-editor-context";

const caps = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8")) as GameCapabilities;
const fixture = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8")) as ContentSetDocument;

describe("cleanup regressions", () => {
  it("replaces the primary dialogue link instead of merging the old one back in", () => {
    const draft = structuredClone(fixture);
    const ref = (id: string) => ({ id, label: { default: id, locales: {} } });
    draft.quests[0].meowEdit!.dialogueLinks = {
      offer: [ref("elder-intro"), ref("second-sequence")], active: [], completion: [], failure: []
    };
    const workspace = draftToWorkspace(draft, caps);
    expect(workspace.quests[0].extension.dialogueLinks.offer).toBe("elder-intro");
    // Unchanged selection round-trips the full preserved list.
    workspaceToDraft(draft, workspace, caps);
    expect(draft.quests[0].meowEdit!.dialogueLinks!.offer!.map(item => item.id)).toEqual(["elder-intro", "second-sequence"]);
    // A changed selection replaces the primary; preserved extras follow it.
    workspace.quests[0].extension.dialogueLinks.offer = "replacement-sequence";
    workspaceToDraft(draft, workspace, caps);
    expect(draft.quests[0].meowEdit!.dialogueLinks!.offer!.map(item => item.id)).toEqual(["replacement-sequence", "second-sequence"]);
    // Clearing the selection leaves only the preserved extras.
    workspace.quests[0].extension.dialogueLinks.offer = "";
    workspaceToDraft(draft, workspace, caps);
    expect(draft.quests[0].meowEdit!.dialogueLinks!.offer!.map(item => item.id)).toEqual(["second-sequence"]);
  });

  it("keeps a draft valid after an editor round-trip", () => {
    expect(validateContentSet(fixture, caps).valid).toBe(true);
    const workspace = draftToWorkspace(fixture, caps);
    workspaceToDraft(fixture, workspace, caps);
    const result = validateContentSet(fixture, caps);
    expect(result.issues.map(issue => issue.message)).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("round-trips a battle-lost second-chance event with authored actions", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    const battle = mission.floors[0].nodes.find(node => node.kind === "Battle")!;
    mission.events = [{
      id: "second-chance", trigger: "battle-lost", floorNumber: 1, nodeId: battle.id,
      conditions: [], oneShot: "per-run",
      actions: [
        { kind: "dialogue", sequence: "test-dialogue", timing: "in-battle" },
        { kind: "grant-blessings", ids: "ed50f643aa02496c8e0ed2d83271b3bc|7f1a7645368b4c53bec7f9545e40fed4" },
        { kind: "restart-battle" }
      ]
    }];
    const draft = structuredClone(fixture);
    workspaceToDraft(draft, workspace, caps);
    const event = (draft.missions as Array<{ events: Array<{ trigger: string; actions: Array<{ kind: string; parameters: Array<{ key: string; value: unknown }> }> }> }>)[0].events[0];
    expect(event.trigger).toBe("battle-lost");
    expect(event.actions.map(action => action.kind)).toEqual(["dialogue", "grant-blessings", "restart-battle"]);
    expect(event.actions[0].parameters).toEqual([
      { key: "sequence", value: "test-dialogue" }, { key: "timing", value: "in-battle" }
    ]);
    expect(event.actions[1].parameters).toEqual([
      { key: "ids", value: "ed50f643aa02496c8e0ed2d83271b3bc|7f1a7645368b4c53bec7f9545e40fed4" }
    ]);
  });

  it("emits a quest narrator unit into quests/Definitions.json", async () => {
    const narratorFixture = JSON.parse(readFileSync(path.resolve(process.cwd(),
      "contract/content/fixtures/quest-narrator-unit.fixture.json"), "utf8")) as ContentSetDocument;
    const workspace = draftToWorkspace(narratorFixture, caps);
    workspaceToDraft(narratorFixture, workspace, caps);
    const packed = await packContentSet(narratorFixture);
    const definitions = JSON.parse(packed.files.find(file => file.path === "quests/Definitions.json")!.content);
    expect(definitions.quests[0].speakerUnitId.id).toBe("Peasants/Village Elder/1");
  });

  it("emits mapNarratorUnitId on quest nodes and honours \"none\"", async () => {
    const source = JSON.parse(readFileSync(path.resolve(process.cwd(),
      "contract/content/fixtures/map-narrator-unit.fixture.json"), "utf8")) as ContentSetDocument;
    for (const value of ["Peasants/Village Elder/1", "none"]) {
      const set = structuredClone(source);
      set.quests[0].mapNarratorUnitId = value;
      const workspace = draftToWorkspace(set, caps);
      workspaceToDraft(set, workspace, caps);
      const packed = await packContentSet(set);
      const definitions = JSON.parse(packed.files.find(file => file.path === "quests/Definitions.json")!.content);
      expect(definitions.quests[0].mapNarratorUnitId).toBe(value);
      expect(definitions.quests[0].speakerUnitId.id).toBe("Peasants/Village Elder/1");
    }
  });

  it("escapes related-return labels from authored names", () => {
    const html = renderApp(workspaceFixture(), { schemaVersion: 1, rosterVersion: "test", source: "", units: [] }, catalog, [], { step: 0, mode: "guided", selectedArmyPlacementId: null, relatedReturnState: { parent: "Mission", label: "<img src=x onerror=alert(1)>" } });
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it("accepts curse references in cloud validation", () => {
    const draft = JSON.parse(JSON.stringify(fixture)) as ContentSetDocument;
    draft.quests = [];
    draft.dialogues = [];
    draft.missions = [];
    draft.set.missionOrder = [];
    draft.armies = [{
      schemaVersion: 2, id: "army", name: { default: "Army", locales: {} }, units: [],
      spellIds: [], blessingIds: [{ id: caps.ids.curses[0], label: { default: "Curse", locales: {} } }],
      CellBlessingPicks: []
    }];
    const issues = validateContentSet(draft, caps).issues;
    expect(issues.some(issue => issue.code === "unresolved-reference")).toBe(false);
  });

  it("preserves mission event conditions and oneShot through conversion", () => {
    const draft = JSON.parse(JSON.stringify(fixture)) as ContentSetDocument;
    const workspace = draftToWorkspace(draft, caps);
    workspaceToDraft(draft, workspace, caps);
    expect(draft.missions[0].events[0].conditions).toEqual(fixture.missions[0].events[0].conditions);
    expect(draft.missions[0].events[0].oneShot).toBe(fixture.missions[0].events[0].oneShot);
  });

  it("rejects unsafe dialogue IDs", () => {
    const draft = JSON.parse(JSON.stringify(fixture)) as ContentSetDocument;
    draft.dialogues[0].sequenceId = "../escape";
    const result = validateContentSet(draft, caps);
    expect(result.issues.some(issue => issue.code === "schema")).toBe(true);
  });

  it("previews multi-line moments one line at a time", () => {
    const record = dialogueFixture();
    record.sequence.nodes[0].segments = [
      { speakerIds: [], text: "First sentence." },
      { speakerIds: [], text: "Second sentence." }
    ];
    const workspace = workspaceFixture();
    workspace.dialogues = [record];
    workspace.activeNodeId = "opening";
    const html = renderApp({ ...workspace, selectedType: "dialogue", selectedKey: record.key }, { schemaVersion: 1, rosterVersion: "test", source: "", units: [] }, catalog, [], { step: 0, mode: "full" });
    const previewBody = html.match(/<p class="game-body">([\s\S]*?)<\/p>/)?.[1] ?? "";
    expect(previewBody).toContain("First sentence.");
    expect(previewBody).not.toContain("Second sentence.");
    expect(html).toContain('data-action="preview-next-line"');
    expect(html).toContain("Line 1 of 2");
  });

  it("converts a brand-new default mission without 'none' references and keeps it valid", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.missions = [];
    addMission(ctx);
    const mission = ctx.workspace.missions[0];
    expect(mission.settings.playerFactionId).toBe("");

    const draft = structuredClone(fixture);
    const workspace = draftToWorkspace(draft, caps);
    workspace.missions = [mission];
    workspaceToDraft(draft, workspace, caps);

    const converted = draft.missions.find(item => item.id === mission.id)!;
    expect(converted).toBeDefined();
    expect(converted.settings.playerFactionId).toBeUndefined();
    for (const floor of converted.floors) for (const node of floor.nodes) {
      expect(node.armyId).toBeUndefined();
      expect(node.questId).toBeUndefined();
      expect(node.enemyFactionId).toBeUndefined();
      expect(node.rewardContentId).toBeUndefined();
    }
    const result = validateContentSet(draft, caps);
    expect(result.issues.map(issue => issue.message)).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it("drops empty and 'none' quest references at the convert boundary", () => {
    const draft = JSON.parse(JSON.stringify(fixture)) as ContentSetDocument;
    draft.missions[0].questIds = [
      { id: "none", label: { default: "none", locales: {} } },
      { id: "find-key", label: { default: "Find the Key", locales: {} } }
    ];
    draft.missions[0].floors[0].questPoolIds = [{ id: "none", label: { default: "none", locales: {} } }];
    const workspace = draftToWorkspace(draft, caps);
    expect(workspace.missions[0].questIds).toEqual(["find-key"]);
    expect(workspace.missions[0].floors[0].questPoolIds).toEqual([]);

    workspace.missions[0].questIds = ["", "none", "find-key"];
    workspace.missions[0].floors[0].questPoolIds = ["none", ""];
    workspaceToDraft(draft, workspace, caps);
    expect(draft.missions[0].questIds.map(item => item.id)).toEqual(["find-key"]);
    expect(draft.missions[0].floors[0].questPoolIds).toEqual([]);

    // A "none" board preview loads as the selected-faction-hero default (empty), not a catalog error.
    draft.missions[0].boardPreviewUnitId = { id: "none", label: { default: "none", locales: {} } };
    const reloaded = draftToWorkspace(draft, caps);
    expect(reloaded.missions[0].boardPreviewUnitId).toBe("");
  });

  it("round-trips painted route points through conversion and content validation", () => {
    const draft = JSON.parse(JSON.stringify(fixture)) as ContentSetDocument;
    draft.missions[0].floors[0].routes[0].points = [{ x: 1, y: 1 }];
    const workspace = draftToWorkspace(draft, caps);
    expect(workspace.missions[0].floors[0].routes[0].points).toEqual([{ x: 1, y: 1 }]);
    workspaceToDraft(draft, workspace, caps);
    expect(draft.missions[0].floors[0].routes[0].points).toEqual([{ x: 1, y: 1 }]);
    expect(validateContentSet(draft, caps).issues.some(issue => issue.code === "route-not-adjacent")).toBe(false);
    draft.missions[0].floors[0].routes[0].points = [{ x: 3, y: 1 }];
    expect(validateContentSet(draft, caps).issues.some(issue => issue.code === "route-not-adjacent")).toBe(true);
  });

  it("preserves omitted node references when normalizing a loaded draft", () => {
    const draft = JSON.parse(JSON.stringify(fixture)) as ContentSetDocument;
    for (const floor of draft.missions[0].floors) for (const node of floor.nodes) {
      delete node.armyId;
      delete node.questId;
      delete node.enemyFactionId;
      delete node.rewardContentId;
    }
    delete draft.missions[0].settings.playerFactionId;
    normalizeDraft(draft);
    expect(draft.missions[0].floors[0].nodes[0].armyId).toBeUndefined();
    expect(draft.missions[0].floors[0].nodes[0].questId).toBeUndefined();
    expect(draft.missions[0].settings.playerFactionId).toBeUndefined();
  });
});
