import { describe, expect, it, vi } from "vitest";
import { onArmyAction } from "../src/editor/army-actions";
import { onDialogueAction } from "../src/editor/dialogue-actions";
import { onMissionAction } from "../src/editor/mission-actions";
import { onQuestAction } from "../src/editor/quest-actions";
import { SECOND_CHANCE_BLESSING_IDS } from "../src/editor/mission-domain";
import { fakeButton, fakeEditorContext } from "./fake-editor-context";

describe("dialogue actions", () => {
  it("selects nodes and steps, adds nodes, and drives the preview", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "dialogue";
    ctx.workspace.selectedKey = ctx.workspace.dialogues[0].key;
    ctx.workspace.dialogues[0].sequence.nodes.push({ ...ctx.workspace.dialogues[0].sequence.nodes[0], id: "moment-2", actions: [] });
    expect(onDialogueAction(ctx, fakeButton({ nodeId: "moment-2" }), "select-node")).toBe(true);
    expect(ctx.workspace.activeNodeId).toBe("moment-2");
    expect(onDialogueAction(ctx, fakeButton({ step: "2" }), "select-editor-step")).toBe(true);
    expect(ctx.activeEditorStep).toBe(2);
    expect(ctx.selectedMissionEventId).toBeNull();
    expect(onDialogueAction(ctx, fakeButton(), "guided-add-node")).toBe(true);
    expect(ctx.spies.addNode).toHaveBeenCalled();
    expect(ctx.activeEditorStep).toBe(0);
    expect(onDialogueAction(ctx, fakeButton(), "dialogue-graph-zoom-in")).toBe(true);
    expect(ctx.graph.zoom_in).toHaveBeenCalled();
    expect(onDialogueAction(ctx, fakeButton(), "dialogue-graph-zoom-out")).toBe(true);
    expect(ctx.graph.zoom_out).toHaveBeenCalled();
    expect(onDialogueAction(ctx, fakeButton(), "dialogue-graph-zoom-reset")).toBe(true);
    expect(ctx.graph.zoom_reset).toHaveBeenCalled();
    ctx.workspace.previewLineIndex = 0;
    onDialogueAction(ctx, fakeButton(), "preview-next-line");
    expect(ctx.workspace.previewLineIndex).toBe(1);
    onDialogueAction(ctx, fakeButton({ target: "moment-2" }), "preview-choice");
    expect(ctx.workspace.activeNodeId).toBe("moment-2");
    expect(ctx.workspace.previewLineIndex).toBe(0);
    onDialogueAction(ctx, fakeButton({ target: "" }), "preview-choice");
    expect(ctx.spies.showToast).toHaveBeenCalledWith("End dialogue closes this conversation.");
    onDialogueAction(ctx, fakeButton(), "preview-reset");
    expect(ctx.workspace.activeNodeId).toBe(ctx.workspace.dialogues[0].sequence.startNodeId);
    expect(onDialogueAction(ctx, fakeButton(), "unknown-action")).toBe(false);
  });
});

describe("army actions", () => {
  it("filters, categories, places, selects, nudges and removes placements and abilities", () => {
    const ctx = fakeEditorContext();
    const army = ctx.workspace.armies[0];
    expect(onArmyAction(ctx, fakeButton({ kind: "blessings", filter: "field" }), "army-ability-filter")).toBe(true);
    expect(ctx.armyAbilityFilters.blessings).toBe("field");
    onArmyAction(ctx, fakeButton({ kind: "curses" }), "army-ability-category");
    expect(ctx.armyAbilityCategory).toBe("curses");
    onArmyAction(ctx, fakeButton({ x: "2", y: "1" }), "place-army-unit");
    expect(ctx.spies.addArmyUnitAt).toHaveBeenCalledWith(2, 1, "Peasants/Fighter/1");
    const placementId = army.units[0].id;
    onArmyAction(ctx, fakeButton({ placementId }), "select-army-placement");
    expect(ctx.selectedArmyPlacementId).toBe(placementId);
    onArmyAction(ctx, fakeButton({ kind: "buildings" }), "army-catalog-kind");
    expect(ctx.armyCatalogKind).toBe("buildings");
    const before = { x: army.units[0].x, y: army.units[0].y };
    onArmyAction(ctx, fakeButton({ placementId, dx: "1", dy: "0" }), "nudge-army-placement");
    expect(ctx.spies.moveArmyPlacementTo).toHaveBeenCalledWith(placementId, before.x + 1, before.y);
    onArmyAction(ctx, fakeButton(), "add-army-spell");
    onArmyAction(ctx, fakeButton(), "add-army-blessing");
    onArmyAction(ctx, fakeButton(), "add-army-curse");
    expect(ctx.spies.addArmyAbility).toHaveBeenCalledTimes(3);
    army.spellIds.push("fireball");
    onArmyAction(ctx, fakeButton({ abilityId: "fireball", kind: "spells" }), "select-army-ability");
    expect(ctx.armyAbilitySelections.spells).toBe("fireball");
    army.units[0].spellIds = ["shield"];
    onArmyAction(ctx, fakeButton({ index: "0" }), "remove-army-unit-spell");
    expect(army.units[0].spellIds).toEqual([]);
    onArmyAction(ctx, fakeButton({ index: "0" }), "remove-army-spell");
    expect(army.spellIds).toEqual([]);
    onArmyAction(ctx, fakeButton({ region: "bane" }), "cell-blessing-region");
    expect(ctx.selectedArmyCellRegion).toBe("bane");
    onArmyAction(ctx, fakeButton({ placementId }), "remove-army-placement");
    expect(army.units.some(unit => unit.id === placementId)).toBe(false);
    expect(ctx.selectedArmyPlacementId).toBeNull();
    expect(onArmyAction(ctx, fakeButton(), "unknown-action")).toBe(false);
  });

  it("cleans up cell picks when the last blessing of a family is removed", () => {
    const ctx = fakeEditorContext();
    const army = ctx.workspace.armies[0];
    army.blessingIds = ["picked-column"];
    army.cellBlessingPicks = [{ rootId: "lane-root", lane: 2, cells: [], locked: false, baneCells: [] }];
    onArmyAction(ctx, fakeButton({ index: "0" }), "remove-army-blessing");
    expect(army.blessingIds).toEqual([]);
    expect(army.cellBlessingPicks).toEqual([]);
  });
});

describe("quest actions", () => {
  it("creates and opens related armies and dialogues with return contexts", () => {
    const ctx = fakeEditorContext();
    expect(onQuestAction(ctx, fakeButton(), "new-quest")).toBe(true);
    expect(ctx.spies.addQuest).toHaveBeenCalledTimes(1);
    onQuestAction(ctx, fakeButton(), "create-mission-node-quest");
    expect(ctx.spies.addQuest).toHaveBeenCalledWith(expect.objectContaining({ target: "quest-node" }));
    const questId = ctx.workspace.quests[0].definition.id;
    onQuestAction(ctx, fakeButton({ questId }), "open-mission-node-quest");
    expect(ctx.spies.openRelatedRecord).toHaveBeenCalledWith("quest", ctx.workspace.quests[0].key, expect.objectContaining({ target: "quest-node" }));
    onQuestAction(ctx, fakeButton({ targetId: "battle-1" }), "create-quest-battle-army");
    expect(ctx.spies.addArmy).toHaveBeenCalledWith(expect.objectContaining({ target: "army", battleTargetId: "battle-1" }));
    const armyId = ctx.workspace.armies[0].id;
    onQuestAction(ctx, fakeButton({ armyId, targetId: "battle-1" }), "open-quest-battle-army");
    expect(ctx.spies.openRelatedRecord).toHaveBeenCalledWith("army", ctx.workspace.armies[0].key, expect.objectContaining({ target: "army" }));
    onQuestAction(ctx, fakeButton({ slot: "offer" }), "create-quest-dialogue");
    expect(ctx.spies.addDialogue).toHaveBeenCalledWith(expect.objectContaining({ dialogueSlot: "offer" }));
    const dialogueId = ctx.workspace.dialogues[0].sequence.sequenceId;
    onQuestAction(ctx, fakeButton({ slot: "offer", dialogueId }), "open-quest-dialogue");
    expect(ctx.spies.openRelatedRecord).toHaveBeenCalledWith("dialogue", ctx.workspace.dialogues[0].key, expect.objectContaining({ dialogueSlot: "offer" }));
    expect(onQuestAction(ctx, fakeButton(), "unknown-action")).toBe(false);
  });

  it("imports a quest from another locally stored set into the mission pool", () => {
    const ctx = fakeEditorContext();
    const mission = ctx.workspace.missions[0];
    const sourceQuest = {
      schemaVersion: 2, id: "imported-quest",
      title: { default: "Imported Quest", locales: {} },
      description: { default: "", locales: {} },
      sourceKind: "QuestGiver", sourceSlot: "-1", objectiveKind: "Fetch", targetNodeKind: "Battle",
      speakerName: { default: "Elder", locales: {} },
      offerText: { default: "", locales: {} }, activeText: { default: "", locales: {} },
      acceptLabel: { default: "Accept", locales: {} }, declineLabel: { default: "Decline", locales: {} },
      rewardKind: "Sardines", rewardAmount: 5,
      meowEdit: {
        schemaVersion: 2,
        dialogueLinks: { offer: [], active: [], completion: [], failure: [] },
        logicKind: "standard",
        timer: {
          decisionId: { id: "", label: { default: "", locales: {} } },
          payOutcomeId: { id: "", label: { default: "", locales: {} } },
          waitOutcomeId: { id: "", label: { default: "", locales: {} } },
          counterId: { id: "", label: { default: "", locales: {} } },
          counterTarget: 3, counterLabel: { default: "", locales: {} },
          countEvent: "any-battle-completed", paymentResource: "sardines",
          paymentAmount: 0, paymentCompletesImmediately: false, completionEffects: []
        },
        completionEffects: [],
        fetchItems: [{ id: "letter", displayName: { default: "Letter", locales: {} }, count: 1 }],
        battleTargets: [], killCount: null, minimumNodeDistances: []
      }
    };
    localStorage.setItem("meowedit.v2.sets.local", JSON.stringify({
      "other-set": { draft: { quests: [sourceQuest] } }
    }));
    onQuestAction(ctx, fakeButton({ setId: "other-set", questId: "imported-quest" }), "import-set-quest");
    expect(mission.questIds).toContain("imported-quest");
    expect(ctx.workspace.quests.some(quest => quest.definition.id === "imported-quest")).toBe(true);
    localStorage.removeItem("meowedit.v2.sets.local");
  });

  it("imports a quest via cloud fetch when the set is not cached locally", async () => {
    const ctx = fakeEditorContext();
    const mission = ctx.workspace.missions[0];
    const sourceQuest = {
      schemaVersion: 2, id: "cloud-quest",
      title: { default: "Cloud Quest", locales: {} },
      description: { default: "", locales: {} },
      sourceKind: "QuestGiver", sourceSlot: "-1", objectiveKind: "Fetch", targetNodeKind: "Battle",
      speakerName: { default: "Elder", locales: {} },
      offerText: { default: "", locales: {} }, activeText: { default: "", locales: {} },
      acceptLabel: { default: "Accept", locales: {} }, declineLabel: { default: "Decline", locales: {} },
      rewardKind: "Sardines", rewardAmount: 5,
      meowEdit: {
        schemaVersion: 2,
        dialogueLinks: { offer: [], active: [], completion: [], failure: [] },
        logicKind: "standard",
        timer: {
          decisionId: { id: "", label: { default: "", locales: {} } },
          payOutcomeId: { id: "", label: { default: "", locales: {} } },
          waitOutcomeId: { id: "", label: { default: "", locales: {} } },
          counterId: { id: "", label: { default: "", locales: {} } },
          counterTarget: 3, counterLabel: { default: "", locales: {} },
          countEvent: "any-battle-completed", paymentResource: "sardines",
          paymentAmount: 0, paymentCompletesImmediately: false, completionEffects: []
        },
        completionEffects: [],
        fetchItems: [{ id: "letter", displayName: { default: "Letter", locales: {} }, count: 1 }],
        battleTargets: [], killCount: null, minimumNodeDistances: []
      }
    };
    const bridge = await import("../src/bridge-context");
    bridge.setBridgeFetch(async requestPath => {
      if (requestPath === "/v1/editor/mission-sets/cloud-set")
        return new Response(JSON.stringify({ draft: { quests: [sourceQuest] } }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response("{}", { status: 404 });
    });
    try {
      onQuestAction(ctx, fakeButton({ setId: "cloud-set", questId: "cloud-quest" }), "import-set-quest");
      await vi.waitFor(() => expect(mission.questIds).toContain("cloud-quest"));
      expect(ctx.workspace.quests.some(quest => quest.definition.id === "cloud-quest")).toBe(true);
    } finally {
      bridge.resetBridgeFetch();
    }
  });
});

describe("mission actions", () => {
  it("delegates floor and event creation and edits events and conditions", () => {
    const ctx = fakeEditorContext();
    const mission = ctx.workspace.missions[0];
    const floor = mission.floors[0];
    const battle = floor.nodes.find(node => node.kind === "Battle")!;
    onMissionAction(ctx, fakeButton(), "mission-add-floor");
    expect(ctx.spies.addMissionFloor).toHaveBeenCalled();
    onMissionAction(ctx, fakeButton(), "mission-add-event");
    expect(ctx.spies.addMissionEvent).toHaveBeenCalled();
    onMissionAction(ctx, fakeButton({ eventId: "event-1" }), "mission-open-event");
    expect(ctx.spies.openMissionEventDialog).toHaveBeenCalledWith("event-1");
    ctx.selectedMissionNodeId = battle.id;
    const eventsBefore = mission.events.length;
    onMissionAction(ctx, fakeButton(), "mission-add-node-event");
    expect(mission.events).toHaveLength(eventsBefore + 1);
    const created = mission.events[mission.events.length - 1];
    expect(created.trigger).toBe("before-battle");
    expect(created.nodeId).toBe(battle.id);
    expect(ctx.spies.openMissionEventDialog).toHaveBeenCalledWith(created.id);
    onMissionAction(ctx, fakeButton({ eventId: created.id }), "mission-select-event");
    expect(ctx.selectedMissionEventId).toBe(created.id);
    onMissionAction(ctx, fakeButton({ eventId: created.id }), "mission-add-event-action");
    expect(created.actions).toEqual([{ kind: "replace-player-army", armyId: "" }]);
    onMissionAction(ctx, fakeButton({ eventId: created.id, kind: "dialogue" }), "mission-add-event-action-kind");
    onMissionAction(ctx, fakeButton({ eventId: created.id, kind: "grant-blessings" }), "mission-add-event-action-kind");
    onMissionAction(ctx, fakeButton({ eventId: created.id, kind: "restart-battle" }), "mission-add-event-action-kind");
    expect(created.actions.map(action => action.kind)).toEqual(["replace-player-army", "dialogue", "grant-blessings", "restart-battle"]);
    onMissionAction(ctx, fakeButton({ eventId: created.id }), "mission-add-event-condition");
    expect(created.conditions).toHaveLength(1);
    onMissionAction(ctx, fakeButton({ eventId: created.id, index: "0" }), "mission-remove-event-condition");
    expect(created.conditions).toHaveLength(0);
    onMissionAction(ctx, fakeButton({ eventId: created.id, index: "0" }), "mission-remove-event-action");
    expect(created.actions).toHaveLength(3);
    onMissionAction(ctx, fakeButton({ eventId: created.id }), "mission-remove-event");
    expect(mission.events.some(event => event.id === created.id)).toBe(false);
    expect(onMissionAction(ctx, fakeButton(), "unknown-action")).toBe(false);
  });

  it("scrolls to and flashes the mission validation section from the badge", () => {
    const ctx = fakeEditorContext();
    const target = document.createElement("section");
    target.id = "mission-validation";
    const scrollIntoView = vi.fn();
    target.scrollIntoView = scrollIntoView;
    ctx.root.append(target);
    expect(onMissionAction(ctx, fakeButton(), "mission-show-issues")).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledWith(expect.objectContaining({ block: "start" }));
    expect(target.classList.contains("issue-focus-flash")).toBe(true);
  });

  it("composes a second-chance event with persistent blessing ids", () => {
    const ctx = fakeEditorContext();
    const mission = ctx.workspace.missions[0];
    mission.events.push({ id: "sc", trigger: "battle-lost", actions: [] });
    ctx.selectedMissionEventId = "sc";
    onMissionAction(ctx, fakeButton({ eventId: "sc" }), "mission-add-second-chance");
    const event = mission.events.find(item => item.id === "sc")!;
    expect(event.actions.map(action => action.kind)).toEqual(["dialogue", "grant-blessings", "restart-battle"]);
    expect(event.actions[1]).toMatchObject({ ids: SECOND_CHANCE_BLESSING_IDS });
  });

  it("edits floors, pools, shop offers, nodes and quests", () => {
    const ctx = fakeEditorContext();
    const mission = ctx.workspace.missions[0];
    const floor = mission.floors[0];
    const questId = ctx.workspace.quests[0].definition.id;
    onMissionAction(ctx, fakeButton({ questId }), "mission-toggle-quest");
    // workspaceFixture mission may already carry the quest; toggle twice returns to start.
    onMissionAction(ctx, fakeButton({ questId }), "mission-toggle-quest");
    onMissionAction(ctx, fakeButton({ kind: "Blessing" }), "mission-toggle-shop-pool");
    onMissionAction(ctx, fakeButton({ kind: "Unit", scope: "floor" }), "mission-toggle-shop-pool");
    onMissionAction(ctx, fakeButton(), "mission-toggle-floor-shop-mode");
    onMissionAction(ctx, fakeButton(), "mission-toggle-floor-shop-mode");
    onMissionAction(ctx, fakeButton(), "mission-add-shop-pool");
    expect(ctx.workspace.shopPools).toHaveLength(1);
    onMissionAction(ctx, fakeButton({ index: "0", kind: "Unit" }), "mission-toggle-defined-shop-pool");
    expect(ctx.workspace.shopPools![0].kinds).toEqual(["Unit"]);
    onMissionAction(ctx, fakeButton({ index: "0" }), "mission-remove-shop-pool");
    expect(ctx.workspace.shopPools).toEqual([]);
    const shop = floor.nodes.find(node => node.kind === "Shop") ?? floor.nodes[0];
    ctx.selectedMissionNodeId = shop.id;
    onMissionAction(ctx, fakeButton({ nodeId: shop.id }), "mission-add-shop-offer");
    onMissionAction(ctx, fakeButton({ index: "0" }), "mission-remove-shop-offer");
    onMissionAction(ctx, fakeButton({ kind: "Quest" }), "mission-node-tool");
    expect(ctx.missionInteractionMode).toBe("add");
    onMissionAction(ctx, fakeButton(), "mission-toggle-add-menu");
    expect(ctx.missionAddMenuOpen).toBe(true);
    onMissionAction(ctx, fakeButton(), "mission-select-mode");
    expect(ctx.missionInteractionMode).toBe("select");
    onMissionAction(ctx, fakeButton({ x: "1", y: "1" }), "mission-cell");
    expect(ctx.spies.handleMissionCell).toHaveBeenCalledWith(1, 1);
    onMissionAction(ctx, fakeButton({ nodeId: shop.id }), "mission-node");
    expect(ctx.spies.selectMissionNode).toHaveBeenCalledWith(shop.id);
    onMissionAction(ctx, fakeButton(), "mission-back-to-map");
    expect(ctx.activeEditorStep).toBe(1);
    expect(onMissionAction(ctx, fakeButton(), "unknown-action")).toBe(false);
  });

  it("removes floors, nodes and routes and toggles route direction", () => {
    const ctx = fakeEditorContext();
    const mission = ctx.workspace.missions[0];
    const floor = mission.floors[0];
    floor.routes.push({ id: "route-1", fromNodeId: floor.nodes[0].id, toNodeId: floor.nodes[1]?.id ?? "", oneWay: false });
    onMissionAction(ctx, fakeButton({ routeId: "route-1" }), "mission-toggle-route-direction");
    expect(floor.routes.find(route => route.id === "route-1")?.oneWay).toBe(true);
    expect(ctx.selectedMissionRouteId).toBe("route-1");
    onMissionAction(ctx, fakeButton({ routeId: "route-1" }), "mission-remove-route");
    expect(floor.routes.some(route => route.id === "route-1")).toBe(false);
    const battle = floor.nodes.find(node => node.kind === "Battle")!;
    ctx.selectedMissionNodeId = battle.id;
    onMissionAction(ctx, fakeButton(), "mission-remove-node");
    expect(floor.nodes.some(node => node.id === battle.id)).toBe(false);
    mission.floors.push(structuredClone(mission.floors[0]));
    mission.floors[1].id = "floor-2";
    mission.floors[1].number = 2;
    vi.stubGlobal("confirm", () => true);
    ctx.selectedMissionFloorId = "floor-2";
    onMissionAction(ctx, fakeButton(), "mission-remove-floor");
    expect(mission.floors).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});

describe("mission floor and pool actions", () => {
  it("selects floors, switches floor modes, and toggles floor pools", () => {
    const ctx = fakeEditorContext();
    const mission = ctx.workspace.missions[0];
    mission.floors.push(structuredClone(mission.floors[0]));
    mission.floors[1].id = "floor-2";
    mission.floors[1].number = 2;
    mission.floors[1].mode = "random";
    mission.floors[1].nodes = [];
    mission.floors[1].routes = [];
    ctx.selectedMissionFloorId = "floor-2";
    onMissionAction(ctx, fakeButton({ mode: "authored" }), "mission-set-floor-mode");
    expect(mission.floors[1].mode).toBe("authored");
    expect(mission.floors[1].nodes.length).toBeGreaterThan(0);
    onMissionAction(ctx, fakeButton({ floorId: mission.floors[0].id }), "mission-select-floor");
    expect(ctx.selectedMissionFloorId).toBe(mission.floors[0].id);
    onMissionAction(ctx, fakeButton(), "mission-toggle-floor-pool-mode");
    expect(mission.floors[0].questPoolMode).toBe("custom");
    onMissionAction(ctx, fakeButton(), "mission-toggle-floor-pool-mode");
    expect(mission.floors[0].questPoolMode).toBe("mission");
    const questId = ctx.workspace.quests[0].definition.id;
    if (!mission.questIds.includes(questId)) mission.questIds.push(questId);
    onMissionAction(ctx, fakeButton(), "mission-toggle-floor-pool-mode");
    expect(mission.floors[0].questPoolIds).toContain(questId);
    onMissionAction(ctx, fakeButton({ questId }), "mission-toggle-floor-quest");
    expect(mission.floors[0].questPoolIds).not.toContain(questId);
    onMissionAction(ctx, fakeButton({ questId }), "mission-toggle-floor-quest");
    expect(mission.floors[0].questPoolIds).toContain(questId);
    ctx.activeEditorStep = 3;
    mission.events.push({ id: "ev-1", trigger: "mission-start", actions: [] });
    onMissionAction(ctx, fakeButton(), "mission-edit-events");
    expect(ctx.activeEditorStep).toBe(2);
    onMissionAction(ctx, fakeButton({ eventId: "ev-1" }), "mission-events-back");
    expect(ctx.selectedMissionEventId).toBeNull();
  });
});

describe("remaining handler branches", () => {
  it("arranges the dialogue graph and adds plain nodes", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "dialogue";
    ctx.workspace.selectedKey = ctx.workspace.dialogues[0].key;
    onDialogueAction(ctx, fakeButton(), "dialogue-graph-arrange");
    expect(ctx.spies.saveWorkspace).toHaveBeenCalled();
    expect(ctx.spies.render).toHaveBeenCalled();
    onDialogueAction(ctx, fakeButton(), "add-node");
    expect(ctx.spies.addNode).toHaveBeenCalled();
  });

  it("opens and creates mission pool quests", () => {
    const ctx = fakeEditorContext();
    const questId = ctx.workspace.quests[0].definition.id;
    onQuestAction(ctx, fakeButton({ questId }), "open-mission-pool-quest");
    expect(ctx.spies.openRelatedRecord).toHaveBeenCalledWith("quest", ctx.workspace.quests[0].key, expect.objectContaining({ target: "quest-pool" }));
    onQuestAction(ctx, fakeButton(), "create-mission-pool-quest");
    expect(ctx.spies.addQuest).toHaveBeenCalledWith(expect.objectContaining({ target: "quest-pool", includeQuestInPool: true }));
  });

  it("delegates unit spell adds, rejects inactive ability selection, and keeps picks with a same-family blessing", () => {
    const ctx = fakeEditorContext();
    onArmyAction(ctx, fakeButton(), "add-army-unit-spell");
    expect(ctx.spies.addSelectedArmyUnitSpell).toHaveBeenCalled();
    const renders = ctx.spies.render.mock.calls.length;
    onArmyAction(ctx, fakeButton({ abilityId: "not-active", kind: "spells" }), "select-army-ability");
    expect(ctx.spies.render.mock.calls.length).toBe(renders);
    const army = ctx.workspace.armies[0];
    army.blessingIds = ["picked-column", "picked-column"];
    army.cellBlessingPicks = [{ rootId: "lane-root", lane: 2, cells: [], locked: false, baneCells: [] }];
    onArmyAction(ctx, fakeButton({ index: "0" }), "remove-army-blessing");
    expect(army.blessingIds).toEqual(["picked-column"]);
    expect(army.cellBlessingPicks).toHaveLength(1);
  });
});
