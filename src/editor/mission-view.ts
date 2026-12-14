import { CONDITIONS, ENUMS, findCondition } from "../content/registries";
import type { EditorMode, MissionViewState, QuestLibraryEntry } from "./view";
import type { RelatedEditorReturnState } from "./fields";
import { reviewList, reviewField } from "./quest-view";
import { escapeHtml, inputField, checkboxField, textAreaField, localeExtraInput, selectField, actionButton, sortedBlessings, blessingOptionLabel, renderAdvancedSectionNav, renderWorkflowFooter, renderGuidedEditorHeader, renderIssues, setGuidedFinalStepActive, guidedContextUnmuted } from "./fields";
import { validateMission } from "./validation";
import type { AdventureNodeKind, ArmyCatalog, MissionFloor, MissionFloorMode, MissionRecord, MissionShopOfferKind, Workspace } from "./model";

const MISSION_SHOP_KIND_LABELS: Array<[MissionShopOfferKind, string]> = [
  ["Unit", "Units"], ["Blessing", "Blessings"], ["Research", "Research"], ["SpellUnlock", "Spell unlocks"]
];

const MISSION_EVENT_TRIGGER_LABELS: Array<[string, string]> = [
  ["mission-start", "Mission starts"],
  ["before-battle", "Before a battle"],
  ["after-battle", "After a battle"],
  ["battle-lost", "When a battle is lost"],
  ["node-cleared", "After a node is cleared"]
];
export function missionNodeDisplayLabel(node: MissionFloor["nodes"][number], floor: MissionFloor, workspace: Workspace): string {
  if (node.kind !== "Quest") return node.label;
  if (node.questId) {
    const quest = workspace.quests.find(item => item.definition.id === node.questId);
    return quest?.definition.title || node.questId;
  }
  if (node.label === "Use Quest Name" || /^Quest \d+$/.test(node.label) || /^Random Quest \d+$/.test(node.label)) {
    const randomQuests = floor.nodes.filter(candidate => candidate.kind === "Quest" && !candidate.questId);
    return "Random Quest " + (Math.max(0, randomQuests.indexOf(node)) + 1);
  }
  return node.label;
}

export function missionConfiguredSteps(mission: MissionRecord, steps: string[]): boolean[] {
  return steps.map(name => {
    switch (name) {
      case "Name": return !!mission.name.trim() || !!mission.description.trim();
      case "Floors":
      case "Randomizer settings": return mission.floors.length > 0;
      case "Node": return mission.floors.some(floor => floor.nodes.length > 0);
      case "Quests": return mission.questIds.length > 0;
      case "Floor pools": return mission.floors.some(floor => floor.questPoolMode === "custom" && floor.questPoolIds.length > 0);
      case "Shop pools": return mission.settings.shopPoolKinds.length > 0;
      case "Shop unlocks": return mission.floors.some(floor => floor.shopPoolMode === "custom" || floor.shopLevel > 1);
      case "Mission settings": return !!mission.boardPreviewUnitId || mission.settings.startingSardines !== 10 ||
        mission.settings.startingLives !== 3 || !mission.settings.factionSelectionEnabled ||
        !mission.settings.battleShopEnabled || !mission.settings.sardinePayoutEnabled;
      case "Events": return mission.events.length > 0;
      default: return false;
    }
  });
}

export function missionGuidedSteps(mission: MissionRecord): string[] {
  const generatesQuestsLater = mission.settings.continueWithGeneratedFloors && mission.settings.questNodeCountPerRandomFloor > 0;
  const hasGeneratedQuestNodes = mission.floors.some(item => (item.mode === "random" || item.mode === "mixed") && item.randomSettings.questNodeCount > 0) || generatesQuestsLater;
  const hasQuestContent = mission.questIds.length > 0 || hasGeneratedQuestNodes || mission.floors.some(item => item.nodes.some(node => node.kind === "Quest"));
  const hasFloorPoolChoices = mission.questIds.length > 0 && (mission.floors.some(item => (item.mode === "random" || item.mode === "mixed") && item.randomSettings.questNodeCount > 0) || generatesQuestsLater);
  const hasShopContent = mission.settings.shopNodeCountPerRandomFloor > 0 || mission.floors.some(item => item.nodes.some(node => node.kind === "Shop") || (item.mode !== "authored" && item.randomSettings.shopNodeCount > 0));
  const isSettingsOnly = mission.floors.length > 0 && mission.floors.every(item => item.mode === "random" && item.nodes.length === 0 && item.routes.length === 0);
  const hasAuthoredBoards = mission.floors.some(item => item.mode !== "random");
  return isSettingsOnly
    ? ["Name", "Randomizer settings", ...(hasQuestContent ? ["Quests"] : []), ...(hasFloorPoolChoices ? ["Floor pools"] : []), ...(hasShopContent ? ["Shop pools", "Shop unlocks"] : []), "Mission settings", ...(mission.events.length ? ["Events"] : []), "Review"]
    : ["Name", "Floors", ...(hasAuthoredBoards ? ["Node"] : []), "Quests", ...(hasFloorPoolChoices ? ["Floor pools"] : []), ...(hasShopContent ? ["Shop pools", "Shop unlocks"] : []), "Mission settings", ...(mission.events.length ? ["Events"] : []), "Review"];
}

export function missionShopItemOptions(catalog: ArmyCatalog, kind: MissionShopOfferKind): Array<[string, string]> {
  if (kind === "Blessing") return sortedBlessings(catalog).map(item => [item.id, blessingOptionLabel(item)]);
  if (kind === "SpellUnlock") return catalog.spells.map(item => [item.id, item.name]);
  return catalog.units.flatMap(unit => unit.levels.map(level => [level.id, unit.name + " · " + level.name] as [string, string]));
}

export function missionShopPoolChips(kinds: MissionShopOfferKind[], scope: "mission" | "floor" | "battle" | "pool", poolIndex?: number): string {
  const action = scope === "battle" ? "mission-toggle-battle-shop-pool" : scope === "pool" ? "mission-toggle-defined-shop-pool" : "mission-toggle-shop-pool";
  const indexAttr = scope === "pool" && poolIndex !== undefined ? ' data-index="' + poolIndex + '"' : "";
  return '<div class="mission-shop-pools" role="group" aria-label="Available shop pools">' + MISSION_SHOP_KIND_LABELS.map(([kind, label]) => {
    const active = kinds.includes(kind);
    return '<button type="button" class="mission-shop-pool-chip' + (active ? " is-active" : "") + '" data-action="' + action + '" data-scope="' + scope + '" data-kind="' + kind + '"' + indexAttr + ' aria-pressed="' + String(active) + '"><span>' + (active ? "✓" : "+") + '</span>' + label + '</button>';
  }).join("") + '</div>';
}

export function shopPoolEditor(workspace: Workspace): string {
  const pools = workspace.shopPools ?? [];
  return '<section class="mission-shop-pool-definitions"><div class="mission-section-heading"><h3>Reusable shop pools</h3>' +
    actionButton("mission-add-shop-pool", "＋ Add pool", "button button-small button-outline") + '</div>' +
    (pools.length ? pools.map((pool, poolIndex) => {
      const base = "shopPools." + poolIndex;
      return '<details class="mission-shop-pool-definition"><summary>' + escapeHtml(pool.name || pool.id || "Pool " + (poolIndex + 1)) + '</summary><div class="form-grid two">' +
        inputField("Pool ID", base + ".id", pool.id, { placeholder: "boss-spells" }) +
        inputField("Name", base + ".name", pool.name, { placeholder: "Boss spells" }) +
        '</div>' + missionShopPoolChips(pool.kinds, "pool", poolIndex) +
        '<div class="related-editor-actions">' + actionButton("mission-remove-shop-pool", "Delete pool", "text-button route-disconnect", ' data-index="' + poolIndex + '"') + '</div></details>';
    }).join("") : '<p class="help-copy">No reusable pools yet. Add one to share exact or generated stock between shops.</p>') + '</section>';
}

export function renderMissionFloorReview(floor: MissionFloor, workspace: Workspace, mission: MissionRecord): string {
  const nodes = floor.mode === "random" ? [] : floor.nodes.map(node => {
      const quest = node.questId ? workspace.quests.find(item => item.definition.id === node.questId) : undefined;
      const army = node.armyId ? workspace.armies.find(item => item.id === node.armyId) : undefined;
      const reference = node.kind === "Quest" ? node.questId ? " · Quest " + (quest?.definition.title ? quest.definition.title + " (" + node.questId + ")" : node.questId) : " · Quest missing" :
        node.kind === "Battle" || node.kind === "Boss" ? node.armyId ? " · Army " + (army?.name ? army.name + " (" + node.armyId + ")" : node.armyId) : node.enemyFactionId ? " · " + node.enemyFactionId : "" :
      node.kind === "Reward" ? " · " + node.rewardAmount + " " + node.rewardKind + (node.rewardContentId ? " · " + node.rewardContentId : "") :
      node.kind === "Shop" && node.shopOfferMode === "exact" ? " · Exact stock: " + node.shopOffers.map(offer => offer.kind + " " + offer.contentId + " · " + offer.price + " Sardines").join(", ") : "";
    return (node.label || node.kind) + " · " + node.kind + reference;
  });
  const routes = floor.mode === "random" ? [] : floor.routes.map(route => {
    const from = floor.nodes.find(node => node.id === route.fromNodeId);
    const to = floor.nodes.find(node => node.id === route.toNodeId);
    return from && to ? (from.label || from.id) + (route.oneWay ? " → " : " ↔ ") + (to.label || to.id) : "Unresolved route";
  });
  const generation = floor.mode === "authored" ? "" : floor.randomSettings.nodeCount + " generated nodes · " + floor.randomSettings.questNodeCount + " Quest " + (floor.randomSettings.questNodeCount === 1 ? "node" : "nodes") + " · " + floor.randomSettings.shopNodeCount + " " + (floor.randomSettings.shopNodeCount === 1 ? "Shop" : "Shops");
  const pool = floor.mode === "authored" ? "" : floor.questPoolMode === "mission" ? "Quest pool: mission pool" : "Quest pool: " + (floor.questPoolIds.map(id => workspace.quests.find(quest => quest.definition.id === id)?.definition.title || id).join(", ") || "empty");
  const shopKinds = floor.shopPoolMode === "custom" ? floor.shopPoolKinds : mission.settings.shopPoolKinds;
  const shop = "Shop tier " + floor.shopLevel + " · " + (shopKinds.length ? shopKinds.map(kind => MISSION_SHOP_KIND_LABELS.find(([value]) => value === kind)?.[1] ?? kind).join(", ") : "no generated stock pools");
  const detail = [floor.mode === "random" ? "All nodes generated" : floor.mode === "mixed" ? "Mixed" : "Hand placed", ...(floor.mode === "random" ? [] : [floor.nodes.length + " placed nodes", floor.routes.length + " routes"]), generation, pool, shop].filter(Boolean).join(" · ");
  return '<section class="mission-floor-review"><h3>Floor ' + floor.number + ' · ' + (floor.mode === "random" ? "Random" : floor.mode === "mixed" ? "Mixed" : "Hand placed") + '</h3><p>' + escapeHtml(detail) + '</p>' +
    (nodes.length ? reviewList("Nodes", nodes) : "") + (routes.length ? reviewList("Routes", routes) : "") + '</section>';
}

export function missionActionParameterValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && "id" in value)
    return String((value as { id?: unknown }).id ?? "");
  if (value === undefined || value === null) return "";
  return String(value);
}

/**
 * Reads a mission action parameter from the persisted `{ key, value }` list.
 * Falls back to the editor's flattened action field so in-memory drafts keep
 * rendering before they are round-tripped through the content document.
 */

export function missionActionParameter(
  action: MissionRecord["events"][number]["actions"][number],
  ...keys: string[]
): string {
  const parameters = (action as { parameters?: unknown }).parameters;
  if (Array.isArray(parameters))
    for (const key of keys) {
      const match = parameters.find(parameter =>
        parameter && typeof parameter === "object" && (parameter as { key?: unknown }).key === key);
      if (match) return missionActionParameterValue((match as { value?: unknown }).value);
    }
  for (const key of keys) {
    const value = (action as Record<string, unknown>)[key];
    if (value !== undefined && value !== null && value !== "") return missionActionParameterValue(value);
  }
  return "";
}

export function missionEventTriggerLabel(event: MissionRecord["events"][number]): string {
  return MISSION_EVENT_TRIGGER_LABELS.find(([value]) => value === event.trigger)?.[1] ?? "Mission event";
}

/**
 * Summarizes an event's target and actions. The trigger is rendered separately as
 * the event's heading, so it is intentionally excluded here to avoid printing the
 * same trigger twice for a single event.
 */

export function missionEventSummary(event: MissionRecord["events"][number], mission: MissionRecord, workspace: Workspace): string {
  const floor = mission.floors.find(item => item.number === event.floorNumber);
  const node = floor?.nodes.find(item => item.id === event.nodeId);
  const target = event.trigger === "mission-start" ? "Mission start" :
    (floor ? "Floor " + floor.number : "All floors") + (node ? " · " + (node.label || node.kind) : " · All matching nodes");
  const actionText = event.actions.length
    ? event.actions.map(action => {
        if (action.kind === "replace-player-army") {
          const armyId = missionActionParameter(action, "army", "armyId");
          const army = workspace.armies.find(item => item.id === armyId);
          return "Player army: " + (army?.name ?? (armyId || "choose an army"));
        }
        if (action.kind === "dialogue")
          return "Dialogue: " + (missionActionParameter(action, "sequence") || "choose a dialogue");
        if (action.kind === "grant-blessings") {
          const count = missionActionParameter(action, "ids")
            .split("|").map(id => id.trim()).filter(Boolean).length;
          return "Blessings: " + count + " granted";
        }
        if (action.kind === "restart-battle") return "Retry the battle";
        return "Unsupported action: " + (action.kind || "(missing kind)");
      }).join("; ")
    : "No actions";
  return target + " · " + actionText;
}

export function conditionReferenceId(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string")
    return (value as { id: string }).id;
  return "";
}

export function renderMissionEventConditions(
  event: MissionRecord["events"][number],
  eventIndex: number,
  workspace: Workspace,
  catalog: ArmyCatalog
): string {
  const path = (field: string) => "events." + eventIndex + "." + field;
  const eventIdAttribute = ' data-event-id="' + escapeHtml(event.id) + '"';
  const conditions = event.conditions ?? [];
  const conditionOptions: Array<[string, string]> = [["", "Choose a condition"],
    ...CONDITIONS.map(entry => [entry.kind, entry.kind] as [string, string])];
  const rows = conditions.map((condition, conditionIndex) => {
    const conditionPath = path("conditions." + conditionIndex);
    const entry = findCondition(condition.key);
    const parameter = entry?.parameters[0];
    const remove = actionButton("mission-remove-event-condition", "Remove", "text-button danger-text",
      ' data-index="' + conditionIndex + '"' + eventIdAttribute);
    const keyField = selectField("Condition", conditionPath + ".key", condition.key, conditionOptions, "", true);
    let argumentField: string;
    if (!parameter) {
      argumentField = '<p class="field-hint help-copy">No argument</p>';
    } else if (parameter.type === "int") {
      argumentField = inputField(parameter.key === "threshold" ? "Lives below" : "Value",
        conditionPath + ".value", condition.value ?? "", { type: "number", min: 0, step: 1 });
    } else if (parameter.type === "enum") {
      const values = parameter.values ?? (parameter.enumRef ? ENUMS[parameter.enumRef] ?? [] : []);
      argumentField = selectField("Value", conditionPath + ".value", String(condition.value ?? ""),
        [["", "Choose a value"], ...values.map(value => [value, value] as [string, string])], "", false);
    } else if (parameter.type === "NamedRef") {
      if (parameter.refKind === "quest") {
        argumentField = selectField("Quest", conditionPath + ".value", conditionReferenceId(condition.value),
          [["", "Choose a quest"], ...workspace.quests.map(quest =>
            [quest.definition.id, quest.definition.title || quest.definition.id] as [string, string])], "", true);
      } else if (parameter.refKind === "blessing") {
        argumentField = selectField("Blessing", conditionPath + ".value", conditionReferenceId(condition.value),
          [["", "Choose a blessing"], ...sortedBlessings(catalog).map(blessing =>
            [blessing.id, blessingOptionLabel(blessing)] as [string, string])], "", true);
      } else {
        argumentField = inputField("Reference ID", conditionPath + ".value", conditionReferenceId(condition.value),
          { placeholder: "game-content-id" });
      }
    } else {
      argumentField = inputField("Value", conditionPath + ".value", condition.value ?? "",
        { placeholder: parameter.type === "NamedRef[]" ? "Separate IDs with |" : "Value" });
    }
    return '<div class="mission-event-action-row mission-event-condition-row">' +
      '<div class="mission-event-action-heading"><strong>Condition ' + (conditionIndex + 1) + '</strong>' + remove + '</div>' +
      '<div class="form-grid two">' + keyField + argumentField + '</div></div>';
  }).join("");
  return '<section class="mission-event-actions mission-event-conditions"><div class="mission-event-section-heading"><h4>Conditions</h4>' +
    actionButton("mission-add-event-condition", "＋ Add condition", "text-button related-create", eventIdAttribute) + '</div>' +
    (rows || '<p class="mission-event-empty-action">No conditions · this event always applies.</p>') + '</section>';
}

export function renderMissionEventEditor(event: MissionRecord["events"][number], eventIndex: number, mission: MissionRecord, workspace: Workspace, catalog: ArmyCatalog, mode: EditorMode, focused: boolean): string {
  const path = (field: string) => "events." + eventIndex + "." + field;
  const eventIdAttribute = ' data-event-id="' + escapeHtml(event.id) + '"';
  const floorOptions: Array<[string, string]> = [["", "Every floor"], ...mission.floors.map(item => [String(item.number), "Floor " + item.number] as [string, string])];
  const floor = mission.floors.find(item => item.number === event.floorNumber);
  const battleTrigger = event.trigger === "before-battle" || event.trigger === "after-battle" || event.trigger === "battle-lost";
  const eligibleNodes = floor ? floor.nodes.filter(node => event.trigger === "node-cleared"
    ? node.kind !== "Start"
    : battleTrigger && (node.kind === "Battle" || node.kind === "Boss")) : [];
  const targetFields = event.trigger === "mission-start" ? "" : '<div class="mission-event-target-fields">' +
    selectField("Floor", path("floorNumber"), event.floorNumber ?? "", floorOptions, "", true, true) +
    (floor ? selectField("Specific node", path("nodeId"), event.nodeId ?? "", [["", "All matching nodes"], ...eligibleNodes.map(node => [node.id, node.label + " · " + node.kind] as [string, string])], "", true) : "") +
    '</div>';
  const dialogueOptions: Array<[string, string]> = [["", "Choose a dialogue"], ...workspace.dialogues.map(record =>
    [record.sequence.sequenceId, record.sequence.sequenceId] as [string, string])];
  const timingOptions: Array<[string, string]> = [
    ["in-battle", "During the battle"], ["map", "On the map"],
    ["round-summary", "On the round summary"], ["after-battle", "After the battle"],
    ["immediate", "Immediately"]
  ];
  const actionRows = event.actions.map((action, actionIndex) => {
    const remove = actionButton("mission-remove-event-action", "Remove", "text-button danger-text",
      ' data-index="' + actionIndex + '" data-kind="' + escapeHtml(action.kind) + '"' + eventIdAttribute);
    if (action.kind === "replace-player-army") {
      const armyId = typeof action.armyId === "string" ? action.armyId : "";
      const army = workspace.armies.find(item => item.id === armyId);
      return '<div class="mission-event-action-row"><div class="mission-event-action-heading"><strong>Replace player army</strong>' + remove + '</div>' +
        selectField("Player army", path("actions." + actionIndex + ".armyId"), armyId, [["", "Choose an Army Editor army"], ...workspace.armies.map(item => [item.id, item.name + " · " + item.id] as [string, string])]) +
        '<div class="related-editor-actions">' + actionButton("create-mission-event-army", "＋ Create army", "text-button related-create", eventIdAttribute) +
        (army ? actionButton("open-mission-event-army", "Edit linked army", "text-button related-open", ' data-army-id="' + escapeHtml(army.id) + '"' + eventIdAttribute) : "") + '</div></div>';
    }
    if (action.kind === "dialogue") {
      return '<div class="mission-event-action-row"><div class="mission-event-action-heading"><strong>Show a dialogue</strong>' + remove + '</div>' +
        '<div class="form-grid two">' +
        selectField("Dialogue", path("actions." + actionIndex + ".sequence"), String(action.sequence ?? ""), dialogueOptions, "", true) +
        selectField("When to show it", path("actions." + actionIndex + ".timing"), String(action.timing ?? "in-battle"), timingOptions, "", true) +
        '</div></div>';
    }
    if (action.kind === "grant-blessings") {
      return '<div class="mission-event-action-row"><div class="mission-event-action-heading"><strong>Grant blessings</strong>' + remove + '</div>' +
        inputField("Blessing IDs", path("actions." + actionIndex + ".ids"), String(action.ids ?? ""),
          { placeholder: "ed50f643aa02496c8e0ed2d83271b3bc|7f1a7645368b4c53bec7f9545e40fed4", hint: "Blessing persistent IDs, separated by |." }) + '</div>';
    }
    if (action.kind === "restart-battle") {
      return '<div class="mission-event-action-row"><div class="mission-event-action-heading"><strong>Retry the battle</strong>' + remove + '</div>' +
        '<p class="field-hint help-copy">Replay this encounter in place after the dialogue.</p></div>';
    }
    return '<div class="mission-event-unknown-action"><span>Unsupported action</span><code>' + escapeHtml(action.kind || "(missing kind)") + '</code></div>';
  }).join("");
  const hasReplaceAction = event.actions.some(action => action.kind === "replace-player-army");
  const idField = mode === "full" ? inputField("Event ID", path("id"), event.id, { placeholder: "intro-army" }) :
    '<details class="advanced-rule-disclosure"><summary>Advanced · stable event ID</summary>' + inputField("Event ID", path("id"), event.id, { placeholder: "intro-army" }) + '</details>';
  return '<section class="mission-event-editor' + (focused ? " mission-event-focus" : "") + '" data-mission-event="' + escapeHtml(event.id) + '">' +
    '<div class="mission-event-editor-heading"><div><span class="eyebrow">EVENT ' + (eventIndex + 1) + '</span><h3>' + escapeHtml(missionEventTriggerLabel(event)) + '</h3></div>' +
    (focused ? actionButton("mission-events-back", "← Events", "button button-outline") : actionButton("mission-remove-event", "Remove", "icon-button danger-icon", eventIdAttribute + ' aria-label="Remove mission event" title="Remove mission event"')) + '</div>' +
    selectField("When", path("trigger"), event.trigger, MISSION_EVENT_TRIGGER_LABELS, "", true) + targetFields +
    renderMissionEventConditions(event, eventIndex, workspace, catalog) +
    '<section class="mission-event-actions"><div class="mission-event-section-heading"><h4>Actions</h4>' +
    (!hasReplaceAction ? actionButton("mission-add-event-action", "＋ Replace player army", "text-button related-create", eventIdAttribute) +
      actionButton("mission-add-second-chance", "＋ Second chance (dialogue + boost + retry)", "text-button related-create", eventIdAttribute) : "") +
    actionButton("mission-add-event-action-kind", "＋ Dialogue", "text-button related-create", eventIdAttribute + ' data-kind="dialogue"') +
    actionButton("mission-add-event-action-kind", "＋ Grant blessings", "text-button related-create", eventIdAttribute + ' data-kind="grant-blessings"') +
    actionButton("mission-add-event-action-kind", "＋ Retry battle", "text-button related-create", eventIdAttribute + ' data-kind="restart-battle"') + '</div>' +
    (actionRows || '<p class="mission-event-empty-action">Add an action to this event.</p>') + '</section>' + idField + '</section>';
}

export function renderMissionEventsList(mission: MissionRecord, workspace: Workspace, catalog: ArmyCatalog, mode: EditorMode, selectedMissionEventId: string | null = null): string {
  const rows = mission.events.map((event, index) => event.id === selectedMissionEventId
    ? renderMissionEventEditor(event, index, mission, workspace, catalog, mode, true)
    : '<div class="mission-event-list-row"><button type="button" class="mission-event-list-main" data-action="mission-select-event" data-event-id="' + escapeHtml(event.id) + '"><strong>' + escapeHtml(missionEventTriggerLabel(event)) + '</strong><span>' + escapeHtml(missionEventSummary(event, mission, workspace)) + '</span></button>' +
    actionButton("mission-remove-event", "Remove", "icon-button danger-icon", ' data-event-id="' + escapeHtml(event.id) + '" aria-label="Remove mission event" title="Remove mission event"') + '</div>').join("");
  return '<section class="mission-event-list"><div class="mission-event-list-heading">' + actionButton("mission-add-event", "＋ Add event", "button button-outline") + '</div>' +
    (rows || '<p class="mission-event-empty">No mission events yet.</p>') + '</section>';
}

export function renderMissionEditor(
  mission: MissionRecord,
  workspace: Workspace,
  catalog: ArmyCatalog,
  mode: EditorMode,
  viewState: MissionViewState,
  activeStep: number,
  helpVisible: boolean,
  returnState?: RelatedEditorReturnState,
  selectedMissionEventId: string | null = null,
  questLibrary: QuestLibraryEntry[] = []
): string {
  const floor = mission.floors.find(item => item.id === viewState.selectedFloorId) ?? mission.floors[0];
  const floorIndex = floor ? mission.floors.findIndex(item => item.id === floor.id) : -1;
  const selectedNode = floor?.nodes.find(node => node.id === viewState.selectedNodeId);
  const nodeIndex = selectedNode && floor ? floor.nodes.indexOf(selectedNode) : -1;
  const path = (field: string) => "floors." + floorIndex + ".nodes." + nodeIndex + "." + field;
  const allIssues = validateMission(mission, workspace, catalog);
  const errorCount = allIssues.filter(issue => issue.level === "error").length;
  const kindNames: AdventureNodeKind[] = ["Start", "Battle", "Reward", "Boss", "Quest", "Shop", "End"];
  const floorTabs = mission.floors.map(item =>
    '<button type="button" class="mission-floor-tab' + (floor?.id === item.id ? " is-active" : "") + '" data-action="mission-select-floor" data-floor-id="' + escapeHtml(item.id) + '"><strong>Floor ' + item.number + '</strong><small>' + (item.mode === "authored" ? "Hand placed" : item.mode === "random" ? "Random" : "Mixed") + '</small></button>'
  ).join("");
  const startingSettings = '<section class="mission-settings-panel" id="mission-starting-run"><div class="mission-section-heading"><div><h2>Mission settings</h2></div></div>' +
    '<div class="form-grid two">' +
    selectField("Board preview unit", "boardPreviewUnitId", mission.boardPreviewUnitId ?? "", [
      ["", "Use selected faction hero (default)"],
      ...catalog.units.flatMap(unit => unit.levels.map(level => [
        level.id,
        unit.name + " · Level " + level.level + " (" + unit.faction + ")"
      ] as [string, string]))
    ], "Shown as the player's character on the Adventure board. Empty uses the hero of the player's faction — the picked faction, or their choice at run start. This does not change the starting Army.") +
    inputField("Starting lives", "settings.startingLives", mission.settings.startingLives, { type: "number", min: 1, max: 99 }) +
    inputField("Starting Sardines", "settings.startingSardines", mission.settings.startingSardines, { type: "number", min: 10, max: 50 }) +
    selectField(
      "Player faction",
      "settings.playerFactionId",
      mission.settings.playerFactionId,
      [["", mission.settings.factionSelectionEnabled ? "Player chooses at run start (default)" : "Choose a player faction"], ...catalog.factions.map(item => [item.id, item.name] as [string, string])],
      "Empty means the player picks a faction when the run starts. A fixed faction is required when selection is disabled below."
    ) +
    '</div><label class="mission-check"><input type="checkbox" data-bind="settings.factionSelectionEnabled"' + (mission.settings.factionSelectionEnabled ? " checked" : "") + '><span>Allow faction selection</span></label>' +
    '<p class="help-copy">When disabled, the mission always uses its selected Player faction.</p>' +
    '<label class="mission-check"><input type="checkbox" data-bind="settings.battleShopEnabled"' + (mission.settings.battleShopEnabled ? " checked" : "") + '><span>Keep battle shop enabled</span></label>' +
    '<label class="mission-check"><input type="checkbox" data-bind="settings.sardinePayoutEnabled"' + (mission.settings.sardinePayoutEnabled ? " checked" : "") + '><span>Enable default Sardine payouts on generated rewards</span></label>' +
    (mission.settings.sardinePayoutEnabled ? '<div class="form-grid two">' +
      inputField("Sardine payout base", "settings.sardinePayoutBase", mission.settings.sardinePayoutBase, { type: "number", min: 0 }) +
      inputField("Extra Sardines per floor", "settings.sardinePayoutPerFloor", mission.settings.sardinePayoutPerFloor, { type: "number", min: 0 }) +
      '</div>' : '') + '</section>';
  const generatedFloorSettings = '<section class="mission-settings-panel" id="mission-progression"><div class="mission-section-heading"><div><h2>After these boards</h2></div></div>' +
    '<label class="mission-check"><input type="checkbox" data-bind="settings.continueWithGeneratedFloors"' + (mission.settings.continueWithGeneratedFloors ? " checked" : "") + '><span>Continue with generated floors</span></label>' +
    (mission.settings.continueWithGeneratedFloors ? '<div class="form-grid two">' +
      inputField("Initial random node count", "settings.startingNodeCount", mission.settings.startingNodeCount, { type: "number", min: 12, max: 30, step: 2 }) +
      (mission.questIds.length || mission.settings.questNodeCountPerRandomFloor ? inputField("Generated quest nodes", "settings.questNodeCountPerRandomFloor", mission.settings.questNodeCountPerRandomFloor, { type: "number", min: 0, max: 4 }) : "") +
      inputField("Generated shop nodes", "settings.shopNodeCountPerRandomFloor", mission.settings.shopNodeCountPerRandomFloor, { type: "number", min: 0, max: 7 }) +
      inputField("Node growth per floor", "settings.nodeGrowthPerFloor", mission.settings.nodeGrowthPerFloor, { type: "number", min: 1, max: 10 }) +
      '</div>' : '<p class="mission-progression-note help-copy">Generated floor rules are available when the mission continues beyond these boards.</p>') + '</section>';
  const settings = startingSettings + generatedFloorSettings;
  const missionShopSettings = '<section class="mission-shop-pools-settings"><h2>Generated shop pools</h2><p>Choose the offers generated shops may draw.</p>' + missionShopPoolChips(mission.settings.shopPoolKinds, "mission") + '</section>';
  const floorShopSettings = floor ? '<section class="mission-shop-unlocks"><div class="mission-floor-tabs mission-shop-floor-tabs">' + floorTabs + '</div><div class="mission-shop-floor-fields">' +
    selectField("Floor " + floor.number + " shop tier", "floors." + floorIndex + ".shopLevel", floor.shopLevel, [["1", "Tier 1"], ["2", "Tier 2"], ["3", "Tier 3"], ["4", "Tier 4"]], "", true) +
    '<div class="mission-shop-floor-pool-mode"><span>Offer pools</span>' + actionButton("mission-toggle-floor-shop-mode", floor.shopPoolMode === "custom" ? "Use mission pools" : "Choose floor pools", "button button-small button-outline") + '</div>' +
    (floor.shopPoolMode === "custom" ? missionShopPoolChips(floor.shopPoolKinds, "floor") : '<p class="mission-shop-inherited">Uses: ' + escapeHtml((mission.settings.shopPoolKinds.length ? mission.settings.shopPoolKinds.map(kind => MISSION_SHOP_KIND_LABELS.find(([value]) => value === kind)?.[1] ?? kind).join(", ") : "no offer pools")) + '</p>') +
    '</div></section>' : '<div class="mission-empty-state">Add a floor to configure shop unlocks.</div>';
  const missionShopAdvanced = '<details id="mission-shops" class="mission-shop-advanced"><summary>Shop pools and floor unlocks</summary><div class="mission-shop-advanced-content">' + shopPoolEditor(workspace) + missionShopSettings + floorShopSettings + '</div></details>';

  let board = "";
  let randomControls = "";
  let selectedRoutes: MissionFloor["routes"] = [];
  let routes = "";
  let nodeProperties = "";
  if (floor) {
    const showQuestNodeCount = mission.questIds.length > 0 || floor.randomSettings.questNodeCount > 0;
    randomControls = floor.mode === "authored" ? "" : '<section class="mission-random-settings"><div><span class="eyebrow">' + (floor.mode === "random" ? "GENERATED BOARD" : "GENERATED ADDITIONS") + '</span><strong>' + (floor.mode === "random" ? "Set the floor shape" : "Fill the spaces around your hand-placed nodes") + '</strong><small class="help-copy">' + (floor.mode === "random" ? "Node count includes the Start and Boss nodes." : "Generated count is added to your authored nodes; Start and Boss remain hand placed.") + '</small></div><div class="form-grid three">' +
      inputField(floor.mode === "random" ? "Total nodes" : "Add generated nodes", "floors." + floorIndex + ".randomSettings.nodeCount", floor.randomSettings.nodeCount, { type: "number", min: floor.mode === "random" ? 12 : 0, max: floor.mode === "mixed" ? Math.max(0, 30 - floor.nodes.length) : 30, step: floor.mode === "random" ? 2 : 1, rerender: true }) +
      (showQuestNodeCount ? inputField("Quest nodes", "floors." + floorIndex + ".randomSettings.questNodeCount", floor.randomSettings.questNodeCount, { type: "number", min: 0, max: 4, rerender: true }) : "") +
      inputField("Shop nodes", "floors." + floorIndex + ".randomSettings.shopNodeCount", floor.randomSettings.shopNodeCount, { type: "number", min: 0, max: 7, rerender: true }) +
      '</div></section>';

    const mapCoordinates = floor.nodes.length ? floor.nodes : [{ x: 0, y: 0 }];
    const minX = Math.min(...mapCoordinates.map(node => node.x));
    const maxX = Math.max(...mapCoordinates.map(node => node.x));
    const minY = Math.min(...mapCoordinates.map(node => node.y));
    const maxY = Math.max(...mapCoordinates.map(node => node.y));
    const snap = 120;
    const offsetX = 120 - minX * snap;
    // The editor mirrors the in-game map: authored y+ points up (north), so
    // Start (0,0) renders at the bottom and higher-y nodes (Boss/End) at the top.
    const offsetY = 100 + maxY * snap;
    const canvasWidth = Math.max(720, (maxX - minX) * snap + 240);
    const canvasHeight = Math.max(420, (maxY - minY) * snap + 200);
    const routeLines = floor.routes.map(route => {
      const from = floor.nodes.find(node => node.id === route.fromNodeId);
      const to = floor.nodes.find(node => node.id === route.toNodeId);
      if (!from || !to) return "";
      const cells = [from, ...(route.points ?? []), to];
      const centers = cells.map(cell => ({ x: offsetX + cell.x * snap, y: offsetY - cell.y * snap }));
      const edge = 40;
      const trim = (a: { x: number; y: number }, b: { x: number; y: number }, towards: number) => {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distance = Math.hypot(dx, dy) || 1;
        return { x: a.x + dx / distance * edge * towards, y: a.y + dy / distance * edge * towards };
      };
      const first = trim(centers[0], centers[1], 1);
      const last = trim(centers[centers.length - 1], centers[centers.length - 2], 1);
      const trimmed = [first, ...centers.slice(1, -1), last];
      const d = trimmed.map((center, index) => (index ? " L " : "M ") + center.x + " " + center.y).join("");
      const fromName = from.label;
      const toName = to.label;
      const mapSteps = cells.length - 1;
      const distanceText = String(mapSteps);
      const middleSegment = Math.floor((centers.length - 1) / 2);
      const labelX = (centers[middleSegment].x + centers[middleSegment + 1].x) / 2;
      const labelY = (centers[middleSegment].y + centers[middleSegment + 1].y) / 2 - 5;
      return '<g class="mission-route-group" data-mission-route-id="' + escapeHtml(route.id) + '"><path class="mission-route-hit" d="' + d + '"/><path class="mission-route-line' + (route.oneWay ? " is-one-way" : "") + (viewState.selectedRouteId === route.id ? " is-selected" : "") + '" data-mission-route-id="' + escapeHtml(route.id) + '" role="button" tabindex="0" aria-label="Connection: ' + escapeHtml(fromName + (route.oneWay ? " to " : " with ") + toName + "; map distance " + distanceText + (mapSteps === 1 ? " step" : " steps")) + '" d="' + d + '"' + (route.oneWay ? ' marker-end="url(#mission-arrow)"' : "") + '/><text class="mission-route-distance" x="' + labelX + '" y="' + labelY + '" aria-hidden="true">' + distanceText + '</text></g>';
    }).join("");
    const routePointHandles = floor.routes.flatMap(route => (route.points ?? []).map((point, pointIndex) =>
      '<div draggable="true" class="mission-route-point" data-route-point data-route-id="' + escapeHtml(route.id) + '" data-point-index="' + pointIndex + '" style="left:' + (offsetX + point.x * snap) + 'px;top:' + (offsetY - point.y * snap) + 'px" title="Route corner — drag to reroute" aria-label="Route corner ' + (pointIndex + 1) + ' for route ' + escapeHtml(route.id) + '"></div>')).join("");
    const selectedRoute = floor.routes.find(route => route.id === viewState.selectedRouteId);
    const selectedRouteFrom = selectedRoute && floor.nodes.find(node => node.id === selectedRoute.fromNodeId);
    const selectedRouteTo = selectedRoute && floor.nodes.find(node => node.id === selectedRoute.toNodeId);
    const selectedRouteX = selectedRouteFrom && selectedRouteTo ? offsetX + ((selectedRouteFrom.x + selectedRouteTo.x) / 2) * snap : 0;
    const selectedRouteY = selectedRouteFrom && selectedRouteTo ? offsetY - ((selectedRouteFrom.y + selectedRouteTo.y) / 2) * snap : 0;
    const selectedRouteRemove = selectedRoute && selectedRouteFrom && selectedRouteTo
      ? '<button type="button" class="mission-route-remove-float" style="left:' + selectedRouteX + 'px;top:' + selectedRouteY + 'px" data-action="mission-remove-route" data-route-id="' + escapeHtml(selectedRoute.id) + '" aria-label="Disconnect ' + escapeHtml(selectedRouteFrom.label + " and " + selectedRouteTo.label) + '" title="Disconnect">×</button>'
      : "";
    const pendingNode = floor.nodes.find(node => node.id === viewState.pendingPlugFromId);
    const pendingX = pendingNode ? offsetX + pendingNode.x * snap + 62 : 0;
    const pendingY = pendingNode ? offsetY - pendingNode.y * snap : 0;
    const pendingLine = '<line class="mission-route-draft" x1="' + pendingX + '" y1="' + pendingY + '" x2="' + pendingX + '" y2="' + pendingY + '"' + (pendingNode ? "" : " hidden") + '/>';
    const portStyle = (dx: number, dy: number, perpendicular = 0): string => {
      const distance = Math.hypot(dx, dy) || 1;
      const ux = dx / distance;
      const uy = dy / distance;
      return "left:" + (34 + ux * 34 - uy * perpendicular) + "px;top:" + (34 + uy * 34 + ux * perpendicular) + "px;right:auto;transform:translate(-50%,-50%);";
    };
    const nodes = floor.nodes.map(node => {
      const nodeRoutes = floor.routes.filter(route => route.fromNodeId === node.id || route.toNodeId === node.id);
      const outgoing = nodeRoutes.find(route => route.fromNodeId === node.id);
      const incoming = nodeRoutes.find(route => route.toNodeId === node.id);
      const cellOf = (nodeId: string) => floor.nodes.find(candidate => candidate.id === nodeId);
      const outCell = outgoing ? (outgoing.points?.length ? outgoing.points[0] : cellOf(outgoing.toNodeId)) : undefined;
      const inCell = incoming ? (incoming.points?.length ? incoming.points[incoming.points.length - 1] : cellOf(incoming.fromNodeId)) : undefined;
      let outDir = outCell ? { x: outCell.x - node.x, y: outCell.y - node.y } : { x: 1, y: 0 };
      let inDir = inCell ? { x: inCell.x - node.x, y: inCell.y - node.y } : { x: -outDir.x, y: -outDir.y };
      if (!outgoing && incoming) outDir = { x: -inDir.x, y: -inDir.y };
      const outLen = Math.hypot(outDir.x, outDir.y) || 1;
      const inLen = Math.hypot(inDir.x, inDir.y) || 1;
      const sameDirection = Math.abs(outDir.x / outLen - inDir.x / inLen) < 0.01 && Math.abs(outDir.y / outLen - inDir.y / inLen) < 0.01;
      const outputStyle = portStyle(outDir.x, -outDir.y);
      const inputStyle = portStyle(inDir.x, -inDir.y, sameDirection ? 13 : 0);
      return '<div draggable="true" class="mission-node mission-node-' + node.kind.toLowerCase() + (selectedNode?.id === node.id ? " is-selected" : "") + (viewState.pendingPlugFromId === node.id ? " is-route-source" : "") + '" data-mission-node data-node-id="' + escapeHtml(node.id) + '" style="left:' + (offsetX + node.x * snap) + 'px;top:' + (offsetY - node.y * snap) + 'px">' +
      '<button type="button" class="mission-node-port mission-node-input" style="' + inputStyle + '" data-mission-port="input" data-node-id="' + escapeHtml(node.id) + '" aria-label="Connect into ' + escapeHtml(node.label) + '" title="Drop a connection here"></button>' +
      '<button type="button" class="mission-node-select" data-action="mission-node" data-node-id="' + escapeHtml(node.id) + '" aria-label="Edit ' + escapeHtml(node.kind + ": " + missionNodeDisplayLabel(node, floor, workspace) + ", grid cell " + node.x + ", " + node.y) + '" title="Grid cell ' + node.x + ', ' + node.y + '"><span class="mission-node-symbol">' + ({ Start: "S", Battle: "⚔", Reward: "★", Boss: "B", Quest: "?", Shop: "$", End: "⚑" } as Record<string, string>)[node.kind] + '</span><strong title="' + escapeHtml(missionNodeDisplayLabel(node, floor, workspace)) + '">' + escapeHtml(missionNodeDisplayLabel(node, floor, workspace)) + '</strong><small>' + escapeHtml(node.kind) + ' · ' + node.x + ', ' + node.y + '</small></button>' +
      '<button type="button" class="mission-node-port mission-node-output" style="' + outputStyle + '" data-mission-port="output" data-node-id="' + escapeHtml(node.id) + '" aria-label="Drag from ' + escapeHtml(node.label) + ' to connect" title="Drag to another node’s input plug"></button></div>';
    }).join("");
    const addMenu = '<div class="mission-node-menu"' + (viewState.addMenuOpen ? '' : ' hidden') + ' aria-label="Choose node type">' + kindNames.map(kind => {
        const uniqueTaken = kind === "Start" || kind === "Boss" || kind === "End" ? floor.nodes.some(node => node.kind === kind) : false;
        return '<button type="button" class="mission-add-kind' + (viewState.interactionMode === "add" && viewState.nodeKind === kind ? " is-active" : "") + '" data-action="mission-node-tool" data-kind="' + kind + '" title="Add ' + kind + ' node" aria-pressed="' + String(viewState.interactionMode === "add" && viewState.nodeKind === kind) + '"' + (uniqueTaken ? " disabled" : "") + '><b>' + ({ Start: "S", Battle: "⚔", Reward: "★", Boss: "B", Quest: "?", Shop: "$", End: "⚑" } as Record<string, string>)[kind] + '</b>' + kind + '</button>';
      }).join("") + '</div>';
    const tools = floor.mode === "random" ? "" : '<div class="mission-board-tools"><button type="button" class="button button-outline mission-add-node-button" data-action="mission-toggle-add-menu" aria-expanded="' + String(viewState.addMenuOpen) + '">＋ Add node</button>' + addMenu + '</div>';
    const interactionHint = viewState.interactionMode === "add"
      ? "Click an empty map spot to place a " + viewState.nodeKind + " node."
      : "Drag plugs to connect. Click a node to edit, drag it to move, or click a line to disconnect.";
    const interactionStatus = '<div class="mission-map-status" data-mode="' + viewState.interactionMode + '" role="status" aria-live="polite"><span class="help-copy">' + escapeHtml(interactionHint) + '</span>' +
      (viewState.interactionMode === "add" ? actionButton("mission-select-mode", "Cancel placement", "text-button mission-cancel-action") : "") + '</div>';
    const nodeEvents = mission.events.filter(event => event.nodeId === selectedNode?.id && (!event.floorNumber || event.floorNumber === floor?.number));
    const nodeEventsMarkup = !selectedNode ? "" : '<div class="mission-node-events"><div class="mission-node-events-head"><strong>Events on this node · ' + nodeEvents.length + '</strong>' +
      actionButton("mission-add-node-event", "＋ Add event", "button button-small button-outline") + '</div>' +
      (nodeEvents.length ? nodeEvents.map(event => '<button type="button" class="mission-node-event-row" data-action="mission-open-event" data-event-id="' + escapeHtml(event.id) + '">' +
        escapeHtml(missionEventTriggerLabel(event)) + ' · ' +
        escapeHtml(missionEventSummary(event, mission, workspace)) + '</button>').join("") : '<p class="help-copy">No events on this node yet.</p>') + '</div>';
    nodeProperties = selectedNode ? '<div class="mission-node-inspector"><div class="mission-inspector-heading"><div><h3>' + escapeHtml(selectedNode.kind) + '</h3></div>' + actionButton("mission-remove-node", "Remove node", "text-button danger-text") + '</div>' +
      inputField("Node name", path("label"), selectedNode.label, { placeholder: selectedNode.kind + " node" }) + nodeEventsMarkup +
      ((selectedNode.kind === "Battle" || selectedNode.kind === "Boss") ? '<div class="form-grid two">' +
        selectField("Enemy army", path("armyId"), selectedNode.armyId, [["", "Use generated army"], ...workspace.armies.map(army => [army.id, army.name + " · " + army.units.length + " units"] as [string, string])], "Create detailed formations in Armies.") +
        selectField("Enemy faction", path("enemyFactionId"), selectedNode.enemyFactionId, [["", "Use army or game default"], ...catalog.factions.map(item => [item.id, item.name] as [string, string])]) +
        '</div><div class="related-editor-actions">' + actionButton("create-mission-army", "＋ Create army", "text-button related-create") +
        (selectedNode.armyId ? actionButton("open-mission-army", "Edit linked army", "text-button related-open", ' data-army-id="' + escapeHtml(selectedNode.armyId) + '"') : "") + '</div>' : "") +
      (selectedNode.kind === "Quest" ? selectField("Quest on this node", path("questId"), selectedNode.questId, [["", "Choose from mission quest pool"], ...mission.questIds.flatMap(id => {
        const quest = workspace.quests.find(item => item.definition.id === id);
        return quest ? [[id, quest.definition.title || id] as [string, string]] : [];
      })], mission.questIds.length ? "This assignment is fixed for the floor." : "Add quests to the mission pool below.") +
        '<div class="related-editor-actions">' + actionButton("create-mission-node-quest", "＋ Create quest", "text-button related-create") +
        (selectedNode.questId ? actionButton("open-mission-node-quest", "Edit linked quest", "text-button related-open", ' data-quest-id="' + escapeHtml(selectedNode.questId) + '"') : "") + '</div>' : "") +
      (selectedNode.kind === "Reward" ? '<div class="form-grid two">' +
        selectField("Reward", path("rewardKind"), selectedNode.rewardKind, [["Sardines", "Sardines"], ["ExtraLife", "Extra life"], ["Blessing", "Blessing"], ["UnitUnlock", "Unlock unit in shop"], ["UnitReward", "Unit reward"], ["ShopLevelUnlock", "Shop level unlock"], ["SpellUnlock", "Spell unlock"]]) +
        (selectedNode.rewardKind === "UnitUnlock" || selectedNode.rewardKind === "UnitReward"
          ? selectField("Unit", path("rewardContentId"), selectedNode.rewardContentId,
            [["", "Choose a unit level"], ...missionShopItemOptions(catalog, "Unit")],
            selectedNode.rewardKind === "UnitUnlock" ? "Unlocked in this run's battle shop." : "Added to the player's army for this run.")
          : inputField("Amount", path("rewardAmount"), selectedNode.rewardAmount, { type: "number", min: 0, max: 9999 }) +
            (selectedNode.rewardKind === "Blessing" || selectedNode.rewardKind === "SpellUnlock" ? inputField("Content ID", path("rewardContentId"), selectedNode.rewardContentId, { placeholder: "Catalog ID" }) : "")) +
        '</div>' : "") +
      (selectedNode.kind === "Shop" ? '<details class="mission-shop-node-settings"' + (mode === "guided" ? " open" : "") + '><summary>Shop stock · ' + (selectedNode.shopOfferMode === "exact" ? selectedNode.shopOffers.length + " exact offers" : "uses floor pools") + '</summary><div class="mission-shop-node-content">' +
        selectField("Stock", path("shopOfferMode"), selectedNode.shopOfferMode, [["generated", "Use pools unlocked on this floor"], ["exact", "Set exact items and prices"]], "", true) +
        (selectedNode.shopOfferMode === "exact" ? '<p class="mission-shop-note">Adventure map shops show three offers. Exact stock replaces the generated offers for this node.</p>' +
          '<div class="mission-shop-offer-list">' + selectedNode.shopOffers.map((offer, offerIndex) => {
            const offerPath = "shopOffers." + offerIndex;
            const itemOptions = missionShopItemOptions(catalog, offer.kind);
            return '<div class="mission-shop-offer-row"><div class="mission-shop-offer-fields">' +
              selectField("Pool", path(offerPath + ".kind"), offer.kind, MISSION_SHOP_KIND_LABELS, "", true) +
              selectField("Item", path(offerPath + ".contentId"), offer.contentId, [["", "Choose item"], ...itemOptions], "", true) +
              inputField("Price · Sardines", path(offerPath + ".price"), offer.price, { type: "number", min: 0, max: 9999 }) +
              '</div>' + actionButton("mission-remove-shop-offer", "×", "icon-button mission-remove-shop-offer", ' data-index="' + offerIndex + '" aria-label="Remove shop offer ' + (offerIndex + 1) + '" title="Remove offer"') + '</div>';
          }).join("") + '</div>' +
          actionButton("mission-add-shop-offer", "＋ Add offer", "button button-small button-outline", ' data-node-id="' + escapeHtml(selectedNode.id) + '"' + (selectedNode.shopOffers.length >= 3 ? " disabled" : "")) : "") +
        '</div></details>' : "") +
      (selectedNode.kind === "Shop" ? selectField("Set shop pool", path("shopPoolId"), selectedNode.shopPoolId ?? "", [["", "No set pool"], ...(workspace.shopPools ?? []).map(pool => [pool.id, pool.name] as [string, string])], "Optional reusable pool defined for this set.") : "") +
      (selectedNode.kind === "Battle" ? '<details class="mission-battle-shop-settings"' + (mode === "guided" ? " open" : "") + '><summary>Battle shop · ' + (selectedNode.battleShopEnabled === undefined ? "inherits mission" : selectedNode.battleShopEnabled ? "enabled" : "disabled") + '</summary><div class="mission-shop-node-content">' +
        selectField("Battle shop", path("battleShopEnabled"), selectedNode.battleShopEnabled === undefined ? "inherit" : selectedNode.battleShopEnabled ? "enabled" : "disabled", [["inherit", "Inherit mission setting"], ["enabled", "Enabled for this battle"], ["disabled", "Disabled for this battle"]], "", true) +
        selectField("Contents", path("shopPoolMode"), selectedNode.shopPoolMode ?? "inherit", [["inherit", "Inherit mission/floor pools"], ["mission", "Use mission pools"], ["custom", "Use node pools below"], ["exact", "Set exact items and prices"]], "", true) +
        selectField("Set shop pool", path("shopPoolId"), selectedNode.shopPoolId ?? "", [["", "No set pool"], ...(workspace.shopPools ?? []).map(pool => [pool.id, pool.name] as [string, string])], "Optional reusable pool for this battle shop.") +
        (selectedNode.shopPoolMode === "custom" ? '<p class="mission-shop-note">Choose the offer categories this battle shop may roll.</p>' + missionShopPoolChips(selectedNode.shopPoolKinds ?? [], "battle") : "") +
        (selectedNode.shopPoolMode === "exact" ? '<p class="mission-shop-note">Exact stock replaces generated offers. One to three offers are valid.</p>' +
          '<div class="mission-shop-offer-list">' + selectedNode.shopOffers.map((offer, offerIndex) => {
            const offerPath = "shopOffers." + offerIndex;
            return '<div class="mission-shop-offer-row"><div class="mission-shop-offer-fields">' +
              selectField("Pool", path(offerPath + ".kind"), offer.kind, MISSION_SHOP_KIND_LABELS, "", true) +
              selectField("Item", path(offerPath + ".contentId"), offer.contentId, [["", "Choose item"], ...missionShopItemOptions(catalog, offer.kind)], "", true) +
              inputField("Price · Sardines", path(offerPath + ".price"), offer.price, { type: "number", min: 0, max: 9999 }) +
              '</div>' + actionButton("mission-remove-shop-offer", "×", "icon-button mission-remove-shop-offer", ' data-index="' + offerIndex + '" aria-label="Remove shop offer ' + (offerIndex + 1) + '" title="Remove offer"') + '</div>';
          }).join("") + '</div>' +
          actionButton("mission-add-shop-offer", "＋ Add offer", "button button-small button-outline", ' data-node-id="' + escapeHtml(selectedNode.id) + '"' + (selectedNode.shopOffers.length >= 3 ? " disabled" : "")) : "") +
        '</div></details>' : "") +
      (mode === "full" ? '<details class="mission-advanced-node" open><summary>Stable node ID</summary>' + inputField("Node ID", path("id"), selectedNode.id) + '</details>' : "") +
      '</div>' : '<div class="mission-node-inspector mission-inspector-empty"><p class="help-copy">Select a node on the board to edit it.</p></div>';
    selectedRoutes = selectedNode ? floor.routes.filter(route => route.fromNodeId === selectedNode.id || route.toNodeId === selectedNode.id) : [];
    routes = selectedRoutes.map(route => {
      const from = floor.nodes.find(node => node.id === route.fromNodeId);
      const to = floor.nodes.find(node => node.id === route.toNodeId);
      const routeDescription = (from?.label ?? "?") + (route.oneWay ? " to " : " linked with ") + (to?.label ?? "?");
      return '<li class="mission-route-row"><span>' + escapeHtml(from?.label ?? "?") + (route.oneWay ? " → " : " ↔ ") + escapeHtml(to?.label ?? "?") + '</span><div class="mission-route-actions">' +
        actionButton("mission-toggle-route-direction", route.oneWay ? "Make two-way" : "Make one-way", "text-button route-direction", ' data-route-id="' + escapeHtml(route.id) + '" aria-label="' + (route.oneWay ? "Make " + escapeHtml(routeDescription) + " two-way" : "Make " + escapeHtml(routeDescription) + " one-way") + '"') +
        actionButton("mission-remove-route", "Disconnect", "text-button route-disconnect", ' data-route-id="' + escapeHtml(route.id) + '" aria-label="Disconnect ' + escapeHtml(routeDescription) + '"') + '</div></li>';
    }).join("");
    const routeList = selectedNode
      ? '<section class="mission-route-list" aria-label="Selected node connections"><div class="mission-route-list-heading"><strong>Connections</strong><span>' + selectedRoutes.length + '</span></div>' + (routes ? '<ul>' + routes + '</ul>' : '<small>No routes connected to this node yet.</small>') + '</section>'
      : "";
    board = '<div class="mission-board-workspace" id="mission-map">' + (floor.mode === "random" ? '<div class="mission-random-preview"><div class="mission-random-mark">✧</div><div><strong>Floor ' + floor.number + ' is generated in game</strong><p class="help-copy">Its node totals and generated Quest/Shop counts are set in Floors.</p></div></div>' :
      '<div class="mission-board-layout"><section class="mission-board-column"><div class="mission-board-instructions"><div><h2>Place nodes and connect routes</h2></div><span class="mission-node-count">' + floor.nodes.length + (floor.mode === "mixed" ? ' + ' + floor.randomSettings.nodeCount + ' generated' : '') + ' / 30</span></div>' + tools +
      interactionStatus + '<div class="mission-canvas-scroll"><div class="mission-canvas' + (viewState.interactionMode === "add" ? " is-adding" : "") + '" data-mission-canvas data-offset-x="' + offsetX + '" data-offset-y="' + offsetY + '" data-snap="' + snap + '" style="width:' + canvasWidth + 'px;height:' + canvasHeight + 'px;--snap-bg-x:' + (offsetX % snap) + 'px;--snap-bg-y:' + (offsetY % snap) + 'px" role="group" aria-label="Adventure node graph canvas"><svg class="mission-route-layer" viewBox="0 0 ' + canvasWidth + ' ' + canvasHeight + '" role="group" aria-label="Node connections"><defs><marker id="mission-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z"/></marker></defs>' + routeLines + pendingLine + '</svg>' + routePointHandles + nodes + selectedRouteRemove + '</div></div>' + (mode === "full" ? routeList : "") + '</section>' + (mode === "full" ? nodeProperties : "") + '</div>') + '</div>';
  }

  const floorModes = '<div class="mission-mode-switch" role="group" aria-label="Floor board mode">' +
    (["authored", "mixed", "random"] as MissionFloorMode[]).map(modeName => '<button type="button" data-action="mission-set-floor-mode" data-mode="' + modeName + '" class="' + (floor?.mode === modeName ? "is-active" : "") + '">' + (modeName === "authored" ? "Hand placed" : modeName === "random" ? "Random" : "Mixed") + '</button>').join("") + '</div>';
  const generatesQuestsOnFloor = !!floor && floor.mode !== "authored" && floor.randomSettings.questNodeCount > 0;
  const generatesQuestsLater = mission.settings.continueWithGeneratedFloors && mission.settings.questNodeCountPerRandomFloor > 0;
  const floorPoolDisclosure = floor && (generatesQuestsOnFloor || generatesQuestsLater) ? '<details class="mission-floor-pool"><summary>Random quest pool · ' + (floor.questPoolMode === "custom" ? "custom for this floor" : "using mission pool") + '</summary><div class="mission-floor-pool-content"><div><strong>Quest nodes on this floor</strong><p class="help-copy">' + (floor.questPoolMode === "custom" ? "Random Quest nodes will be chosen from this smaller list." : "Random Quest nodes can use any quest selected for the mission.") + '</p></div>' +
    actionButton("mission-toggle-floor-pool-mode", floor.questPoolMode === "custom" ? "Use mission pool" : "Choose a floor pool", "button button-small button-outline") +
    (floor.questPoolMode === "custom" ? (mission.questIds.length ? '<label class="mission-quest-filter"><span>Find a mission quest</span><input type="search" data-mission-quest-filter="floor" placeholder="Search by name"></label><div class="mission-floor-quest-options">' + mission.questIds.map(id => {
      const quest = workspace.quests.find(item => item.definition.id === id);
      const active = floor.questPoolIds.includes(id);
      return '<button type="button" class="mission-quest-chip' + (active ? " is-active" : "") + '" data-action="mission-toggle-floor-quest" data-quest-id="' + escapeHtml(id) + '"><i>' + (active ? "✓" : "+") + '</i><span><strong>' + escapeHtml(quest?.definition.title ?? id) + '</strong><small>' + escapeHtml(quest?.definition.objectiveKind ?? "Missing quest") + '</small></span></button>';
    }).join("") + '</div>' : '<small class="section-note">Add quests to the mission pool first.</small>') : "") +
    '</div></details>' : "";
  const poolRows = workspace.quests.map(quest => {
    const id = quest.definition.id;
    const active = mission.questIds.includes(id);
    return '<div class="mission-quest-row"><button type="button" class="mission-quest-chip' + (active ? " is-active" : "") + '" data-action="mission-toggle-quest" data-quest-id="' + escapeHtml(id) + '"><i>' + (active ? "✓" : "+") + '</i><span><strong>' + escapeHtml(quest.definition.title || id) + '</strong><small>' + escapeHtml(quest.definition.objectiveKind) + '</small></span></button>' +
      actionButton("open-mission-pool-quest", "Edit", "text-button related-open", ' data-quest-id="' + escapeHtml(id) + '"') + '</div>';
  }).join("");
  const libraryRows = questLibrary.length
    ? questLibrary.map(entry => {
      const already = workspace.quests.some(quest => quest.definition.id === entry.id);
      return '<button type="button" class="mission-quest-chip' + (already ? " is-active" : "") + '"' +
        (already ? " disabled" : ' data-action="import-set-quest" data-set-id="' + escapeHtml(entry.setId) + '" data-quest-id="' + escapeHtml(entry.id) + '"') +
        '><i>' + (already ? "✓" : "+") + '</i><span><strong>' + escapeHtml(entry.title || entry.id) + '</strong><small>' + escapeHtml(entry.setId) + '</small></span></button>';
    }).join("")
    : '<p class="section-note help-copy">No quests in other sets yet.</p>';
  const poolDisclosure = '<details class="mission-pool-panel" open><summary>Quest pool <span>' + mission.questIds.length + ' selected · ' + workspace.quests.length + ' available</span></summary>' +
    '<div class="mission-pool-actions">' + actionButton("create-mission-pool-quest", "＋ Create quest", "text-button related-create") + '</div>' +
    (workspace.quests.length ? '<div class="mission-quest-pool-list">' + poolRows + '</div>' : '<p class="section-note help-copy">Create a quest to add it to this mission.</p>') +
    '<details class="mission-quest-library"><summary>Add existing quests from other sets</summary><div class="mission-quest-pool-list">' + libraryRows + '</div></details>' +
    '</details>';
  const identity = '<section class="mission-identity" id="mission-basics">' + inputField("Mission name", "name", mission.name, { placeholder: "The Willow Road" }) +
    checkboxField("Hidden from player list", "hidden", mission.hidden === true, "Published but omitted from the mission picker.") +
    textAreaField("Short description", "description", mission.description, "Shown in the game mission picker.", 2) +
    (mode === "full" ? localeExtraInput(mission.locales, "name") + localeExtraInput(mission.locales, "description") : "") +
    (mode === "full" ? inputField("Mission ID (system managed)", "id", mission.id, { readOnly: true }) : '<details class="advanced-rule-disclosure"><summary>Advanced · stable ID</summary>' + inputField("Mission ID (system managed)", "id", mission.id, { readOnly: true, hint: "Generated automatically; referenced by game saves." }) + '</details>') +
    '</section>';
  const guidedNameField = inputField("Mission name", "name", mission.name, { placeholder: "The Willow Road" })
    .replace('data-bind="name"', 'data-bind="name" data-guided-autofocus');
  const guidedIdentity = '<section class="mission-guided-name">' +
    guidedNameField +
    '<details class="mission-optional-description"><summary>Add a short description (optional)</summary>' +
    textAreaField("Mission description", "description", mission.description, "Shown in the game mission picker.", 2) + '</details>' +
    '</section>';
  const missionIssues = errorCount
    ? actionButton("mission-show-issues", errorCount + " to fix", "mission-validation-badge has-errors")
    : '<span class="mission-validation-badge">Draft checks pass</span>';
  const heading = mode === "guided"
    ? renderGuidedEditorHeader("Mission", mission.name || "Untitled mission", returnState, helpVisible)
    : '<div class="workspace-heading"><div><h1>' + escapeHtml(mission.name || "Untitled mission") + '</h1><p class="help-copy">Edit the complete mission here, or switch to Guided flow for focused floor-by-floor authoring.</p></div><div class="mission-heading-actions">' + missionIssues + actionButton("open-guided-editor", "✦ Guided flow", "button button-mode-guided") + '</div></div>';
  const profile = '<div class="mission-profile">' + identity + (mode === "full" ? settings : '<details class="mission-advanced-settings"><summary>Advanced · start and generation settings</summary>' + settings + '</details>') + '</div>';
  const isSettingsOnly = mission.floors.length > 0 && mission.floors.every(item => item.mode === "random" && item.nodes.length === 0 && item.routes.length === 0);
  const hasGeneratedQuestNodes = mission.floors.some(item => (item.mode === "random" || item.mode === "mixed") && item.randomSettings.questNodeCount > 0) || (mission.settings.continueWithGeneratedFloors && mission.settings.questNodeCountPerRandomFloor > 0);
  const hasQuestContent = mission.questIds.length > 0 || hasGeneratedQuestNodes || mission.floors.some(item => item.nodes.some(node => node.kind === "Quest"));
  const floorSetup = '<section class="mission-floor-section mission-floor-setup' + "" + '"><div class="mission-floor-heading"><div><h2>' + (isSettingsOnly ? "Set generated floor rules" : "Choose the boards") + '</h2><p class="help-copy">' + (isSettingsOnly ? "Every floor is generated from these settings. Switch a floor to Hand placed to author its map." : "Each floor can be hand placed, generated, or mixed.") + '</p></div><div class="mission-floor-actions">' +
    actionButton("mission-remove-floor", "Remove floor", "text-button danger-text", mission.floors.length > 1 ? "" : " disabled") +
    actionButton("mission-add-floor", "＋ Add floor", "button button-outline") + '</div></div>' +
    '<div class="mission-floor-tabs">' + (floorTabs || "") + '</div>' +
    (floor ? '<div class="mission-floor-mode-row"><span>Floor ' + floor.number + ' layout</span>' + floorModes + '</div>' + randomControls : '<div class="mission-empty-state"><strong>No floor boards yet</strong><p class="help-copy">Add a floor to start laying out the mission.</p></div>') +
    '</section>';
  const mapBoard = '<section class="mission-map-step" id="mission-map"><div class="mission-map-step-heading"><div><h2>Arrange the path</h2></div><p class="help-copy">Nodes snap to the grid and show coordinates. Route labels use the game’s 8-direction map steps.</p></div>' +
    (floor?.mode === "random" ? '<div class="mission-random-preview"><div class="mission-random-mark">✧</div><div><strong>This floor is generated in game</strong><p class="help-copy">Its layout settings are on the Floors step.</p></div></div>' : board) + '</section>';
  const boards = '<section class="mission-boards-full" id="mission-floors">' + floorSetup + (mode === "full" ? (floorPoolDisclosure ? floorPoolDisclosure.replace('<details class="mission-floor-pool">', '<details class="mission-floor-pool" open>') : "") + board : "") + '</section>';
  const eventEditors = mission.events.map((event, index) =>
    '<div class="mission-event-editor-store" data-event-editor-id="' + escapeHtml(event.id) + '" hidden>' +
    renderMissionEventEditor(event, index, mission, workspace, catalog, "full", false) + '</div>').join("");
  const missionValidation = '<section class="mission-validation" id="mission-validation">' + renderIssues(allIssues) + '</section>';
  const missionEventsSection = '<details class="mission-events-section" id="mission-events"><summary>Mission events · ' + mission.events.length + '</summary>' +
    '<div class="mission-events-overview">' + renderMissionEventsList(mission, workspace, catalog, "full", selectedMissionEventId) + '</div>' +
    eventEditors + '</details>';
  if (mode === "full") {
    const sections = [
      { id: "mission-basics", label: "Basics" }, { id: "mission-floors", label: "Floors" },
      { id: "mission-map", label: "Map" },
      { id: "mission-events", label: "Events" },
      { id: "mission-shops", label: "Shops" },
      { id: "mission-starting-run", label: "Mission settings" }, { id: "mission-progression", label: "Progression" },
      { id: "mission-validation", label: "Checks" }
    ];
    return '<main class="workspace-main mission-editor">' + heading + renderAdvancedSectionNav(sections) + profile + boards + missionEventsSection + missionShopAdvanced + missionValidation +
      '<div class="guided-end-actions">' + '</div>' +
      '</main>';
  }

  const steps = missionGuidedSteps(mission);
  const step = Math.max(0, Math.min(steps.length - 1, activeStep));
  const stepName = steps[step];
  setGuidedFinalStepActive(step === steps.length - 1);
  const focusedNodeStep = stepName === "Node";
  const progress = '<div class="mission-guided-progress" role="progressbar" aria-label="Mission setup" aria-valuemin="1" aria-valuemax="' + steps.length + '" aria-valuenow="' + (step + 1) + '"><span style="width:' + ((step + 1) / steps.length * 100) + '%"></span></div>';
  const missionQuestNames = mission.questIds.map(id => {
    const quest = workspace.quests.find(item => item.definition.id === id);
    return (quest?.definition.title || id) + (quest && quest.definition.title !== id ? " (" + id + ")" : "");
  });
  const floorReviews = mission.floors.map(item => renderMissionFloorReview(item, workspace, mission)).join("");
  const previewUnit = mission.boardPreviewUnitId
    ? catalog.units.flatMap(unit => unit.levels.map(level => ({ unit, level })))
      .find(item => item.level.id === mission.boardPreviewUnitId)
    : null;
  const boardPreviewSummary = !mission.boardPreviewUnitId
    ? "Selected faction hero"
    : previewUnit ? previewUnit.unit.name + " · Level " + previewUnit.level.level : mission.boardPreviewUnitId;
  const startingRunSummary = mission.settings.startingLives + " lives · " + mission.settings.startingSardines + " Sardines · " + (mission.settings.playerFactionId || "game default faction") + " · faction choice " + (mission.settings.factionSelectionEnabled ? "on" : "off") + " · battle shop " + (mission.settings.battleShopEnabled ? "on" : "off");
  const progressionSummary = (mission.settings.continueWithGeneratedFloors ? "continues with generated floors" : "ends after listed floors") + " · " + mission.settings.startingNodeCount + " initial nodes · " + mission.settings.questNodeCountPerRandomFloor + " Quest nodes · " + mission.settings.shopNodeCountPerRandomFloor + " Shops · +" + mission.settings.nodeGrowthPerFloor + " nodes per floor";
  const missionShopPoolSummary = mission.settings.shopPoolKinds.length ? mission.settings.shopPoolKinds.map(kind => MISSION_SHOP_KIND_LABELS.find(([value]) => value === kind)?.[1] ?? kind).join(", ") : "none";
  const reviewRows = [
    reviewField("Mission", mission.name || "Untitled mission"),
    reviewField("Setup", isSettingsOnly ? "Randomizer only" : "Authored mission"),
    reviewField("Floors", String(mission.floors.length)),
    reviewField("Board preview", boardPreviewSummary),
    reviewField("Mission settings", startingRunSummary),
    reviewField("Generated shop pools", missionShopPoolSummary),
    reviewField("Mission events", String(mission.events.length)),
    reviewField("Generated progression", progressionSummary)
  ].join("");
  const eventReview = '<section class="mission-event-review"><div class="mission-event-list-heading"><div><h2>Mission events</h2></div>' +
    (mission.events.length ? actionButton("mission-edit-events", "Edit events", "button button-outline") : actionButton("mission-add-event", "＋ Add event", "button button-outline")) + '</div>' +
    (mission.events.length ? reviewList("Configured events", mission.events.map(event => missionEventTriggerLabel(event) + " · " + missionEventSummary(event, mission, workspace))) : '<p class="mission-event-empty">Optional · change run data at mission milestones.</p>') + '</section>';
  const review = '<section class="mission-review"><div class="mission-review-heading"><h1>Review your mission</h1><p class="help-copy">' + (isSettingsOnly ? "Check the randomizer and run settings before exporting." : "Check the board and quest references before exporting.") + '</p></div>' +
    '<dl class="mission-review-summary">' + reviewRows + '</dl>' + (mission.description ? '<p class="mission-review-description">' + escapeHtml(mission.description) + '</p>' : '') +
    '<div class="mission-floor-reviews">' + floorReviews + '</div>' +
    (hasQuestContent ? reviewList("Mission quest pool", missionQuestNames) : "") +
    eventReview +
    '<div class="mission-review-validation">' + renderIssues(allIssues) + '</div>' +
    '<div class="guided-end-actions">' + '</div></section>';
  let screen = "";
  if (stepName === "Name") {
    screen = '<section class="mission-setup-step"><p class="mission-step-prompt help-copy">Name the mission so your team can find it.</p>' + guidedIdentity + '</section>';
  } else if (stepName === "Floors" || stepName === "Randomizer settings") {
    // One step for adding a floor: generation settings and/or the hand-placed map.
    screen = floorSetup + (floor?.mode !== "random" ? board : "");
    if (isSettingsOnly && mission.questIds.length === 0) {
      screen += '<details class="mission-optional-quest-content"><summary>Add optional authored quests</summary><p class="help-copy">Only needed if generated floors should include mission quests.</p>' + actionButton("create-mission-pool-quest", "＋ Create a quest", "text-button related-create") + '</details>';
    }
  } else if (stepName === "Node") {
    const map = floor && floor.mode !== "random" ? mapBoard : "";
    screen = selectedNode && floor
      ? '<div class="mission-node-layout">' + map +
        '<section class="mission-node-focus"><div class="mission-node-focus-heading"><div><h2>Floor ' + floor.number + ' · ' + escapeHtml(missionNodeDisplayLabel(selectedNode, floor, workspace)) + '</h2></div>' +
        actionButton("mission-back-to-map", "×", "icon-button mission-node-close", ' aria-label="Close node details" title="Close node details"') + '</div>' +
        nodeProperties + '<details class="mission-focused-connections"><summary>Connections · ' + selectedRoutes.length + '</summary>' + (routes ? '<ul>' + routes + '</ul>' : '<p class="help-copy">No routes connect to this node yet. Draw them from the map.</p>') + '</details></section></div>'
      : '<div class="mission-node-layout">' + map + '<section class="mission-node-focus-empty"><p class="help-copy">Choose a node on the map to edit its contents.</p></section></div>';
  } else if (stepName === "Quests") {
    screen = '<div class="mission-quest-step"><p class="mission-step-prompt help-copy">Choose the quests that can appear in this mission.</p><label class="mission-quest-filter"><span>Find a quest</span><input type="search" data-mission-quest-filter="mission" placeholder="Search by name"></label>' + poolDisclosure + '</div>';
  } else if (stepName === "Floor pools") {
    screen = '<div class="mission-floor-pool-step"><p class="mission-step-prompt help-copy">Choose whether ' + (floor ? 'Floor ' + floor.number : 'this floor') + ' uses every mission quest or a smaller pool.</p>' +
      (floorPoolDisclosure ? floorPoolDisclosure.replace('<details class="mission-floor-pool">', '<details class="mission-floor-pool" open>') : "") + '</div>';
  } else if (stepName === "Shop pools") {
    screen = '<section class="mission-settings-step mission-shop-pools-step"><p class="mission-step-prompt help-copy">Choose what generated map shops can offer.</p>' + missionShopSettings + '</section>';
  } else if (stepName === "Shop unlocks") {
    screen = '<section class="mission-settings-step mission-shop-unlocks-step"><p class="mission-step-prompt help-copy">Set the shop tier and offer pools available on each floor.</p>' + floorShopSettings + '</section>';
  } else if (stepName === "Mission settings") {
    screen = '<section class="mission-settings-step"><p class="mission-step-prompt help-copy">Choose the board character, starting resources, faction, and what happens after these boards.</p>' + settings + '</section>';
  } else if (stepName === "Events") {
    const selectedEventIndex = mission.events.findIndex(event => event.id === selectedMissionEventId);
    screen = selectedEventIndex >= 0
      ? renderMissionEventEditor(mission.events[selectedEventIndex], selectedEventIndex, mission, workspace, catalog, mode, true)
      : renderMissionEventsList(mission, workspace, catalog, mode, selectedMissionEventId);
  } else {
    screen = review;
  }
  return '<main class="workspace-main mission-editor guided-editor' + (guidedContextUnmuted ? ' guided-context-unmuted' : '') + (focusedNodeStep ? ' mission-node-focus-mode' : '') + ((stepName === "Shop pools" || stepName === "Shop unlocks") ? ' mission-shop-focus-mode' : '') + '">' + heading + (focusedNodeStep ? '' : progress) +
    '<section class="mission-guided-screen" aria-labelledby="mission-step-title"><div class="mission-guided-step-heading"><span>Step ' + (step + 1) + ' of ' + steps.length + ' · Mission</span><h1 id="mission-step-title">' + stepName + '</h1></div>' +
    screen + '</section>' +
    eventEditors +
    renderWorkflowFooter(steps, step, "Mission ready · export when you are ready", missionConfiguredSteps(mission, steps), focusedNodeStep) +
    '</main>';
}
