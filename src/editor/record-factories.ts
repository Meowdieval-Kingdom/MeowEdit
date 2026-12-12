import type { EditorContext } from "./editor-context";
import { createKey, DEFAULT_QUEST, emptyQuestExtension, uniqueId, type DialogueNode, type DialogueRecord, type FaceMood, type MissionRecord, type QuestRecord } from "./model";
import { createMissionFloor } from "./mission-domain";
import type { RelatedEditorReturnContext } from "./editor-navigation";

export function addDialogue(ctx: EditorContext, returnContext: RelatedEditorReturnContext | null = null): void {
  ctx.enterRelatedReturn(returnContext);
  const id = uniqueId("new-dialogue", ctx.workspace.dialogues.map(item => item.sequence.sequenceId), "new-dialogue");
  const key = createKey("dialogue");
  const record: DialogueRecord = {
    key,
    sequenceIdAuto: true,
    sequence: {
      schemaVersion: 1,
      sequenceId: id,
      startNodeId: "opening",
      pauseMode: "pause",
      defaultCharactersPerSecond: 34,
      nodes: [{
        id: "opening",
        headline: "",
        textSpeed: "default",
        speakers: [],
        segments: [{ speakerIds: [], text: "" }],
        actions: []
      }]
    }
  };
  ctx.workspace.dialogues.push(record);
  ctx.workspace.selectedType = "dialogue";
  ctx.workspace.selectedKey = key;
  ctx.workspace.activeNodeId = "opening";
  ctx.activeEditorStep = 0;
  ctx.saveWorkspace();
  ctx.render();
}

export function addQuest(ctx: EditorContext, returnContext: RelatedEditorReturnContext | null = null): void {
  ctx.enterRelatedReturn(returnContext);
  const existing = ctx.workspace.quests.map(item => item.definition.id);
  const id = uniqueId("new-adventure-quest", existing, "new-adventure-quest");
  const key = createKey("quest");
  const record: QuestRecord = {
    key,
    idAuto: true,
    definition: { ...DEFAULT_QUEST, id, title: "New Adventure Quest" },
    extension: emptyQuestExtension()
  };
  record.extension.battleTargets.push({ id: "battle-1", label: "Battle 1", nodeKind: "Battle", floorOffset: 0, armyId: "" });
  ctx.workspace.quests.push(record);
  if (returnContext?.parentType === "mission") {
    const mission = ctx.workspace.missions.find(item => item.key === returnContext.parentKey);
    if (mission && (returnContext.target === "quest-node" || returnContext.includeQuestInPool) && !mission.questIds.includes(id))
      mission.questIds.push(id);
    if (mission && returnContext.target === "quest-node" && returnContext.nodeId) {
      const node = mission.floors.flatMap(floor => floor.nodes).find(item => item.id === returnContext.nodeId);
      if (node) {
        node.questId = id;
        node.label = record.definition.title;
      }
    }
  }
  ctx.workspace.selectedType = "quest";
  ctx.workspace.selectedKey = key;
  ctx.workspace.activeNodeId = null;
  ctx.activeEditorStep = 0;
  ctx.saveWorkspace();
  ctx.render();
}

export function addArmy(ctx: EditorContext, returnContext: RelatedEditorReturnContext | null = null): void {
  ctx.enterRelatedReturn(returnContext);
  const key = createKey("army");
  const name = "Army " + (ctx.workspace.armies.length + 1);
  const id = uniqueId(name, ctx.workspace.armies.map(item => item.id), "army");
  ctx.workspace.armies.push({ key, id, idAuto: true, name, previewFloor: 1, units: [], spellIds: [], blessingIds: [] });
  ctx.workspace.selectedType = "army";
  ctx.workspace.selectedKey = key;
  ctx.workspace.activeNodeId = null;
  ctx.selectedArmyPlacementId = null;
  ctx.armyCatalogKind = "units";
  ctx.activeEditorStep = 0;
  ctx.saveWorkspace();
  ctx.render();
}

export function addMission(ctx: EditorContext): void {
  ctx.clearRelatedReturns();
  ctx.selectedMissionEventId = null;
  const name = "New Mission";
  const id = uniqueId(name, ctx.workspace.missions.map(item => item.id), "mission");
  const key = createKey("mission");
  const mission: MissionRecord = {
    key, id, idAuto: true, name, description: "", boardPreviewUnitId: "", questIds: [], events: [],
    floors: [createMissionFloor(1)],
    settings: {
      startingLives: 3, startingSardines: 10, startingNodeCount: 12, playerFactionId: "",
      factionSelectionEnabled: true, battleShopEnabled: true,
      sardinePayoutEnabled: true, sardinePayoutBase: 10, sardinePayoutPerFloor: 1,
      shopPoolKinds: ["Unit", "Blessing", "Research", "SpellUnlock"],
      questNodeCountPerRandomFloor: 2, shopNodeCountPerRandomFloor: 3, nodeGrowthPerFloor: 2,
      continueWithGeneratedFloors: false, blessingsEnabled: true, restoreArmyAfterLoss: true
    }
  };
  ctx.workspace.missions.push(mission);
  ctx.workspace.selectedType = "mission";
  ctx.workspace.selectedKey = key;
  ctx.workspace.activeNodeId = null;
  ctx.selectedMissionFloorId = mission.floors[0].id;
  ctx.selectedMissionNodeId = mission.floors[0].nodes[0]?.id ?? null;
  ctx.missionInteractionMode = "select";
  ctx.missionAddMenuOpen = false;
  ctx.pendingMissionPlugFromId = null;
  ctx.selectedMissionRouteId = null;
  ctx.activeEditorStep = 0;
  ctx.saveWorkspace();
  ctx.render();
}

export function addMissionFloor(ctx: EditorContext): void {
  const mission = ctx.currentMission();
  if (!mission) return;
  const number = mission.floors.reduce((max, floor) => Math.max(max, floor.number), 0) + 1;
  const floor = createMissionFloor(number);
  mission.floors.push(floor);
  ctx.selectedMissionFloorId = floor.id;
  ctx.selectedMissionNodeId = floor.nodes[0]?.id ?? null;
  ctx.missionAddMenuOpen = false;
  ctx.missionInteractionMode = "select";
  ctx.pendingMissionPlugFromId = null;
  ctx.selectedMissionRouteId = null;
  ctx.activeEditorStep = 1;
  ctx.saveWorkspace();
  ctx.render();
}

export function addNode(ctx: EditorContext): void {
  const record = ctx.currentDialogue();
  if (!record) return;
  const ids = record.sequence.nodes.map(node => node.id);
  const id = uniqueId("node-" + (ids.length + 1), ids, "node");
  // Reuse the previous moment's speaker and delivery defaults so several moments
  // can be added in a row. Text and branching always start fresh.
  const previous = record.sequence.nodes[record.sequence.nodes.length - 1];
  const speakers = (previous?.speakers ?? []).map((speaker, index) => ({
    ...speaker,
    id: uniqueId("speaker-" + (index + 1), [], "speaker")
  }));
  const speakerIds = new Map((previous?.speakers ?? []).map((speaker, index) => [speaker.id, speakers[index].id]));
  const node: DialogueNode = {
    id,
    headline: "",
    textSpeed: previous?.textSpeed ?? "default",
    ...(previous?.originalTextSpeed === undefined ? {} : { originalTextSpeed: previous.originalTextSpeed }),
    ...(previous?.continueLabel ? { continueLabel: previous.continueLabel } : {}),
    speakers,
    segments: [{
      speakerIds: (previous?.segments[0]?.speakerIds ?? []).map(speakerId => speakerIds.get(speakerId) ?? speakerId),
      text: ""
    }],
    actions: []
  };
  record.sequence.nodes.push(node);
  if (record.sequence.nodes.length === 1) record.sequence.startNodeId = id;
  ctx.workspace.activeNodeId = id;
  ctx.saveWorkspace();
  ctx.render();
}

export function addSpeaker(ctx: EditorContext, nodeIndex: number): void {
  const record = ctx.currentDialogue();
  const node = record?.sequence.nodes[nodeIndex];
  if (!node || node.speakers.length >= 2) return;
  const side = node.speakers.some(speaker => speaker.side === "left") ? "right" : "left";
  const speakerId = uniqueId("speaker-" + (node.speakers.length + 1), node.speakers.map(speaker => speaker.id), "speaker");
  node.speakers.push({
    id: speakerId,
    unitId: "",
    displayName: "",
    side,
    mood: "Normal" as FaceMood
  });
  ctx.saveWorkspace();
  ctx.render();
}
