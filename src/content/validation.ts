import {
  findAction, findCondition, isKnownTrigger, parameterErrors
} from "./registries";
import type { ContentSetDocument, GameCapabilities, NamedRef } from "./types";
import { contentSetSchema } from "./zod";

export interface ValidationIssue {
  path: string;
  message: string;
  code: string;
  severity?: "error" | "warning";
  hint?: string;
  suggestions?: string[];
  section?: string;
  entryIndex?: number;
  field?: string;
  /** Stable cross-repo reason code (see REASON_CODES); defaults to the issue code. */
  reason?: string;
}

export interface ValidationResult {
  valid: boolean;
  issues: ValidationIssue[];
}

/**
 * Editor issue codes → canonical backend REASON_CODES
 * (Backend/Ranked/functions/contract.ts). Unmapped codes fall through unchanged,
 * which is why newer rules use the backend code directly as their issue code.
 */
export const REASON_CODES: Record<string, string> = {
  "unresolved-reference": "missing-reference",
  "invalid-reference": "invalid-reference",
  "unknown-enum": "invalid-enum",
  "schema": "invalid-type",
  "schema-version": "schema-version",
  "empty-set": "invalid-value",
  "duplicate-id": "duplicate-id",
  "duplicate-coordinate": "invalid-value",
  "node-limit": "capacity-exceeded",
  "missing-field": "required-field",
  "unknown-field": "unknown-field",
  "unknown-trigger": "unknown-trigger",
  "unknown-action": "unknown-action",
  "unknown-condition": "unknown-condition",
  "unknown-parameter": "unknown-parameter",
  "invalid-parameter": "invalid-parameter"
};

export function reasonForIssue(issue: ValidationIssue): string {
  return issue.reason ?? REASON_CODES[issue.code] ?? issue.code;
}

const INT32_MIN = -2147483648;
const INT32_MAX = 2147483647;
const STARTING_NODE_MIN = 12;
const STARTING_NODE_MAX = 30;
const TIMER_LOGIC_KINDS = ["standard", "timer", "timer-project"];
const TIMER_COUNT_EVENTS = ["any-battle-completed", "battle-won"];

// Bundled fallback vocabulary, mirroring DialogueAnimationCatalog + FaceMood. Used only when the
// capability manifest does not carry the dialogue block, so validation never silently stops.
const FALLBACK_FACE_MOODS = ["Normal", "Cute", "Sleeping", "Hurt", "Confused", "Mad"];
const FALLBACK_ONE_SHOT_ANIMATIONS = ["Attack", "Ability", "Win"];
const FALLBACK_IDLE_ANIMATIONS = ["Idle", "IdleVariant1", "IdleVariant2", "Walk", "AttackLoop"];
const FALLBACK_SPEED_PRESETS = ["default", "fast", "slow"];

const FIELD_LABELS: Record<string, string> = {
  itemId: "Item", speakerUnitId: "Speaker unit", escortUnitId: "Escort unit",
  rewardContentId: "Reward", boardPreviewUnitId: "Board character",
  playerFactionId: "Player faction", armyId: "Army", questId: "Quest",
  enemyFactionId: "Enemy faction", targetId: "Target", contentId: "Content",
  unitId: "Unit", decisionId: "Decision", payOutcomeId: "Pay outcome",
  waitOutcomeId: "Wait outcome", counterId: "Counter", RootId: "Blessing",
  outcomeId: "Choice outcome", fromNodeId: "Route from", toNodeId: "Route to",
  trigger: "Trigger", oneShot: "Repeat mode", kind: "Kind", mode: "Floor mode",
  objectiveKind: "Objective", rewardKind: "Reward kind", shopPoolKinds: "Shop pools",
  shopOffers: "Shop offers", startNodeId: "Start node", sequenceId: "Sequence ID"
};

function humanize(key: string): string {
  if (FIELD_LABELS[key]) return FIELD_LABELS[key];
  return key.replace(/([A-Z])/g, " $1").replace(/^./, character => character.toUpperCase());
}

function entryName(set: ContentSetDocument, section: string, index: number): string {
  if (section === "quests") {
    const quest = set.quests[index] as (ContentSetDocument["quests"][number] & { title?: { default?: string } | string }) | undefined;
    const id = typeof quest?.id === "string" && quest.id.trim() ? quest.id.trim() : "";
    const rawTitle = quest?.title;
    const title = (typeof rawTitle === "string" ? rawTitle : rawTitle?.default ?? "").trim();
    if (title && id) return title + " (" + id + ")";
    if (title) return title;
    if (id) return id;
    return "unnamed quest (quests." + index + ")";
  }
  if (section === "armies") return set.armies[index]?.name.default || set.armies[index]?.id || String(index);
  if (section === "missions") return set.missions[index]?.name.default || set.missions[index]?.id || String(index);
  if (section === "dialogues") return set.dialogues[index]?.sequenceId || String(index);
  return String(index);
}

function describePath(set: ContentSetDocument, path: string): { label: string; section?: string; entryIndex?: number; field?: string } {
  const segments = path.replace(/\[(\d+)\]/g, ".$1").split(".");
  const section = ["missions", "quests", "armies", "dialogues"].includes(segments[0]) ? segments[0] : undefined;
  const entryIndex = section && /^\d+$/.test(segments[1] ?? "") ? Number(segments[1]) : undefined;
  const rest = segments.slice(entryIndex === undefined ? 1 : 2).filter(part => !/^\d+$/.test(part));
  const field = humanize(rest.at(-1) === "id" ? rest.at(-2) ?? "id" : rest.at(-1) ?? segments.at(-1) ?? "value");
  if (section && entryIndex !== undefined) return { label: humanize(section.slice(0, -1)) + ' "' + entryName(set, section, entryIndex) + '" → ' + field, section, entryIndex, field };
  return { label: field, section, field };
}

function tokens(value: string): string[] {
  return value.toLowerCase().split(/[^a-z0-9]+/).filter(token => token.length >= 3);
}

function similarIds(id: string, candidates: Set<string>): string[] {
  const parts = tokens(id);
  if (!parts.length) return [];
  return [...candidates]
    .map(candidate => {
      const candidateTokens = tokens(candidate);
      const score = parts.filter(part => candidateTokens.includes(part)).length;
      return { candidate, score };
    })
    .filter(entry => entry.score > 0)
    .sort((left, right) => right.score - left.score || left.candidate.length - right.candidate.length)
    .slice(0, 3)
    .map(entry => entry.candidate);
}

function referenceIssue(
  set: ContentSetDocument, allowed: Set<string>,
  path: string, id: string
): ValidationIssue {
  const label = id || "(empty)";
  const suggestions = similarIds(id, allowed);
  const description = describePath(set, path);
  const suggestionText = suggestions.length
    ? " Possible matches: " + suggestions.join(", ") + "."
    : " Pick an ID from this set or from the game catalog.";
  return {
    path,
    code: "unresolved-reference",
    severity: "error",
    message: description.label + ': "' + label + '" is an unresolved reference.',
    hint: "This points to an item that does not exist in the set or the game catalog." + suggestionText,
    suggestions,
    section: description.section,
    entryIndex: description.entryIndex,
    field: description.field
  };
}

function isNamedRef(value: unknown): value is NamedRef {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.id !== "string" || !candidate.label || typeof candidate.label !== "object") return false;
  const label = candidate.label as Record<string, unknown>;
  return typeof label.default === "string" && !!label.locales && typeof label.locales === "object";
}

function walk(value: unknown, path: string, visit: (node: unknown, path: string) => void): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, path + "[" + index + "]", visit));
    return;
  }
  if (value && typeof value === "object") {
    visit(value, path);
    for (const [key, item] of Object.entries(value)) walk(item, path ? path + "." + key : key, visit);
  }
}

function localIds(set: ContentSetDocument): Set<string> {
  const ids = new Set<string>();
  set.quests.forEach(quest => {
    ids.add(quest.id);
    const timer = quest.meowEdit.timer;
    [timer.decisionId, timer.payOutcomeId, timer.waitOutcomeId, timer.counterId]
      .forEach(ref => ids.add(ref.id));
  });
  set.armies.forEach(army => ids.add(army.id));
  set.missions.forEach(mission => ids.add(mission.id));
  set.dialogues.forEach(dialogue => {
    ids.add(dialogue.sequenceId);
    dialogue.nodes.forEach(node => {
      ids.add(node.id);
      node.speakers.forEach(speaker => ids.add(speaker.id));
      node.actions.forEach(action => {
        ids.add(action.meowEdit.decision.id);
        ids.add(action.meowEdit.decision.outcomeId);
      });
    });
  });
  set.missions.forEach(mission => mission.floors.forEach(floor => {
    floor.nodes.forEach(node => ids.add(node.id));
    floor.routes.forEach(route => ids.add(route.id));
  }));
  (set.set.shopPools ?? []).forEach(pool => ids.add(pool.id));
  return ids;
}

function capabilityIds(capabilities: GameCapabilities): Set<string> {
  return new Set([
    ...capabilities.ids.units,
    ...capabilities.ids.blessings,
    ...capabilities.ids.curses,
    ...capabilities.ids.spells,
    ...capabilities.ids.factions
  ]);
}

function enumIssue(value: unknown, allowed: readonly string[], path: string, label: string): ValidationIssue | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !allowed.includes(value))
    return {
      path, code: "unknown-enum", reason: "invalid-enum", message: label + ' "' + String(value ?? "") + '" is not a supported value.',
      hint: "Choose one of: " + allowed.join(", ") + ".", suggestions: [...allowed]
    };
  return null;
}

function pushEnum(issues: ValidationIssue[], value: unknown, allowed: readonly string[], path: string, label: string): void {
  const issue = enumIssue(value, allowed, path, label);
  if (issue) issues.push(issue);
}

function pushEnumList(issues: ValidationIssue[], values: readonly string[], allowed: readonly string[], path: string, label: string): void {
  values.forEach((value, index) => pushEnum(issues, value, allowed, path + "[" + index + "]", label));
}

function invalidValue(issues: ValidationIssue[], path: string, message: string, hint: string, section?: string, entryIndex?: number): void {
  issues.push({ path, code: "invalid-value", reason: "invalid-value", severity: "error", message, hint, section, entryIndex });
}

function missingReference(issues: ValidationIssue[], path: string, message: string, hint: string, section?: string, entryIndex?: number): void {
  issues.push({ path, code: "missing-reference", reason: "missing-reference", severity: "error", message, hint, section, entryIndex });
}

function invalidParameter(issues: ValidationIssue[], path: string, message: string, hint: string, section?: string, entryIndex?: number): void {
  issues.push({ path, code: "invalid-parameter", severity: "error", message, hint, section, entryIndex });
}

/** Walks every numeric leaf so Int32 bounds can be enforced outside the schema. */
function walkNumbers(value: unknown, path: string, visit: (node: number, path: string) => void): void {
  if (typeof value === "number") { visit(value, path); return; }
  if (Array.isArray(value)) {
    value.forEach((item, index) => walkNumbers(item, path + "[" + index + "]", visit));
    return;
  }
  if (value && typeof value === "object")
    for (const [key, item] of Object.entries(value)) walkNumbers(item, path ? path + "." + key : key, visit);
}

function numericSourceSlot(value: unknown): number | null {
  if (typeof value === "number") return Number.isInteger(value) ? value : null;
  if (typeof value === "string" && /^-?\d+$/.test(value.trim())) return Number(value.trim());
  return null;
}

/** Strict validation with friendly, actionable messages. */
export function validateContentSet(value: unknown, capabilities: GameCapabilities): ValidationResult {
  const issues: ValidationIssue[] = [];
  const parsed = contentSetSchema.safeParse(value);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const raw = (value ?? {}) as Partial<ContentSetDocument>;
      const description = describePath({
        ...(raw as ContentSetDocument),
        quests: Array.isArray(raw.quests) ? raw.quests : [],
        armies: [], missions: [], dialogues: []
      }, issue.path.join("."));
      issues.push({
        path: issue.path.join("."),
        code: "schema",
        message: description.label + ": " + issue.message,
        hint: "This field has the wrong shape or type. Check the value shown in the editor.",
        section: description.section
      });
    }
    return { valid: false, issues };
  }
  const set = parsed.data as ContentSetDocument;

  // Route IDs are the target namespace for unlock-path completion effects.
  const routeIds = new Set<string>();
  set.missions.forEach(mission => mission.floors.forEach(floor =>
    floor.routes.forEach(route => routeIds.add(route.id))));
  const shopPoolIds = new Set((set.set.shopPools ?? []).map(pool => pool.id));

  set.quests.forEach((quest, questIndex) => {
    const questPath = "quests[" + questIndex + "]";
    pushEnum(issues, quest.objectiveKind, capabilities.enums.objectiveKind, questPath + ".objectiveKind", "Objective");
    pushEnum(issues, quest.rewardKind, capabilities.enums.rewardKind, questPath + ".rewardKind", "Reward kind");

    // sourceSlot is authored as a string; numeric values must stay in the -1..1 range.
    const sourceSlot = numericSourceSlot(quest.sourceSlot);
    if (sourceSlot !== null && (sourceSlot < -1 || sourceSlot > 1))
      invalidValue(issues, questPath + ".sourceSlot",
        'Quest "' + (quest.title.default || quest.id) + '" uses source slot ' + sourceSlot + '.',
        "Source slot must be Either (-1), 0, or 1.", "quests", questIndex);

    const extension = quest.meowEdit;
    if (!TIMER_LOGIC_KINDS.includes(extension.logicKind))
      issues.push({
        path: questPath + ".meowEdit.logicKind", code: "unknown-enum", severity: "error",
        message: 'Quest "' + (quest.title.default || quest.id) + '" uses unsupported progress logic "' + extension.logicKind + '".',
        hint: "Choose standard, timer, or timer-project.", suggestions: [...TIMER_LOGIC_KINDS],
        section: "quests", entryIndex: questIndex
      });

    if (extension.logicKind === "timer-project") {
      const timer = extension.timer;
      const timerPath = questPath + ".meowEdit.timer";
      if (!Number.isInteger(timer.counterTarget) || timer.counterTarget < 1)
        invalidValue(issues, timerPath + ".counterTarget",
          'Quest "' + (quest.title.default || quest.id) + '" waits for ' + timer.counterTarget + ' battles.',
          "The battle counter target must be 1 or higher.", "quests", questIndex);
      if (!TIMER_COUNT_EVENTS.includes(timer.countEvent))
        issues.push({
          path: timerPath + ".countEvent", code: "unknown-enum", severity: "error",
          message: 'Quest "' + (quest.title.default || quest.id) + '" counts unsupported progress events.',
          hint: "Choose any-battle-completed or battle-won.", suggestions: [...TIMER_COUNT_EVENTS],
          section: "quests", entryIndex: questIndex
        });
      if (String(timer.paymentResource).toLowerCase() !== "sardines")
        issues.push({
          path: timerPath + ".paymentResource", code: "unknown-enum", severity: "error",
          message: 'Quest "' + (quest.title.default || quest.id) + '" pays with unsupported resource "' + timer.paymentResource + '".',
          hint: "The only supported payment resource is Sardines.", suggestions: ["Sardines"],
          section: "quests", entryIndex: questIndex
        });
      if (!Number.isInteger(timer.paymentAmount) || timer.paymentAmount < 0)
        invalidValue(issues, timerPath + ".paymentAmount",
          'Quest "' + (quest.title.default || quest.id) + '" charges a negative payment.',
          "Payment amount cannot be negative.", "quests", questIndex);
    }

    // Completion effects must target a route that exists in this set.
    for (const [effects, basePath] of [
      [extension.completionEffects, questPath + ".meowEdit.completionEffects"],
      [extension.timer.completionEffects, questPath + ".meowEdit.timer.completionEffects"]
    ] as const) {
      effects.forEach((effect, effectIndex) => {
        if (effect.kind !== "unlock-path") return;
        const target = effect.targetId.id;
        if (!target || !routeIds.has(target))
          missingReference(issues, basePath + "[" + effectIndex + "].targetId",
            'Completion effect "' + (effect.label.default || effect.kind) + '" unlocks unknown route "' + (target || "(empty)") + '".',
            "Choose a route ID from a floor in this set.", "quests", questIndex);
      });
    }
  });

  // Dialogue-only sets are valid (tutorial dialogue collections do not need a mission).
  if (set.missions.length === 0 && set.dialogues.length === 0
    && set.quests.length === 0 && set.armies.length === 0)
    issues.push({
      path: "missions", code: "empty-set", severity: "warning",
      message: "This set is empty.",
      hint: "Add a mission, quest, army or dialogue to this set."
    });

  const local = localIds(set);
  const allowed = new Set([...local, ...capabilityIds(capabilities)]);

  // IDs are namespaced per record type: a quest and its offer dialogue commonly
  // share an id (the game's bundled missions do). Only duplicates within one type matter.
  for (const [kind, ids, path] of [
    ["quest", set.quests.map(quest => quest.id), "quests"],
    ["army", set.armies.map(army => army.id), "armies"],
    ["mission", set.missions.map(mission => mission.id), "missions"],
    ["dialogue", set.dialogues.map(dialogue => dialogue.sequenceId), "dialogues"],
    ["shop pool", (set.set.shopPools ?? []).map(pool => pool.id), "set.shopPools"]
  ] as const) {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) issues.push({
        path, code: "duplicate-id", message: 'Duplicate ' + kind + ' ID "' + id + '".',
        hint: "Every " + kind + " needs its own ID. Rename one of them."
      });
      seen.add(id);
    }
  }

  walk(set, "", (node, path) => {
    if (!isNamedRef(node) || allowed.has(node.id)) return;
    // Fetch item IDs are authored free-form labels; the game never resolves them against a catalog.
    if (path.endsWith(".itemId")) return;
    // Completion-effect targets are validated against the route namespace below.
    if (/\.completionEffects\[\d+\]\.targetId$/.test(path)) return;
    // Runtime sentinels are mapped to empties/choices by AdventureContentRuntimeAdapter; they are not references.
    if (node.id === "none" || (path.endsWith(".rewardContentId") && node.id.toLowerCase() === "choice")) return;
    issues.push(referenceIssue(set, allowed, path + ".id", node.id));
  });

  // Every authored integer must fit in a signed 32-bit value (the runtime DTOs are Int32).
  walkNumbers(set, "", (node, path) => {
    if (Number.isInteger(node) && (node < INT32_MIN || node > INT32_MAX))
      invalidValue(issues, path, "Value " + String(node) + " is outside the supported 32-bit integer range.",
        "Use a whole number between " + String(INT32_MIN) + " and " + String(INT32_MAX) + ".");
  });

  // requiredCapabilities must be declared by the capability manifest (when it lists any).
  const knownFeatures = new Set(capabilities.features ?? []);
  (set.set.requiredCapabilities ?? []).forEach((capability, capabilityIndex) => {
    if (knownFeatures.size > 0 && !knownFeatures.has(capability))
      missingReference(issues, "set.requiredCapabilities[" + capabilityIndex + "]",
        'This set requires unknown capability "' + capability + '".',
        "Remove it or pick a capability the game client declares.");
  });

  for (const missionId of set.set.missionOrder)
    if (!set.missions.some(mission => mission.id === missionId))
      issues.push(referenceIssue(set, allowed, "set.missionOrder", missionId));

  set.missions.forEach((mission, missionIndex) => {
    const missionPath = "missions[" + missionIndex + "]";
    pushEnumList(issues, mission.settings.shopPoolKinds, capabilities.enums.shopPoolKind, missionPath + ".settings.shopPoolKinds", "Shop pool");

    // Settings ranges mirror the backend's boundedInteger checks.
    const settings = mission.settings;
    const settingsPath = missionPath + ".settings";
    if (!Number.isInteger(settings.startingLives) || settings.startingLives < 1)
      invalidValue(issues, settingsPath + ".startingLives",
        'Mission "' + mission.name.default + '" starts with ' + settings.startingLives + ' lives.',
        "Starting lives must be a whole number of at least one.", "missions", missionIndex);
    if (!Number.isInteger(settings.startingNodeCount)
      || settings.startingNodeCount < STARTING_NODE_MIN || settings.startingNodeCount > STARTING_NODE_MAX)
      invalidValue(issues, settingsPath + ".startingNodeCount",
        'Mission "' + mission.name.default + '" generates ' + settings.startingNodeCount + ' starting nodes.',
        "Starting node count must be between " + STARTING_NODE_MIN + " and " + STARTING_NODE_MAX + ".",
        "missions", missionIndex);
    if (!Number.isInteger(settings.nodeGrowthPerFloor) || settings.nodeGrowthPerFloor < 0)
      invalidValue(issues, settingsPath + ".nodeGrowthPerFloor",
        'Mission "' + mission.name.default + '" grows floors by ' + settings.nodeGrowthPerFloor + ' nodes.',
        "Node growth per floor cannot be negative.", "missions", missionIndex);
    mission.floors.forEach((floor, floorIndex) => {
      const floorPath = missionPath + ".floors[" + floorIndex + "]";
      pushEnum(issues, floor.mode, capabilities.enums.floorMode, floorPath + ".mode", "Floor mode");
      pushEnumList(issues, floor.shopPoolKinds, capabilities.enums.shopPoolKind, floorPath + ".shopPoolKinds", "Shop pool");
      floor.nodes.forEach((node, nodeIndex) => {
        pushEnum(issues, node.kind, capabilities.enums.nodeKind, floorPath + ".nodes[" + nodeIndex + "].kind", "Node kind");
        pushEnum(issues, node.rewardKind, capabilities.enums.rewardKind, floorPath + ".nodes[" + nodeIndex + "].rewardKind", "Reward kind");
        node.shopOffers.forEach((offer, offerIndex) => pushEnum(issues, offer.kind,
          capabilities.enums.shopOfferKind, floorPath + ".nodes[" + nodeIndex + "].shopOffers[" + offerIndex + "].kind", "Offer kind"));
        const nodePath = floorPath + ".nodes[" + nodeIndex + "]";
        if (node.shopPoolId && !shopPoolIds.has(node.shopPoolId.id))
          missingReference(issues, nodePath + ".shopPoolId", 'Node "' + node.id + '" references unknown shop pool "' + node.shopPoolId.id + '".',
            "Choose a shop pool defined for this set.", "missions", missionIndex);
        if (node.shopPoolMode)
          pushEnum(issues, node.shopPoolMode, ["inherit", "mission", "custom", "exact"], nodePath + ".shopPoolMode", "Shop pool mode");
        if (node.shopPoolKinds)
          pushEnumList(issues, node.shopPoolKinds, capabilities.enums.shopPoolKind, nodePath + ".shopPoolKinds", "Shop pool");
        if (node.shopLevel !== undefined && (!Number.isInteger(node.shopLevel) || node.shopLevel < 1 || node.shopLevel > 4))
          invalidValue(issues, nodePath + ".shopLevel", 'Node "' + node.id + '" uses shop tier ' + node.shopLevel + '.',
            "Shop tier must be 1, 2, 3, or 4.", "missions", missionIndex);
      });
      if (floor.nodes.length > capabilities.limits.maxAuthoredNodesPerFloor)
        issues.push({
          path: floorPath + ".nodes", code: "node-limit",
          message: 'Mission "' + mission.name.default + '" floor ' + floor.number + ' has ' + floor.nodes.length +
            ' nodes, but the game supports ' + capabilities.limits.maxAuthoredNodesPerFloor + '.',
          hint: "Remove nodes from this floor or move some to another floor.",
          section: "missions", entryIndex: missionIndex
        });
      for (const questRef of floor.questPoolIds)
        if (!set.quests.some(quest => quest.id === questRef.id))
          issues.push(referenceIssue(set, allowed, floorPath + ".questPoolIds", questRef.id));
      const nodeIds = new Set(floor.nodes.map(node => node.id));
      const coordinates = new Map<string, string>();
      for (const node of floor.nodes) {
        const key = node.x + "," + node.y;
        if (coordinates.has(key))
          issues.push({
            path: floorPath + ".nodes", code: "duplicate-coordinate",
            message: 'Mission "' + mission.name.default + '" floor ' + floor.number + ' has two nodes at (' + key + ').',
            hint: "Move one of them to another map cell.",
            section: "missions", entryIndex: missionIndex
          });
        coordinates.set(key, node.id);
      }
      const starts = floor.nodes.filter(node => node.kind === "Start");
      const bosses = floor.nodes.filter(node => node.kind === "Boss");
      if (starts.length !== 1)
        issues.push({
          path: floorPath + ".nodes", code: "start-count",
          message: 'Mission "' + mission.name.default + '" floor ' + floor.number + ' has ' + starts.length + ' Start nodes.',
          hint: "Every authored floor needs exactly one Start node.",
          section: "missions", entryIndex: missionIndex
        });
      else if ((starts[0].x !== 0 || starts[0].y !== 0))
        issues.push({
          path: floorPath + ".nodes", code: "start-position",
          message: 'Start node on floor ' + floor.number + ' must be at (0,0).',
          hint: "Move the Start node to the board origin.",
          section: "missions", entryIndex: missionIndex
        });
      if (bosses.length > 1)
        issues.push({
          path: floorPath + ".nodes", code: "boss-count",
          message: 'Floor ' + floor.number + ' has ' + bosses.length + ' Boss nodes.',
          hint: "A floor supports at most one Boss node.",
          section: "missions", entryIndex: missionIndex
        });
      const ends = floor.nodes.filter(node => node.kind === "End");
      if (ends.length > 1)
        issues.push({
          path: floorPath + ".nodes", code: "end-count",
          message: 'Floor ' + floor.number + ' has ' + ends.length + ' End nodes.',
          hint: "A floor supports at most one End node.",
          section: "missions", entryIndex: missionIndex
        });
      const routeKeys = new Set<string>();
      for (const route of floor.routes) {
        const key = [route.fromNodeId, route.toNodeId].sort().join("|");
        if (routeKeys.has(key))
          issues.push({
            path: floorPath + ".routes", code: "duplicate-route",
            message: 'Floor ' + floor.number + ' repeats a route between the same two nodes.',
            hint: "Remove one of the duplicate connections.", section: "missions", entryIndex: missionIndex
          });
        routeKeys.add(key);
      }
      for (const route of floor.routes) {
        const from = floor.nodes.find(node => node.id === route.fromNodeId);
        const to = floor.nodes.find(node => node.id === route.toNodeId);
        if (from && to) {
          const chain = [from, ...(route.points ?? []), to];
          const brokenAt = chain.findIndex((cell, cellIndex) =>
            cellIndex > 0 && Math.max(Math.abs(cell.x - chain[cellIndex - 1].x), Math.abs(cell.y - chain[cellIndex - 1].y)) !== 1);
          if (brokenAt >= 0)
            issues.push({
              path: floorPath + ".routes", code: "route-not-adjacent",
              message: 'Route "' + route.id + '" path breaks between cells on floor ' + floor.number + '.',
              hint: "Route points must step through neighbouring cells (diagonals allowed) from node to node; drag the route corners or reconnect the nodes.",
              section: "missions", entryIndex: missionIndex
            });
          const blocked = (route.points ?? []).find(point => floor.nodes.some(node => node.x === point.x && node.y === point.y));
          if (blocked)
            issues.push({
              path: floorPath + ".routes", code: "route-path-blocked",
              message: 'Route "' + route.id + '" passes through another node at (' + blocked.x + ", " + blocked.y + ") on floor " + floor.number + ".",
              hint: "Drag the route corner around the node so the path does not run through it.",
              section: "missions", entryIndex: missionIndex
            });
        }
      }
      if (starts.length === 1 && floor.nodes.length > 1) {
        const reached = new Set<string>([starts[0].id]);
        let changed = true;
        while (changed) {
          changed = false;
          for (const route of floor.routes) {
            if (reached.has(route.fromNodeId) && !reached.has(route.toNodeId)) {
              reached.add(route.toNodeId);
              changed = true;
            }
            if (!route.oneWay && reached.has(route.toNodeId) && !reached.has(route.fromNodeId)) {
              reached.add(route.fromNodeId);
              changed = true;
            }
          }
        }
        const unreachable = floor.nodes.filter(node => !reached.has(node.id));
        if (unreachable.length)
          issues.push({
            path: floorPath + ".routes", code: "unreachable-nodes",
            message: floor.nodes.length - unreachable.length + " of " + floor.nodes.length + " nodes on floor " + floor.number + " are reachable from Start.",
            hint: "Connect these nodes with routes: " + unreachable.map(node => node.label.default || node.id).join(", ") + ".",
            section: "missions", entryIndex: missionIndex
          });
      }
      for (const node of floor.nodes) {
        const exactMode = node.shopOfferMode === "exact" || node.shopPoolMode === "exact";
        if (!exactMode) continue;
        if (node.shopOffers.length < 1 || node.shopOffers.length > 3)
          issues.push({
            path: floorPath + ".nodes", code: "exact-shop-offers",
            message: 'Shop node "' + node.label.default + '" must have one to three offers but has ' + node.shopOffers.length + '.',
            hint: "Adventure shops show one to three items. Add or remove offers.",
            section: "missions", entryIndex: missionIndex
          });
      }
      const randomSettings = floor.randomSettings;
      if (randomSettings.nodeCount % 2 !== 0 || randomSettings.nodeCount < 12 || randomSettings.nodeCount > 30)
        issues.push({
          path: floorPath + ".randomSettings.nodeCount", code: "random-node-count",
          message: "Floor " + floor.number + " uses " + randomSettings.nodeCount + " random nodes.",
          hint: "Use an even number between 12 and 30.",
          section: "missions", entryIndex: missionIndex
        });
      for (const route of floor.routes) {
        if (!nodeIds.has(route.fromNodeId))
          issues.push({
            path: floorPath + ".routes", code: "broken-route",
            message: 'Route "' + route.id + '" starts at "' + route.fromNodeId + '", which is not a node on floor ' + floor.number + '.',
            hint: "Choose an existing node on this floor as the route start.",
            section: "missions", entryIndex: missionIndex
          });
        if (!nodeIds.has(route.toNodeId))
          issues.push({
            path: floorPath + ".routes", code: "broken-route",
            message: 'Route "' + route.id + '" ends at "' + route.toNodeId + '", which is not a node on floor ' + floor.number + '.',
            hint: "Choose an existing node on this floor as the route target.",
            section: "missions", entryIndex: missionIndex
          });
      }
    });
    mission.events.forEach((event, eventIndex) => {
      const eventPath = missionPath + ".events[" + eventIndex + "]";
      if (!isKnownTrigger(event.trigger))
        issues.push({
          path: eventPath + ".trigger", code: "unknown-trigger",
          message: 'Event "' + event.id + '" uses trigger "' + event.trigger + '", which is not supported.',
          hint: "Choose a trigger from the list in the advanced view.",
          section: "missions", entryIndex: missionIndex
        });
      for (const [conditionIndex, condition] of event.conditions.entries()) {
        const conditionPath = eventPath + ".conditions[" + conditionIndex + "]";
        const entry = findCondition(condition.key);
        if (!entry) {
          issues.push({
            path: conditionPath + ".key", code: "unknown-condition",
            message: 'Event "' + event.id + '" uses unknown condition "' + condition.key + '".',
            hint: "Choose a condition from the list in the advanced view.",
            section: "missions", entryIndex: missionIndex
          });
          continue;
        }
        if (entry.parameters.length === 0) {
          // Valueless conditions must carry an explicit null (the runtime parser rejects anything else).
          if (condition.value !== null)
            invalidParameter(issues, conditionPath + ".value",
              'Condition "' + condition.key + '" takes no value.',
              "Set its value to null in the advanced view.", "missions", missionIndex);
          continue;
        }
        const descriptor = entry.parameters[0];
        const conditionValue = condition.value;
        for (const error of parameterErrors(entry, [{ key: descriptor.key, value: conditionValue }], capabilities.enums))
          issues.push({
            path: conditionPath + ".value", code: "condition-parameter",
            message: 'Condition "' + condition.key + '": ' + error + '.',
            hint: "Check the condition value in the advanced view.",
            section: "missions", entryIndex: missionIndex
          });
        if (descriptor.refKind === "blessing" && isNamedRef(conditionValue)
            && !capabilities.ids.blessings.includes(conditionValue.id))
          issues.push(referenceIssue(set, allowed, conditionPath + ".value", conditionValue.id));
        if (condition.key === "quest-id") {
          // quest-id accepts a bare id string or a NamedRef; both must resolve to a quest in this set.
          const questId = typeof conditionValue === "string"
            ? conditionValue
            : isNamedRef(conditionValue) ? conditionValue.id : "";
          if (questId && !set.quests.some(quest => quest.id === questId))
            missingReference(issues, conditionPath + ".value",
              'Condition "quest-id" points at missing quest "' + questId + '".',
              "Choose a quest from this set.", "missions", missionIndex);
        }
        if (condition.key === "choice-outcome" && typeof condition.value === "string"
            && !local.has(condition.value))
          issues.push(referenceIssue(set, allowed, conditionPath + ".value", condition.value));
      }
      for (const [actionIndex, action] of event.actions.entries()) {
        const actionPath = eventPath + ".actions[" + actionIndex + "]";
        const entry = findAction(action.kind);
        if (!entry) {
          issues.push({
            path: actionPath + ".kind", code: "unknown-action",
            message: 'Event "' + event.id + '" uses unknown action "' + action.kind + '".',
            hint: "Choose an action from the list in the advanced view.",
            section: "missions", entryIndex: missionIndex
          });
          continue;
        }
        for (const error of parameterErrors(entry, action.parameters, capabilities.enums))
          issues.push({
            path: actionPath + ".parameters", code: "action-parameter",
            message: 'Action "' + action.kind + '": ' + error + '.',
            hint: "Check the action parameters in the advanced view.",
            section: "missions", entryIndex: missionIndex
          });

        // A repeated parameter key is ambiguous at runtime (last-write-wins is never intended).
        const seenParameters = new Set<string>();
        action.parameters.forEach((parameter, parameterIndex) => {
          if (seenParameters.has(parameter.key))
            invalidParameter(issues, actionPath + ".parameters[" + parameterIndex + "].key",
              'Action "' + action.kind + '" repeats parameter "' + parameter.key + '".',
              "Keep a single value for each parameter.", "missions", missionIndex);
          seenParameters.add(parameter.key);
        });

        if (action.kind !== "grant-blessings") continue;
        const idsIndex = action.parameters.findIndex(parameter => parameter.key === "ids");
        const idsPath = actionPath + ".parameters[" + idsIndex + "].value";
        const rawIds = idsIndex >= 0 ? action.parameters[idsIndex].value : undefined;
        const ids = typeof rawIds === "string"
          ? rawIds.split("|").map(id => id.trim()).filter(Boolean)
          : Array.isArray(rawIds)
            ? rawIds.map(item => typeof item === "string" ? item : isNamedRef(item) ? item.id : "").filter(Boolean)
            : [];
        if (ids.length === 0) {
          invalidValue(issues, idsPath,
            'Action "grant-blessings" in event "' + event.id + '" grants no blessings.',
            "List at least one blessing ID, separated by |.", "missions", missionIndex);
          continue;
        }
        // Array forms are already resolved by the NamedRef walk; only the pipe-delimited string form needs this.
        // Canonical grant-blessings references are blessing persistent IDs (32 hex), not asset names.
        if (typeof rawIds === "string") {
          const persistentBlessings = new Set([...(capabilities.ids?.blessings ?? []), ...(capabilities.ids?.curses ?? [])]
            .filter(id => /^[0-9a-f]{32}$/.test(id)));
          for (const id of ids)
            if (!persistentBlessings.has(id))
              missingReference(issues, idsPath,
                'Action "grant-blessings" grants unknown blessing "' + id + '".',
                "Use a blessing persistent ID (32 hex characters) from the game catalog.", "missions", missionIndex);
        }
      }
    });
  });

  set.dialogues.forEach((dialogue, dialogueIndex) => {
    const dialogueCapabilities = capabilities.dialogue;
    // Fall back to the bundled catalog so a stale bridge manifest cannot disable checks.
    const faceAllowed = dialogueCapabilities?.faceMoods?.length ? dialogueCapabilities.faceMoods : FALLBACK_FACE_MOODS;
    const oneShotAllowed = dialogueCapabilities?.oneShotAnimations?.length ? dialogueCapabilities.oneShotAnimations : FALLBACK_ONE_SHOT_ANIMATIONS;
    const idleAllowed = dialogueCapabilities?.idleAnimations?.length ? dialogueCapabilities.idleAnimations : FALLBACK_IDLE_ANIMATIONS;
    const speedAllowed = dialogueCapabilities?.speedPresets?.length ? dialogueCapabilities.speedPresets : FALLBACK_SPEED_PRESETS;
    const voiceAllowed = new Set(dialogueCapabilities?.voiceEvents?.length ? dialogueCapabilities.voiceEvents : capabilities.voiceEvents ?? []);
    const vfxAllowed = new Set(dialogueCapabilities?.vfx ?? []);
    const hasDialogueVocabulary = faceAllowed.length > 0 && oneShotAllowed.length > 0 && idleAllowed.length > 0
      && speedAllowed.length > 0;
    const faceInsensitive = (value: string, allowed: readonly string[]) =>
      allowed.some(candidate => candidate.toLowerCase() === value.toLowerCase());
    const checkFace = (value: string | undefined, path: string, label: string) => {
      if (!hasDialogueVocabulary || value == null || value === "") return;
      if (!faceInsensitive(value, faceAllowed))
        pushEnum(issues, value, faceAllowed, path, label);
    };
    const checkAnimation = (value: string | undefined, path: string, label: string, idle: boolean) => {
      if (!hasDialogueVocabulary || value == null || value === "") return;
      const allowed = idle ? idleAllowed : oneShotAllowed;
      if (!faceInsensitive(value, allowed))
        invalidValue(issues, path, label + ' "' + value + '" is not an authored ' + (idle ? "idle" : "one-shot") + ' animation.',
          "Choose one of: " + allowed.join(", ") + ".", "dialogues", dialogueIndex);
    };
    const checkSpeed = (speed: { preset?: string; charactersPerSecond?: number } | undefined, path: string, label: string) => {
      if (!hasDialogueVocabulary || !speed) return;
      if (speed.preset != null && speed.preset !== "" && !faceInsensitive(speed.preset, speedAllowed))
        pushEnum(issues, speed.preset, speedAllowed, path + ".preset", label + " preset");
      const cps = speed.charactersPerSecond;
      if (cps != null && (!Number.isFinite(cps) || cps < 0))
        invalidValue(issues, path + ".charactersPerSecond", label + " charactersPerSecond must be finite; 0 inherits.",
          "Use a positive number or 0.", "dialogues", dialogueIndex);
    };
    const checkPositiveOrZero = (value: number | undefined, path: string, label: string) => {
      if (value == null) return;
      if (!Number.isFinite(value) || value < 0)
        invalidValue(issues, path, label + " must be a finite number; 0 inherits.",
          "Use a positive number or 0.", "dialogues", dialogueIndex);
    };
    const checkVoice = (value: string | undefined, path: string, label: string) => {
      if (!hasDialogueVocabulary || value == null || value === "") return;
      if (!voiceAllowed.has(value))
        invalidValue(issues, path, label + ' "' + value + '" is not an authored CatSpeech event.',
          "Choose one of: " + [...voiceAllowed].join(", ") + ".", "dialogues", dialogueIndex);
    };
    const checkVfx = (value: string | undefined, path: string, label: string) => {
      if (!vfxAllowed.size || value == null || value === "" || value === "none") return;
      if (!vfxAllowed.has(value))
        invalidValue(issues, path, label + ' "' + value + '" is not an authored portrait VFX.', "Choose one of: " + [...vfxAllowed].join(", ") + ".", "dialogues", dialogueIndex);
    };
    const checkTags = (text: string, path: string) => {
      if (!hasDialogueVocabulary || !text.includes("[")) return;
      for (let index = 0; index < text.length; index++) {
        if (text[index] !== "[") continue;
        const close = text.indexOf("]", index + 1);
        if (close < 0) continue;
        const inner = text.slice(index + 1, close);
        const equals = inner.indexOf("=");
        if (equals <= 0) continue;
        const key = inner.slice(0, equals).trim().toLowerCase();
        const value = inner.slice(equals + 1).trim();
        const tagPath = path + "[tag]";
        if (!value) continue;
        if (key === "face") checkFace(value, tagPath, "Inline [face=...]");
        else if (key === "anim") checkAnimation(value, tagPath, "Inline [anim=...]", false);
        else if (key === "idleanim") checkAnimation(value, tagPath, "Inline [idleanim=...]", true);
        else if (key === "speed") {
          const numeric = Number(value);
          if (!(value.trim() !== "" && Number.isFinite(numeric) && numeric > 0) && !faceInsensitive(value, speedAllowed))
            invalidValue(issues, tagPath, "Inline [speed=...] value \"" + value + "\" is invalid.",
              "Use a positive number or " + speedAllowed.join(", ") + ".", "dialogues", dialogueIndex);
        } else if (key === "animspeed") {
          const numeric = Number(value);
          if (value.trim() === "" || !Number.isFinite(numeric) || numeric <= 0)
            invalidValue(issues, tagPath, "Inline [animspeed=...] value \"" + value + "\" is invalid.",
              "Use a positive number.", "dialogues", dialogueIndex);
        } else if (key === "vfx") checkVfx(value, tagPath, "Inline [vfx=...]");
        index = close;
      }
    };
    const nodeIds = new Set(dialogue.nodes.map(node => node.id));
    if (nodeIds.size !== dialogue.nodes.length)
      issues.push({
        path: "dialogues[" + dialogueIndex + "].nodes", code: "duplicate-node-id",
        message: 'Dialogue "' + dialogue.sequenceId + '" repeats a node ID.',
        hint: "Every moment needs its own ID.", section: "dialogues", entryIndex: dialogueIndex
      });
    dialogue.nodes.forEach((node, nodeIndex) => {
      const nodePath = "dialogues[" + dialogueIndex + "].nodes[" + nodeIndex + "]";
      // Headline is optional in the game: when empty, speaker display names are
      // joined for the on-screen headline (DialogueSequenceData.cs:25-26).
      if (!node.headline.default.trim() && node.speakers.length === 0)
        issues.push({
          path: "dialogues[" + dialogueIndex + "].nodes[" + nodeIndex + "].headline", code: "missing-headline",
          severity: "warning",
          message: 'Moment "' + node.id + '" has no headline or speaker name.',
          hint: "Add a headline or a speaker so the game has something to show here.",
          section: "dialogues", entryIndex: dialogueIndex
        });
      const speakerIds = new Set(node.speakers.map(speaker => speaker.id));
      if (speakerIds.size !== node.speakers.length)
        invalidValue(issues, nodePath + ".speakers",
          'Dialogue "' + dialogue.sequenceId + '" moment "' + node.id + '" repeats a speaker ID.',
          "Each speaker in a moment needs its own ID.", "dialogues", dialogueIndex);
      node.speakers.forEach((speaker, speakerIndex) => {
        const speakerPath = nodePath + ".speakers[" + speakerIndex + "]";
        checkFace(speaker.mood, speakerPath + ".mood", "Speaker mood");
        checkFace(speaker.defaultFace, speakerPath + ".defaultFace", "Speaker defaultFace");
        checkAnimation(speaker.defaultIdleAnim, speakerPath + ".defaultIdleAnim", "Speaker defaultIdleAnim", true);
        checkSpeed(speaker.defaultSpeed, speakerPath + ".defaultSpeed", "Speaker defaultSpeed");
        checkPositiveOrZero(speaker.defaultAnimSpeed, speakerPath + ".defaultAnimSpeed", "Speaker defaultAnimSpeed");
        checkVoice(speaker.defaultVoiceEvent, speakerPath + ".defaultVoiceEvent", "Speaker defaultVoiceEvent");
        checkPositiveOrZero(speaker.defaultVoicePitch, speakerPath + ".defaultVoicePitch", "Speaker defaultVoicePitch");
      });
      node.segments.forEach((segment, segmentIndex) => {
        const segmentPath = nodePath + ".segments[" + segmentIndex + "]";
        segment.speakerIds.forEach((speakerId, refIndex) => {
          if (!speakerIds.has(speakerId))
            missingReference(issues, segmentPath + ".speakerIds[" + refIndex + "]",
              'Dialogue "' + dialogue.sequenceId + '" moment "' + node.id + '" references unknown speaker "' + speakerId + '".',
              "Choose a speaker defined in this moment.", "dialogues", dialogueIndex);
        });
        checkFace(segment.face, segmentPath + ".face", "Segment face");
        checkAnimation(segment.anim, segmentPath + ".anim", "Segment anim", false);
        checkAnimation(segment.idleAnim, segmentPath + ".idleAnim", "Segment idleAnim", true);
        checkSpeed(segment.speed, segmentPath + ".speed", "Segment speed");
        checkPositiveOrZero(segment.animSpeed, segmentPath + ".animSpeed", "Segment animSpeed");
        checkVoice(segment.voiceEvent, segmentPath + ".voiceEvent", "Segment voiceEvent");
        checkVfx(segment.vfx, segmentPath + ".vfx", "Segment vfx");
        checkPositiveOrZero(segment.voicePitch, segmentPath + ".voicePitch", "Segment voicePitch");
        checkTags(segment.text.default, segmentPath + ".text");
      });
      node.actions.forEach(action => {
        if (action.targetNodeId && !nodeIds.has(action.targetNodeId))
          issues.push({
            path: "dialogues[" + dialogueIndex + "].nodes[" + nodeIndex + "].actions", code: "broken-choice-target",
            message: 'Choice "' + action.label.default + '" in "' + dialogue.sequenceId + '" points at "' + action.targetNodeId + '".',
            hint: "Choose an existing moment or leave the target empty to end the dialogue.",
            section: "dialogues", entryIndex: dialogueIndex
          });
      });
    });
    if (!nodeIds.has(dialogue.startNodeId))
      issues.push({
        path: "dialogues[" + dialogueIndex + "].startNodeId", code: "broken-start-node",
        message: 'Dialogue "' + dialogue.sequenceId + '" starts at "' + dialogue.startNodeId + '", which is not one of its nodes.',
        hint: "Choose a start node from the dialogue's node list.",
        section: "dialogues", entryIndex: dialogueIndex
      });
  });

  return {
    valid: !issues.some(issue => (issue.severity ?? "error") === "error"),
    issues
  };
}
