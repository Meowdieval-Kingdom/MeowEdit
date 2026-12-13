import type { EditorContext } from "./editor-context";
import { activeArmyJson, activeDialogueJson, activeMissionJson, activeQuestJson, decodeZipText, parseImportedJson, suggestedFilename, MAX_IMPORT_FILE_BYTES } from "./export";
import { createStoredZip, readStoredZip } from "./zip";
import { packContentSet } from "../content/packer";
import { emptyContentSet } from "../content/factory";
import { workspaceToDraft } from "./convert";
import { createKey, type ArmyRecord, type DialogueRecord, type MissionRecord, type QuestRecord } from "./model";
import { normalizeArmy, normalizeMission, normalizeQuest } from "./import-normalizers";

function download(filename: string, content: Blob | string, mime = "application/json"): void {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mime + ";charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function exportActiveRecord(ctx: EditorContext): void {
  const dialogue = ctx.currentDialogue();
  if (dialogue) {
    download(suggestedFilename("dialogue", dialogue.sequence.sequenceId), activeDialogueJson(dialogue));
    ctx.showToast("Dialogue JSON downloaded.");
    return;
  }
  const quest = ctx.currentQuest();
  if (quest) {
    download(suggestedFilename("quest", quest.definition.id), activeQuestJson(quest));
    ctx.showToast("Quest JSON downloaded.");
    return;
  }
  const army = ctx.currentArmy();
  if (army) {
    download(suggestedFilename("army", army.id), activeArmyJson(army));
    ctx.showToast("Army JSON downloaded.");
    return;
  }
  const mission = ctx.currentMission();
  if (mission) {
    download(suggestedFilename("mission", mission.id), activeMissionJson(mission));
    ctx.showToast("Mission JSON downloaded.");
  }
}

export async function exportPackageFile(ctx: EditorContext): Promise<void> {
  const sourceDraft = ctx.mountDraft();
  const draft = sourceDraft
    ? structuredClone(sourceDraft)
    : emptyContentSet("scratch-set", "Scratch");
  workspaceToDraft(draft, ctx.workspace, ctx.capabilities);
  const packed = await packContentSet(draft);
  const blob = createStoredZip(packed.files.map(file => ({ path: packed.packageId + "/" + file.path, content: file.content })));
  download(packed.packageId + ".zip", blob, "application/zip");
  ctx.showToast("Content package " + packed.packageId + " downloaded.");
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
        ...(segment.animLoop !== undefined ? { animLoop: segment.animLoop } : {}),
        ...(segment.voiceEvent ? { voiceEvent: String(segment.voiceEvent) } : {}),
        ...(segment.vfx ? { vfx: String(segment.vfx) } : {}),
        ...(segment.vfxLoop !== undefined ? { vfxLoop: segment.vfxLoop } : {}),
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

function mergeDialogue(ctx: EditorContext, record: DialogueRecord): void {
  const index = ctx.workspace.dialogues.findIndex(item => item.sequence.sequenceId === record.sequence.sequenceId);
  if (index >= 0) ctx.workspace.dialogues[index] = { ...record, key: ctx.workspace.dialogues[index].key };
  else ctx.workspace.dialogues.push(record);
  ctx.workspace.selectedType = "dialogue";
  ctx.workspace.selectedKey = index >= 0 ? ctx.workspace.dialogues[index].key : record.key;
  ctx.workspace.activeNodeId = record.sequence.startNodeId;
  ctx.activeEditorStep = 0;
}

function mergeQuest(ctx: EditorContext, record: QuestRecord): void {
  const index = ctx.workspace.quests.findIndex(item => item.definition.id === record.definition.id);
  if (index >= 0) ctx.workspace.quests[index] = { ...record, key: ctx.workspace.quests[index].key };
  else ctx.workspace.quests.push(record);
  ctx.workspace.selectedType = "quest";
  ctx.workspace.selectedKey = index >= 0 ? ctx.workspace.quests[index].key : record.key;
  ctx.workspace.activeNodeId = null;
  ctx.activeEditorStep = 0;
}

function mergeArmy(ctx: EditorContext, record: ArmyRecord): void {
  const index = ctx.workspace.armies.findIndex(item => item.id === record.id);
  if (index >= 0) ctx.workspace.armies[index] = { ...record, key: ctx.workspace.armies[index].key };
  else ctx.workspace.armies.push(record);
  ctx.workspace.selectedType = "army";
  ctx.workspace.selectedKey = index >= 0 ? ctx.workspace.armies[index].key : record.key;
  ctx.workspace.activeNodeId = null;
  ctx.activeEditorStep = 0;
}

function mergeMission(ctx: EditorContext, record: MissionRecord): void {
  const index = ctx.workspace.missions.findIndex(item => item.id === record.id);
  if (index >= 0) ctx.workspace.missions[index] = { ...record, key: ctx.workspace.missions[index].key };
  else ctx.workspace.missions.push(record);
  ctx.workspace.selectedType = "mission";
  ctx.workspace.selectedKey = index >= 0 ? ctx.workspace.missions[index].key : record.key;
  ctx.workspace.activeNodeId = null;
  ctx.selectedMissionFloorId = (index >= 0 ? ctx.workspace.missions[index] : record).floors[0]?.id ?? null;
  ctx.selectedMissionNodeId = (index >= 0 ? ctx.workspace.missions[index] : record).floors[0]?.nodes[0]?.id ?? null;
  ctx.activeEditorStep = 0;
}

export function importJsonObject(ctx: EditorContext, value: unknown): number {
  if (!value || typeof value !== "object") throw new Error("This file does not contain a MeowEdit content document.");
  const source = value as Record<string, any>;
  let imported = 0;
  if (source.format === "meowedit-workspace") {
    for (const raw of source.dialogues ?? []) {
      const record = normalizeDialogue(raw);
      mergeDialogue(ctx, record);
      imported += 1;
    }
    for (const raw of source.quests ?? []) {
      const record = normalizeQuest(raw);
      mergeQuest(ctx, record);
      imported += 1;
    }
    for (const raw of source.armies ?? []) {
      mergeArmy(ctx, normalizeArmy(raw));
      imported += 1;
    }
    for (const raw of source.missions ?? []) {
      mergeMission(ctx, normalizeMission(raw));
      imported += 1;
    }
    return imported;
  }
  if ((source.format === "meowedit-mission" || source.format === "meowdieval-mission") && source.mission) {
    mergeMission(ctx, normalizeMission(source));
    return 1;
  }
  if (source.format === "meowedit-army" && source.army) {
    mergeArmy(ctx, normalizeArmy(source.army));
    return 1;
  }
  if (Array.isArray(source.quests)) {
    for (const raw of source.quests) {
      mergeQuest(ctx, normalizeQuest(raw));
      imported += 1;
    }
    return imported;
  }
  if (Array.isArray(source.nodes) && source.sequenceId) {
    mergeDialogue(ctx, normalizeDialogue(source));
    return 1;
  }
  throw new Error("Choose a MeowEdit workspace, an Adventure quest JSON, or a dialogue sequence JSON.");
}

export function importZip(ctx: EditorContext, bytes: Uint8Array): number {
  const files = readStoredZip(bytes);
  let imported = 0;
  for (const [path, data] of files) {
    if (/\/armies\/ArmyConfigurations\.json$/i.test(path)) {
      const source = parseImportedJson(decodeZipText(data)) as Record<string, any>;
      for (const raw of source.armies ?? []) {
        mergeArmy(ctx, normalizeArmy(raw));
        imported += 1;
      }
    }
  }
  for (const [path, data] of files) {
    if (/\/missions\/Missions\.json$/i.test(path)) {
      const source = parseImportedJson(decodeZipText(data)) as Record<string, any>;
      for (const raw of source.missions ?? []) { mergeMission(ctx, normalizeMission(raw)); imported += 1; }
    }
  }
  for (const [path, data] of files) {
    if (/\/quests\/Definitions\.json$/i.test(path)) {
      imported += importJsonObject(ctx, parseImportedJson(decodeZipText(data)));
    }
  }
  for (const [path, data] of files) {
    if (/\/dialogues\/[^/]+\.json$/i.test(path)) {
      imported += importJsonObject(ctx, parseImportedJson(decodeZipText(data)));
    }
  }
  if (imported === 0) throw new Error("No quest or dialogue JSON files were found in this package.");
  return imported;
}

export async function importTransferFile(ctx: EditorContext, file: File): Promise<void> {
  try {
    if (file.size > MAX_IMPORT_FILE_BYTES) throw new Error("The import file is too large.");
    let imported: number;
    if (file.name.toLowerCase().endsWith(".zip")) {
      imported = importZip(ctx, new Uint8Array(await file.arrayBuffer()));
    } else {
      const text = await file.text();
      if (text.length > MAX_IMPORT_FILE_BYTES) throw new Error("The import file is too large.");
      imported = importJsonObject(ctx, parseImportedJson(text));
    }
    ctx.saveWorkspace();
    ctx.render();
    ctx.showToast("Imported " + imported + " content item" + (imported === 1 ? "" : "s") + ".");
  } catch (error) {
    ctx.showToast(error instanceof Error ? error.message : "Could not import this file.", "error");
  } finally {
    const picker = document.querySelector<HTMLInputElement>("#transfer-file");
    if (picker) picker.value = "";
  }
}
