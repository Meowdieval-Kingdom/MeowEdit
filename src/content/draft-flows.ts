import { createSetRequest, isDraftConflict, publishRequest, saveDraftRequest, type MissionSetDraftResponse } from "./endpoints";
import { validateContentSet } from "./validation";
import { clearWorkspace, hasUnsyncedWorkspace, markWorkspaceSynced } from "../editor/workspace-store";
import { loadPublishedSnapshot, savePublishedSnapshot } from "./snapshots";
import { saveSession } from "./session";
import { canPublishForSet, getBridgeFetch, getBridgeUserId } from "../bridge-context";
import { namedRef } from "./factory";
import type { AppState, DetailSection, SetSummary } from "./app";
import type { SetAudit } from "./endpoints";
import { escapeHtml } from "./html";
import { withDeadline } from "../request-timeout";
import type { ContentSetDocument } from "./types";

export interface LocalRecord {
  draft: ContentSetDocument;
  draftVersion: number;
  publishedPackageId?: string;
  /** Last cloud-synced draft: the baseline every local-change diff is measured against. */
  syncedDraft?: ContentSetDocument;
}

export const SECTION_LABELS: Record<DetailSection, string> = {
  missions: "Mission", quests: "Quest", armies: "Army", dialogues: "Dialogue"
};
export const SECTION_SINGULAR: Record<DetailSection, "mission" | "quest" | "army" | "dialogue"> = {
  missions: "mission", quests: "quest", armies: "army", dialogues: "dialogue"
};
export const SECTIONS = Object.keys(SECTION_LABELS) as DetailSection[];


const emptyLabel = () => ({ default: "", locales: {} });
const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const asNamedRef = (value: unknown): unknown => {
  if (typeof value === "string") return value.trim() ? namedRef(value) : undefined;
  if (value && typeof value === "object" && !Array.isArray(value) && typeof (value as { id?: unknown }).id === "string")
    return value;
  return undefined;
};
const asNamedRefList = (value: unknown): unknown[] => {
  if (typeof value === "string") return value ? [namedRef(value)] : [];
  if (!Array.isArray(value)) return [];
  return value.map(asNamedRef).filter(Boolean);
};

/**
 * Converts the published/backend wire draft into the editor's strict v2 shape.
 * The backend accepts both string and NamedRef forms; MeowEdit only authors one.
 */

export function localKey(): string {
  return "meowedit.v2.sets." + (getBridgeUserId() ?? "local");
}

export function isCurrentDraft(value: unknown): value is ContentSetDocument {
  const draft = value as Partial<ContentSetDocument> | null;
  return !!draft && draft.schemaVersion === 2 && !!draft.set &&
    (draft.set.kind === "missions" || draft.set.kind === "data") &&
    Array.isArray(draft.quests) && Array.isArray(draft.armies) &&
    Array.isArray(draft.missions) && Array.isArray(draft.dialogues);
}

/** A local/cloud draft with no records cannot shadow a published package that has content. */

export function isEmptyDraft(draft: ContentSetDocument): boolean {
  return draft.missions.length === 0 && draft.quests.length === 0 &&
    draft.armies.length === 0 && draft.dialogues.length === 0;
}

export function normalizeDraft(draft: ContentSetDocument): ContentSetDocument {
  draft.schemaVersion = 2;
  draft.set.schemaVersion = 2;
  for (const [questIndex, rawQuest] of (draft.quests as unknown as Record<string, unknown>[]).entries()) {
    if (typeof rawQuest.id !== "string" || !rawQuest.id.trim()) rawQuest.id = `quest-${questIndex + 1}`;
    if (!rawQuest.title) rawQuest.title = { default: `Quest ${questIndex + 1}`, locales: {} };
    else if (typeof rawQuest.title === "string") rawQuest.title = { default: rawQuest.title, locales: {} };
    if (typeof rawQuest.sourceSlot === "number") rawQuest.sourceSlot = String(rawQuest.sourceSlot);
    else if (rawQuest.sourceSlot == null) rawQuest.sourceSlot = "-1";
    if (typeof rawQuest.speakerUnitId === "string")
      rawQuest.speakerUnitId = rawQuest.speakerUnitId.trim() ? namedRef(rawQuest.speakerUnitId) : undefined;
    else if (rawQuest.speakerUnitId != null && !asNamedRef(rawQuest.speakerUnitId))
      rawQuest.speakerUnitId = undefined;

    const extension = asRecord(rawQuest.meowEdit);
    extension.schemaVersion = 2;
    const links = asRecord(extension.dialogueLinks);
    for (const slot of ["offer", "active", "completion", "failure"])
      links[slot] = asNamedRefList(links[slot]);
    extension.dialogueLinks = links;
    if (!extension.logicKind) extension.logicKind = "standard";

    const timer = asRecord(extension.timer);
    for (const key of ["decisionId", "payOutcomeId", "waitOutcomeId", "counterId"])
      if (!asNamedRef(timer[key])) timer[key] = namedRef("none");
    if (!Number.isInteger(timer.counterTarget)) timer.counterTarget = 0;
    if (!timer.counterLabel) timer.counterLabel = emptyLabel();
    if (!timer.countEvent) timer.countEvent = "any-battle-completed";
    if (!timer.paymentResource) timer.paymentResource = "sardines";
    if (!Number.isInteger(timer.paymentAmount)) timer.paymentAmount = 0;
    if (typeof timer.paymentCompletesImmediately !== "boolean") timer.paymentCompletesImmediately = false;
    if (!Array.isArray(timer.completionEffects)) timer.completionEffects = [];
    extension.timer = timer;

    if (extension.killCount == null) extension.killCount = null;
    else {
      const killCount = asRecord(extension.killCount);
      if (!killCount.targetKind) killCount.targetKind = "unit";
      if (!asNamedRef(killCount.targetId)) killCount.targetId = namedRef("none");
      if (!Number.isInteger(killCount.count)) killCount.count = 1;
      extension.killCount = killCount;
    }
    for (const key of ["completionEffects", "fetchItems", "battleTargets", "minimumNodeDistances"])
      if (!Array.isArray(extension[key])) extension[key] = [];
    rawQuest.meowEdit = extension;
  }

  for (const [armyIndex, rawArmy] of (draft.armies as unknown as Record<string, unknown>[]).entries()) {
    rawArmy.schemaVersion = 2;
    if (typeof rawArmy.id !== "string" || !rawArmy.id.trim()) rawArmy.id = `army-${armyIndex + 1}`;
    if (!rawArmy.name) rawArmy.name = { default: `Army ${armyIndex + 1}`, locales: {} };
    else if (typeof rawArmy.name === "string") rawArmy.name = { default: rawArmy.name, locales: {} };
    if (!Array.isArray(rawArmy.units)) rawArmy.units = [];
    for (const rawUnit of rawArmy.units as unknown as Record<string, unknown>[]) {
      if (!asNamedRef(rawUnit.unitId)) rawUnit.unitId = namedRef("none");
      if (!Number.isInteger(rawUnit.x)) rawUnit.x = 0;
      if (!Number.isInteger(rawUnit.y)) rawUnit.y = 0;
      if (!Array.isArray(rawUnit.spellIds)) rawUnit.spellIds = [];
    }
    for (const key of ["spellIds", "blessingIds"]) if (!Array.isArray(rawArmy[key])) rawArmy[key] = [];
    if (!Array.isArray(rawArmy.CellBlessingPicks)) rawArmy.CellBlessingPicks = [];
  }

  for (const [missionIndex, rawMission] of (draft.missions as unknown as Record<string, unknown>[]).entries()) {
    rawMission.schemaVersion = 2;
    if (typeof rawMission.id !== "string" || !rawMission.id.trim()) rawMission.id = `mission-${missionIndex + 1}`;
    if (!rawMission.name) rawMission.name = { default: `Mission ${missionIndex + 1}`, locales: {} };
    else if (typeof rawMission.name === "string") rawMission.name = { default: rawMission.name, locales: {} };
    if (!rawMission.description) rawMission.description = emptyLabel();
    if (!asNamedRef(rawMission.boardPreviewUnitId)) rawMission.boardPreviewUnitId = namedRef("none");
    if (!Array.isArray(rawMission.questIds)) rawMission.questIds = [];
    else rawMission.questIds = rawMission.questIds.map(asNamedRef).filter(Boolean);
    if (!Array.isArray(rawMission.floors)) rawMission.floors = [];
    if (!Array.isArray(rawMission.events)) rawMission.events = [];

    for (const rawFloor of rawMission.floors as unknown as Record<string, unknown>[]) {
      if (!rawFloor.id) rawFloor.id = "floor-1";
      if (!Number.isInteger(rawFloor.number)) rawFloor.number = 1;
      if (!rawFloor.mode) rawFloor.mode = "authored";
      if (!rawFloor.questPoolMode) rawFloor.questPoolMode = "mission";
      if (!rawFloor.shopPoolMode) rawFloor.shopPoolMode = "mission";
      if (!Array.isArray(rawFloor.questPoolIds)) rawFloor.questPoolIds = [];
      if (!Array.isArray(rawFloor.shopPoolKinds)) rawFloor.shopPoolKinds = [];
      if (!rawFloor.randomSettings) rawFloor.randomSettings = {};
      const random = asRecord(rawFloor.randomSettings);
      if (!Number.isInteger(random.nodeCount)) random.nodeCount = 12;
      if (!Number.isInteger(random.questNodeCount)) random.questNodeCount = 2;
      if (!Number.isInteger(random.shopNodeCount)) random.shopNodeCount = 3;
      rawFloor.randomSettings = random;
      if (!Array.isArray(rawFloor.nodes)) rawFloor.nodes = [];
      if (!Array.isArray(rawFloor.routes)) rawFloor.routes = [];

      for (const rawNode of rawFloor.nodes as unknown as Record<string, unknown>[]) {
        if (!rawNode.id) rawNode.id = "node";
        if (!rawNode.label) rawNode.label = { default: String(rawNode.id), locales: {} };
        else if (typeof rawNode.label === "string") rawNode.label = { default: rawNode.label, locales: {} };
        if (!rawNode.kind) rawNode.kind = "Start";
        if (!Number.isFinite(rawNode.x)) rawNode.x = 0;
        if (!Number.isFinite(rawNode.y)) rawNode.y = 0;
        // Node army/quest/faction/reward refs are optional: preserve omission
        // (and drop the legacy "none" sentinel) instead of inventing a target.
        for (const key of ["armyId", "questId", "enemyFactionId", "rewardContentId"]) {
          const normalized = asNamedRef(rawNode[key]) as { id?: unknown } | undefined;
          if (normalized && typeof normalized.id === "string" && normalized.id && normalized.id !== "none") rawNode[key] = normalized;
          else delete rawNode[key];
        }
        if (!rawNode.rewardKind) rawNode.rewardKind = "Sardines";
        if (!Number.isInteger(rawNode.rewardAmount)) rawNode.rewardAmount = 0;
        if (!rawNode.shopOfferMode) rawNode.shopOfferMode = "generated";
        if (!Array.isArray(rawNode.shopOffers)) rawNode.shopOffers = [];
      }
      for (const rawRoute of rawFloor.routes as unknown as Record<string, unknown>[]) {
        if (!rawRoute.id) rawRoute.id = "route";
        if (!rawRoute.fromNodeId) rawRoute.fromNodeId = "";
        if (!rawRoute.toNodeId) rawRoute.toNodeId = "";
        if (typeof rawRoute.oneWay !== "boolean") rawRoute.oneWay = false;
      }
    }

    if (!rawMission.settings) rawMission.settings = {};
    const settings = asRecord(rawMission.settings);
    if (!Number.isInteger(settings.startingLives)) settings.startingLives = 3;
    if (!Number.isInteger(settings.startingSardines)) settings.startingSardines = 10;
    if (!Number.isInteger(settings.startingNodeCount)) settings.startingNodeCount = 12;
    const playerFaction = asNamedRef(settings.playerFactionId) as { id?: unknown } | undefined;
    if (playerFaction && typeof playerFaction.id === "string" && playerFaction.id && playerFaction.id !== "none") settings.playerFactionId = playerFaction;
    else delete settings.playerFactionId;
    if (typeof settings.factionSelectionEnabled !== "boolean") settings.factionSelectionEnabled = true;
    if (typeof settings.battleShopEnabled !== "boolean") settings.battleShopEnabled = true;
    if (!Array.isArray(settings.shopPoolKinds)) settings.shopPoolKinds = [];
    if (!Number.isInteger(settings.questNodeCountPerRandomFloor)) settings.questNodeCountPerRandomFloor = 2;
    if (!Number.isInteger(settings.shopNodeCountPerRandomFloor)) settings.shopNodeCountPerRandomFloor = 3;
    if (!Number.isInteger(settings.nodeGrowthPerFloor)) settings.nodeGrowthPerFloor = 2;
    if (typeof settings.continueWithGeneratedFloors !== "boolean") settings.continueWithGeneratedFloors = false;
    if (typeof settings.blessingsEnabled !== "boolean") settings.blessingsEnabled = true;
    if (typeof settings.restoreArmyAfterLoss !== "boolean") settings.restoreArmyAfterLoss = true;
    rawMission.settings = settings;

    for (const rawEvent of rawMission.events as unknown as Record<string, unknown>[]) {
      if (!rawEvent.id) rawEvent.id = "event";
      if (!rawEvent.trigger) rawEvent.trigger = "mission-start";
      if (!Number.isInteger(rawEvent.floorNumber)) rawEvent.floorNumber = 0;
      if (rawEvent.nodeId === "") rawEvent.nodeId = undefined;
      if (!Array.isArray(rawEvent.conditions)) rawEvent.conditions = [];
      if (!Array.isArray(rawEvent.actions)) rawEvent.actions = [];
      if (!rawEvent.oneShot) rawEvent.oneShot = "per-run";
    }
  }

  for (const [dialogueIndex, rawDialogue] of (draft.dialogues as unknown as Record<string, unknown>[]).entries()) {
    rawDialogue.schemaVersion = 2;
    if (typeof rawDialogue.sequenceId !== "string" || !rawDialogue.sequenceId.trim())
      rawDialogue.sequenceId = `dialogue-${dialogueIndex + 1}`;
    if (!Array.isArray(rawDialogue.nodes)) rawDialogue.nodes = [];
    const rawNodes = rawDialogue.nodes as Record<string, unknown>[];
    if (!rawDialogue.startNodeId && (rawNodes[0] as { id?: string } | undefined)?.id)
      rawDialogue.startNodeId = (rawNodes[0] as { id: string }).id;
    if (!rawDialogue.pauseMode) rawDialogue.pauseMode = "pause";
    if (!Number.isFinite(rawDialogue.defaultCharactersPerSecond) || Number(rawDialogue.defaultCharactersPerSecond) <= 0)
      rawDialogue.defaultCharactersPerSecond = 30;

    for (const rawNode of rawNodes) {
      if (!rawNode.id) rawNode.id = "node";
      if (!rawNode.headline) rawNode.headline = emptyLabel();
      else if (typeof rawNode.headline === "string") rawNode.headline = { default: rawNode.headline, locales: {} };
      if (rawNode.textSpeed == null) rawNode.textSpeed = "default";
      if (!Array.isArray(rawNode.speakers)) rawNode.speakers = [];
      if (!Array.isArray(rawNode.segments)) rawNode.segments = [];
      if (!Array.isArray(rawNode.actions)) rawNode.actions = [];

      for (const rawAction of rawNode.actions as unknown as Record<string, unknown>[]) {
        if (rawAction.targetNodeId == null) rawAction.targetNodeId = "";
        else if (typeof rawAction.targetNodeId !== "string") rawAction.targetNodeId = String(rawAction.targetNodeId);
        if (!rawAction.label) rawAction.label = emptyLabel();
        else if (typeof rawAction.label === "string") rawAction.label = { default: rawAction.label, locales: {} };
      }
      for (const rawSegment of rawNode.segments as unknown as Record<string, unknown>[]) {
        if (!Array.isArray(rawSegment.speakerIds)) rawSegment.speakerIds = [];
        if (!rawSegment.text) rawSegment.text = emptyLabel();
        else if (typeof rawSegment.text === "string") rawSegment.text = { default: rawSegment.text, locales: {} };
      }
      for (const rawSpeaker of rawNode.speakers as unknown as Record<string, unknown>[]) {
        if (!rawSpeaker.id) rawSpeaker.id = "speaker";
        if (!rawSpeaker.displayName) rawSpeaker.displayName = emptyLabel();
        else if (typeof rawSpeaker.displayName === "string") rawSpeaker.displayName = { default: rawSpeaker.displayName, locales: {} };
        if (!rawSpeaker.side) rawSpeaker.side = "left";
        if (!rawSpeaker.mood) rawSpeaker.mood = "Normal";
        if ("defaultVfx" in rawSpeaker) delete rawSpeaker.defaultVfx;
      }
    }
  }
  return draft;
}

/** Runs the compatibility normalizer and reports whether it changed anything. */

export function normalizeDraftReporting(draft: ContentSetDocument): boolean {
  const before = JSON.stringify(draft);
  normalizeDraft(draft);
  return before !== JSON.stringify(draft);
}

/**
 * Older caches may predate the mission settings flags. Default the missing
 * booleans to true on any loaded draft so validation never fails on a phantom
 * "expected boolean" error for records saved before the flags existed.
 */

export function normalizeDraftSettings(draft: ContentSetDocument): ContentSetDocument {
  for (const mission of draft.missions) {
    const settings = mission.settings as { blessingsEnabled?: boolean; restoreArmyAfterLoss?: boolean };
    if (settings.blessingsEnabled === undefined) settings.blessingsEnabled = true;
    if (settings.restoreArmyAfterLoss === undefined) settings.restoreArmyAfterLoss = true;
  }
  return draft;
}

export function rawStorage(): Record<string, unknown> {
  try {
    const value = JSON.parse(localStorage.getItem(localKey()) ?? "{}") as unknown;
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/** Drop stale cached drafts once at startup so no reader has to guard against them. */

export function pruneStaleDrafts(): void {
  const raw = rawStorage();
  let changed = false;
  for (const [setId, value] of Object.entries(raw)) {
    if (!isCurrentDraft((value as Partial<LocalRecord> | null)?.draft)) {
      delete raw[setId];
      changed = true;
    }
  }
  if (changed) {
    try { localStorage.setItem(localKey(), JSON.stringify(raw)); } catch { /* storage unavailable; pruning is best-effort */ }
  }
}

export function storage(): Record<string, LocalRecord> {
  return rawStorage() as Record<string, LocalRecord>;
}

export function writeSession(state: AppState): void {
  saveSession({
    help: state.help, savedAt: state.savedAt, setId: state.setId || null,
    lastEdited: state.lastEdited, recent: state.recent,
    pending: state.pending, unpublished: state.unpublished, tabs: state.tabs
  });
}

export function syncSession(state: AppState): void {
  state.savedAt = new Date().toISOString();
  writeSession(state);
}

export function persistLocal(state: AppState): void {
  const records = storage();
  records[state.setId] = {
    draft: state.draft,
    draftVersion: state.draftVersion,
    publishedPackageId: state.publishedPackageId,
    syncedDraft: records[state.setId]?.syncedDraft
  };
  try {
    localStorage.setItem(localKey(), JSON.stringify(records));
    syncSession(state);
  } catch {
    state.status = "Local storage is full; the draft could not be cached.";
    showToast("Local storage is full. Changes may not be saved.", "warning");
  }
}

/** Records the current draft as the cloud-synced baseline (after a successful save/publish/load). */
export function storeSyncedDraft(state: AppState, setId: string): void {
  const records = storage();
  records[setId] = {
    draft: state.draft,
    draftVersion: state.draftVersion,
    publishedPackageId: state.publishedPackageId,
    syncedDraft: structuredClone(state.draft)
  };
  try {
    localStorage.setItem(localKey(), JSON.stringify(records));
  } catch {
    // Advisory cache; the in-memory baseline still drives this session.
  }
}

export function showToast(message: string, kind: "success" | "warning" | "error" = "success"): void {
  let region = document.querySelector<HTMLElement>("#toast-region");
  if (!region) {
    region = document.createElement("div");
    region.id = "toast-region";
    region.className = "toast-region";
    region.setAttribute("aria-live", "polite");
    document.body.append(region);
  }
  const toast = document.createElement("div");
  toast.className = "toast" + (kind === "success" ? "" : " toast-" + kind);
  toast.innerHTML = '<span class="toast-mark">' + (kind === "success" ? "✓" : "!") + "</span><span>" + escapeHtml(message) + "</span>";
  region.append(toast);
  window.setTimeout(() => {
    toast.classList.add("is-leaving");
    window.setTimeout(() => toast.remove(), 250);
  }, 3200);
}

export class RequestError extends Error {
  constructor(message: string, readonly status: number, readonly body?: unknown) {
    super(message);
    this.name = "RequestError";
  }
}

export async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const request = getBridgeFetch();
  if (!request) throw new Error("The authenticated Bridge connection is unavailable.");
  const { response, body } = await withDeadline(async signal => {
    const result = await request(path, { ...init, signal });
    return { response: result, body: await result.json().catch(() => null) as (T & { error?: string }) | null };
  }, undefined, init?.signal);
  if (!response.ok) throw new RequestError(body?.error ?? "The request failed (" + response.status + ").", response.status, body);
  if (body == null) throw new RequestError("The server returned an empty response.", response.status);
  return body as T;
}

export function markSetSaved(state: AppState, setId: string): void {
  state.pending = state.pending.filter(item => item.setId !== setId);
  if (!state.unpublished.includes(setId)) state.unpublished = [...state.unpublished, setId];
  syncSession(state);
}

export function unpublishedCount(setId: string): number {
  const published = loadPublishedSnapshot(setId);
  const current = storage()[setId]?.draft;
  if (!published || !current) return 0;
  let count = 0;
  for (const section of SECTIONS) {
    const before = published[section] as unknown[];
    const after = current[section] as unknown[];
    for (let index = 0; index < Math.max(before.length, after.length); index++)
      if (JSON.stringify(before[index]) !== JSON.stringify(after[index])) count += 1;
  }
  return count;
}

export function markSetPublished(state: AppState, setId: string): void {
  state.pending = state.pending.filter(item => item.setId !== setId);
  state.unpublished = state.unpublished.filter(id => id !== setId);
  syncSession(state);
}

/** Rebuilds an authoring draft from the live published package (no browser-local snapshot). */

export async function fetchPublishedAsDraft(state: AppState, setId: string): Promise<ContentSetDocument | null> {
  const packageId = state.sets.find(item => item.setId === setId)?.publishedPackageId
    ?? storage()[setId]?.publishedPackageId;
  if (!packageId) return null;
  const pkg = await requestJson<{ files: Array<{ path: string; content: string }> }>(
    "/v1/content/missions/" + encodeURIComponent(packageId));
  let files: Map<string, Record<string, unknown>>;
  try {
    files = new Map(pkg.files.map(file => [file.path, JSON.parse(file.content) as Record<string, unknown>]));
  } catch {
    return null;
  }
  const setDocument = files.get("set.json") ?? {};
  const extension = files.get("extensions/meowedit-v1.json") as { quests?: unknown[] } | undefined;
  const quests = ((files.get("quests/Definitions.json") as { quests?: unknown[] } | undefined)?.quests ?? [])
    .map((quest, index) => ({ ...(quest as object), meowEdit: extension?.quests?.[index] ?? {} }));
  const draft = {
    schemaVersion: 2,
    set: setDocument,
    quests,
    armies: (files.get("armies/ArmyConfigurations.json") as { armies?: unknown[] } | undefined)?.armies ?? [],
    missions: (files.get("missions/Missions.json") as { missions?: unknown[] } | undefined)?.missions ?? [],
    dialogues: [...files.entries()]
      .filter(([path]) => path.startsWith("dialogues/") && path.endsWith(".json"))
      .map(([, value]) => structuredClone(value))
  } as unknown as ContentSetDocument;
  normalizeDraft(draft);
  normalizeDraftSettings(draft);
  let validation = validateContentSet(draft, state.capabilities);
  if (!validation.valid) {
    // Older deployed bundles may not know the vfx fields yet. Strip only those
    // optional fields so a newer published draft can still be opened.
    for (const dialogue of draft.dialogues) {
      for (const node of dialogue.nodes ?? []) {
        for (const segment of node.segments ?? []) {
          delete (segment as { vfx?: unknown }).vfx;
          delete (segment as { vfxLoop?: unknown }).vfxLoop;
        }
      }
    }
    validation = validateContentSet(draft, state.capabilities);
  }
  return validation.valid ? draft : null;
}

/** Replaces the set's local authoring state with a fresh cloud copy. */

export async function resetSetFromCloud(container: HTMLElement, state: AppState, setId: string, published: boolean, renderView: (container: HTMLElement, state: AppState) => void): Promise<boolean> {
  try {
    let draft: ContentSetDocument | null;
    if (published) draft = await fetchPublishedAsDraft(state, setId);
    else {
      const loaded = await requestJson<{ draft: ContentSetDocument; audit?: SetAudit }>(
        "/v1/editor/mission-sets/" + encodeURIComponent(setId));
      if (loaded.audit) state.audit = loaded.audit;
      draft = normalizeDraft(loaded.draft);
    }
    if (!draft) return false;
    if (isEmptyDraft(draft)) {
      const publishedDraft = await fetchPublishedAsDraft(state, setId).catch(() => null);
      if (publishedDraft && !isEmptyDraft(publishedDraft)) draft = publishedDraft;
    }
    normalizeDraftSettings(draft);
    clearWorkspace(setId);
    state.pending = state.pending.filter(item => item.setId !== setId);
    state.tabs = { ...state.tabs, [setId]: [] };
    state.draft = structuredClone(draft);
    state.dirty = false;
    state.baseline = structuredClone(draft);
    state.validation = validateContentSet(state.draft, state.capabilities);
    storeSyncedDraft(state, setId);
    persistLocal(state);
    syncSession(state);
    renderView(container, state);
    return true;
  } catch {
    return false;
  }
}

export function flashStatus(container: HTMLElement, state: AppState): void {
  const element = container.querySelector<HTMLElement>("[data-status]");
  if (element) element.textContent = state.status;
}

/** Opens the single classic editor, which owns both Guided and Full modes per category. */

export type MergeChoice = "mine" | "cloud";

export interface DraftMergeEntry {
  /** Stable merge key: `section:id` per record, or `set` for set-level fields. */
  key: string;
  section: DetailSection | "set";
  id: string;
  label: string;
  presence: "mine-only" | "cloud-only" | "both";
  /** Which side actually changed the record relative to the last synced baseline. */
  changeOrigin: "mine" | "cloud" | "both";
  defaultChoice: MergeChoice;
}

function mergeRecordId(item: unknown): string {
  const record = asRecord(item);
  if (typeof record.id === "string" && record.id) return record.id;
  if (typeof record.sequenceId === "string") return record.sequenceId;
  return "";
}

function mergeRecordLabel(section: DetailSection, item: unknown): string {
  const record = asRecord(item);
  const textOf = (value: unknown): string => {
    const textRecord = asRecord(value);
    return typeof textRecord.default === "string" ? textRecord.default : "";
  };
  const label = section === "quests" ? textOf(record.title)
    : section === "dialogues" ? (typeof record.sequenceId === "string" ? record.sequenceId : "")
    : textOf(record.name);
  return label || mergeRecordId(item) || SECTION_LABELS[section];
}

/** Record-level difference between the local draft and the newer cloud draft, classified against the last synced baseline when available. */
export function diffDrafts(
  mine: ContentSetDocument,
  theirs: ContentSetDocument,
  baseline?: ContentSetDocument | null
): DraftMergeEntry[] {
  const entries: DraftMergeEntry[] = [];
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
  const originFor = (mineValue: unknown, theirsValue: unknown, baseValue: unknown): DraftMergeEntry["changeOrigin"] => {
    if (!baseline) return "both";
    const mineChanged = !same(mineValue, baseValue);
    const cloudChanged = !same(theirsValue, baseValue);
    return mineChanged && cloudChanged ? "both" : cloudChanged ? "cloud" : "mine";
  };
  if (!same(mine.set, theirs.set)) {
    const origin = originFor(mine.set, theirs.set, baseline?.set);
    entries.push({
      key: "set", section: "set", id: "set", label: "Set settings (name, mission order, visibility)",
      presence: "both", changeOrigin: origin, defaultChoice: origin === "cloud" ? "cloud" : "mine"
    });
  }
  for (const section of SECTIONS) {
    const mineItems = (mine[section] as unknown[]) ?? [];
    const theirsItems = (theirs[section] as unknown[]) ?? [];
    const baseItems = (baseline?.[section] as unknown[]) ?? [];
    const mineById = new Map(mineItems.map(item => [mergeRecordId(item), item]));
    const theirsById = new Map(theirsItems.map(item => [mergeRecordId(item), item]));
    const baseById = new Map(baseItems.map(item => [mergeRecordId(item), item]));
    const ids: string[] = [];
    for (const item of [...mineItems, ...theirsItems]) {
      const id = mergeRecordId(item);
      if (id && !ids.includes(id)) ids.push(id);
    }
    for (const id of ids) {
      const mineItem = mineById.get(id);
      const theirsItem = theirsById.get(id);
      if (mineItem !== undefined && theirsItem !== undefined && same(mineItem, theirsItem)) continue;
      const presence: DraftMergeEntry["presence"] = mineItem === undefined ? "cloud-only"
        : theirsItem === undefined ? "mine-only" : "both";
      const origin = presence === "mine-only" ? "mine" : presence === "cloud-only" ? "cloud"
        : originFor(mineItem, theirsItem, baseById.get(id));
      entries.push({
        key: section + ":" + id, section, id,
        label: mergeRecordLabel(section, mineItem ?? theirsItem),
        presence, changeOrigin: origin,
        defaultChoice: origin === "cloud" ? "cloud" : "mine"
      });
    }
  }
  return entries;
}

/** Builds the merged draft from per-record choices; ambiguous/missing choices default to the safe side. */
export function applyMergeChoices(
  mine: ContentSetDocument,
  theirs: ContentSetDocument,
  choices: ReadonlyMap<string, MergeChoice>
): ContentSetDocument {
  const merged = structuredClone(theirs) as ContentSetDocument;
  if (choices.get("set") !== "cloud") merged.set = structuredClone(mine.set);
  for (const section of SECTIONS) {
    const mineItems = (mine[section] as unknown[]) ?? [];
    const theirsItems = (theirs[section] as unknown[]) ?? [];
    const mineIds = new Set(mineItems.map(mergeRecordId));
    const theirsById = new Map(theirsItems.map(item => [mergeRecordId(item), item]));
    const included: unknown[] = [];
    mineItems.forEach(item => {
      const id = mergeRecordId(item);
      const choice = choices.get(section + ":" + id);
      if (choice === "cloud" && !theirsById.has(id)) return;
      included.push(structuredClone(choice === "cloud" ? theirsById.get(id) : item));
    });
    theirsItems.forEach(item => {
      const id = mergeRecordId(item);
      if (mineIds.has(id)) return;
      if (choices.get(section + ":" + id) === "mine") return;
      included.push(structuredClone(item));
    });
    (merged[section] as unknown[]) = included;
  }
  merged.set.missionOrder = merged.missions.map(mission => mission.id);
  return merged;
}

/** Asks which version of each differing record to keep. Resolves null when cancelled (nothing is overwritten). */
export function promptMergeChoices(
  entries: DraftMergeEntry[],
  cloudVersion: number
): Promise<Map<string, MergeChoice> | null> {
  return new Promise(resolve => {
    document.querySelectorAll(".merge-dialog").forEach(element => element.remove());
    const dialog = document.createElement("dialog");
    dialog.className = "confirm-dialog merge-dialog";
    dialog.setAttribute("aria-labelledby", "merge-dialog-title");
    const rows = entries.map((entry, index) => {
      const sub = entry.presence === "mine-only" ? "Only in your version"
        : entry.presence === "cloud-only" ? "Only in the cloud version"
        : entry.changeOrigin === "cloud" ? "Changed in the cloud version"
        : entry.changeOrigin === "mine" ? "Changed in your version" : "Changed in both versions";
      const scope = entry.section === "set" ? "Set" : SECTION_LABELS[entry.section];
      const radio = (value: MergeChoice, label: string) =>
        '<label class="merge-choice"><input type="radio" name="merge-' + index + '" value="' + value + '"' +
        (entry.defaultChoice === value ? " checked" : "") + "> " + label + "</label>";
      return '<div class="merge-row" data-merge-key="' + escapeHtml(entry.key) + '">' +
        '<div class="merge-row-main"><strong>' + escapeHtml(entry.label) + "</strong><small>" +
        escapeHtml(scope) + " · " + sub + "</small></div>" +
        '<div class="merge-options">' + radio("mine", "Mine") + radio("cloud", "Cloud") + "</div></div>";
    }).join("");
    dialog.innerHTML = '<h2 id="merge-dialog-title">The cloud draft changed (v' + cloudVersion + ")</h2>" +
      "<p>Someone saved newer changes while you were editing. Nothing is lost yet: choose per item which version to keep. " +
      "Items changed on both sides default to yours — switch those to Cloud if the cloud version should win.</p>" +
      '<div class="merge-list">' + rows + "</div>" +
      '<div class="dialog-actions"><button type="button" class="button button-outline" data-merge-cancel>Cancel — keep my local copy</button>' +
      '<button type="button" class="button button-primary" data-merge-confirm>Merge and save</button></div>';
    let settled = false;
    const settle = (value: Map<string, MergeChoice> | null) => {
      if (settled) return;
      settled = true;
      dialog.remove();
      resolve(value);
    };
    dialog.querySelector<HTMLElement>("[data-merge-cancel]")?.addEventListener("click", () => settle(null));
    dialog.addEventListener("cancel", () => settle(null));
    dialog.querySelector<HTMLElement>("[data-merge-confirm]")?.addEventListener("click", () => {
      const choices = new Map<string, MergeChoice>();
      entries.forEach((entry, index) => {
        const checked = dialog.querySelector<HTMLInputElement>('input[name="merge-' + index + '"]:checked');
        choices.set(entry.key, checked?.value === "cloud" ? "cloud" : "mine");
      });
      settle(choices);
    });
    document.body.append(dialog);
    try {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    } catch {
      dialog.setAttribute("open", "");
    }
  });
}

/**
 * Saves the draft, resolving a version conflict by merging with the newer cloud
 * draft instead of forcing a destructive refresh. Local work is never dropped
 * silently: cancelling the merge keeps the local copy untouched.
 */
export async function saveDraft(state: AppState): Promise<string> {
  if (!state.validation.valid) {
    state.status = "Fix the validation issues before uploading.";
    return state.status;
  }
  const finishSaved = (version: number, merged: boolean): string => {
    state.draftVersion = version;
    state.dirty = false;
    state.baseline = structuredClone(state.draft);
    state.status = "Saved changes to " + state.setId + " (v" + version + ")." +
      (merged ? " Cloud changes were merged in." : "") +
      " Publish to make them live for players.";
    markWorkspaceSynced(state.setId, state.draftVersion);
    markSetSaved(state, state.setId);
    storeSyncedDraft(state, state.setId);
    persistLocal(state);
    return state.status;
  };
  if (state.draftVersion === 0) {
    try {
      const result = await requestJson<{ draftVersion: number }>(
        "/v1/editor/mission-sets",
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(createSetRequest(state.setId, state.draft)) }
      );
      if (typeof result?.draftVersion !== "number") {
        state.status = "The server response was missing the draft version; nothing was marked saved.";
        return state.status;
      }
      const status = finishSaved(result.draftVersion, false);
      await refreshSets(state);
      return status;
    } catch (error) {
      state.status = error instanceof Error ? error.message : "Upload failed.";
      return state.status;
    }
  }
  let mergedAny = false;
  for (let attempt = 0; attempt < 2; attempt++) {
    let result: { draftVersion?: number; currentVersion?: number; code?: string } | undefined;
    try {
      result = await requestJson<{ draftVersion: number; currentVersion?: number; code?: string }>(
        "/v1/editor/mission-sets/" + encodeURIComponent(state.setId),
        { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(saveDraftRequest(state.draftVersion, state.draft)) }
      );
    } catch (error) {
      if (error instanceof RequestError && error.status === 409) {
        result = { code: "draft_conflict", currentVersion: (error.body as { currentVersion?: number } | undefined)?.currentVersion };
      } else {
        state.status = error instanceof Error ? error.message : "Upload failed.";
        return state.status;
      }
    }
    if (!isDraftConflict(result)) {
      if (typeof result?.draftVersion !== "number") {
        state.status = "The server response was missing the draft version; nothing was marked saved.";
        return state.status;
      }
      const status = finishSaved(result.draftVersion, mergedAny);
      await refreshSets(state);
      return status;
    }
    let cloud: MissionSetDraftResponse;
    try {
      cloud = await requestJson<MissionSetDraftResponse>(
        "/v1/editor/mission-sets/" + encodeURIComponent(state.setId));
    } catch {
      state.status = "Draft conflict: the cloud draft changed, but the newer version could not be loaded. " +
        "Your local changes are kept on this device — try saving again.";
      return state.status;
    }
    normalizeDraft(cloud.draft);
    normalizeDraftSettings(cloud.draft);
    const entries = diffDrafts(state.draft, cloud.draft, state.baseline);
    if (!entries.length) {
      state.draftVersion = cloud.draftVersion;
      continue;
    }
    const choices = await promptMergeChoices(entries, cloud.draftVersion);
    if (!choices) {
      state.status = "Save cancelled — the cloud draft is now v" + cloud.draftVersion +
        ". Your local changes are kept on this device; nothing was overwritten.";
      return state.status;
    }
    const mergedDraft = applyMergeChoices(state.draft, cloud.draft, choices);
    state.draft = mergedDraft;
    state.draftVersion = cloud.draftVersion;
    state.validation = validateContentSet(mergedDraft, state.capabilities);
    state.dirty = true;
    persistLocal(state);
    mergedAny = true;
    if (!state.validation.valid) {
      state.status = "Fix the validation issues in the merged draft before uploading. " +
        "Your merged local copy is kept — nothing was overwritten.";
      return state.status;
    }
  }
  state.status = "Draft conflict: the cloud draft changed again while saving. " +
    "Your local copy is kept on this device — try saving or publishing again.";
  return state.status;
}

export async function publishDraft(state: AppState): Promise<string> {
  if (!canPublishForSet(state.setId) || !state.validation.valid) return state.status;
  const confirmed = window.confirm(
    "Publish set \"" + state.setId + "\" to all players now?\n\n" +
    "This replaces the live version immediately. Tester saves made with the previous content hash will be reset at the Adventure gate."
  );
  if (!confirmed) {
    state.status = "Publish cancelled.";
    return state.status;
  }
  const needsSave = () => state.dirty || state.pending.some(item => item.setId === state.setId) || hasUnsyncedWorkspace(state.setId);
  if (needsSave()) {
    const saved = await saveDraft(state);
    if (!saved.startsWith("Saved changes")) return saved;
  }
  const publishOnce = async (): Promise<string> => {
    const result = await requestJson<{ packageId: string; contentHash?: string }>(
      "/v1/editor/mission-sets/" + encodeURIComponent(state.setId) + "/publish",
      { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(publishRequest(state.draftVersion)) }
    );
    state.publishedPackageId = result.packageId;
    savePublishedSnapshot(state.setId, state.draft);
    markSetPublished(state, state.setId);
    state.dirty = false;
    state.baseline = structuredClone(state.draft);
    state.status = "Published " + result.packageId + "." +
      (result.contentHash && !result.contentHash.startsWith(result.packageId.split("-").at(-1) ?? "")
        ? " The editor's local copy differs from the server draft; reopen the set to compare."
        : "");
    markWorkspaceSynced(state.setId, state.draftVersion);
    storeSyncedDraft(state, state.setId);
    persistLocal(state);
    await refreshSets(state);
    return state.status;
  };
  try {
    return await publishOnce();
  } catch (error) {
    if (error instanceof RequestError && error.status === 409) {
      // The cloud draft moved between saving and publishing: merge-and-save, then retry once.
      const saved = await saveDraft(state);
      if (!saved.startsWith("Saved changes")) return saved;
      try {
        return await publishOnce();
      } catch (retryError) {
        state.status = retryError instanceof Error ? retryError.message : "Publish failed.";
        return state.status;
      }
    }
    state.status = error instanceof Error ? error.message : "Publish failed.";
    return state.status;
  }
}

export async function refreshSets(state: AppState): Promise<void> {
  try {
    const result = await requestJson<{ sets: SetSummary[] }>("/v1/editor/mission-sets");
    state.sets = result.sets;
  } catch {
    // Keep the last known list; local drafts remain visible.
  }
}

/** Replays a hash route after the user presses browser Back/Forward. */
