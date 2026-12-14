import { createKey, type AdventureNodeKind, type MissionEvent, type MissionEventAction, type MissionFloor, type MissionFloorMode, type MissionNode, type MissionRecord, type MissionRoutePoint } from "./model";

type IdFactory = (prefix: string) => string;

export function createMissionFloor(number: number, mode: MissionFloorMode = "authored", idFactory: IdFactory = createKey): MissionFloor {
  const floor: MissionFloor = {
    id: idFactory("floor"), number, mode,
    questPoolMode: "mission", questPoolIds: [],
    shopPoolMode: "mission", shopPoolKinds: [], shopLevel: Math.min(number, 4),
    randomSettings: { nodeCount: 12, questNodeCount: 2, shopNodeCount: 3 },
    nodes: [], routes: []
  };
  if (mode !== "random") {
    const start: MissionNode = { id: "start", label: "Start", kind: "Start", x: 0, y: 0, armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: [] };
    const battleA: MissionNode = { id: "battle-a-" + number, label: "Battle 1", kind: "Battle", x: -1, y: 1, armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: [] };
    const battleB: MissionNode = { id: "battle-b-" + number, label: "Battle 2", kind: "Battle", x: 1, y: 1, armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: [] };
    const boss: MissionNode = { id: "f" + number + "-boss", label: "Boss", kind: "Boss", x: 0, y: 2, armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: [] };
    floor.nodes = [start, battleA, battleB, boss];
    floor.routes = [
      { id: idFactory("route"), fromNodeId: start.id, toNodeId: battleA.id, oneWay: false },
      { id: idFactory("route"), fromNodeId: start.id, toNodeId: battleB.id, oneWay: false },
      { id: idFactory("route"), fromNodeId: battleA.id, toNodeId: boss.id, oneWay: false },
      { id: idFactory("route"), fromNodeId: battleB.id, toNodeId: boss.id, oneWay: false }
    ];
  }
  return floor;
}

function uniqueNodeId(value: string, existing: string[], fallback: string): string {
  const base = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || fallback;
  let candidate = base;
  let suffix = 2;
  while (existing.includes(candidate)) candidate = base + "-" + suffix++;
  return candidate;
}

export type MissionNodeAddResult = { ok: true; node: MissionNode } | { ok: false; message: string };

export function addMissionNode(floor: MissionFloor, kind: AdventureNodeKind, x: number, y: number): MissionNodeAddResult {
  if (floor.mode === "random") return { ok: false, message: "Random floors do not contain authored nodes." };
  if (kind === "Start" && floor.nodes.some(node => node.kind === "Start")) return { ok: false, message: "This floor already has a Start node." };
  if (kind === "Boss" && floor.nodes.some(node => node.kind === "Boss")) return { ok: false, message: "This floor already has a Boss node." };
  if (kind === "End" && floor.nodes.some(node => node.kind === "End")) return { ok: false, message: "This floor already has an End node." };
  if (kind === "Start") { x = 0; y = 0; }
  if (floor.nodes.some(node => node.x === x && node.y === y)) {
    return { ok: false, message: kind === "Start" ? "Move the node at (0, 0) first; Start must use that position." : "That map coordinate is occupied." };
  }
  const number = floor.nodes.filter(node => node.kind === kind).length + 1;
  const ids = floor.nodes.map(node => node.id);
  const id = kind === "Start" ? "start" : kind === "Boss" ? "f" + floor.number + "-boss" : kind === "End" ? "f" + floor.number + "-end" : uniqueNodeId(kind.toLowerCase() + "-" + number, ids, kind.toLowerCase());
  const node: MissionNode = {
    id,
    label: kind === "Start" ? "Start" : kind === "Boss" ? "Boss" : kind === "End" ? "End" : kind === "Quest" ? "Use Quest Name" : kind + " " + number,
    kind, x, y, armyId: "", questId: "", enemyFactionId: "",
    rewardKind: "Sardines", rewardAmount: 10, rewardContentId: "", shopOfferMode: "generated", shopOffers: []
  };
  floor.nodes.push(node);
  return { ok: true, node };
}

/** Paints a route through neighbouring empty cells between two positions (8-directional A*). */
export function findRoutePath(
  floor: MissionFloor,
  from: { x: number; y: number },
  to: { x: number; y: number }
): MissionRoutePoint[] | null {
  if (Math.max(Math.abs(from.x - to.x), Math.abs(from.y - to.y)) === 1) return [];
  const blocked = new Set(floor.nodes.map(node => node.x + ":" + node.y));
  blocked.delete(from.x + ":" + from.y);
  blocked.delete(to.x + ":" + to.y);
  const key = (x: number, y: number) => x + ":" + y;
  const heuristic = (x: number, y: number) => Math.max(Math.abs(x - to.x), Math.abs(y - to.y));
  const cameFrom = new Map<string, { x: number; y: number }>();
  const gScore = new Map<string, number>([[key(from.x, from.y), 0]]);
  const open: Array<{ x: number; y: number; f: number }> = [{ x: from.x, y: from.y, f: heuristic(from.x, from.y) }];
  const directions = [
    { x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 },
    { x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: -1, y: -1 }
  ];
  while (open.length) {
    let best = 0;
    for (let i = 1; i < open.length; i++) if (open[i].f < open[best].f) best = i;
    const current = open.splice(best, 1)[0];
    if (current.x === to.x && current.y === to.y) {
      const cells: Array<{ x: number; y: number }> = [];
      let cursor: { x: number; y: number } | undefined = current;
      while (cursor && !(cursor.x === from.x && cursor.y === from.y)) {
        cells.push(cursor);
        cursor = cameFrom.get(key(cursor.x, cursor.y));
      }
      cells.reverse();
      // Every intermediate cell stays: each is a draggable corner and a required chain step.
      return cells.slice(0, -1);
    }
    const neighbors = directions
      .map(dir => ({ x: current.x + dir.x, y: current.y + dir.y }))
      .filter(cell => Math.abs(cell.x) <= 30 && Math.abs(cell.y) <= 30 && !blocked.has(key(cell.x, cell.y)))
      .sort((a, b) => heuristic(a.x, a.y) - heuristic(b.x, b.y));
    for (const next of neighbors) {
      const tentative = (gScore.get(key(current.x, current.y)) ?? Infinity) + 1;
      if (tentative < (gScore.get(key(next.x, next.y)) ?? Infinity)) {
        gScore.set(key(next.x, next.y), tentative);
        cameFrom.set(key(next.x, next.y), current);
        open.push({ x: next.x, y: next.y, f: tentative + heuristic(next.x, next.y) });
      }
    }
  }
  return null;
}

export function moveRoutePoint(floor: MissionFloor, routeId: string, pointIndex: number, x: number, y: number): string | null {
  const route = floor.routes.find(item => item.id === routeId);
  if (!route || !route.points || pointIndex < 0 || pointIndex >= route.points.length) return "That route point was not found.";
  if (!Number.isInteger(x) || !Number.isInteger(y) || Math.abs(x) > 30 || Math.abs(y) > 30) return "Route points stay within 30 map steps of the Start.";
  if (floor.nodes.some(node => node.x === x && node.y === y)) return "A route corner cannot sit on a node; route around it instead.";
  route.points[pointIndex] = { x, y };
  return null;
}

export function moveMissionNode(floor: MissionFloor, nodeId: string, x: number, y: number): string | null {
  const node = floor.nodes.find(item => item.id === nodeId);
  if (!node) return "Mission node was not found.";
  if (Math.abs(x) > 30 || Math.abs(y) > 30) return "Place nodes within 30 map steps of the Start.";
  if (floor.nodes.some(item => item.id !== nodeId && item.x === x && item.y === y)) return "That map coordinate is occupied.";
  if (node.kind === "Start" && (x !== 0 || y !== 0)) return "Start stays at the game map origin (0, 0).";
  node.x = x;
  node.y = y;
  // Repaint connected routes around the moved node so the painted path stays valid;
  // a route with no clear path keeps its old points and validation flags the break.
  for (const route of floor.routes) {
    if (route.fromNodeId !== nodeId && route.toNodeId !== nodeId) continue;
    const from = floor.nodes.find(item => item.id === route.fromNodeId);
    const to = floor.nodes.find(item => item.id === route.toNodeId);
    if (!from || !to) continue;
    const path = findRoutePath(floor, from, to);
    if (path) route.points = path.length ? path : undefined;
  }
  return null;
}

export type MissionRouteResult = "added" | "exists" | "same-node" | "no-path";

export function connectMissionNodes(floor: MissionFloor, from: string, to: string, oneWay: boolean, idFactory: IdFactory = createKey): MissionRouteResult {
  if (from === to) return "same-node";
  const fromNode = floor.nodes.find(node => node.id === from);
  const toNode = floor.nodes.find(node => node.id === to);
  if (!fromNode || !toNode) return "no-path";
  const exists = floor.routes.some(route => route.oneWay === oneWay && (oneWay
    ? route.fromNodeId === from && route.toNodeId === to
    : [route.fromNodeId, route.toNodeId].sort().join("|") === [from, to].sort().join("|")));
  if (exists) return "exists";
  const points = findRoutePath(floor, fromNode, toNode);
  if (!points) return "no-path";
  floor.routes.push({
    id: idFactory("route"), fromNodeId: from, toNodeId: to, oneWay,
    ...(points.length ? { points } : {})
  });
  return "added";
}

export function removeMissionNode(floor: MissionFloor, nodeId: string): boolean {
  const oldLength = floor.nodes.length;
  floor.nodes = floor.nodes.filter(node => node.id !== nodeId);
  if (floor.nodes.length === oldLength) return false;
  floor.routes = floor.routes.filter(route => route.fromNodeId !== nodeId && route.toNodeId !== nodeId);
  return true;
}

export function removeMissionFloor(mission: MissionRecord, floorId: string): boolean {
  if (mission.floors.length <= 1 || !mission.floors.some(floor => floor.id === floorId)) return false;
  mission.floors = mission.floors.filter(floor => floor.id !== floorId);
  mission.floors.forEach((floor, index) => {
    const previousNumber = floor.number;
    floor.number = index + 1;
    const boss = floor.nodes.find(node => node.kind === "Boss");
    if (!boss || boss.id !== "f" + previousNumber + "-boss") return;
    const oldId = boss.id;
    boss.id = "f" + floor.number + "-boss";
    for (const route of floor.routes) {
      if (route.fromNodeId === oldId) route.fromNodeId = boss.id;
      if (route.toNodeId === oldId) route.toNodeId = boss.id;
    }
  });
  return true;
}

/** Bulwark I + Sharpened Claws I by persistent ID, granted by second-chance events. */
export const SECOND_CHANCE_BLESSING_IDS = "ed50f643aa02496c8e0ed2d83271b3bc|7f1a7645368b4c53bec7f9545e40fed4";

/** A fresh mission-level event: fires at mission start and replaces the player army. */
export function createMissionEvent(id: string): MissionEvent {
  return {
    id,
    trigger: "mission-start",
    actions: [{ kind: "replace-player-army", armyId: "" }]
  };
}

/** A fresh node-scoped event: before battles, after anything else. */
export function createNodeMissionEvent(id: string, nodeKind: AdventureNodeKind, floorNumber: number, nodeId: string): MissionEvent {
  return {
    id,
    trigger: nodeKind === "Battle" || nodeKind === "Boss" ? "before-battle" : "node-cleared",
    floorNumber,
    nodeId,
    actions: []
  };
}

/** The actions a second-chance event still needs, in canonical order. */
export function missingSecondChanceActions(sequenceId: string, presentKinds: ReadonlySet<string>): MissionEventAction[] {
  const actions: MissionEventAction[] = [];
  if (!presentKinds.has("dialogue")) actions.push({ kind: "dialogue", sequence: sequenceId, timing: "in-battle" });
  if (!presentKinds.has("grant-blessings")) actions.push({ kind: "grant-blessings", ids: SECOND_CHANCE_BLESSING_IDS });
  if (!presentKinds.has("restart-battle")) actions.push({ kind: "restart-battle" });
  return actions;
}
