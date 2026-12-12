import { dialogueMomentName, type AdventureQuestDefinition, type ArmyCatalog, type QuestRecord, type UnitRoster, type Workspace } from "./model";
import { escapeHtml, inputField, checkboxField, textAreaField, localeExtraInput, selectField, toggleField, actionButton, emptyOption, sortedUnits, unitPicker, speakerNameField, speedControls, renderAdvancedSectionNav, renderWorkflowFooter, renderGuidedEditorHeader, renderIssues, humanizeIdentifier } from "./fields";
import { validateQuest, type ValidationIssue } from "./validation";
import type { EditorMode, RelatedEditorReturnState } from "./view";
import { FACE_MOODS, IDLE_ANIMATIONS } from "./performance";
import { setGuidedFinalStepActive } from "./fields";

export function renderEffects(
  effects: QuestRecord["extension"]["completionEffects"],
  path: string,
  actionData: string
): string {
  return effects.map((effect, index) =>
    '<div class="effect-row">' +
    '<span class="effect-index">' + String(index + 1).padStart(2, "0") + '</span>' +
    selectField("Effect", path + "." + index + ".kind", effect.kind, [
      ["play-event", "Play game event"],
      ["unlock-path", "Unlock node path"],
      ["unlock-shop-item", "Unlock shop item"]
    ], "", true) +
    inputField("Target ID", path + "." + index + ".targetId", effect.targetId, { placeholder: "game-content-id" }) +
    inputField("Author note", path + "." + index + ".label", effect.label, { placeholder: "What should happen?" }) +
    actionButton("remove-effect", "×", "icon-button danger", ' data-scope="' + actionData + '" data-index="' + index + '" aria-label="Remove effect"') +
    '</div>'
  ).join("");
}

export function dialogueLinkField(
  label: string,
  path: string,
  currentId: string,
  workspace: Workspace,
  slot: keyof QuestRecord["extension"]["dialogueLinks"]
): string {
  const options: Array<[string, string]> = [["", "Not linked"]];
  for (const dialogue of workspace.dialogues) {
    options.push([dialogue.sequence.sequenceId, dialogue.sequence.sequenceId]);
  }
  const linked = workspace.dialogues.find(dialogue => dialogue.sequence.sequenceId === currentId);
  return '<div class="dialogue-link-field">' +
    selectField(label, path, currentId, emptyOption(options, currentId), "Links an authored dialogue sequence to this quest moment.", true) +
    '<div class="related-editor-actions">' +
    actionButton("create-quest-dialogue", "＋ Create dialogue", "text-button related-create", ' data-slot="' + slot + '"') +
    (linked ? actionButton("open-quest-dialogue", "Edit linked dialogue", "text-button related-open", ' data-slot="' + slot + '" data-dialogue-id="' + escapeHtml(currentId) + '"') : "") +
    '</div></div>';
}

export function reviewField(label: string, value: unknown): string {
  return '<div class="review-field"><dt>' + escapeHtml(label) + '</dt><dd>' + escapeHtml(value === 0 ? "0" : value || "—") + '</dd></div>';
}

export function reviewList(label: string, values: string[]): string {
  return '<section class="review-list"><h4>' + escapeHtml(label) + '</h4>' +
    (values.length ? '<ul>' + values.map(value => '<li>' + escapeHtml(value) + '</li>').join("") + '</ul>' : '<p>None configured.</p>') +
    '</section>';
}

export function questObjectiveSummary(record: QuestRecord): string {
  const quest = record.definition;
  const floor = quest.targetFloorOffset === 0 ? "same floor" : "floor +" + quest.targetFloorOffset;
  if (record.extension.logicKind === "timer-project") {
    const timer = record.extension.timer;
    return "Pay " + timer.paymentAmount + " " + timer.paymentResource + " " + (timer.paymentCompletesImmediately ? "to finish immediately" : "to start the project") + ", or wait for " + timer.counterTarget + " " + (timer.counterLabel || "completed battles").toLowerCase() + ".";
  }
  switch (quest.objectiveKind) {
    case "Escort": return "Escort " + (quest.escortUnitId || "the selected unit") + " to " + (quest.targetNodeKind || "the target node") + " (" + floor + ").";
    case "Fetch": return record.extension.fetchItems.length
      ? record.extension.fetchItems.map(item => item.count + " × " + (item.displayName || item.id || "unnamed item")).join(", ")
      : "No fetch items configured.";
    case "Battle": return record.extension.battleTargets.length
      ? record.extension.battleTargets.map(target => (target.label || target.nodeKind || "Battle") + " (" + (target.nodeKind || "Battle") + ", floor +" + target.floorOffset + (target.armyId ? ", Army " + target.armyId : "") + ")").join("; ")
      : "No battle targets configured.";
    case "ClearFloor": return "Clear " + (quest.targetFloorOffset === 0 ? "the current floor" : "floor +" + quest.targetFloorOffset) + ".";
    case "KillCount": {
      const target = record.extension.killCount;
      if (!target) return "No kill-count target configured.";
      const kind = target.targetKind === "building-faction" ? "buildings of faction" : target.targetKind === "faction" ? "units of faction" : "units";
      return "Defeat " + target.count + " " + kind + (target.targetId ? " " + target.targetId : "") + ".";
    }
    default: return "Complete the " + quest.objectiveKind + " objective.";
  }
}

export function renderQuestReview(record: QuestRecord, workspace: Workspace, issues: ValidationIssue[]): string {
  const quest = record.definition;
  const timer = record.extension.logicKind === "timer-project";
  const objective = questObjectiveSummary(record);
  const dialogueSlots = [
    ["Offer", record.extension.dialogueLinks.offer], ["Progress", record.extension.dialogueLinks.active],
    ["Completion", record.extension.dialogueLinks.completion], ["Failure", record.extension.dialogueLinks.failure]
  ].filter((entry): entry is [string, string] => Boolean(entry[1])).map(([label, id]) => {
    const dialogue = workspace.dialogues.find(item => item.sequence.sequenceId === id);
    const startNode = dialogue?.sequence.nodes.find(node => node.id === dialogue.sequence.startNodeId);
    const displayName = dialogue && startNode ? dialogueMomentName(dialogue.sequence, startNode) : humanizeIdentifier(id);
    return label + ": " + displayName + (displayName === id ? "" : " (" + id + ")");
  });
  const effects = (timer ? record.extension.timer.completionEffects : record.extension.completionEffects)
    .map(effect => effect.label || effect.kind + (effect.targetId ? " · " + effect.targetId : ""));
  const distances = record.extension.minimumNodeDistances.map(rule => rule.fromNodeKind + " → " + rule.toNodeKind + ": at least " + rule.minimumHops + " map steps");
  return '<div class="review-layout">' +
    '<div class="review-block"><h3>' + escapeHtml(quest.title || "Untitled quest") + '</h3>' +
    '<dl class="review-fields">' +
    reviewField("Source", quest.sourceKind + (quest.sourceSlot >= 0 ? " · slot " + quest.sourceSlot : "")) +
    reviewField("Available", "Floor " + quest.firstFloor + (quest.repeatEveryFloors > 1 ? " · every " + quest.repeatEveryFloors + " floors" : "")) +
    reviewField("Objective", timer ? "Timer project" : quest.objectiveKind) +
    reviewField("Objective details", objective) +
    reviewField("Reward", quest.rewardAmount + " " + quest.rewardKind) +
    reviewField("Fallback text", quest.offerText || "No offer text") +
    '</dl>' +
    (quest.description ? '<p class="review-description">' + escapeHtml(quest.description) + '</p>' : '') +
    '</div>' +
    '<div class="review-block review-supporting-details">' + reviewList("Linked dialogues", dialogueSlots) + reviewList("Minimum map distances", distances) + reviewList("Completion effects", effects) + '</div>' +
    (timer ? '<p class="review-note help-copy">In game, the linked dialogue records the player’s pay-or-wait choice. Paying charges Sardines once; waiting counts the configured battle results until the project completes.</p>' : '') +
    '</div><div class="review-validation">' + renderIssues(issues) + '</div>';
}

export function renderFetchItems(record: QuestRecord, advanced: boolean): string {
  const items = record.extension.fetchItems;
  const rows = items.map((item, index) => '<div class="fetch-item-row">' +
    inputField("Item " + (index + 1), "extension.fetchItems." + index + ".displayName", item.displayName, { placeholder: "Sealed letter" }) +
    inputField("Quantity", "extension.fetchItems." + index + ".count", item.count, { type: "number", min: 1, max: 999 }) +
    (advanced ? inputField("Item ID", "extension.fetchItems." + index + ".id", item.id, { placeholder: "sealed-letter" }) : "") +
    actionButton("remove-fetch-item", "×", "icon-button", ' data-index="' + index + '" aria-label="Remove item" title="Remove item"') +
    '</div>').join("");
  return '<div class="fetch-items-editor">' +
    (rows || '<p class="section-note help-copy">Add the items the player must collect.</p>') +
    actionButton("add-fetch-item", "＋ Add item", "button button-small") +
    '</div>';
}

export function renderBattleTargets(record: QuestRecord, workspace: Workspace): string {
  const rows = record.extension.battleTargets.map((target, index) => '<section class="battle-target-row">' +
    '<header><div><span class="eyebrow">ENCOUNTER ' + String(index + 1).padStart(2, "0") + '</span><strong>' + escapeHtml(target.label || "Battle " + (index + 1)) + '</strong></div>' +
    actionButton("remove-battle-target", "×", "icon-button", ' data-index="' + index + '" aria-label="Remove battle target" title="Remove battle target"') + '</header>' +
    '<div class="form-grid two">' +
    inputField("Battle label", "extension.battleTargets." + index + ".label", target.label || "Battle " + (index + 1), { placeholder: "North gate battle" }) +
    selectField("Node type", "extension.battleTargets." + index + ".nodeKind", target.nodeKind, [["Battle", "Battle"], ["Boss", "Boss"]], "", index === 0) +
    inputField("Floor offset", "extension.battleTargets." + index + ".floorOffset", target.floorOffset, { type: "number", min: 0, max: 99, hint: "0 means this floor." }) +
    selectField("Army configuration", "extension.battleTargets." + index + ".armyId", target.armyId, [["", "Random encounter"], ...workspace.armies.map(army => [army.id, army.name + " · " + army.id] as [string, string])], "Choose a reusable army, or leave it random.", true) +
    '</div><div class="related-editor-actions">' +
    actionButton("create-quest-battle-army", "＋ Create army", "text-button related-create", ' data-target-id="' + escapeHtml(target.id) + '"') +
    (target.armyId ? actionButton("open-quest-battle-army", "Edit linked army", "text-button related-open", ' data-target-id="' + escapeHtml(target.id) + '" data-army-id="' + escapeHtml(target.armyId) + '"') : "") +
    '</div>' +
    '</section>').join("");
  return '<div class="battle-targets-editor">' +
    (rows || '<p class="section-note help-copy">Add a battle node for this objective.</p>') +
    actionButton("add-battle-target", "＋ Add battle", "button button-small") +
    '</div>';
}

export function killCountTargetOptions(record: QuestRecord, catalog: ArmyCatalog): Array<[string, string]> {
  const kind = record.extension.killCount?.targetKind ?? "unit";
  if (kind === "unit") {
    return catalog.units.map(unit => [unit.id, unit.name + " · " + unit.faction]);
  }
  return catalog.factions.map(faction => [faction.id, faction.name]);
}

export function renderKillCountObjective(record: QuestRecord, catalog: ArmyCatalog): string {
  const objective = record.extension.killCount ?? { targetKind: "unit" as const, targetId: "", count: 1 };
  const kindOptions: Array<[string, string]> = [
    ["unit", "Units of a specific type"], ["faction", "Units of a faction"], ["building-faction", "Buildings of a faction"]
  ];
  return '<div class="kill-count-editor">' +
    selectField("Count what?", "extension.killCount.targetKind", objective.targetKind, kindOptions, "", true) +
    selectField(objective.targetKind === "unit" ? "Enemy unit" : "Faction", "extension.killCount.targetId", objective.targetId, emptyOption(killCountTargetOptions(record, catalog), objective.targetId), "Uses the current game catalog.", true) +
    inputField(objective.targetKind === "building-faction" ? "Buildings to destroy" : "Units to defeat", "extension.killCount.count", objective.count, { type: "number", min: 1, max: 999 }) +
    '</div>';
}

export function renderMinimumDistances(record: QuestRecord, expanded = false): string {
  const nodeOptions: Array<[string, string]> = [
    ["QuestStart", "Quest start"], ["Battle", "Battle"], ["Boss", "Boss"], ["Reward", "Reward"], ["Shop", "Shop"], ["Custom", "Custom node"]
  ];
  const rules = record.extension.minimumNodeDistances.map((rule, index) => '<div class="minimum-distance-row">' +
    selectField("From", "extension.minimumNodeDistances." + index + ".fromNodeKind", rule.fromNodeKind, nodeOptions, "", true) +
    selectField("To", "extension.minimumNodeDistances." + index + ".toNodeKind", rule.toNodeKind, nodeOptions, "", true) +
    inputField("At least", "extension.minimumNodeDistances." + index + ".minimumHops", rule.minimumHops, { type: "number", min: 1, max: 99, hint: "Nodes between these points." }) +
    actionButton("remove-minimum-distance", "×", "icon-button", ' data-index="' + index + '" aria-label="Remove distance rule" title="Remove rule"') +
    '</div>').join("");
  return '<details class="advanced-rule-disclosure"' + (expanded ? " open" : "") + '><summary>' + (expanded ? "Minimum node spacing" : "Advanced · minimum node spacing") + '</summary><p class="help-copy">Set the shortest allowed distance along the quest route between node types.</p>' +
    (rules || '<p class="section-note">No minimum distances are required.</p>') +
    actionButton("add-minimum-distance", "＋ Add distance rule", "button button-small") + '</details>';
}

export function questMapNarratorField(quest: AdventureQuestDefinition, roster: UnitRoster): string {
  const current = quest.mapNarratorUnitId ?? "";
  const options: Array<[string, string]> = [
    ["", "Use dialogue speaker"], ["none", "No unit on node"]
  ];
  for (const unit of sortedUnits(roster)) options.push([unit.id, unit.displayName]);
  if (current && current !== "none" && !options.some(([value]) => value === current)) options.push([current, current]);
  return selectField("Node narrator unit (optional)", "definition.mapNarratorUnitId", current, options,
    "Empty uses the dialogue speaker; \"none\" shows no miniature on the quest node.", true);
}

export function renderGuidedQuestEditor(
  record: QuestRecord,
  workspace: Workspace,
  roster: UnitRoster,
  catalog: ArmyCatalog,
  activeStep: number,
  helpVisible: boolean,
  returnState?: RelatedEditorReturnState
): string {
  const quest = record.definition;
  const timerMode = record.extension.logicKind === "timer-project";
  const steps = ["Basics", "Objective", "Quest giver", "Offer", "In progress", "Reward", "Review"];
  const step = Math.max(0, Math.min(steps.length - 1, activeStep));
  setGuidedFinalStepActive(step === steps.length - 1);
  const issues = validateQuest(record, workspace, catalog);
  const targetOptions: Array<[string, string]> = [
    ["Battle", "Battle"], ["Reward", "Reward"], ["Boss", "Boss"], ["Shop", "Shop"], ["Quest", "Quest"], ["End", "End node"], ["Custom", "Custom event"]
  ];
  const objectiveOptions: Array<[string, string]> = [
    ["Escort", "Escort a unit"], ["Fetch", "Fetch items"], ["Battle", "Battle"], ["ClearFloor", "Clear the floor"], ["KillCount", "Defeat a number of enemies"], ["ReachNode", "Reach a node"]
  ];

  let screen = "";
  if (step === 0) {
    screen = '<div class="guided-intro help-copy"><p>Start with a title, a short log description, and how the player receives this quest.</p></div>' +
      '<div class="form-grid two guided-fields">' +
      inputField("Quest title", "definition.title", quest.title, { placeholder: "Repair the Broken Bridge" }) +
      selectField("Quest source", "definition.sourceKind", quest.sourceKind, [["QuestGiver", "Quest giver"], ["Letter", "Letter"], ["Item", "Item"]], "", true) +
      textAreaField("Quest log description", "definition.description", quest.description, "Shown while the player tracks the objective.", 3) +
      '</div>';
  } else if (step === 1) {
    if (timerMode) {
      screen = '<div class="guided-intro help-copy"><p>Choose the goal for this quest.</p></div>' +
        '<div class="guided-callout"><strong>Existing advanced objective</strong><p class="help-copy">Timer settings stay preserved. Edit them in Advanced.</p></div>';
    } else {
      const objectiveSpecific = quest.objectiveKind === "Escort"
        ? unitPicker("Unit to escort", "definition.escortUnitId", quest.escortUnitId, roster, "")
        : quest.objectiveKind === "Fetch"
          ? renderFetchItems(record, false)
          : quest.objectiveKind === "Battle"
            ? renderBattleTargets(record, workspace)
            : quest.objectiveKind === "KillCount"
              ? renderKillCountObjective(record, catalog)
              : '<div class="form-grid two">' +
            selectField("Target type", "definition.targetNodeKind", quest.targetNodeKind, emptyOption(targetOptions, quest.targetNodeKind), "", true) +
            inputField("Target floor offset", "definition.targetFloorOffset", quest.targetFloorOffset, { type: "number", min: 0, max: 99, hint: "0 means this floor." }) +
            '</div>';
      screen = '<div class="guided-intro help-copy"><p>Choose the goal. The form only asks for the details that goal needs.</p></div>' +
        selectField("Player objective", "definition.objectiveKind", quest.objectiveKind, objectiveOptions, "", true) +
        '<div class="guided-objective-details">' + objectiveSpecific + renderMinimumDistances(record) + '</div>';
    }
  } else if (step === 2) {
    screen = '<div class="guided-intro help-copy"><p>Choose who offers this quest. The name fills from the selected character and stays editable.</p></div>' +
      '<div class="form-grid two guided-fields">' +
      unitPicker("Dialogue speaker (optional)", "definition.speakerUnitId", quest.speakerUnitId, roster, "Used for authored dialogue portraits and as the default node narrator.") +
      speakerNameField("Speaker name", "definition.speakerName", quest.speakerName, quest.speakerUnitId, roster) +
      questMapNarratorField(quest, roster) +
      '</div><details class="performance-details"><summary>Speaker Parameters</summary>' +
      speedControls("definition.speakerSpeed", quest.speakerSpeed) +
      selectField("Face", "definition.speakerFace", quest.speakerFace ?? "",
        [["", "Inherit"], ...FACE_MOODS.map(mood => [mood, mood] as [string, string])], "", true) +
      selectField("Idle animation", "definition.speakerIdleAnim", quest.speakerIdleAnim ?? "",
        [["", "Inherit"], ...IDLE_ANIMATIONS.map(name => [name, name] as [string, string])], "", true) +
      inputField("Animation speed ×", "definition.speakerAnimSpeed", quest.speakerAnimSpeed ?? "",
        { type: "number", min: 0.1, max: 5, step: 0.1, placeholder: "1" }) +
      '<p class="field-hint help-copy">Applied to dialogue generated for this quest.</p>' +
      '</details>';
  } else if (step === 3) {
    screen = '<div class="guided-intro help-copy"><p>Write what the player hears when the quest is offered, or link an authored dialogue the quest giver speaks to start the quest.</p></div>' +
      '<div class="guided-fields guided-writing-field">' + textAreaField("Offer text", "definition.offerText", quest.offerText, "Shown when this quest is offered.", 5) + '</div>' +
      dialogueLinkField("Offer dialogue", "extension.dialogueLinks.offer", record.extension.dialogueLinks.offer, workspace, "offer");
  } else if (step === 4) {
    screen = '<div class="guided-intro help-copy"><p>Write the update the player sees while this quest is underway, or link the dialogue played at that point.</p></div>' +
      '<div class="guided-fields guided-writing-field">' + textAreaField("In-progress text", "definition.activeText", quest.activeText, "Shown while the quest is underway.", 5) + '</div>' +
      dialogueLinkField("Progress dialogue", "extension.dialogueLinks.active", record.extension.dialogueLinks.active, workspace, "active");
  } else if (step === 5) {
    screen = '<div class="guided-intro help-copy"><p>Choose what the player receives when the quest is complete.</p></div>' +
      '<div class="form-grid two guided-fields">' +
      selectField("Reward", "definition.rewardKind", quest.rewardKind, [["Sardines", "Sardines"], ["ExtraLife", "Extra life"], ["Blessing", "Blessing"]], "", true) +
      inputField("Amount", "definition.rewardAmount", quest.rewardAmount, { type: "number", min: 0, max: 9999 }) +
      '</div>';
  } else {
    screen = renderQuestReview(record, workspace, issues);
  }

  return '<main class="workspace-main guided-editor' + ([0, 2, 3, 4].includes(step) ? ' is-writing' : '') + '">' +
    renderGuidedEditorHeader("Quest", quest.title || "Untitled quest", returnState, helpVisible) +
    '<section class="guided-step-screen" aria-labelledby="workflow-screen-title">' +
    '<div class="guided-step-heading"><span>Step ' + (step + 1) + ' of ' + steps.length + '</span><h1 id="workflow-screen-title">' + steps[step] + '</h1></div>' +
    screen +
    '</section>' +
    (step === steps.length - 1
      ? '<div class="guided-end-actions quest-export-actions">' + '</div>'
      : "") +
    '<p class="guided-keyboard-hint help-copy">Enter continues · Shift+Enter adds a line break</p>' +
    renderWorkflowFooter(steps, step, "Ready to export", [
      !!quest.title.trim() || !!quest.description.trim(),
      !!quest.objectiveKind,
      !!quest.speakerUnitId || !!quest.speakerName.trim(),
      !!quest.offerText.trim() || !!record.extension.dialogueLinks.offer,
      !!quest.activeText.trim() || !!record.extension.dialogueLinks.active,
      quest.rewardAmount > 0 || !!quest.rewardKind,
      false
    ]) +
    '</main>';
}

export function renderQuestEditor(
  record: QuestRecord,
  workspace: Workspace,
  roster: UnitRoster,
  catalog: ArmyCatalog,
  activeStep: number,
  mode: EditorMode,
  helpVisible: boolean,
  returnState?: RelatedEditorReturnState
): string {
  if (mode === "guided") return renderGuidedQuestEditor(record, workspace, roster, catalog, activeStep, helpVisible, returnState);

  const quest = record.definition;
  const extension = record.extension;
  const timerMode = extension.logicKind === "timer-project";
  const steps = ["Details", "Objective", "Story", "Reward", "Dialogue", "Progress", "Effects", "Review"];
  const issues = validateQuest(record, workspace, catalog);
  const targetOptions: Array<[string, string]> = [
    ["Battle", "Battle"], ["Reward", "Reward"], ["Boss", "Boss"], ["Shop", "Shop"], ["Quest", "Quest"], ["End", "End node"], ["Custom", "Custom event"]
  ];
  const objectiveOptions: Array<[string, string]> = [
    ["Escort", "Escort a unit"], ["Fetch", "Fetch an item"], ["Battle", "Win a battle"],
    ["ClearFloor", "Clear the floor"], ["KillCount", "Defeat a number of enemies"], ["Timer", "Timer project"], ["ReachNode", "Reach a node"]
  ];
  const objectiveSpecific = quest.objectiveKind === "Escort"
    ? unitPicker("Unit to escort", "definition.escortUnitId", quest.escortUnitId, roster, "Uses a stable UnitCatalog ID.")
    : quest.objectiveKind === "Fetch"
      ? renderFetchItems(record, true)
      : quest.objectiveKind === "Battle"
        ? renderBattleTargets(record, workspace)
        : quest.objectiveKind === "KillCount"
          ? renderKillCountObjective(record, catalog)
          : '<div class="field-hint inline-hint help-copy">This objective targets a ' + escapeHtml(quest.targetNodeKind || "Battle") + ' node.</div>';
  const renderSection = (sectionStep: number): string => {
    let screen = "";
    if (sectionStep === 0) {
      screen = '<div class="form-block"><div class="section-heading"><div><h2>Give the quest an identity</h2></div></div>' +
      '<div class="form-grid two">' +
      inputField("Quest ID (system managed)", "definition.id", quest.id, { readOnly: true, hint: "Generated automatically; cannot be changed." }) +
      inputField("Quest title", "definition.title", quest.title, { placeholder: "A clear, short title" }) +
      localeExtraInput(record.locales, "definition.title") +
      checkboxField("Hidden from player list", "hidden", record.hidden === true, "Published but omitted from quest selection.") +
      textAreaField("Quest Log description", "definition.description", quest.description, "Shown while the player tracks the objective.", 3) +
      localeExtraInput(record.locales, "definition.description") +
      '</div></div><div class="form-block"><div class="section-heading"><div><h2>Where and when it appears</h2></div></div>' +
      '<div class="form-grid three">' +
      selectField("Quest source", "definition.sourceKind", quest.sourceKind, [["QuestGiver", "Quest giver"], ["Letter", "Letter"], ["Item", "Item"]], "", true) +
      selectField("Source slot", "definition.sourceSlot", quest.sourceSlot, [["-1", "Either slot"], ["0", "Slot 0"], ["1", "Slot 1"]], "Use Either unless the content needs a fixed map slot.", true) +
      inputField("First available floor", "definition.firstFloor", quest.firstFloor, { type: "number", min: 1, max: 99 }) +
      inputField("Repeat every floors", "definition.repeatEveryFloors", quest.repeatEveryFloors, { type: "number", min: 1, max: 99 }) +
      inputField("Priority", "definition.priority", quest.priority, { type: "number", min: 0, max: 999 }) +
      '</div></div>';
    } else if (sectionStep === 1) {
      screen = '<div class="form-block"><div class="section-heading"><div><h2>What should the player do?</h2></div></div>' +
      '<div class="form-grid two">' +
      selectField("Objective type", "definition.objectiveKind", quest.objectiveKind, objectiveOptions, "", true) +
      (quest.objectiveKind === "Timer"
        ? '<div class="field-hint inline-hint help-copy">A timer project lets the player choose an outcome, then tracks progress across battles.</div>'
        : objectiveSpecific) +
      (quest.objectiveKind !== "Timer" && quest.objectiveKind !== "Battle" && quest.objectiveKind !== "KillCount"
        ? selectField("Target node", "definition.targetNodeKind", quest.targetNodeKind, emptyOption(targetOptions, quest.targetNodeKind), "", true) +
          inputField("Target floor offset", "definition.targetFloorOffset", quest.targetFloorOffset, { type: "number", min: 0, max: 99, hint: "0 means this floor." })
        : "") +
      '</div>' + renderMinimumDistances(record, true) + '</div>';
    } else if (sectionStep === 2) {
      screen = '<div class="form-block"><div class="section-heading"><div><h2>Write the player-facing text</h2><p class="help-copy">Authored dialogues can replace these fallback fields.</p></div></div>' +
      '<div class="form-grid two">' +
      unitPicker("Dialogue speaker (optional)", "definition.speakerUnitId", quest.speakerUnitId, roster, "Used for authored dialogue portraits and as the default node narrator.") +
      inputField("Speaker name", "definition.speakerName", quest.speakerName, { placeholder: "Village Elder" }) +
      questMapNarratorField(quest, roster) +
      textAreaField("Offer text", "definition.offerText", quest.offerText, "Shown when this quest is offered.", 3) +
      textAreaField("Active text", "definition.activeText", quest.activeText, "Shown while the quest is underway.", 3) +
      '<label class="mission-check"><input type="checkbox" data-bind="definition.autoAccept"' + (quest.autoAccept ? " checked" : "") + '><span>Auto-accept after the offer dialogue (no accept/decline choice)</span></label>' +
      (!quest.autoAccept ? inputField("Accept label", "definition.acceptLabel", quest.acceptLabel) +
        inputField("Decline label", "definition.declineLabel", quest.declineLabel) : "") +
      '</div></div>';
    } else if (sectionStep === 3) {
      screen = '<div class="form-block"><div class="section-heading"><div><h2>Choose the quest reward</h2></div></div>' +
      '<div class="form-grid three">' +
      selectField("Reward type", "definition.rewardKind", quest.rewardKind, [["Sardines", "Sardines"], ["ExtraLife", "Extra life"], ["Blessing", "Blessing"]], "", true) +
      inputField("Amount", "definition.rewardAmount", quest.rewardAmount, { type: "number", min: 0, max: 9999 }) +
      inputField("Reward content ID", "definition.rewardContentId", quest.rewardContentId, { placeholder: "Optional blessing ID" }) +
      '</div></div>';
    } else if (sectionStep === 4) {
      screen = '<div class="form-block"><div class="section-heading"><div><h2>Connect authored sequences</h2><p class="help-copy">Linked sequences play at the matching quest moment — the offer sequence is the dialogue the quest giver speaks to start the quest.</p></div></div>' +
      '<div class="form-grid two">' +
      dialogueLinkField("Offer", "extension.dialogueLinks.offer", extension.dialogueLinks.offer, workspace, "offer") +
      dialogueLinkField("Progress", "extension.dialogueLinks.active", extension.dialogueLinks.active, workspace, "active") +
      dialogueLinkField("Completion", "extension.dialogueLinks.completion", extension.dialogueLinks.completion, workspace, "completion") +
      dialogueLinkField("Failure", "extension.dialogueLinks.failure", extension.dialogueLinks.failure, workspace, "failure") +
      '</div></div>';
    } else if (sectionStep === 5) {
      screen = timerMode
      ? '<div class="form-block"><div class="section-heading"><div><h2>Set its progress rule</h2><p class="help-copy">Choose the decision outcomes and progress event that complete this project.</p></div></div>' +
        '<div class="form-grid two">' +
        inputField("Decision ID", "extension.timer.decisionId", extension.timer.decisionId, { placeholder: "project-decision", hint: "Matches the named result set by the offer dialogue." }) +
        inputField("Counter ID", "extension.timer.counterId", extension.timer.counterId, { placeholder: "completed-battles" }) +
        inputField("Pay outcome ID", "extension.timer.payOutcomeId", extension.timer.payOutcomeId, { placeholder: "pay-now" }) +
        inputField("Wait outcome ID", "extension.timer.waitOutcomeId", extension.timer.waitOutcomeId, { placeholder: "wait" }) +
        inputField("Progress label", "extension.timer.counterLabel", extension.timer.counterLabel, { placeholder: "Completed battles" }) +
        inputField("Battles to wait", "extension.timer.counterTarget", extension.timer.counterTarget, { type: "number", min: 1, max: 100 }) +
        selectField("Progress trigger", "extension.timer.countEvent", extension.timer.countEvent, [["any-battle-completed", "Any completed battle"], ["battle-won", "Battle victory only"]], "", true) +
        inputField("Payment resource", "extension.timer.paymentResource", extension.timer.paymentResource, { placeholder: "Sardines" }) +
        inputField("Payment amount", "extension.timer.paymentAmount", extension.timer.paymentAmount, { type: "number", min: 0, max: 9999 }) +
        '</div>' +
        toggleField("Payment finishes the project now", "extension.timer.paymentCompletesImmediately", extension.timer.paymentCompletesImmediately, "The game should disable this choice when the player cannot afford it.") +
        '</div>'
      : '<div class="form-block"><div class="section-heading"><div><h2>Handled by the objective</h2></div></div>' +
        '<p class="section-note help-copy">This quest uses the existing ' + escapeHtml(quest.objectiveKind) + ' objective. No additional counter or decision is configured.</p></div>';
    } else if (sectionStep === 6) {
      const effects = timerMode ? extension.timer.completionEffects : extension.completionEffects;
      const path = timerMode ? "extension.timer.completionEffects" : "extension.completionEffects";
      const scope = timerMode ? "timer" : "standard";
      screen = '<div class="form-block"><div class="section-heading"><div><h2>What changes when it is done?</h2><p class="help-copy">Use a route ID or shop item ID from this mission. Event IDs are recorded on the run for game systems to consume.</p></div>' +
      actionButton("add-effect", "＋ Add effect", "button button-small", ' data-scope="' + scope + '"') + '</div>' +
      (effects.length ? renderEffects(effects, path, scope) : '<div class="soft-empty">No additional effects. The normal quest reward still applies.</div>') +
      '</div>';
    } else {
      screen = renderQuestReview(record, workspace, issues);
    }
    return screen;
  };

  const sectionIds = ["details", "objective", "story", "reward", "dialogues", "progress", "effects", "review"];
  const sections = steps.map((label, index) => ({ id: "quest-" + sectionIds[index], label }));
  const advancedSections = steps.map((label, index) =>
    '<section class="advanced-editor-section" id="quest-' + sectionIds[index] + '" aria-label="' + escapeHtml(label) + '">' +
    renderSection(index) + '</section>'
  ).join("");

  return '<main class="workspace-main">' +
    '<div class="workspace-heading">' +
    '<div><h1>' + escapeHtml(quest.title || quest.id || "Untitled quest") + '</h1><p class="help-copy">Edit the complete quest in one view, or switch to Guided flow for focused authoring.</p></div>' +
    '<div class="heading-status ' + (issues.some(issue => issue.level === "error") ? "has-errors" : "is-ready") + '">' + actionButton("open-guided-editor", "✦ Guided flow", "button button-mode-guided") + (issues.some(issue => issue.level === "error") ? '<span></span>Needs attention' : "") + '</div>' +
    '</div>' +
    renderAdvancedSectionNav(sections) +
    '<div class="advanced-editor-content quest-advanced-content">' + advancedSections + '</div>' +
    '</main>';
}
