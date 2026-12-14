import type {
  ArmyCatalog,
  ArmyRecord,
  MissionRecord,
  MissionFloor,
  MissionShopOfferKind,
  DialogueRecord,
  QuestRecord,
  Workspace
} from "./model";
import { armyFootprintsOverlap, armyGridSize, canPlaceArmyLevel, resolveArmyLevel } from "./army-catalog";
import { ENUMS, findAction, findCondition, isKnownTrigger, parameterErrors } from "../content/registries";
import { validateDialogueTags, validatePerformanceFields, validateVoiceFields } from "./performance";

export interface ValidationIssue {
  level: "error" | "warning";
  message: string;
  /** Editor data-bind path of the owning field (or a logical path prefix for section-level issues). */
  target?: string;
  /** Owning record (singular workspace type + editor key) when known. */
  section?: string;
  key?: string;
}

const ALLOWED_OBJECTIVES = ["Escort", "Fetch", "Battle", "ClearFloor", "Timer", "KillCount", "ReachNode"];
const ALLOWED_SOURCES = ["QuestGiver", "Letter", "Item"];
const ALLOWED_REWARDS = ["Sardines", "ExtraLife", "Blessing"];
const MISSION_SHOP_KINDS: MissionShopOfferKind[] = ["Unit", "Blessing", "Research", "SpellUnlock"];

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function uniqueValues(values: string[]): boolean {
  return new Set(values).size === values.length;
}

export function validateDialogue(record: DialogueRecord): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const sequence = record.sequence;
  const nodes = sequence.nodes ?? [];
  const nodeIds = nodes.map(node => node.id);
  const nodeMap = new Map(nodes.map(node => [node.id, node]));

  if (!nonEmpty(sequence.sequenceId)) issues.push({ level: "error", message: "Dialogue ID is required.", target: "sequenceId" });
  else if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(sequence.sequenceId))
    issues.push({ level: "error", message: 'Dialogue ID "' + sequence.sequenceId + '" may only use lowercase letters, numbers, -, _ and .', target: "sequenceId" });
  if (nodes.length === 0) issues.push({ level: "error", message: "Add at least one dialogue node.", target: "nodes" });
  const duplicateNodeIndex = nodeIds.findIndex((id, index) => nodeIds.indexOf(id) !== index);
  if (duplicateNodeIndex >= 0) issues.push({ level: "error", message: "Node IDs must be unique within a dialogue.", target: "nodes." + duplicateNodeIndex + ".id" });
  if (!nodeMap.has(sequence.startNodeId)) {
    issues.push({ level: "error", message: "The start node must point to an existing node.", target: "startNodeId" });
  }
  if (!(sequence.defaultCharactersPerSecond >= 1)) {
    issues.push({ level: "error", message: "Text speed must be at least 1 character per second.", target: "defaultCharactersPerSecond" });
  }

  for (const [nodeIndex, node] of nodes.entries()) {
    const nodePath = "nodes." + nodeIndex;
    if (!nonEmpty(node.id)) issues.push({ level: "error", message: "Every node needs an ID.", target: nodePath + ".id" });
    if (node.speakers.length > 2) {
      issues.push({ level: "error", message: "A dialogue node can use at most two avatar slots.", target: nodePath + ".speakers" });
    }
    const sides = node.speakers.map(speaker => speaker.side.toLowerCase());
    const duplicateSideIndex = sides.findIndex((side, index) => sides.indexOf(side) !== index);
    if (duplicateSideIndex >= 0) {
      issues.push({ level: "error", message: "Use each avatar side only once in a node.", target: nodePath + ".speakers." + duplicateSideIndex + ".side" });
    }
    const speakerIds = node.speakers.map(speaker => speaker.id);
    const duplicateSpeakerIndex = speakerIds.findIndex((id, index) => speakerIds.indexOf(id) !== index);
    if (duplicateSpeakerIndex >= 0) {
      issues.push({ level: "error", message: "Speaker IDs must be unique within a node.", target: nodePath + ".speakers." + duplicateSpeakerIndex + ".id" });
    }
    if (node.segments.length === 0) {
      issues.push({ level: "warning", message: "This node has no dialogue text.", target: nodePath + ".segments" });
    }
    const lineSpeakers = new Set(node.segments.map(segment => [...segment.speakerIds].sort().join(",")));
    if (lineSpeakers.size > 1) {
      issues.push({
        level: "warning",
        message: "This moment changes narrator between lines. Start a new moment when a different character speaks.",
        target: nodePath + ".segments.1.speakerIds"
      });
    }
    for (const [speakerIndex, speaker] of node.speakers.entries()) {
      for (const message of validatePerformanceFields({
        face: speaker.defaultFace, anim: undefined,
        idleAnim: speaker.defaultIdleAnim, speed: speaker.defaultSpeed,
        animSpeed: speaker.defaultAnimSpeed
      })) issues.push({ level: "error", message: `Speaker "${speaker.id}": ${message}`, target: nodePath + ".speakers." + speakerIndex });
      for (const message of validateVoiceFields({
        defaultVoiceEvent: speaker.defaultVoiceEvent, defaultVoicePitch: speaker.defaultVoicePitch
      })) issues.push({ level: "error", message: `Speaker "${speaker.id}": ${message}`, target: nodePath + ".speakers." + speakerIndex });
    }
    for (const [segmentIndex, segment] of node.segments.entries()) {
      for (const speakerId of segment.speakerIds) {
        if (!speakerIds.includes(speakerId)) {
          issues.push({ level: "error", message: "A text segment refers to a speaker that is not in this node.", target: nodePath + ".segments." + segmentIndex + ".speakerIds" });
        }
      }
      for (const message of [
        ...validatePerformanceFields(segment), ...validateDialogueTags(segment.text)
      ]) issues.push({ level: "error", message, target: nodePath + ".segments." + segmentIndex + ".text" });
      for (const message of validateVoiceFields({
        voiceEvent: segment.voiceEvent, voicePitch: segment.voicePitch
      })) issues.push({ level: "error", message, target: nodePath + ".segments." + segmentIndex });
    }
    if (node.continueTargetNodeId && !nodeMap.has(node.continueTargetNodeId)) {
      issues.push({ level: "error", message: "The implicit Continue points to a missing node.", target: nodePath + ".continueTargetNodeId" });
    }
    for (const [actionIndex, action] of node.actions.entries()) {
      if (action.targetNodeId && !nodeMap.has(action.targetNodeId)) {
        issues.push({ level: "error", message: "A dialogue choice points to a missing node.", target: nodePath + ".actions." + actionIndex + ".targetNodeId" });
      }
      if (action.decision && (!nonEmpty(action.decision.id) || !nonEmpty(action.decision.outcomeId))) {
        issues.push({ level: "error", message: "A saved decision needs both a decision ID and an outcome ID.", target: nodePath + ".actions." + actionIndex + ".decision.id" });
      }
    }
  }

  // Linear sequences are a supported runtime shape: the player synthesizes a
  // Continue action and advances to the next node, so no branch warning here.
  return issues;
}

export function validateQuest(
  record: QuestRecord,
  workspace: Workspace,
  catalog: ArmyCatalog
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const quest = record.definition;

  for (const message of validatePerformanceFields({
    face: quest.speakerFace, anim: undefined,
    idleAnim: quest.speakerIdleAnim, speed: quest.speakerSpeed,
    animSpeed: quest.speakerAnimSpeed
  })) issues.push({ level: "error", message: `Quest speaker: ${message}`, target: "definition.speakerFace" });

  if (!nonEmpty(quest.id)) issues.push({ level: "error", message: "Quest ID is required.", target: "definition.id" });
  if (!nonEmpty(quest.title)) issues.push({ level: "error", message: "Quest title is required.", target: "definition.title" });
  if (!ALLOWED_SOURCES.includes(quest.sourceKind)) {
    issues.push({ level: "error", message: "Choose a supported quest source.", target: "definition.sourceKind" });
  }
  if (!ALLOWED_OBJECTIVES.includes(quest.objectiveKind)) {
    issues.push({ level: "error", message: "Choose a supported objective type.", target: "definition.objectiveKind" });
  }
  if (!ALLOWED_REWARDS.includes(quest.rewardKind)) {
    issues.push({ level: "error", message: "Choose a supported reward type.", target: "definition.rewardKind" });
  }
  if (!(quest.firstFloor >= 1)) issues.push({ level: "error", message: "First available floor must be 1 or higher.", target: "definition.firstFloor" });
  if (!(quest.repeatEveryFloors >= 1)) issues.push({ level: "error", message: "Repeat interval must be 1 or higher.", target: "definition.repeatEveryFloors" });
  if (!(quest.rewardAmount >= 0)) issues.push({ level: "error", message: "Reward amount cannot be negative.", target: "definition.rewardAmount" });
  if (quest.sourceSlot !== -1 && quest.sourceSlot !== 0 && quest.sourceSlot !== 1) {
    issues.push({ level: "error", message: "Source slot must be either Any, 0, or 1.", target: "definition.sourceSlot" });
  }
  if (quest.objectiveKind === "Escort" && !nonEmpty(quest.escortUnitId)) {
    issues.push({ level: "error", message: "Choose the unit that needs escorting.", target: "definition.escortUnitId" });
  }
  if (quest.objectiveKind === "Fetch") {
    const fetchItems = record.extension.fetchItems ?? [];
    if (fetchItems.length === 0 && !nonEmpty(quest.itemId)) {
      issues.push({ level: "error", message: "Add at least one item to collect.", target: "extension.fetchItems" });
    }
    const fetchIds = fetchItems.map(item => item.id);
    if (!uniqueValues(fetchIds)) issues.push({ level: "error", message: "Fetched item IDs must be unique.", target: "extension.fetchItems" });
    for (const [itemIndex, item] of fetchItems.entries()) {
      if (!nonEmpty(item.displayName) || !nonEmpty(item.id)) issues.push({ level: "error", message: "Each fetched item needs a name and generated ID.", target: "extension.fetchItems." + itemIndex + ".displayName" });
      if (!(item.count >= 1)) issues.push({ level: "error", message: "Fetched item quantities must be at least 1.", target: "extension.fetchItems." + itemIndex + ".count" });
    }
  }
  if (quest.objectiveKind !== "Timer" && !nonEmpty(quest.targetNodeKind)) {
    issues.push({ level: "error", message: "Choose the target node type.", target: "definition.targetNodeKind" });
  }
  if (quest.objectiveKind === "ReachNode" && nonEmpty(quest.targetNodeKind)
    && !["Start", "Battle", "Reward", "Boss", "Quest", "Shop", "End"].includes(quest.targetNodeKind)) {
    issues.push({ level: "error", message: "Reach-a-node needs a real target node type.", target: "definition.targetNodeKind" });
  }
  if (quest.objectiveKind === "Battle") {
    const targets = record.extension.battleTargets ?? [];
    if (targets.length === 0) issues.push({ level: "error", message: "Add at least one battle target.", target: "extension.battleTargets" });
    const targetIds = targets.map(target => target.id);
    if (!uniqueValues(targetIds)) issues.push({ level: "error", message: "Battle target IDs must be unique within a quest.", target: "extension.battleTargets" });
    for (const [targetIndex, target] of targets.entries()) {
      if (!nonEmpty(target.label) || !nonEmpty(target.nodeKind)) issues.push({ level: "error", message: "Each battle target needs a label and node type.", target: "extension.battleTargets." + targetIndex + ".label" });
      if (!(target.floorOffset >= 0)) issues.push({ level: "error", message: "Battle floor offsets cannot be negative.", target: "extension.battleTargets." + targetIndex + ".floorOffset" });
      if (target.armyId && !workspace.armies.some(army => army.id === target.armyId)) {
        issues.push({ level: "error", message: "Battle “" + target.label + "” refers to a missing army configuration.", target: "extension.battleTargets." + targetIndex + ".armyId" });
      }
    }
  }
  if (quest.objectiveKind === "KillCount") {
    const objective = record.extension.killCount;
    if (!objective) issues.push({ level: "error", message: "Configure what the player must defeat.", target: "extension.killCount.targetId" });
    else {
      if (!(objective.count >= 1)) issues.push({ level: "error", message: "Kill count must be at least 1.", target: "extension.killCount.count" });
      const allowedIds = objective.targetKind === "unit"
        ? catalog.units.map(unit => unit.id)
        : catalog.factions.map(faction => faction.id);
      if (!allowedIds.includes(objective.targetId)) issues.push({ level: "error", message: "Choose a target from the game unit catalog.", target: "extension.killCount.targetId" });
    }
  }
  for (const [ruleIndex, rule] of (record.extension.minimumNodeDistances ?? []).entries()) {
    if (!(rule.minimumHops >= 1)) issues.push({ level: "error", message: "Minimum node distance must be at least 1 hop.", target: "extension.minimumNodeDistances." + ruleIndex + ".minimumHops" });
  }

  const dialogueIds = new Set(workspace.dialogues.map(item => item.sequence.sequenceId));
  const links = record.extension.dialogueLinks;
  for (const [event, dialogueId] of Object.entries(links)) {
    if (dialogueId && !dialogueIds.has(dialogueId)) {
      issues.push({ level: "error", message: "The " + event + " dialogue reference is missing.", target: "extension.dialogueLinks." + event });
    }
  }

  const extraLinks = (record as { extraDialogueLinks?: Record<string, string[]> }).extraDialogueLinks ?? {};
  for (const [event, ids] of Object.entries(extraLinks)) {
    for (const dialogueId of ids ?? []) {
      if (dialogueId && !dialogueIds.has(dialogueId)) {
        issues.push({ level: "error", message: "The extra " + event + " dialogue reference is missing.", target: "extension.dialogueLinks." + event });
      }
    }
  }

  if (record.extension.logicKind === "timer-project") {
    const logic = record.extension.timer;
    if (!nonEmpty(logic.decisionId)) issues.push({ level: "error", message: "Choose a decision ID for the project choices.", target: "extension.timer.decisionId" });
    if (!(logic.counterTarget >= 1)) issues.push({ level: "error", message: "The battle counter target must be 1 or higher.", target: "extension.timer.counterTarget" });
    if (!(logic.paymentAmount >= 0)) issues.push({ level: "error", message: "Payment amount cannot be negative.", target: "extension.timer.paymentAmount" });
    if (!nonEmpty(links.offer)) issues.push({ level: "warning", message: "Link an offer dialogue so players can choose how the project starts.", target: "extension.dialogueLinks.offer" });
    if (logic.completionEffects.length === 0) {
      issues.push({ level: "warning", message: "Add a completion effect such as a world event or path unlock.", target: "extension.timer.completionEffects" });
    }
    for (const [effectIndex, effect] of logic.completionEffects.entries()) {
      if (!nonEmpty(effect.targetId)) {
        issues.push({ level: "error", message: "Every completion effect needs a target ID.", target: "extension.timer.completionEffects." + effectIndex + ".targetId" });
      }
    }
    const linkedDialogue = workspace.dialogues.find(item => item.sequence.sequenceId === links.offer);
    if (linkedDialogue) {
      const outcomes = linkedDialogue.sequence.nodes.flatMap(node => node.actions.map(action => action.decision))
        .filter(decision => decision?.id === logic.decisionId)
        .map(decision => decision?.outcomeId);
      if (!outcomes.includes(logic.payOutcomeId)) {
        issues.push({ level: "warning", message: "The linked dialogue has no matching pay-now decision outcome.", target: "extension.timer.payOutcomeId" });
      }
      if (!outcomes.includes(logic.waitOutcomeId)) {
        issues.push({ level: "warning", message: "The linked dialogue has no matching wait decision outcome.", target: "extension.timer.waitOutcomeId" });
      }
    }
  }

  return issues;
}

export function validateWorkspace(workspace: Workspace, catalog: ArmyCatalog = { schemaVersion: 1, gridSizes: [], units: [], buildings: [], factions: [], spells: [], blessings: [] }): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const dialogueIds = workspace.dialogues.map(item => item.sequence.sequenceId);
  const questIds = workspace.quests.map(item => item.definition.id);
  const armyIds = workspace.armies.map(item => item.id);

  const duplicateDialogue = workspace.dialogues.find((item, index) => dialogueIds.indexOf(item.sequence.sequenceId) !== index);
  if (duplicateDialogue) issues.push({ level: "error", message: "Dialogue IDs must be unique across this workspace.", target: "sequenceId", section: "dialogue", key: duplicateDialogue.key });
  const duplicateQuest = workspace.quests.find((item, index) => questIds.indexOf(item.definition.id) !== index);
  if (duplicateQuest) issues.push({ level: "error", message: "Quest IDs must be unique across this workspace.", target: "definition.id", section: "quest", key: duplicateQuest.key });
  const duplicateArmy = workspace.armies.find((item, index) => armyIds.indexOf(item.id) !== index);
  if (duplicateArmy) issues.push({ level: "error", message: "Army IDs must be unique across this workspace.", target: "id", section: "army", key: duplicateArmy.key });
  for (const dialogue of workspace.dialogues) {
    for (const issue of validateDialogue(dialogue)) {
      issues.push({ ...issue, message: "Dialogue “" + dialogue.sequence.sequenceId + "”: " + issue.message, section: "dialogue", key: dialogue.key });
    }
  }
  for (const quest of workspace.quests) {
    for (const issue of validateQuest(quest, workspace, catalog)) {
      issues.push({ ...issue, message: "Quest “" + quest.definition.id + "”: " + issue.message, section: "quest", key: quest.key });
    }
  }
  for (const army of workspace.armies) {
    for (const issue of validateArmy(army, catalog)) {
      issues.push({ ...issue, message: "Army “" + army.id + "”: " + issue.message, section: "army", key: army.key });
    }
  }
  const missionIds = workspace.missions.map(item => item.id);
  const duplicateMission = workspace.missions.find((item, index) => missionIds.indexOf(item.id) !== index);
  if (duplicateMission) issues.push({ level: "error", message: "Mission IDs must be unique across this workspace.", target: "id", section: "mission", key: duplicateMission.key });
  for (const mission of workspace.missions) {
    for (const issue of validateMission(mission, workspace, catalog)) {
      issues.push({ ...issue, message: "Mission “" + (mission.name || mission.id) + "”: " + issue.message, section: "mission", key: mission.key });
    }
  }
  return issues;
}

const MISSION_NODE_KINDS = new Set(["Start", "Battle", "Reward", "Boss", "Quest", "Shop", "End"]);
const MISSION_REWARD_KINDS = new Set(["Sardines", "ExtraLife", "Blessing", "UnitUnlock", "ShopLevelUnlock", "SpellUnlock", "UnitReward"]);
// Use the canonical registry vocabulary instead of a stale local whitelist; the
// runtime and publisher accept every trigger listed there (for example battle-won).

export function validateMission(
  mission: MissionRecord,
  workspace: Workspace,
  catalog: ArmyCatalog
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!nonEmpty(mission.id)) issues.push({ level: "error", message: "Mission ID is required.", target: "id" });
  if (!nonEmpty(mission.name)) issues.push({ level: "error", message: "Mission name is required.", target: "name" });
  if (mission.floors.length === 0) issues.push({ level: "error", message: "Add at least one floor board.", target: "floors" });
  if (!Number.isInteger(mission.settings.startingLives) || mission.settings.startingLives < 1) issues.push({ level: "error", message: "Starting lives must be a whole number of at least one.", target: "settings.startingLives" });
  // "none" is the wire sentinel for unset optional refs (player choice / faction hero); never a catalog id.
  const playerFactionId = mission.settings.playerFactionId === "none" ? "" : mission.settings.playerFactionId;
  const boardPreviewUnitId = mission.boardPreviewUnitId === "none" ? "" : mission.boardPreviewUnitId;
  if (!mission.settings.factionSelectionEnabled && !playerFactionId) {
    issues.push({ level: "error", message: "Choose a player faction when faction selection is disabled.", target: "settings.playerFactionId" });
  }
  // 0 is a legitimate "start broke" value at runtime (AdventureRunFactory clamps at 0).
  if (!Number.isInteger(mission.settings.startingSardines) || mission.settings.startingSardines < 0 || mission.settings.startingSardines > 50) issues.push({ level: "error", message: "Starting Sardines must be a whole number between 0 and 50, matching Adventure settings.", target: "settings.startingSardines" });
  if (!Number.isInteger(mission.settings.startingNodeCount) || mission.settings.startingNodeCount < 12 || mission.settings.startingNodeCount > 30 || mission.settings.startingNodeCount % 2 !== 0) issues.push({ level: "error", message: "Starting random floor node count must be an even number between 12 and 30.", target: "settings.startingNodeCount" });
  if (!Number.isInteger(mission.settings.questNodeCountPerRandomFloor) || mission.settings.questNodeCountPerRandomFloor < 0 || mission.settings.questNodeCountPerRandomFloor > 4) issues.push({ level: "error", message: "Generated Quest nodes per floor must be a whole number between 0 and 4.", target: "settings.questNodeCountPerRandomFloor" });
  if (!Number.isInteger(mission.settings.shopNodeCountPerRandomFloor) || mission.settings.shopNodeCountPerRandomFloor < 0 || mission.settings.shopNodeCountPerRandomFloor > 7) issues.push({ level: "error", message: "Generated Shop nodes per floor must be a whole number between 0 and 7.", target: "settings.shopNodeCountPerRandomFloor" });
  if (!Number.isInteger(mission.settings.nodeGrowthPerFloor) || mission.settings.nodeGrowthPerFloor < 1 || mission.settings.nodeGrowthPerFloor > 10) issues.push({ level: "error", message: "Generated floor node growth must be a whole number between 1 and 10.", target: "settings.nodeGrowthPerFloor" });
  if (mission.settings.startingNodeCount - mission.settings.questNodeCountPerRandomFloor - mission.settings.shopNodeCountPerRandomFloor < 4) {
    issues.push({ level: "error", message: "Random floor settings must leave room for Start, Boss, and at least two Battles.", target: "settings.startingNodeCount" });
  }
  if (playerFactionId && !catalog.factions.some(item => item.id === playerFactionId)) {
    issues.push({ level: "error", message: "Choose a player faction from the game catalog.", target: "settings.playerFactionId" });
  }
  if (boardPreviewUnitId && !catalog.units.some(unit =>
    unit.levels.some(level => level.id === boardPreviewUnitId))) {
    issues.push({ level: "error", message: "Choose a board preview unit from the game catalog, or use the selected faction hero.", target: "boardPreviewUnitId" });
  }
  if (!uniqueValues(mission.settings.shopPoolKinds) || mission.settings.shopPoolKinds.some(kind => !MISSION_SHOP_KINDS.includes(kind))) {
    issues.push({ level: "error", message: "Mission shop pools must use unique, supported offer categories.", target: "settings.shopPoolKinds" });
  }

  const events = mission.events ?? [];
  const duplicateEventIndex = events.findIndex((event, index) => events.findIndex(candidate => candidate.id === event.id) !== index);
  if (duplicateEventIndex >= 0) issues.push({ level: "error", message: "Mission event IDs must be present and unique.", target: "events." + duplicateEventIndex + ".id" });
  for (const [eventIndex, event] of events.entries()) {
    const label = "Mission event “" + (event.id || "(missing ID)") + "”: ";
    if (!nonEmpty(event.id)) issues.push({ level: "error", message: label + "ID is required.", target: "events." + eventIndex + ".id" });
    if (event.oneShot && !["per-run", "per-node", "always"].includes(event.oneShot)) {
      issues.push({ level: "error", message: label + "one-shot policy must be per-run, per-node, or always.", target: "events." + eventIndex + ".oneShot" });
    }
    for (const [conditionIndex, condition] of (event.conditions ?? []).entries()) {
      const valueTarget = "events." + eventIndex + ".conditions." + conditionIndex + ".value";
      const entry = findCondition(condition.key);
      if (!entry) {
        issues.push({ level: "error", message: label + "condition “" + (condition.key || "(missing key)") + "” is not supported.", target: valueTarget });
        continue;
      }
      const parameter = entry.parameters[0];
      if (!parameter) {
        // Valueless conditions must not carry an argument.
        if (condition.value !== null && condition.value !== undefined)
          issues.push({ level: "error", message: label + "condition “" + condition.key + "” takes no argument.", target: valueTarget });
        continue;
      }
      for (const error of parameterErrors(entry, [{ key: parameter.key, value: condition.value }], ENUMS))
        issues.push({ level: "error", message: label + "condition “" + condition.key + "”: " + error + ".", target: valueTarget });
    }
    if (!isKnownTrigger(event.trigger)) {
      issues.push({ level: "error", message: label + "choose a supported trigger.", target: "events." + eventIndex + ".trigger" });
      continue;
    }
    // floorNumber 0 plus a blank nodeId is the runtime sentinel for "no floor"
    // on mission-start events (AdventureContentPackageCatalog).
    const floorNumber = event.floorNumber ?? 0;
    if (event.trigger === "mission-start" && (floorNumber !== 0 || event.nodeId)) {
      issues.push({ level: "error", message: label + "Mission start events cannot target a floor or node.", target: "events." + eventIndex + ".floorNumber" });
    }
    if (floorNumber !== 0 && (!Number.isInteger(floorNumber) || !mission.floors.some(floor => floor.number === floorNumber))) {
      issues.push({ level: "error", message: label + "choose a floor that exists in this mission.", target: "events." + eventIndex + ".floorNumber" });
    }
    if (event.nodeId) {
      if (event.floorNumber === undefined || !Number.isInteger(event.floorNumber)) {
        issues.push({ level: "error", message: label + "choose a floor before targeting a specific node.", target: "events." + eventIndex + ".floorNumber" });
      } else {
        const floor = mission.floors.find(item => item.number === event.floorNumber);
        const node = floor?.nodes.find(item => item.id === event.nodeId);
        if (!node) {
          issues.push({ level: "error", message: label + "target node “" + event.nodeId + "” does not exist on Floor " + event.floorNumber + ".", target: "events." + eventIndex + ".nodeId" });
        } else if ((event.trigger === "before-battle" || event.trigger === "after-battle" || event.trigger === "battle-lost") && node.kind !== "Battle" && node.kind !== "Boss") {
          issues.push({ level: "error", message: label + "battle triggers must target a Battle or Boss node.", target: "events." + eventIndex + ".nodeId" });
        } else if (event.trigger === "node-cleared" && node.kind === "Start") {
          issues.push({ level: "error", message: label + "node-cleared triggers cannot target a Start node.", target: "events." + eventIndex + ".nodeId" });
        }
      }
    }
    if (event.actions.length === 0) issues.push({ level: "error", message: label + "add at least one action.", target: "events." + eventIndex + ".actions" });
    for (const [actionIndex, action] of event.actions.entries()) {
      if (action.kind === "replace-player-army") {
        const armyId = action.armyId;
        if (typeof armyId !== "string" || !workspace.armies.some(army => army.id === armyId)) {
          issues.push({ level: "error", message: label + "replace-player-army must reference an Army Editor army.", target: "events." + eventIndex + ".actions." + actionIndex + ".armyId" });
        }
      } else if (action.kind === "dialogue") {
        if (typeof action.sequence !== "string" || !workspace.dialogues.some(record => record.sequence.sequenceId === action.sequence))
          issues.push({ level: "error", message: label + "dialogue must reference a dialogue in this set.", target: "events." + eventIndex + ".actions." + actionIndex + ".sequence" });
        if (typeof action.timing !== "string"
          || !["in-battle", "map", "round-summary", "immediate"].includes(action.timing))
          issues.push({ level: "error", message: label + "dialogue timing is not supported.", target: "events." + eventIndex + ".actions." + actionIndex + ".timing" });
      } else if (action.kind === "grant-blessings") {
        const ids = typeof action.ids === "string" ? action.ids.split("|").map(id => id.trim()).filter(Boolean) : [];
        if (!ids.length)
          issues.push({ level: "error", message: label + "grant-blessings needs at least one blessing ID.", target: "events." + eventIndex + ".actions." + actionIndex + ".ids" });
        else if (ids.some(id => !/^[0-9a-f]{32}$/.test(id)))
          issues.push({ level: "error", message: label + "grant-blessings IDs must be blessing persistent IDs (32 hex characters), separated by |.", target: "events." + eventIndex + ".actions." + actionIndex + ".ids" });
      } else if (!findAction(action.kind)) {
        // Registered actions round-trip through parameters unchanged; only warn
        // about genuinely unknown kinds that the runtime would not understand.
        issues.push({ level: "warning", message: label + "action “" + (action.kind || "(missing kind)") + "” is not currently editable; it will be preserved in export.", target: "events." + eventIndex + ".actions." + actionIndex });
      }
    }
  }

  const questIds = mission.questIds ?? [];
  if (!uniqueValues(questIds)) issues.push({ level: "error", message: "Mission quest IDs must be unique.", target: "questIds" });
  for (const questId of questIds) {
    if (!workspace.quests.some(item => item.definition.id === questId)) {
      issues.push({ level: "error", message: "Mission quest pool refers to missing quest “" + questId + "”.", target: "questIds" });
    }
  }

  const floorNumbers = mission.floors.map(floor => floor.number);
  const duplicateFloorIndex = floorNumbers.findIndex((number, index) => floorNumbers.indexOf(number) !== index);
  if (duplicateFloorIndex >= 0) issues.push({ level: "error", message: "Floor numbers must be unique within a mission.", target: "floors." + duplicateFloorIndex + ".number" });
  for (const [floorIndex, floor] of mission.floors.entries()) {
    issues.push(...validateMissionFloor(floor, mission, workspace, catalog, floorIndex));
  }
  return issues;
}

function validateMissionFloor(
  floor: MissionFloor,
  mission: MissionRecord,
  workspace: Workspace,
  catalog: ArmyCatalog,
  floorIndex: number
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const shopPoolIds = new Set((workspace.shopPools ?? []).map(pool => pool.id));
  const prefix = "Floor " + floor.number + ": ";
  const floorPath = "floors." + floorIndex;
  if (!Number.isInteger(floor.number) || floor.number < 1) issues.push({ level: "error", message: prefix + "floor number must be a whole number of at least one.", target: floorPath + ".number" });
  if (!Number.isInteger(floor.shopLevel) || floor.shopLevel < 1 || floor.shopLevel > 4) issues.push({ level: "error", message: prefix + "shop tier must be a whole number from 1 to 4.", target: floorPath + ".shopLevel" });
  if (floor.shopPoolMode !== "mission" && floor.shopPoolMode !== "custom") issues.push({ level: "error", message: prefix + "choose the mission shop pools or a custom floor pool.", target: floorPath + ".shopPoolMode" });
  if (!uniqueValues(floor.shopPoolKinds) || floor.shopPoolKinds.some(kind => !MISSION_SHOP_KINDS.includes(kind))) {
    issues.push({ level: "error", message: prefix + "floor shop pools must use unique, supported offer categories.", target: floorPath + ".shopPoolKinds" });
  }
  const activeShopKinds = floor.shopPoolMode === "custom" ? floor.shopPoolKinds : mission.settings.shopPoolKinds;
  const hasShopNodes = floor.nodes.some(node => node.kind === "Shop") || (floor.mode !== "authored" && floor.randomSettings.shopNodeCount > 0);
  if (hasShopNodes && activeShopKinds.length === 0) issues.push({ level: "error", message: prefix + "generated shops need at least one enabled offer pool.", target: floorPath + ".shopPoolKinds" });
  if (!["authored", "random", "mixed"].includes(floor.mode)) {
    issues.push({ level: "error", message: prefix + "choose an authored, random, or mixed board.", target: floorPath + ".mode" });
    return issues;
  }

  const random = floor.randomSettings;
  if (floor.questPoolMode !== "mission" && floor.questPoolMode !== "custom") issues.push({ level: "error", message: prefix + "choose a mission or custom quest pool.", target: floorPath + ".questPoolMode" });
  const randomQuestPool = floor.questPoolMode === "custom" ? floor.questPoolIds : mission.questIds;
  if (floor.mode !== "authored" && randomQuestPool.some(questId => {
    const quest = workspace.quests.find(item => item.definition.id === questId);
    return (quest?.extension.minimumNodeDistances?.length ?? 0) > 0;
  })) {
    issues.push({ level: "error", message: prefix + "minimum node-distance quest rules require a fully authored floor so the game can guarantee them.", target: floorPath + ".questPoolIds" });
  }
  if (!uniqueValues(floor.questPoolIds)) issues.push({ level: "error", message: prefix + "floor Quest pool IDs must be unique.", target: floorPath + ".questPoolIds" });
  for (const questId of floor.questPoolIds) {
    if (!mission.questIds.includes(questId)) issues.push({ level: "error", message: prefix + "floor Quest pool contains “" + questId + "” outside the mission Quest pool.", target: floorPath + ".questPoolIds" });
  }
  if (floor.mode === "random" || floor.mode === "mixed") {
    if (!Number.isInteger(random.nodeCount) || !(random.nodeCount >= (floor.mode === "random" ? 12 : 0))) {
      issues.push({ level: "error", message: prefix + (floor.mode === "random"
        ? "a random board needs at least twelve total nodes, matching Adventure generation."
        : "generated node count cannot be negative."), target: floorPath + ".randomSettings.nodeCount" });
    }
    if (random.nodeCount > 30) issues.push({ level: "error", message: prefix + "generated nodes exceed the 30-node floor limit.", target: floorPath + ".randomSettings.nodeCount" });
    if (floor.mode === "random" && random.nodeCount % 2 !== 0) issues.push({ level: "error", message: prefix + "random floor node count must be even, matching Adventure setup.", target: floorPath + ".randomSettings.nodeCount" });
    if (!Number.isInteger(random.questNodeCount) || !Number.isInteger(random.shopNodeCount) || random.questNodeCount < 0 || random.questNodeCount > 4 || random.shopNodeCount < 0 || random.shopNodeCount > 7) {
      issues.push({ level: "error", message: prefix + "generated Quest nodes are limited to 0–4 and Shop nodes to 0–7.", target: floorPath + ".randomSettings.questNodeCount" });
    }
    if (random.questNodeCount > 0 && randomQuestPool.length === 0) {
      issues.push({ level: "error", message: prefix + "generated Quest nodes need at least one quest in the selected floor pool.", target: floorPath + ".randomSettings.questNodeCount" });
    }
    const generatedBattles = random.nodeCount
      - (floor.mode === "random" ? 2 : 0)
      - random.questNodeCount
      - random.shopNodeCount;
    if (generatedBattles < (floor.mode === "random" ? 2 : 0)) {
      issues.push({ level: "error", message: prefix + "random settings must leave room for at least two Battle nodes.", target: floorPath + ".randomSettings.nodeCount" });
    }
  }

  if (floor.mode === "random") {
    if (floor.nodes.length > 0) issues.push({ level: "warning", message: prefix + "authored node placements are saved but ignored while this board is random.", target: floorPath + ".nodes" });
    return issues;
  }

  if (floor.nodes.length > 30) issues.push({ level: "error", message: prefix + "authored nodes exceed the 30-node floor limit.", target: floorPath + ".nodes" });
  if (floor.mode === "mixed" && floor.nodes.length + random.nodeCount > 30) {
    issues.push({ level: "error", message: prefix + "authored plus generated nodes exceed the 30-node floor limit.", target: floorPath + ".randomSettings.nodeCount" });
  }
  const nodeIds = floor.nodes.map(node => node.id);
  const duplicateFloorNodeIndex = nodeIds.findIndex((id, index) => nodeIds.indexOf(id) !== index);
  if (duplicateFloorNodeIndex >= 0) issues.push({ level: "error", message: prefix + "node IDs must be unique.", target: floorPath + ".nodes." + duplicateFloorNodeIndex + ".id" });
  const starts = floor.nodes.filter(node => node.kind === "Start");
  const bosses = floor.nodes.filter(node => node.kind === "Boss");
  if (starts.length !== 1) issues.push({ level: "error", message: prefix + "an authored board needs exactly one Start node.", target: floorPath + ".nodes" });
  if (bosses.length > 1) issues.push({ level: "error", message: prefix + "an authored board supports at most one Boss node.", target: floorPath + ".nodes" });
  if (floor.nodes.filter(node => node.kind === "End").length > 1) {
    issues.push({ level: "error", message: prefix + "an authored board supports at most one End node.", target: floorPath + ".nodes" });
  }

  const occupiedPositions = floor.nodes.map(node => node.x + ":" + node.y);
  const duplicatePositionIndex = occupiedPositions.findIndex((position, index) => occupiedPositions.indexOf(position) !== index);
  if (duplicatePositionIndex >= 0) issues.push({ level: "error", message: prefix + "only one node can occupy a board cell.", target: floorPath + ".nodes." + duplicatePositionIndex + ".x" });
  const nodeMap = new Map(floor.nodes.map(node => [node.id, node]));
  for (const [nodeIndex, node] of floor.nodes.entries()) {
    const nodePath = floorPath + ".nodes." + nodeIndex;
    if (!MISSION_NODE_KINDS.has(node.kind)) issues.push({ level: "error", message: prefix + "node “" + node.label + "” has an unsupported type.", target: nodePath + ".kind" });
    if (!nonEmpty(node.id) || !nonEmpty(node.label)) issues.push({ level: "error", message: prefix + "every node needs a stable ID and label.", target: nodePath + (nonEmpty(node.label) ? ".id" : ".label") });
    if (!Number.isInteger(node.x) || Math.abs(node.x) > 30 || !Number.isInteger(node.y) || Math.abs(node.y) > 30) {
      issues.push({ level: "error", message: prefix + "nodes use integer Adventure-map grid coordinates within 30 steps of the origin.", target: nodePath + ".x" });
    }
    // "none" is the runtime sentinel for no army/faction on non-battle nodes.
    if (node.armyId && node.armyId !== "none" && !workspace.armies.some(army => army.id === node.armyId)) {
      issues.push({ level: "error", message: prefix + "node “" + node.label + "” refers to a missing Army configuration.", target: nodePath + ".armyId" });
    }
    if (node.enemyFactionId && node.enemyFactionId !== "none" && !catalog.factions.some(faction => faction.id === node.enemyFactionId)) {
      issues.push({ level: "error", message: prefix + "node “" + node.label + "” refers to a missing faction.", target: nodePath + ".enemyFactionId" });
    }
    if (node.kind === "Quest" && node.questId) {
      if (!mission.questIds.includes(node.questId)) issues.push({ level: "error", message: prefix + "Quest node “" + node.label + "” uses a quest outside the mission quest pool.", target: nodePath + ".questId" });
      if (!workspace.quests.some(quest => quest.definition.id === node.questId)) issues.push({ level: "error", message: prefix + "Quest node “" + node.label + "” refers to a missing quest.", target: nodePath + ".questId" });
    }
    if (node.kind === "Reward") {
      if (!MISSION_REWARD_KINDS.has(node.rewardKind)) issues.push({ level: "error", message: prefix + "choose a supported reward for “" + node.label + "”.", target: nodePath + ".rewardKind" });
      if (node.rewardAmount < 0) issues.push({ level: "error", message: prefix + "reward amounts cannot be negative.", target: nodePath + ".rewardAmount" });
      if (["Blessing", "UnitUnlock", "SpellUnlock"].includes(node.rewardKind) && !nonEmpty(node.rewardContentId)) {
        issues.push({ level: "error", message: prefix + "node “" + node.label + "” needs a reward content ID.", target: nodePath + ".rewardContentId" });
      }
    }
    if (node.shopPoolId && !shopPoolIds.has(node.shopPoolId))
      issues.push({ level: "error", message: prefix + "node “" + node.label + "” references unknown shop pool “" + node.shopPoolId + "”.", target: nodePath + ".shopPoolId" });
    if (node.shopPoolMode && !["inherit", "mission", "custom", "exact"].includes(node.shopPoolMode))
      issues.push({ level: "error", message: prefix + "node “" + node.label + "” has an unsupported shop pool mode.", target: nodePath + ".shopPoolMode" });
    if (node.shopPoolKinds && (!uniqueValues(node.shopPoolKinds) || node.shopPoolKinds.some(kind => !MISSION_SHOP_KINDS.includes(kind))))
      issues.push({ level: "error", message: prefix + "node “" + node.label + "” has an unsupported shop pool.", target: nodePath + ".shopPoolKinds" });
    if (node.shopLevel !== undefined && (!Number.isInteger(node.shopLevel) || node.shopLevel < 1 || node.shopLevel > 4))
      issues.push({ level: "error", message: prefix + "node “" + node.label + "” shop tier must be from 1 to 4.", target: nodePath + ".shopLevel" });
    if (node.kind === "Shop") {
      if (node.shopOfferMode !== "generated" && node.shopOfferMode !== "exact") {
        issues.push({ level: "error", message: prefix + "choose generated stock or exact offers for shop “" + node.label + "”.", target: nodePath + ".shopOfferMode" });
      }
      if (node.shopOfferMode === "exact") {
        if (node.shopOffers.length < 1 || node.shopOffers.length > 3) issues.push({ level: "error", message: prefix + "exact shop “" + node.label + "” needs one to three offers.", target: nodePath + ".shopOffers" });
        const offerKeys = node.shopOffers.map(offer => offer.kind + ":" + offer.contentId);
        if (!uniqueValues(offerKeys)) issues.push({ level: "error", message: prefix + "exact shop offers must be unique.", target: nodePath + ".shopOffers" });
        for (const [offerIndex, offer] of node.shopOffers.entries()) {
          if (!MISSION_SHOP_KINDS.includes(offer.kind)) {
            issues.push({ level: "error", message: prefix + "shop “" + node.label + "” has an unsupported offer category.", target: nodePath + ".shopOffers." + offerIndex + ".kind" });
            continue;
          }
          const validId = offer.kind === "Blessing"
            ? catalog.blessings.some(item => item.id === offer.contentId)
            : offer.kind === "SpellUnlock"
              ? catalog.spells.some(item => item.id === offer.contentId)
              : catalog.units.some(unit => unit.id === offer.contentId || unit.levels.some(level => level.id === offer.contentId));
          if (!validId) issues.push({ level: "error", message: prefix + "shop “" + node.label + "” has a missing or unknown " + offer.kind + " item.", target: nodePath + ".shopOffers." + offerIndex + ".contentId" });
          if (!Number.isInteger(offer.price) || offer.price < 0) issues.push({ level: "error", message: prefix + "shop prices must be whole numbers of zero or more.", target: nodePath + ".shopOffers." + offerIndex + ".price" });
        }
      }
    }
  }

  const seenRoutes = new Set<string>();
  for (const [routeIndex, route] of floor.routes.entries()) {
    const routeTarget = floorPath + ".nodes." + Math.max(0, floor.nodes.findIndex(item => item.id === route.fromNodeId));
    if (route.fromNodeId === route.toNodeId) {
      issues.push({ level: "error", message: prefix + "a route cannot loop back to the same node.", target: routeTarget });
      continue;
    }
    if (!nodeMap.has(route.fromNodeId) || !nodeMap.has(route.toNodeId)) {
      issues.push({ level: "error", message: prefix + "a route refers to a node that no longer exists.", target: routeTarget });
      continue;
    }
    const from = nodeMap.get(route.fromNodeId)!;
    const to = nodeMap.get(route.toNodeId)!;
    const chain = [from, ...(route.points ?? []), to];
    for (let cellIndex = 1; cellIndex < chain.length - 1; cellIndex++) {
      const point = chain[cellIndex];
      const pointTarget = floorPath + ".routes." + routeIndex + ".points." + (cellIndex - 1);
      if (Math.abs(point.x) > 30 || Math.abs(point.y) > 30) {
        issues.push({ level: "error", message: prefix + "a route point lies outside the 30-step map bounds.", target: pointTarget });
      } else if (floor.nodes.some(node => node.x === point.x && node.y === point.y)) {
        issues.push({ level: "error", message: prefix + "a route path runs through another node; drag its corner around the node.", target: pointTarget });
      }
    }
    for (let cellIndex = 1; cellIndex < chain.length; cellIndex++) {
      if (Math.max(Math.abs(chain[cellIndex].x - chain[cellIndex - 1].x), Math.abs(chain[cellIndex].y - chain[cellIndex - 1].y)) !== 1) {
        issues.push({
          level: "error",
          message: prefix + "route path must step through neighbouring cells (diagonals allowed) from " + from.label + " to " + to.label + ".",
          target: cellIndex > 1 ? floorPath + ".routes." + routeIndex + ".points." + (cellIndex - 2) : routeTarget
        });
        break;
      }
    }
    const routeKey = route.oneWay
      ? route.fromNodeId + ">" + route.toNodeId
      : [route.fromNodeId, route.toNodeId].sort().join("<>");
    if (seenRoutes.has(routeKey)) issues.push({ level: "error", message: prefix + "duplicate routes are not allowed.", target: routeTarget });
    seenRoutes.add(routeKey);
  }
  if (starts.length === 1) {
    if (starts[0].x !== 0 || starts[0].y !== 0) {
      issues.push({ level: "error", message: prefix + "Start must be at Adventure grid position (0, 0).", target: floorPath + ".nodes." + floor.nodes.indexOf(starts[0]) + ".x" });
    }
    const reachable = new Set<string>([starts[0].id]);
    const queue = [starts[0].id];
    const distances = new Map<string, number>([[starts[0].id, 0]]);
    for (let index = 0; index < queue.length; index++) {
      const current = queue[index];
      for (const route of floor.routes) {
        if (route.fromNodeId === current && !reachable.has(route.toNodeId)) {
          reachable.add(route.toNodeId);
          distances.set(route.toNodeId, (distances.get(current) ?? 0) + 1);
          queue.push(route.toNodeId);
        }
        if (!route.oneWay && route.toNodeId === current && !reachable.has(route.fromNodeId)) {
          reachable.add(route.fromNodeId);
          distances.set(route.fromNodeId, (distances.get(current) ?? 0) + 1);
          queue.push(route.fromNodeId);
        }
      }
    }
    for (const [reachIndex, node] of floor.nodes.entries()) {
      if (!reachable.has(node.id)) issues.push({ level: "error", message: prefix + "node “" + node.label + "” is unreachable from Start.", target: floorPath + ".nodes." + reachIndex });
    }
    if (bosses.length === 1 && !reachable.has(bosses[0].id)) {
      issues.push({ level: "error", message: prefix + "Boss must be reachable from Start.", target: floorPath + ".nodes." + floor.nodes.indexOf(bosses[0]) });
    }
  }
  return issues;
}

export function validateArmy(record: ArmyRecord, catalog: ArmyCatalog): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!nonEmpty(record.name)) issues.push({ level: "error", message: "Army name is required.", target: "name" });
  if (!nonEmpty(record.id)) issues.push({ level: "error", message: "Army ID is required.", target: "id" });
  const floor = Math.max(1, Number(record.previewFloor) || 1);
  const size = armyGridSize(catalog, floor, record.blessingIds);
  const placementIds = record.units.map(unit => unit.id);
  const duplicatePlacementIndex = placementIds.findIndex((id, index) => placementIds.indexOf(id) !== index);
  if (duplicatePlacementIndex >= 0) issues.push({ level: "error", message: "Army unit placement IDs must be unique.", target: "units." + duplicatePlacementIndex + ".unitId" });
  for (const [index, unit] of record.units.entries()) {
    if (!resolveArmyLevel(catalog, unit.unitId)) {
      issues.push({ level: "error", message: "Army unit or building “" + unit.unitId + "” is not in the current game catalog.", target: "units." + index + ".unitId" });
    }
    if (!canPlaceArmyLevel([], catalog, unit.unitId, unit.x, unit.y, size)) {
      issues.push({ level: "error", message: "Army unit placements must fit within the " + size.width + " × " + size.height + " grid for floor " + floor + ".", target: "units." + index + ".x" });
    }
    if (record.units.slice(0, index).some(previous => armyFootprintsOverlap(catalog, unit, previous))) {
      issues.push({ level: "error", message: "Army unit and building footprints must not overlap.", target: "units." + index + ".unitId" });
    }
    const unitSpellIds = unit.spellIds ?? [];
    if (!uniqueValues(unitSpellIds)) issues.push({ level: "error", message: "Spells assigned to each unit must not be duplicated.", target: "units." + index + ".spellIds" });
    if (unitSpellIds.some(id => !catalog.spells.some(spell => spell.id === id))) issues.push({ level: "error", message: "Choose unit spells from the current game catalog.", target: "units." + index + ".spellIds" });
  }
  if (!uniqueValues(record.spellIds)) issues.push({ level: "error", message: "Army spells must not be duplicated.", target: "spellIds" });
  if (record.spellIds.some(id => !catalog.spells.some(spell => spell.id === id))) issues.push({ level: "error", message: "Choose spells from the current game catalog.", target: "spellIds" });
  if (!uniqueValues(record.blessingIds)) issues.push({ level: "error", message: "Army blessings must not be duplicated.", target: "blessingIds" });
  const selectableBlessings = [...catalog.blessings, ...(catalog.curses ?? [])];
  if (record.blessingIds.some(id => !selectableBlessings.some(blessing => blessing.id === id))) issues.push({ level: "error", message: "Choose blessings or curses from the current game catalog.", target: "blessingIds" });
  for (const [pickIndex, pick] of (record.cellBlessingPicks ?? []).entries()) {
    const ability = selectableBlessings.find(item => {
      const rootId = String(item.mechanics?.rootPersistentId ?? item.mechanics?.persistentId ?? item.id);
      return item.family === "cell" && rootId === pick.rootId && record.blessingIds.includes(item.id);
    });
    if (!ability) {
      issues.push({ level: "error", message: "Cell targeting can only be configured for an assigned Cell Blessing or Curse.", target: "cellBlessingPicks." + pickIndex + ".rootId" });
      continue;
    }
    const mechanics = ability.mechanics ?? {};
    const rule = String(mechanics.rule ?? "None");
    const baneRule = String(mechanics.baneRule ?? "None");
    const grid = armyGridSize(catalog, floor, record.blessingIds);
    const validCells = (cells: Array<{ x: number; y: number }>) => cells.every(cell => Number.isInteger(cell.x) && Number.isInteger(cell.y) && cell.x >= 0 && cell.y >= 0 && cell.x < grid.width && cell.y < grid.height) &&
      new Set(cells.map(cell => cell.x + ":" + cell.y)).size === cells.length;
    if (rule === "PickedColumn" && (!Number.isInteger(pick.lane) || pick.lane < 0 || pick.lane >= grid.height)) {
      issues.push({ level: "error", message: "Choose a valid lane for the selected Cell Blessing.", target: "cellBlessingPicks." + pickIndex + ".lane" });
    }
    if (rule === "RandomCells" && (!validCells(pick.cells) || pick.cells.length !== Number(mechanics.cellCount ?? 1))) {
      issues.push({ level: "error", message: "Choose the configured number of cells for the selected Cell Blessing.", target: "cellBlessingPicks." + pickIndex + ".cells" });
    }
    if (baneRule === "RandomCells" && (!validCells(pick.baneCells) || pick.baneCells.length !== Number(mechanics.baneCellCount ?? 1))) {
      issues.push({ level: "error", message: "Choose the configured number of bane cells for the selected Cell Blessing.", target: "cellBlessingPicks." + pickIndex + ".baneCells" });
    }
    if ((pick.baneCells ?? []).some(bane => pick.cells.some(boon => bane.x === boon.x && bane.y === boon.y))) {
      issues.push({ level: "error", message: "Blessing and bane fields cannot overlap.", target: "cellBlessingPicks." + pickIndex + ".baneCells" });
    }
  }
  return issues;
}

