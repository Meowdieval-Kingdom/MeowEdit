import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { ContentSetDocument, GameCapabilities } from "../src/content/types";
import { draftToWorkspace, toContentSpeed, workspaceToDraft } from "../src/editor/convert";
import { parseDialogueTags, validateDialogueTags, validatePerformanceFields, validateVoiceFields } from "../src/editor/performance";
import { renderApp } from "../src/editor/view";
import { validateDialogue } from "../src/editor/validation";
import { catalog, dialogueFixture, rosterFixture, workspaceFixture } from "./fixtures";

const caps = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8")) as GameCapabilities;
const fixture = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8")) as ContentSetDocument;

describe("dialogue performance", () => {
  it("strips inline tags and keeps their clean-text reveal positions", () => {
    const result = parseDialogueTags("Hello [face=Cute] there [anim=Win] friend [speed=45].");
    expect(result.clean).toBe("Hello  there  friend .");
    expect(result.tags.map(tag => [tag.kind, tag.value, tag.index])).toEqual([
      ["face", "Cute", 6],
      ["anim", "Win", 13],
      ["speed", "45", 21]
    ]);
  });

  it("validates tag names against the Kingdom animation catalog and face enum", () => {
    expect(validateDialogueTags("[anim=Win][idleanim=IdleVariant2][face=Mad][speed=fast][animspeed=0.8]")).toEqual([]);
    expect(validateDialogueTags("[anim=celebrate1]")).toEqual([
      'Unknown animation "celebrate1". Use Attack, Ability, Win.'
    ]);
    expect(validateDialogueTags("[face=happy]")).toEqual([
      'Unknown face "happy". Use Normal, Cute, Sleeping, Hurt, Confused, Mad.'
    ]);
    expect(validatePerformanceFields({ anim: "Nope", idleAnim: "Nope", face: "Nope" })).toHaveLength(3);
    expect(validateDialogueTags("[animspeed=zero]")).toEqual([
      'Invalid animation speed "zero". Use a positive multiplier such as 0.8 or 2.'
    ]);
    expect(validateDialogueTags("[idleanim=Nope]").some(message => message.includes('Unknown idle animation "Nope"'))).toBe(true);
    expect(validateDialogueTags("[speed=turbo]").some(message => message.includes('Unknown speed "turbo"'))).toBe(true);
    expect(validateDialogueTags("[face= ]")).toEqual(["Empty [face=...] tag."]);
    expect(validatePerformanceFields({ speed: { preset: "Nope" } })).toEqual(['Unknown speed preset "Nope".']);
    expect(validatePerformanceFields({ speed: { charactersPerSecond: -5 } })).toEqual([
      "Characters per second must not be negative."
    ]);
    expect(validatePerformanceFields({ animSpeed: -0.5 })).toEqual(["Animation speed must not be negative."]);
  });

  it("maps speed presets back to content characters-per-second", () => {
    expect(toContentSpeed("fast", 40)).toBe(60);
    expect(toContentSpeed("slow", 40)).toBe(20);
    expect(toContentSpeed("default", 40)).toBe(40);
    expect(toContentSpeed("anything", 40)).toBe(40);
  });

  it("validates voice events and pitch against the allowed CatSpeech list", () => {
    expect(validateVoiceFields({ voiceEvent: "event:/Sfx/CatSpeech 8", voicePitch: 1.25 })).toEqual([]);
    expect(validateVoiceFields({ defaultVoiceEvent: "event:/Sfx/Nope" })).toEqual([
      'Unknown voice event "event:/Sfx/Nope".'
    ]);
    expect(validateVoiceFields({ voicePitch: -1 })).toEqual([
      "Voice pitch must be 0 (inherit) or a positive finite number."
    ]);
  });

  it("reports invalid performance tags through dialogue validation", () => {
    const record = dialogueFixture();
    record.sequence.nodes[0].segments[0].text = "Hi [anim=Unknown].";
    const messages = validateDialogue(record).map(issue => issue.message);
    expect(messages.some(message => message.includes("Unknown animation"))).toBe(true);
  });

  it("round-trips per-speaker and per-line performance through the cloud boundary", () => {
    const draft = structuredClone(fixture);
    const node = draft.dialogues[0].nodes[0];
    node.speakers[0].defaultSpeed = { preset: "fast" };
    node.speakers[0].defaultFace = "Cute";
    node.speakers[0].defaultIdleAnim = "IdleVariant1";
    node.speakers[0].defaultAnimSpeed = 0.4;
    node.speakers[0].defaultVoiceEvent = "event:/Sfx/CatSpeech 6 Single";
    node.speakers[0].defaultVoicePitch = 0.85;
    node.segments[0] = {
      ...node.segments[0],
      speed: { charactersPerSecond: 45 },
      face: "Mad",
      anim: "Win",
      idleAnim: "Walk",
      animSpeed: 1.5,
      voiceEvent: "event:/Sfx/CatSpeech 8",
      voicePitch: 1.25
    };
    draft.quests[0].speakerSpeed = { preset: "slow" };
    draft.quests[0].speakerFace = "Sleeping";
    draft.quests[0].speakerIdleAnim = "Idle";

    const workspace = draftToWorkspace(draft, caps);
    const target = structuredClone(fixture);
    workspaceToDraft(target, workspace, caps);

    const outNode = target.dialogues[0].nodes[0];
    expect(outNode.speakers[0].defaultSpeed).toEqual({ preset: "fast" });
    expect(outNode.speakers[0].defaultFace).toBe("Cute");
    expect(outNode.speakers[0].defaultIdleAnim).toBe("IdleVariant1");
    expect(outNode.speakers[0].defaultAnimSpeed).toBe(0.4);
    expect(outNode.speakers[0].defaultVoiceEvent).toBe("event:/Sfx/CatSpeech 6 Single");
    expect(outNode.speakers[0].defaultVoicePitch).toBe(0.85);
    expect(outNode.segments[0].speed).toEqual({ charactersPerSecond: 45 });
    expect(outNode.segments[0].face).toBe("Mad");
    expect(outNode.segments[0].anim).toBe("Win");
    expect(outNode.segments[0].idleAnim).toBe("Walk");
    expect(outNode.segments[0].animSpeed).toBe(1.5);
    expect(outNode.segments[0].voiceEvent).toBe("event:/Sfx/CatSpeech 8");
    expect(outNode.segments[0].voicePitch).toBe(1.25);
    expect(target.quests[0].speakerSpeed).toEqual({ preset: "slow" });
    expect(target.quests[0].speakerFace).toBe("Sleeping");
    expect(target.quests[0].speakerIdleAnim).toBe("Idle");
  });

  it("exposes narrator and line performance controls in the advanced editor", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "dialogue";
    workspace.selectedKey = workspace.dialogues[0].key;
    const node = workspace.dialogues[0].sequence.nodes[0];
    node.speakers = [{ id: "elder", unitId: "", displayName: "Elder", side: "left", mood: "Normal" }];
    node.segments[0].speakerIds = ["elder"];
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" });
    expect(html).toContain('data-bind="nodes.0.speakers.0.defaultSpeed.preset"');
    expect(html).toContain('data-bind="nodes.0.speakers.0.defaultIdleAnim"');
    expect(html).toContain('data-bind="nodes.0.segments.0.anim"');
    expect(html).toContain('data-bind="nodes.0.segments.0.animSpeed"');
    expect(html).toContain('data-bind="nodes.0.speakers.0.defaultVoiceEvent"');
    expect(html).toContain('data-bind="nodes.0.segments.0.voicePitch"');
    expect(html).toContain("Inherit unit default");
    expect(html).toContain("[anim=Win]");
  });
});
