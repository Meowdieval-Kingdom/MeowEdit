import { dialogueActionsForNode, type ArmyRecord, type MissionRecord, type DialogueRecord, type QuestRecord, type Workspace } from "./model";
import { toContentSpeed } from "./convert";

const encoder = new TextEncoder();

/** Hard cap for any imported file (JSON text or ZIP) in both import paths. */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024;

function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2) + "\n";
}

function safeName(value: string): string {
  const cleaned = (value || "").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-|-$/g, "");
  return cleaned || "untitled";
}

function dialogueWithExtensions(record: DialogueRecord): object {
  return {
    ...record.sequence,
    nodes: record.sequence.nodes.map(node => {
      const {
        continueLabel: _continueLabel,
        continueTargetNodeId: _continueTargetNodeId,
        editorLabel: _editorLabel,
        editorPosition: _editorPosition,
        originalTextSpeed,
        ...gameNode
      } = node;
      const isDefaultContinue = node.actions.length === 0;
      return {
        ...gameNode,
        textSpeed: originalTextSpeed ?? toContentSpeed(String(node.textSpeed), record.sequence.defaultCharactersPerSecond),
        actions: dialogueActionsForNode(record.sequence, node).map(action => {
          const meowEdit = {
            ...(action.decision ? { decision: action.decision } : {}),
            ...(isDefaultContinue ? { defaultContinue: true } : {})
          };
          return {
            label: action.label,
            targetNodeId: action.targetNodeId,
            ...(Object.keys(meowEdit).length > 0 ? { meowEdit } : {})
          };
        })
      };
    })
  };
}

function questWithExtension(record: QuestRecord): object {
  return {
    ...record.definition,
    meowEdit: record.extension
  };
}

function armyDocument(record: ArmyRecord): object {
  return {
    id: record.id,
    name: record.name,
    units: record.units.map(unit => ({ unitId: unit.unitId, x: unit.x, y: unit.y, spellIds: unit.spellIds ?? [] })),
    spellIds: record.spellIds,
    blessingIds: record.blessingIds,
    CellBlessingPicks: (record.cellBlessingPicks ?? []).map(pick => ({
      RootId: pick.rootId,
      Lane: pick.lane,
      Cells: pick.cells.map(cell => ({ x: cell.x, y: cell.y })),
      Locked: pick.locked,
      BaneCells: pick.baneCells.map(cell => ({ x: cell.x, y: cell.y }))
    }))
  };
}

function missionDocument(record: MissionRecord): object {
  return {
    id: record.id,
    name: record.name,
    description: record.description,
    boardPreviewUnitId: record.boardPreviewUnitId ?? "",
    questIds: record.questIds,
    floors: record.floors,
    events: record.events ?? [],
    settings: record.settings
  };
}

export function activeDialogueJson(record: DialogueRecord): string {
  return prettyJson(dialogueWithExtensions(record));
}

export function activeQuestJson(record: QuestRecord): string {
  return prettyJson({
    schemaVersion: 1,
    quests: [questWithExtension(record)]
  });
}

export function activeArmyJson(record: ArmyRecord): string {
  return prettyJson({ schemaVersion: 1, format: "meowedit-army", army: armyDocument(record) });
}

export function activeMissionJson(record: MissionRecord): string {
  return prettyJson({ schemaVersion: 1, format: "meowedit-mission", mission: missionDocument(record) });
}

export function workspaceJson(workspace: Workspace): string {
  return prettyJson({
    format: "meowedit-workspace",
    schemaVersion: 1,
    quests: workspace.quests.map(record => ({
      ...questWithExtension(record),
      _meowEditWorkspace: {
        idAuto: record.idAuto === true
      }
    })),
    armies: workspace.armies.map(record => ({
      ...armyDocument(record),
      _meowEditWorkspace: {
        idAuto: record.idAuto === true,
        previewFloor: record.previewFloor,
        units: record.units
      }
    })),
    missions: workspace.missions.map(record => ({
      ...missionDocument(record),
      _meowEditWorkspace: {
        key: record.key,
        idAuto: record.idAuto === true
      }
    })),
    dialogues: workspace.dialogues.map(record => ({
      ...dialogueWithExtensions(record),
      _meowEditWorkspace: {
        sequenceIdAuto: record.sequenceIdAuto === true,
        nodeNames: Object.fromEntries(record.sequence.nodes.flatMap(node =>
          node.editorLabel?.trim() ? [[node.id, node.editorLabel]] : []
        )),
        nodePositions: Object.fromEntries(record.sequence.nodes.flatMap(node =>
          node.editorPosition ? [[node.id, node.editorPosition]] : []
        ))
      }
    }))
  });
}

export function parseImportedJson(text: string): unknown {
  return JSON.parse(text);
}

export function decodeZipText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

export function toZipFileBytes(text: string): Uint8Array {
  return encoder.encode(text);
}

export function suggestedFilename(type: "dialogue" | "quest" | "army" | "mission", id: string): string {
  return safeName(id) + (type === "dialogue" ? ".dialogue.json" : type === "quest" ? ".quest.json" : type === "army" ? ".army.json" : ".mission.json");
}
