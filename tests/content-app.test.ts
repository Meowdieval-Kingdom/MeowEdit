import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetBridgeFetch, resetBridgeState, setBridgeFetch, setBridgeState } from "../src/bridge-context";
import { mountApp } from "../src/content/app";
import { emptyContentSet, localized, namedRef } from "../src/content/factory";

const capabilities = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/game-capabilities.json"), "utf8"));

function makeValidDraft() {
  const set = emptyContentSet("published-set", "Published Set");
  set.missions.push({
    schemaVersion: 2, id: "mission-1", name: localized("Mission"), description: localized(""),
    boardPreviewUnitId: namedRef(capabilities.ids.units[0]), questIds: [],
    floors: [{ id: "floor-1", number: 1, mode: "authored", questPoolMode: "mission", questPoolIds: [],
      shopPoolMode: "mission", shopPoolKinds: ["Unit"], shopLevel: 1,
      randomSettings: { nodeCount: 12, questNodeCount: 2, shopNodeCount: 3 },
      nodes: [], routes: [] }],
    events: [],
    settings: {
      startingLives: 3, startingSardines: 10, startingNodeCount: 12,
      playerFactionId: namedRef(capabilities.ids.factions[0]), factionSelectionEnabled: true,
      battleShopEnabled: true, shopPoolKinds: ["Unit"], questNodeCountPerRandomFloor: 2,
      shopNodeCountPerRandomFloor: 3, nodeGrowthPerFloor: 2, continueWithGeneratedFloors: false,
      blessingsEnabled: true, restoreArmyAfterLoss: true
    }
  });
  set.set.missionOrder = ["mission-1"];
  return set;
}

function respond(requestPath: string, init: RequestInit | undefined, draft: unknown = makeValidDraft(), version = 3) {
  let body: unknown = { sets: [
    { setId: "published-set", draftVersion: version, publishedPackageId: "published-set-abcdef" },
    { setId: "fresh-set", draftVersion: 0 }
  ] };
  if (requestPath === "/v1/editor/capabilities") body = capabilities;
  else if (requestPath.endsWith("/publish")) body = { packageId: "pkg-1", contentHash: "different" };
  else if (requestPath === "/v1/editor/mission-sets" && init?.method === "POST") body = { setId: "new-set", draftVersion: 1 };
  else if (requestPath.includes("/v1/editor/mission-sets/") && init?.method === "POST") body = { draftVersion: version + 1 };
  else if (requestPath.includes("/v1/editor/mission-sets/")) body = { setId: "published-set", draftVersion: version, draft };
  return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
}

describe("set manager and single editor", () => {
  let container: HTMLElement;

  beforeEach(async () => {
    localStorage.clear();
    document.body.innerHTML = '<div id="app"></div>';
    container = document.querySelector<HTMLElement>("#app")!;
    setBridgeState({ userId: "author-1", canPublish: true, canDeleteSets: false, actions: { signOut: vi.fn() } });
    setBridgeFetch(async (requestPath, init) => respond(requestPath, init));
    vi.stubGlobal("confirm", vi.fn(() => true));
    await mountApp(container);
  });

  afterEach(() => {
    resetBridgeFetch();
    resetBridgeState();
    vi.unstubAllGlobals();
  });

  it("lists sets with status badges and no examples section", () => {
    expect(container.textContent).toContain("Sets");
    expect(container.querySelector('[data-dashboard-tab="cloud"]')).toBeNull();
    expect(container.querySelector("[data-set-row]")).not.toBeNull();
    expect(container.querySelector(".set-badge.published")).not.toBeNull();
    expect(container.querySelector(".set-badge.local")).not.toBeNull();
    expect(container.textContent).not.toContain("Import examples");
  });

  it("shows recently edited records in Jump back in with relative time", async () => {
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "published-set": { draft: makeValidDraft(), draftVersion: 1 }
    }));
    localStorage.setItem("meowedit.content.session.author-1", JSON.stringify({
      help: false, savedAt: null, setId: null, lastEdited: null,
      recent: [{ workspace: "published-set", section: "missions", key: "mission-1", label: "Mission", editedAt: Date.now() - 2 * 3600_000 }],
      pending: [], unpublished: [], tabs: {}
    }));
    await mountApp(container);
    expect(container.textContent).toContain("Jump back in");
    expect(container.textContent).toContain("2h ago");
    expect(container.querySelector('[data-continue-edit="published-set|missions|mission-1"]')).not.toBeNull();
  });

  it("explains editor publish rights on the dashboard", async () => {
    setBridgeState({ userId: "author-1", role: "editor", canPublish: false, canCreateSets: false, canDeleteSets: false, actions: { signOut: vi.fn() } });
    await mountApp(container);
    expect(container.querySelector(".role-hint")!.textContent).toContain("publish Team Missions");
    expect(container.textContent).toContain("draft-only for your role");
  });

  it("guides an empty Team Missions set and copies content-free diagnostics", async () => {
    const emptyTeam = emptyContentSet("team-missions", "Team Missions");
    setBridgeFetch(async requestPath => {
      let body: unknown = { sets: [{ setId: "team-missions", draftVersion: 1 }] };
      if (requestPath === "/v1/editor/capabilities") body = capabilities;
      else if (requestPath.includes("/v1/editor/mission-sets/")) body = { setId: "team-missions", draftVersion: 1, draft: emptyTeam };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    });
    await mountApp(container);
    container.querySelector<HTMLElement>('[data-open="team-missions"]')!.click();
    await vi.waitFor(() => expect(container.querySelector(".team-missions-guide")).not.toBeNull());
    expect(container.querySelector(".team-missions-guide")!.textContent).toContain("Start with Team Missions");
    const writeText = vi.fn(async (_text: string) => undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    container.querySelector<HTMLElement>("[data-copy-diagnostics]")!.click();
    await vi.waitFor(() => expect(writeText).toHaveBeenCalled());
    const diagnostics = JSON.parse(String(writeText.mock.calls[0][0])) as { setId: string; issues: unknown[] };
    expect(diagnostics.setId).toBe("team-missions");
    expect(Array.isArray(diagnostics.issues)).toBe(true);
    await vi.waitFor(() => expect(container.querySelector("[data-status]")!.textContent).toContain("Diagnostics copied"));
  });

  it("opens a set to a read-only dashboard with a single editor entry point", async () => {
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    expect(container.textContent).toContain("Published Set");
    expect(container.querySelectorAll("[data-edit]").length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain("Quick fields");
    expect(container.querySelector("[data-toggle-raw]")).toBeNull();
  });

  it("creates a set from prompts and opens its dashboard", async () => {
    vi.stubGlobal("prompt", vi.fn((_message: string, fallback?: string) => fallback ?? "new-set"));
    container.querySelector<HTMLElement>("[data-new-set]")!.click();
    await vi.waitFor(() => expect(container.textContent).toContain("new-set"));
    expect(localStorage.getItem("meowedit.v2.sets.author-1")).toContain("new-set");
  });

  it("opens the classic editor from an entry and returns to the set dashboard", async () => {
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    expect(container.querySelector<HTMLElement>("[data-back-browser]")!.textContent).toBe("Dashboard");
    container.querySelector<HTMLElement>("[data-edit='missions:0']")!.click();
    await vi.waitFor(() => expect(container.querySelector(".app-shell")).not.toBeNull());
    const backToSet = container.querySelector<HTMLElement>('[data-action="open-content-editor"]')!;
    expect(backToSet.textContent).toContain("Set");
    backToSet.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-back-browser]")!.click();
    expect(container.textContent).toContain("Your dashboard");
  });

  it("toggles help text and disables the Save draft button until the set changes", async () => {
    container.querySelector<HTMLElement>("[data-toggle-help]")!.click();
    expect(container.querySelector(".editor-main")!.classList.contains("help-visible")).toBe(true);
    container.querySelector<HTMLElement>("[data-toggle-help]")!.click();
    expect(container.querySelector(".editor-main")!.classList.contains("help-visible")).toBe(false);

    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector(".content-validation")).not.toBeNull());
    expect(container.querySelector<HTMLButtonElement>("[data-save]")!.disabled).toBe(true);
    container.querySelector<HTMLElement>('[data-section="quests"]')!.click();
    container.querySelector<HTMLElement>('[data-add-set-item="quests"]')!.click();
    expect(location.hash).toContain("#/edit/published-set/quests/");
  });

  it("shows unsaved and unpublished work as actionable dashboard lists", async () => {
    const synced = makeValidDraft();
    const edited = structuredClone(synced);
    edited.missions[0].name.default = "Edited Mission";
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "published-set": { draft: edited, syncedDraft: synced, draftVersion: 1 }
    }));
    localStorage.setItem("meowedit.content.session.author-1", JSON.stringify({
      help: false, savedAt: null, setId: null, lastEdited: null, recent: [],
      pending: [], unpublished: ["published-set"]
    }));
    await mountApp(container);
    expect(container.textContent).toContain("Jump back in");
    expect(container.querySelector('[data-save-pending]')).not.toBeNull();
    expect(container.querySelector('[data-discard-pending]')).not.toBeNull();
    expect(container.textContent).toContain("Unpublished changes");
    expect(container.querySelector('[data-publish-set]')).not.toBeNull();
  });

  it("opens the set discard dialog from the set page", async () => {
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-discard-all]")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-discard-all]")!.click();
    const dialog = document.querySelector<HTMLDialogElement>("#discard-dialog")!;
    expect(dialog).not.toBeNull();
    dialog.returnValue = "cancel";
    dialog.dispatchEvent(new Event("close"));
  });

  it("discards pending edits from the dashboard and reverts the record", async () => {
    const validDraft = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8"));
    const synced = structuredClone(validDraft);
    const edited = structuredClone(validDraft);
    edited.missions[0].name.default = "Edited Mission";
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "published-set": { draft: edited, syncedDraft: synced, draftVersion: 1 }
    }));
    localStorage.setItem("meowedit.content.session.author-1", JSON.stringify({
      help: false, savedAt: null, setId: null, lastEdited: null, recent: [], pending: [], unpublished: [], tabs: {}
    }));
    await mountApp(container);
    expect(container.querySelector("[data-discard-pending]")).not.toBeNull();
    container.querySelector<HTMLElement>("[data-discard-pending]")!.click();
    const session = JSON.parse(localStorage.getItem("meowedit.content.session.author-1")!);
    expect(session.pending).toHaveLength(0);
    expect(container.querySelector("[data-save-pending]")).toBeNull();
    const stored = JSON.parse(localStorage.getItem("meowedit.v2.sets.author-1")!);
    expect(stored["published-set"].draft.missions[0].name.default).toBe(synced.missions[0].name.default);
  });

  it("shows sets and local drafts on one page and filters sets by search", () => {
    expect(container.querySelector("[data-local-drafts]")).not.toBeNull();
    expect(container.querySelector('[data-export-set="published-set"]')).not.toBeNull();
    const search = container.querySelector<HTMLInputElement>("[data-dashboard-search]")!;
    search.value = "fresh";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    const rows = [...container.querySelectorAll<HTMLElement>("[data-set-row]")];
    const publishedRow = rows.find(row => row.dataset.searchText?.includes("published-set"))!;
    const freshRow = rows.find(row => row.dataset.searchText?.includes("fresh-set"))!;
    expect(publishedRow.style.display).toBe("none");
    expect(freshRow.style.display).not.toBe("none");
    search.value = "";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(publishedRow.style.display).not.toBe("none");
  });

  it("offers a Fix link for validation issues in a set", async () => {
    setBridgeFetch(async (requestPath, init) => {
      const draft = makeValidDraft();
      draft.missions[0].floors[0].nodes = [];
      return respond(requestPath, init, draft, 1);
    });
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector(".content-validation")).not.toBeNull());
    expect(container.querySelector(".content-validation")!.textContent).toContain("Start nodes");
    const fix = container.querySelector<HTMLElement>("[data-fix-issue]");
    expect(fix).not.toBeNull();
  });

  it("shows only the selected section tab in a set and has no Open editor button", async () => {
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    expect(container.querySelector("[data-open-editor]")).toBeNull();
    expect(container.querySelectorAll(".set-tab.is-active")).toHaveLength(1);
    expect(container.querySelector('[data-section="missions"]')!.classList.contains("is-active")).toBe(true);

    container.querySelector<HTMLElement>('[data-section="quests"]')!.click();
    expect(container.querySelector('[data-section="quests"]')!.classList.contains("is-active")).toBe(true);
    expect(container.querySelector('[data-section="missions"]')!.classList.contains("is-active")).toBe(false);
    expect(container.querySelectorAll(".set-group h3")).toHaveLength(1);
    expect(container.querySelector(".set-group h3")!.textContent).toContain("Quest");
    expect(container.querySelector('[data-add-set-item="quests"]')).not.toBeNull();
  });

  it("replays dashboard, set and editor screens on browser Back/Forward", async () => {
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    expect(location.hash).toBe("#/set/published-set");

    container.querySelector<HTMLElement>("[data-edit='missions:0']")!.click();
    const sessionKey = "meowedit.editor-session.v1.author-1.published-set";
    await vi.waitFor(() => expect(localStorage.getItem(sessionKey)).not.toBeNull());
    expect(location.hash).toContain("#/edit/published-set/missions/");

    history.pushState(null, "", "#/set/published-set");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());

    history.pushState(null, "", "#/");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await vi.waitFor(() => expect(container.textContent).toContain("Your dashboard"));

    history.pushState(null, "", "#/set/published-set");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
  });

  it("opens Edit on a dialogue in the Advanced editor", async () => {
    const validSet = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8"));
    setBridgeFetch(async (requestPath, init) => respond(requestPath, init, validSet));
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-section='dialogues']")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-section='dialogues']")!.click();
    container.querySelector<HTMLElement>("[data-edit='dialogues:0']")!.click();
    const key = "meowedit.editor-session.v1.author-1.published-set";
    await vi.waitFor(() => expect(localStorage.getItem(key)).not.toBeNull());
    expect(JSON.parse(localStorage.getItem(key)!).editorMode).toBe("full");
  });

  it("accepts level-2 catalog ids when the Bridge serves a stale manifest", async () => {
    const stale = JSON.parse(JSON.stringify(capabilities));
    stale.ids.units = stale.ids.units.filter((id: string) => !id.endsWith("/2") && !id.endsWith("/3"));
    const draft = makeValidDraft();
    draft.armies.push({
      schemaVersion: 2, id: "guarded", name: localized("Guarded Formation"),
      units: [{ unitId: namedRef("Peasants/Tomeowto Thrower/2"), x: 0, y: 0, spellIds: [] }],
      spellIds: [], blessingIds: [], CellBlessingPicks: []
    } as never);
    setBridgeFetch(async (requestPath, init) => {
      if (requestPath === "/v1/editor/capabilities")
        return new Response(JSON.stringify(stale), { status: 200, headers: { "content-type": "application/json" } });
      return respond(requestPath, init, draft);
    });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(capabilities), {
      status: 200, headers: { "content-type": "application/json" }
    })));
    await mountApp(container);
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    expect(container.textContent).not.toContain("unresolved reference");
  });

  it("uses the server package id as the authoritative publish result", async () => {
    const validSet = JSON.parse(readFileSync(path.resolve(process.cwd(), "contract/content/fixtures/valid-set.fixture.json"), "utf8"));
    setBridgeFetch(async (requestPath, init) => respond(requestPath, init, validSet));
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-publish]")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-publish]")!.click();
    await vi.waitFor(() => expect(container.textContent).toContain("Published pkg-1."));
    expect(container.textContent).not.toContain("HASH MISMATCH");
  });

  it("does not open a stale local copy when the saved draft cannot load", async () => {
    setBridgeFetch(async requestPath => {
      if (requestPath === "/v1/editor/capabilities")
        return new Response(JSON.stringify(capabilities), { status: 200, headers: { "content-type": "application/json" } });
      if (requestPath.includes("/v1/editor/mission-sets/")) throw new Error("network down");
      return respond(requestPath, undefined);
    });
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.textContent).toContain("saved draft could not be loaded"));
    expect(container.querySelector("[data-back-browser]")).toBeNull();
  });

  it("rejects an invalid capability manifest", async () => {
    const invalid = new Response(JSON.stringify({ ...capabilities, ids: undefined }),
      { status: 200, headers: { "content-type": "application/json" } });
    setBridgeFetch(async () => invalid.clone());
    vi.stubGlobal("fetch", vi.fn(async () => invalid.clone()));
    await expect(mountApp(document.createElement("div"))).rejects.toThrow("capability manifest is invalid");
  });

  it("renames a set from a prompt and hides delete when not authorized", async () => {
    vi.stubGlobal("prompt", vi.fn(() => "Renamed Set"));
    container.querySelector<HTMLElement>('[data-rename="published-set"]')!.click();
    await vi.waitFor(() => expect(container.textContent).toContain("Renamed Set"));
    expect(container.querySelector("[data-delete]")).toBeNull();
  });

  it("blocks upload while validation fails", async () => {
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-save]")).not.toBeNull());
    expect(container.querySelector<HTMLButtonElement>("[data-save]")!.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>("[data-publish]")!.disabled).toBe(true);
    expect(container.textContent).toContain("Validation blocked");
  });

  it("restores the help preference across remounts", async () => {
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-back-browser]")).not.toBeNull());
    container.querySelector<HTMLElement>("[data-toggle-help]")!.click();
    expect(container.querySelector(".editor-main")?.classList.contains("help-visible")).toBe(true);
    document.body.innerHTML = '<div id="app"></div>';
    container = document.querySelector<HTMLElement>("#app")!;
    await mountApp(container);
    expect(container.textContent).toContain("Hide help");
    expect(container.querySelector('[data-open="published-set"]')).not.toBeNull();
  });

  it("disables discard all when the set has no local changes", async () => {
    container.querySelector<HTMLElement>('[data-open="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-discard-all]")).not.toBeNull());
    expect(container.querySelector<HTMLButtonElement>("[data-discard-all]")!.disabled).toBe(true);
    expect(container.querySelector<HTMLButtonElement>("[data-refresh-cloud]")!.disabled).toBe(false);
  });
  it("unpublishes a published set as admin and keeps revisions", async () => {
    setBridgeState({ userId: "author-1", role: "admin", canPublish: true, canDeleteSets: true, actions: { signOut: vi.fn() } });
    await mountApp(container);
    container.querySelector<HTMLElement>('[data-delete="published-set"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-status]")!.textContent).toContain("Unpublished published-set"));
  });

  it("deletes a local-only draft set without a server call", async () => {
    setBridgeState({ userId: "author-1", role: "admin", canPublish: true, canDeleteSets: true, actions: { signOut: vi.fn() } });
    localStorage.setItem("meowedit.v2.sets.author-1", JSON.stringify({
      "draft-only": { draft: makeValidDraft(), draftVersion: 0 }
    }));
    setBridgeFetch(async requestPath => {
      let body: unknown = { sets: [{ setId: "draft-only", draftVersion: 0 }] };
      if (requestPath === "/v1/editor/capabilities") body = capabilities;
      else if (requestPath.includes("/v1/editor/mission-sets/")) body = { setId: "draft-only", draftVersion: 0, draft: makeValidDraft() };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    });
    await mountApp(container);
    container.querySelector<HTMLElement>('[data-delete="draft-only"]')!.click();
    await vi.waitFor(() => expect(container.querySelector("[data-status]")!.textContent).toContain("Deleted draft-only."));
    const stored = JSON.parse(localStorage.getItem("meowedit.v2.sets.author-1") ?? "{}") as Record<string, unknown>;
    expect(stored["draft-only"]).toBeUndefined();
  });

  it("shows audit authors without crashing on invalid timestamps", async () => {
    setBridgeFetch(async requestPath => {
      let body: unknown = { sets: [{
        setId: "published-set", draftVersion: 1, publishedPackageId: "published-set-abc",
        lastEditedBy: "Mina", lastEditedAt: "not-a-date"
      }] };
      if (requestPath === "/v1/editor/capabilities") body = capabilities;
      else if (requestPath.includes("/v1/editor/mission-sets/")) body = { setId: "published-set", draftVersion: 1, draft: makeValidDraft() };
      return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    });
    await mountApp(container);
    expect(container.textContent).toContain("Edited by Mina");
    expect(container.textContent).not.toContain("Invalid Date");
  });
});
