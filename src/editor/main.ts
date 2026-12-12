import "../styles.css";
import "./integration.css";
import type Drawflow from "drawflow";
import {
  createKey,
  dialogueActionsForNode,
  dialogueMomentName,
  slugBase,
  uniqueId,
  type ArmyCatalog,
  type ArmyRecord,
  type MissionRecord,
  type MissionFloor,
  type AdventureNodeKind as MissionNodeKind,
  type CompletionEffect,
  type DialogueRecord,
  type QuestRecord,
  type UnitRoster,
  type Workspace
} from "./model";
import { createSeedWorkspace } from "./seed";
import { validateWorkspace } from "./validation";
import { mountDialogueGraph } from "./dialogue-graph";
import { addArmyUnit as addArmyUnitToArmy, addArmyUnitSpell, armyPlacementAtCell, canApplyArmyMoves, moveArmyUnit, replaceArmyUnit } from "./army-domain";
import type { EditorContext } from "./editor-context";
import { onArmyAction } from "./army-actions";
import { onDialogueAction } from "./dialogue-actions";
import { onMissionAction } from "./mission-actions";
import { onQuestAction } from "./quest-actions";
import { bindField } from "./field-binding";
import { addDialogue, addQuest, addArmy, addMission, addMissionFloor, addNode, addSpeaker } from "./record-factories";
import {
  relatedReturnContexts, missionRelatedContext, missionEventArmyContext, questRelatedContext,
  questDialogueContext, openRelatedRecord, returnToRelatedParent
} from "./related-return";
import { armyGridSize, canPlaceArmyLevel, firstAvailableArmyCell, resolveArmyLevel, type ArmyCatalogKind } from "./army-catalog";
import { addMissionNode, connectMissionNodes, createMissionEvent, moveMissionNode } from "./mission-domain";
import { defaultEditorSession, loadEditorSession, saveEditorSession } from "./editor-session";
import { includeArmyUnitsInRoster } from "./roster";
import { getBridgeActions, getBridgeUserId } from "../bridge-context";
import type { ContentSetDocument, GameCapabilities } from "../content/types";
import { workspaceToDraft } from "./convert";
import { hasUnsyncedWorkspace, loadScratchWorkspace, loadWorkspace, markWorkspaceDirty, saveScratchWorkspace, saveWorkspace as persistWorkspace } from "./workspace-store";
import {
  activeDialogueJson, activeArmyJson, activeMissionJson, activeQuestJson,
  decodeZipText, parseImportedJson, suggestedFilename, MAX_IMPORT_FILE_BYTES
} from "./export";
import { createStoredZip, readStoredZip } from "./zip";
import { packContentSet } from "../content/packer";
import { emptyContentSet } from "../content/factory";
import { normalizeArmy, normalizeMission, normalizeQuest } from "./import-normalizers";
import { escapeHtml, guidedStepForAdvancedSection, missionGuidedSteps, renderApp, renderLivePreview, renderValidationSummary, renderArmyEntityPreview, renderArmyAbilityPreview, setContextGroupFolded, setScratchMode, setGuidedContextUnmuted, toggleGuidedStepList, type ArmyAbilityFilters, type ArmyAbilityKind, type ArmyAbilitySelections, type EditorMode, type QuestLibraryEntry } from "./view";
import { SCRATCH_WORKSPACE } from "./workspace-store";

const initialEditorSession = (() => {
  try { return loadEditorSession(localStorage); }
  catch { return defaultEditorSession(); }
})();
const ROSTER_FALLBACK: UnitRoster = {
  schemaVersion: 1,
  rosterVersion: "fallback",
  source: "Roster file could not be loaded.",
  units: []
};

const root = document.querySelector<HTMLDivElement>("#app");
if (!root) throw new Error("MeowEdit app root is missing.");

export interface EditorMountOptions {
  /** Undefined for the unassigned scratch workspace. */
  setId?: string;
  draft?: ContentSetDocument;
  capabilities: GameCapabilities;
  selected?: { section: string; index: number };
  forceMode?: "guided" | "full";
  /** Restores a browser-history entry without mounting a fresh editor. */
  initialStep?: number;
  initialMode?: "guided" | "full";
  onNavigation?(navigation: { step: number; mode: "guided" | "full" }): void;
  onSave(): Promise<string>;
  onDraftChange(): void;
  onBack(): void;
  onPublish?(): Promise<string>;
  canPublishEditor?(): boolean;
  onAssign?(): void;
  onRecordChange?(section: string, key: string, label: string): void;
  onRecordEdited?(section: string, key: string): void;
  onDiscardRecord?(section: string, key: string): void;
  /** Reset the whole set to the API-published state and leave the editor. */
  onExitDiscard?(): void;
  tabs?: Array<{ section: string; key: string; label: string; step?: number; mode?: "guided" | "full" }>;
  activeTabKey?: string;
  onSwitchTab?(section: string, key: string, step?: number, mode?: "guided" | "full"): void;
  onCloseTab?(key: string): void;
  onTabState?(step: number, mode: "guided" | "full"): void;
}

let mountOptions: EditorMountOptions | null = null;
let mountGeneration = 0;
let guidedContextUnlocked = false;
let lastFocusSignature = "";
let lastNotifiedStep = -1;
let lastNotifiedMode: "guided" | "full" | null = null;
let lastReportedRecord = "";
let lastPreviewNodeId: string | null = null;
let focusedAdvancedSection = "";
let advancedScrollBound = false;
const isScratch = () => !mountOptions?.setId;

/**
 * Repairs stale catalog IDs (for example an old "Cats/Fighter/1" reference)
 * by matching unit name and level in the current game catalog.
 */
export function reconcileCatalogIds(workspaceToRepair: typeof workspace, catalog: ArmyCatalog): number {
  const levels = [...catalog.units, ...catalog.buildings].flatMap(entity =>
    entity.levels.map(level => ({ id: level.id, faction: entity.factionId, name: level.name || entity.name })));
  const known = new Set(levels.map(level => level.id));
  const resolve = (id: string): string => {
    if (!id || known.has(id)) return id;
    const parts = id.split("/");
    if (parts.length !== 3) return id;
    const [, name, level] = parts;
    const candidates = levels.filter(item => {
      const itemParts = item.id.split("/");
      return itemParts[1] === name && itemParts[2] === level;
    });
    if (!candidates.length) return id;
    return (candidates.find(item => item.faction === parts[0]) ?? candidates[0]).id;
  };
  let changed = 0;
  const repair = (value: string): string => {
    const next = resolve(value);
    if (next !== value) changed += 1;
    return next;
  };
  for (const army of workspaceToRepair.armies)
    for (const unit of army.units) unit.unitId = repair(unit.unitId);
  for (const mission of workspaceToRepair.missions)
    mission.boardPreviewUnitId = repair(mission.boardPreviewUnitId ?? "");
  return changed;
}

/** Replays a guided step / mode from browser history without remounting the editor. */
export function setEditorNavigation(step: number, mode: "guided" | "full"): void {
  activeEditorStep = Math.max(0, step);
  editorMode = mode;
  render();
}

/** Applies the clicked record to a restored workspace, which keeps its own saved selection. */
function applyMountSelection(options: EditorMountOptions): void {
  const selected = options.selected;
  if (!selected) return;
  const types: Record<string, Workspace["selectedType"]> = {
    dialogues: "dialogue", quests: "quest", armies: "army", missions: "mission"
  };
  const type = types[selected.section];
  if (!type) return;
  const collection = workspace[selected.section as "dialogues" | "quests" | "armies" | "missions"] as unknown as Array<Record<string, unknown>>;
  const item = collection[selected.index];
  if (!item) return;
  workspace.selectedType = type;
  workspace.selectedKey = String(item.key ?? item.id ?? (item.sequence as { sequenceId?: string } | undefined)?.sequenceId ?? "");
  workspace.activeNodeId = type === "dialogue"
    ? String((item.sequence as { nodes?: Array<{ id: string }> } | undefined)?.nodes?.[0]?.id ?? "") || null
    : null;
  selectedMissionFloorId = type === "mission"
    ? String((item.floors as Array<{ id: string }> | undefined)?.[0]?.id ?? "") || null
    : null;
  selectedMissionNodeId = null;
}

/** Mounts the editor on its native, per-set workspace. */
export function mountEditor(options: EditorMountOptions): void {
  const generation = ++mountGeneration;
  mountOptions = options;
  // Entering the editor from the dashboard or a set is a fresh navigation. Restore
  // that destination's saved preferences, but never resume a stale guided step.
  const session = loadEditorSession(localStorage, options.setId);
  editorMode = options.initialMode ?? options.forceMode ?? session.editorMode;
  helpVisible = session.helpVisible;
  sidebarCollapsed = session.sidebarCollapsed;
  // On small screens the context is an overlay; start with it closed.
  contextCollapsed = typeof window !== "undefined" && window.innerWidth <= 760;
  armyCatalogKind = session.armyCatalogKind;
  activeEditorStep = options.initialStep ?? 0;
  lastNotifiedStep = -1;
  lastNotifiedMode = null;
  lastReportedRecord = "";
  armyAbilityFilters = { spells: "all", blessings: "all", curses: "all" };
  armyAbilitySelections = { spells: "", blessings: "", curses: "" };
  selectedArmyPlacementId = null;
  selectedMissionFloorId = null;
  selectedMissionNodeId = null;
  selectedMissionEventId = null;
  selectedArmyBattlefieldEffectId = null;
  selectedArmyCellRegion = "boon";
  missionInteractionMode = "select";
  missionNodeKindDraft = "Battle";
  missionAddMenuOpen = false;
  pendingMissionPlugFromId = null;
  selectedMissionRouteId = null;
  armyAbilityCategory = "spells";
  guidedFocusAfterPath = null;
  guidedFocusExactPath = null;
  deleteCandidate = null;
  armyDragDraft = null;
  suppressArmyClick = false;
  lastPreviewNodeId = null;
  focusedAdvancedSection = "";
  relatedReturnContexts.clear();
  guidedContextUnlocked = false;
  lastFocusSignature = "";
  workspace = options.setId && options.draft
    ? loadWorkspace(options.setId, options.draft, options.capabilities, options.selected)
    : loadScratchWorkspace();
  applyMountSelection(options);
  if (!advancedScrollBound) {
    advancedScrollBound = true;
    window.addEventListener("scroll", () => {
      if (editorMode !== "full" || !root) return;
      let current = "";
      root.querySelectorAll<HTMLElement>(".advanced-editor-content [id], .workspace-main [id]").forEach(section => {
        if (section.getBoundingClientRect().top <= 160) current = section.id;
      });
      if (current) focusedAdvancedSection = current;
    }, { passive: true });
  }
  if (!persistFlushBound) {
    persistFlushBound = true;
    window.addEventListener("beforeunload", () => flushPendingPersist());
  }
  void Promise.all([loadRoster(), loadArmyCatalog()]).then(([loadedRoster, loadedCatalog]) => {
    if (generation !== mountGeneration) return;
    armyCatalog = loadedCatalog;
    roster = includeArmyUnitsInRoster(loadedRoster, loadedCatalog);
    const repaired = reconcileCatalogIds(workspace, loadedCatalog);
    if (repaired > 0) {
      if (options.setId) persistWorkspace(options.setId, workspace); else saveScratchWorkspace(workspace);
      showToast("Updated " + repaired + " outdated catalog reference" + (repaired === 1 ? "" : "s") + ".");
    }
    reportRecord();
    render();
  });
}

function reportRecord(): void {
  if (!mountOptions?.onRecordChange || !workspace.selectedType || !workspace.selectedKey) return;
  const singular = workspace.selectedType;
  const section = ({ dialogue: "dialogues", quest: "quests", army: "armies", mission: "missions" } as const)[singular];
  const key = workspace.selectedKey;
  const reportId = singular + "|" + key;
  if (reportId === lastReportedRecord) return;
  const collection = workspace[section] as unknown as Array<Record<string, unknown>>;
  const item = collection.find(record => record.key === key);
  if (!item) return;
  lastReportedRecord = reportId;
  const label = singular === "dialogue"
    ? String((item.sequence as { nodes?: Array<{ headline?: string }>; sequenceId?: string } | undefined)?.nodes?.[0]?.headline
      ?? (item.sequence as { sequenceId?: string } | undefined)?.sequenceId ?? key)
    : singular === "quest"
      ? String((item.definition as { title?: string } | undefined)?.title ?? key)
      : String((item.name as string | undefined) ?? key);
  mountOptions.onRecordChange(section, key, label);
}

let workspace = createSeedWorkspace();
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistFlushBound = false;
let roster = ROSTER_FALLBACK;
let armyCatalog: ArmyCatalog = {
  schemaVersion: 1,
  gridSizes: [{ minFloor: 1, width: 3, height: 3 }, { minFloor: 3, width: 4, height: 4 }, { minFloor: 5, width: 5, height: 5 }],
  units: [], buildings: [], factions: [], spells: [], blessings: [], curses: []
};
let activeEditorStep = initialEditorSession.activeEditorStep;
let editorMode: EditorMode = initialEditorSession.editorMode;
let helpVisible = initialEditorSession.helpVisible;
let sidebarCollapsed = initialEditorSession.sidebarCollapsed;
let contextCollapsed = false;
let guidedFocusAfterPath: string | null = null;
let guidedFocusExactPath: string | null = null;
let renderVersion = 0;
let activeDialogueGraph: Drawflow | null = null;
let deleteCandidate: { type: "dialogue" | "quest" | "army" | "mission"; key: string } | null = null;
let selectedArmyPlacementId: string | null = initialEditorSession.selectedArmyPlacementId;
let selectedArmyBattlefieldEffectId: string | null = null;
let selectedArmyCellRegion: "boon" | "bane" = "boon";
let armyAbilityFilters: ArmyAbilityFilters = { spells: "all", blessings: "all", curses: "all" };
let armyAbilityCategory: ArmyAbilityKind = "spells";
let armyAbilitySelections: ArmyAbilitySelections = { spells: "", blessings: "", curses: "" };
let armyCatalogKind: ArmyCatalogKind = initialEditorSession.armyCatalogKind;
let armyDragDraft: { placementId: string; startX: number; startY: number; pointerId: number; dragging: boolean } | null = null;
let suppressArmyClick = false;
let selectedMissionFloorId: string | null = initialEditorSession.selectedMissionFloorId;
let selectedMissionNodeId: string | null = initialEditorSession.selectedMissionNodeId;
let selectedMissionEventId: string | null = null;
let missionInteractionMode: "select" | "add" = "select";
let missionNodeKindDraft: MissionNodeKind = "Battle";
let missionAddMenuOpen = false;
let pendingMissionPlugFromId: string | null = null;
let missionPlugDownX = 0;
let missionPlugDownY = 0;
let selectedMissionRouteId: string | null = null;

relatedReturnContexts.restore(initialEditorSession.relatedReturnContexts);

let toastTimer: number | undefined;

async function loadRoster(): Promise<UnitRoster> {
  try {
    const response = await fetch("./unit-roster.json", { cache: "no-cache" });
    if (!response.ok) return ROSTER_FALLBACK;
    const parsed = await response.json() as UnitRoster;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.units)) return ROSTER_FALLBACK;
    return parsed;
  } catch {
    return ROSTER_FALLBACK;
  }
}

async function loadArmyCatalog(): Promise<ArmyCatalog> {
  try {
    const response = await fetch("./army-catalog.json", { cache: "no-cache" });
    if (!response.ok) return armyCatalog;
    const parsed = await response.json() as ArmyCatalog;
    if (parsed.schemaVersion !== 1 || !Array.isArray(parsed.units) || !Array.isArray(parsed.spells)
      || !Array.isArray(parsed.blessings) || !Array.isArray(parsed.gridSizes)
      || !Array.isArray(parsed.buildings) || !Array.isArray(parsed.factions) || parsed.gridSizes.length === 0)
      return armyCatalog;
    if (!Array.isArray(parsed.curses)) parsed.curses = [];
    return parsed;
  } catch {
    return armyCatalog;
  }
}

function saveWorkspace(): void {
  if (!mountOptions) return;
  if (mountOptions.setId) {
    if (!persistWorkspace(mountOptions.setId, workspace))
      showToast("Local storage is full; your workspace could not be cached locally.", "warning");
    markWorkspaceDirty(mountOptions.setId);
  } else saveScratchWorkspace(workspace);
  persistEditorSession();
  const status = document.querySelector<HTMLElement>("#save-status");
  if (status) status.textContent = "Saved locally · not published";
}

/** The structured conversion: at the cloud boundary and for live publish-gate revalidation. */
function syncDraftNow(): void {
  if (!mountOptions?.setId || !mountOptions.draft) return;
  workspaceToDraft(mountOptions.draft, workspace, mountOptions.capabilities);
  mountOptions.onDraftChange();
}

/** Flushes a debounced persist (workspace save + draft sync) immediately, if one is pending. */
function flushPendingPersist(): void {
  if (!persistTimer) return;
  clearTimeout(persistTimer);
  persistTimer = null;
  saveWorkspace();
  syncDraftNow();
}

function syncDraft(): void {
  const hadPending = persistTimer !== null;
  flushPendingPersist();
  if (!hadPending) syncDraftNow();
}

/** Debounces the per-keystroke persist (full workspace save + draft conversion). */
function schedulePersist(): void {
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    saveWorkspace();
    syncDraftNow();
  }, 200);
}

function persistEditorSession(): void {
  try {
    saveEditorSession(localStorage, {
      activeEditorStep,
      editorMode,
      helpVisible,
      sidebarCollapsed,
      selectedArmyPlacementId,
      armyCatalogKind,
      selectedMissionFloorId,
      selectedMissionNodeId,
      relatedReturnContexts: relatedReturnContexts.snapshot()
    }, mountOptions?.setId);
  } catch {
    // Workspace persistence already reports storage failures; losing only navigation state is safe.
  }
}

/** Quests authored in the author's other sets, available to copy into this mission. */
function questLibrary(): QuestLibraryEntry[] {
  const entries: QuestLibraryEntry[] = [];
  let records: Record<string, { draft?: ContentSetDocument }> = {};
  try {
    records = JSON.parse(localStorage.getItem("meowedit.v2.sets." + (getBridgeUserId() ?? "local")) ?? "{}");
  } catch { return entries; }
  const current = mountOptions?.setId ?? SCRATCH_WORKSPACE;
  for (const [setId, record] of Object.entries(records)) {
    if (setId === current || !record?.draft) continue;
    for (const quest of record.draft.quests ?? []) {
      const id = typeof quest.id === "string" ? quest.id : "";
      if (!id) continue;
      const title = (quest as { title?: { default?: string } }).title;
      entries.push({ setId, id, title: title?.default ?? id });
    }
  }
  return entries;
}

function render(): void {
  if (mountOptions?.onNavigation && (activeEditorStep !== lastNotifiedStep || editorMode !== lastNotifiedMode)) {
    lastNotifiedStep = activeEditorStep;
    lastNotifiedMode = editorMode;
    mountOptions.onNavigation({ step: activeEditorStep, mode: editorMode });
    mountOptions.onTabState?.(activeEditorStep, editorMode);
  }
  const mission = currentMission();
  if (mission) {
    if (!mission.floors.some(item => item.id === selectedMissionFloorId)) selectedMissionFloorId = mission.floors[0]?.id ?? null;
    const floor = currentMissionFloor(mission);
    if (selectedMissionNodeId && !floor?.nodes.some(node => node.id === selectedMissionNodeId)) selectedMissionNodeId = null;
    if (selectedMissionNodeId === null && floor?.nodes.length) selectedMissionNodeId = floor.nodes[0].id;
  }
  if (selectedArmyPlacementId && !currentArmy()?.units.some(unit => unit.id === selectedArmyPlacementId)) selectedArmyPlacementId = null;
  if (selectedArmyBattlefieldEffectId && !currentArmy()?.blessingIds.some(id => id === selectedArmyBattlefieldEffectId)) selectedArmyBattlefieldEffectId = null;
  if (lastPreviewNodeId !== workspace.activeNodeId) {
    lastPreviewNodeId = workspace.activeNodeId;
    workspace.previewLineIndex = 0;
  }
  persistEditorSession();
  reportRecord();
  const focusAfterPath = guidedFocusAfterPath;
  const focusExactPath = guidedFocusExactPath;
  guidedFocusAfterPath = null;
  guidedFocusExactPath = null;
  const currentRenderVersion = ++renderVersion;
  linkedContextKey = null;
  linkedMapKey = null;
  (activeDialogueGraph as unknown as { clear?: () => void } | null)?.clear?.();
  activeDialogueGraph = null;
  // Preserve folded sections and an open event dialog across this re-render,
  // so changing a dropdown inside them does not collapse/close them.
  const openDetailKeys = new Set<string>();
  {
    const counts = new Map<string, number>();
    root!.querySelectorAll<HTMLDetailsElement>("details").forEach(detail => {
      const summary = detail.querySelector(":scope > summary")?.textContent?.trim() ?? "";
      const occurrence = counts.get(summary) ?? 0;
      counts.set(summary, occurrence + 1);
      if (detail.open && detail.id) openDetailKeys.add("id:" + detail.id);
      else if (detail.open) openDetailKeys.add("summary:" + summary + "#" + occurrence);
    });
  }
  const openEventDialogId = document.querySelector<HTMLDialogElement>("#mission-event-dialog")?.open
    ? document.querySelector<HTMLElement>("#mission-event-editor-host [data-mission-event]")?.getAttribute("data-mission-event") ?? null
    : null;
  const issues = validateWorkspace(workspace, armyCatalog);
  const returnContext = relatedReturnContexts.current();
  setScratchMode(isScratch());
  const focusSignature = editorMode + "|" + activeEditorStep + "|" + (workspace.selectedKey ?? "") + "|" + renderVersion;
  if (focusSignature !== lastFocusSignature) {
    lastFocusSignature = focusSignature;
    guidedContextUnlocked = false;
    setGuidedContextUnmuted(false);
  } else setGuidedContextUnmuted(guidedContextUnlocked);
  root!.innerHTML = renderApp(workspace, roster, armyCatalog, issues, {
    step: activeEditorStep,
    mode: editorMode,
    selectedArmyPlacementId,
    missionViewState: {
      selectedFloorId: selectedMissionFloorId,
      selectedNodeId: selectedMissionNodeId,
      interactionMode: missionInteractionMode,
      nodeKind: missionNodeKindDraft,
      addMenuOpen: missionAddMenuOpen,
      pendingPlugFromId: pendingMissionPlugFromId,
      selectedRouteId: selectedMissionRouteId
    },
    relatedReturnState: returnContext ? {
      parent: returnContext.parentType === "mission" ? "Mission" : "Quest",
      label: returnContext.returnLabel
    } : undefined,
    armyCatalogKind,
    helpVisible,
    cellFocus: { abilityId: selectedArmyBattlefieldEffectId, region: selectedArmyCellRegion },
    abilityFilters: armyAbilityFilters,
    abilityCategory: armyAbilityCategory,
    abilitySelections: armyAbilitySelections,
    selectedMissionEventId,
    publishAllowed: (mountOptions?.canPublishEditor?.() ?? true) && !isScratch(),
    questLibrary: questLibrary(),
    editorTabs: mountOptions?.tabs ?? [],
    activeTabKey: mountOptions?.activeTabKey ?? "",
    canSave: isScratch() || hasUnsyncedWorkspace(mountOptions?.setId ?? "")
  });
  const appLayout = root!.querySelector<HTMLElement>(".app-layout");
  appLayout?.classList.toggle("context-collapsed", contextCollapsed);
  appLayout?.classList.toggle("is-sidebar-collapsed", sidebarCollapsed);
  appLayout?.classList.toggle("is-sidebar-open", root!.querySelector<HTMLElement>(".sidebar")?.classList.contains("is-open") ?? false);
  const sidebarToggle = root!.querySelector<HTMLButtonElement>(".sidebar-collapse-button");
  if (sidebarToggle) {
    sidebarToggle.setAttribute("aria-expanded", String(!sidebarCollapsed));
    sidebarToggle.setAttribute("aria-label", sidebarCollapsed ? "Show sidebar" : "Collapse sidebar");
    sidebarToggle.title = sidebarCollapsed ? "Show sidebar" : "Collapse sidebar";
    sidebarToggle.textContent = sidebarCollapsed ? "›" : "‹";
  }
  const graphHost = root!.querySelector<HTMLElement>("[data-dialogue-node-graph]");
  const dialogue = currentDialogue();
  activeDialogueGraph = graphHost && dialogue
    ? mountDialogueGraph(graphHost, dialogue, workspace.activeNodeId ?? dialogue.sequence.startNodeId, {
      onRouteChange: (_nodeId, _routeIndex, _targetNodeId, redraw) => {
        saveWorkspace();
        if (redraw) window.setTimeout(render, 0);
        else refreshDerivedView();
      },
      onNodeMoved: () => { if (currentRenderVersion === renderVersion) saveWorkspace(); }
    })
    : null;
  document.querySelector<HTMLDialogElement>("#confirm-dialog")?.addEventListener("close", handleDeleteDialogClose);
  document.querySelector<HTMLDialogElement>("#transfer-dialog")?.addEventListener("close", () => {
    const picker = document.querySelector<HTMLInputElement>("#transfer-file");
    if (picker) picker.value = "";
  });
  if (openDetailKeys.size) {
    const counts = new Map<string, number>();
    root!.querySelectorAll<HTMLDetailsElement>("details").forEach(detail => {
      const summary = detail.querySelector(":scope > summary")?.textContent?.trim() ?? "";
      const occurrence = counts.get(summary) ?? 0;
      counts.set(summary, occurrence + 1);
      if (openDetailKeys.has("id:" + detail.id) || openDetailKeys.has("summary:" + summary + "#" + occurrence)) detail.open = true;
    });
  }
  if (openEventDialogId) openMissionEventDialog(openEventDialogId);
  if (editorMode === "guided") {
    window.requestAnimationFrame(() => {
      if (currentRenderVersion !== renderVersion || editorMode !== "guided") return;
      focusGuidedEditor(focusAfterPath, focusExactPath);
    });
  }
}

function guidedFields(): HTMLElement[] {
  return Array.from(root!.querySelectorAll<HTMLElement>(
    ".guided-editor input:not([type=hidden]), .guided-editor select, .guided-editor textarea"
  )).filter(field => field.getClientRects().length > 0 && !field.closest("details:not([open])"));
}

function focusGuidedEditor(afterPath: string | null = null, exactPath: string | null = null): void {
  const fields = guidedFields();
  let target: HTMLElement | undefined;
  if (exactPath) target = fields.find(field => field.dataset.bind === exactPath);
  if (!target && afterPath) {
    const currentIndex = fields.findIndex(field => field.dataset.bind === afterPath);
    if (currentIndex >= 0) target = fields[currentIndex + 1];
    if (!target) target = root!.querySelector<HTMLElement>('[data-action="editor-next"]') ?? undefined;
  }
  if (!target) target = root!.querySelector<HTMLElement>("[data-guided-autofocus]") ?? fields[0];
  if (!target) target = root!.querySelector<HTMLElement>(
    '[data-action="editor-next"], .guided-step-screen [data-action], .guided-title-footer [data-action], .guided-end-actions [data-action]'
  ) ?? undefined;
  target?.focus({ preventScroll: true });
}

function focusNextGuidedField(current: HTMLElement): void {
  const fields = guidedFields();
  const currentIndex = fields.indexOf(current);
  const next = currentIndex >= 0 ? fields[currentIndex + 1] : undefined;
  if (next) {
    next.focus({ preventScroll: true });
    return;
  }
  root!.querySelector<HTMLButtonElement>('[data-action="editor-next"]')?.click();
}

function prepareGuidedFocusAfterChange(element: HTMLSelectElement): void {
  const path = element.dataset.bind ?? null;
  if (!path) return;
  const dialogueSpeakerPath = path.match(/^nodes\.(\d+)\.speakers\.(\d+)\.unitId$/);
  if (dialogueSpeakerPath) {
    guidedFocusExactPath = "nodes." + dialogueSpeakerPath[1] + ".speakers." + dialogueSpeakerPath[2] + ".displayName";
    return;
  }
  if (path === "definition.speakerUnitId") {
    guidedFocusExactPath = "definition.speakerName";
    return;
  }
  guidedFocusAfterPath = path;
}



function currentDialogue(): DialogueRecord | null {
  return workspace.selectedType === "dialogue"
    ? workspace.dialogues.find(item => item.key === workspace.selectedKey) ?? null
    : null;
}

function currentQuest(): QuestRecord | null {
  return workspace.selectedType === "quest"
    ? workspace.quests.find(item => item.key === workspace.selectedKey) ?? null
    : null;
}

function currentArmy(): ArmyRecord | null {
  return workspace.selectedType === "army"
    ? workspace.armies.find(item => item.key === workspace.selectedKey) ?? null
    : null;
}

function currentMission(): MissionRecord | null {
  return workspace.selectedType === "mission"
    ? workspace.missions.find(item => item.key === workspace.selectedKey) ?? null
    : null;
}

function currentMissionFloor(mission = currentMission()): MissionFloor | null {
  if (!mission) return null;
  return mission.floors.find(floor => floor.id === selectedMissionFloorId) ?? mission.floors[0] ?? null;
}










function openMissionEventDialog(eventId: string): void {
  const source = root!.querySelector<HTMLElement>('[data-event-editor-id="' + eventId + '"]');
  const host = document.querySelector<HTMLElement>("#mission-event-editor-host");
  const dialog = document.querySelector<HTMLDialogElement>("#mission-event-dialog");
  if (!source || !host || !dialog) return;
  const clone = source.cloneNode(true) as HTMLElement;
  clone.removeAttribute("hidden");
  host.replaceChildren(clone);
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
  clone.querySelector<HTMLElement>("select, input, textarea")?.focus();
}

function addMissionEvent(): void {
  const mission = currentMission();
  if (!mission) return;
  mission.events ??= [];
  const eventNumber = mission.events.length + 1;
  const event = createMissionEvent(uniqueId("event-" + eventNumber, mission.events.map(item => item.id), "mission-event"));
  mission.events.push(event);
  selectedMissionEventId = event.id;
  saveWorkspace();
  render();
  openMissionEventDialog(event.id);
}









function addMissionNodeAt(x: number, y: number): void {
  const mission = currentMission();
  const floor = currentMissionFloor(mission);
  if (!mission || !floor || floor.mode === "random" || floor.nodes.some(node => node.x === x && node.y === y)) return;
  if (Math.abs(x) > 30 || Math.abs(y) > 30) { showToast("Place nodes within 30 map steps of the Start.", "warning"); return; }
  const result = addMissionNode(floor, missionNodeKindDraft, x, y);
  if (!result.ok) { showToast(result.message, "warning"); return; }
  selectedMissionNodeId = result.node.id;
  missionInteractionMode = "select";
  missionAddMenuOpen = false;
  selectedMissionRouteId = null;
  if (editorMode === "guided") activeEditorStep = 2;
  saveWorkspace();
  render();
}

function handleMissionCell(x: number, y: number): void {
  if (missionInteractionMode === "add") { addMissionNodeAt(x, y); return; }
}

function moveMissionNodeTo(nodeId: string, x: number, y: number): void {
  const floor = currentMissionFloor();
  if (!floor) return;
  const error = moveMissionNode(floor, nodeId, x, y);
  if (error) { showToast(error, "warning"); return; }
  selectedMissionNodeId = nodeId;
  missionInteractionMode = "select";
  selectedMissionRouteId = null;
  saveWorkspace(); render();
}

function selectMissionNode(nodeId: string): void {
  const floor = currentMissionFloor();
  const node = floor?.nodes.find(item => item.id === nodeId);
  if (!floor || !node) return;
  selectedMissionNodeId = nodeId;
  selectedMissionRouteId = null;
  missionInteractionMode = "select";
  if (editorMode === "guided" && activeEditorStep === 1) activeEditorStep = 2;
  render();
}

function connectMissionPlugs(fromNodeId: string, toNodeId: string): void {
  const floor = currentMissionFloor();
  if (!floor || fromNodeId === toNodeId) return;
  const result = connectMissionNodes(floor, fromNodeId, toNodeId, false);
  if (result === "not-neighbors") {
    const from = floor.nodes.find(node => node.id === fromNodeId);
    const to = floor.nodes.find(node => node.id === toNodeId);
    const steps = from && to ? Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y)) : 0;
    showToast("These nodes are " + steps + " grid steps apart. Routes join neighboring cells only (including diagonals); move them closer first.", "warning");
    return;
  }
  if (result === "exists") {
    showToast("These nodes are already connected.", "warning");
    return;
  }
  selectedMissionNodeId = toNodeId;
  selectedMissionRouteId = null;
  saveWorkspace();
  render();
  showToast("Nodes connected. Select the line to disconnect it or open a node for route options.");
}

function updateMissionPlugDraft(clientX: number, clientY: number): void {
  if (!pendingMissionPlugFromId) return;
  const canvas = root?.querySelector<HTMLElement>("[data-mission-canvas]");
  const line = root?.querySelector<SVGLineElement>(".mission-route-draft");
  const source = Array.from(root?.querySelectorAll<HTMLElement>('[data-mission-port="output"]') ?? [])
    .find(port => port.dataset.nodeId === pendingMissionPlugFromId);
  if (!canvas || !line || !source) return;
  const canvasRect = canvas.getBoundingClientRect();
  const sourceRect = source.getBoundingClientRect();
  line.removeAttribute("hidden");
  line.setAttribute("x1", String(sourceRect.left + sourceRect.width / 2 - canvasRect.left));
  line.setAttribute("y1", String(sourceRect.top + sourceRect.height / 2 - canvasRect.top));
  line.setAttribute("x2", String(clientX - canvasRect.left));
  line.setAttribute("y2", String(clientY - canvasRect.top));
}

function clearMissionPlugDraft(): void {
  root?.querySelector<SVGLineElement>(".mission-route-draft")?.setAttribute("hidden", "");
  root?.querySelector<HTMLElement>(".mission-node.is-route-source")?.classList.remove("is-route-source");
}

function armyCellAtPoint(clientX: number, clientY: number): { x: number; y: number } | undefined {
  const cells = root?.querySelectorAll<HTMLButtonElement>("[data-army-cell]");
  if (!cells) return undefined;
  for (const cell of cells) {
    const rect = cell.getBoundingClientRect();
    if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
      return { x: Number(cell.dataset.x), y: Number(cell.dataset.y) };
    }
  }
  return undefined;
}

function moveArmyPlacementTo(placementId: string, x: number, y: number): boolean {
  const army = currentArmy();
  const selected = army?.units.find(unit => unit.id === placementId);
  if (!army || !selected) return false;
  const grid = armyGridSize(armyCatalog, army.previewFloor, army.blessingIds);
  const occupant = armyPlacementAtCell(armyCatalog, army, x, y, selected.id);
  const destination = occupant ? { x: occupant.x, y: occupant.y } : { x, y };
  const moved = moveArmyUnit(army, selected.id, destination.x, destination.y, moves => canApplyArmyMoves(armyCatalog, army, moves, grid));
  if (!moved) {
    showToast("That space is occupied or too small for this footprint.", "warning");
    return false;
  }
  selectedArmyPlacementId = selected.id;
  saveWorkspace();
  render();
  return true;
}

function addArmyUnitAt(x: number, y: number, unitId: string): void {
  const army = currentArmy();
  if (!army || !unitId) return;
  const grid = armyGridSize(armyCatalog, army.previewFloor, army.blessingIds);
  if (selectedArmyPlacementId) {
    const selected = army.units.find(unit => unit.id === selectedArmyPlacementId);
    if (selected) {
      const moved = moveArmyUnit(army, selected.id, x, y, moves => canApplyArmyMoves(armyCatalog, army, moves, grid));
      if (!moved) {
        showToast("That space is occupied or too small for this footprint.", "warning");
        return;
      }
      saveWorkspace();
      render();
      return;
    }
  }
  if (!canPlaceArmyLevel(army.units, armyCatalog, unitId, x, y, grid)) {
    showToast("That space is occupied or too small for this footprint.", "warning");
    return;
  }
  const id = createKey("army-unit");
  if (!addArmyUnitToArmy(army, { id, unitId, x, y, spellIds: [] }, () => true)) return;
  selectedArmyPlacementId = id;
  const resolved = resolveArmyLevel(armyCatalog, unitId);
  if (resolved) armyCatalogKind = resolved.kind;
  saveWorkspace();
  render();
}

function selectedArmyPickerLevelId(): string | null {
  const unitPicker = root!.querySelector<HTMLSelectElement>("#army-unit-picker");
  const levelPicker = root!.querySelector<HTMLSelectElement>("#army-level-picker");
  const entity = armyCatalog[armyCatalogKind].find(item => item.id === unitPicker?.value);
  return entity?.levels.find(level => level.level === Number(levelPicker?.value))?.id ?? null;
}

function addSelectedArmyUnit(): void {
  const army = currentArmy();
  const unitId = selectedArmyPickerLevelId();
  if (!army || !unitId) return;
  const grid = armyGridSize(armyCatalog, army.previewFloor, army.blessingIds);
  const cell = firstAvailableArmyCell(army.units, armyCatalog, unitId, grid);
  if (!cell) {
    showToast("There is no open space large enough for this entry on the current grid.", "warning");
    return;
  }
  const id = createKey("army-unit");
  if (!addArmyUnitToArmy(army, { id, unitId, ...cell, spellIds: [] }, () => true)) return;
  selectedArmyPlacementId = id;
  saveWorkspace();
  render();
}

function replaceSelectedArmyUnit(): void {
  const army = currentArmy();
  const selected = army?.units.find(unit => unit.id === selectedArmyPlacementId);
  const unitPicker = root!.querySelector<HTMLSelectElement>("#army-unit-picker");
  const levelPicker = root!.querySelector<HTMLSelectElement>("#army-level-picker");
  const variant = armyCatalog[armyCatalogKind].find(item => item.id === unitPicker?.value)?.levels.find(level => level.level === Number(levelPicker?.value));
  if (!army || !selected || !variant) return;
  const grid = armyGridSize(armyCatalog, army.previewFloor, army.blessingIds);
  const replaced = replaceArmyUnit(army, selected.id, variant.id, (placement, candidateId) =>
    canPlaceArmyLevel(army.units, armyCatalog, candidateId, placement.x, placement.y, grid, placement.id));
  if (!replaced) {
    showToast("That entry will not fit in this position. Move it or choose a smaller entry first.", "warning");
    return;
  }
  const resolved = resolveArmyLevel(armyCatalog, variant.id);
  if (resolved) armyCatalogKind = resolved.kind;
  saveWorkspace();
  render();
}

function addSelectedArmyUnitSpell(): void {
  const army = currentArmy();
  const picker = root!.querySelector<HTMLSelectElement>("#army-unit-spell-picker");
  if (!army || !selectedArmyPlacementId || !picker?.value) return;
  if (!addArmyUnitSpell(army, selectedArmyPlacementId, picker.value, armyCatalog.spells.map(spell => spell.id))) return;
  saveWorkspace();
  render();
}

function addArmyAbility(kind: "spell" | "blessing" | "curse"): void {
  const army = currentArmy();
  const pickerId = kind === "spell" ? "army-spell-picker" : kind === "curse" ? "army-curse-picker" : "army-blessing-picker";
  const picker = root!.querySelector<HTMLSelectElement>("#" + pickerId);
  const id = picker?.value ?? "";
  const catalog = kind === "spell" ? armyCatalog.spells : kind === "curse" ? armyCatalog.curses ?? [] : armyCatalog.blessings;
  const list = kind === "spell" ? army?.spellIds : army?.blessingIds;
  if (!army || !id || !catalog.some(item => item.id === id) || !list) return;
  armyAbilitySelections[kind === "spell" ? "spells" : kind === "curse" ? "curses" : "blessings"] = id;
  if (list.includes(id)) return;
  list.push(id);
  if (kind !== "spell") focusArmyBattlefieldEffect(id);
  saveWorkspace();
  render();
}

function addAndConfigureArmyBattlefieldEffect(id: string, kind: "blessings" | "curses"): void {
  const army = currentArmy();
  const catalog = kind === "curses" ? armyCatalog.curses ?? [] : armyCatalog.blessings;
  const ability = catalog.find(item => item.id === id);
  if (!army || ability?.family !== "cell") return;
  armyAbilitySelections[kind] = id;
  if (!army.blessingIds.includes(id)) army.blessingIds.push(id);
  if (!focusArmyBattlefieldEffect(id)) return;
  saveWorkspace();
  render();
}

function focusArmyBattlefieldEffect(id: string): boolean {
  const army = currentArmy();
  const ability = armyCatalog.blessings.concat(armyCatalog.curses ?? []).find(item => item.id === id);
  if (!army || ability?.family !== "cell") return false;
  selectedArmyBattlefieldEffectId = id;
  selectedArmyCellRegion = "boon";
  const rootId = String(ability.mechanics?.rootPersistentId ?? ability.mechanics?.persistentId ?? id);
  army.cellBlessingPicks ??= [];
  if (!army.cellBlessingPicks.some(pick => pick.rootId === rootId)) army.cellBlessingPicks.push({ rootId, lane: -1, cells: [], locked: false, baneCells: [] });
  return true;
}

function syncArmyLevelPicker(unitBaseId: string): void {
  const picker = root!.querySelector<HTMLSelectElement>("#army-level-picker");
  const unit = armyCatalog[armyCatalogKind].find(item => item.id === unitBaseId);
  if (!picker || !unit) return;
  const previous = picker.value;
  picker.replaceChildren(...unit.levels.map(level => {
    const option = document.createElement("option");
    option.value = String(level.level);
    option.textContent = "Level " + level.level + (level.name !== unit.name ? " · " + level.name : "");
    return option;
  }));
  picker.value = unit.levels.some(level => String(level.level) === previous) ? previous : String(unit.levels[0]?.level ?? 1);
  updateArmyEntityPreview();
}

function updateArmyEntityPreview(): void {
  const preview = root!.querySelector<HTMLElement>("#army-entity-preview");
  const unitPicker = root!.querySelector<HTMLSelectElement>("#army-unit-picker");
  const levelPicker = root!.querySelector<HTMLSelectElement>("#army-level-picker");
  if (!preview || !unitPicker || !levelPicker) return;
  preview.innerHTML = renderArmyEntityPreview(armyCatalog, unitPicker.value, Number(levelPicker.value), armyCatalogKind, roster);
}

function updateArmyAbilityPreview(pickerId: string, kind: ArmyAbilityKind, previewId = "army-ability-preview"): void {
  const picker = root!.querySelector<HTMLSelectElement>("#" + pickerId);
  const preview = root!.querySelector<HTMLElement>("#" + previewId);
  if (picker && preview) {
    armyAbilitySelections[kind] = picker.value;
    preview.innerHTML = renderArmyAbilityPreview(armyCatalog, picker.value, kind);
  }
}



function addSegment(nodeIndex: number): void {
  const node = currentDialogue()?.sequence.nodes[nodeIndex];
  if (!node) return;
  node.segments.push({ speakerIds: node.speakers[0] ? [node.speakers[0].id] : [], text: "" });
  saveWorkspace();
  render();
}

function addAction(nodeIndex: number): void {
  const record = currentDialogue();
  const node = record?.sequence.nodes[nodeIndex];
  if (!record || !node) return;
  const nextNode = record.sequence.nodes[nodeIndex + 1];
  node.actions.push({
    label: "Choose…",
    targetNodeId: nextNode?.id ?? ""
  });
  saveWorkspace();
  render();
}

function toggleDecision(nodeIndex: number, actionIndex: number): void {
  const node = currentDialogue()?.sequence.nodes[nodeIndex];
  const action = node?.actions[actionIndex];
  if (!action) return;
  if (action.decision) {
    delete action.decision;
  } else {
    action.decision = {
      id: slugBase("decision-" + (node?.id ?? "choice"), "decision"),
      label: "Named decision",
      outcomeId: slugBase("option-" + (actionIndex + 1), "option"),
      outcomeLabel: action.label || "Choice " + (actionIndex + 1)
    };
  }
  saveWorkspace();
  render();
}

function addEffect(scope: string): void {
  const quest = currentQuest();
  if (!quest) return;
  const effect: CompletionEffect = {
    kind: scope === "standard" ? "unlock-path" : "play-event",
    targetId: "",
    label: ""
  };
  if (scope === "timer") quest.extension.timer.completionEffects.push(effect);
  else quest.extension.completionEffects.push(effect);
  saveWorkspace();
  render();
}

function handleDeleteDialogClose(event: Event): void {
  const dialog = event.currentTarget as HTMLDialogElement;
  if (dialog.returnValue === "confirm" && deleteCandidate) {
    const itemType = deleteCandidate.type;
    const key = deleteCandidate.key;
    const selectionWasRemoved = workspace.selectedType === itemType && workspace.selectedKey === key;
    if (itemType === "dialogue") {
      const removedDialogue = workspace.dialogues.find(item => item.key === key);
      workspace.dialogues = workspace.dialogues.filter(item => item.key !== key);
      if (removedDialogue) {
        for (const quest of workspace.quests) {
          for (const link of Object.keys(quest.extension.dialogueLinks) as Array<keyof QuestRecord["extension"]["dialogueLinks"]>) {
            if (quest.extension.dialogueLinks[link] === removedDialogue.sequence.sequenceId) {
              quest.extension.dialogueLinks[link] = "";
            }
          }
        }
      }
    } else if (itemType === "quest") {
      const removedQuest = workspace.quests.find(item => item.key === key);
      workspace.quests = workspace.quests.filter(item => item.key !== key);
      if (removedQuest) {
        for (const mission of workspace.missions) {
          mission.questIds = mission.questIds.filter(id => id !== removedQuest.definition.id);
          for (const floor of mission.floors) {
            floor.questPoolIds = floor.questPoolIds.filter(id => id !== removedQuest.definition.id);
            for (const node of floor.nodes) if (node.questId === removedQuest.definition.id) node.questId = "";
          }
        }
      }
    } else if (itemType === "army") {
      const removedArmy = workspace.armies.find(item => item.key === key);
      workspace.armies = workspace.armies.filter(item => item.key !== key);
      if (removedArmy) {
        for (const quest of workspace.quests) {
          for (const battle of quest.extension.battleTargets) {
            if (battle.armyId === removedArmy.id) battle.armyId = "";
          }
        }
        for (const mission of workspace.missions) for (const floor of mission.floors) for (const node of floor.nodes) {
          if (node.armyId === removedArmy.id) node.armyId = "";
        }
        for (const mission of workspace.missions) for (const event of mission.events) for (const action of event.actions) {
          if (action.kind === "replace-player-army" && action.armyId === removedArmy.id) action.armyId = "";
        }
      }
    } else {
      workspace.missions = workspace.missions.filter(item => item.key !== key);
    }
    if (selectionWasRemoved) {
      const sameTypeItems = itemType === "dialogue" ? workspace.dialogues : itemType === "quest" ? workspace.quests : itemType === "army" ? workspace.armies : workspace.missions;
      const candidates = [
        { type: "dialogue" as const, item: workspace.dialogues[0] },
        { type: "quest" as const, item: workspace.quests[0] },
        { type: "army" as const, item: workspace.armies[0] },
        { type: "mission" as const, item: workspace.missions[0] }
      ].filter(candidate => candidate.type !== itemType && candidate.item);
      const nextSameType = sameTypeItems[0];
      if (nextSameType) {
        workspace.selectedType = itemType;
        workspace.selectedKey = nextSameType.key;
        workspace.activeNodeId = itemType === "dialogue" ? (nextSameType as DialogueRecord).sequence.startNodeId : null;
        if (itemType === "mission") {
          const mission = nextSameType as MissionRecord;
          selectedMissionFloorId = mission.floors[0]?.id ?? null;
          selectedMissionNodeId = mission.floors[0]?.nodes[0]?.id ?? null;
        }
      } else if (candidates[0]?.item) {
        const next = candidates[0];
        workspace.selectedType = next.type;
        workspace.selectedKey = next.item.key;
        workspace.activeNodeId = next.type === "dialogue" ? (next.item as DialogueRecord).sequence.startNodeId : null;
        if (next.type === "mission") {
          const mission = next.item as MissionRecord;
          selectedMissionFloorId = mission.floors[0]?.id ?? null;
          selectedMissionNodeId = mission.floors[0]?.nodes[0]?.id ?? null;
        }
      } else {
        workspace.selectedType = null;
        workspace.selectedKey = null;
        workspace.activeNodeId = null;
      }
      activeEditorStep = 0;
    }
    saveWorkspace();
    render();
    showToast("Local draft removed.");
  }
  deleteCandidate = null;
}

function refreshDerivedView(): void {
  const item = currentDialogue() ?? currentQuest() ?? currentArmy() ?? currentMission();
  if (!item) return;
  const dialogue = currentDialogue();
  if (dialogue) {
    for (const element of document.querySelectorAll<HTMLElement>("[data-node-title]")) {
      const index = dialogue.sequence.nodes.findIndex(candidate => candidate.id === element.dataset.nodeTitle);
      const node = dialogue.sequence.nodes[index];
      if (node) element.textContent = dialogueMomentName(dialogue.sequence, node);
    }
    for (const element of document.querySelectorAll<HTMLElement>("[data-route-target]")) {
      const index = dialogue.sequence.nodes.findIndex(candidate => candidate.id === element.dataset.routeTarget);
      const target = dialogue.sequence.nodes[index];
      if (target) element.textContent = (target.id === dialogue.sequence.startNodeId ? "Start · " : "") + dialogueMomentName(dialogue.sequence, target);
    }
    for (const element of document.querySelectorAll<HTMLElement>("[data-route-label-node][data-route-label-index]")) {
      const node = dialogue.sequence.nodes.find(candidate => candidate.id === element.dataset.routeLabelNode);
      const routeIndex = Number(element.dataset.routeLabelIndex);
      const route = node ? dialogueActionsForNode(dialogue.sequence, node)[routeIndex] : undefined;
      if (route) element.textContent = route.label || "Continue";
    }
    const activeIndex = dialogue.sequence.nodes.findIndex(candidate => candidate.id === workspace.activeNodeId);
    const activeNode = dialogue.sequence.nodes[activeIndex];
    const titleHeading = document.querySelector<HTMLElement>("#guided-title-heading");
    if (titleHeading && activeNode) titleHeading.textContent = dialogueMomentName(dialogue.sequence, activeNode);
  }
  const dialogueStart = "sequence" in item
    ? item.sequence.nodes.find(node => node.id === item.sequence.startNodeId) ?? item.sequence.nodes[0]
    : undefined;
  const title = "sequence" in item
    ? (dialogueStart ? dialogueMomentName(item.sequence, dialogueStart) : "Dialogue")
    : "definition" in item ? item.definition.title || item.definition.id || "Untitled quest" : item.name || item.id || "Untitled army";
  const heading = document.querySelector<HTMLElement>(".workspace-heading h1");
  if (heading) heading.textContent = title;
  const compactHeaderTitle = document.querySelector<HTMLElement>(".guided-header-title");
  if (compactHeaderTitle) compactHeaderTitle.textContent = title;
  const activeLabel = document.querySelector<HTMLElement>(".doc-item.is-active .doc-item-text strong");
  if (activeLabel) activeLabel.textContent = title;
  const preview = document.querySelector<HTMLElement>(".preview-panel");
  if (preview) preview.outerHTML = renderLivePreview(workspace, roster);

  const issues = validateWorkspace(workspace, armyCatalog);
  const validation = document.querySelector<HTMLElement>(".validation-card");
  if (validation) validation.outerHTML = renderValidationSummary(issues);
  const hasErrors = issues.some(issue => issue.level === "error");
  const status = document.querySelector<HTMLElement>(".heading-status");
  if (status) {
    status.className = "heading-status " + (hasErrors ? "has-errors" : "is-ready");
    status.innerHTML = hasErrors ? '<span></span>Needs attention' : "";
  }
  const errorDot = document.querySelector<HTMLElement>(".global-error-dot");
  if (hasErrors && !errorDot) {
    const dot = document.createElement("div");
    dot.className = "global-error-dot";
    dot.title = "Fix validation errors before treating this content as ready";
    root!.append(dot);
  } else if (!hasErrors && errorDot) {
    errorDot.remove();
  }
  // The publish control is rendered once; keep its enabled state honest while typing.
  const publishButton = root!.querySelector<HTMLButtonElement>('[data-action="publish-package"]');
  if (publishButton) publishButton.disabled = hasErrors || !(mountOptions?.canPublishEditor?.() ?? true);
}

function showToast(message: string, tone: "success" | "warning" | "error" = "success"): void {
  const region = document.querySelector<HTMLElement>("#toast-region");
  if (!region) return;
  region.innerHTML = '<div class="toast toast-' + tone + '"><span class="toast-mark">' + (tone === "success" ? "✓" : "!") + '</span><span>' + escapeHtml(message) + '</span></div>';
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    const toast = region.querySelector(".toast");
    toast?.classList.add("is-leaving");
    window.setTimeout(() => { region.innerHTML = ""; }, 250);
  }, 3200);
}

function download(filename: string, content: Blob | string, mime = "application/json"): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime + ";charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function exportActive(): void {
  const dialogue = currentDialogue();
  if (dialogue) {
    download(suggestedFilename("dialogue", dialogue.sequence.sequenceId), activeDialogueJson(dialogue));
    showToast("Dialogue JSON downloaded.");
    return;
  }
  const quest = currentQuest();
  if (quest) {
    download(suggestedFilename("quest", quest.definition.id), activeQuestJson(quest));
    showToast("Quest JSON downloaded.");
    return;
  }
  const army = currentArmy();
  if (army) {
    download(suggestedFilename("army", army.id), activeArmyJson(army));
    showToast("Army JSON downloaded.");
    return;
  }
  const mission = currentMission();
  if (mission) {
    download(suggestedFilename("mission", mission.id), activeMissionJson(mission));
    showToast("Mission JSON downloaded.");
  }
}

async function exportPackage(): Promise<void> {
  if (!mountOptions) return;
  const draft = mountOptions.draft
    ? structuredClone(mountOptions.draft)
    : emptyContentSet("scratch-set", "Scratch");
  workspaceToDraft(draft, workspace, mountOptions.capabilities);
  const packed = await packContentSet(draft);
  const blob = createStoredZip(packed.files.map(file => ({ path: packed.packageId + "/" + file.path, content: file.content })));
  download(packed.packageId + ".zip", blob, "application/zip");
  showToast("Content package " + packed.packageId + " downloaded.");
}

function importedDefaultContinue(rawNode: Record<string, any>, index: number, nodes: Array<Record<string, any>>): Record<string, any> | undefined {
  const actions = Array.isArray(rawNode.actions) ? rawNode.actions as Array<Record<string, any>> : [];
  const marked = actions.find(action => action.meowEdit?.defaultContinue === true);
  if (marked) return marked;
  if (actions.length !== 1) return undefined;
  const action = actions[0];
  const label = String(action.label ?? "Continue").trim() || "Continue";
  if (label !== "Continue" || action.decision || action.meowEdit?.decision) return undefined;
  const nextId = String(nodes[index + 1]?.id ?? "");
  return String(action.targetNodeId ?? "") === nextId ? action : undefined;
}

function normalizeDialogue(value: unknown): DialogueRecord {
  const source = value as Record<string, any>;
  const workspaceMeta = source._meowEditWorkspace ?? {};
  const nodes = Array.isArray(source.nodes) ? source.nodes : [];
  const sequence = {
    schemaVersion: 1 as const,
    sequenceId: String(source.sequenceId ?? "imported-dialogue"),
    startNodeId: String(source.startNodeId ?? nodes[0]?.id ?? ""),
    pauseMode: source.pauseMode === "continue" ? "continue" as const : "pause" as const,
    defaultCharactersPerSecond: Number(source.defaultCharactersPerSecond ?? 34),
    nodes: nodes.map((rawNode: Record<string, any>, nodeIndex: number) => {
      const defaultContinue = importedDefaultContinue(rawNode, nodeIndex, nodes);
      return {
      id: String(rawNode.id ?? "node"),
      headline: String(rawNode.headline ?? ""),
      ...(workspaceMeta.nodeNames?.[String(rawNode.id)] ? { editorLabel: String(workspaceMeta.nodeNames[String(rawNode.id)]) } : {}),
      ...(workspaceMeta.nodePositions?.[String(rawNode.id)] && typeof workspaceMeta.nodePositions[String(rawNode.id)] === "object"
        ? { editorPosition: {
          x: Number(workspaceMeta.nodePositions[String(rawNode.id)].x ?? 0),
          y: Number(workspaceMeta.nodePositions[String(rawNode.id)].y ?? 0),
          reverse: workspaceMeta.nodePositions[String(rawNode.id)].reverse === true
        } }
        : {}),
      textSpeed: typeof rawNode.textSpeed === "number" ? "default" as const : String(rawNode.textSpeed ?? "default"),
      ...(typeof rawNode.textSpeed === "number" ? { originalTextSpeed: rawNode.textSpeed } : {}),
      speakers: Array.isArray(rawNode.speakers) ? rawNode.speakers.map((speaker: Record<string, any>, index: number) => ({
        id: String(speaker.id ?? "speaker-" + (index + 1)),
        unitId: String(speaker.unitId ?? ""),
        displayName: String(speaker.displayName ?? ""),
        side: speaker.side === "right" ? "right" as const : "left" as const,
        mood: String(speaker.mood ?? "Normal"),
        ...(speaker.defaultSpeed ? { defaultSpeed: speaker.defaultSpeed } : {}),
        ...(speaker.defaultFace ? { defaultFace: String(speaker.defaultFace) } : {}),
        ...(speaker.defaultIdleAnim ? { defaultIdleAnim: String(speaker.defaultIdleAnim) } : {}),
        ...(speaker.defaultAnimSpeed ? { defaultAnimSpeed: Number(speaker.defaultAnimSpeed) } : {}),
        ...(speaker.defaultVoiceEvent ? { defaultVoiceEvent: String(speaker.defaultVoiceEvent) } : {}),
        ...(speaker.defaultVoicePitch ? { defaultVoicePitch: Number(speaker.defaultVoicePitch) } : {})
      })) : [],
      segments: Array.isArray(rawNode.segments) ? rawNode.segments.map((segment: Record<string, any>) => ({
        speakerIds: Array.isArray(segment.speakerIds) ? segment.speakerIds.map(String) : [],
        text: String(segment.text ?? ""),
        ...(segment.speed ? { speed: segment.speed } : {}),
        ...(segment.face ? { face: String(segment.face) } : {}),
        ...(segment.anim ? { anim: String(segment.anim) } : {}),
        ...(segment.idleAnim ? { idleAnim: String(segment.idleAnim) } : {}),
        ...(segment.animSpeed ? { animSpeed: Number(segment.animSpeed) } : {}),
        ...(segment.voiceEvent ? { voiceEvent: String(segment.voiceEvent) } : {}),
        ...(segment.voicePitch ? { voicePitch: Number(segment.voicePitch) } : {})
      })) : [],
      ...(defaultContinue
        ? {
          continueLabel: String(defaultContinue.label ?? "Continue"),
          continueTargetNodeId: String(defaultContinue.targetNodeId ?? "")
        }
        : rawNode.continueLabel ? { continueLabel: String(rawNode.continueLabel) } : {}),
      actions: Array.isArray(rawNode.actions) ? rawNode.actions.filter((action: Record<string, any>) => action !== defaultContinue).map((action: Record<string, any>, index: number) => {
        const decision = action.meowEdit?.decision ?? action.decision;
        return {
          label: String(action.label ?? "Continue"),
          targetNodeId: String(action.targetNodeId ?? ""),
          ...(decision ? { decision: {
            id: String(decision.id ?? ""),
            label: String(decision.label ?? ""),
            outcomeId: String(decision.outcomeId ?? ""),
            outcomeLabel: String(decision.outcomeLabel ?? action.label ?? "Choice " + (index + 1))
          } } : {})
        };
      }) : []
      };
    })
  };
  return {
    key: createKey("dialogue-import"),
    sequenceIdAuto: workspaceMeta.sequenceIdAuto === true,
    sequence
  };
}

function mergeDialogue(record: DialogueRecord): void {
  const index = workspace.dialogues.findIndex(item => item.sequence.sequenceId === record.sequence.sequenceId);
  if (index >= 0) workspace.dialogues[index] = { ...record, key: workspace.dialogues[index].key };
  else workspace.dialogues.push(record);
  workspace.selectedType = "dialogue";
  workspace.selectedKey = index >= 0 ? workspace.dialogues[index].key : record.key;
  workspace.activeNodeId = record.sequence.startNodeId;
  activeEditorStep = 0;
}

function mergeQuest(record: QuestRecord): void {
  const index = workspace.quests.findIndex(item => item.definition.id === record.definition.id);
  if (index >= 0) workspace.quests[index] = { ...record, key: workspace.quests[index].key };
  else workspace.quests.push(record);
  workspace.selectedType = "quest";
  workspace.selectedKey = index >= 0 ? workspace.quests[index].key : record.key;
  workspace.activeNodeId = null;
  activeEditorStep = 0;
}

function mergeArmy(record: ArmyRecord): void {
  const index = workspace.armies.findIndex(item => item.id === record.id);
  if (index >= 0) workspace.armies[index] = { ...record, key: workspace.armies[index].key };
  else workspace.armies.push(record);
  workspace.selectedType = "army";
  workspace.selectedKey = index >= 0 ? workspace.armies[index].key : record.key;
  workspace.activeNodeId = null;
  activeEditorStep = 0;
}

function mergeMission(record: MissionRecord): void {
  const index = workspace.missions.findIndex(item => item.id === record.id);
  if (index >= 0) workspace.missions[index] = { ...record, key: workspace.missions[index].key };
  else workspace.missions.push(record);
  workspace.selectedType = "mission";
  workspace.selectedKey = index >= 0 ? workspace.missions[index].key : record.key;
  workspace.activeNodeId = null;
  selectedMissionFloorId = (index >= 0 ? workspace.missions[index] : record).floors[0]?.id ?? null;
  selectedMissionNodeId = (index >= 0 ? workspace.missions[index] : record).floors[0]?.nodes[0]?.id ?? null;
  activeEditorStep = 0;
}

function importJsonObject(value: unknown): number {
  if (!value || typeof value !== "object") throw new Error("This file does not contain a MeowEdit content document.");
  const source = value as Record<string, any>;
  let imported = 0;
  if (source.format === "meowedit-workspace") {
    for (const raw of source.dialogues ?? []) {
      const record = normalizeDialogue(raw);
      mergeDialogue(record);
      imported += 1;
    }
    for (const raw of source.quests ?? []) {
      const record = normalizeQuest(raw);
      mergeQuest(record);
      imported += 1;
    }
    for (const raw of source.armies ?? []) {
      mergeArmy(normalizeArmy(raw));
      imported += 1;
    }
    for (const raw of source.missions ?? []) {
      mergeMission(normalizeMission(raw));
      imported += 1;
    }
    return imported;
  }
  if ((source.format === "meowedit-mission" || source.format === "meowdieval-mission") && source.mission) {
    mergeMission(normalizeMission(source));
    return 1;
  }
  if (source.format === "meowedit-army" && source.army) {
    mergeArmy(normalizeArmy(source.army));
    return 1;
  }
  if (Array.isArray(source.quests)) {
    for (const raw of source.quests) {
      mergeQuest(normalizeQuest(raw));
      imported += 1;
    }
    return imported;
  }
  if (Array.isArray(source.nodes) && source.sequenceId) {
    mergeDialogue(normalizeDialogue(source));
    return 1;
  }
  throw new Error("Choose a MeowEdit workspace, an Adventure quest JSON, or a dialogue sequence JSON.");
}

function importZip(bytes: Uint8Array): number {
  const files = readStoredZip(bytes);
  let imported = 0;
  for (const [path, data] of files) {
    if (/\/armies\/ArmyConfigurations\.json$/i.test(path)) {
      const source = parseImportedJson(decodeZipText(data)) as Record<string, any>;
      for (const raw of source.armies ?? []) {
        mergeArmy(normalizeArmy(raw));
        imported += 1;
      }
    }
  }
  for (const [path, data] of files) {
    if (/\/missions\/Missions\.json$/i.test(path)) {
      const source = parseImportedJson(decodeZipText(data)) as Record<string, any>;
      for (const raw of source.missions ?? []) { mergeMission(normalizeMission(raw)); imported += 1; }
    }
  }
  for (const [path, data] of files) {
    if (/\/quests\/Definitions\.json$/i.test(path)) {
      imported += importJsonObject(parseImportedJson(decodeZipText(data)));
    }
  }
  for (const [path, data] of files) {
    if (/\/dialogues\/[^/]+\.json$/i.test(path)) {
      imported += importJsonObject(parseImportedJson(decodeZipText(data)));
    }
  }
  if (imported === 0) throw new Error("No quest or dialogue JSON files were found in this package.");
  return imported;
}

async function importFile(file: File): Promise<void> {
  try {
    if (file.size > MAX_IMPORT_FILE_BYTES) throw new Error("The import file is too large.");
    let imported: number;
    if (file.name.toLowerCase().endsWith(".zip")) {
      imported = importZip(new Uint8Array(await file.arrayBuffer()));
    } else {
      const text = await file.text();
      if (text.length > MAX_IMPORT_FILE_BYTES) throw new Error("The import file is too large.");
      imported = importJsonObject(parseImportedJson(text));
    }
    saveWorkspace();
    render();
    showToast("Imported " + imported + " content item" + (imported === 1 ? "" : "s") + ".");
  } catch (error) {
    showToast(error instanceof Error ? error.message : "Could not import this file.", "error");
  } finally {
    const picker = document.querySelector<HTMLInputElement>("#import-file");
    if (picker) picker.value = "";
  }
}

function setMobileSidebarOpen(open: boolean): void {
  const sidebar = root!.querySelector<HTMLElement>(".sidebar");
  const appLayout = root!.querySelector<HTMLElement>(".app-layout");
  const toggle = root!.querySelector<HTMLButtonElement>(".mobile-brand");
  sidebar?.classList.toggle("is-open", open);
  appLayout?.classList.toggle("is-sidebar-open", open);
  if (toggle) {
    toggle.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "Close navigation menu" : "Open navigation menu");
    toggle.title = open ? "Close navigation menu" : "Open navigation menu";
    const chevron = toggle.querySelector<HTMLElement>(".mobile-menu-chevron");
    if (chevron) chevron.textContent = open ? "‹" : "›";
  }
}






function onChromeAction(button: HTMLButtonElement, action: string | undefined): boolean {
  switch (action) {case "toggle-help":
      helpVisible = !helpVisible;
      persistEditorSession();
      render();
      return true;
    case "new-dialogue": addDialogue(editorContext()); return true;
    case "new-army": addArmy(editorContext()); return true;
    case "new-mission": addMission(editorContext()); return true;
    case "return-to-parent": returnToRelatedParent(editorContext()); return true;
    case "create-mission-army": {
      const context = missionRelatedContext(editorContext(), "army");
      if (context) addArmy(editorContext(), context);
      return true;
    }
    case "open-mission-army": {
      const army = workspace.armies.find(item => item.id === button.dataset.armyId);
      const context = missionRelatedContext(editorContext(), "army");
      if (army && context) openRelatedRecord(editorContext(), "army", army.key, context);
      return true;
    }
    case "create-mission-event-army": {
      const eventId = button.dataset.eventId ?? selectedMissionEventId ?? "";
      const context = missionEventArmyContext(editorContext(), eventId);
      if (context) addArmy(editorContext(), context);
      return true;
    }
    case "open-mission-event-army": {
      const eventId = button.dataset.eventId ?? selectedMissionEventId ?? "";
      const army = workspace.armies.find(item => item.id === button.dataset.armyId);
      const context = missionEventArmyContext(editorContext(), eventId);
      if (army && context) {
        selectedMissionEventId = eventId;
        openRelatedRecord(editorContext(), "army", army.key, context);
      }
      return true;
    }
    case "close-sidebar":
      setMobileSidebarOpen(false);
      return true;
    case "select-item": {
      const picker = document.querySelector<HTMLDialogElement>("#content-picker-dialog");
      if (picker?.open) {
        if (typeof picker.close === "function") picker.close();
        else picker.removeAttribute("open");
      }
      const type = button.dataset.type === "dialogue" ? "dialogue" : button.dataset.type === "army" ? "army" : button.dataset.type === "mission" ? "mission" : "quest";
      const key = button.dataset.key ?? null;
      if (type !== workspace.selectedType || key !== workspace.selectedKey) activeEditorStep = 0;
      relatedReturnContexts.clear();
      workspace.selectedType = type;
      workspace.selectedKey = key;
      workspace.activeNodeId = type === "dialogue"
        ? workspace.dialogues.find(item => item.key === key)?.sequence.startNodeId ?? null
        : null;
      if (type === "mission") {
        const mission = workspace.missions.find(item => item.key === key);
        selectedMissionFloorId = mission?.floors[0]?.id ?? null;
        selectedMissionNodeId = mission?.floors[0]?.nodes[0]?.id ?? null;
        missionInteractionMode = "select";
        missionAddMenuOpen = false;
        pendingMissionPlugFromId = null;
        selectedMissionRouteId = null;
      }
      selectedArmyPlacementId = null;
      armyCatalogKind = "units";
      saveWorkspace();
      render();
      return true;
    }
    case "delete-item": {
      const type = button.dataset.type === "dialogue" ? "dialogue" : button.dataset.type === "army" ? "army" : button.dataset.type === "mission" ? "mission" : "quest";
      const key = button.dataset.key ?? "";
      const exists = type === "dialogue"
        ? workspace.dialogues.some(item => item.key === key)
        : type === "quest" ? workspace.quests.some(item => item.key === key) : type === "army" ? workspace.armies.some(item => item.key === key) : workspace.missions.some(item => item.key === key);
      if (!exists) return true;
      deleteCandidate = { type, key };
      document.querySelector<HTMLDialogElement>("#confirm-dialog")?.showModal();
      return true;
    }
    case "editor-back":
      if (currentMission() && root!.querySelector(".mission-event-focus")) selectedMissionEventId = null;
      activeEditorStep = Math.max(0, activeEditorStep - 1);
      render();
      return true;
    case "editor-next":
      if (currentMission() && root!.querySelector(".mission-event-focus")) selectedMissionEventId = null;
      activeEditorStep = currentArmy() ? Math.min(activeEditorStep + 1, 6) : activeEditorStep + 1;
      render();
      return true;
    case "open-full-editor":
      editorMode = "full";
      if (currentQuest()) activeEditorStep = activeEditorStep >= 4 ? 7 : Math.min(activeEditorStep, 3);
      else if (currentMission()) activeEditorStep = Math.min(activeEditorStep, 12);
      else if (currentArmy()) activeEditorStep = Math.min(activeEditorStep, 5);
      else activeEditorStep = Math.min(activeEditorStep, 4);
      render();
      return true;
    case "open-guided-editor": {
      const wasFull = editorMode === "full";
      editorMode = "guided";
      if (wasFull && focusedAdvancedSection) {
        const steps = currentMission()
          ? missionGuidedSteps(currentMission()!)
          : currentQuest()
            ? ["Basics", "Objective", "Quest giver", "Offer", "In progress", "Reward", "Review"]
            : currentArmy()
              ? ["Name", "Choose units", "Arrange grid", "Army spells", "Blessings", "Curses", "Review"]
              : ["Speaker", "Lines", "Choices", "Preview"];
        activeEditorStep = guidedStepForAdvancedSection(focusedAdvancedSection, steps);
      } else {
        activeEditorStep = currentQuest() ? (activeEditorStep >= 4 ? 4 : Math.min(activeEditorStep, 3)) : Math.min(activeEditorStep, 4);
        if (currentMission()) activeEditorStep = Math.min(activeEditorStep, 12);
        if (currentArmy()) activeEditorStep = Math.min(activeEditorStep, 5);
      }
      render();
      return true;
    }
    case "toggle-step-list":
      toggleGuidedStepList();
      render();
      return true;
    case "editor-goto-step":
      activeEditorStep = Math.max(0, Number(button.dataset.step) || 0);
      render();
      return true;
    case "add-speaker": addSpeaker(editorContext(), Number(button.dataset.nodeIndex)); return true;
    case "add-segment": addSegment(Number(button.dataset.nodeIndex)); return true;
    case "add-action": addAction(Number(button.dataset.nodeIndex)); return true;
    case "toggle-decision": toggleDecision(Number(button.dataset.nodeIndex), Number(button.dataset.index)); return true;
    case "remove-speaker": {
      const nodeIndex = Number(button.dataset.nodeIndex);
      const speakerIndex = Number(button.dataset.index);
      const node = currentDialogue()?.sequence.nodes[nodeIndex];
      if (!node) return true;
      const [removed] = node.speakers.splice(speakerIndex, 1);
      for (const segment of node.segments) segment.speakerIds = segment.speakerIds.filter(id => id !== removed?.id);
      saveWorkspace();
      render();
      return true;
    }
    case "remove-segment": {
      const node = currentDialogue()?.sequence.nodes[Number(button.dataset.nodeIndex)];
      node?.segments.splice(Number(button.dataset.index), 1);
      saveWorkspace();
      render();
      return true;
    }
    case "remove-action": {
      const node = currentDialogue()?.sequence.nodes[Number(button.dataset.nodeIndex)];
      node?.actions.splice(Number(button.dataset.index), 1);
      saveWorkspace();
      render();
      return true;
    }
    case "remove-effect": {
      const quest = currentQuest();
      if (!quest) return true;
      if (button.dataset.scope === "timer") quest.extension.timer.completionEffects.splice(Number(button.dataset.index), 1);
      else quest.extension.completionEffects.splice(Number(button.dataset.index), 1);
      saveWorkspace();
      render();
      return true;
    }
    case "add-effect": addEffect(button.dataset.scope ?? "standard"); return true;
    case "add-fetch-item": {
      const quest = currentQuest();
      if (!quest) return true;
      const index = quest.extension.fetchItems.length + 1;
      quest.extension.fetchItems.push({ id: "item-" + index, displayName: "", count: 1 });
      saveWorkspace(); render(); return true;
    }
    case "remove-fetch-item": {
      const quest = currentQuest();
      if (!quest) return true;
      quest.extension.fetchItems.splice(Number(button.dataset.index), 1);
      quest.definition.itemId = quest.extension.fetchItems[0]?.id ?? "";
      saveWorkspace(); render(); return true;
    }
    case "add-battle-target": {
      const quest = currentQuest();
      if (!quest) return true;
      const index = quest.extension.battleTargets.length + 1;
      quest.extension.battleTargets.push({ id: uniqueId("battle-" + index, quest.extension.battleTargets.map(item => item.id), "battle"), label: "Battle " + index, nodeKind: "Battle", floorOffset: 0, armyId: "" });
      saveWorkspace(); render(); return true;
    }
    case "remove-battle-target": {
      const quest = currentQuest();
      if (!quest) return true;
      quest.extension.battleTargets.splice(Number(button.dataset.index), 1);
      if (Number(button.dataset.index) === 0 && quest.extension.battleTargets[0]) {
        quest.definition.targetNodeKind = quest.extension.battleTargets[0].nodeKind;
        quest.definition.targetFloorOffset = quest.extension.battleTargets[0].floorOffset;
      }
      saveWorkspace(); render(); return true;
    }
    case "add-minimum-distance": {
      const quest = currentQuest();
      if (!quest) return true;
      quest.extension.minimumNodeDistances.push({ id: createKey("distance-rule"), fromNodeKind: "QuestStart", toNodeKind: "Battle", minimumHops: 1 });
      saveWorkspace(); render(); return true;
    }
    case "remove-minimum-distance": {
      const quest = currentQuest();
      if (!quest) return true;
      quest.extension.minimumNodeDistances.splice(Number(button.dataset.index), 1);
      saveWorkspace(); render(); return true;
    }
    case "add-selected-army-unit": addSelectedArmyUnit(); return true;
    case "replace-army-placement": replaceSelectedArmyUnit(); return true;
    case "add-configure-battlefield-effect": {
      const id = button.dataset.abilityId ?? "";
      const kind = button.dataset.kind;
      if (kind === "blessings" || kind === "curses") addAndConfigureArmyBattlefieldEffect(id, kind);
      return true;
    }
    case "configure-battlefield-effect": {
      const army = currentArmy();
      const id = button.dataset.abilityId ?? "";
      if (!army?.blessingIds.includes(id)) return true;
      if (button.dataset.kind === "blessings" || button.dataset.kind === "curses") {
        armyAbilityCategory = button.dataset.kind;
        armyAbilitySelections[button.dataset.kind] = id;
      }
      if (focusArmyBattlefieldEffect(id)) { render(); }
      return true;
    }
    case "close-cell-blessing-focus": selectedArmyBattlefieldEffectId = null; render(); return true;
    case "pick-cell-blessing-lane":
    case "toggle-cell-blessing-cell": {
      const army = currentArmy();
      const ability = armyCatalog.blessings.concat(armyCatalog.curses ?? []).find(item => item.id === selectedArmyBattlefieldEffectId);
      if (!army || !ability || ability.family !== "cell") return true;
      const mechanics = ability.mechanics ?? {};
      const rootId = String(mechanics.rootPersistentId ?? mechanics.persistentId ?? ability.id);
      army.cellBlessingPicks ??= [];
      let pick = army.cellBlessingPicks.find(item => item.rootId === rootId);
      if (!pick) { pick = { rootId, lane: -1, cells: [], locked: false, baneCells: [] }; army.cellBlessingPicks.push(pick); }
      if (button.dataset.action === "pick-cell-blessing-lane") {
        pick.lane = Number(button.dataset.y);
        pick.locked = true;
        pick.cells = [];
      } else {
        const field = selectedArmyCellRegion === "boon" ? "cells" : "baneCells";
        const cells = pick[field];
        const x = Number(button.dataset.x), y = Number(button.dataset.y);
        const index = cells.findIndex(cell => cell.x === x && cell.y === y);
        if (index >= 0) cells.splice(index, 1);
        else {
          const capacity = Number(selectedArmyCellRegion === "boon" ? mechanics.cellCount ?? 1 : mechanics.baneCellCount ?? 1);
          if (cells.length >= capacity) { showToast("This effect targets " + capacity + (capacity === 1 ? " field." : " fields."), "warning"); return true; }
          if (selectedArmyCellRegion === "bane" && pick.cells.some(cell => cell.x === x && cell.y === y)) { showToast("The blessing and bane fields cannot overlap.", "warning"); return true; }
          cells.push({ x, y });
        }
        const boonReady = String(mechanics.rule) !== "RandomCells" || pick.cells.length === Number(mechanics.cellCount ?? 1);
        const baneReady = String(mechanics.baneRule) !== "RandomCells" || pick.baneCells.length === Number(mechanics.baneCellCount ?? 1);
        pick.locked = boonReady && baneReady;
      }
      saveWorkspace(); render(); return true;
    }
    case "save-package":
      saveWorkspace();
      if (isScratch()) {
        const status = document.querySelector<HTMLElement>("#save-status");
        if (status) status.textContent = "Saved locally";
        return true;
      }
      syncDraft();
      void Promise.resolve(mountOptions?.onSave()).then(message => {
        render();
        const status = document.querySelector<HTMLElement>("#save-status");
        if (status && message) status.textContent = message;
      }).catch(error => {
        const status = document.querySelector<HTMLElement>("#save-status");
        if (status) status.textContent = error instanceof Error ? error.message : "Save failed.";
      });
      return true;
    case "publish-package":
      saveWorkspace();
      syncDraft();
      void Promise.resolve(mountOptions?.onPublish?.()).then(message => {
        const status = document.querySelector<HTMLElement>("#save-status");
        if (status && message) status.textContent = message;
      });
      return true;
    case "toggle-context":
      contextCollapsed = !contextCollapsed;
      root!.querySelector(".app-layout")?.classList.toggle("context-collapsed", contextCollapsed);
      return true;
    case "context-toggle": {
      const id = button.dataset.group ?? "";
      const children = root!.querySelector<HTMLElement>('[data-context-group="' + id + '"]');
      if (!children) return true;
      children.hidden = !children.hidden;
      setContextGroupFolded(id, children.hidden);
      const toggle = button;
      toggle.classList.toggle("is-open", !children.hidden);
      toggle.setAttribute("aria-expanded", String(!children.hidden));
      const caret = toggle.querySelector<HTMLElement>(".context-caret");
      if (caret) caret.textContent = children.hidden ? "▸" : "▾";
      // Record headers (mission/quest) also open their editor, like leaf entries.
      const recordKey = button.dataset.key ?? "";
      const recordSection = button.dataset.section ?? "";
      if (recordKey && recordSection) {
        const tab = mountOptions?.tabs?.find(item => item.key === recordKey && item.section === recordSection);
        saveWorkspace();
        if (tab) mountOptions?.onSwitchTab?.(tab.section, tab.key, tab.step, tab.mode);
        else mountOptions?.onSwitchTab?.(recordSection, recordKey);
      }
      return true;
    }
    case "editor-switch-tab": {
      const key = button.dataset.key ?? "";
      const tab = mountOptions?.tabs?.find(item => item.key === key);
      if (tab) {
        saveWorkspace();
        mountOptions?.onSwitchTab?.(tab.section, tab.key, tab.step, tab.mode);
      } else if (key && button.dataset.section) {
        saveWorkspace();
        mountOptions?.onSwitchTab?.(button.dataset.section, key);
      }
      return true;
    }
    case "editor-close-tab":
      mountOptions?.onCloseTab?.(button.dataset.key ?? "");
      return true;
    case "exit-discard": {
      if (mountOptions?.onExitDiscard) {
        mountOptions.onExitDiscard();
        return true;
      }
      const section = workspace.selectedType;
      const key = workspace.selectedKey;
      if (section && key) mountOptions?.onDiscardRecord?.(section, key);
      mountOptions?.onBack();
      return true;
    }
    case "exit-save":
      saveWorkspace();
      syncDraft();
      void Promise.resolve(mountOptions?.onSave?.()).then(() => mountOptions?.onBack?.());
      return true;
    case "open-content-editor":
      saveWorkspace();
      syncDraft();
      mountOptions?.onBack();
      return true;
    case "assign-to-set":
      saveWorkspace();
      mountOptions?.onAssign?.();
      return true;
    case "open-transfer": document.querySelector<HTMLDialogElement>("#transfer-dialog")?.showModal(); return true;
    case "export-active": exportActive(); return true;
    case "export-package": void exportPackage(); return true;
    case "bridge-sign-out":
      getBridgeActions()?.signOut();
      return true;
    case "jump-section": {
      const section = (button.dataset.section ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
      focusedAdvancedSection = section;
      root!.querySelector<HTMLElement>("#" + section)?.scrollIntoView?.({ behavior: "smooth", block: "start" });
      return true;
    }
    case "open-content-picker": {
      const picker = document.querySelector<HTMLDialogElement>("#content-picker-dialog");
      if (picker && typeof picker.showModal === "function") picker.showModal();
      else picker?.setAttribute("open", "");
      return true;
    }
    case "close-content-picker": {
      const picker = document.querySelector<HTMLDialogElement>("#content-picker-dialog");
      if (picker && typeof picker.close === "function") picker.close();
      else picker?.removeAttribute("open");
      return true;
    }
    case "delete-active": {
      const dialogue = currentDialogue();
      const quest = currentQuest();
      const army = currentArmy();
      const mission = currentMission();
      deleteCandidate = dialogue ? { type: "dialogue", key: dialogue.key } :
        quest ? { type: "quest", key: quest.key } : army ? { type: "army", key: army.key } : mission ? { type: "mission", key: mission.key } : null;
      document.querySelector<HTMLDialogElement>("#confirm-dialog")?.showModal();
      return true;
    }
    case "toggle-sidebar": {
      if (window.innerWidth <= 900) {
        const sidebar = root!.querySelector<HTMLElement>(".sidebar");
        setMobileSidebarOpen(!(sidebar?.classList.contains("is-open") ?? false));
      } else {
        sidebarCollapsed = !sidebarCollapsed;
        root!.querySelector<HTMLElement>(".app-layout")?.classList.toggle("is-sidebar-collapsed", sidebarCollapsed);
        const sidebarToggle = root!.querySelector<HTMLButtonElement>(".sidebar-collapse-button");
        if (sidebarToggle) {
          sidebarToggle.setAttribute("aria-expanded", String(!sidebarCollapsed));
          sidebarToggle.setAttribute("aria-label", sidebarCollapsed ? "Show sidebar" : "Collapse sidebar");
          sidebarToggle.title = sidebarCollapsed ? "Show sidebar" : "Collapse sidebar";
          sidebarToggle.textContent = sidebarCollapsed ? "›" : "‹";
        }
      }
      persistEditorSession();
      return true;
    }
    default: return false;
  }
}

/** Builds the handler context over the shell's live state (fresh per dispatch). */
function editorContext(): EditorContext {
  return {
    workspace,
    roster,
    armyCatalog,
    root: root!,
    editorMode,
    get activeEditorStep() { return activeEditorStep; },
    set activeEditorStep(value) { activeEditorStep = value; },
    get armyCatalogKind() { return armyCatalogKind; },
    set armyCatalogKind(value) { armyCatalogKind = value; },
    get armyAbilityCategory() { return armyAbilityCategory; },
    set armyAbilityCategory(value) { armyAbilityCategory = value; },
    armyAbilityFilters,
    armyAbilitySelections,
    get selectedArmyPlacementId() { return selectedArmyPlacementId; },
    set selectedArmyPlacementId(value) { selectedArmyPlacementId = value; },
    get selectedArmyBattlefieldEffectId() { return selectedArmyBattlefieldEffectId; },
    set selectedArmyBattlefieldEffectId(value) { selectedArmyBattlefieldEffectId = value; },
    get selectedArmyCellRegion() { return selectedArmyCellRegion; },
    set selectedArmyCellRegion(value) { selectedArmyCellRegion = value; },
    get selectedMissionFloorId() { return selectedMissionFloorId; },
    set selectedMissionFloorId(value) { selectedMissionFloorId = value; },
    get selectedMissionNodeId() { return selectedMissionNodeId; },
    set selectedMissionNodeId(value) { selectedMissionNodeId = value; },
    get selectedMissionEventId() { return selectedMissionEventId; },
    set selectedMissionEventId(value) { selectedMissionEventId = value; },
    get selectedMissionRouteId() { return selectedMissionRouteId; },
    set selectedMissionRouteId(value) { selectedMissionRouteId = value; },
    get missionInteractionMode() { return missionInteractionMode; },
    set missionInteractionMode(value) { missionInteractionMode = value; },
    get missionNodeKindDraft() { return missionNodeKindDraft; },
    set missionNodeKindDraft(value) { missionNodeKindDraft = value; },
    get missionAddMenuOpen() { return missionAddMenuOpen; },
    set missionAddMenuOpen(value) { missionAddMenuOpen = value; },
    get pendingMissionPlugFromId() { return pendingMissionPlugFromId; },
    set pendingMissionPlugFromId(value) { pendingMissionPlugFromId = value; },
    currentArmy: () => currentArmy(),
    currentQuest: () => currentQuest(),
    currentDialogue: () => currentDialogue(),
    currentMission: () => currentMission(),
    currentMissionFloor: mission => currentMissionFloor(mission),
    saveWorkspace: () => saveWorkspace(),
    render: () => render(),
    showToast: (message, tone) => showToast(message, tone),
    uniqueId: (value, existing, fallback) => uniqueId(value, existing, fallback),
    syncDraft: () => syncDraft(),
    schedulePersist: () => schedulePersist(),
    refreshDerivedView: () => refreshDerivedView(),
    onRecordEdited: () => {
      if (workspace.selectedType && workspace.selectedKey)
        mountOptions?.onRecordEdited?.(workspace.selectedType, workspace.selectedKey);
    },
    enterRelatedReturn: context => relatedReturnContexts.enter(context),
    clearRelatedReturns: () => relatedReturnContexts.clear(),
    addSpeaker: nodeIndex => addSpeaker(editorContext(), nodeIndex),
    addNode: () => addNode(editorContext()),
    addDialogue: context => addDialogue(editorContext(), context),
    addQuest: context => addQuest(editorContext(), context),
    addArmy: context => addArmy(editorContext(), context),
    addMissionFloor: () => addMissionFloor(editorContext()),
    addMissionEvent: () => addMissionEvent(),
    openMissionEventDialog: eventId => openMissionEventDialog(eventId),
    openRelatedRecord: (type, key, context) => openRelatedRecord(editorContext(), type, key, context),
    missionRelatedContext: (target, includeQuestInPool) => missionRelatedContext(editorContext(), target, includeQuestInPool),
    questRelatedContext: (target, battleTargetId) => questRelatedContext(editorContext(), target, battleTargetId),
    questDialogueContext: slot => questDialogueContext(editorContext(), slot),
    moveArmyPlacementTo: (placementId, x, y) => moveArmyPlacementTo(placementId, x, y),
    addArmyUnitAt: (x, y, unitId) => addArmyUnitAt(x, y, unitId),
    selectedArmyPickerLevelId: () => selectedArmyPickerLevelId(),
    addArmyAbility: kind => addArmyAbility(kind),
    addSelectedArmyUnitSpell: () => addSelectedArmyUnitSpell(),
    handleMissionCell: (x, y) => handleMissionCell(x, y),
    selectMissionNode: nodeId => selectMissionNode(nodeId),
    activeDialogueGraph: () => activeDialogueGraph
  };
}

function onAction(button: HTMLButtonElement): void {
  const action = button.dataset.action;
  const ctx = editorContext();
  if (onArmyAction(ctx, button, action)) return;
  if (onDialogueAction(ctx, button, action)) return;
  if (onMissionAction(ctx, button, action)) return;
  if (onQuestAction(ctx, button, action)) return;
  onChromeAction(button, action);
}


root.addEventListener("input", event => {
  const element = event.target;
  if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
    if (element instanceof HTMLInputElement && element.dataset.missionQuestFilter) {
      const query = element.value.trim().toLocaleLowerCase();
      const selector = element.dataset.missionQuestFilter === "floor"
        ? ".mission-floor-quest-options .mission-quest-chip"
        : ".mission-quest-pool-list .mission-quest-row";
      root!.querySelectorAll<HTMLElement>(selector).forEach(row => {
        row.hidden = !row.textContent!.toLocaleLowerCase().includes(query);
      });
      return;
    }
    bindField(editorContext(), element);
  }
});

root.addEventListener("keydown", event => {
  if (editorMode !== "guided" || event.key !== "Enter" || event.isComposing || event.shiftKey) return;
  const element = event.target;
  if (element instanceof HTMLTextAreaElement) {
    event.preventDefault();
    focusNextGuidedField(element);
    return;
  }
  if (!(element instanceof HTMLInputElement) || ["checkbox", "radio", "file", "button", "submit"].includes(element.type)) return;
  event.preventDefault();
  focusNextGuidedField(element);
});

root.addEventListener("change", event => {
  const element = event.target;
  if (!(element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement || element instanceof HTMLSelectElement)) return;
  if (element instanceof HTMLSelectElement && element.id === "army-unit-picker") {
    syncArmyLevelPicker(element.value);
    return;
  }
  if (element instanceof HTMLSelectElement && element.id === "army-level-picker") { updateArmyEntityPreview(); return; }
  if (element instanceof HTMLSelectElement && element.id === "army-spell-picker") { updateArmyAbilityPreview(element.id, "spells", "army-spell-preview"); return; }
  if (element instanceof HTMLSelectElement && element.id === "army-blessing-picker") { updateArmyAbilityPreview(element.id, "blessings", "army-blessing-preview"); return; }
  if (element instanceof HTMLSelectElement && element.id === "army-curse-picker") { updateArmyAbilityPreview(element.id, "curses", "army-curse-preview"); return; }
  if (element instanceof HTMLSelectElement && element.id === "army-unit-spell-picker") { updateArmyAbilityPreview(element.id, "spells", "army-unit-spell-preview"); return; }
  bindField(editorContext(), element);
  if (element.dataset.rerender === "true" || element instanceof HTMLInputElement && element.type === "checkbox") {
    if (editorMode === "guided" && element instanceof HTMLSelectElement) prepareGuidedFocusAfterChange(element);
    render();
  } else if (editorMode === "guided" && element instanceof HTMLSelectElement) {
    focusNextGuidedField(element);
  }
});

root.addEventListener("click", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (suppressArmyClick && target.closest("[data-army-placement]")) {
    suppressArmyClick = false;
    event.preventDefault();
    return;
  }
  if (editorMode === "guided" && !guidedContextUnlocked && target instanceof Element) {
    const focusArea = target.closest(".mission-node-focus, .mission-random-settings, .guided-step-screen, .army-focus-panel, .army-guided-position, .army-guided-units, .guided-title-content, .editor-transfer-bar");
    if (!focusArea) {
      guidedContextUnlocked = true;
      setGuidedContextUnmuted(true);
      const guided = root!.querySelector<HTMLElement>(".guided-editor") ?? root!.querySelector<HTMLElement>(".app-shell");
      guided?.classList.add("guided-context-unmuted");
    }
  }
  const button = target.closest<HTMLButtonElement>("[data-action]");
  if (button) { onAction(button); return; }
  if (target.closest("[data-mission-port]")) return;
  const route = target.closest<SVGElement>("[data-mission-route-id]");
  if (route) {
    selectedMissionRouteId = route.getAttribute("data-mission-route-id");
    render();
    return;
  }
  const canvas = target.closest<HTMLElement>("[data-mission-canvas]");
  if (!canvas) return;
  if (missionInteractionMode !== "add") {
    // Clicking empty map space deselects a route (and its delete button).
    if (selectedMissionRouteId) { selectedMissionRouteId = null; render(); }
    return;
  }
  const rect = canvas.getBoundingClientRect();
  const snap = Number(canvas.dataset.snap ?? 120);
  const x = Math.round((event.clientX - rect.left - Number(canvas.dataset.offsetX ?? 0)) / snap);
  const y = Math.round((event.clientY - rect.top - Number(canvas.dataset.offsetY ?? 0)) / snap);
  handleMissionCell(x, y);
});

root.addEventListener("pointerdown", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const armyPlacement = target.closest<HTMLElement>("[data-army-placement]");
  if (armyPlacement && event.button === 0 && armyPlacement.dataset.placementId) {
    armyDragDraft = { placementId: armyPlacement.dataset.placementId, startX: event.clientX, startY: event.clientY, pointerId: event.pointerId, dragging: false };
  }
  const port = target.closest<HTMLElement>('[data-mission-port="output"]');
  if (!port || missionInteractionMode === "add") return;
  pendingMissionPlugFromId = port.dataset.nodeId ?? null;
  if (!pendingMissionPlugFromId) return;
  missionPlugDownX = event.clientX;
  missionPlugDownY = event.clientY;
  port.closest<HTMLElement>("[data-mission-node]")?.classList.add("is-route-source");
  event.preventDefault();
  updateMissionPlugDraft(event.clientX, event.clientY);
});

let linkedContextKey: string | null = null;
let linkedMapKey: string | null = null;
function setLinkedContext(key: string | null): void {
  if (linkedContextKey === key) return;
  if (linkedContextKey)
    root!.querySelectorAll('.context-sidebar [data-key="' + linkedContextKey + '"]').forEach(element => element.classList.remove("is-linked"));
  linkedContextKey = key;
  if (!key) return;
  root!.querySelectorAll('.context-sidebar [data-key="' + key + '"]').forEach(element => {
    element.classList.add("is-linked");
    element.scrollIntoView({ block: "nearest" });
  });
}

root.addEventListener("mouseover", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const nodeElement = target.closest<HTMLElement>("[data-mission-node]");
  if (nodeElement) {
    setLinkedMapNodes(null);
    const node = currentMission()?.floors.flatMap(floor => floor.nodes).find(item => item.id === nodeElement.dataset.nodeId);
    if (!node) return;
    let key: string | null = null;
    if (node.kind === "Quest" && node.questId)
      key = workspace.quests.find(item => item.definition.id === node.questId)?.key ?? null;
    else if ((node.kind === "Battle" || node.kind === "Boss") && node.armyId)
      key = workspace.armies.find(item => item.id === node.armyId || item.key === node.armyId)?.key ?? null;
    setLinkedContext(key);
    return;
  }
  const contextEntry = target.closest<HTMLElement>(".context-sidebar [data-key]");
  if (contextEntry) {
    setLinkedContext(null);
    setLinkedMapNodes(contextEntry.dataset.key ?? null);
    return;
  }
  setLinkedContext(null);
  setLinkedMapNodes(null);
});

function setLinkedMapNodes(key: string | null): void {
  if (linkedMapKey === key) return;
  root!.querySelectorAll("[data-mission-node].is-linked").forEach(element => element.classList.remove("is-linked"));
  linkedMapKey = key;
  if (!key) return;
  const mission = currentMission();
  if (!mission) return;
  const quest = workspace.quests.find(item => item.key === key);
  const army = workspace.armies.find(item => item.key === key);
  if (!quest && !army) return;
  const nodeIds = new Set<string>();
  for (const floor of mission.floors) for (const node of floor.nodes) {
    if (quest && node.kind === "Quest" && node.questId === quest.definition.id) nodeIds.add(node.id);
    if (army && (node.kind === "Battle" || node.kind === "Boss") && node.armyId && (army.id === node.armyId || army.key === node.armyId)) nodeIds.add(node.id);
  }
  root!.querySelectorAll<HTMLElement>("[data-mission-node]").forEach(element => {
    if (element.dataset.nodeId && nodeIds.has(element.dataset.nodeId)) element.classList.add("is-linked");
  });
}

root.addEventListener("mouseout", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const related = event.relatedTarget;
  const nodeElement = target.closest<HTMLElement>("[data-mission-node]");
  if (nodeElement && !(related instanceof Element && nodeElement.contains(related)))
    setLinkedContext(null);
  const contextEntry = target.closest<HTMLElement>(".context-sidebar [data-key]");
  if (contextEntry && !(related instanceof Element && contextEntry.contains(related)))
    setLinkedMapNodes(null);
});

root.addEventListener("pointermove", event => {
  if (armyDragDraft && armyDragDraft.pointerId === event.pointerId) {
    if (!armyDragDraft.dragging && Math.hypot(event.clientX - armyDragDraft.startX, event.clientY - armyDragDraft.startY) > 6) {
      armyDragDraft.dragging = true;
      root!.querySelector("[data-army-grid]")?.classList.add("is-army-dragging");
    }
    if (armyDragDraft.dragging) {
      root!.querySelectorAll(".army-grid-cell.is-drop-target").forEach(cell => cell.classList.remove("is-drop-target"));
      root!.querySelectorAll(".army-grid-placement.is-swap-target").forEach(placement => placement.classList.remove("is-swap-target"));
      const cell = armyCellAtPoint(event.clientX, event.clientY);
      if (cell) {
        const army = currentArmy();
        const occupant = army ? armyPlacementAtCell(armyCatalog, army, cell.x, cell.y, armyDragDraft.placementId) : undefined;
        if (occupant) {
          Array.from(root!.querySelectorAll<HTMLElement>("[data-army-placement]")).find(placement => placement.dataset.placementId === occupant.id)?.classList.add("is-swap-target");
        } else {
          root!.querySelector<HTMLElement>('[data-army-cell][data-x="' + cell.x + '"][data-y="' + cell.y + '"]')?.classList.add("is-drop-target");
        }
      }
    }
  }
  if (pendingMissionPlugFromId) {
    // Only a real drag (not a plain click on the plug) drops any route selection.
    if (Math.hypot(event.clientX - missionPlugDownX, event.clientY - missionPlugDownY) > 6) selectedMissionRouteId = null;
    updateMissionPlugDraft(event.clientX, event.clientY);
  }
});

document.addEventListener("pointerup", event => {
  const armyDraft = armyDragDraft;
  if (armyDraft && armyDraft.pointerId === event.pointerId) {
    armyDragDraft = null;
    root!.querySelector("[data-army-grid]")?.classList.remove("is-army-dragging");
    root!.querySelectorAll(".army-grid-cell.is-drop-target").forEach(cell => cell.classList.remove("is-drop-target"));
    root!.querySelectorAll(".army-grid-placement.is-swap-target").forEach(placement => placement.classList.remove("is-swap-target"));
    if (armyDraft.dragging) {
      suppressArmyClick = true;
      window.setTimeout(() => { suppressArmyClick = false; }, 0);
      const cell = armyCellAtPoint(event.clientX, event.clientY);
      if (cell) moveArmyPlacementTo(armyDraft.placementId, cell.x, cell.y);
    }
  }
  const fromNodeId = pendingMissionPlugFromId;
  if (!fromNodeId) return;
  const target = event.target;
  const port = target instanceof Element ? target.closest<HTMLElement>('[data-mission-port="input"]') : null;
  const toNodeId = port?.dataset.nodeId ?? null;
  pendingMissionPlugFromId = null;
  clearMissionPlugDraft();
  if (!toNodeId) return;
  if (fromNodeId === toNodeId) {
    // A plain click on the plug (no drag) is a silent cancel, not an error.
    if (Math.hypot(event.clientX - missionPlugDownX, event.clientY - missionPlugDownY) > 6)
      showToast("Drop the plug on a different node.", "warning");
    return;
  }
  connectMissionPlugs(fromNodeId, toNodeId);
});

root.addEventListener("keydown", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (event.key === "Escape" && (selectedMissionRouteId || pendingMissionPlugFromId)) {
    selectedMissionRouteId = null;
    pendingMissionPlugFromId = null;
    clearMissionPlugDraft();
    render();
    return;
  }
  if (!target.matches("[data-mission-route-id]") || !["Enter", " "].includes(event.key)) return;
  event.preventDefault();
  selectedMissionRouteId = target.getAttribute("data-mission-route-id");
  render();
});

root.addEventListener("dragstart", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest("[data-mission-port]")) { event.preventDefault(); return; }
  const node = target.closest<HTMLElement>("[data-mission-node]");
  if (!node || !event.dataTransfer) return;
  event.dataTransfer.setData("text/plain", node.dataset.nodeId ?? "");
  event.dataTransfer.effectAllowed = "move";
});

root.addEventListener("dragover", event => {
  const target = event.target;
  if (!(target instanceof Element) || !target.closest("[data-mission-canvas]")) return;
  event.preventDefault();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
});

root.addEventListener("drop", event => {
  const target = event.target;
  if (!(target instanceof Element)) return;
  const canvas = target.closest<HTMLElement>("[data-mission-canvas]");
  const nodeId = event.dataTransfer?.getData("text/plain");
  if (!canvas || !nodeId) return;
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const snap = Number(canvas.dataset.snap ?? 120);
  const x = Math.round((event.clientX - rect.left - Number(canvas.dataset.offsetX ?? 0)) / snap);
  const y = Math.round((event.clientY - rect.top - Number(canvas.dataset.offsetY ?? 0)) / snap);
  moveMissionNodeTo(nodeId, x, y);
});

root.addEventListener("change", event => {
  const element = event.target;
  if (element instanceof HTMLInputElement && element.id === "transfer-file" && element.files?.[0]) {
    void importFile(element.files[0]);
  }
});

window.addEventListener("beforeunload", () => { saveWorkspace(); persistEditorSession(); });



