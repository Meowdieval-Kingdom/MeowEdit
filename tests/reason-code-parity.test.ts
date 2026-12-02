import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  REASON_CODES, reasonForIssue, validateContentSet, type ValidationIssue
} from "../src/content/validation";
import type { ContentSetDocument, GameCapabilities } from "../src/content/types";

const capabilities = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8")
) as GameCapabilities;
const valid = JSON.parse(
  readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8")
) as ContentSetDocument;

const clone = (): ContentSetDocument => structuredClone(valid);
const namedRef = (id: string) => ({ id, label: { default: id, locales: {} } });

function firstIssueWithReason(result: { issues: ValidationIssue[] }, reason: string): ValidationIssue | undefined {
  return result.issues.find(issue => reasonForIssue(issue) === reason);
}

describe("reason-code parity", () => {
  it("maps the documented editor codes onto the backend reason codes", () => {
    expect(REASON_CODES["unresolved-reference"]).toBe("missing-reference");
    expect(REASON_CODES["unknown-enum"]).toBe("invalid-enum");
    expect(REASON_CODES["schema"]).toBe("invalid-type");
    expect(REASON_CODES["node-limit"]).toBe("capacity-exceeded");
    expect(REASON_CODES["duplicate-coordinate"]).toBe("invalid-value");
    expect(reasonForIssue({ path: "x", message: "m", code: "unresolved-reference" })).toBe("missing-reference");
    // Unmapped codes fall through unchanged (newer rules use the backend code directly).
    expect(reasonForIssue({ path: "x", message: "m", code: "invalid-value" })).toBe("invalid-value");
    expect(reasonForIssue({ path: "x", message: "m", code: "custom", reason: "invalid-enum" })).toBe("invalid-enum");
  });

  it("maps an unresolved reference to missing-reference", () => {
    const draft = clone();
    draft.set.missionOrder = ["does-not-exist"];
    const result = validateContentSet(draft, capabilities);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "missing-reference")?.path).toBe("set.missionOrder");
  });

  it("maps an unknown enum to invalid-enum", () => {
    const draft = clone();
    (draft.missions[0].floors[0].nodes[0] as { kind: string }).kind = "Battle";
    // A stale manifest that no longer lists Battle makes the registry enum fail.
    const limited: GameCapabilities = {
      ...capabilities, enums: { ...capabilities.enums, nodeKind: ["Start"] }
    };
    const result = validateContentSet(draft, limited);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "invalid-enum")?.path).toBe("missions[0].floors[0].nodes[0].kind");
  });

  it("maps a schema/type failure to invalid-type", () => {
    const draft = clone();
    (draft.set as { displayOrder: unknown }).displayOrder = "one";
    const result = validateContentSet(draft, capabilities);
    expect(firstIssueWithReason(result, "invalid-type")?.path).toBe("set.displayOrder");
  });

  it("maps a duplicate id to duplicate-id", () => {
    const draft = clone();
    draft.quests.push(structuredClone(draft.quests[0]));
    const result = validateContentSet(draft, capabilities);
    expect(firstIssueWithReason(result, "duplicate-id")?.path).toBe("quests");
  });

  it("maps the authored-node limit to capacity-exceeded", () => {
    const limited: GameCapabilities = { ...capabilities, limits: { maxAuthoredNodesPerFloor: 1 } };
    const result = validateContentSet(valid, limited);
    expect(firstIssueWithReason(result, "capacity-exceeded")?.path).toBe("missions[0].floors[0].nodes");
  });

  it("rejects an out-of-range sourceSlot as invalid-value", () => {
    const draft = clone();
    (draft.quests[0] as { sourceSlot: unknown }).sourceSlot = "2";
    const result = validateContentSet(draft, capabilities);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "invalid-value")?.path).toBe("quests[0].sourceSlot");
  });

  it("rejects out-of-range mission settings", () => {
    // startingLives is already a positive integer in the schema, so 0 is a type failure.
    const lives = clone();
    lives.missions[0].settings.startingLives = 0;
    expect(firstIssueWithReason(validateContentSet(lives, capabilities), "invalid-type")?.path)
      .toBe("missions.0.settings.startingLives");

    // startingNodeCount is a non-negative integer in the schema, so the range rule fires here.
    const nodes = clone();
    nodes.missions[0].settings.startingNodeCount = 5;
    const nodesResult = validateContentSet(nodes, capabilities);
    expect(nodesResult.valid).toBe(false);
    expect(firstIssueWithReason(nodesResult, "invalid-value")?.path)
      .toBe("missions[0].settings.startingNodeCount");

    // nodeGrowthPerFloor is non-negative in the schema; the Int32 rule catches the overflow.
    const growth = clone();
    growth.missions[0].settings.nodeGrowthPerFloor = 2147483648;
    expect(firstIssueWithReason(validateContentSet(growth, capabilities), "invalid-value")?.path)
      .toBe("missions[0].settings.nodeGrowthPerFloor");
  });

  it("rejects unsupported timer fields as invalid-enum", () => {
    const draft = clone();
    draft.quests[0].meowEdit.logicKind = "timer-project";
    draft.quests[0].meowEdit.timer.countEvent = "sneezed";
    draft.quests[0].meowEdit.timer.paymentResource = "gold";
    const result = validateContentSet(draft, capabilities);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "invalid-enum")?.path).toBe("quests[0].meowEdit.timer.countEvent");
    expect(result.issues.some(issue => reasonForIssue(issue) === "invalid-enum"
      && issue.path === "quests[0].meowEdit.timer.paymentResource")).toBe(true);
  });

  it("rejects an unsupported logicKind as invalid-enum", () => {
    const draft = clone();
    draft.quests[0].meowEdit.logicKind = "teleport";
    const result = validateContentSet(draft, capabilities);
    expect(firstIssueWithReason(result, "invalid-enum")?.path).toBe("quests[0].meowEdit.logicKind");
  });

  it("rejects non-positive timer counters and negative payments as invalid-value", () => {
    const draft = clone();
    draft.quests[0].meowEdit.logicKind = "timer-project";
    draft.quests[0].meowEdit.timer.counterTarget = 0;
    let result = validateContentSet(draft, capabilities);
    expect(firstIssueWithReason(result, "invalid-value")?.path).toBe("quests[0].meowEdit.timer.counterTarget");

    // paymentAmount is non-negative in the schema, so the Int32 rule catches the overflow.
    const payment = clone();
    payment.quests[0].meowEdit.logicKind = "timer-project";
    payment.quests[0].meowEdit.timer.paymentAmount = 2147483648;
    result = validateContentSet(payment, capabilities);
    expect(firstIssueWithReason(result, "invalid-value")?.path).toBe("quests[0].meowEdit.timer.paymentAmount");
  });

  it("rejects a completion effect that unlocks an unknown route as missing-reference", () => {
    const draft = clone();
    draft.quests[0].meowEdit.completionEffects = [
      { kind: "unlock-path", targetId: namedRef("missing-route"), label: { default: "Bridge", locales: {} } }
    ];
    const result = validateContentSet(draft, capabilities);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "missing-reference")?.path)
      .toBe("quests[0].meowEdit.completionEffects[0].targetId");
  });

  it("rejects an empty grant-blessings list as invalid-value", () => {
    const draft = clone();
    draft.missions[0].events[0].actions = [{ kind: "grant-blessings", parameters: [{ key: "ids", value: "" }] }];
    const result = validateContentSet(draft, capabilities);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "invalid-value")?.path)
      .toBe("missions[0].events[0].actions[0].parameters[0].value");
  });

  it("rejects unknown grant-blessings ids as missing-reference", () => {
    const draft = clone();
    draft.missions[0].events[0].actions = [
      { kind: "grant-blessings", parameters: [{ key: "ids", value: "missing-blessing" }] }
    ];
    const result = validateContentSet(draft, capabilities);
    expect(firstIssueWithReason(result, "missing-reference")?.path)
      .toBe("missions[0].events[0].actions[0].parameters[0].value");
  });

  it("rejects integers outside the Int32 range as invalid-value", () => {
    const draft = clone();
    draft.missions[0].settings.startingLives = 2147483648;
    const result = validateContentSet(draft, capabilities);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "invalid-value")?.path).toBe("missions[0].settings.startingLives");
  });

  it("rejects required capabilities the manifest does not declare as missing-reference", () => {
    const draft = clone();
    draft.set.requiredCapabilities = ["not-a-real-capability"];
    const result = validateContentSet(draft, capabilities);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "missing-reference")?.path).toBe("set.requiredCapabilities[0]");
  });

  it("rejects a quest-id condition that targets a missing quest as missing-reference", () => {
    const draft = clone();
    draft.missions[0].events[0].conditions = [{ key: "quest-id", value: "missing-quest" }];
    const result = validateContentSet(draft, capabilities);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "missing-reference")?.path)
      .toBe("missions[0].events[0].conditions[0].value");
  });

  it("rejects duplicate action parameters as invalid-parameter", () => {
    const draft = clone();
    draft.missions[0].events[0].actions = [{
      kind: "replace-player-army",
      parameters: [
        { key: "army", value: namedRef("guards") },
        { key: "army", value: namedRef("guards") }
      ]
    }];
    const result = validateContentSet(draft, capabilities);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "invalid-parameter")?.path)
      .toBe("missions[0].events[0].actions[0].parameters[1].key");
  });

  it("requires an explicit null value for valueless conditions as invalid-parameter", () => {
    const draft = clone();
    draft.missions[0].events[0].conditions = [{ key: "battle-won", value: "yes" }];
    const result = validateContentSet(draft, capabilities);
    expect(result.valid).toBe(false);
    expect(firstIssueWithReason(result, "invalid-parameter")?.path)
      .toBe("missions[0].events[0].conditions[0].value");
  });

  it("requires playerFactionId and boardPreviewUnitId to be object refs (invalid-type)", () => {
    const faction = clone();
    (faction.missions[0].settings as { playerFactionId: unknown }).playerFactionId = "Peasants";
    const factionResult = validateContentSet(faction, capabilities);
    expect(firstIssueWithReason(factionResult, "invalid-type")?.path)
      .toBe("missions.0.settings.playerFactionId");

    const preview = clone();
    (preview.missions[0] as { boardPreviewUnitId: unknown }).boardPreviewUnitId = "Peasants/Fighter/1";
    const previewResult = validateContentSet(preview, capabilities);
    expect(firstIssueWithReason(previewResult, "invalid-type")?.path).toBe("missions.0.boardPreviewUnitId");
  });

  it("keeps the hand-authored valid baseline valid", () => {
    expect(validateContentSet(valid, capabilities).valid).toBe(true);
  });
});