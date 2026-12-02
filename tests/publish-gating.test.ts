import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { validateContentSet } from "../src/content/validation";
import type { ContentSetDocument, GameCapabilities } from "../src/content/types";
import { renderApp } from "../src/editor/view";
import { workspaceFixture, rosterFixture, catalog } from "./fixtures";

const capabilities = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8")) as GameCapabilities;
const valid = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8")) as ContentSetDocument;

const clone = (): ContentSetDocument => structuredClone(valid);

describe("publish gating and typed controls", () => {
  it("accepts the hand-authored valid baseline", () => {
    expect(validateContentSet(valid, capabilities).valid).toBe(true);
  });

  it("blocks publish for an invalid enum value", () => {
    const draft = clone();
    (draft.missions[0].floors[0].nodes[0] as { kind: string }).kind = "Dungeon";
    expect(validateContentSet(draft, capabilities).valid).toBe(false);
  });

  it("blocks publish for a missing required field", () => {
    const draft = clone();
    (draft.set as { setId: string }).setId = "";
    expect(validateContentSet(draft, capabilities).valid).toBe(false);
  });

  it("blocks publish for a dangling reference", () => {
    const draft = clone();
    draft.set.missionOrder = ["does-not-exist"];
    expect(validateContentSet(draft, capabilities).valid).toBe(false);
  });

  it("blocks publish for a duplicate id", () => {
    const draft = clone();
    draft.quests.push(structuredClone(draft.quests[0]));
    expect(validateContentSet(draft, capabilities).valid).toBe(false);
  });

  it("renders enum and id fields as typed controls, never free text", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 1, mode: "full" });
    // Floor mode is an enum -> rendered as a segmented button group, never a text input.
    expect(html).toContain('data-action="mission-set-floor-mode"');
    expect(html).not.toMatch(/<input[^>]*data-bind="missions\.0\.floors\.0\.mode"/);
    // Board preview / faction are id refs -> selects, never text inputs.
    expect(html).toMatch(/<select[^>]*data-bind="boardPreviewUnitId"/);
    expect(html).not.toMatch(/<input[^>]*data-bind="boardPreviewUnitId"/);
  });
});