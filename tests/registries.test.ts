import { describe, expect, it } from "vitest";
import {
  capabilityParameters, findAction, findCondition, isInternalTrigger, parameterErrors
} from "../src/content/registries";

describe("content registries", () => {
  it("exports capability parameter descriptors from actions and conditions", () => {
    const parameters = capabilityParameters();
    expect(parameters["dialogue.timing"]).toEqual({
      type: "enum",
      values: ["in-battle", "round-summary", "map", "immediate"],
      required: true
    });
    // enumRef parameters carry no inline values here; the snapshot expands them.
    expect(parameters["node-kind.kind"]).toEqual({ type: "enum", required: true });
    expect(parameters["grant-blessings.ids"]).toEqual({ type: "NamedRef[]", required: true });
    expect(parameters["floor-n.n"]).toEqual({ type: "int", required: true });
    expect(Object.keys(parameters).length).toBeGreaterThanOrEqual(10);
  });

  it("validates parameters against registry entries", () => {
    const dialogue = findAction("dialogue")!;
    expect(parameterErrors(undefined, [])).toEqual(["unknown registry kind"]);
    expect(parameterErrors(dialogue, [
      { key: "sequence", value: "intro" },
      { key: "timing", value: "map" }
    ])).toEqual([]);
    expect(parameterErrors(dialogue, [{ key: "timing", value: "later" }])).toEqual([
      "parameter 'timing' has the wrong value type (expected enum)",
      "missing required parameter 'sequence'"
    ]);
    expect(parameterErrors(dialogue, [
      { key: "sequence", value: "intro" },
      { key: "timing", value: "map" },
      { key: "bogus", value: 1 }
    ])).toEqual(["unknown parameter key 'bogus'"]);
  });

  it("resolves enumRef parameters only against the supplied enum lists", () => {
    const nodeKind = findCondition("node-kind")!;
    const enums = { nodeKind: ["Start", "End"] };
    expect(parameterErrors(nodeKind, [{ key: "kind", value: "End" }], enums)).toEqual([]);
    expect(parameterErrors(nodeKind, [{ key: "kind", value: "Boss" }], enums)).toHaveLength(1);
    expect(parameterErrors(nodeKind, [{ key: "kind", value: "Boss" }])).toHaveLength(1);
    const bogus = { ...nodeKind, parameters: [{ key: "kind", type: "wat", required: true }] } as never;
    expect(parameterErrors(bogus, [{ key: "kind", value: "Boss" }])).toHaveLength(1);
  });

  it("distinguishes internal triggers from author-selectable ones", () => {
    expect(isInternalTrigger("node-cleared")).toBe(true);
    expect(isInternalTrigger("mission-start")).toBe(false);
    expect(findCondition("missing-condition")).toBeUndefined();
    expect(findAction("missing-action")).toBeUndefined();
  });
});
