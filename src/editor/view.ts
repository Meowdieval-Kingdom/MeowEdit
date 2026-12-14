import type {
  DialogueRecord,
  ArmyCatalog,
  AdventureNodeKind,
  QuestRecord,
  UnitRoster,
  Workspace
} from "./model";
import { dialogueMomentName } from "./model";
import { getBridgeUserId } from "../bridge-context";
import type { ValidationIssue } from "./validation";
import {
  escapeHtml, actionButton, scratchMode, setGuidedFinalStepActive, selectedItem,
  humanizeIdentifier, helpToggleButton, type RelatedEditorReturnState
} from "./fields";
import type { ArmyCatalogKind } from "./army-catalog";
import { renderContextSidebar, CONTEXT_ICONS } from "./sidebar";

export { escapeHtml, toggleGuidedStepList, setGuidedStepListOpen, guidedStepForAdvancedSection, setGuidedContextUnmuted, setScratchMode } from "./fields";
export { setContextGroupFolded } from "./sidebar";
export type { RelatedEditorReturnState } from "./fields";
export { renderLivePreview, renderDialoguePreview } from "./dialogue-view";
export { missionGuidedSteps, missionConfiguredSteps } from "./mission-view";
export { renderArmyEntityPreview, renderArmyAbilityPreview } from "./army-view";
export { renderValidationSummary } from "./fields";
import { renderDialogueEditor } from "./dialogue-view";
import { renderQuestEditor } from "./quest-view";
import { renderArmyEditor } from "./army-view";
import { renderMissionEditor } from "./mission-view";

export type EditorMode = "guided" | "full";
export type ArmyAbilityFilters = Record<"spells" | "blessings" | "curses", "all" | "field">;
export type ArmyAbilityKind = "spells" | "blessings" | "curses";
export type ArmyAbilitySelections = Record<ArmyAbilityKind, string>;
const defaultArmyAbilityFilters: ArmyAbilityFilters = { spells: "all", blessings: "all", curses: "all" };
const defaultArmyAbilitySelections: ArmyAbilitySelections = { spells: "", blessings: "", curses: "" };


export interface MissionViewState {
  selectedFloorId: string | null;
  selectedNodeId: string | null;
  interactionMode: "select" | "add";
  nodeKind: AdventureNodeKind;
  addMenuOpen: boolean;
  pendingPlugFromId: string | null;
  selectedRouteId: string | null;
}




function renderDocList(workspace: Workspace, type: "dialogue" | "quest"): string {
  const items = type === "dialogue" ? workspace.dialogues : workspace.quests;
  if (items.length === 0) {
    return '<p class="sidebar-empty">No ' + (type === "dialogue" ? "dialogues" : "quests") + ' yet.</p>';
  }
  return items.map(item => {
    const dialogue = type === "dialogue" ? item as DialogueRecord : null;
    const quest = type === "quest" ? item as QuestRecord : null;
    const startNode = dialogue?.sequence.nodes.find(node => node.id === dialogue.sequence.startNodeId);
    const label = dialogue
      ? (startNode ? dialogueMomentName(dialogue.sequence, startNode) : humanizeIdentifier(dialogue.sequence.sequenceId))
      : quest!.definition.title || quest!.definition.id;
    const subtitle = dialogue
      ? (dialogue.sequence.nodes.length + " nodes")
      : (quest!.definition.objectiveKind === "Timer" ? "Timer project" : quest!.definition.objectiveKind);
    const active = workspace.selectedType === type && workspace.selectedKey === item.key;
    return '<div class="doc-item-row">' +
      '<button type="button" class="doc-item' + (active ? " is-active" : "") + '" data-action="select-item" data-type="' + type + '" data-key="' + escapeHtml(item.key) + '">' +
      '<span class="doc-item-text"><strong>' + escapeHtml(label || "Untitled") + '</strong><small>' + escapeHtml(subtitle) + '</small></span>' +
      '</button>' +
      '<button type="button" class="doc-item-remove" data-action="delete-item" data-type="' + type + '" data-key="' + escapeHtml(item.key) + '" aria-label="Remove ' + type + ': ' + escapeHtml(label || "Untitled") + '" title="Remove ' + escapeHtml(label || "Untitled") + '"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6 4.5v-1h4v1m-5.5 0 .6 8h5.8l.6-8M6.5 6.5v4.5m3-4.5v4.5"/></svg></button>' +
      '</div>';
  }).join("");
}





function renderContentPicker(workspace: Workspace): string {
  return '<dialog class="content-picker-dialog" id="content-picker-dialog"><header><div><h2>Open a draft</h2></div><button type="button" class="icon-button" data-action="close-content-picker" aria-label="Close draft picker">×</button></header>' +
    '<div class="content-picker-groups"><section><h3>Dialogues</h3>' + renderDocList(workspace, "dialogue") + '</section>' +
    '<section><h3>Quests</h3>' + renderDocList(workspace, "quest") + '</section>' +
    '<section><h3>Armies</h3>' + renderArmyDocList(workspace) + '</section>' +
    '<section><h3>Missions</h3>' + renderMissionDocList(workspace) + '</section></div></dialog>';
}

function renderMissionDocList(workspace: Workspace): string {
  if (workspace.missions.length === 0) return '<p class="sidebar-empty">No missions yet.</p>';
  return workspace.missions.map(mission => {
    const active = workspace.selectedType === "mission" && workspace.selectedKey === mission.key;
    const nodeCount = mission.floors.reduce((total, floor) => total + floor.nodes.length, 0);
    return '<div class="doc-item-row">' +
      '<button type="button" class="doc-item' + (active ? " is-active" : "") + '" data-action="select-item" data-type="mission" data-key="' + escapeHtml(mission.key) + '">' +
      '<span class="doc-item-text"><strong>' + escapeHtml(mission.name || mission.id || "Untitled mission") + '</strong><small>' + mission.floors.length + ' floors · ' + nodeCount + ' placed nodes</small></span>' +
      '</button>' +
      '<button type="button" class="doc-item-remove" data-action="delete-item" data-type="mission" data-key="' + escapeHtml(mission.key) + '" aria-label="Remove mission: ' + escapeHtml(mission.name || mission.id || "Untitled") + '" title="Remove mission">' + trashIcon() + '</button>' +
      '</div>';
  }).join("");
}

function renderArmyDocList(workspace: Workspace): string {
  if (workspace.armies.length === 0) return '<p class="sidebar-empty">No armies yet.</p>';
  return workspace.armies.map(army => {
    const active = workspace.selectedType === "army" && workspace.selectedKey === army.key;
    return '<div class="doc-item-row">' +
      '<button type="button" class="doc-item' + (active ? " is-active" : "") + '" data-action="select-item" data-type="army" data-key="' + escapeHtml(army.key) + '">' +
      '<span class="doc-item-text"><strong>' + escapeHtml(army.name || army.id || "Untitled army") + '</strong><small>' + army.units.length + ' units · ' + escapeHtml(army.id) + '</small></span>' +
      '</button>' +
      '<button type="button" class="doc-item-remove" data-action="delete-item" data-type="army" data-key="' + escapeHtml(army.key) + '" aria-label="Remove army: ' + escapeHtml(army.name || army.id || "Untitled") + '" title="Remove army">' + trashIcon() + '</button>' +
      '</div>';
  }).join("");
}

function trashIcon(): string {
  return '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 4.5h10M6 4.5v-1h4v1m-5.5 0 .6 8h5.8l.6-8M6.5 6.5v4.5m3-4.5v4.5"/></svg>';
}

























































export interface QuestLibraryEntry {
  setId: string;
  id: string;
  title: string;
}








export interface RenderAppOptions {
  step?: number;
  mode?: EditorMode;
  selectedArmyPlacementId?: string | null;
  missionViewState?: MissionViewState;
  relatedReturnState?: RelatedEditorReturnState;
  armyCatalogKind?: ArmyCatalogKind;
  helpVisible?: boolean;
  cellFocus?: { abilityId: string | null; region: "boon" | "bane" };
  abilityFilters?: ArmyAbilityFilters;
  abilityCategory?: ArmyAbilityKind;
  abilitySelections?: ArmyAbilitySelections;
  selectedMissionEventId?: string | null;
  publishAllowed?: boolean;
  questLibrary?: QuestLibraryEntry[];
  editorTabs?: Array<{ section: string; key: string; label: string }>;
  activeTabKey?: string;
  canSave?: boolean;
}

export function renderApp(
  workspace: Workspace,
  roster: UnitRoster,
  catalog: ArmyCatalog,
  allIssues: ValidationIssue[],
  options: RenderAppOptions = {}
): string {
  const {
    step: activeEditorStep = 0,
    mode: editorMode = "guided",
    selectedArmyPlacementId = null,
    missionViewState = { selectedFloorId: null, selectedNodeId: null, interactionMode: "select", nodeKind: "Battle", addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: null },
    relatedReturnState,
    armyCatalogKind = "units",
    helpVisible = false,
    cellFocus,
    abilityFilters = defaultArmyAbilityFilters,
    abilityCategory = "spells",
    abilitySelections = defaultArmyAbilitySelections,
    selectedMissionEventId = null,
    publishAllowed = true,
    questLibrary = [],
    editorTabs = [],
    activeTabKey = "",
    canSave = true
  } = options;
  setGuidedFinalStepActive(editorMode === "full");
  const item = selectedItem(workspace);
  const guidedCompact = editorMode === "guided" && item !== null;
  const hasErrors = allIssues.some(issue => issue.level === "error");
  const bridgeUserId = getBridgeUserId();
  const moreMenu = '<details class="topbar-menu"><summary class="button button-outline topbar-menu-summary" aria-haspopup="menu" aria-label="More actions">⋯ More</summary>' +
    '<div class="topbar-menu-panel" role="menu">' +
    actionButton("open-transfer", "Import / export JSON…", "menu-item") +
    (bridgeUserId && !scratchMode ? actionButton("exit-discard", "Discard set changes & exit…", "menu-item danger-text") : "") +
    (item ? helpToggleButton(helpVisible) : "") +
    (bridgeUserId ? actionButton("bridge-sign-out", "Sign out", "menu-item") : "") +
    "</div></details>";
  const publishDisabled = !publishAllowed;
  const toolbar = '<div class="topbar-actions">' +
    actionButton("toggle-context", "☰ Context", "text-button") +
    actionButton("open-content-picker", "Browse", "text-button", ' aria-haspopup="dialog"') +
    (relatedReturnState ? actionButton("return-to-parent", "← " + escapeHtml(relatedReturnState.label), "text-button return-to-parent", ' aria-label="Return to ' + escapeHtml(relatedReturnState.parent) + '" title="Return to ' + escapeHtml(relatedReturnState.parent) + '"') : "") +
    (bridgeUserId ? actionButton("open-content-editor", scratchMode ? "← Dashboard" : "← Set", "text-button open-content-editor", ' title="Back — local edits stay on this device; Save draft uploads them"') : "") +
    (bridgeUserId ? actionButton("save-package", scratchMode ? "Save locally" : "Save draft", "button button-outline",
      canSave ? "" : " disabled title=\"No changes to save yet\"") : "") +
    (scratchMode && bridgeUserId ? actionButton("assign-to-set", "Assign to set…", "button button-primary") : "") +
    (bridgeUserId && !scratchMode ? actionButton("publish-package", "Publish", "button button-primary",
      publishDisabled ? " disabled title=\"" + (hasErrors ? "Fix validation issues first" : "Publishing is not available for this set or role") + "\"" : ' title="Saves your draft to the cloud, then publishes it to players"') : "") +
    moreMenu +
    '</div>';
  let content: string;
  if (!item) {
    content = '<main class="workspace-main welcome-main">' +
      '<div class="welcome-hero"><h1>What are you making?</h1></div>' +
      '<div class="create-actions">' +
      '<button type="button" class="create-action" data-action="new-dialogue"><span class="create-action-mark">D</span><span><strong>Dialogue</strong></span><b aria-hidden="true">→</b></button>' +
      '<button type="button" class="create-action" data-action="new-quest"><span class="create-action-mark">Q</span><span><strong>Quest</strong></span><b aria-hidden="true">→</b></button>' +
      '<button type="button" class="create-action" data-action="new-army"><span class="create-action-mark">A</span><span><strong>Army</strong></span><b aria-hidden="true">→</b></button>' +
      '<button type="button" class="create-action" data-action="new-mission"><span class="create-action-mark">C</span><span><strong>Mission</strong></span><b aria-hidden="true">→</b></button>' +
      '</div>' +
      '</main>';
  } else if ("sequence" in item) {
    content = renderDialogueEditor(item, workspace, roster, activeEditorStep, editorMode, relatedReturnState, helpVisible);
  } else if ("definition" in item) {
    content = renderQuestEditor(item, workspace, roster, catalog, activeEditorStep, editorMode, helpVisible, relatedReturnState);
  } else if ("floors" in item) {
    content = renderMissionEditor(item, workspace, catalog, editorMode, missionViewState, activeEditorStep, helpVisible, relatedReturnState, selectedMissionEventId, questLibrary);
  } else {
    content = renderArmyEditor(item, catalog, roster, editorMode, selectedArmyPlacementId, activeEditorStep, armyCatalogKind, helpVisible, relatedReturnState, cellFocus, abilityFilters, abilityCategory, abilitySelections);
  }

  const tabStrip = editorTabs.length > 1
    ? '<div class="editor-tabs">' + editorTabs.map(tab =>
      '<button type="button" class="editor-tab' + (tab.key === activeTabKey ? " is-active" : "") +
      '" data-action="editor-switch-tab" data-section="' + escapeHtml(tab.section) + '" data-key="' + escapeHtml(tab.key) + '">' +
      '<span class="context-icon">' + (CONTEXT_ICONS[tab.section] ?? "◆") + '</span>' + escapeHtml(tab.label) + '</button>' +
      '<button type="button" class="editor-tab-close" data-action="editor-close-tab" data-key="' + escapeHtml(tab.key) +
      '" aria-label="Close ' + escapeHtml(tab.label) + '">×</button>').join("") + '</div>'
    : "";
  return '<div class="app-shell' + (guidedCompact ? ' guided-shell' : '') + (helpVisible ? ' help-visible' : '') + '">' +
    '<header class="topbar">' +
    '<div class="topbar-context"><span>' + (item && "sequence" in item ? "Dialogue" : item && "definition" in item ? "Quest" : item && "floors" in item ? "Mission" : item ? "Army" : "Start") + '</span>' +
    '<span class="save-indicator"><i></i><span id="save-status">All changes saved</span></span></div>' +
    toolbar +
    '</header>' +
    tabStrip +
    '<div class="app-layout">' +
    renderContextSidebar(workspace, editorTabs.map(tab => tab.key), activeTabKey) +
    '<div class="stage-wrap">' + content +
    '</div>' +
    '</div>' +
    '<div class="toast-region" id="toast-region" aria-live="polite"></div>' +
    '<dialog class="confirm-dialog transfer-dialog" id="transfer-dialog"><form method="dialog"><h2>Transfer content</h2>' +
    '<p class="section-note">Import or export this workspace as JSON or ZIP. Published sets are the normal way to move content between machines.</p>' +
    '<label class="field"><span class="field-label">Import JSON or ZIP</span><input id="transfer-file" type="file" accept=".json,.zip,application/json,application/zip"></label>' +
    '<div class="dialog-actions"><button value="cancel" class="button button-outline">Close</button>' +
    '<button type="button" class="button button-outline" data-action="export-active">Download JSON</button>' +
    '<button type="button" class="button button-primary" data-action="export-package">Export ZIP</button></div></form></dialog>' +
    renderContentPicker(workspace) +
    '<dialog class="confirm-dialog mission-event-dialog" id="mission-event-dialog"><form method="dialog"><h2>Mission event</h2><div id="mission-event-editor-host"></div><div class="dialog-actions"><button value="cancel" class="button button-outline">Close</button></div></form></dialog>' +
    '<dialog class="confirm-dialog" id="confirm-dialog"><form method="dialog"><h2>Remove this item?</h2><p>This only removes the local draft. Downloaded files are unchanged.</p><div class="dialog-actions"><button value="cancel" class="button button-outline">Keep it</button><button value="confirm" class="button button-danger" id="confirm-delete">Remove</button></div></form></dialog>' +
    (hasErrors ? '<div class="global-error-dot" title="Fix validation errors before treating this content as ready"></div>' : "") +
    '</div>';
}




