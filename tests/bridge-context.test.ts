import { afterEach, describe, expect, it } from "vitest";
import { canCreateSets, canDeleteSets, canEditSet, canPublish, canPublishForSet, getBridgeActions, getBridgeRole, getBridgeUserId, resetBridgeState, setBridgeState, TEAM_MISSIONS_SET_ID } from "../src/bridge-context";

describe("Bridge context", () => {
  afterEach(() => resetBridgeState());

  it("starts empty so the editor renders no bridge-only controls", () => {
    expect(getBridgeUserId()).toBeNull();
    expect(canPublish()).toBe(false);
    expect(getBridgeActions()).toBeNull();
  });

  it("stores the server-authorized identity and actions until reset", () => {
    const actions = { publish: () => undefined, signOut: () => undefined };
    setBridgeState({ userId: "author-1", canPublish: true, actions });
    expect(getBridgeUserId()).toBe("author-1");
    expect(canPublish()).toBe(true);
    expect(getBridgeActions()).toBe(actions);

    resetBridgeState();
    expect(getBridgeUserId()).toBeNull();
    expect(canPublish()).toBe(false);
    expect(getBridgeActions()).toBeNull();
  });

  it("infers publisher rights from legacy flags", () => {
    setBridgeState({ userId: "pub-1", canPublish: true, canCreateSets: false, canDeleteSets: false, actions: { signOut: () => undefined } });
    expect(getBridgeRole()).toBe("publisher");
    expect(canCreateSets()).toBe(true);
    expect(canEditSet("character-missions")).toBe(true);
    expect(canPublishForSet("character-missions")).toBe(true);
    expect(canDeleteSets()).toBe(false);
  });

  it("limits editors to Team Missions unless they are admin", () => {
    setBridgeState({ userId: "ed-1", role: "editor", displayName: "Mina", canPublish: false, canCreateSets: false, canDeleteSets: false, actions: { signOut: () => undefined } });
    expect(getBridgeRole()).toBe("editor");
    expect(canCreateSets()).toBe(false);
    expect(canEditSet(TEAM_MISSIONS_SET_ID)).toBe(true);
    expect(canPublishForSet(TEAM_MISSIONS_SET_ID)).toBe(true);
    expect(canEditSet("character-missions")).toBe(false);
    expect(canPublishForSet("character-missions")).toBe(false);
    expect(canDeleteSets()).toBe(false);
  });

  it("gives admins full rights", () => {
    setBridgeState({ userId: "admin-1", role: "admin", canPublish: true, canCreateSets: true, canDeleteSets: true, actions: { signOut: () => undefined } });
    expect(getBridgeRole()).toBe("admin");
    expect(canCreateSets()).toBe(true);
    expect(canDeleteSets()).toBe(true);
    expect(canEditSet("character-missions")).toBe(true);
    expect(canPublishForSet("character-missions")).toBe(true);
  });
});
