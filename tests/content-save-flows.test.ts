import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetBridgeFetch, resetBridgeState, setBridgeFetch, setBridgeState } from "../src/bridge-context";
import { saveDraft, publishDraft, diffDrafts, applyMergeChoices } from "../src/content/draft-flows";
import type { AppState } from "../src/content/app";
import { draftToWorkspace } from "../src/editor/convert";
import { saveWorkspace, markWorkspaceSynced, hasUnsyncedWorkspace } from "../src/editor/workspace-store";
import { mountApp } from "../src/content/app";

const caps = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8"));
const valid = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8"));

function mockApi(handler: (path: string, init?: RequestInit) => Response) {
  setBridgeFetch(async (requestPath, init) => handler(requestPath, init));
}

describe("save and publish flows", () => {
  let container: HTMLElement;
  beforeEach(() => {
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
    container = document.querySelector<HTMLElement>("#app")!;
    setBridgeState({ userId: "flow-user", canPublish: true, canDeleteSets: false, actions: { signOut: vi.fn() } });
    vi.stubGlobal("confirm", vi.fn(() => true));
  });
  afterEach(() => {
    resetBridgeFetch();
    resetBridgeState();
    vi.unstubAllGlobals();
  });

  async function openSet() {
    mockApi(requestPath => {
      let body: unknown = { sets: [{ setId: "test-set", draftVersion: 2 }] };
      if (requestPath === "/v1/editor/capabilities") body = caps;
      else if (requestPath.includes("/mission-sets/") && !requestPath.endsWith("/publish")) body = { draftVersion: 2, draft: valid };
      else if (requestPath.endsWith("/publish")) body = { packageId: "pkg-1", contentHash: "hash" };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    });
    await mountApp(container);
    // session view defaults to browser with no prior set; open directly
    container.querySelector<HTMLElement>('[data-open="test-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-save]")).not.toBeNull());
  }

  it("reports a successful save with the new version", async () => {
    await openSet();
    mockApi((requestPath, init) => {
      if (requestPath === "/v1/editor/capabilities")
        return new Response(JSON.stringify(caps), { status: 200, headers: { "content-type": "application/json" } });
      if (requestPath.endsWith("/mission-sets/test-set") && init?.method === "POST")
        return new Response(JSON.stringify({ draftVersion: 3 }), { status: 200, headers: { "content-type": "application/json" } });
      if (requestPath === "/v1/editor/mission-sets")
        return new Response(JSON.stringify({ sets: [{ setId: "test-set", draftVersion: 2 }] }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ sets: [{ setId: "test-set", draftVersion: 2 }] }), { status: 200, headers: { "content-type": "application/json" } });
    });
    container.querySelector<HTMLElement>('[data-toggle-set-hidden]')!.click();
    await vi.waitFor(() => expect(container.querySelector<HTMLButtonElement>("[data-save]")!.disabled).toBe(false));
    container.querySelector<HTMLElement>("[data-save]")!.click();
    await vi.waitFor(() => expect(container.textContent).toContain("Saved changes to test-set (v3)"));
  });

  it("merges with the newer cloud draft on a save conflict instead of forcing a refresh", async () => {
    await openSet();
    const cloud = structuredClone(valid);
    cloud.quests[0].title.default = "Cloud Quest";
    let posts = 0;
    mockApi((requestPath, init) => {
      if (requestPath.endsWith("/mission-sets/test-set") && init?.method === "POST") {
        posts += 1;
        if (posts === 1) return new Response(JSON.stringify({ code: "draft_conflict", currentVersion: 9 }), { status: 409, headers: { "content-type": "application/json" } });
        return new Response(JSON.stringify({ draftVersion: 10 }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (requestPath.endsWith("/mission-sets/test-set"))
        return new Response(JSON.stringify({ setId: "test-set", draftVersion: 9, draft: cloud }), { status: 200, headers: { "content-type": "application/json" } });
      if (requestPath === "/v1/editor/capabilities")
        return new Response(JSON.stringify(caps), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ sets: [{ setId: "test-set", draftVersion: 2 }] }), { status: 200, headers: { "content-type": "application/json" } });
    });
    container.querySelector<HTMLElement>('[data-toggle-set-hidden]')!.click();
    await vi.waitFor(() => expect(container.querySelector<HTMLButtonElement>("[data-save]")!.disabled).toBe(false));
    container.querySelector<HTMLElement>("[data-save]")!.click();
    await vi.waitFor(() => expect(document.querySelector(".merge-dialog")).not.toBeNull());
    expect(document.querySelector(".merge-dialog")!.textContent).toContain("Changed in the cloud version");
    document.querySelector<HTMLElement>("[data-merge-confirm]")!.click();
    await vi.waitFor(() => expect(container.textContent).toContain("Saved changes to test-set (v10)"));
    expect(posts).toBe(2);
  });

  it("reports the published package when the server hash matches", async () => {
    const packed = new Response("{}");
    void packed;
    await openSet();
    const { packContentSet } = await import("../src/content/packer");
    const hash = (await packContentSet(valid, caps)).contentHash;
    mockApi(requestPath => {
      if (requestPath === "/v1/editor/capabilities")
        return new Response(JSON.stringify(caps), { status: 200, headers: { "content-type": "application/json" } });
      if (requestPath.endsWith("/publish"))
        return new Response(JSON.stringify({ packageId: "pkg-1", contentHash: hash }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ sets: [{ setId: "test-set", draftVersion: 2 }] }), { status: 200, headers: { "content-type": "application/json" } });
    });
    container.querySelector<HTMLElement>("[data-publish]")!.click();
    await vi.waitFor(() => expect(container.textContent).toContain("Published pkg-1."));
  });

  it("tracks unsynced local workspace edits by content comparison, not by persist events", () => {
    const workspace = draftToWorkspace(valid, caps);
    saveWorkspace("test-set", workspace);
    markWorkspaceSynced("test-set", 3);
    expect(hasUnsyncedWorkspace("test-set")).toBe(false);

    // Navigation-only persists (selection changes) are not edits.
    const navigated = structuredClone(workspace);
    navigated.selectedType = "quest";
    navigated.selectedKey = navigated.quests[0]?.key ?? null;
    navigated.activeNodeId = null;
    saveWorkspace("test-set", navigated);
    expect(hasUnsyncedWorkspace("test-set")).toBe(false);

    // A real content change is unsynced until marked synced again.
    const edited = structuredClone(navigated);
    edited.missions[0].name = "Changed Mission";
    saveWorkspace("test-set", edited);
    expect(hasUnsyncedWorkspace("test-set")).toBe(true);
    markWorkspaceSynced("test-set", 4);
    expect(hasUnsyncedWorkspace("test-set")).toBe(false);
  });

  function directState(): AppState {
    const draft = structuredClone(valid);
    draft.missions[0].name.default = "My Mission";
    return {
      capabilities: caps, sets: [{ setId: "test-set", draftVersion: 9 }], view: "set", activeSection: "missions",
      setId: "test-set", draft, draftVersion: 2, status: "", validation: { valid: true, issues: [] },
      help: false, savedAt: null, lastEdited: null, recent: [], pending: [], unpublished: [],
      tabs: {}, dashboardTab: "cloud", dirty: true, baseline: structuredClone(valid)
    } as unknown as AppState;
  }

  function conflictCloud() {
    const cloud = structuredClone(valid);
    cloud.quests[0].title.default = "Cloud Quest";
    return cloud;
  }

  function conflictMock(bag: { posts: Array<{ expectedDraftVersion?: number; draft?: { missions: Array<{ name: { default: string } }>; quests: Array<{ title: { default: string } }> } }>; publishBody?: { expectedDraftVersion?: number } }) {
    mockApi((requestPath, init) => {
      const body = init?.body ? JSON.parse(String(init.body)) as { expectedDraftVersion?: number; draft?: never } : undefined;
      if (requestPath === "/v1/editor/capabilities")
        return new Response(JSON.stringify(caps), { status: 200, headers: { "content-type": "application/json" } });
      if (requestPath.endsWith("/publish")) {
        bag.publishBody = body;
        return new Response(JSON.stringify({ packageId: "pkg-merged", contentHash: "pkg-merged" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (requestPath.endsWith("/mission-sets/test-set") && init?.method === "POST") {
        bag.posts.push(body as never);
        if (bag.posts.length === 1)
          return new Response(JSON.stringify({ code: "draft_conflict", currentVersion: 9 }), { status: 409, headers: { "content-type": "application/json" } });
        return new Response(JSON.stringify({ draftVersion: 10 }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (requestPath.endsWith("/mission-sets/test-set"))
        return new Response(JSON.stringify({ setId: "test-set", draftVersion: 9, draft: conflictCloud() }), { status: 200, headers: { "content-type": "application/json" } });
      return new Response(JSON.stringify({ sets: [{ setId: "test-set", draftVersion: 10 }] }), { status: 200, headers: { "content-type": "application/json" } });
    });
  }

  it("classifies merge entries against the baseline and applies the defaults", () => {
    const state = directState();
    const entries = diffDrafts(state.draft, conflictCloud(), state.baseline);
    const mission = entries.find(entry => entry.section === "missions")!;
    const quest = entries.find(entry => entry.section === "quests")!;
    expect(mission).toMatchObject({ changeOrigin: "mine", defaultChoice: "mine" });
    expect(quest).toMatchObject({ changeOrigin: "cloud", defaultChoice: "cloud" });
    const merged = applyMergeChoices(state.draft, conflictCloud(), new Map(entries.map(entry => [entry.key, entry.defaultChoice])));
    expect(merged.missions[0].name.default).toBe("My Mission");
    expect(merged.quests[0].title.default).toBe("Cloud Quest");
  });

  it("keeps local work untouched when the merge is cancelled", async () => {
    const bag = { posts: [] as never[] };
    conflictMock(bag as never);
    const state = directState();
    const promise = saveDraft(state);
    await vi.waitFor(() => expect(document.querySelector("[data-merge-cancel]")).not.toBeNull());
    document.querySelector<HTMLElement>("[data-merge-cancel]")!.click();
    const status = await promise;
    expect(status).toContain("Save cancelled");
    expect(state.draft.missions[0].name.default).toBe("My Mission");
    expect(state.draftVersion).toBe(2);
  });

  it("publishes local progress through merge without a destructive refresh", async () => {
    const bag = { posts: [] as never[] } as { posts: Array<{ expectedDraftVersion?: number; draft?: { missions: Array<{ name: { default: string } }>; quests: Array<{ title: { default: string } }> } }>; publishBody?: { expectedDraftVersion?: number } };
    conflictMock(bag);
    const state = directState();
    const promise = publishDraft(state);
    await vi.waitFor(() => expect(document.querySelector("[data-merge-confirm]")).not.toBeNull());
    document.querySelector<HTMLElement>("[data-merge-confirm]")!.click();
    const status = await promise;
    expect(status).toContain("Published pkg-merged");
    expect(bag.posts).toHaveLength(2);
    expect(bag.posts[1].expectedDraftVersion).toBe(9);
    expect(bag.posts[1].draft?.missions[0].name.default).toBe("My Mission");
    expect(bag.posts[1].draft?.quests[0].title.default).toBe("Cloud Quest");
    expect(bag.publishBody?.expectedDraftVersion).toBe(10);
  });
});

