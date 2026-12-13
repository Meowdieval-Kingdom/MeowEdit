import { readFileSync } from "node:fs";
import path from "node:path";
import Ajv2020 from "ajv/dist/2020";
import { describe, expect, it } from "vitest";
import { contentSetSchema, gameCapabilitiesSchema } from "../src/content/zod";

const contractDirectory = path.resolve(process.cwd(), "contract/content");
const schemaDirectory = path.join(contractDirectory, "schema");
const fixtureDirectory = path.join(contractDirectory, "fixtures");

function json(file: string): unknown {
  return JSON.parse(readFileSync(file, "utf8"));
}

const ajv = new Ajv2020({ strict: false, allErrors: true });
const contentSchema = json(path.join(schemaDirectory, "content-set.schema.json")) as object;
const capabilitiesSchema = json(path.join(schemaDirectory, "game-capabilities.schema.json")) as object;
const validateContentJson = ajv.compile(contentSchema);
const validateCapabilitiesJson = ajv.compile(capabilitiesSchema);

const validSet = json(path.join(fixtureDirectory, "valid-set.fixture.json"));
const capabilitiesFixture = json(path.join(fixtureDirectory, "capabilities.fixture.json"));
const generatedCapabilities = json(path.resolve(process.cwd(), "public/game-capabilities.json"));

/** True when both the JSON Schema and the zod schema accept the value. */
function agreed(value: unknown): { jsonSchema: boolean; zod: boolean } {
  return {
    jsonSchema: validateContentJson(value) === true,
    zod: contentSetSchema.safeParse(value).success
  };
}

describe("JSON Schema / zod agreement (§9.2)", () => {
  it("accepts the valid hand-authored set in both validators", () => {
    expect(agreed(validSet)).toEqual({ jsonSchema: true, zod: true });
  });

  it("accepts authored minAppVersion and requiredCapabilities in both validators", () => {
    const candidate = structuredClone(validSet) as Record<string, unknown>;
    const set = candidate.set as Record<string, unknown>;
    set.minAppVersion = "0.2.2";
    set.requiredCapabilities = ["v2-content", "typed-triggers"];
    expect(agreed(candidate)).toEqual({ jsonSchema: true, zod: true });
  });

  it("accepts the generated capability manifest in both validators", () => {
    expect(validateCapabilitiesJson(generatedCapabilities)).toBe(true);
    expect(gameCapabilitiesSchema.safeParse(generatedCapabilities).success).toBe(true);
  });

  it("carries the semantic contract version in the generated manifest", () => {
    const registries = json(path.join(contractDirectory, "registries.json")) as { contractVersion: string };
    expect((generatedCapabilities as { contractVersion: string }).contractVersion).toBe(registries.contractVersion);
  });

  it("accepts the capability fixture in both validators", () => {
    expect(validateCapabilitiesJson(capabilitiesFixture)).toBe(true);
    expect(gameCapabilitiesSchema.safeParse(capabilitiesFixture).success).toBe(true);
  });

  it.each([
    "invalid-additional-key.json",
    "invalid-numeric-enum.json",
    "invalid-unknown-trigger.json",
    "invalid-unknown-action.json",
    "invalid-condition-key.json"
  ])("rejects %s in both validators", patchName => {
    const patch = json(path.join(fixtureDirectory, "patches", patchName)) as {
      op: "set" | "merge"; path: string; value: unknown
    };
    const candidate = structuredClone(validSet) as Record<string, unknown>;
    const parts = patch.path.replace(/\[(\d+)\]/g, ".$1").split(".");
    let cursor = candidate;
    for (const part of parts.slice(0, -1)) cursor = cursor[part] as Record<string, unknown>;
    const key = parts.at(-1)!;
    if (patch.op === "set") cursor[key] = patch.value;
    else cursor[key] = { ...(cursor[key] as object), ...(patch.value as object) };
    const result = agreed(candidate);
    expect(result).toEqual({ jsonSchema: false, zod: false });
  });

  it("accepts omitted optional mission references in both validators", () => {
    const candidate = structuredClone(validSet) as {
      missions: Array<Record<string, unknown> & { floors: Array<{ nodes: Array<Record<string, unknown>> }>; settings: Record<string, unknown> }>;
    };
    for (const mission of candidate.missions) {
      delete mission.settings.playerFactionId;
      for (const floor of mission.floors) for (const node of floor.nodes) {
        delete node.armyId;
        delete node.questId;
        delete node.enemyFactionId;
        delete node.rewardContentId;
      }
    }
    expect(agreed(candidate)).toEqual({ jsonSchema: true, zod: true });
  });
});
