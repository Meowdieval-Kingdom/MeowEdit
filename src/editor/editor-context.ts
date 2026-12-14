import type {
  AdventureNodeKind, ArmyCatalog, ArmyRecord, DialogueRecord, MissionFloor, MissionRecord,
  QuestRecord, UnitRoster, Workspace
} from "./model";
import type { RelatedEditorReturnContext } from "./editor-navigation";
import type { ArmyCatalogKind } from "./army-catalog";
import type { ContentSetDocument, GameCapabilities } from "../content/types";

export type QuestDialogueSlot = "offer" | "active" | "completion" | "failure";
export type ArmyAbilityKindName = "spells" | "blessings" | "curses";

/**
 * The surface the extracted action handlers (dialogue/quest/army/mission) need
 * from the editor shell in main.ts. Mutable selection/step state is exposed
 * through accessors so handlers read and write the shell's live values.
 */
export interface EditorContext {
  workspace: Workspace;
  roster: UnitRoster;
  armyCatalog: ArmyCatalog;
  root: HTMLElement;
  editorMode: "guided" | "full";
  get activeEditorStep(): number;
  set activeEditorStep(value: number);
  get armyCatalogKind(): ArmyCatalogKind;
  set armyCatalogKind(value: ArmyCatalogKind);
  get armyAbilityCategory(): ArmyAbilityKindName;
  set armyAbilityCategory(value: ArmyAbilityKindName);
  armyAbilityFilters: Record<ArmyAbilityKindName, "all" | "field">;
  armyAbilitySelections: Record<ArmyAbilityKindName, string>;
  get selectedArmyPlacementId(): string | null;
  set selectedArmyPlacementId(value: string | null);
  get selectedArmyBattlefieldEffectId(): string | null;
  set selectedArmyBattlefieldEffectId(value: string | null);
  get selectedArmyCellRegion(): "boon" | "bane";
  set selectedArmyCellRegion(value: "boon" | "bane");
  get selectedMissionFloorId(): string | null;
  set selectedMissionFloorId(value: string | null);
  get selectedMissionNodeId(): string | null;
  set selectedMissionNodeId(value: string | null);
  get selectedMissionEventId(): string | null;
  set selectedMissionEventId(value: string | null);
  get selectedMissionRouteId(): string | null;
  set selectedMissionRouteId(value: string | null);
  get missionInteractionMode(): "select" | "add";
  set missionInteractionMode(value: "select" | "add");
  get missionNodeKindDraft(): AdventureNodeKind;
  set missionNodeKindDraft(value: AdventureNodeKind);
  get missionAddMenuOpen(): boolean;
  set missionAddMenuOpen(value: boolean);
  get pendingMissionPlugFromId(): string | null;
  set pendingMissionPlugFromId(value: string | null);

  currentArmy(): ArmyRecord | null;
  currentQuest(): QuestRecord | null;
  currentDialogue(): DialogueRecord | null;
  currentMission(): MissionRecord | null;
  currentMissionFloor(mission?: MissionRecord | null): MissionFloor | null;
  mountDraft(): ContentSetDocument | null;
  capabilities: GameCapabilities;
  saveWorkspace(): void;
  syncDraft(): void;
  schedulePersist(): void;
  refreshDerivedView(): void;
  onRecordEdited(): void;
  enterRelatedReturn(context: RelatedEditorReturnContext | null): void;
  clearRelatedReturns(): void;
  render(): void;
  showToast(message: string, tone?: "success" | "warning" | "error"): void;
  uniqueId(value: string, existing: string[], fallback: string): string;
  addNode(): void;
  addDialogue(context?: RelatedEditorReturnContext | null): void;
  addQuest(context?: RelatedEditorReturnContext | null): void;
  addArmy(context?: RelatedEditorReturnContext | null): void;
  addMissionFloor(): void;
  addMissionEvent(): void;
  openMissionEventDialog(eventId: string): void;
  openRelatedRecord(type: "army" | "quest" | "dialogue", key: string, context: RelatedEditorReturnContext | null): void;
  missionRelatedContext(target: "army" | "quest-node" | "quest-pool", includeQuestInPool?: boolean): RelatedEditorReturnContext | null;
  questRelatedContext(target: "army", battleTargetId: string): RelatedEditorReturnContext | null;
  questDialogueContext(slot: QuestDialogueSlot): RelatedEditorReturnContext | null;
  moveArmyPlacementTo(placementId: string, x: number, y: number): boolean;
  addArmyUnitAt(x: number, y: number, unitId: string): void;
  selectedArmyPickerLevelId(): string | null;
  addArmyAbility(kind: "spell" | "blessing" | "curse"): void;
  addSelectedArmyUnitSpell(): void;
  addSpeaker(nodeIndex: number): void;
  handleMissionCell(x: number, y: number): void;
  selectMissionNode(nodeId: string): void;
  connectMissionPlugs(fromNodeId: string, toNodeId: string): void;
  moveMissionNodeTo(nodeId: string, x: number, y: number): void;
  moveRoutePoint(routeId: string, pointIndex: number, x: number, y: number): void;
  activeDialogueGraph(): { zoom_in(): void; zoom_out(): void; zoom_reset(): void } | null;
}
