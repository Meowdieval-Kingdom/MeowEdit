import { describe, expect, it } from "vitest";
import { addMissionNode, connectMissionNodes, createMissionEvent, createMissionFloor, createNodeMissionEvent, missingSecondChanceActions, moveMissionNode, moveRoutePoint, removeMissionFloor, removeMissionNode, SECOND_CHANCE_BLESSING_IDS } from "../src/editor/mission-domain";
import { missionFixture } from "./fixtures";

describe("mission board operations", () => {
  it("creates mission and node events with canonical defaults", () => {
    expect(createMissionEvent("event-1")).toEqual({
      id: "event-1", trigger: "mission-start",
      actions: [{ kind: "replace-player-army", armyId: "" }]
    });
    expect(createNodeMissionEvent("e2", "Battle", 2, "battle-1").trigger).toBe("before-battle");
    expect(createNodeMissionEvent("e3", "Boss", 1, "boss-1").trigger).toBe("before-battle");
    expect(createNodeMissionEvent("e4", "Quest", 3, "quest-1")).toMatchObject({
      trigger: "node-cleared", floorNumber: 3, nodeId: "quest-1", actions: []
    });
    expect(createNodeMissionEvent("e5", "End", 1, "end-1").trigger).toBe("node-cleared");
  });

  it("composes second-chance actions without duplicating present kinds", () => {
    expect(missingSecondChanceActions("seq-1", new Set())).toEqual([
      { kind: "dialogue", sequence: "seq-1", timing: "in-battle" },
      { kind: "grant-blessings", ids: SECOND_CHANCE_BLESSING_IDS },
      { kind: "restart-battle" }
    ]);
    expect(missingSecondChanceActions("seq-1", new Set(["dialogue", "restart-battle"]))).toEqual([
      { kind: "grant-blessings", ids: SECOND_CHANCE_BLESSING_IDS }
    ]);
    expect(SECOND_CHANCE_BLESSING_IDS).toMatch(/^[0-9a-f]{32}\|[0-9a-f]{32}$/);
  });

  it("creates authored and random floors with the expected starter content", () => {
    const authored = createMissionFloor(2, "authored", prefix => prefix + "-test");
    expect(authored.nodes.map(node => node.kind)).toEqual(["Start", "Battle", "Battle", "Boss"]);
    expect(authored.routes).toHaveLength(4);
    expect(authored.id).toBe("floor-test");
    const random = createMissionFloor(3, "random", prefix => prefix + "-test");
    expect(random.nodes).toEqual([]);
    expect(random.routes).toEqual([]);
  });

  it("adds correctly named nodes and enforces unique Start, Boss, and coordinates", () => {
    const floor = createMissionFloor(1, "random", prefix => prefix + "-test");
    floor.mode = "authored";
    const start = addMissionNode(floor, "Start", 4, 4);
    expect(start).toMatchObject({ ok: true, node: { id: "start", x: 0, y: 0 } });
    expect(addMissionNode(floor, "Start", 2, 2)).toMatchObject({ ok: false, message: expect.stringContaining("already has a Start") });
    expect(addMissionNode(floor, "Battle", 1, 0)).toMatchObject({ ok: true, node: { id: "battle-1", label: "Battle 1" } });
    expect(addMissionNode(floor, "Battle", 1, 0)).toMatchObject({ ok: false, message: "That map coordinate is occupied." });
    expect(addMissionNode(floor, "Boss", 0, 1)).toMatchObject({ ok: true, node: { id: "f1-boss" } });
    expect(addMissionNode(floor, "Boss", 2, 2)).toMatchObject({ ok: false, message: expect.stringContaining("already has a Boss") });
    floor.mode = "random";
    expect(addMissionNode(floor, "Shop", 2, 2).ok).toBe(false);
  });

  it("avoids IDs already present on imported nodes and protects the Start cell", () => {
    const floor = createMissionFloor(1, "random", prefix => prefix + "-test");
    floor.mode = "authored";
    floor.nodes.push({ id: "imported-start", label: "Old node", kind: "Reward", x: 0, y: 0, armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: [] });
    expect(addMissionNode(floor, "Start", 2, 2)).toMatchObject({ ok: false, message: "Move the node at (0, 0) first; Start must use that position." });
    floor.nodes.push({ id: "battle-1", label: "Imported", kind: "Reward", x: 2, y: 0, armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: [] });
    expect(addMissionNode(floor, "Battle", 1, 0)).toMatchObject({ ok: true, node: { id: "battle-1-2" } });
  });

  it("moves nodes while enforcing map bounds, occupancy, and the fixed Start position", () => {
    const floor = createMissionFloor(1, "authored", prefix => prefix + "-test");
    expect(moveMissionNode(floor, "missing", 0, 0)).toContain("not found");
    expect(moveMissionNode(floor, "battle-a-1", 31, 0)).toContain("30 map steps");
    expect(moveMissionNode(floor, "battle-a-1", 1, 1)).toContain("occupied");
    expect(moveMissionNode(floor, "start", 1, 0)).toContain("Start stays");
    expect(moveMissionNode(floor, "battle-a-1", -2, 0)).toBeNull();
    expect(moveMissionNode(floor, "battle-a-1", 0, 1)).toBeNull();
    expect(floor.nodes.find(node => node.id === "battle-a-1")?.y).toBe(1);
  });

  it("connects neighboring nodes and avoids duplicate routes", () => {
    const floor = createMissionFloor(1, "authored", prefix => prefix + "-route");
    expect(connectMissionNodes(floor, "start", "start", false)).toBe("same-node");
    expect(connectMissionNodes(floor, "start", "f1-boss", false)).toBe("added");
    expect(floor.routes.at(-1)).toMatchObject({ fromNodeId: "start", toNodeId: "f1-boss", points: [{ x: 0, y: 1 }] });
    expect(connectMissionNodes(floor, "start", "battle-a-1", false)).toBe("exists");
    expect(connectMissionNodes(floor, "battle-a-1", "start", false)).toBe("exists");
    expect(connectMissionNodes(floor, "battle-a-1", "start", true, prefix => prefix + "-route")).toBe("added");
    expect(connectMissionNodes(floor, "battle-a-1", "start", true, prefix => prefix + "-route")).toBe("exists");
    expect(floor.routes.at(-1)).toMatchObject({ id: "route-route", oneWay: true });
  });

  it("paints a path around occupied cells when connecting distant nodes", () => {
    const floor = createMissionFloor(1, "authored", prefix => prefix + "-path");
    floor.nodes = [
      { id: "a", label: "A", kind: "Battle", x: 0, y: 0, armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: [] },
      { id: "blocker-1", label: "B1", kind: "Battle", x: 1, y: 0, armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: [] },
      { id: "blocker-2", label: "B2", kind: "Battle", x: 2, y: 0, armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: [] },
      { id: "b", label: "B", kind: "Boss", x: 3, y: 0, armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: [] }
    ];
    floor.routes = [];
    expect(connectMissionNodes(floor, "a", "b", false)).toBe("added");
    const route = floor.routes[0];
    expect(route.points?.length).toBeGreaterThan(0);
    const chain = [{ x: 0, y: 0 }, ...(route.points ?? []), { x: 3, y: 0 }];
    for (let i = 1; i < chain.length; i++) {
      expect(Math.max(Math.abs(chain[i].x - chain[i - 1].x), Math.abs(chain[i].y - chain[i - 1].y))).toBe(1);
    }
    expect(route.points).not.toContainEqual({ x: 1, y: 0 });
    expect(route.points).not.toContainEqual({ x: 2, y: 0 });
  });

  it("reports no-path when the target is completely enclosed", () => {
    const floor = createMissionFloor(1, "authored", prefix => prefix + "-enclosed");
    const node = (id: string, x: number, y: number) => ({
      id, label: id, kind: "Battle" as const, x, y, armyId: "", questId: "", enemyFactionId: "",
      rewardKind: "Sardines" as const, rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated" as const, shopOffers: []
    });
    floor.nodes = [
      node("a", 0, 0), node("b", 2, 0),
      node("w1", 1, -1), node("w2", 1, 0), node("w3", 1, 1),
      node("w4", 2, -1), node("w5", 2, 1), node("w6", 3, -1), node("w7", 3, 0), node("w8", 3, 1)
    ];
    floor.routes = [];
    expect(connectMissionNodes(floor, "a", "b", false)).toBe("no-path");
    expect(floor.routes).toEqual([]);
  });

  it("repaints connected routes when an endpoint moves and lets corners be dragged", () => {
    const floor = createMissionFloor(1, "authored", prefix => prefix + "-repaint");
    expect(moveMissionNode(floor, "battle-a-1", -3, 3)).toBeNull();
    const touching = floor.routes.filter(route => route.fromNodeId === "battle-a-1" || route.toNodeId === "battle-a-1");
    expect(touching.length).toBe(2);
    for (const route of touching) {
      const from = floor.nodes.find(item => item.id === route.fromNodeId)!;
      const to = floor.nodes.find(item => item.id === route.toNodeId)!;
      const chain = [from, ...(route.points ?? []), to];
      for (let i = 1; i < chain.length; i++) {
        expect(Math.max(Math.abs(chain[i].x - chain[i - 1].x), Math.abs(chain[i].y - chain[i - 1].y))).toBe(1);
      }
    }
    const painted = touching.find(route => route.points?.length);
    expect(painted?.points?.length).toBeGreaterThan(0);
    const routeId = painted!.id;
    expect(moveRoutePoint(floor, routeId, 0, 31, 0)).toContain("30 map steps");
    const occupied = floor.nodes.find(node => node.id !== "battle-a-1")!;
    expect(moveRoutePoint(floor, routeId, 0, occupied.x, occupied.y)).toContain("cannot sit on a node");
    expect(moveRoutePoint(floor, routeId, 0, 0, 1)).toBeNull();
    expect(painted!.points?.[0]).toEqual({ x: 0, y: 1 });
  });

  it("removes nodes with their routes and renumbers floors without breaking boss links", () => {
    const floor = createMissionFloor(1, "authored", prefix => prefix + "-test");
    expect(removeMissionNode(floor, "absent")).toBe(false);
    expect(removeMissionNode(floor, "battle-a-1")).toBe(true);
    expect(floor.nodes.some(node => node.id === "battle-a-1")).toBe(false);
    expect(floor.routes.some(route => route.fromNodeId === "battle-a-1" || route.toNodeId === "battle-a-1")).toBe(false);

    const mission = missionFixture();
    const second = createMissionFloor(2, "authored", prefix => prefix + "-2");
    const randomThird = createMissionFloor(3, "random", prefix => prefix + "-3");
    mission.floors.push(second, randomThird);
    expect(removeMissionFloor(mission, "missing")).toBe(false);
    expect(removeMissionFloor(mission, mission.floors[0].id)).toBe(true);
    expect(mission.floors).toHaveLength(2);
    expect(mission.floors[0].number).toBe(1);
    expect(mission.floors[0].nodes.find(node => node.kind === "Boss")?.id).toBe("f1-boss");
    expect(mission.floors[0].routes.every(route => route.fromNodeId !== "f2-boss" && route.toNodeId !== "f2-boss")).toBe(true);
    expect(mission.floors[1].number).toBe(2);
    expect(removeMissionFloor(mission, randomThird.id)).toBe(true);
    expect(removeMissionFloor(mission, second.id)).toBe(false);
  });
});
