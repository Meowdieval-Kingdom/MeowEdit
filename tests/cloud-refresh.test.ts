import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetBridgeFetch, resetBridgeState, setBridgeFetch, setBridgeState } from "../src/bridge-context";
import { mountApp } from "../src/content/app";
import { packContentSet } from "../src/content/packer";
import type { ContentSetDocument, GameCapabilities } from "../src/content/types";
import { draftToWorkspace } from "../src/editor/convert";

const capabilities = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8")) as GameCapabilities;
const cloudDraft = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8")) as ContentSetDocument;

function respond(requestPath: string, packageFiles?: unknown) {
  let body: unknown = { sets: [
    { setId: "published-set", draftVersion: 3, publishedPackageId: "published-set-abcdef" },
    { setId: "fresh-set", draftVersion: 0 }
  ] };
  if (requestPath === "/v1/editor/capabilities") body = capabilities;
  else if (requestPath.startsWith("/v1/content/missions/")) body = { files: packageFiles };
  else if (requestPath.includes("/v1/editor/mission-sets/")) body = { setId: "published-set", draftVersion: 3, draft: cloudDraft };
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("cloud refresh and discard", () => {
  let container: HTMLElement;

  beforeEach(async () => {
    localStorage.clear();
    history.replaceState(null, "", "#/dashboard");
    document.body.innerHTML = '<div id="app"></div>';
    container = document.querySelector<HTMLElement>("#app")!;
    setBridgeState({ userId: "author-1", canPublish: true, canDeleteSets: false, actions: { signOut: vi.fn() } });
    setBridgeFetch(async requestPath => respond(requestPath));
    vi.stubGlobal("confirm", vi.fn(() => true));
    await mountApp(container);
  });

  afterEach(() => {
    resetBridgeFetch();
    resetBridgeState();
    vi.unstubAllGlobals();
  });

  it("refresh from cloud drops the cached workspace and reloads the draft", async () => {
    const stale = draftToWorkspace(cloudDraft, capabilities);
    stale.dialogues[0].sequence.nodes[0].segments[0].text = "stale local line";
    localStorage.setItem("meowedit.workspace.v1.author-1.published-set", JSON.stringify(stale));
    localStorage.setItem("meowedit.workspace.v1.author-1.published-set.meta", JSON.stringify({ dirty: true }));
    setBridgeFetch(async requestPath => respond(requestPath));

    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-refresh-cloud]")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-refresh-cloud]")!.click();
    await vi.waitFor(() => expect(localStorage.getItem("meowedit.workspace.v1.author-1.published-set")).toBeNull());
    expect(container.textContent).not.toContain("stale local line");
  });

  it("exit and discard resets to the published version and clears tabs", async () => {
    const packed = await packContentSet(cloudDraft);
    const requested: string[] = [];
    setBridgeFetch(async requestPath => {
      requested.push(requestPath);
      return respond(requestPath, packed.files);
    });

    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-edit='missions:0']")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-edit='missions:0']")!.click();
    await vi.waitFor(() => expect(container.querySelector('[data-action="exit-discard"]')).not.toBeNull());
    container.querySelector<HTMLElement>('[data-action="exit-discard"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    expect(requested).toContain("/v1/content/missions/published-set-abcdef");
    const session = JSON.parse(localStorage.getItem("meowedit.content.session.author-1") ?? "{}");
    expect(session.tabs["published-set"] ?? []).toHaveLength(0);
  });

  it("adopts a newer cloud draft without a manual refresh when there are no local edits", async () => {
    const stale = structuredClone(cloudDraft);
    stale.set.name.default = "Stale Local";
    delete (stale.missions[0].settings as { blessingsEnabled?: boolean }).blessingsEnabled;
    delete (stale.missions[0].settings as { restoreArmyAfterLoss?: boolean }).restoreArmyAfterLoss;
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "published-set": { draft: stale, draftVersion: 1 }
    }));

    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());

    expect(container.textContent).not.toContain("expected boolean");
    expect(container.textContent).not.toContain("Stale Local");
    expect(container.textContent).toContain("No validation issues");
    // No manual refresh was needed and the newer cloud draft replaced the cache.
    expect(container.querySelector(".refresh-dot")).toBeNull();
    const record = JSON.parse(localStorage.getItem("meowedit.v2.sets.author-1") ?? "{}");
    expect(record["published-set"].draftVersion).toBe(3);
    expect(record["published-set"].draft.missions[0].settings.blessingsEnabled).toBe(true);
    expect(record["published-set"].draft.missions[0].settings.restoreArmyAfterLoss).toBe(true);
  });

  it("replaces an empty local/cloud draft with the published package content", async () => {
    const empty = structuredClone(cloudDraft);
    empty.set.name.default = "Unit Missions";
    empty.missions = [];
    empty.quests = [];
    empty.armies = [];
    empty.dialogues = [];
    empty.set.missionOrder = [];
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "published-set": { draft: empty, draftVersion: 3 }
    }));
    const packed = await packContentSet(cloudDraft);
    setBridgeFetch(async requestPath => {
      if (requestPath.includes("/v1/editor/mission-sets/"))
        return new Response(JSON.stringify({ setId: "published-set", draftVersion: 3, draft: empty }), { status: 200 });
      if (requestPath.startsWith("/v1/content/missions/"))
        return new Response(JSON.stringify({ files: packed.files }), { status: 200 });
      return respond(requestPath, packed.files);
    });

    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    expect(container.textContent).not.toContain("Unit Missions");
    expect(container.textContent).toContain("No validation issues");
    const record = JSON.parse(localStorage.getItem("meowedit.v2.sets.author-1") ?? "{}");
    expect(record["published-set"].draft.missions).toHaveLength(cloudDraft.missions.length);
  });

  it("normalizes raw published quest fields before validation", async () => {
    const raw = structuredClone(cloudDraft);
    (raw.quests[0] as { sourceSlot: unknown }).sourceSlot = -1;
    delete (raw.quests[0] as { meowEdit?: unknown }).meowEdit;
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "published-set": { draft: raw, draftVersion: 3 }
    }));
    setBridgeFetch(async requestPath => respond(requestPath));

    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    expect(container.textContent).not.toContain("expected string, received number");
    expect(container.textContent).not.toContain("expected object, received undefined");
    expect(container.textContent).toContain("No validation issues");
  });

  it("normalizes raw published mission nodes before validation", async () => {
    const raw = structuredClone(cloudDraft);
    const node = raw.missions[0].floors[0].nodes[1] as unknown as Record<string, unknown>;
    delete node.armyId;
    delete node.questId;
    delete node.rewardKind;
    delete node.rewardAmount;
    delete node.rewardContentId;
    delete node.shopOfferMode;
    delete node.shopOffers;
    node.enemyFactionId = undefined;
    node.label = "Road battle";
    const action = (raw.dialogues[0].nodes[0].actions[0] ?? {}) as unknown as Record<string, unknown>;
    delete action.targetNodeId;
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "published-set": { draft: raw, draftVersion: 3 }
    }));
    setBridgeFetch(async requestPath => respond(requestPath));

    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    expect(container.textContent).not.toContain("expected object, received undefined");
    expect(container.textContent).not.toContain("expected string, received undefined");
    expect(container.textContent).not.toContain("expected array, received undefined");
    expect(container.textContent).toContain("No validation issues");
  });

  it("shows a refresh dot when unsynced local edits coexist with a newer cloud draft", async () => {
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "published-set": { draft: structuredClone(cloudDraft), draftVersion: 1 }
    }));
    const workspace = draftToWorkspace(cloudDraft, capabilities);
    workspace.dialogues[0].sequence.nodes[0].segments[0].text = "unsynced local line";
    localStorage.setItem("meowedit.workspace.v1.author-1.published-set", JSON.stringify(workspace));
    localStorage.setItem("meowedit.workspace.v1.author-1.published-set.meta", JSON.stringify({ dirty: true }));

    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-refresh-cloud]")).not.toBeNull());

    const dot = container.querySelector(".refresh-dot");
    expect(dot).not.toBeNull();
    expect(dot!.getAttribute("aria-label")).toBe("New cloud draft available");
    // The stale local record is preserved while edits are unsynced.
    const record = JSON.parse(localStorage.getItem("meowedit.v2.sets.author-1") ?? "{}");
    expect(record["published-set"].draftVersion).toBe(1);
  });

  it("does not discard unsynced local edits when a newer cloud draft exists", async () => {
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "published-set": { draft: structuredClone(cloudDraft), draftVersion: 1 }
    }));
    const workspace = draftToWorkspace(cloudDraft, capabilities);
    workspace.dialogues[0].sequence.nodes[0].segments[0].text = "unsynced local line";
    localStorage.setItem("meowedit.workspace.v1.author-1.published-set", JSON.stringify(workspace));
    localStorage.setItem("meowedit.workspace.v1.author-1.published-set.meta", JSON.stringify({ dirty: true }));

    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-refresh-cloud]")).not.toBeNull());

    const kept = JSON.parse(localStorage.getItem("meowedit.workspace.v1.author-1.published-set") ?? "{}");
    expect(kept.dialogues[0].sequence.nodes[0].segments[0].text).toBe("unsynced local line");
    expect(JSON.parse(localStorage.getItem("meowedit.workspace.v1.author-1.published-set.meta") ?? "{}").dirty).toBe(true);
  });
});
