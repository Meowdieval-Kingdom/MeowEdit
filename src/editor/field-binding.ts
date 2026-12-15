import type { EditorContext } from "./editor-context";
import { slugify, uniqueId, type MissionRecord, type QuestRecord } from "./model";
import { findCondition } from "../content/registries";

function setValue(target: unknown, path: string, value: unknown): void {
  const parts = path.split(".");
  let cursor = target as Record<string, unknown>;
  for (let i = 0; i < parts.length - 1; i++) {
    const key = parts[i];
    const next = cursor[key];
    if (next === null || typeof next !== "object") return;
    cursor = next as Record<string, unknown>;
  }
  const finalKey = parts[parts.length - 1];
  if (finalKey === "speakerIds" && typeof value === "string") {
    cursor[finalKey] = value ? value.split(",").filter(Boolean) : [];
    return;
  }
  cursor[finalKey] = value;
}

function selectedDocument(ctx: EditorContext): object | null {
  return ctx.currentDialogue()?.sequence ?? ctx.currentQuest() ?? ctx.currentArmy() ?? ctx.currentMission() ?? null;
}

function fieldValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): unknown {
  if (element instanceof HTMLInputElement && element.type === "checkbox") return element.checked;
  if (element instanceof HTMLInputElement && element.type === "number") return element.value === "" ? 0 : Number(element.value);
  if (element instanceof HTMLSelectElement && element.dataset.optionalNumber === "true") return element.value === "" ? undefined : Number(element.value);
  if (element instanceof HTMLSelectElement && element.dataset.number === "true") return Number(element.value);
  return element.value;
}

function reconcileMissionEventTarget(event: MissionRecord["events"][number], mission: MissionRecord): void {
  if (event.trigger === "mission-start") {
    delete event.floorNumber;
    delete event.nodeId;
    return;
  }
  if (!event.nodeId) { delete event.nodeId; return; }
  if (event.floorNumber === undefined) { delete event.nodeId; return; }
  const floor = mission.floors.find(item => item.number === event.floorNumber);
  const node = floor?.nodes.find(item => item.id === event.nodeId);
  const isBattleTrigger = event.trigger === "before-battle" || event.trigger === "after-battle";
  if (!node || isBattleTrigger && node.kind !== "Battle" && node.kind !== "Boss" ||
      event.trigger === "node-cleared" && node.kind === "Start") delete event.nodeId;
}

export function bindField(ctx: EditorContext, element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): void {
  const path = element.dataset.bind;
  const documentValue = selectedDocument(ctx);
  if (!path || !documentValue) return;
  // A field event that leaves the workspace byte-identical is not an edit:
  // no pending entry, no draft sync, no dirty state. (Re-selecting the same
  // option, toggling a checkbox back, focusing a field, etc.)
  const before = JSON.stringify(ctx.workspace);
  const value = fieldValue(element);
  const dialogue = ctx.currentDialogue();
  if (path.startsWith("locales.")) {
    const record = (dialogue ?? documentValue) as { locales?: Record<string, Record<string, string>> };
    const [, locale, ...fieldParts] = path.split(".");
    const fieldPath = fieldParts.join(".");
    if (locale && fieldPath && typeof value === "string") {
      record.locales ??= {};
      record.locales[fieldPath] ??= {};
      if (value) record.locales[fieldPath][locale] = value;
      else delete record.locales[fieldPath][locale];
      if (JSON.stringify(ctx.workspace) === before) return;
      ctx.saveWorkspace();
      const saveButton = ctx.root.querySelector<HTMLButtonElement>('[data-action="save-package"]');
      if (saveButton) saveButton.disabled = false;
      if (ctx.workspace.selectedType && ctx.workspace.selectedKey)
        ctx.onRecordEdited();
      ctx.syncDraft();
    }
    return;
  }
  const previousSequenceId = dialogue?.sequence.sequenceId;
  const automaticSequenceId = dialogue?.sequenceIdAuto && path === "nodes.0.editorLabel" && typeof value === "string"
    ? uniqueId(value, ctx.workspace.dialogues.filter(item => item.key !== dialogue.key).map(item => item.sequence.sequenceId), "new-dialogue")
    : undefined;
  const nodeIdMatch = path.match(/^nodes\.(\d+)\.id$/);
  const previousNodeId = nodeIdMatch && dialogue
    ? dialogue.sequence.nodes[Number(nodeIdMatch[1])]?.id
    : undefined;
  const unitPathMatch = path.match(/^nodes\.(\d+)\.speakers\.(\d+)\.unitId$/);
  const speakerBeforeUnitChange = dialogue && unitPathMatch
    ? dialogue.sequence.nodes[Number(unitPathMatch[1])]?.speakers[Number(unitPathMatch[2])]
    : undefined;
  const previousSpeakerUnitId = speakerBeforeUnitChange?.unitId;
  const previousSpeakerDisplayName = speakerBeforeUnitChange?.displayName ?? "";
  const previousRosterName = ctx.roster.units.find(unit => unit.id === previousSpeakerUnitId)?.displayName;
  const shouldFollowRosterName = !previousSpeakerDisplayName || previousSpeakerDisplayName === previousRosterName;
  const previousQuestTitle = path === "definition.title" ? ctx.currentQuest()?.definition.title : undefined;
  setValue(documentValue, path, value);
  const missionDocument = ctx.currentMission();
  const battleShopPath = path.match(/^floors\.(\d+)\.nodes\.(\d+)\.battleShopEnabled$/);
  if (battleShopPath && missionDocument) {
    const node = missionDocument.floors[Number(battleShopPath[1])]?.nodes[Number(battleShopPath[2])];
    if (node) {
      if (value === "inherit") delete node.battleShopEnabled;
      else node.battleShopEnabled = value === "enabled";
    }
  }
  const battlePoolModePath = path.match(/^floors\.(\d+)\.nodes\.(\d+)\.shopPoolMode$/);
  if (battlePoolModePath && missionDocument) {
    const node = missionDocument.floors[Number(battlePoolModePath[1])]?.nodes[Number(battlePoolModePath[2])];
    if (node && value === "exact") node.shopOfferMode = "exact";
  }
  const textSpeedPath = path.match(/^nodes\.(\d+)\.textSpeed$/);
  if (dialogue && textSpeedPath) {
    const node = dialogue.sequence.nodes[Number(textSpeedPath[1])];
    if (node) delete node.originalTextSpeed;
  }
  const shopOfferKindPath = path.match(/^floors\.(\d+)\.nodes\.(\d+)\.shopOffers\.(\d+)\.kind$/);
  const eventTriggerPath = path.match(/^events\.(\d+)\.trigger$/);
  const eventFloorPath = path.match(/^events\.(\d+)\.floorNumber$/);
  const eventTargetIndex = eventTriggerPath ? Number(eventTriggerPath[1]) : eventFloorPath ? Number(eventFloorPath[1]) : -1;
  if (missionDocument && eventTargetIndex >= 0) {
    const missionEvent = missionDocument.events[eventTargetIndex];
    if (missionEvent) reconcileMissionEventTarget(missionEvent, missionDocument);
  }
  const eventNodePath = path.match(/^events\.(\d+)\.nodeId$/);
  if (missionDocument && eventNodePath) {
    const missionEvent = missionDocument.events[Number(eventNodePath[1])];
    if (missionEvent) reconcileMissionEventTarget(missionEvent, missionDocument);
  }
  const eventConditionKeyPath = path.match(/^events\.(\d+)\.conditions\.(\d+)\.key$/);
  if (missionDocument && eventConditionKeyPath) {
    const condition = missionDocument.events[Number(eventConditionKeyPath[1])]?.conditions?.[Number(eventConditionKeyPath[2])];
    const entry = findCondition(String(value ?? ""));
    // A condition that takes no argument must not carry a stale value.
    if (condition && (!entry || entry.parameters.length === 0)) condition.value = null;
  }
  if (shopOfferKindPath && missionDocument) {
    const offer = missionDocument.floors[Number(shopOfferKindPath[1])]?.nodes[Number(shopOfferKindPath[2])]?.shopOffers[Number(shopOfferKindPath[3])];
    if (offer) offer.contentId = "";
  }
  if (dialogue && path === "sequenceId") dialogue.sequenceIdAuto = false;
  if (dialogue && automaticSequenceId) dialogue.sequence.sequenceId = automaticSequenceId;
  if (dialogue && ((path === "sequenceId" && typeof value === "string") || automaticSequenceId)) {
    const nextSequenceId = automaticSequenceId || String(value);
    for (const quest of ctx.workspace.quests) {
      for (const link of Object.keys(quest.extension.dialogueLinks) as Array<keyof QuestRecord["extension"]["dialogueLinks"]>) {
        if (quest.extension.dialogueLinks[link] === previousSequenceId) {
          quest.extension.dialogueLinks[link] = nextSequenceId;
        }
      }
    }
  }
  if (dialogue && unitPathMatch) {
    const speaker = dialogue.sequence.nodes[Number(unitPathMatch[1])]?.speakers[Number(unitPathMatch[2])];
    if (speaker) {
      const selectedUnit = ctx.roster.units.find(unit => unit.id === String(value));
      if (selectedUnit && shouldFollowRosterName) speaker.displayName = selectedUnit.displayName;
      else if (!value && shouldFollowRosterName) speaker.displayName = "";
    }
  }
  if (dialogue && nodeIdMatch && previousNodeId && typeof value === "string" && value !== previousNodeId) {
    if (dialogue.sequence.startNodeId === previousNodeId) dialogue.sequence.startNodeId = value;
    if (ctx.workspace.activeNodeId === previousNodeId) ctx.workspace.activeNodeId = value;
    for (const node of dialogue.sequence.nodes) {
      if (node.continueTargetNodeId === previousNodeId) node.continueTargetNodeId = value;
      for (const action of node.actions) {
        if (action.targetNodeId === previousNodeId) action.targetNodeId = value;
      }
    }
  }
  const army = ctx.currentArmy();
  if (army && path === "name") {
    if (army.idAuto && typeof value === "string") {
      army.id = uniqueId(value, ctx.workspace.armies.filter(item => item.key !== army.key).map(item => item.id), "army");
    }
  }
  if (army && path === "id") army.idAuto = false;
  const mission = ctx.currentMission();
  if (mission && path === "name" && mission.idAuto && typeof value === "string") {
    mission.id = uniqueId(value, ctx.workspace.missions.filter(item => item.key !== mission.key).map(item => item.id), "mission");
  }
  if (mission && path === "id") mission.idAuto = false;
  const quest = ctx.currentQuest();
  if (quest && path === "definition.id") quest.idAuto = false;
  if (quest && quest.idAuto && path === "definition.title" && typeof value === "string") {
    quest.definition.id = uniqueId(value, ctx.workspace.quests.filter(item => item.key !== quest.key).map(item => item.definition.id), "new-adventure-quest");
  }
  if (quest && path === "definition.speakerUnitId") {
    const selectedUnit = ctx.roster.units.find(unit => unit.id === String(value));
    quest.definition.speakerName = selectedUnit?.displayName ?? (value ? quest.definition.speakerName : "");
  }
  // Quest node labels follow the assigned quest's title until the author edits the label themselves.
  const questNodePath = path.match(/^floors\.(\d+)\.nodes\.(\d+)\.questId$/);
  if (mission && questNodePath) {
    const node = mission.floors[Number(questNodePath[1])]?.nodes[Number(questNodePath[2])];
    if (node) {
      if (typeof value === "string" && value) {
        const assigned = ctx.workspace.quests.find(item => item.definition.id === value);
        node.label = assigned?.definition.title || value;
      } else {
        node.label = "Use Quest Name";
      }
    }
  }
  if (quest && path === "definition.title" && typeof value === "string" && value.trim()) {
    for (const item of ctx.workspace.missions)
      for (const floor of item.floors)
        for (const node of floor.nodes) {
          if (node.kind !== "Quest" || node.questId !== quest.definition.id) continue;
          if (node.label === "Use Quest Name" || node.label === previousQuestTitle || node.label === quest.definition.id || /^Quest \d+$/.test(node.label) || /^Random Quest \d+$/.test(node.label))
            node.label = value;
        }
  }
  const fetchItemPath = path.match(/^extension\.fetchItems\.(\d+)\.displayName$/);
  if (quest && fetchItemPath && typeof value === "string") {
    const fetchItem = quest.extension.fetchItems[Number(fetchItemPath[1])];
    if (fetchItem) {
      fetchItem.id = slugify(value);
      if (Number(fetchItemPath[1]) === 0) quest.definition.itemId = fetchItem.id;
    }
  }
  const battleTargetPath = path.match(/^extension\.battleTargets\.(\d+)\.(nodeKind|floorOffset)$/);
  if (quest && battleTargetPath && Number(battleTargetPath[1]) === 0) {
    if (battleTargetPath[2] === "nodeKind") quest.definition.targetNodeKind = String(value);
    else quest.definition.targetFloorOffset = Number(value);
  }
  if (quest && path === "definition.objectiveKind") {
    quest.extension.logicKind = value === "Timer" ? "timer-project" : "standard";
    if (value === "Battle" && quest.extension.battleTargets.length === 0) {
      quest.extension.battleTargets.push({ id: "battle-1", label: "Battle 1", nodeKind: quest.definition.targetNodeKind || "Battle", floorOffset: quest.definition.targetFloorOffset || 0, armyId: "" });
    }
    if (value === "KillCount" && !quest.extension.killCount) {
      quest.extension.killCount = { targetKind: "unit", targetId: "", count: 1 };
    }
  }
  if (quest && path === "extension.logicKind") {
    if (value === "timer-project") quest.definition.objectiveKind = "Timer";
    else if (quest.definition.objectiveKind === "Timer") quest.definition.objectiveKind = "Battle";
  }
  if (quest && path === "extension.killCount.targetKind" && quest.extension.killCount) quest.extension.killCount.targetId = "";
  if (JSON.stringify(ctx.workspace) === before) return;
  const saveButton = ctx.root.querySelector<HTMLButtonElement>('[data-action="save-package"]');
  if (saveButton) saveButton.disabled = false;
  if (ctx.workspace.selectedType && ctx.workspace.selectedKey)
    ctx.onRecordEdited();
  // Keep the cloud-facing draft (and therefore the publish gate) in sync without
  // converting + persisting the whole workspace on every keystroke.
  ctx.schedulePersist();
  ctx.refreshDerivedView();
}
