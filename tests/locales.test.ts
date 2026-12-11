import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ContentSetDocument, GameCapabilities } from "../src/content/types";
import { draftToWorkspace, workspaceToDraft } from "../src/editor/convert";

const caps = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8")) as GameCapabilities;
const fixture = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8")) as ContentSetDocument;
const loc = (def: string, de: string) => ({ default: def, locales: { de } });

function draftWithLocales(): ContentSetDocument {
  const draft = structuredClone(fixture);
  draft.quests[0].title = loc("Find the Key", "Finde den Schlüssel");
  draft.quests[0].description = loc("Find it.", "Finde ihn.");
  draft.quests[0].offerText = loc("Please help.", "Bitte hilf.");
  const node = draft.dialogues[0].nodes[0];
  node.headline = loc("Elder", "Älteste");
  if (node.speakers[0]) node.speakers[0].displayName = loc("Village Elder", "Dorfälteste");
  if (node.segments[0]) node.segments[0].text = loc("Hello there.", "Hallo zusammen.");
  if (node.actions[0]) node.actions[0].label = loc("Continue", "Weiter");
  draft.missions[0].name = loc("First Mission", "Erste Mission");
  draft.missions[0].description = loc("A road.", "Eine Straße.");
  if (draft.missions[0].floors[0]?.nodes[0]) draft.missions[0].floors[0].nodes[0].label = loc("Start", "Start");
  draft.armies[0].name = loc("Village Guards", "Dorfwache");
  (draft.set as { shopPools?: unknown }).shopPools = [
    { schemaVersion: 2, id: "pool-1", name: loc("Pool", "Pool DE"), kinds: ["Unit"] }
  ];
  return draft;
}

describe("locale preservation through the editor boundary", () => {
  it("round-trips locally authored variants on every record kind", () => {
    const draft = draftWithLocales();
    const workspace = draftToWorkspace(draft, caps);
    expect(workspace.quests[0].locales?.["definition.title"]?.de).toBe("Finde den Schlüssel");
    expect(workspace.dialogues[0].locales?.["nodes.0.segments.0.text"]?.de).toBe("Hallo zusammen.");
    expect(workspace.missions[0].locales?.["name"]?.de).toBe("Erste Mission");
    expect(workspace.armies[0].locales?.["name"]?.de).toBe("Dorfwache");
    expect(workspace.locales?.["shopPools.pool-1.name"]?.de).toBe("Pool DE");

    const out = structuredClone(draft);
    workspaceToDraft(out, workspace, caps);
    const outQuest = out.quests[0]!;
    const outNode = out.dialogues[0]!.nodes[0]!;
    const outMission = out.missions[0]!;
    expect(outQuest.title).toEqual(loc("Find the Key", "Finde den Schlüssel"));
    expect(outQuest.offerText!.locales.de).toBe("Bitte hilf.");
    expect(outNode.headline.locales.de).toBe("Älteste");
    expect(outNode.speakers[0]!.displayName.locales.de).toBe("Dorfälteste");
    expect(outNode.segments[0]!.text.locales.de).toBe("Hallo zusammen.");
    expect(outNode.actions[0]!.label.locales.de).toBe("Weiter");
    expect(outMission.name.locales.de).toBe("Erste Mission");
    expect(outMission.floors[0]!.nodes[0]!.label.locales.de).toBe("Start");
    expect(out.armies[0]!.name.locales.de).toBe("Dorfwache");
    const pools = (out.set as { shopPools?: Array<{ name: { locales: Record<string, string> } }> }).shopPools;
    expect(pools![0].name.locales.de).toBe("Pool DE");
  });

  it("keeps variants when the default text or the variant itself is edited", () => {
    const draft = draftWithLocales();
    const workspace = draftToWorkspace(draft, caps);
    workspace.quests[0].definition.title = "Find the Golden Key";
    workspace.quests[0].locales!["definition.description"]!.de = "Beschreibung neu";
    const out = structuredClone(draft);
    workspaceToDraft(out, workspace, caps);
    expect(out.quests[0].title.default).toBe("Find the Golden Key");
    expect(out.quests[0].title.locales.de).toBe("Finde den Schlüssel");
    expect(out.quests[0].description.locales.de).toBe("Beschreibung neu");
  });
});
