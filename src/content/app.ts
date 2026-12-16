import "./app.css";
import {
  canCreateSets, canDeleteSets, canEditSet, canPublish, canPublishForSet, getBridgeActions,
  getBridgeDisplayName, getBridgeRole, getBridgeUserId, TEAM_MISSIONS_SET_ID
} from "../bridge-context";
import {
  createSetRequest, isDraftConflict, saveDraftRequest
} from "./endpoints";
import { emptyContentSet, namedRef } from "./factory";
import { escapeHtml } from "./html";
import { withDeadline } from "../request-timeout";
import { APP_VERSION } from "./version";
import { loadSession, type EditorTabState, type LastEdited, type PendingEdit } from "./session";
import { gameCapabilitiesSchema } from "./zod";
import type { ContentSetDocument, GameCapabilities } from "./types";
import { validateContentSet, reasonForIssue, type ValidationResult } from "./validation";
import {
  clearWorkspace, hasUnsyncedWorkspace, isWorkspace, loadScratchWorkspace, loadWorkspace, markWorkspaceSynced,
  saveScratchWorkspace, SCRATCH_WORKSPACE
} from "../editor/workspace-store";
import { workspaceToDraft } from "../editor/convert";
import { createMissionFloor } from "../editor/mission-domain";
import {
  activeArmyJson, activeMissionJson, activeDialogueJson, activeQuestJson,
  parseImportedJson, decodeZipText, MAX_IMPORT_FILE_BYTES
} from "../editor/export";
import { readStoredZip } from "../editor/zip";
import {
  SECTIONS, SECTION_LABELS, SECTION_SINGULAR, localKey, isEmptyDraft, normalizeDraftReporting,
  normalizeDraftSettings, storage, pruneStaleDrafts, syncSession, writeSession, persistLocal, showToast,
  RequestError, requestJson, fetchPublishedAsDraft,
  resetSetFromCloud, flashStatus, saveDraft, publishDraft, refreshSets
} from "./draft-flows";
import { diffDraftRecords, revertDraftRecord } from "./change-tracking";
import { reloadForStaleChunk } from "../stale-chunk";
import type { Workspace } from "../editor/model";
import { createKey } from "../editor/model";
import { normalizeArmy, normalizeDialogue, normalizeMission, normalizeQuest } from "../editor/import-normalizers";

export interface SetSummary {
  setId: string;
  name?: string;
  kind?: "missions" | "data";
  draftVersion: number;
  publishedPackageId?: string;
  updatedAt?: string;
  createdBy?: string;
  createdAt?: string;
  lastEditedBy?: string;
  lastEditedAt?: string;
  lastPublishedBy?: string;
  lastPublishedAt?: string;
}

interface RecordAudit {
  section: string;
  recordId: string;
  editedBy?: string;
  editedAt?: string;
}

interface SetAudit {
  createdBy?: string;
  createdAt?: string;
  lastEditedBy?: string;
  lastEditedAt?: string;
  lastPublishedBy?: string;
  lastPublishedAt?: string;
  records?: RecordAudit[];
}

export interface AppState {
  capabilities: GameCapabilities;
  sets: SetSummary[];
  view: "browser" | "set";
  activeSection: DetailSection;
  setId: string;
  draft: ContentSetDocument;
  draftVersion: number;
  publishedPackageId?: string;
  status: string;
  validation: ValidationResult;
  help: boolean;
  savedAt: string | null;
  lastEdited: LastEdited | null;
  recent: LastEdited[];
  pending: PendingEdit[];
  unpublished: string[];
  tabs: Record<string, EditorTabState[]>;
  dirty: boolean;
  baseline: ContentSetDocument | null;
  audit?: SetAudit;
}

export type DetailSection = "missions" | "quests" | "armies" | "dialogues";
/** Hash routes keep screens, records and guided steps usable with browser Back/Forward. */
type AppRoute =
  | { kind: "browser" }
  | { kind: "set"; setId: string }
  | { kind: "editor"; workspace: string; section?: DetailSection; key?: string; step?: number; mode?: "guided" | "full" };

let routeHash = "#/";
let restoringRoute = false;
let popStateBound = false;
let appContainer: HTMLElement | null = null;
let appState: AppState | null = null;
let activeEditorRoute: Extract<AppRoute, { kind: "editor" }> | null = null;
let editorMountPending = false;

function routeHashOf(route: AppRoute): string {
  if (route.kind === "browser") return "#/";
  if (route.kind === "set") return "#/set/" + encodeURIComponent(route.setId);
  const base = "#/edit/" + encodeURIComponent(route.workspace) +
    (route.section && route.key ? "/" + encodeURIComponent(route.section) + "/" + encodeURIComponent(route.key) : "");
  const query = new URLSearchParams();
  if (route.step !== undefined) query.set("step", String(route.step));
  if (route.mode) query.set("mode", route.mode);
  return query.toString() ? base + "?" + query.toString() : base;
}

function parseRouteHash(hash: string): AppRoute | null {
  const [path, queryString] = hash.replace(/^#\/?/, "").split("?");
  const parts = path.split("/").filter(Boolean);
  let decoded: string[];
  try { decoded = parts.map(decodeURIComponent); } catch { return null; }
  const query = new URLSearchParams(queryString ?? "");
  const step = query.has("step") ? Number(query.get("step")) : undefined;
  const mode = query.get("mode");
  if (decoded.length === 0) return { kind: "browser" };
  if (decoded[0] === "set" && decoded[1]) return { kind: "set", setId: decoded[1] };
  if (decoded[0] === "edit" && decoded[1]) {
    const section = decoded[2];
    if (section && !SECTIONS.includes(section as DetailSection)) return null;
    return {
      kind: "editor", workspace: decoded[1],
      section: section as DetailSection | undefined,
      key: decoded[3],
      step: step !== undefined && Number.isFinite(step) ? Math.max(0, step) : undefined,
      mode: mode === "guided" || mode === "full" ? mode : undefined
    };
  }
  return null;
}

/** Records a navigation. Restoration from popstate never pushes. */
function pushRoute(route: AppRoute): void {
  if (restoringRoute) return;
  const hash = routeHashOf(route);
  if (hash === routeHash) return;
  routeHash = hash;
  history.pushState(null, "", hash);
}

/** Adds step/mode to the entry just created for a freshly mounted editor. */
function replaceRoute(route: AppRoute): void {
  if (restoringRoute) return;
  const hash = routeHashOf(route);
  if (hash === routeHash) return;
  routeHash = hash;
  history.replaceState(null, "", hash);
}

function editorNavigation(route: Extract<AppRoute, { kind: "editor" }>, navigation: { step: number; mode: "guided" | "full" }): void {
  const withNav = { ...(activeEditorRoute ?? route), step: navigation.step, mode: navigation.mode };
  activeEditorRoute = withNav;
  if (editorMountPending) {
    editorMountPending = false;
    replaceRoute(withNav);
  } else pushRoute(withNav);
}












async function loadCapabilities(): Promise<GameCapabilities> {
  let raw: unknown;
  let fromBridge = true;
  try {
    raw = await requestJson<unknown>("/v1/editor/capabilities");
  } catch {
    fromBridge = false;
  }
  let parsed = gameCapabilitiesSchema.safeParse(raw);
  if (!parsed.success && fromBridge) {
    // The backend may still serve an older manifest; fall back to the bundled copy.
    try {
      const response = await withDeadline(signal =>
        fetch("./game-capabilities.json", { cache: "no-cache", signal }), 10_000);
      if (response.ok) {
        const bundled = gameCapabilitiesSchema.safeParse(await response.json());
        if (bundled.success) { raw = bundled.data; parsed = bundled; fromBridge = false; }
      }
    } catch {
      // Keep the original parse error below.
    }
  }
  if (!parsed.success)
    throw new Error("The capability manifest is invalid: " + (parsed.error.issues[0]?.message ?? "unknown shape"));
  const capabilities = parsed.data;
  if (fromBridge) {
    // The Bridge can serve an older manifest that predates level-2 unit ids.
    // Union in the bundled catalog's ids so valid authored refs still resolve;
    // genuinely unknown ids are still rejected by validation.
    try {
      const bundledResponse = await withDeadline(signal =>
        fetch("./game-capabilities.json", { cache: "no-cache", signal }), 10_000);
      if (bundledResponse.ok) {
        const bundled = gameCapabilitiesSchema.safeParse(await bundledResponse.json());
        if (bundled.success) {
          const keys: Array<keyof GameCapabilities["ids"]> = ["units", "blessings", "curses", "spells", "factions"];
          for (const key of keys)
            capabilities.ids[key] = [...new Set([...capabilities.ids[key], ...bundled.data.ids[key]])];
        }
      }
    } catch {
      // Keep the authoritative Bridge ids when the bundled copy is unavailable.
    }
  }
  return capabilities;
}

function newMission(id: string, name: string, capabilities: GameCapabilities): ContentSetDocument["missions"][number] {
  return {
    schemaVersion: 2, id, name: { default: name, locales: {} }, description: { default: "", locales: {} },
    boardPreviewUnitId: namedRef(capabilities.ids.units[0] ?? "unknown-unit"),
    questIds: [],
    floors: [{
      id: "floor-1", number: 1, mode: capabilities.enums.floorMode[0], questPoolMode: "mission",
      questPoolIds: [], shopPoolMode: "mission", shopPoolKinds: [capabilities.enums.shopPoolKind[0]],
      shopLevel: 1, randomSettings: { nodeCount: 12, questNodeCount: 2, shopNodeCount: 3 },
      nodes: [], routes: []
    }],
    events: [],
    settings: {
      startingLives: 3, startingSardines: 10, startingNodeCount: 12,
      playerFactionId: namedRef(capabilities.ids.factions[0] ?? "unknown-faction"),
      factionSelectionEnabled: true, battleShopEnabled: true,
      shopPoolKinds: [capabilities.enums.shopPoolKind[0]],
      questNodeCountPerRandomFloor: 2, shopNodeCountPerRandomFloor: 3,
      nodeGrowthPerFloor: 2, continueWithGeneratedFloors: false,
      blessingsEnabled: true, restoreArmyAfterLoss: true,
      sardinePayoutEnabled: true, sardinePayoutBase: 10, sardinePayoutPerFloor: 1
    }
  };
}

function badge(summary: SetSummary): string {
  if (summary.publishedPackageId) return '<span class="set-badge published">Published</span>';
  if (summary.draftVersion > 0) return '<span class="set-badge draft">Draft v' + summary.draftVersion + "</span>";
  return '<span class="set-badge local">Local only</span>';
}

function entryCount(draft: ContentSetDocument, section: DetailSection): number {
  return draft[section].length;
}

function formatAuditTime(value?: string): string {
  if (!value) return "";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

function formatRelativeTime(timestamp: number | undefined): string {
  if (!timestamp) return "";
  const seconds = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return minutes + "m ago";
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + "h ago";
  const days = Math.floor(hours / 24);
  if (days < 7) return days + "d ago";
  return new Date(timestamp).toLocaleDateString();
}

function auditLine(summary?: { createdBy?: string; createdAt?: string; lastEditedBy?: string; lastEditedAt?: string; lastPublishedBy?: string; lastPublishedAt?: string; updatedAt?: string } | null): string {
  if (!summary) return "";
  const parts: string[] = [];
  if (summary.lastEditedBy) parts.push("Edited by " + summary.lastEditedBy + (summary.lastEditedAt ? " · " + formatAuditTime(summary.lastEditedAt) : ""));
  else if (summary.lastPublishedBy) parts.push("Published by " + summary.lastPublishedBy + (summary.lastPublishedAt ? " · " + formatAuditTime(summary.lastPublishedAt) : ""));
  else if (summary.createdBy) parts.push("Created by " + summary.createdBy + (summary.createdAt ? " · " + formatAuditTime(summary.createdAt) : ""));
  else if (summary.updatedAt) parts.push("Updated " + formatAuditTime(summary.updatedAt));
  return parts.join("");
}

function entryLabel(draft: ContentSetDocument, section: DetailSection, index: number): string {
  const item = draft[section][index] as unknown as Record<string, unknown> | undefined;
  if (!item) return "(missing)";
  if (section === "dialogues") return String((item.sequenceId as string) ?? "");
  const name = item.name ?? item.title;
  return String((name as { default?: string } | undefined)?.default ?? item.id ?? "");
}

function scratchRecords(): Array<{ section: DetailSection; key: string; label: string }> {
  const workspace = loadScratchWorkspace();
  const records: Array<{ section: DetailSection; key: string; label: string }> = [];
  for (const section of SECTIONS) {
    const items = workspace[section] as unknown as Array<Record<string, unknown>>;
    for (const item of items) {
      const key = String(item.key ?? "");
      const label = section === "dialogues"
        ? String((item.sequence as { sequenceId?: string } | undefined)?.sequenceId ?? key)
        : section === "quests"
          ? String((item.definition as { title?: string } | undefined)?.title ?? key)
          : String((item.name as string | undefined) ?? key);
      records.push({ section, key, label });
    }
  }
  return records;
}

function recordEdited(state: AppState, entry: LastEdited): void {
  // Opening a record refreshes recency order but must not fake an edit time.
  const previous = state.recent.find(item => item.workspace === entry.workspace && item.section === entry.section && item.key === entry.key);
  const stamped = { ...entry, editedAt: entry.editedAt ?? previous?.editedAt };
  state.lastEdited = stamped;
  const id = (item: LastEdited) => item.workspace + "|" + item.section + "|" + item.key;
  state.recent = [stamped, ...state.recent.filter(item => id(item) !== id(stamped))].slice(0, 5);
}

function syncEditorTabs(state: AppState, setId: string, tabs: EditorTabState[]): void {
  // Keep the existing array identity: the mounted editor holds a reference to it and
  // must see tab additions/closures on its next render without being remounted.
  const existing = state.tabs[setId];
  const limited = tabs.slice(-20);
  if (existing) existing.splice(0, existing.length, ...limited);
  else state.tabs = { ...state.tabs, [setId]: limited };
  syncSession(state);
}

/** Removes a closed tab from the mounted editor chrome without navigating away. */
function removeTabFromChrome(container: HTMLElement, section: string, key: string): void {
  container.querySelectorAll<HTMLElement>('[data-action="editor-close-tab"], .editor-tab')
    .forEach(element => {
      if (element.dataset.key === key && (element.dataset.section ?? "") === section) element.remove();
    });
}

async function openTabTarget(container: HTMLElement, state: AppState, setId: string, tab: EditorTabState): Promise<void> {
  if (setId === SCRATCH_WORKSPACE) {
    const workspace = loadScratchWorkspace();
    const index = (workspace[tab.section] as unknown as Array<{ key?: string }>).findIndex(item => item.key === tab.key);
    if (index < 0) return;
    await openEditor(container, state, { workspace: setId, section: tab.section, index, key: tab.key, label: tab.label, step: tab.step, mode: tab.mode });
    return;
  }
  const record = storage()[setId];
  const draft = record?.draft ?? state.draft;
  const items = draft[tab.section] as unknown as Array<{ id?: string; sequenceId?: string }>;
  const index = items.findIndex(item => (item.id ?? item.sequenceId) === tab.key);
  if (index < 0) return;
  state.setId = setId;
  state.draft = draft;
  state.draftVersion = record?.draftVersion ?? state.draftVersion;
  await openEditor(container, state, { workspace: setId, section: tab.section, index, key: tab.key, label: tab.label, step: tab.step, mode: tab.mode });
}

function addEditorTab(state: AppState, setId: string, tab: EditorTabState): void {
  const current = state.tabs[setId] ?? [];
  const index = current.findIndex(item => item.section === tab.section && item.key === tab.key);
  // An existing tab keeps its slot and its human label; only new records are appended.
  const next = index < 0 ? [...current, tab]
    : current.map((item, position) => position === index
      ? { ...item, ...tab, label: tab.label && tab.label !== tab.key ? tab.label : item.label }
      : item);
  syncEditorTabs(state, setId, next);
}

function updateActiveTab(state: AppState, setId: string, section: string, key: string, patch: Partial<EditorTabState>): void {
  const tabs = (state.tabs[setId] ?? []).map(item =>
    item.key === key && (item.section ?? "") === section ? { ...item, ...patch } : item);
  syncEditorTabs(state, setId, tabs);
}

function discardRecord(state: AppState, setId: string, section: string, key: string): void {
  const record = storage()[setId];
  if (!record) return;
  const sectionKey = section as DetailSection;
  const items = record.draft[sectionKey] as Array<{ id?: string; sequenceId?: string }>;
  const found = items.find(item => (item.id ?? item.sequenceId) === key);
  const recordId = found ? (found.id ?? found.sequenceId ?? key) : key;
  discardPendingRecord(state, { setId, workspace: setId, section: sectionKey, key: recordId, label: key });
}

function pendingKey(entry: PendingEdit): string {
  return entry.setId + "|" + entry.section + "|" + entry.key;
}

function markRecordEdited(state: AppState, workspaceId: string, section: string, key: string): void {
  const draftSection = section as DetailSection;
  const label = state.recent.find(item =>
    item.workspace === workspaceId && item.section === draftSection && item.key === key)?.label ?? key;
  const entry: PendingEdit = { setId: workspaceId, workspace: workspaceId, section: draftSection, key, label, editedAt: Date.now() };
  // Set-record pending is derived from the draft diff (see renderBrowser); only
  // scratch entries are tracked as session pending. Recent-order still updates.
  if (workspaceId === SCRATCH_WORKSPACE) {
    state.pending = [...state.pending.filter(item =>
      !(item.setId === workspaceId && item.section === section && item.key === key)), entry];
  }
  state.recent = [entry, ...state.recent.filter(item =>
    !(item.workspace === workspaceId && item.section === section && item.key === key))].slice(0, 5);
  state.lastEdited = entry;
  syncSession(state);
}

/** Dirty is always derived: the current draft differs from the last cloud-synced baseline. */
function refreshDirty(state: AppState): void {
  state.dirty = diffDraftRecords(state.baseline, state.draft).length > 0;
}

/** Actually reverts one record to its cloud-synced version (draft + workspace cache + session entry). */
function discardPendingRecord(state: AppState, entry: PendingEdit): void {
  const records = storage();
  const record = records[entry.setId];
  if (record) {
    const baseline = record.syncedDraft ?? record.draft;
    revertDraftRecord(record.draft, baseline, entry.section, entry.key);
    records[entry.setId] = record;
    try {
      localStorage.setItem(localKey(), JSON.stringify(records));
    } catch { /* advisory cache */ }
    clearWorkspace(entry.setId);
    if (state.setId === entry.setId) {
      state.draft = record.draft;
      state.validation = validateContentSet(state.draft, state.capabilities);
      refreshDirty(state);
    }
  }
  state.pending = state.pending.filter(item => pendingKey(item) !== pendingKey(entry));
  syncSession(state);
}




function recordExists(entry: LastEdited): boolean {
  if (entry.workspace === SCRATCH_WORKSPACE)
    return scratchRecords().some(record => record.section === entry.section && record.key === entry.key);
  const draft = storage()[entry.workspace]?.draft;
  if (!draft) return false;
  const items = draft[entry.section] as Array<{ id?: string; sequenceId?: string }>;
  return items.some(item => (item.id ?? item.sequenceId) === entry.key);
}


function renderBrowser(container: HTMLElement, state: AppState): void {
  pushRoute({ kind: "browser" });
  activeEditorRoute = null;
  state.view = "browser";
  const records = storage();
  const sets = [...state.sets];
  for (const [setId, record] of Object.entries(records))
    if (!sets.some(item => item.setId === setId))
      sets.push({
        setId, name: record.draft.set.name.default || setId, kind: record.draft.set.kind,
        draftVersion: record.draftVersion, publishedPackageId: record.publishedPackageId
      });
  const issueCounts = new Map<string, number>();
  for (const [recordSetId, record] of Object.entries(records)) {
    const count = validateContentSet(record.draft, state.capabilities).issues.length;
    if (count) issueCounts.set(recordSetId, count);
  }
  const setRow = (summary: SetSummary) => {
    const audit = auditLine(summary);
    const localRecord = records[summary.setId];
    const cloudNewer = !!localRecord && summary.draftVersion > localRecord.draftVersion;
    const counts = localRecord
      ? localRecord.draft.missions.length + " missions \u00b7 " + localRecord.draft.quests.length + " quests \u00b7 " +
        localRecord.draft.armies.length + " armies \u00b7 " + localRecord.draft.dialogues.length + " dialogues"
      : "";
    const subline = [counts, audit].filter(Boolean).join(" \u00b7 ");
    const issueCount = issueCounts.get(summary.setId) ?? 0;
    const unpublished = state.unpublished.includes(summary.setId);
    return '<div class="set-row" data-set-row data-search-text="' + escapeHtml(((summary.name || "") + " " + summary.setId).toLowerCase()) + '"><div class="set-row-main"><strong>' + escapeHtml(summary.name || summary.setId) + "</strong>" +
    (subline ? "<small>" + escapeHtml(subline) + "</small>" : "") + "</div>" +
    '<span class="set-badge">' + (summary.kind === "data" ? "Data" : "Missions") + "</span>" +
    badge(summary) +
    (unpublished ? '<span class="set-badge draft">Unpublished changes</span>' : "") +
    (cloudNewer ? '<span class="set-badge draft">Cloud draft newer</span>' : "") +
    (issueCount ? '<span class="set-badge draft" title="Validation issues \u2014 open the set to fix them">\u26a0 ' + issueCount + "</span>" : "") +
    '<button type="button" class="text-button icon-button" data-export-set="' + escapeHtml(summary.setId) +
    '" title="Export set JSON" aria-label="Export ' + escapeHtml(summary.setId) + '">\u21a7</button>' +
    (canEditSet(summary.setId)
      ? '<button type="button" class="text-button icon-button" data-rename="' + escapeHtml(summary.setId) +
        '" title="Rename set" aria-label="Rename ' + escapeHtml(summary.setId) + '">\u270e</button>'
      : "") +
    (canDeleteSets()
      ? '<button type="button" class="text-button icon-button danger-text" data-delete="' + escapeHtml(summary.setId) +
        '" title="Delete set" aria-label="Delete ' + escapeHtml(summary.setId) + '">\u2715</button>'
      : "") +
    '<button type="button" class="button button-outline" data-open="' + escapeHtml(summary.setId) + '">Open</button>' +
    (unpublished && canPublishForSet(summary.setId)
      ? '<button type="button" class="button button-primary" data-publish-set="' + escapeHtml(summary.setId) + '">Publish</button>'
      : "") +
    "</div>";
  };
  const setRows = (list: SetSummary[]) => list.length ? list.map(setRow).join("")
    : '<div class="set-empty">No sets yet.</div>';
  // Jump-back-in entries: unsaved diffs first (actionable), then stamped
  // recent edits, then plain recents, then scratch pending. Capped at five.
  const derivedPending: Array<PendingEdit & { changeKind: string }> = [];
  for (const [recordSetId, record] of Object.entries(records)) {
    const baseline = record.syncedDraft ?? record.draft;
    for (const change of diffDraftRecords(baseline, record.draft)) {
      if (change.section === "set") continue;
      derivedPending.push({
        setId: recordSetId, workspace: recordSetId, section: change.section,
        key: change.id, label: change.label, changeKind: change.kind
      });
    }
  }
  type JumpEntry = PendingEdit & { changeKind?: string };
  const jumpEntries: JumpEntry[] = [];
  const jumpSeen = new Set<string>();
  const pushJump = (entry: JumpEntry) => {
    const id = entry.workspace + "|" + entry.section + "|" + entry.key;
    if (jumpSeen.has(id)) return;
    jumpSeen.add(id);
    jumpEntries.push(entry);
  };
  for (const entry of derivedPending) pushJump(entry);
  const recentStamped = state.recent
    .filter(entry => entry.editedAt && recordExists(entry))
    .sort((a, b) => (b.editedAt ?? 0) - (a.editedAt ?? 0));
  for (const entry of recentStamped) pushJump({ ...entry, setId: entry.workspace });
  for (const entry of state.recent.filter(recordExists)) pushJump({ ...entry, setId: entry.workspace });
  for (const entry of state.pending.filter(entry => entry.setId === SCRATCH_WORKSPACE).filter(recordExists)) pushJump(entry);
  const jumpList = jumpEntries.slice(0, 5);
  const setNameOf = (setId: string) => sets.find(item => item.setId === setId)?.name || setId;
  const jumpRows = jumpList.map(entry => {
    const editedAt = entry.editedAt ?? state.recent.find(item => item.workspace === entry.workspace && item.section === entry.section && item.key === entry.key)?.editedAt;
    const relative = formatRelativeTime(editedAt);
    const where = entry.workspace === SCRATCH_WORKSPACE ? "Local draft" : "set " + setNameOf(entry.setId);
    const badgeText = entry.changeKind ? "Unsaved changes"
      : entry.workspace === SCRATCH_WORKSPACE ? "Local draft"
      : editedAt ? "Edited" : "";
    const deleted = entry.changeKind === "deleted";
    const primary = deleted
      ? '<button type="button" class="button button-outline" data-open="' + escapeHtml(entry.setId) + '">Open set</button>'
      : '<button type="button" class="button button-outline" data-continue-edit="' +
        escapeHtml(entry.workspace) + "|" + entry.section + "|" + escapeHtml(entry.key) + '">Open</button>';
    const actions = entry.workspace === SCRATCH_WORKSPACE
      ? '<button type="button" class="button button-outline" data-assign-local="' + entry.section + "|" + escapeHtml(entry.key) + '">Assign to set</button>' + primary
      : '<button type="button" class="text-button" data-save-pending="' + escapeHtml(pendingKey(entry)) + '">Save</button>' +
        '<button type="button" class="text-button danger-text" data-discard-pending="' + escapeHtml(pendingKey(entry)) + '">Discard</button>' + primary;
    return '<div class="set-row"><div class="set-row-main"><strong>' + escapeHtml(entry.label) + "</strong><small>" +
      SECTION_LABELS[entry.section] + " \u00b7 " + escapeHtml(where) +
      (entry.changeKind ? " \u00b7 " + entry.changeKind : "") +
      (relative ? " \u00b7 " + escapeHtml(relative) : "") + "</small></div>" +
      (badgeText ? '<span class="set-badge draft">' + badgeText + "</span>" : "") + actions + "</div>";
  }).join("");
  const locals = scratchRecords();
  const localRows = locals.length ? locals.map(record =>
    '<div class="set-row"><div class="set-row-main"><strong>' + escapeHtml(record.label) + "</strong><small>" +
    SECTION_LABELS[record.section] + "</small></div>" +
    '<button type="button" class="text-button" data-edit-local="' + record.section + "|" + escapeHtml(record.key) + '">Edit</button>' +
    '<button type="button" class="text-button" data-export-local="' + record.section + "|" + escapeHtml(record.key) + '">Export</button>' +
    '<button type="button" class="text-button danger-text" data-delete-local="' + record.section + "|" + escapeHtml(record.key) + '">Delete</button>' +
    '<button type="button" class="button button-outline" data-assign-local="' + record.section + "|" + escapeHtml(record.key) + '">Assign to set</button></div>'
  ).join("") : '<div class="set-empty">No local drafts yet.</div>';
  container.innerHTML = '<main class="editor-shell"><div class="topbar"><div class="topbar-context">' +
    '<span class="brand-mark">M</span><strong>MeowEdit</strong><span class="context-divider">/</span>' +
    '<span class="context-crumb">DASHBOARD</span></div><div class="topbar-actions">' +
    '<span class="version-tag">' + APP_VERSION + '</span>' +
    '<button type="button" class="text-button" data-toggle-help aria-pressed="' + state.help + '">' + (state.help ? "Hide help" : "Help") + '</button>' +
    '<button type="button" class="text-button" data-sign-out>Sign out</button></div></div>' +
    '<div class="editor-main' + (state.help ? ' help-visible' : '') + '"><div class="editor-heading"><div><h1>Your dashboard</h1>' +
    "<p>Create content locally, assign it to a set, then save and publish from the set page.</p>" +
    (() => {
      const role = getBridgeRole();
      if (role === "editor") return '<p class="role-hint help-copy">You can edit and publish <strong>Team Missions</strong>. Other sets are draft-only for your role — a publisher or admin publishes them.</p>';
      if (role === "publisher") return '<p class="role-hint help-copy">You can publish every set, including Team Missions.</p>';
      if (role === "admin") return '<p class="role-hint help-copy">Admin: full access, including publishing and deleting sets.</p>';
      return "";
    })() + "</div>" +
    (canCreateSets() ? '<button type="button" class="button button-primary" data-new-set>+ New set</button>' : "") + '</div>' +
    '<section class="set-group"><h2>Create new content</h2><div class="guided-actions">' +
    SECTIONS.map(section => '<button type="button" class="button button-outline" data-create="' + section + '">+ ' +
      SECTION_LABELS[section] + "</button>").join("") + "</div></section>" +
    (jumpList.length
      ? '<section class="set-group"><h2>Jump back in</h2><div class="set-list">' + jumpRows + "</div></section>"
      : "") +
    '<section class="set-group"><h2>Sets' +
    (issueCounts.size ? ' <span class="set-badge draft">\u26a0 ' + issueCounts.size + " need attention</span>" : "") +
    '</h2><label class="field dashboard-search"><span class="field-label">Search sets</span>' +
    '<input type="search" data-dashboard-search placeholder="Name or ID" aria-label="Search sets"></label>' +
    '<div class="set-list">' + setRows(sets) +
    '<div class="set-empty" data-set-no-results style="display:none">No sets match your search.</div></div></section>' +
    '<section class="set-group" data-local-drafts><h2>Local drafts</h2><div class="set-list">' + localRows + "</div>" +
    '<div class="guided-actions"><button type="button" class="button button-outline" data-import>Import JSON / ZIP</button></div></section>' +
    '<input id="dashboard-import-file" class="visually-hidden" type="file" aria-label="Import JSON or ZIP file" accept=".json,.zip,application/json,application/zip">' +
    '<p class="guided-status" data-status>' + escapeHtml(state.status) + "</p></div></main>";
  writeSession(state);

  container.querySelector<HTMLElement>("[data-sign-out]")?.addEventListener("click", () => getBridgeActions()?.signOut());
  container.querySelector<HTMLElement>("[data-toggle-help]")?.addEventListener("click", () => {
    state.help = !state.help;
    syncSession(state);
    renderBrowser(container, state);
  });
  container.querySelector<HTMLInputElement>("[data-dashboard-search]")?.addEventListener("input", event => {
    const query = (event.target as HTMLInputElement).value.trim().toLowerCase();
    let visible = 0;
    container.querySelectorAll<HTMLElement>("[data-set-row]").forEach(row => {
      const show = !query || (row.dataset.searchText ?? "").includes(query);
      row.style.display = show ? "" : "none";
      if (show) visible++;
    });
    const empty = container.querySelector<HTMLElement>("[data-set-no-results]");
    if (empty) empty.style.display = visible ? "none" : "";
  });
  const savePending = (keys: string[]) => {
    const setIds = [...new Set(keys.map(key => key.split("|")[0]).filter(id => id && id !== SCRATCH_WORKSPACE && storage()[id]))];
    if (!setIds.length) return;
    void (async () => {
      for (const setId of setIds) {
        const record = storage()[setId];
        if (!record) continue;
        state.setId = setId;
        state.draft = record.draft;
        state.draftVersion = record.draftVersion;
        state.validation = validateContentSet(state.draft, state.capabilities);
        await saveDraft(state);
      }
      renderBrowser(container, state);
      flashStatus(container, state);
    })();
  };
  container.querySelectorAll<HTMLElement>("[data-save-pending]").forEach(button => button.addEventListener("click", () =>
    savePending([button.dataset.savePending!])));
  container.querySelectorAll<HTMLElement>("[data-discard-pending]").forEach(button => button.addEventListener("click", () => {
    const entry = jumpList.find(item => pendingKey(item) === button.dataset.discardPending);
    if (entry) discardPendingRecord(state, entry);
    renderBrowser(container, state);
  }));
  container.querySelectorAll<HTMLElement>("[data-publish-set]").forEach(button => button.addEventListener("click", () => {
    const setId = button.dataset.publishSet!;
    const record = storage()[setId];
    if (!record) return;
    state.setId = setId;
    state.draft = record.draft;
    state.draftVersion = record.draftVersion;
    state.validation = validateContentSet(state.draft, state.capabilities);
    void publishDraft(state).then(() => {
      renderBrowser(container, state);
      flashStatus(container, state);
    });
  }));
  container.querySelectorAll<HTMLElement>("[data-export-set]").forEach(button => button.addEventListener("click", () => {
    const draft = records[button.dataset.exportSet!]?.draft;
    if (draft) downloadText(button.dataset.exportSet! + ".json", JSON.stringify(draft, null, 2));
  }));
  container.querySelector<HTMLElement>("[data-new-set]")?.addEventListener("click", () => { void createSet(container, state); });
  container.querySelectorAll<HTMLElement>("[data-open]").forEach(button => button.addEventListener("click", () => {
    void openSet(container, state, button.dataset.open!);
  }));
  container.querySelectorAll<HTMLElement>("[data-continue-edit]").forEach(button => button.addEventListener("click", event => {
    const value = (event.currentTarget as HTMLElement).dataset.continueEdit ?? "";
    const [workspace, section, key] = value.split("|");
    void continueEditing(container, state, { workspace, section: section as DetailSection, key });
  }));
  container.querySelectorAll<HTMLElement>("[data-rename]").forEach(button => button.addEventListener("click", () => {
    void renameSet(container, state, button.dataset.rename!);
  }));
  container.querySelectorAll<HTMLElement>("[data-delete]").forEach(button => button.addEventListener("click", () => {
    void deleteSet(container, state, button.dataset.delete!);
  }));
  container.querySelectorAll<HTMLElement>("[data-create]").forEach(button => button.addEventListener("click", () => {
    void createLocal(container, state, button.dataset.create as DetailSection);
  }));
  container.querySelectorAll<HTMLElement>("[data-edit-local]").forEach(button => button.addEventListener("click", () => {
    void openLocal(container, state, buttonData(button.dataset.editLocal), "full");
  }));
  container.querySelectorAll<HTMLElement>("[data-export-local]").forEach(button => button.addEventListener("click", () => {
    exportLocal(buttonData(button.dataset.exportLocal));
  }));
  container.querySelectorAll<HTMLElement>("[data-assign-local]").forEach(button => button.addEventListener("click", () => {
    void showAssignDialog(container, state, buttonData(button.dataset.assignLocal));
  }));
  container.querySelectorAll<HTMLElement>("[data-delete-local]").forEach(button => button.addEventListener("click", () => {
    deleteLocal(buttonData(button.dataset.deleteLocal));
    renderBrowser(container, state);
  }));
  container.querySelector<HTMLElement>("[data-import]")?.addEventListener("click", () => {
    container.querySelector<HTMLInputElement>("#dashboard-import-file")?.click();
  });
  container.querySelector<HTMLInputElement>("#dashboard-import-file")?.addEventListener("change", event => {
    const input = event.target as HTMLInputElement;
    if (input.files?.[0]) void importLocalFile(input.files[0]).then(() => renderBrowser(container, state));
  });
}

function buttonData(value?: string): { section: DetailSection; key: string } {
  const [section, key] = (value ?? "").split("|");
  return { section: section as DetailSection, key };
}

async function createSet(container: HTMLElement, state: AppState): Promise<void> {
  if (!canCreateSets()) {
    state.status = "Only publishers and admins can create new sets. Editors can work in Team Missions.";
    renderBrowser(container, state);
    return;
  }
  const id = window.prompt("Content set ID (lowercase letters, numbers, -, _, .):")?.trim().toLowerCase() ?? "";
  if (!id || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)) {
    state.status = "Enter a valid set ID.";
    renderBrowser(container, state);
    return;
  }
  const name = window.prompt("Set name:", id)?.trim() || id;
  const draft = emptyContentSet(id, name);
  draft.missions.push(newMission("mission-1", "First mission", state.capabilities));
  draft.set.missionOrder = [draft.missions[0].id];
  state.setId = id;
  state.draft = draft;
  state.draftVersion = 0;
  state.publishedPackageId = undefined;
  state.validation = validateContentSet(draft, state.capabilities);
  persistLocal(state);
  await refreshSets(state);
  await openSet(container, state, id);
}


function localRecord(section: DetailSection, key: string): Record<string, unknown> | undefined {
  const workspace = loadScratchWorkspace();
  const items = workspace[section] as unknown as Array<Record<string, unknown>>;
  return items.find(item => item.key === key);
}

function recordJson(section: DetailSection, key: string): string | null {
  const item = localRecord(section, key);
  if (!item) return null;
  if (section === "dialogues") return activeDialogueJson(item as never);
  if (section === "quests") return activeQuestJson(item as never);
  if (section === "armies") return activeArmyJson(item as never);
  return activeMissionJson(item as never);
}

function recordLabel(section: DetailSection, item: Record<string, unknown>): string {
  if (section === "dialogues")
    return String((item.sequence as { sequenceId?: string } | undefined)?.sequenceId ?? item.key ?? "");
  if (section === "quests") return String((item.definition as { title?: string } | undefined)?.title ?? item.key ?? "");
  return String((item.name as string | undefined) ?? item.key ?? "");
}

function downloadText(filename: string, text: string, mime = "application/json"): void {
  const blob = new Blob([text], { type: mime + ";charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

function exportLocal(input: { section: DetailSection; key: string }): void {
  const json = recordJson(input.section, input.key);
  if (!json) return;
  downloadText(input.key.replace(/[^a-zA-Z0-9_-]+/g, "-") + ".json", json);
}

function deleteLocal(input: { section: DetailSection; key: string }): void {
  const workspace = loadScratchWorkspace();
  const items = workspace[input.section] as unknown as Array<Record<string, unknown>>;
  workspace[input.section] = items.filter(item => item.key !== input.key) as never;
  if (workspace.selectedKey === input.key) {
    workspace.selectedKey = null;
    workspace.selectedType = null;
  }
  saveScratchWorkspace(workspace);
}

function createLocalRecord(section: DetailSection, id: string, name: string): Record<string, unknown> {
  const stamp = Date.now().toString(36);
  const key = "local-" + stamp;
  if (section === "dialogues") return {
    key, sequenceIdAuto: true,
    sequence: { schemaVersion: 1, sequenceId: id, startNodeId: "opening", pauseMode: "pause",
      defaultCharactersPerSecond: 30, nodes: [{ id: "opening", headline: name, textSpeed: "default",
        speakers: [], segments: [], actions: [] }] }
  };
  if (section === "quests") return {
    key, idAuto: true, definition: {
      schemaVersion: 1, id, title: name, description: "", sourceKind: "QuestGiver", sourceSlot: -1,
      firstFloor: 1, repeatEveryFloors: 0, priority: 0, objectiveKind: "Fetch", targetNodeKind: "Reward",
      targetFloorOffset: 0, escortUnitId: "", itemId: "", speakerUnitId: "", speakerName: "",
      offerText: "", activeText: "", acceptLabel: "Accept", declineLabel: "Decline",
      rewardKind: "Sardines", rewardAmount: 0, rewardContentId: ""
    },
    extension: {
      schemaVersion: 1, dialogueLinks: { offer: "", active: "", completion: "", failure: "" },
      logicKind: "standard", timer: { decisionId: "", payOutcomeId: "pay-now", waitOutcomeId: "wait",
        counterId: "battle-count", counterTarget: 3, counterLabel: "Battles", countEvent: "any-battle-completed",
        paymentResource: "Sardines", paymentAmount: 0, paymentCompletesImmediately: false, completionEffects: [] },
      completionEffects: [], fetchItems: [], battleTargets: [], killCount: null, minimumNodeDistances: []
    }
  };
  if (section === "armies") return { key, id, idAuto: true, name, previewFloor: 1, units: [], spellIds: [], blessingIds: [] };
  return {
    key, id, idAuto: true, name, description: "", boardPreviewUnitId: "", questIds: [],
    floors: [createMissionFloor(1, "authored")], events: [], settings: {
      startingLives: 3, startingSardines: 10, startingNodeCount: 12, playerFactionId: "",
      factionSelectionEnabled: true, battleShopEnabled: true, shopPoolKinds: ["Unit"],
      questNodeCountPerRandomFloor: 2, shopNodeCountPerRandomFloor: 3, nodeGrowthPerFloor: 2,
      continueWithGeneratedFloors: false, sardinePayoutEnabled: true, sardinePayoutBase: 10, sardinePayoutPerFloor: 1,
      blessingsEnabled: true, restoreArmyAfterLoss: true
    }
  };
}

function nextSystemId(section: DetailSection): string {
  const prefix = SECTION_SINGULAR[section];
  let highest = 0;
  const consider = (id: unknown) => {
    const match = typeof id === "string" ? new RegExp("^" + prefix + "-(\\d+)$").exec(id) : null;
    if (match) highest = Math.max(highest, Number(match[1]));
  };
  const scratch = loadScratchWorkspace();
  for (const item of scratch[section] as unknown as Array<Record<string, unknown>>) {
    consider(item.id);
    consider((item.sequence as { sequenceId?: string } | undefined)?.sequenceId);
  }
  for (const record of Object.values(storage())) {
    for (const item of record.draft[section] as unknown as Array<Record<string, unknown>>) {
      consider(item.id);
      consider((item.sequenceId as string | undefined));
    }
  }
  return prefix + "-" + (highest + 1);
}

async function createLocal(container: HTMLElement, state: AppState, section: DetailSection): Promise<void> {
  try {
    await createLocalDraft(container, state, section);
  } catch (error) {
    state.status = error instanceof Error ? error.message : "The new content could not be created.";
    showToast(state.status, "error");
    renderBrowser(container, state);
  }
}

async function createLocalDraft(container: HTMLElement, state: AppState, section: DetailSection): Promise<void> {
  const id = nextSystemId(section);
  const name = SECTION_LABELS[section] + " " + id.split("-")[1];
  const workspace = loadScratchWorkspace();
  const record = createLocalRecord(section, id, name);
  (workspace[section] as unknown as Array<Record<string, unknown>>).push(record);
  workspace.selectedType = SECTION_SINGULAR[section];
  workspace.selectedKey = String(record.key);
  if (section === "dialogues") {
    const sequence = record.sequence as { nodes?: Array<{ id: string }> };
    workspace.activeNodeId = sequence.nodes?.[0]?.id ?? null;
  }
  saveScratchWorkspace(workspace);
  await openEditor(container, state, {
    workspace: SCRATCH_WORKSPACE, section,
    index: (workspace[section] as unknown as unknown[]).length - 1,
    key: String(record.key), label: name, forceMode: "guided"
  });
}

async function openLocal(container: HTMLElement, state: AppState, input: { section: DetailSection; key: string; step?: number; mode?: "guided" | "full" }, forceMode?: "guided" | "full"): Promise<void> {
  const workspace = loadScratchWorkspace();
  const index = (workspace[input.section] as unknown as Array<Record<string, unknown>>)
    .findIndex(item => item.key === input.key);
  if (index < 0) return;
  const item = localRecord(input.section, input.key)!;
  workspace.selectedType = SECTION_SINGULAR[input.section];
  workspace.selectedKey = input.key;
  saveScratchWorkspace(workspace);
  await openEditor(container, state, { workspace: SCRATCH_WORKSPACE, section: input.section, index, key: input.key, label: recordLabel(input.section, item), forceMode, step: input.step, mode: input.mode });
}

async function continueEditing(container: HTMLElement, state: AppState, input: { workspace: string; section: DetailSection; key: string; step?: number; mode?: "guided" | "full" }): Promise<boolean> {
  if (input.workspace === SCRATCH_WORKSPACE) {
    const workspace = loadScratchWorkspace();
    const index = (workspace[input.section] as unknown as Array<{ key?: string }>).findIndex(item => item.key === input.key);
    if (index < 0) return false;
    await openLocal(container, state, { section: input.section, key: input.key, step: input.step, mode: input.mode });
    return true;
  }
  let draft = storage()[input.workspace]?.draft;
  if (!draft) {
    try {
      const loaded = await requestJson<{ draft: ContentSetDocument; draftVersion: number }>(
        "/v1/editor/mission-sets/" + encodeURIComponent(input.workspace));
      draft = loaded.draft;
    } catch { return false; }
  }
  const items = draft[input.section] as Array<{ id?: string; sequenceId?: string }>;
  const index = items.findIndex(item => (item.id ?? item.sequenceId) === input.key);
  if (index < 0) return false;
  normalizeDraftSettings(draft);
  state.setId = input.workspace;
  state.draft = draft;
  state.draftVersion = storage()[input.workspace]?.draftVersion ?? 1;
  await openEditor(container, state, { workspace: input.workspace, section: input.section, index, key: input.key, label: entryLabel(draft, input.section, index), step: input.step, mode: input.mode });
  return true;
}

const MAX_IMPORT_ENTRIES = 256;
const MAX_IMPORT_TOTAL_BYTES = 5 * 1024 * 1024;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function selectedImportRoot(entries: Map<string, Uint8Array>): unknown {
  let total = 0;
  if (entries.size > MAX_IMPORT_ENTRIES) throw new Error("The ZIP contains too many files.");
  for (const bytes of entries.values()) {
    total += bytes.byteLength;
    if (total > MAX_IMPORT_TOTAL_BYTES) throw new Error("The ZIP content is too large.");
  }
  const paths = [...entries.keys()];
  const preferred = paths.find(path => /(^|\/)workspace\.json$/i.test(path))
    ?? paths.find(path => /(^|\/)meowedit-workspace\.json$/i.test(path))
    ?? paths.find(path => /(^|\/)content\.json$/i.test(path) || /(^|\/)draft\.json$/i.test(path) || /(^|\/)set\.json$/i.test(path));
  const candidates = preferred ? [preferred] : paths.filter(path => path.toLowerCase().endsWith(".json"));
  for (const path of candidates) {
    const parsed = parseImportedJson(decodeZipText(entries.get(path)!));
    if (isPlainRecord(parsed) && SECTIONS.some(section => Array.isArray((parsed as Record<string, unknown>)[section]))) return parsed;
  }
  throw new Error("The ZIP contains no supported MeowEdit workspace.");
}

async function importLocalFile(file: File): Promise<void> {
  if (file.size > MAX_IMPORT_FILE_BYTES) throw new Error("The import file is too large.");
  let parsed: unknown;
  if (file.name.toLowerCase().endsWith(".zip")) {
    parsed = selectedImportRoot(readStoredZip(new Uint8Array(await file.arrayBuffer())));
  } else {
    const text = await file.text();
    if (text.length > MAX_IMPORT_FILE_BYTES) throw new Error("The import file is too large.");
    parsed = parseImportedJson(text);
  }
  if (!isPlainRecord(parsed)) throw new Error("The import must be a JSON object.");
  const workspace = structuredClone(loadScratchWorkspace());
  const usedKeys = new Set(SECTIONS.flatMap(section => (workspace[section] as Array<{ key?: unknown }>).map(item => String(item.key ?? "")).filter(Boolean)));
  for (const section of SECTIONS) {
    const list = parsed[section];
    if (list === undefined) continue;
    if (!Array.isArray(list)) throw new Error(`The ${section} section must be an array.`);
    for (const item of list) {
      if (!isPlainRecord(item)) throw new Error(`The ${section} section contains an invalid record.`);
      const normalized = section === "dialogues" ? normalizeDialogue(item, createKey) as unknown as Record<string, unknown>
        : section === "quests" ? normalizeQuest(item, createKey) as unknown as Record<string, unknown>
        : section === "armies" ? normalizeArmy(item, createKey) as unknown as Record<string, unknown>
        : normalizeMission(item, createKey) as unknown as Record<string, unknown>;
      const key = String(normalized.key ?? "");
      if (!key || usedKeys.has(key)) throw new Error(`The ${section} import contains a duplicate or missing key.`);
      usedKeys.add(key);
      (workspace[section] as unknown as Array<Record<string, unknown>>).push(normalized);
    }
  }
  if (!isWorkspace(workspace)) throw new Error("The import did not produce a valid editor workspace.");
  saveScratchWorkspace(workspace);
}

interface EditorTarget {
  workspace: string;
  section: DetailSection;
  index: number;
  key: string;
  label: string;
  forceMode?: "guided" | "full";
  step?: number;
  mode?: "guided" | "full";
}

/** Fetches other sets' quest index (id + title only) so the mission library works on uncached browsers. */
async function fetchKnownSetQuests(state: AppState, currentSetId: string): Promise<Array<{ setId: string; quests: Array<{ id: string; title: string }> }>> {
  const cached = questCacheForSets();
  const known: Array<{ setId: string; quests: Array<{ id: string; title: string }> }> = [];
  const wanted = state.sets.filter(summary => summary.setId !== currentSetId);
  await Promise.allSettled(wanted.map(async summary => {
    const fromCache = cached[summary.setId];
    if (fromCache) {
      known.push(summary.setId === currentSetId ? { setId: summary.setId, quests: [] } : { setId: summary.setId, quests: fromCache });
      return;
    }
    try {
      const loaded = await requestJson<{ draft: ContentSetDocument }>(
        "/v1/editor/mission-sets/" + encodeURIComponent(summary.setId));
      const quests = (loaded.draft.quests ?? []).map(quest => ({
        id: quest.id, title: quest.title?.default ?? quest.id
      }));
      known.push({ setId: summary.setId, quests });
    } catch {
      // Offline or unauthorized sets simply contribute nothing; cache fallback still applies.
    }
  }));
  return known;
}

function questCacheForSets(): Record<string, Array<{ id: string; title: string }>> {
  const result: Record<string, Array<{ id: string; title: string }>> = {};
  try {
    const records = JSON.parse(localStorage.getItem(localKey()) ?? "{}") as Record<string, { draft?: ContentSetDocument }>;
    for (const [setId, record] of Object.entries(records)) {
      result[setId] = (record.draft?.quests ?? []).map(quest => ({
        id: quest.id, title: quest.title?.default ?? quest.id
      }));
    }
  } catch { /* cache unavailable */ }
  return result;
}

async function openEditor(container: HTMLElement, state: AppState, target: EditorTarget): Promise<void> {
  const route: Extract<AppRoute, { kind: "editor" }> = {
    kind: "editor", workspace: target.workspace, section: target.section, key: target.key,
    step: target.step, mode: target.mode
  };
  pushRoute(route);
  activeEditorRoute = route;
  editorMountPending = true;
  addEditorTab(state, target.workspace, {
    workspace: target.workspace, section: target.section, key: target.key, label: target.label,
    step: target.step, mode: target.mode ?? target.forceMode
  });
  try {
    const { mountEditor } = await import("../editor/main");
    recordEdited(state, { workspace: target.workspace, section: target.section, key: target.key, label: target.label });
    syncSession(state);
    const scratch = target.workspace === SCRATCH_WORKSPACE;
    mountEditor({
      setId: scratch ? undefined : target.workspace,
      draft: scratch ? undefined : state.draft,
      capabilities: state.capabilities,
      selected: { section: target.section, index: target.index },
      forceMode: target.forceMode,
      initialStep: target.step,
      initialMode: target.mode,
      onNavigation: navigation => editorNavigation(route, navigation),
      onSave: () => saveDraft(state),
      knownSets: await fetchKnownSetQuests(state, state.setId),
      onDraftChange: () => {
        if (!scratch) {
          state.validation = validateContentSet(state.draft, state.capabilities);
          refreshDirty(state);
          persistLocal(state);
        }
      },
      onBack: () => (scratch ? renderBrowser(container, state) : renderSetView(container, state)),
      onPublish: () => publishDraft(state),
      canPublishEditor: () => state.validation.valid && canPublishForSet(state.setId),
      onAssign: () => { void showAssignDialog(container, state, { section: target.section, key: target.key }); },
      onRecordChange: (section, key, label) => {
        recordEdited(state, { workspace: target.workspace, section: section as DetailSection, key, label });
        activeEditorRoute = { kind: "editor", workspace: target.workspace, section: section as DetailSection, key };
        pushRoute(activeEditorRoute);
        syncSession(state);
      },
      onRecordEdited: (section, key) => markRecordEdited(state, target.workspace, section, key),
      onDiscardRecord: (section, key) => discardRecord(state, target.workspace, section, key),
      onExitDiscard: () => {
        void resetSetFromCloud(container, state, target.workspace, true, renderSetView).then(ok => {
          if (!ok) {
            state.status = "The published version could not be reloaded.";
            renderSetView(container, state);
          }
        });
      },
      tabs: state.tabs[target.workspace] ?? [],
      activeTabKey: target.key,
      onSwitchTab: (section, key, step, mode) => {
        updateActiveTab(state, target.workspace, section, key, { step, mode });
        void openTabTarget(container, state, target.workspace, {
          workspace: target.workspace, section: section as DetailSection, key, label: key, step, mode
        });
      },
      onCloseTab: key => {
        const tabs = state.tabs[target.workspace] ?? [];
        const closed = tabs.find(item => item.key === key);
        const index = tabs.findIndex(item => item.key === key && (item.section ?? "") === (closed?.section ?? ""));
        const remaining = tabs.filter(item => !(item.key === key && (item.section ?? "") === (closed?.section ?? "")));
        syncEditorTabs(state, target.workspace, remaining);
        if (key !== target.key) {
          // Closing a background tab must leave the current record open.
          removeTabFromChrome(container, closed?.section ?? "", key);
          return;
        }
        if (remaining.length) {
          const neighbour = remaining[Math.min(Math.max(index - 1, 0), remaining.length - 1)];
          void openTabTarget(container, state, target.workspace, neighbour);
        } else if (scratch) renderBrowser(container, state);
        else renderSetView(container, state);
      },
      onTabState: (step, mode) => updateActiveTab(state, target.workspace, target.section, target.key, { step, mode })
    });
  } catch (error) {
    if (reloadForStaleChunk(error)) return;
    state.status = error instanceof Error ? error.message : "The editor could not be opened.";
    renderBrowser(container, state);
  }
}

function missingDependencies(workspace: Workspace, section: DetailSection, key: string): Array<{ section: DetailSection; key: string; label: string }> {
  const result: Array<{ section: DetailSection; key: string; label: string }> = [];
  const setRefs = new Set<string>();
  const add = (id: unknown) => { if (typeof id === "string" && id) setRefs.add(id); };
  const item = (workspace[section] as unknown as Array<Record<string, unknown>>).find(record => record.key === key);
  if (!item) return result;
  if (section === "quests") {
    const ext = (item.extension as { dialogueLinks?: Record<string, string> } | undefined)?.dialogueLinks ?? {};
    Object.values(ext).forEach(add);
    for (const target of ((item.extension as { battleTargets?: Array<{ armyId?: string }> } | undefined)?.battleTargets ?? [])) add(target.armyId);
  } else if (section === "missions") {
    add((item.boardPreviewUnitId as string | undefined));
    for (const questId of ((item.questIds as string[] | undefined) ?? [])) add(questId);
    for (const floor of ((item.floors as Array<{ nodes?: Array<{ armyId?: string; questId?: string }> }> | undefined) ?? []))
      for (const node of floor.nodes ?? []) { add(node.armyId); add(node.questId); }
    for (const event of ((item.events as Array<{ actions?: Array<Record<string, unknown>> }> | undefined) ?? []))
      for (const action of event.actions ?? []) { add(action.armyId); add(action.dialogueId); }
  }
  for (const candidate of SECTIONS) {
    if (candidate === section) continue;
    const list = workspace[candidate] as unknown as Array<Record<string, unknown>>;
    for (const record of list) {
      const id = candidate === "dialogues"
        ? String((record.sequence as { sequenceId?: string } | undefined)?.sequenceId ?? "")
        : String((record.id as string | undefined) ?? "");
      if (id && setRefs.has(id))
        result.push({ section: candidate, key: String(record.key), label: recordLabel(candidate, record) });
    }
  }
  return result;
}

async function showAssignDialog(container: HTMLElement, state: AppState, input: { section: DetailSection; key: string }): Promise<void> {
  const scratch = loadScratchWorkspace();
  const item = localRecord(input.section, input.key);
  if (!item) return;
  const sets = [...state.sets];
  if (!sets.length) {
    showToast("Create a set first, then assign content to it.", "warning");
    return;
  }
  const deps = missingDependencies(scratch, input.section, input.key);
  const overlay = document.createElement("div");
  overlay.className = "assign-overlay";
  overlay.innerHTML = '<div class="assign-dialog card"><h2>Assign to set</h2>' +
    '<p class="step-copy">Assigning uploads the content into the set\'s private draft immediately.</p>' +
    '<label class="field"><span class="field-label">Target set</span><select data-assign-set>' +
    sets.map(set => '<option value="' + escapeHtml(set.setId) + '">' + escapeHtml(set.name || set.setId) + "</option>").join("") +
    "</select></label>" +
    (deps.length ? '<div class="assign-deps"><strong>Related content in this draft</strong>' +
      deps.map(dep => '<label class="mission-check"><input type="checkbox" checked data-dep="' +
        dep.section + "|" + escapeHtml(dep.key) + '"><span>' + escapeHtml(SECTION_LABELS[dep.section]) + ": " +
        escapeHtml(dep.label) + "</span></label>").join("") + "</div>" : "") +
    '<div class="assign-summary"></div>' +
    '<div class="dialog-actions"><button type="button" class="button button-outline" data-assign-cancel>Cancel</button>' +
    '<button type="button" class="button button-primary" data-assign-confirm>Assign and upload</button></div></div>';
  document.body.append(overlay);
  const select = overlay.querySelector<HTMLSelectElement>("[data-assign-set]")!;
  const summary = overlay.querySelector<HTMLElement>(".assign-summary")!;
  const updateSummary = () => {
    const target = storage()[select.value]?.draft;
    const items = target ? (target[input.section] as unknown as Array<Record<string, unknown>>) : [];
    const match = items.find(candidate => {
      const id = input.section === "dialogues"
        ? (candidate.sequence as { sequenceId?: string } | undefined)?.sequenceId : candidate.id;
      const localId = input.section === "dialogues"
        ? (item.sequence as { sequenceId?: string } | undefined)?.sequenceId : item.id;
      return id === localId;
    });
    summary.textContent = match
      ? "This set already has " + SECTION_LABELS[input.section].toLowerCase() + " '" + recordLabel(input.section, item) +
        "'. Assigning will replace it and upload the new draft immediately."
      : "Will add " + SECTION_LABELS[input.section].toLowerCase() + " '" + recordLabel(input.section, item) + "' to " + select.value + ".";
  };
  select.addEventListener("change", updateSummary);
  updateSummary();
  overlay.querySelector<HTMLElement>("[data-assign-cancel]")!.addEventListener("click", () => overlay.remove());
  overlay.querySelector<HTMLElement>("[data-assign-confirm]")!.addEventListener("click", () => {
    void performAssign(container, state, input, select.value, overlay).then(() => overlay.remove());
  });
}

async function performAssign(
  container: HTMLElement, state: AppState, input: { section: DetailSection; key: string },
  setId: string, overlay: HTMLElement
): Promise<void> {
  const confirmButton = overlay.querySelector<HTMLElement>("[data-assign-confirm]")!;
  confirmButton.setAttribute("disabled", "true");
  confirmButton.textContent = "Uploading…";
  try {
    const scratch = loadScratchWorkspace();
    const selectedDeps = [...overlay.querySelectorAll<HTMLInputElement>("[data-dep]")].filter(input => input.checked)
      .map(input => buttonData(input.dataset.dep));
    const targetRecord = storage()[setId];
    let draft: ContentSetDocument;
    let version: number;
    if (targetRecord && targetRecord.draftVersion > 0) {
      const loaded = await requestJson<{ draft: ContentSetDocument; draftVersion: number }>(
        "/v1/editor/mission-sets/" + encodeURIComponent(setId));
      draft = loaded.draft;
      version = loaded.draftVersion;
    } else {
      draft = targetRecord?.draft ?? emptyContentSet(setId, setId);
      version = targetRecord?.draftVersion ?? 0;
    }
    const targetWorkspace = targetRecord ? loadWorkspace(setId, draft, state.capabilities) : null;
    const assignedLabel = recordLabel(input.section, localRecord(input.section, input.key) ?? {});
    const sourceItem = localRecord(input.section, input.key);
    const assignedId = input.section === "dialogues"
      ? String((sourceItem?.sequence as { sequenceId?: string } | undefined)?.sequenceId ?? input.key)
      : String(sourceItem?.id ?? input.key);
    const records = [{ section: input.section, key: input.key }, ...selectedDeps];
    for (const record of records) {
      const source = (scratch[record.section] as unknown as Array<Record<string, unknown>>).find(item => item.key === record.key);
      if (!source) continue;
      const id = record.section === "dialogues"
        ? String((source.sequence as { sequenceId?: string } | undefined)?.sequenceId ?? "")
        : String(source.id ?? "");
      if (!id) continue;
      const converted = source as unknown as ContentSetDocument[DetailSection][number];
      const list = draft[record.section] as unknown as Array<Record<string, unknown>>;
      const existing = list.findIndex(item => {
        const currentId = record.section === "dialogues"
          ? (item.sequenceId as string | undefined) : (item.id as string | undefined);
        return currentId === id;
      });
      if (existing >= 0) list[existing] = converted as never;
      else list.push(converted as never);
      if (targetWorkspace) {
        const wsList = targetWorkspace[record.section] as unknown as Array<Record<string, unknown>>;
        const wsIndex = wsList.findIndex(item => item.key === id);
        if (wsIndex >= 0) wsList[wsIndex] = source;
        else wsList.push(source);
      }
    }
    const result = await requestJson<{ draftVersion: number; currentVersion?: number; code?: string }>(
      version > 0 ? "/v1/editor/mission-sets/" + encodeURIComponent(setId) : "/v1/editor/mission-sets",
      { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(version > 0 ? saveDraftRequest(version, draft) : createSetRequest(setId, draft)) });
    if (isDraftConflict(result)) {
      state.status = "Draft conflict: the server is at version " + result.currentVersion + ". Retry or cancel.";
      showToast(state.status, "warning");
      confirmButton.removeAttribute("disabled");
      confirmButton.textContent = "Assign and upload";
      return;
    }
    for (const record of records)
      (scratch[record.section] as unknown as Array<Record<string, unknown>>) =
        (scratch[record.section] as unknown as Array<Record<string, unknown>>).filter(item => item.key !== record.key) as never;
    saveScratchWorkspace(scratch);
    if (targetWorkspace) saveWorkspaceForSet(setId, targetWorkspace);
    const recordsStore = storage();
    recordsStore[setId] = { draft, draftVersion: result.draftVersion, publishedPackageId: targetRecord?.publishedPackageId };
    localStorage.setItem(localKey(), JSON.stringify(recordsStore));
    markWorkspaceSynced(setId, result.draftVersion);
    state.setId = setId;
    state.draft = draft;
    state.draftVersion = result.draftVersion;
    state.validation = validateContentSet(draft, state.capabilities);
    await refreshSets(state);
    state.status = "Assigned and uploaded to " + setId + ".";
    const list = draft[input.section] as unknown as Array<Record<string, unknown>>;
    const index = Math.max(0, list.findIndex(item => {
      const currentId = input.section === "dialogues" ? item.sequenceId : item.id;
      return currentId === assignedId;
    }));
    await openEditor(container, state, { workspace: setId, section: input.section, index,
      key: assignedId, label: assignedLabel });
  } catch (error) {
    const status = error instanceof RequestError ? error.status : 0;
    state.status = status === 409 ? "Draft conflict: the set changed. Retry or cancel."
      : error instanceof Error ? error.message : "Assignment failed.";
    showToast(state.status, "error");
    confirmButton.removeAttribute("disabled");
    confirmButton.textContent = "Assign and upload";
  }
}

function saveWorkspaceForSet(setId: string, workspace: Workspace): void {
  try {
    localStorage.setItem("meowedit.workspace.v1." + (getBridgeUserId() ?? "local") + "." + setId, JSON.stringify(workspace));
  } catch { /* local cache is advisory */ }
}

async function renameSet(container: HTMLElement, state: AppState, setId: string): Promise<void> {
  const records = storage();
  const summary = state.sets.find(item => item.setId === setId);
  const current = records[setId]?.draft.set.name.default || summary?.name || setId;
  const name = window.prompt("New name for " + setId + ":", current)?.trim();
  if (!name) return;
  let draft = records[setId]?.draft;
  let version = records[setId]?.draftVersion ?? 0;
  const hasLocalEdits = hasUnsyncedWorkspace(setId) && !!draft;
  if (summary && summary.draftVersion > 0 && !hasLocalEdits) {
    try {
      const loaded = await requestJson<{ draft: ContentSetDocument; draftVersion: number }>(
        "/v1/editor/mission-sets/" + encodeURIComponent(setId));
      draft = loaded.draft;
      version = loaded.draftVersion;
    } catch (error) {
      state.status = error instanceof Error ? error.message : "The draft could not be loaded.";
      renderBrowser(container, state);
      return;
    }
  }
  if (!draft) {
    state.status = "This set has no draft to rename.";
    renderBrowser(container, state);
    return;
  }
  draft.set.name.default = name;
  try {
    if (version > 0) {
      const result = await requestJson<{ draftVersion: number }>(
        "/v1/editor/mission-sets/" + encodeURIComponent(setId), {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(saveDraftRequest(version, draft))
        });
      version = result.draftVersion;
    }
    records[setId] = { draft, draftVersion: version, publishedPackageId: summary?.publishedPackageId };
    localStorage.setItem(localKey(), JSON.stringify(records));
    clearWorkspace(setId);
    state.status = "Renamed to " + name + ".";
    await refreshSets(state);
  } catch (error) {
    state.status = error instanceof Error ? error.message : "Rename failed.";
  }
  renderBrowser(container, state);
}

async function deleteSet(container: HTMLElement, state: AppState, setId: string): Promise<void> {
  if (!canDeleteSets()) return;
  const summary = state.sets.find(item => item.setId === setId);
  if (summary?.publishedPackageId) {
    if (!window.confirm("Unpublish content set '" + setId + "'? Players will stop receiving it; revisions are kept and can be restored.")) return;
  } else if (!window.confirm("Delete draft content set '" + setId + "'? This cannot be undone.")) return;
  const records = storage();
  const version = records[setId]?.draftVersion ?? state.sets.find(item => item.setId === setId)?.draftVersion ?? 0;
  try {
    if (version > 0)
      await requestJson<{ deleted: boolean }>("/v1/editor/mission-sets/" + encodeURIComponent(setId), { method: "DELETE" });
  } catch (error) {
    state.status = error instanceof Error ? error.message : "The request failed; nothing was removed.";
    renderBrowser(container, state);
    return;
  }
  if (summary?.publishedPackageId) {
    state.status = state.status || "Unpublished " + setId + "; revisions are kept and can be restored.";
  } else {
    delete records[setId];
    clearWorkspace(setId);
    try {
      localStorage.setItem(localKey(), JSON.stringify(records));
    } catch {
      state.status = "Deleted " + setId + " on the server; the local cache could not be updated.";
    }
    if (!state.status) state.status = "Deleted " + setId + ".";
  }
  await refreshSets(state);
  renderBrowser(container, state);
}

async function openSet(container: HTMLElement, state: AppState, setId: string): Promise<void> {
  const records = storage();
  const local = records[setId];
  const summary = state.sets.find(item => item.setId === setId);
  const localVersion = local?.draftVersion ?? 0;
  const cloudVersion = summary?.draftVersion ?? 0;
  const localIsEmpty = !local?.draft || isEmptyDraft(local.draft);
  const hasLocalEdits = hasUnsyncedWorkspace(setId) && !localIsEmpty;
  const published = local?.publishedPackageId ?? summary?.publishedPackageId;
  const cloudIsNewer = cloudVersion > localVersion;
  let draft: ContentSetDocument | undefined;
  let syncedDraft: ContentSetDocument | undefined;
  let version = localVersion;
  let repaired = false;
  if (hasLocalEdits) {
    // Unsynced editor edits are authoritative: never overwrite them with a newer
    // cloud draft. renderSetView flags the newer draft with a refresh dot instead.
    repaired = normalizeDraftReporting(local.draft) || repaired;
    draft = local.draft;
    syncedDraft = local.syncedDraft;
  } else if ((summary?.draftVersion ?? local?.draftVersion ?? 0) > 0 || cloudIsNewer) {
    try {
      const loaded = await requestJson<{ draftVersion: number; draft: ContentSetDocument; audit?: SetAudit }>(
        "/v1/editor/mission-sets/" + encodeURIComponent(setId));
      if (loaded.audit) state.audit = loaded.audit;
      repaired = normalizeDraftReporting(loaded.draft) || repaired;
      draft = loaded.draft;
      version = loaded.draftVersion;
      syncedDraft = structuredClone(draft);
      // The cloud draft is authoritative and there are no local edits to protect:
      // replace the stale cached record (and workspace) before validation runs.
      clearWorkspace(setId);
      localStorage.setItem(localKey(), JSON.stringify({
        ...storage(), [setId]: { draft, draftVersion: version, publishedPackageId: published, syncedDraft }
      }));
    } catch (error) {
      state.status = error instanceof Error
        ? "The saved draft could not be loaded: " + error.message
        : "The saved draft could not be loaded. The local copy was not opened.";
      showToast("Could not load the saved draft. The local copy was not opened.", "error");
      renderBrowser(container, state);
      return;
    }
  } else {
    if (local?.draft) {
      repaired = normalizeDraftReporting(local.draft) || repaired;
      draft = local.draft;
      syncedDraft = local.syncedDraft;
    }
  }
  // An empty local/cloud draft must never hide a published package that still has content.
  if ((!draft || isEmptyDraft(draft)) && published) {
    try {
      const publishedDraft = await fetchPublishedAsDraft(state, setId);
      if (publishedDraft && !isEmptyDraft(publishedDraft)) {
        draft = publishedDraft;
        version = summary?.draftVersion ?? version;
        syncedDraft = structuredClone(draft);
        clearWorkspace(setId);
        localStorage.setItem(localKey(), JSON.stringify({
          ...storage(), [setId]: { draft, draftVersion: version, publishedPackageId: published, syncedDraft }
        }));
      }
    } catch {
      // Keep the existing draft; the normal validation message will explain why it cannot publish.
    }
  }
  state.setId = setId;
  if (!draft) {
    draft = emptyContentSet(setId, setId);
    draft.missions.push(newMission("mission-1", "First mission", state.capabilities));
    draft.set.missionOrder = [draft.missions[0].id];
  }
  normalizeDraftSettings(draft);
  state.draft = draft;
  state.draft.set.setId = setId;
  state.draftVersion = version;
  state.publishedPackageId = published;
  state.view = "set";
  state.validation = validateContentSet(draft, state.capabilities);
  state.baseline = structuredClone(syncedDraft ?? draft);
  refreshDirty(state);
  if (repaired) {
    state.status = "Some fields were auto-completed for compatibility. Review this set before publishing.";
    showToast(state.status, "warning");
  }
  renderSetView(container, state);
}

function changedCount(state: AppState): number {
  return diffDraftRecords(state.baseline, state.draft).length;
}

function actionButtonRefreshCloud(showNewCloudDraft = false): string {
  return '<button type="button" class="menu-item" data-refresh-cloud' +
    ' title="Discard local edits and reload this set from the backend.">' +
    "Replace local copy with cloud version…" +
    (showNewCloudDraft
      ? '<i class="refresh-dot" role="img" aria-label="New cloud draft available"' +
        ' title="New cloud draft available"></i>'
      : "") +
    "</button>";
}

/** Maps a content-set issue path to the editor's document-relative data-bind candidates. */
export function editorPathsForIssue(issuePath: string, section: string, draft?: ContentSetDocument): string[] {
  const dotted = issuePath.replace(/\[(\d+)\]/g, ".$1");
  const parts = dotted.split(".");
  const rest = parts.slice(2);
  let mapped: string[];
  if (section === "quests") {
    mapped = rest[0] === "meowEdit" ? ["extension", ...rest.slice(1)] : ["definition", ...rest];
  } else {
    mapped = rest;
  }

  // Action parameters are flattened onto the action row in the editor.
  const actionMatch = dotted.match(/^missions\.(\d+)\.events\.(\d+)\.actions\.(\d+)\.parameters\.(\d+)\.(value|key)$/);
  if (actionMatch && draft) {
    const action = draft.missions[Number(actionMatch[1])]?.events[Number(actionMatch[2])]?.actions[Number(actionMatch[3])];
    const parameterKey = action?.parameters[Number(actionMatch[4])]?.key;
    const fieldByParameter: Record<string, string> = {
      army: "armyId", sequence: "sequence", timing: "timing", ids: "ids"
    };
    const field = parameterKey ? fieldByParameter[parameterKey] : undefined;
    if (field) mapped = ["events", actionMatch[2], "actions", actionMatch[3], field];
  }

  const candidates: string[] = [];
  const push = (value: string) => { if (value && !candidates.includes(value)) candidates.push(value); };
  push(mapped.join("."));
  if (mapped.at(-1) === "id") push(mapped.slice(0, -1).join("."));
  if (mapped.length > 1) push(mapped.slice(0, -1).join("."));
  return candidates;
}

function locateIssueRecord(issuePath: string): { section: DetailSection; index: number } | null {
  const match = issuePath.match(/^(quests|missions|dialogues|armies)\[(\d+)\]/);
  return match ? { section: match[1] as DetailSection, index: Number(match[2]) } : null;
}

function flashIssueField(field: HTMLElement): void {
  field.scrollIntoView?.({ block: "center" });
  field.focus?.({ preventScroll: true });
  field.classList.add("issue-focus-flash");
  const clear = () => {
    field.classList.remove("issue-focus-flash");
    window.removeEventListener("pointerdown", clear);
    window.removeEventListener("keydown", clear);
  };
  window.addEventListener("pointerdown", clear, { once: true });
  window.addEventListener("keydown", clear, { once: true });
  window.setTimeout(clear, 2000);
}

function waitForElement(container: HTMLElement, selector: string, timeoutMs = 2000): Promise<HTMLElement | null> {
  return new Promise(resolve => {
    const started = Date.now();
    const tick = () => {
      const element = container.querySelector<HTMLElement>(selector);
      if (element) { resolve(element); return; }
      if (Date.now() - started > timeoutMs) { resolve(null); return; }
      window.setTimeout(tick, 16);
    };
    tick();
  });
}

async function openIssueInEditor(
  container: HTMLElement, state: AppState, issuePath: string, fixIssue?: string
): Promise<boolean> {
  let target: { section: DetailSection; index: number } | null = null;
  if (fixIssue) {
    const [section, index] = fixIssue.split(":");
    target = { section: section as DetailSection, index: Number(index) };
  }
  if (!target) target = locateIssueRecord(issuePath);
  if (!target) return false;
  const section = target.section;
  await openClassicEditor(container, state, { section, index: target.index }, "full");
  // The editor renders after its catalog fetch resolves; wait for the field to exist.
  await waitForElement(container, ".app-shell");
  let field: HTMLElement | null = null;
  for (const candidate of editorPathsForIssue(issuePath, section, state.draft)) {
    field = await waitForElement(container, '[data-bind="' + candidate + '"]', 1200);
    if (field) break;
  }
  if (!field) field = await waitForElement(container, ".workspace-main .advanced-editor-section, .workspace-main", 800);
  if (field) flashIssueField(field);
  return true;
}

function renderSetView(container: HTMLElement, state: AppState): void {
  pushRoute({ kind: "set", setId: state.setId });
  activeEditorRoute = null;
  const draft = state.draft;
  const summary = state.sets.find(item => item.setId === state.setId);
  const localRecord = storage()[state.setId];
  const newCloudDraftAvailable = !!summary && !!localRecord &&
    summary.draftVersion > localRecord.draftVersion && hasUnsyncedWorkspace(state.setId);
  const tabs = SECTIONS.map(section =>
    '<button type="button" class="button button-outline set-tab' +
    (section === state.activeSection ? " is-active" : "") + '" data-section="' + section +
    '" aria-pressed="' + (section === state.activeSection) + '">' +
    SECTION_LABELS[section] + " (" + entryCount(draft, section) + ")</button>").join("");
  const section = state.activeSection;
  const items = draft[section] as ContentSetDocument[DetailSection];
  const issues = state.validation.issues;
  const issueCount = (entrySection: string, entryIndex: number) =>
    issues.filter(issue => issue.section === entrySection && issue.entryIndex === entryIndex).length;
  const rows = '<div class="set-group"><h3>' + SECTION_LABELS[section] +
    (canEditSet(state.setId)
      ? '<button type="button" class="text-button" data-add-set-item="' + section + '">＋ Add ' +
        SECTION_LABELS[section] + "</button>"
      : "") + "</h3>" +
    (items.length ? items.map((_, index) => {
      const count = issueCount(section, index);
      const hidden = (items[index] as { hidden?: boolean }).hidden === true;
      return '<div class="set-row"><div class="set-row-main"><strong>' +
        escapeHtml(entryLabel(draft, section, index)) + "</strong></div>" +
        (hidden ? '<span class="set-badge draft" title="Hidden from player list">Hidden</span>' : "") +
        (count ? '<span class="set-badge draft" title="' + count + ' validation issue(s)">⚠ ' + count + "</span>" : "") +
        (() => {
          const recordId = (items[index] as { id?: string; sequenceId?: string }).id
            ?? (items[index] as { sequenceId?: string }).sequenceId ?? "";
          const recordAudit = state.audit?.records?.find(entry => entry.section === section && entry.recordId === recordId);
          return recordAudit?.editedBy
            ? '<small>Edited by ' + escapeHtml(recordAudit.editedBy) + (recordAudit.editedAt ? " · " + escapeHtml(formatAuditTime(recordAudit.editedAt)) : "") + "</small>"
            : "";
        })() +
        '<button type="button" class="text-button icon-button" data-export-item="' + section + ":" + index +
        '" title="Export JSON" aria-label="Export ' + escapeHtml(entryLabel(draft, section, index)) + '">↧</button>' +
        (canEditSet(state.setId)
          ? '<button type="button" class="text-button" data-edit="' + section + ":" + index + '">Edit</button>'
          : '<span class="field-hint">Read only</span>') + '</div>';
    }).join("") : '<div class="set-empty">No ' + section + " yet.</div>") + "</div>";
  const teamMissionsGuide = state.setId === TEAM_MISSIONS_SET_ID
    && draft.missions.length === 0 && draft.quests.length === 0 && draft.armies.length === 0 && draft.dialogues.length === 0
    ? '<section class="team-missions-guide help-copy"><h2>Start with Team Missions</h2>' +
      "<p>This shared set is empty.</p>" +
      "<ol><li>Create a mission, quest, army, or dialogue below.</li>" +
      "<li>Press <strong>Publish</strong> when validation is clean.</li></ol></section>"
    : "";
  const validation = issues.length
    ? '<ul class="validation-issue-list">' + issues.map(issue => {
      const fix = issue.path
        ? '<button type="button" class="text-button" data-issue-path="' + escapeHtml(issue.path) + '"' +
          (issue.section && issue.entryIndex !== undefined
            ? ' data-fix-issue="' + issue.section + ":" + issue.entryIndex + '"'
            : "") + ">Fix</button>"
        : "";
      return '<li class="validation-issue" data-issue-path="' + escapeHtml(issue.path) + '">' +
        '<span class="validation-issue-title">' + escapeHtml(issue.message) + "</span>" +
        '<span class="validation-issue-reason" title="Reason code">' + escapeHtml(reasonForIssue(issue)) + "</span>" +
        fix + "</li>";
    }).join("") + "</ul>"
    : '<p class="step-copy">No validation issues. This set is ready to publish.</p>';

  const pendingForSet = state.pending.some(item => item.setId === state.setId);
  const localChanges = diffDraftRecords(state.baseline, draft);
  const needsSave = localChanges.length > 0 || pendingForSet || hasUnsyncedWorkspace(state.setId);
  const canPublishSet = canPublishForSet(state.setId);
  const hasUnpublishedSaved = state.unpublished.includes(state.setId);
  const publishedId = state.publishedPackageId ?? summary?.publishedPackageId;
  let statusTone = "info";
  let statusPill = "New draft";
  let statusText = "";
  if (!state.validation.valid) {
    statusTone = "danger"; statusPill = "Validation blocked";
    statusText = "Fix the " + issues.length + " validation issue(s) below.";
  } else if (newCloudDraftAvailable && needsSave) {
    statusTone = "warn"; statusPill = "Cloud draft is newer";
    statusText = "The cloud draft changed since you last saved.";
  } else if (needsSave) {
    statusTone = "warn"; statusPill = "Unsaved local changes";
  } else if (hasUnpublishedSaved) {
    statusTone = "info"; statusPill = "Saved — not published";
    statusText = "Publish to make it live for players.";
  } else if (publishedId) {
    statusTone = "ok"; statusPill = "Published";
    statusText = "Players receive this version.";
  }
  const publishHint = !canPublishSet
    ? "Your role can save drafts in this set, but a publisher or admin must publish it. Editors can publish Team Missions."
    : !state.validation.valid
      ? "Fix the validation issues below to enable publishing."
      : "";
  const changedLabel = changedCount(state);
  const changeList = localChanges.length
    ? '<section class="content-validation local-changes"><h2>Local changes (' + localChanges.length + ')</h2><ul class="change-list">' +
      localChanges.map(change => {
        const kindLabel = change.kind === "added" ? "New" : change.kind === "deleted" ? "Deleted" : "Edited";
        const scope = change.section === "set" ? "Set" : SECTION_LABELS[change.section];
        const openButton = change.section !== "set" && change.kind !== "deleted"
          ? '<button type="button" class="text-button" data-goto-change="' + escapeHtml(change.section) + ":" + escapeHtml(change.id) + '">Open</button>'
          : "";
        return '<li><span class="set-badge draft">' + kindLabel + '</span><span class="change-label">' +
          escapeHtml(change.label) + "</span><small>" + escapeHtml(scope) + "</small>" + openButton + "</li>";
      }).join("") + "</ul></section>"
    : "";
  const releaseBar = '<div class="release-bar"><div class="release-status">' +
    '<span class="status-pill status-' + statusTone + '">' + escapeHtml(statusPill) + "</span>" +
    (statusText ? "<p>" + escapeHtml(statusText) + "</p>" : "") +
    '<p class="help-copy">Publish saves local changes first, then publishes. Save draft uploads without publishing.</p></div>' +
    '<div class="release-actions">' +
    '<button type="button" class="button button-outline" data-save' + (needsSave ? "" : " disabled") +
    ' title="Uploads your changes as a cloud draft for this set, without publishing">Save draft' +
    (changedLabel ? " · " + changedLabel + " changed" : "") + "</button>" +
    '<button type="button" class="button button-primary" data-publish title="' + escapeHtml(canPublishSet
      ? (state.validation.valid ? "Saves any local changes, then publishes this set to players" : "Fix the validation issues below before publishing")
      : "Your role cannot publish this set — editors can publish Team Missions only") + '"' +
    (canPublishSet && state.validation.valid ? "" : " disabled") + ">Publish</button>" +
    '<details class="topbar-menu"><summary class="button button-outline topbar-menu-summary" aria-haspopup="menu" aria-label="More set actions">⋯ More</summary>' +
    '<div class="topbar-menu-panel" role="menu">' +
    actionButtonRefreshCloud(newCloudDraftAvailable) +
    '<button type="button" class="menu-item danger-text" data-discard-all' +
    (needsSave ? "" : " disabled") + '>Discard all local changes…</button>' +
    (canEditSet(state.setId)
      ? '<button type="button" class="menu-item" data-toggle-set-hidden aria-pressed="' + (draft.set.hidden === true) + '">' +
        (draft.set.hidden === true ? "Make set visible to players" : "Hide set from players") + "</button>"
      : "") +
    '<button type="button" class="menu-item" data-copy-diagnostics title="Copies set id, role, counts, and validation codes — no content">Copy diagnostics</button>' +
    "</div></details>" +
    (publishHint ? '<p class="release-hint">' + escapeHtml(publishHint) + "</p>" : "") +
    "</div></div>";

  const showError = /conflict|failed|fix the validation|could not|couldn't|error/i.test(state.status);
  container.innerHTML = '<main class="editor-shell"><div class="topbar"><div class="topbar-context">' +
    '<span class="brand-mark">M</span><strong>MeowEdit</strong><span class="context-divider">/</span>' +
    '<button type="button" class="text-button context-crumb-button" data-back-browser title="Back to dashboard">Dashboard</button><span class="context-divider">/</span>' +
    '<span class="context-crumb">' + escapeHtml(state.setId) + '</span></div><div class="topbar-actions">' +
    '<button type="button" class="text-button" data-toggle-help aria-pressed="' + state.help + '">' + (state.help ? "Hide help" : "Help") + '</button>' +
    '<button type="button" class="text-button" data-sign-out>Sign out</button></div></div>' +
    '<div class="editor-main' + (state.help ? ' help-visible' : '') + '"><div class="editor-heading"><div><h1>' +
    escapeHtml(draft.set.name.default || state.setId) + "</h1><p>" +
    draft.missions.length + " missions · " + draft.quests.length + " quests · " +
    draft.armies.length + " armies · " + draft.dialogues.length + " dialogues</p>" +
    (() => {
      const summary = state.sets.find(item => item.setId === state.setId);
      const line = auditLine(state.audit ?? summary);
      const role = getBridgeRole();
      const who = getBridgeDisplayName() || getBridgeUserId();
      const parts: string[] = [];
      if (line) parts.push("<p>" + escapeHtml(line) + "</p>");
      if (role) parts.push('<p class="help-copy">Signed in as ' + escapeHtml(who || role) + " (" + escapeHtml(role) + ")</p>");
      return parts.join("");
    })() + "</div></div>" + releaseBar + changeList +
    '<div class="guided-actions set-tabs">' + tabs + "</div>" + teamMissionsGuide + rows +
    '<section class="content-validation"><h2>Validation</h2>' + validation + "</section>" +
    (showError ? '<div class="status-banner" role="alert">' + escapeHtml(state.status) + "</div>" : "") +
    '<div class="guided-status" data-status hidden></div>' +
    '<dialog class="confirm-dialog" id="discard-dialog"><form method="dialog"><h2>Discard changes in this set?</h2>' +
    '<p>Local edits to ' + escapeHtml(state.setId) + ' will be reverted to the last saved draft.</p>' +
    '<label class="mission-check"><input type="checkbox" data-discard-unpublished><span>Also revert saved but unpublished changes</span></label>' +
    '<p class="field-hint help-copy">This restores the last published version and uploads it as a new draft.</p>' +
    '<div class="dialog-actions"><button value="cancel" class="button button-outline">Cancel</button>' +
    '<button value="confirm" class="button button-danger" id="discard-confirm">Discard</button></div></form></dialog>' +
    '</div></main>';
  writeSession(state);

  container.querySelector<HTMLElement>("[data-refresh-cloud]")?.addEventListener("click", () => {
    if (!window.confirm("Replace your local copy with the cloud draft? Unsynced local edits will be discarded.")) return;
    const setId = state.setId;
    void resetSetFromCloud(container, state, setId, false, renderSetView).then(ok => {
      if (!ok) {
        state.status = "The saved draft could not be reloaded.";
        renderSetView(container, state);
      }
    });
  });
  container.querySelector<HTMLElement>("[data-discard-all]")?.addEventListener("click", () => {
    const dialog = document.querySelector<HTMLDialogElement>("#discard-dialog");
    if (!dialog) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  });
  document.querySelector<HTMLDialogElement>("#discard-dialog")?.addEventListener("close", () => {
    void (async () => {
      const dialog = document.querySelector<HTMLDialogElement>("#discard-dialog");
      if (!dialog || dialog.returnValue !== "confirm") return;
      const setId = state.setId;
      const revertPublished = document.querySelector<HTMLInputElement>("[data-discard-unpublished]")?.checked === true;
      // Always reload the authoritative draft so local edits cannot survive the discard.
      const ok = await resetSetFromCloud(container, state, setId, revertPublished, renderSetView);
      if (!ok) {
        state.status = "Could not reload the set from the backend.";
        renderSetView(container, state);
      }
    })();
  });
  container.querySelector<HTMLElement>("[data-back-browser]")?.addEventListener("click", () => {
    state.view = "browser";
    renderBrowser(container, state);
  });
  container.querySelector<HTMLElement>("[data-sign-out]")?.addEventListener("click", () => getBridgeActions()?.signOut());
  container.querySelector<HTMLElement>("[data-toggle-help]")?.addEventListener("click", () => {
    state.help = !state.help;
    syncSession(state);
    renderSetView(container, state);
  });
  container.querySelector<HTMLElement>("[data-toggle-set-hidden]")?.addEventListener("click", () => {
    state.draft.set.hidden = state.draft.set.hidden !== true;
    refreshDirty(state);
    state.validation = validateContentSet(state.draft, state.capabilities);
    persistLocal(state);
    renderSetView(container, state);
  });
  container.querySelectorAll<HTMLElement>("[data-add-set-item]").forEach(button => button.addEventListener("click", () => {
    const section = button.dataset.addSetItem as DetailSection;
    const id = nextSystemId(section);
    const name = SECTION_LABELS[section] + " " + id.split("-")[1];
    const native = createLocalRecord(section, id, name);
    const temporaryDraft = structuredClone(state.draft);
    const temporaryWorkspace = { ...loadScratchWorkspace(), [section]: [native] } as never;
    workspaceToDraft(temporaryDraft, temporaryWorkspace, state.capabilities);
    const record = structuredClone(temporaryDraft[section].at(-1));
    const target = state.draft as unknown as Record<string, unknown>;
    if (!Array.isArray(target[section])) target[section] = [];
    (target[section] as unknown[]).push(record);
    if (section === "missions") state.draft.set.missionOrder.push(id);
    refreshDirty(state);
    state.validation = validateContentSet(state.draft, state.capabilities);
    persistLocal(state);
    localStorage.removeItem("meowedit.workspace.v1." + (getBridgeUserId() ?? "local") + "." + state.setId);
    void openEditor(container, state, {
      workspace: state.setId, section, index: state.draft[section].length - 1,
      key: id, label: name, forceMode: "guided"
    });
  }));
  container.querySelectorAll<HTMLElement>("[data-section]").forEach(button => button.addEventListener("click", () => {
    state.activeSection = button.dataset.section as DetailSection;
    renderSetView(container, state);
  }));
  container.querySelectorAll<HTMLElement>("[data-edit]").forEach(button => button.addEventListener("click", () => {
    const [section, index] = button.dataset.edit!.split(":");
    void openClassicEditor(container, state, { section: section as DetailSection, index: Number(index) }, "full");
  }));
  container.querySelectorAll<HTMLElement>("[data-goto-change]").forEach(button => button.addEventListener("click", () => {
    const value = button.dataset.gotoChange ?? "";
    const separator = value.indexOf(":");
    if (separator < 0) return;
    const section = value.slice(0, separator) as DetailSection;
    const recordId = value.slice(separator + 1);
    const items = draft[section] as Array<{ id?: string; sequenceId?: string }>;
    const index = items.findIndex(item => (item.id ?? item.sequenceId) === recordId);
    if (index >= 0) void openClassicEditor(container, state, { section, index }, "full");
  }));
  container.querySelectorAll<HTMLElement>("[data-export-item]").forEach(button => button.addEventListener("click", () => {
    exportLocal(buttonData(button.dataset.exportItem));
  }));
  container.querySelectorAll<HTMLElement>("button[data-issue-path]").forEach(button => button.addEventListener("click", () => {
    void openIssueInEditor(container, state, button.dataset.issuePath!, button.dataset.fixIssue).then(opened => {
      if (!opened) {
        const anchor = container.querySelector<HTMLElement>(".editor-heading") ?? container.querySelector<HTMLElement>(".content-validation");
        if (anchor) flashIssueField(anchor);
      }
    });
  }));
  container.querySelector<HTMLElement>("[data-copy-diagnostics]")?.addEventListener("click", () => {
    const diagnostics = {
      setId: state.setId,
      role: getBridgeRole(),
      appVersion: APP_VERSION,
      draftVersion: state.draftVersion ?? null,
      counts: {
        missions: draft.missions.length, quests: draft.quests.length,
        armies: draft.armies.length, dialogues: draft.dialogues.length
      },
      issues: state.validation.issues.map(issue => ({ code: reasonForIssue(issue), path: issue.path }))
    };
    const done = () => {
      state.status = "Diagnostics copied — paste it into chat to report a problem.";
      flashStatus(container, state);
    };
    const failed = () => {
      state.status = "Copy failed — clipboard unavailable in this browser.";
      flashStatus(container, state);
    };
    const fallbackCopy = (): boolean => {
      try {
        const area = document.createElement("textarea");
        area.value = JSON.stringify(diagnostics, null, 2);
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.append(area);
        area.select();
        const ok = document.execCommand("copy");
        area.remove();
        return ok;
      } catch {
        return false;
      }
    };
    if (navigator.clipboard?.writeText)
      void navigator.clipboard.writeText(JSON.stringify(diagnostics, null, 2)).then(done, () => { if (!fallbackCopy()) failed(); });
    else if (!fallbackCopy()) failed();
  });
  container.querySelector<HTMLElement>("[data-save]")?.addEventListener("click", () => {
    void saveDraft(state).then(() => {
      renderSetView(container, state);
      flashStatus(container, state);
    });
  });
  container.querySelector<HTMLElement>("[data-publish]")?.addEventListener("click", () => {
    void publishDraft(state).then(() => {
      if (state.publishedPackageId) {
        state.dirty = false;
        state.baseline = structuredClone(state.draft);
      }
      renderSetView(container, state);
      flashStatus(container, state);
    });
  });
}

async function openClassicEditor(container: HTMLElement, state: AppState, selected?: { section: string; index: number }, forceMode?: "guided" | "full"): Promise<void> {
  const route: Extract<AppRoute, { kind: "editor" }> = { kind: "editor", workspace: state.setId };
  if (selected) {
    const items = state.draft[selected.section as DetailSection] as Array<{ id?: string; sequenceId?: string }>;
    const record = items[selected.index];
    route.section = selected.section as DetailSection;
    route.key = record?.id ?? record?.sequenceId;
  }
  pushRoute(route);
  activeEditorRoute = route;
  editorMountPending = true;
  try {
    const { mountEditor } = await import("../editor/main");
    mountEditor({
      setId: state.setId,
      draft: state.draft,
      capabilities: state.capabilities,
      selected,
      forceMode,
      onNavigation: navigation => editorNavigation(route, navigation),
      onSave: () => saveDraft(state),
      knownSets: await fetchKnownSetQuests(state, state.setId),
      onDraftChange: () => {
        state.validation = validateContentSet(state.draft, state.capabilities);
        refreshDirty(state);
        persistLocal(state);
      },
      onRecordEdited: (section, key) => markRecordEdited(state, state.setId, section, key),
      onDiscardRecord: (section, key) => discardRecord(state, state.setId, section, key),
      onExitDiscard: () => {
        void resetSetFromCloud(container, state, state.setId, true, renderSetView).then(ok => {
          if (!ok) {
            state.status = "The published version could not be reloaded.";
            renderSetView(container, state);
          }
        });
      },
      tabs: state.tabs[state.setId] ?? [],
      activeTabKey: selected ? (state.draft[selected.section as DetailSection] as unknown as Array<{ id?: string; sequenceId?: string }>)[selected.index]?.id ?? "" : "",
      onSwitchTab: (section, key, step, mode) => {
        updateActiveTab(state, state.setId, section, key, { step, mode });
        void openTabTarget(container, state, state.setId, {
          workspace: state.setId, section: section as DetailSection, key, label: key, step, mode
        });
      },
      onCloseTab: key => {
        const tabs = state.tabs[state.setId] ?? [];
        const closed = tabs.find(item => item.key === key);
        const index = tabs.findIndex(item => item.key === key && (item.section ?? "") === (closed?.section ?? ""));
        const remaining = tabs.filter(item => !(item.key === key && (item.section ?? "") === (closed?.section ?? "")));
        syncEditorTabs(state, state.setId, remaining);
        if (key !== route.key) {
          // Closing a background tab must leave the current record open.
          removeTabFromChrome(container, closed?.section ?? "", key);
          return;
        }
        if (remaining.length) {
          const neighbour = remaining[Math.min(Math.max(index - 1, 0), remaining.length - 1)];
          void openTabTarget(container, state, state.setId, neighbour);
        } else renderSetView(container, state);
      },
      onTabState: (step, mode) => {
        if (route.key) updateActiveTab(state, state.setId, route.section ?? "", route.key, { step, mode });
      },
      onBack: () => renderSetView(container, state),
      onPublish: () => publishDraft(state),
      canPublishEditor: () => state.validation.valid && canPublish()
    });
  } catch (error) {
    if (reloadForStaleChunk(error)) return;
    state.status = error instanceof Error ? error.message : "The editor could not be opened.";
    renderSetView(container, state);
  }
}



async function restoreRoute(route: AppRoute): Promise<void> {
  const container = appContainer;
  const state = appState;
  if (!container || !state) return;
  restoringRoute = true;
  try {
    if (route.kind === "browser") {
      state.setId = "";
      state.view = "browser";
      renderBrowser(container, state);
    } else if (route.kind === "set") {
      await openSet(container, state, route.setId);
    } else if (activeEditorRoute && activeEditorRoute.workspace === route.workspace &&
      activeEditorRoute.section === route.section && activeEditorRoute.key === route.key) {
      // Same record: replay just the guided step/mode, keeping unsaved editor state.
      const { setEditorNavigation } = await import("../editor/main");
      setEditorNavigation(route.step ?? 0, route.mode ?? "guided");
    } else if (route.section && route.key) {
      const restored = await continueEditing(container, state, {
        workspace: route.workspace, section: route.section, key: route.key,
        step: route.step, mode: route.mode
      });
      if (!restored) {
        state.status = "That content is no longer available.";
        renderBrowser(container, state);
      }
    } else {
      if (state.setId !== route.workspace) await openSet(container, state, route.workspace);
      await openClassicEditor(container, state);
    }
  } finally {
    restoringRoute = false;
  }
}

/** Mounts the set manager into the app root after authentication. */
let appMounted = false;

export async function mountApp(container: HTMLElement): Promise<void> {
  // A fresh page load with an editor/set hash restores that screen. Re-mounts in
  // the same document (tests, sign-in rerenders) return to the dashboard.
  const initialRoute = appMounted ? null : parseRouteHash(location.hash);
  pruneStaleDrafts();
  const capabilities = await loadCapabilities();
  const session = loadSession();
  const state: AppState = {
    capabilities, sets: [], view: "browser", activeSection: "missions", setId: "", draft: emptyContentSet("", ""),
    draftVersion: 0, status: "", validation: { valid: false, issues: [] },
    help: session.help, savedAt: session.savedAt, lastEdited: session.lastEdited,
    recent: session.recent, pending: session.pending, unpublished: session.unpublished, tabs: session.tabs,
    dirty: false, baseline: null
  };
  appContainer = container;
  appState = state;
  history.replaceState(null, "", location.hash || "#/");
  routeHash = location.hash || "#/";
  if (!popStateBound) {
    popStateBound = true;
    window.addEventListener("popstate", () => {
      routeHash = location.hash || "#/";
      const route = parseRouteHash(location.hash) ?? { kind: "browser" as const };
      void restoreRoute(route);
    });
  }
  await refreshSets(state);
  if (initialRoute && initialRoute.kind !== "browser") await restoreRoute(initialRoute);
  else renderBrowser(container, state);
  appMounted = true;
}


