import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { diffDraftRecords, revertDraftRecord } from "../src/content/change-tracking";
import type { ContentSetDocument } from "../src/content/types";

const fixture = (): ContentSetDocument =>
  JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8")) as ContentSetDocument;

describe("draft change diffs", () => {
  it("reports no changes for identical drafts", () => {
    const base = fixture();
    expect(diffDraftRecords(base, structuredClone(base))).toEqual([]);
  });

  it("classifies added, edited and deleted records by stable id", () => {
    const base = fixture();
    const current = structuredClone(base);
    current.missions[0].name.default = "Renamed Mission";
    current.quests = [];
    const extraArmy = structuredClone(base.armies[0]);
    extraArmy.id = "second-army";
    current.armies.push(extraArmy);
    const changes = diffDraftRecords(base, current);
    expect(changes).toContainEqual(expect.objectContaining({ section: "missions", id: "first-mission", kind: "edited" }));
    expect(changes).toContainEqual(expect.objectContaining({ section: "quests", id: "find-key", kind: "deleted" }));
    expect(changes).toContainEqual(expect.objectContaining({ section: "armies", id: "second-army", kind: "added" }));
  });

  it("reverts a single record to its baseline version", () => {
    const base = fixture();
    const current = structuredClone(base);
    current.missions[0].name.default = "Renamed Mission";
    current.quests = [];
    revertDraftRecord(current, base, "missions", "first-mission");
    revertDraftRecord(current, base, "quests", "find-key");
    expect(current.missions[0].name.default).toBe(base.missions[0].name.default);
    expect(current.quests.map(quest => quest.id)).toEqual(["find-key"]);
    expect(diffDraftRecords(base, current)).toEqual([]);
  });
});
