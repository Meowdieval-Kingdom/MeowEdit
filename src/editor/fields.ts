import { SPEED_PRESETS, IDLE_ANIMATIONS, ONE_SHOT_ANIMATIONS, FACE_MOODS } from "./performance";
import dialogueVfxCatalog from "./dialogue-vfx-catalog.json";
import { VOICE_EVENTS } from "../content/registries";
import type { ArmyCatalog, DialogueRecord, DialogueSpeaker, QuestRecord, ArmyRecord, MissionRecord, UnitRoster, Workspace } from "./model";
import type { ValidationIssue } from "./validation";

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function inputField(
  label: string,
  path: string,
  value: unknown,
  options: { type?: string; hint?: string; min?: number; max?: number; step?: number; placeholder?: string; rerender?: boolean; readOnly?: boolean } = {}
): string {
  const type = options.type ?? "text";
  const numericAttrs = type === "number"
    ? ' min="' + (options.min ?? 0) + '"' +
      (options.max === undefined ? "" : ' max="' + options.max + '"') +
      ' step="' + (options.step ?? 1) + '"'
    : "";
  return '<label class="field">' +
    '<span class="field-label">' + escapeHtml(label) + '</span>' +
    '<input type="' + type + '" data-bind="' + escapeHtml(path) + '"' +
    (options.readOnly ? ' readonly' : '') +
    numericAttrs +
    (options.rerender ? ' data-rerender="true"' : "") +
    (options.placeholder ? ' placeholder="' + escapeHtml(options.placeholder) + '"' : "") +
    ' value="' + escapeHtml(value) + '">' +
    (options.hint ? '<span class="field-hint help-copy">' + escapeHtml(options.hint) + '</span>' : "") +
    '</label>';
}

export function checkboxField(label: string, path: string, checked: boolean, hint = ""): string {
  return '<label class="field field-checkbox">' +
    '<span class="field-label">' + escapeHtml(label) + '</span>' +
    '<input type="checkbox" data-bind="' + escapeHtml(path) + '"' + (checked ? ' checked' : '') + '>' +
    (hint ? '<span class="field-hint help-copy">' + escapeHtml(hint) + '</span>' : "") +
    '</label>';
}

export function textAreaField(label: string, path: string, value: unknown, hint = "", rows = 3): string {
  return '<label class="field">' +
    '<span class="field-label">' + escapeHtml(label) + '</span>' +
    '<textarea rows="' + rows + '" data-bind="' + escapeHtml(path) + '">' + escapeHtml(value) + '</textarea>' +
    (hint ? '<span class="field-hint help-copy">' + escapeHtml(hint) + '</span>' : "") +
    '</label>';
}

/** Secondary locale editor (Advanced only): edits the preserved `de` variant of one field. */
export function localeExtraInput(locales: Record<string, Record<string, string>> | undefined, fieldPath: string): string {
  return '<details class="locale-extra"><summary>German (de)</summary>' +
    inputField("Deutsch (de)", "locales.de." + fieldPath, locales?.[fieldPath]?.de ?? "", { placeholder: "Optional German text" }) +
    "</details>";
}

export function selectField(
  label: string,
  path: string,
  value: string | number,
  options: Array<[string, string]>,
  hint = "",
  rerender = false,
  optionalNumber = false
): string {
  const optionMarkup = options.map(([optionValue, optionLabel]) =>
    '<option value="' + escapeHtml(optionValue) + '"' +
    (String(value) === optionValue ? " selected" : "") +
    '>' + escapeHtml(optionLabel) + '</option>'
  ).join("");
  return '<label class="field">' +
    '<span class="field-label">' + escapeHtml(label) + '</span>' +
    '<select data-bind="' + escapeHtml(path) + '"' +
    (typeof value === "number" ? ' data-number="true"' : "") +
    (optionalNumber ? ' data-optional-number="true"' : "") +
    (rerender ? ' data-rerender="true"' : "") + '>' + optionMarkup + '</select>' +
    (hint ? '<span class="field-hint help-copy">' + escapeHtml(hint) + '</span>' : "") +
    '</label>';
}

export function pickerField(id: string, label: string, value: string | number, options: Array<[string, string, string?]>): string {
  const optionMarkup = options.map(([optionValue, optionLabel, title]) =>
    '<option value="' + escapeHtml(optionValue) + '"' + (String(value) === optionValue ? " selected" : "") +
    (title ? ' title="' + escapeHtml(title) + '"' : "") + '>' + escapeHtml(optionLabel) + '</option>'
  ).join("");
  return '<label class="field"><span class="field-label">' + escapeHtml(label) + '</span><select id="' + escapeHtml(id) + '">' + optionMarkup + '</select></label>';
}

export function toggleField(label: string, path: string, value: boolean, hint = ""): string {
  return '<label class="toggle-field">' +
    '<span><strong>' + escapeHtml(label) + '</strong>' +
    (hint ? '<small class="help-copy">' + escapeHtml(hint) + '</small>' : "") +
    '</span>' +
    '<input type="checkbox" data-bind="' + escapeHtml(path) + '"' + (value ? " checked" : "") + '>' +
    '<span class="toggle-track" aria-hidden="true"></span>' +
    '</label>';
}

export function actionButton(action: string, label: string, className = "button button-quiet", extra = ""): string {
  return '<button type="button" class="' + className + '" data-action="' + action + '"' + extra + '>' + label + '</button>';
}

export function emptyOption(options: Array<[string, string]>, value: string): Array<[string, string]> {
  return value && !options.some(([candidate]) => candidate === value)
    ? [[value, value + " (not in roster)"], ...options]
    : options;
}

export function sortedUnits(roster: UnitRoster): UnitRoster["units"] {
  return [...roster.units].sort((a, b) =>
    a.displayName.localeCompare(b.displayName)
    || ((a.level ?? 1) - (b.level ?? 1))
    || a.faction.localeCompare(b.faction)
    || a.id.localeCompare(b.id));
}

export function sortedBlessings(catalog: ArmyCatalog): ArmyCatalog["blessings"] {
  return [...catalog.blessings].sort((a, b) =>
    a.name.localeCompare(b.name) || ((a.level ?? 1) - (b.level ?? 1)) || a.id.localeCompare(b.id));
}

export function blessingOptionLabel(item: ArmyCatalog["blessings"][number]): string {
  return item.name + " · Level " + (item.level ?? 1);
}

export function unitOptions(roster: UnitRoster): Array<[string, string]> {
  return sortedUnits(roster).map(unit => [
    unit.id,
    unit.displayName + (unit.level ? " · Level " + unit.level : "") + " · " + unit.faction
  ]);
}

export function unitPicker(label: string, path: string, value: string, roster: UnitRoster, hint = ""): string {
  const options: Array<[string, string]> = [["", "Narration · no character"], ...unitOptions(roster)];
  return selectField(label, path, value, emptyOption(options, value), hint, true);
}

export function speakerNameField(
  label: string,
  path: string,
  value: string,
  unitId: string,
  roster: UnitRoster,
  lockedToRosterName = false
): string {
  const unit = roster.units.find(candidate => candidate.id === unitId);
  if (!lockedToRosterName || !unit) {
    return inputField(label, path, value, {
      placeholder: "Name shown in dialogue",
      hint: unit ? "Filled from the selected character; edit it if the dialogue uses another name." : "Choose a character to fill this name automatically."
    });
  }
  return '<label class="field"><span class="field-label">' + escapeHtml(label) + '</span>' +
    '<output class="field-output">' + escapeHtml(unit.displayName) + '</output>' +
    '<span class="field-hint help-copy">Filled from the selected character.</span></label>';
}


export function speedControls(prefix: string, speed?: { preset?: string; charactersPerSecond?: number }): string {
  return '<div class="form-grid two performance-speed">' +
    selectField("Speed", prefix + ".preset", speed?.preset ?? "",
      [["", "Inherit"], ...SPEED_PRESETS.map(preset => [preset.name, preset.name + " · " + Math.round(34 * preset.multiplier) + " cps"] as [string, string])],
      "", true) +
    inputField("Characters / second", prefix + ".charactersPerSecond", speed?.charactersPerSecond ?? "",
      { type: "number", min: 1, max: 200, placeholder: "Override" }) +
    '</div>';
}

export function voiceControls(prefix: string, value: { voiceEvent?: string; defaultVoiceEvent?: string; voicePitch?: number; defaultVoicePitch?: number }, narrator = false): string {
  const eventKey = narrator ? "defaultVoiceEvent" : "voiceEvent";
  const pitchKey = narrator ? "defaultVoicePitch" : "voicePitch";
  const event = narrator ? value.defaultVoiceEvent : value.voiceEvent;
  const pitch = narrator ? value.defaultVoicePitch : value.voicePitch;
  return '<div class="form-grid two performance-voice">' +
    selectField("Voice event", prefix + "." + eventKey, event ?? "",
      [["", "Inherit unit default"], ...VOICE_EVENTS.map(name => [name, name] as [string, string])], "", true) +
    inputField("Voice pitch ×", prefix + "." + pitchKey, pitch && pitch > 0 ? pitch : "",
      { type: "number", min: 0.1, max: 5, step: 0.05, placeholder: "Inherit", hint: "Leave empty to inherit." }) +
    '</div>';
}

export function performanceControls(
  prefix: string,
  value: { speed?: { preset?: string; charactersPerSecond?: number }; face?: string; anim?: string; idleAnim?: string; animLoop?: boolean; animSpeed?: number; voiceEvent?: string; voicePitch?: number; vfx?: string; vfxLoop?: boolean },
  options: { speed?: boolean; face?: boolean; anim?: boolean; idle?: boolean }
): string {
  return (options.speed ? speedControls(prefix + ".speed", value.speed) : "") +
    (options.face ? selectField("Face", prefix + ".face", value.face ?? "",
      [["", "Inherit"], ...FACE_MOODS.map(mood => [mood, mood] as [string, string])], "", true) : "") +
    (options.anim ? selectField("One-shot animation", prefix + ".anim", value.anim ?? "",
      [["", "None"], ...ONE_SHOT_ANIMATIONS.map(name => [name, name] as [string, string])], "", true) : "") +
    (options.idle ? selectField("Idle animation", prefix + ".idleAnim", value.idleAnim ?? "",
      [["", "Inherit"], ...IDLE_ANIMATIONS.map(name => [name, name] as [string, string])], "", true) : "") +
    (options.anim ? checkboxField("Loop animation until idle", prefix + ".animLoop", value.animLoop === true) : "") +
    inputField("Animation speed ×", prefix + ".animSpeed", value.animSpeed ?? "",
      { type: "number", min: 0.1, max: 5, step: 0.1, placeholder: "1" }) +
    voiceControls(prefix, value) +
    selectField("Portrait VFX", prefix + ".vfx", value.vfx ?? "",
      [["", "None"], ...dialogueVfxCatalog.vfx.map(name => [name, name] as [string, string])], "", true) +
    checkboxField("Loop VFX until none", prefix + ".vfxLoop", value.vfxLoop === true);
}

export function narratorDefaultsControls(prefix: string, speaker: DialogueSpeaker): string {
  return speedControls(prefix + ".defaultSpeed", speaker.defaultSpeed) +
    selectField("Face", prefix + ".defaultFace", speaker.defaultFace ?? "",
      [["", "Inherit"], ...FACE_MOODS.map(mood => [mood, mood] as [string, string])], "", true) +
    selectField("Idle animation", prefix + ".defaultIdleAnim", speaker.defaultIdleAnim ?? "",
      [["", "Inherit"], ...IDLE_ANIMATIONS.map(name => [name, name] as [string, string])], "", true) +
    inputField("Animation speed ×", prefix + ".defaultAnimSpeed", speaker.defaultAnimSpeed ?? "",
      { type: "number", min: 0.1, max: 5, step: 0.1, placeholder: "1" }) +
    voiceControls(prefix, speaker, true);
}


export function renderAdvancedSectionNav(sections: Array<{ id: string; label: string }>): string {
  return '<nav class="advanced-section-nav" aria-label="Jump to editor section">' +
    sections.map(section => '<button type="button" data-action="jump-section" data-section="' +
      escapeHtml(section.id) + '">' + escapeHtml(section.label) + '</button>').join("") +
    '</nav>';
}

export let guidedStepListOpen = false;

/** The step list is a toggle; Back/Next stay visible on every guided screen. */
export function toggleGuidedStepList(): void { guidedStepListOpen = !guidedStepListOpen; }
export function setGuidedStepListOpen(open: boolean): void { guidedStepListOpen = open; }

/** Maps the advanced section currently in view to the matching guided step. */
export function guidedStepForAdvancedSection(section: string, steps: string[]): number {
  const candidates: Record<string, string[]> = {
    "mission-basics": ["Name"], "mission-floors": ["Floors", "Randomizer settings"],
    "mission-map": ["Node"], "mission-events": ["Events"], "mission-shops": ["Shop pools", "Shop unlocks"],
    "mission-starting-run": ["Mission settings"], "mission-progression": ["Mission settings", "Review"],
    "dialogue-sequence": ["Speaker"], "dialogue-moment": ["Speaker"], "dialogue-speakers": ["Speaker"],
    "dialogue-lines": ["Lines"], "dialogue-choices": ["Choices"], "dialogue-preview": ["Preview"],
    "quest-basics": ["Basics"], "quest-objective": ["Objective"], "quest-giver": ["Quest giver"],
    "quest-offer": ["Offer"], "quest-progress": ["In progress"], "quest-reward": ["Reward"],
    "army-basics": ["Name"], "army-units": ["Choose units"], "army-grid": ["Arrange grid"],
    "army-spells": ["Army spells"], "army-blessings": ["Blessings"], "army-curses": ["Curses"]
  };
  for (const name of candidates[section] ?? []) {
    const index = steps.indexOf(name);
    if (index >= 0) return index;
  }
  return 0;
}

export function humanizeIdentifier(value: string): string {
  return value.replace(/[-_]+/g, " ").replace(/\b\w/g, character => character.toUpperCase());
}

export function renderWorkflowFooter(
  steps: string[],
  activeStep: number,
  completeCopy = "Review complete · ready to export",
  configured: boolean[] = [],
  focusMode = false
): string {
  const back = focusMode || activeStep === 0 ? ""
    : actionButton("editor-back", "← Back", "button button-outline");
  const next = focusMode
    ? actionButton("mission-back-to-map", "← Back to map", "button button-primary")
    : activeStep < steps.length - 1
      ? actionButton("editor-next", "Next · " + escapeHtml(steps[activeStep + 1]) + " →", "button button-primary")
      : '<span class="workflow-complete">' + escapeHtml(completeCopy) + '</span>';
  const list = guidedStepListOpen
    ? '<div class="guided-step-list" role="list">' + steps.map((name, index) =>
      '<button type="button" role="listitem" class="guided-step-item' + (index === activeStep ? ' is-active' : '') +
      '" data-action="editor-goto-step" data-step="' + index + '">' +
      '<span class="guided-step-index">' + String(index + 1).padStart(2, "0") + '</span>' +
      '<span class="guided-step-name">' + escapeHtml(name) + '</span>' +
      (configured[index] ? '<span class="guided-step-done" title="Configured">✓</span>' : '') +
      '</button>').join("") + '</div>'
    : "";
  return '<footer class="workflow-footer' + (focusMode ? ' is-focus' : '') + '">' +
    '<div class="workflow-step-nav">' + back +
    '<button type="button" class="workflow-step-toggle" data-action="toggle-step-list" aria-expanded="' +
    String(guidedStepListOpen) + '">Step ' + (activeStep + 1) + ' of ' + steps.length + ' · ' +
    escapeHtml(steps[activeStep]) + ' <span aria-hidden="true">' + (guidedStepListOpen ? "▴" : "▾") + '</span></button>' +
    next + '</div>' + list + '</footer>';
}

export function helpToggleButton(helpVisible: boolean): string {
  return actionButton("toggle-help", helpVisible ? "Hide help" : "Help", "text-button help-toggle",
    ' aria-pressed="' + String(helpVisible) + '" aria-label="' + (helpVisible ? "Hide help text" : "Show help text") + '" title="' + (helpVisible ? "Hide help text" : "Show help text") + '"');
}

export function renderGuidedEditorHeader(context: string, title = "", returnState?: RelatedEditorReturnState, helpVisible = false): string {
  return '<header class="guided-editor-header"><span class="guided-focus-brand">' +
    escapeHtml(context) + '</span>' +
    (title ? '<span class="guided-header-title">' + escapeHtml(title) + '</span>' : "") +
    '<span class="guided-header-actions">' +
    (returnState ? actionButton("return-to-parent", "← " + escapeHtml(returnState.label), "button button-return", ' aria-label="Return to ' + escapeHtml(returnState.parent) + '" title="Return to ' + escapeHtml(returnState.parent) + '"') : "") +
    helpToggleButton(helpVisible) +
    actionButton("open-full-editor", "Advanced editor", "button button-mode-secondary") +
    '</span>' +
    '</header>';
}

export function renderIssues(issues: ValidationIssue[]): string {
  const errors = issues.filter(issue => issue.level === "error").length;
  const warnings = issues.filter(issue => issue.level === "warning").length;
  return '<section class="validation-card" aria-live="polite">' +
    '<div class="validation-top"><div><h2>Validation</h2></div>' +
    '<div class="validation-counts">' + (errors ? '<span class="count count-error">' + errors + ' errors</span>' : '<span class="count count-ok">Ready</span>') +
    (warnings ? '<span class="count count-warning">' + warnings + (warnings === 1 ? ' note' : ' notes') + '</span>' : "") +
    '</div></div>' +
    (issues.length
      ? '<ul class="issue-list">' + issues.map(issue => {
        const gotoButton = issue.target !== undefined || issue.section
          ? '<button type="button" class="text-button issue-goto" data-action="validation-goto"' +
            ' data-goto-target="' + escapeHtml(issue.target ?? "") + '"' +
            (issue.section ? ' data-goto-section="' + escapeHtml(issue.section) + '" data-goto-key="' + escapeHtml(issue.key ?? "") + '"' : "") +
            ' aria-label="Go to the field for: ' + escapeHtml(issue.message) + '">Go to</button>'
          : "";
        return '<li class="issue-' + issue.level + '"><span></span><span class="issue-message">' + escapeHtml(issue.message) + "</span>" + gotoButton + "</li>";
      }).join("") + '</ul>'
      : "") +
    '</section>';
}

export function renderValidationSummary(issues: ValidationIssue[]): string {
  return renderIssues(issues);
}

export let scratchMode = false;
export let guidedContextUnmuted = false;
export let guidedFinalStepActive = true;

export function setScratchMode(value: boolean): void { scratchMode = value; }
export function setGuidedContextUnmuted(value: boolean): void { guidedContextUnmuted = value; }
export function setGuidedFinalStepActive(value: boolean): void { guidedFinalStepActive = value; }

export interface RelatedEditorReturnState {
  parent: "Mission" | "Quest";
  label: string;
}

export function selectedItem(workspace: Workspace): DialogueRecord | QuestRecord | ArmyRecord | MissionRecord | null {
  if (!workspace.selectedType || !workspace.selectedKey) return null;
  if (workspace.selectedType === "dialogue") return workspace.dialogues.find(item => item.key === workspace.selectedKey) ?? null;
  if (workspace.selectedType === "quest") return workspace.quests.find(item => item.key === workspace.selectedKey) ?? null;
  if (workspace.selectedType === "army") return workspace.armies.find(item => item.key === workspace.selectedKey) ?? null;
  return workspace.missions.find(item => item.key === workspace.selectedKey) ?? null;
}
