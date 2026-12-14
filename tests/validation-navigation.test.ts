import { describe, expect, it } from "vitest";
import { guidedStepNameForTarget, parseGotoIndices } from "../src/editor/validation-navigation";

describe("guided step mapping for validation Go-to", () => {
  it("maps mission targets to their guided steps", () => {
    expect(guidedStepNameForTarget("mission", "name")).toBe("Name");
    expect(guidedStepNameForTarget("mission", "settings.startingLives")).toBe("Mission settings");
    expect(guidedStepNameForTarget("mission", "settings.playerFactionId")).toBe("Mission settings");
    expect(guidedStepNameForTarget("mission", "boardPreviewUnitId")).toBe("Mission settings");
    expect(guidedStepNameForTarget("mission", "settings.shopPoolKinds")).toBe("Shop pools");
    expect(guidedStepNameForTarget("mission", "floors.0.nodes.2.armyId")).toBe("Node");
    expect(guidedStepNameForTarget("mission", "floors.0.questPoolIds")).toBe("Floor pools");
    expect(guidedStepNameForTarget("mission", "floors.0.shopLevel")).toBe("Shop unlocks");
    expect(guidedStepNameForTarget("mission", "floors.0.randomSettings.nodeCount")).toBe("Floors");
    expect(guidedStepNameForTarget("mission", "questIds")).toBe("Quests");
    expect(guidedStepNameForTarget("mission", "events.1.actions.0.armyId")).toBe("Events");
    expect(guidedStepNameForTarget("mission", "shopPools.0.id")).toBeNull();
  });

  it("maps quest targets to their guided steps", () => {
    expect(guidedStepNameForTarget("quest", "definition.title")).toBe("Basics");
    expect(guidedStepNameForTarget("quest", "definition.objectiveKind")).toBe("Objective");
    expect(guidedStepNameForTarget("quest", "extension.battleTargets.0.armyId")).toBe("Objective");
    expect(guidedStepNameForTarget("quest", "definition.speakerName")).toBe("Quest giver");
    expect(guidedStepNameForTarget("quest", "definition.offerText")).toBe("Offer");
    expect(guidedStepNameForTarget("quest", "extension.dialogueLinks.active")).toBe("In progress");
    expect(guidedStepNameForTarget("quest", "definition.rewardKind")).toBe("Reward");
    expect(guidedStepNameForTarget("quest", "extension.timer.decisionId")).toBeNull();
  });

  it("maps dialogue and army targets to their guided steps", () => {
    expect(guidedStepNameForTarget("dialogue", "nodes.1.headline")).toBe("Speaker");
    expect(guidedStepNameForTarget("dialogue", "nodes.1.segments.0.text")).toBe("Lines");
    expect(guidedStepNameForTarget("dialogue", "nodes.1.actions.0.targetNodeId")).toBe("Choices");
    expect(guidedStepNameForTarget("army", "name")).toBe("Name");
    expect(guidedStepNameForTarget("army", "units.0.unitId")).toBe("Arrange grid");
    expect(guidedStepNameForTarget("army", "spellIds")).toBe("Army spells");
    expect(guidedStepNameForTarget("army", "blessingIds")).toBe("Blessings");
  });

  it("parses selection indices out of target paths", () => {
    expect(parseGotoIndices("floors.2.nodes.5.armyId")).toEqual({ floorIndex: 2, nodeIndex: 5 });
    expect(parseGotoIndices("events.3.actions.1.sequence")).toEqual({ eventIndex: 3 });
    expect(parseGotoIndices("nodes.4.segments.0.text")).toEqual({ dialogueNodeIndex: 4 });
    expect(parseGotoIndices("settings.startingLives")).toEqual({});
  });
});
