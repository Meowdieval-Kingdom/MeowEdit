/**
 * Maps a validation issue's editor data-bind target to the Guided step that
 * owns the field, so "Go to" works in Guided flow as well as Advanced.
 * Returns null when Guided has no step for the field (handler falls back to
 * Advanced, which renders every field).
 */
export function guidedStepNameForTarget(recordType: string | null, target: string): string | null {
  if (!target) return null;
  if (recordType === "mission") {
    if (target.startsWith("events.")) return "Events";
    if (target.startsWith("floors.")) {
      if (target.includes(".nodes.")) return "Node";
      if (target.includes(".questPoolIds") || target.includes(".questPoolMode")) return "Floor pools";
      if (target.includes(".shopPoolKinds") || target.includes(".shopLevel") || target.includes(".shopPoolMode")) return "Shop unlocks";
      return "Floors";
    }
    if (target === "floors") return "Floors";
    if (target === "questIds") return "Quests";
    if (target === "boardPreviewUnitId") return "Mission settings";
    if (target.startsWith("settings.shopPoolKinds")) return "Shop pools";
    if (target.startsWith("settings.")) return "Mission settings";
    if (["name", "description", "id", "hidden"].includes(target)) return "Name";
    return null;
  }
  if (recordType === "quest") {
    if (target.startsWith("extension.dialogueLinks.offer")) return "Offer";
    if (target.startsWith("extension.dialogueLinks.active")) return "In progress";
    if (target.startsWith("extension.dialogueLinks.")) return "In progress";
    if (target.startsWith("extension.fetchItems") || target.startsWith("extension.battleTargets") ||
      target.startsWith("extension.killCount") || target.startsWith("extension.minimumNodeDistances")) return "Objective";
    if (target.startsWith("extension.")) return null;
    if (target === "definition.offerText") return "Offer";
    if (target === "definition.activeText") return "In progress";
    if (target.startsWith("definition.reward")) return "Reward";
    if (target.startsWith("definition.speaker") || target === "definition.mapNarratorUnitId") return "Quest giver";
    if (target === "definition.objectiveKind" || target === "definition.targetNodeKind" ||
      target === "definition.targetFloorOffset" || target === "definition.escortUnitId") return "Objective";
    if (target.startsWith("definition.")) return "Basics";
    if (target === "hidden") return "Basics";
    return null;
  }
  if (recordType === "dialogue") {
    if (target.startsWith("nodes.")) {
      if (target.includes(".segments.")) return "Lines";
      if (target.includes(".actions.") || target.includes(".continue")) return "Choices";
      return "Speaker";
    }
    if (target === "nodes") return "Speaker";
    return "Speaker";
  }
  if (recordType === "army") {
    if (target.startsWith("units")) return "Arrange grid";
    if (target.startsWith("spellIds")) return "Army spells";
    if (target.startsWith("blessingIds") || target.startsWith("cellBlessingPicks")) return "Blessings";
    return "Name";
  }
  return null;
}

/** Extracts floor/node/event/dialogue-node indices from a target path for selection before navigation. */
export function parseGotoIndices(target: string): {
  floorIndex?: number;
  nodeIndex?: number;
  eventIndex?: number;
  dialogueNodeIndex?: number;
} {
  const segments = target.split(".");
  const result: { floorIndex?: number; nodeIndex?: number; eventIndex?: number; dialogueNodeIndex?: number } = {};
  const numberAt = (index: number): number | undefined => {
    const value = Number(segments[index]);
    return Number.isInteger(value) && segments[index] !== undefined && String(value) === segments[index] ? value : undefined;
  };
  if (segments[0] === "floors") {
    result.floorIndex = numberAt(1);
    if (segments[2] === "nodes") result.nodeIndex = numberAt(3);
  } else if (segments[0] === "events") {
    result.eventIndex = numberAt(1);
  } else if (segments[0] === "nodes") {
    result.dialogueNodeIndex = numberAt(1);
  }
  return result;
}
