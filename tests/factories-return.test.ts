import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { ContentSetDocument, GameCapabilities } from "../src/content/types";
import { draftToWorkspace, workspaceToDraft } from "../src/editor/convert";
import { guidedStepListOpen, toggleGuidedStepList } from "../src/editor/fields";
import { addArmy, addDialogue, addMission, addMissionFloor, addQuest, addSpeaker } from "../src/editor/record-factories";
import {
  missionEventArmyContext, missionRelatedContext, openRelatedRecord, questDialogueContext,
  questRelatedContext, returnToRelatedParent
} from "../src/editor/related-return";
import { exportActiveRecord } from "../src/editor/transfer";
import { fakeEditorContext } from "./fake-editor-context";

const caps = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8")) as GameCapabilities;
const fixture = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8")) as ContentSetDocument;

describe("record factories", () => {
  it("creates dialogue, quest, army, mission, floor and speaker records in the fake workspace", () => {
    const ctx = fakeEditorContext();
    const dialoguesBefore = ctx.workspace.dialogues.length;
    addDialogue(ctx);
    expect(ctx.workspace.dialogues).toHaveLength(dialoguesBefore + 1);
    expect(ctx.workspace.selectedType).toBe("dialogue");
    addQuest(ctx);
    expect(ctx.workspace.quests.some(quest => quest.definition.title === "New Adventure Quest")).toBe(true);
    addArmy(ctx);
    expect(ctx.workspace.armies.some(army => army.name.startsWith("Army "))).toBe(true);
    expect(ctx.selectedArmyPlacementId).toBeNull();
    const missionsBefore = ctx.workspace.missions.length;
    addMission(ctx);
    expect(ctx.workspace.missions).toHaveLength(missionsBefore + 1);
    expect(ctx.workspace.selectedType).toBe("mission");
    const floorsBefore = ctx.workspace.missions[ctx.workspace.missions.length - 1].floors.length;
    addMissionFloor(ctx);
    expect(ctx.workspace.missions[ctx.workspace.missions.length - 1].floors).toHaveLength(floorsBefore + 1);
    ctx.workspace.selectedType = "dialogue";
    ctx.workspace.selectedKey = ctx.workspace.dialogues[0].key;
    const speakersBefore = ctx.workspace.dialogues[0].sequence.nodes[0].speakers.length;
    addSpeaker(ctx, 0);
    expect(ctx.workspace.dialogues[0].sequence.nodes[0].speakers).toHaveLength(speakersBefore + 1);
  });
});

describe("related record return flow", () => {
  it("builds contexts, opens a dialogue from a quest slot, and links it on return", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "quest";
    ctx.workspace.selectedKey = ctx.workspace.quests[0].key;
    ctx.selectedMissionNodeId = ctx.workspace.missions[0].floors[0].nodes[0].id;
    expect(missionRelatedContext(ctx, "quest-node")?.parentType).toBe("mission");
    expect(questRelatedContext(ctx, "army", "battle-1")).toMatchObject({ battleTargetId: "battle-1" });
    const dialogue = ctx.workspace.dialogues[0];
    ctx.workspace.missions[0].events.push({ id: "ev-1", trigger: "mission-start", actions: [] });
    expect(missionEventArmyContext(ctx, "ev-1")?.target).toBe("event-army");
    expect(missionEventArmyContext(ctx, "missing")?.target).toBeUndefined();
    const quest = ctx.workspace.quests[0];
    quest.extension.dialogueLinks.offer = "";
    openRelatedRecord(ctx, "dialogue", dialogue.key, questDialogueContext(ctx, "offer"));
    expect(ctx.workspace.selectedType).toBe("dialogue");
    ctx.workspace.selectedType = "dialogue";
    ctx.workspace.selectedKey = dialogue.key;
    returnToRelatedParent(ctx);
    expect(quest.extension.dialogueLinks.offer).toBe(dialogue.sequence.sequenceId);
    expect(ctx.workspace.selectedType).toBe("quest");
  });
});

describe("shared field state and exports", () => {
  it("toggles the guided step list", () => {
    const before = guidedStepListOpen;
    toggleGuidedStepList();
    expect(guidedStepListOpen).toBe(!before);
    toggleGuidedStepList();
    expect(guidedStepListOpen).toBe(before);
  });

  it("exports the active dialogue record through the download stub", () => {
    const ctx = fakeEditorContext();
    ctx.workspace.selectedType = "dialogue";
    ctx.workspace.selectedKey = ctx.workspace.dialogues[0].key;
    const createObjectURL = vi.fn(() => "blob:dialogue");
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL: vi.fn() });
    exportActiveRecord(ctx);
    expect(createObjectURL).toHaveBeenCalled();
    expect(ctx.spies.showToast).toHaveBeenCalledWith("Dialogue JSON downloaded.");
    vi.unstubAllGlobals();
  });

  it("round-trips dialogue decisions through the convert boundary", () => {
    const draft = structuredClone(fixture);
    const node = draft.dialogues[0].nodes[0];
    node.actions = [{
      label: { default: "Repair it", locales: {} },
      targetNodeId: "",
      meowEdit: {
        defaultContinue: false,
        decision: {
          id: "bridge-plan",
          label: { default: "Bridge plan", locales: {} },
          outcomeId: "repair",
          outcomeLabel: { default: "Repair the bridge", locales: {} }
        }
      }
    }];
    const workspace = draftToWorkspace(draft, caps);
    expect(workspace.dialogues[0].sequence.nodes[0].actions[0].decision).toMatchObject({ id: "bridge-plan", outcomeId: "repair" });
    const out = structuredClone(draft);
    workspaceToDraft(out, workspace, caps);
    expect(out.dialogues[0].nodes[0].actions[0].meowEdit?.decision).toMatchObject({ id: "bridge-plan", outcomeId: "repair" });
  });
});
