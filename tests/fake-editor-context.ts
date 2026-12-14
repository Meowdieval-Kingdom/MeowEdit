import { readFileSync } from "node:fs";
import path from "node:path";
import { vi } from "vitest";
import type { EditorContext } from "../src/editor/editor-context";
import type { GameCapabilities } from "../src/content/types";
import { catalog, rosterFixture, workspaceFixture } from "./fixtures";
import type { Workspace } from "../src/editor/model";

const caps = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8")) as GameCapabilities;

export interface FakeContext extends EditorContext {
  spies: Record<string, ReturnType<typeof vi.fn>>;
  graph: { zoom_in: ReturnType<typeof vi.fn>; zoom_out: ReturnType<typeof vi.fn>; zoom_reset: ReturnType<typeof vi.fn> };
}

/** Minimal in-memory EditorContext for handler unit tests (no editor mount). */
export function fakeEditorContext(overrides: Partial<EditorContext> = {}): FakeContext {
  const workspace: Workspace = overrides.workspace ?? workspaceFixture();
  const graph = { zoom_in: vi.fn(), zoom_out: vi.fn(), zoom_reset: vi.fn() };
  const spies: Record<string, ReturnType<typeof vi.fn>> = {
    saveWorkspace: vi.fn(), render: vi.fn(), showToast: vi.fn(), syncDraft: vi.fn(),
    schedulePersist: vi.fn(), refreshDerivedView: vi.fn(), onRecordEdited: vi.fn(),
    enterRelatedReturn: vi.fn(), clearRelatedReturns: vi.fn(),
    addNode: vi.fn(), addDialogue: vi.fn(), addQuest: vi.fn(), addArmy: vi.fn(),
    addMissionFloor: vi.fn(), addMissionEvent: vi.fn(), openMissionEventDialog: vi.fn(),
    openRelatedRecord: vi.fn(), moveArmyPlacementTo: vi.fn(() => true), addArmyUnitAt: vi.fn(),
    selectedArmyPickerLevelId: vi.fn(() => "Peasants/Fighter/1"),
    addArmyAbility: vi.fn(), addSelectedArmyUnitSpell: vi.fn(),
    handleMissionCell: vi.fn(), selectMissionNode: vi.fn(),
    connectMissionPlugs: vi.fn(), moveMissionNodeTo: vi.fn(), moveRoutePoint: vi.fn()
  };
  const state = {
    activeEditorStep: 0,
    armyCatalogKind: "units" as EditorContext["armyCatalogKind"],
    armyAbilityCategory: "spells" as EditorContext["armyAbilityCategory"],
    selectedArmyPlacementId: null as string | null,
    selectedArmyBattlefieldEffectId: null as string | null,
    selectedArmyCellRegion: "boon" as "boon" | "bane",
    selectedMissionFloorId: workspace.missions[0]?.floors[0]?.id ?? null,
    selectedMissionNodeId: workspace.missions[0]?.floors[0]?.nodes[0]?.id ?? null,
    selectedMissionEventId: null as string | null,
    selectedMissionRouteId: null as string | null,
    missionInteractionMode: "select" as "select" | "add",
    missionNodeKindDraft: "Battle" as EditorContext["missionNodeKindDraft"],
    missionAddMenuOpen: false,
    pendingMissionPlugFromId: null as string | null
  };
  const ctx: FakeContext = {
    workspace,
    roster: rosterFixture,
    armyCatalog: catalog as unknown as EditorContext["armyCatalog"],
    root: document.createElement("div"),
    editorMode: "guided",
    get activeEditorStep() { return state.activeEditorStep; },
    set activeEditorStep(value) { state.activeEditorStep = value; },
    get armyCatalogKind() { return state.armyCatalogKind; },
    set armyCatalogKind(value) { state.armyCatalogKind = value; },
    get armyAbilityCategory() { return state.armyAbilityCategory; },
    set armyAbilityCategory(value) { state.armyAbilityCategory = value; },
    armyAbilityFilters: { spells: "all", blessings: "all", curses: "all" },
    armyAbilitySelections: { spells: "", blessings: "", curses: "" },
    get selectedArmyPlacementId() { return state.selectedArmyPlacementId; },
    set selectedArmyPlacementId(value) { state.selectedArmyPlacementId = value; },
    get selectedArmyBattlefieldEffectId() { return state.selectedArmyBattlefieldEffectId; },
    set selectedArmyBattlefieldEffectId(value) { state.selectedArmyBattlefieldEffectId = value; },
    get selectedArmyCellRegion() { return state.selectedArmyCellRegion; },
    set selectedArmyCellRegion(value) { state.selectedArmyCellRegion = value; },
    get selectedMissionFloorId() { return state.selectedMissionFloorId; },
    set selectedMissionFloorId(value) { state.selectedMissionFloorId = value; },
    get selectedMissionNodeId() { return state.selectedMissionNodeId; },
    set selectedMissionNodeId(value) { state.selectedMissionNodeId = value; },
    get selectedMissionEventId() { return state.selectedMissionEventId; },
    set selectedMissionEventId(value) { state.selectedMissionEventId = value; },
    get selectedMissionRouteId() { return state.selectedMissionRouteId; },
    set selectedMissionRouteId(value) { state.selectedMissionRouteId = value; },
    get missionInteractionMode() { return state.missionInteractionMode; },
    set missionInteractionMode(value) { state.missionInteractionMode = value; },
    get missionNodeKindDraft() { return state.missionNodeKindDraft; },
    set missionNodeKindDraft(value) { state.missionNodeKindDraft = value; },
    get missionAddMenuOpen() { return state.missionAddMenuOpen; },
    set missionAddMenuOpen(value) { state.missionAddMenuOpen = value; },
    get pendingMissionPlugFromId() { return state.pendingMissionPlugFromId; },
    set pendingMissionPlugFromId(value) { state.pendingMissionPlugFromId = value; },
    currentArmy: () => workspace.selectedType === "army" ? (workspace.armies.find(item => item.key === workspace.selectedKey) ?? workspace.armies[0]) : undefined,
    currentQuest: () => workspace.quests.find(item => item.key === workspace.selectedKey),
    currentDialogue: () => workspace.selectedType === "dialogue" ? workspace.dialogues.find(item => item.key === workspace.selectedKey) : undefined,
    currentMission: () => workspace.missions.find(item => item.key === workspace.selectedKey) ?? workspace.missions[0],
    currentMissionFloor: mission => (mission ?? workspace.missions[0])?.floors.find(floor => floor.id === state.selectedMissionFloorId)
      ?? (mission ?? workspace.missions[0])?.floors[0] ?? null,
    mountDraft: () => null,
    capabilities: caps,
    saveWorkspace: spies.saveWorkspace,
    syncDraft: spies.syncDraft,
    schedulePersist: spies.schedulePersist,
    refreshDerivedView: spies.refreshDerivedView,
    onRecordEdited: spies.onRecordEdited,
    enterRelatedReturn: spies.enterRelatedReturn,
    clearRelatedReturns: spies.clearRelatedReturns,
    render: spies.render,
    showToast: spies.showToast,
    uniqueId: (value, existing, fallback) => {
      const base = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || fallback;
      let candidate = base;
      let suffix = 2;
      while (existing.includes(candidate)) candidate = base + "-" + suffix++;
      return candidate;
    },
    addNode: spies.addNode,
    addDialogue: spies.addDialogue,
    addQuest: spies.addQuest,
    addArmy: spies.addArmy,
    addMissionFloor: spies.addMissionFloor,
    addMissionEvent: spies.addMissionEvent,
    openMissionEventDialog: spies.openMissionEventDialog,
    openRelatedRecord: spies.openRelatedRecord,
    missionRelatedContext: (target, includeQuestInPool) => {
      const mission = workspace.missions[0];
      return mission ? {
        parentType: "mission", parentKey: mission.key, floorId: state.selectedMissionFloorId ?? "",
        nodeId: state.selectedMissionNodeId, target, includeQuestInPool, parentStep: state.activeEditorStep,
        returnLabel: mission.name || "Mission"
      } : null;
    },
    questRelatedContext: (target, battleTargetId) => {
      const quest = workspace.quests[0];
      return quest ? { parentType: "quest", parentKey: quest.key, target, battleTargetId, parentStep: state.activeEditorStep, returnLabel: quest.definition.title || "Quest" } : null;
    },
    questDialogueContext: slot => {
      const quest = workspace.quests[0];
      return quest ? { parentType: "quest", parentKey: quest.key, target: "dialogue", dialogueSlot: slot, parentStep: state.activeEditorStep, returnLabel: quest.definition.title || "Quest" } : null;
    },
    moveArmyPlacementTo: spies.moveArmyPlacementTo,
    addArmyUnitAt: spies.addArmyUnitAt,
    selectedArmyPickerLevelId: spies.selectedArmyPickerLevelId,
    addArmyAbility: spies.addArmyAbility,
    addSelectedArmyUnitSpell: spies.addSelectedArmyUnitSpell,
    addSpeaker: vi.fn(),
    handleMissionCell: spies.handleMissionCell,
    selectMissionNode: spies.selectMissionNode,
    connectMissionPlugs: spies.connectMissionPlugs,
    moveMissionNodeTo: spies.moveMissionNodeTo,
    moveRoutePoint: spies.moveRoutePoint,
    activeDialogueGraph: () => graph,
    spies,
    graph
  } as FakeContext;
  return Object.assign(ctx, overrides) as FakeContext;
}

export function fakeButton(dataset: Record<string, string> = {}): HTMLButtonElement {
  return { dataset } as unknown as HTMLButtonElement;
}
