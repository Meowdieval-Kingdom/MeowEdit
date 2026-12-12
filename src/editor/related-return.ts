import { EditorNavigationHistory, type RelatedEditorReturnContext } from "./editor-navigation";
import type { EditorContext } from "./editor-context";
import type { DialogueRecord, QuestRecord } from "./model";

export const relatedReturnContexts = new EditorNavigationHistory();

export function missionRelatedContext(ctx: EditorContext, target: "army" | "quest-node" | "quest-pool", includeQuestInPool = false): RelatedEditorReturnContext | null {
  const mission = ctx.currentMission();
  const floor = ctx.currentMissionFloor(mission);
  if (!mission || !floor) return null;
  return {
    parentType: "mission", parentKey: mission.key, floorId: floor.id,
    nodeId: ctx.selectedMissionNodeId, target, includeQuestInPool, parentStep: ctx.activeEditorStep,
    returnLabel: mission.name || "Mission"
  };
}

export function missionEventArmyContext(ctx: EditorContext, eventId: string): RelatedEditorReturnContext | null {
  const mission = ctx.currentMission();
  const floor = ctx.currentMissionFloor(mission);
  if (!mission || !floor || !mission.events.some(item => item.id === eventId)) return null;
  return {
    parentType: "mission", parentKey: mission.key, floorId: floor.id,
    nodeId: ctx.selectedMissionNodeId, target: "event-army", eventId, parentStep: ctx.activeEditorStep,
    returnLabel: mission.name || "Mission"
  };
}

export function questRelatedContext(ctx: EditorContext, target: "army", battleTargetId: string): RelatedEditorReturnContext | null {
  const quest = ctx.currentQuest();
  return quest ? { parentType: "quest", parentKey: quest.key, target, battleTargetId, parentStep: ctx.activeEditorStep, returnLabel: quest.definition.title || "Quest" } : null;
}

export function questDialogueContext(ctx: EditorContext, dialogueSlot: keyof QuestRecord["extension"]["dialogueLinks"]): RelatedEditorReturnContext | null {
  const quest = ctx.currentQuest();
  return quest ? { parentType: "quest", parentKey: quest.key, target: "dialogue", dialogueSlot, parentStep: ctx.activeEditorStep, returnLabel: quest.definition.title || "Quest" } : null;
}

export function openRelatedRecord(ctx: EditorContext, type: "army" | "quest" | "dialogue", key: string, context: RelatedEditorReturnContext | null): void {
  const record = type === "army" ? ctx.workspace.armies.find(item => item.key === key)
    : type === "quest" ? ctx.workspace.quests.find(item => item.key === key)
      : ctx.workspace.dialogues.find(item => item.key === key);
  if (!record) return;
  relatedReturnContexts.enter(context);
  ctx.workspace.selectedType = type;
  ctx.workspace.selectedKey = record.key;
  ctx.workspace.activeNodeId = type === "dialogue" ? (record as DialogueRecord).sequence.startNodeId : null;
  ctx.selectedArmyPlacementId = null;
  ctx.activeEditorStep = 0;
  ctx.saveWorkspace();
  ctx.render();
}

export function returnToRelatedParent(ctx: EditorContext): void {
  const context = relatedReturnContexts.current();
  if (!context) return;
  if (context.parentType === "mission") {
    const mission = ctx.workspace.missions.find(item => item.key === context.parentKey);
    if (!mission) return;
    const floor = mission.floors.find(item => item.id === context.floorId) ?? mission.floors[0];
    const node = floor?.nodes.find(item => item.id === context.nodeId);
    if (context.target === "army") {
      const army = ctx.currentArmy();
      if (node && army) node.armyId = army.id;
    } else if (context.target === "event-army") {
      const army = ctx.currentArmy();
      const missionEvent = mission.events.find(item => item.id === context.eventId);
      const action = missionEvent?.actions.find(item => item.kind === "replace-player-army");
      if (army && action) action.armyId = army.id;
    } else {
      const quest = ctx.currentQuest();
      const shouldIncludeQuest = context.target === "quest-node" || context.includeQuestInPool;
      if (quest && shouldIncludeQuest && !mission.questIds.includes(quest.definition.id)) mission.questIds.push(quest.definition.id);
      if (context.target === "quest-node" && node && quest) {
        node.questId = quest.definition.id;
        node.label = quest.definition.title || node.label;
      }
    }
    ctx.workspace.selectedType = "mission";
    ctx.workspace.selectedKey = mission.key;
    ctx.workspace.activeNodeId = null;
    ctx.selectedMissionFloorId = floor?.id ?? null;
    ctx.selectedMissionNodeId = node?.id ?? context.nodeId;
    ctx.selectedMissionEventId = context.target === "event-army" ? context.eventId ?? null : null;
  } else {
    const quest = ctx.workspace.quests.find(item => item.key === context.parentKey);
    if (!quest) return;
    if (context.target === "army") {
      const army = ctx.currentArmy();
      const battle = quest.extension.battleTargets.find(item => item.id === context.battleTargetId);
      if (army && battle) battle.armyId = army.id;
    } else {
      const dialogue = ctx.currentDialogue();
      if (dialogue) quest.extension.dialogueLinks[context.dialogueSlot] = dialogue.sequence.sequenceId;
    }
    ctx.workspace.selectedType = "quest";
    ctx.workspace.selectedKey = quest.key;
    ctx.workspace.activeNodeId = null;
  }
  ctx.activeEditorStep = context.parentStep;
  ctx.selectedArmyPlacementId = null;
  relatedReturnContexts.returnToParent();
  ctx.saveWorkspace();
  ctx.render();
}
