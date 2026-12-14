import {
  createKey,
  DEFAULT_QUEST,
  emptyTimerLogic,
  type ArmyRecord,
  type DialogueRecord,
  type MissionRecord,
  type AdventureQuestDefinition,
  type KillCountTargetKind,
  type QuestRecord
} from "./model";

type IdFactory = (prefix: string) => string;

/** Accepts both plain strings and the contract's `{ default }` / `{ id }` shapes. */
function text(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const record = value as { default?: unknown; id?: unknown };
    if (typeof record.default === "string") return record.default;
    if (typeof record.id === "string") return record.id;
  }
  return fallback;
}

function refId(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    const record = value as { id?: unknown; default?: unknown };
    if (typeof record.id === "string") return record.id;
    if (typeof record.default === "string") return record.default;
  }
  return fallback;
}

function refList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map(item => refId(item)).filter(Boolean);
}

export function normalizeArmy(value: unknown, idFactory: IdFactory = createKey): ArmyRecord {
  const source = value as Record<string, any>;
  const workspaceMeta = source._meowEditWorkspace ?? {};
  const unitSource = Array.isArray(workspaceMeta.units) ? workspaceMeta.units : Array.isArray(source.units) ? source.units : [];
  return {
    key: idFactory("army-import"),
      id: String(source.id ?? "imported-army"),
    idAuto: workspaceMeta.idAuto === true,
    name: String(source.name ?? source.id ?? "Imported army"),
    previewFloor: Number(workspaceMeta.previewFloor ?? 1),
    units: unitSource.map((unit: Record<string, any>, index: number) => ({
      id: String(unit.id ?? idFactory("army-unit")), unitId: refId(unit.unitId), x: Number(unit.x ?? index % 3), y: Number(unit.y ?? Math.floor(index / 3)),
      spellIds: refList(unit.spellIds)
    })),
    spellIds: refList(source.spellIds),
    blessingIds: refList(source.blessingIds),
    cellBlessingPicks: Array.isArray(source.cellBlessingPicks ?? source.CellBlessingPicks) ? (source.cellBlessingPicks ?? source.CellBlessingPicks).map((pick: Record<string, any>) => ({
      rootId: String(pick.rootId ?? pick.RootId ?? ""),
      lane: Number(pick.lane ?? pick.Lane ?? -1),
      cells: Array.isArray(pick.cells ?? pick.Cells) ? (pick.cells ?? pick.Cells).map((cell: Record<string, any>) => ({ x: Number(cell.x ?? cell.X ?? 0), y: Number(cell.y ?? cell.Y ?? 0) })) : [],
      locked: Boolean(pick.locked ?? pick.Locked),
      baneCells: Array.isArray(pick.baneCells ?? pick.BaneCells) ? (pick.baneCells ?? pick.BaneCells).map((cell: Record<string, any>) => ({ x: Number(cell.x ?? cell.X ?? 0), y: Number(cell.y ?? cell.Y ?? 0) })) : []
    })) : []
  };
}

export function normalizeQuest(value: unknown, idFactory: IdFactory = createKey): QuestRecord {
  const source = value as Record<string, any>;
  const workspaceMeta = source._meowEditWorkspace ?? {};
  const definitionSource = source.definition ?? source;
  const extensionSource = source.meowEdit ?? source.extension ?? {};
  const timerSource = extensionSource.timer ?? {};
  const definition: AdventureQuestDefinition = {
    ...DEFAULT_QUEST,
    ...definitionSource,
    id: String(definitionSource.id ?? "imported-quest"),
    title: text(definitionSource.title),
    sourceSlot: Number(definitionSource.sourceSlot ?? -1),
    firstFloor: Number(definitionSource.firstFloor ?? 1),
    repeatEveryFloors: Number(definitionSource.repeatEveryFloors ?? 1),
    priority: Number(definitionSource.priority ?? 0),
    targetFloorOffset: Number(definitionSource.targetFloorOffset ?? 0),
    rewardAmount: Number(definitionSource.rewardAmount ?? 0)
  };
  const itemId = refId(definitionSource.itemId);
  if (definitionSource.itemId !== undefined) definition.itemId = itemId;
  const fetchItems = Array.isArray(extensionSource.fetchItems)
    ? extensionSource.fetchItems.map((item: Record<string, any>) => ({
      id: String(item.id ?? ""), displayName: String(item.displayName ?? ""), count: Number(item.count ?? 1)
    }))
    : definition.objectiveKind === "Fetch" && definition.itemId
      ? [{ id: itemId, displayName: itemId.replace(/[-_]+/g, " "), count: 1 }]
      : [];
  const battleTargets = Array.isArray(extensionSource.battleTargets)
    ? extensionSource.battleTargets.map((target: Record<string, any>, index: number) => ({
      id: String(target.id ?? "battle-" + (index + 1)), label: String(target.label ?? "Battle " + (index + 1)),
      nodeKind: String(target.nodeKind ?? definition.targetNodeKind), floorOffset: Number(target.floorOffset ?? definition.targetFloorOffset), armyId: String(target.armyId ?? "")
    }))
    : definition.objectiveKind === "Battle"
      ? [{ id: "battle-1", label: "Battle 1", nodeKind: definition.targetNodeKind || "Battle", floorOffset: definition.targetFloorOffset, armyId: "" }]
      : [];
  const timer = {
    ...emptyTimerLogic(),
    ...timerSource,
    counterTarget: Number(timerSource.counterTarget ?? 3),
    paymentAmount: Number(timerSource.paymentAmount ?? 15),
    completionEffects: Array.isArray(timerSource.completionEffects) ? timerSource.completionEffects : emptyTimerLogic().completionEffects
  };
  return {
    key: idFactory("quest-import"),
    idAuto: workspaceMeta.idAuto === true,
      definition,
    extension: {
      schemaVersion: 1,
      dialogueLinks: {
        offer: String(extensionSource.dialogueLinks?.offer ?? ""),
        active: String(extensionSource.dialogueLinks?.active ?? ""),
        completion: String(extensionSource.dialogueLinks?.completion ?? ""),
        failure: String(extensionSource.dialogueLinks?.failure ?? "")
      },
      logicKind: extensionSource.logicKind === "timer-project" ? "timer-project" : "standard",
      timer,
      completionEffects: Array.isArray(extensionSource.completionEffects) ? extensionSource.completionEffects : [],
      fetchItems,
      battleTargets,
      killCount: extensionSource.killCount ? {
        targetKind: String(extensionSource.killCount.targetKind ?? "unit") as KillCountTargetKind,
        targetId: String(extensionSource.killCount.targetId ?? ""),
        count: Number(extensionSource.killCount.count ?? 1)
      } : null,
      minimumNodeDistances: Array.isArray(extensionSource.minimumNodeDistances) ? extensionSource.minimumNodeDistances.map((rule: Record<string, any>, index: number) => ({
        id: String(rule.id ?? "distance-" + (index + 1)), fromNodeKind: String(rule.fromNodeKind ?? "QuestStart"), toNodeKind: String(rule.toNodeKind ?? "Battle"), minimumHops: Number(rule.minimumHops ?? 1)
      })) : []
    }
  };
}

export function normalizeDialogue(value: unknown, idFactory: IdFactory = createKey): DialogueRecord {
  const source = value as Record<string, any>;
  const workspaceMeta = source._meowEditWorkspace ?? {};
  const sequenceSource = source.sequence ?? source;
  const nodes = Array.isArray(sequenceSource.nodes) ? sequenceSource.nodes : [];
  return {
    key: String(workspaceMeta.key ?? idFactory("dialogue-import")),
    sequenceIdAuto: workspaceMeta.sequenceIdAuto === true,
    ...(source.hidden !== undefined ? { hidden: source.hidden === true } : {}),
    sequence: {
      schemaVersion: 1 as const,
      sequenceId: String(sequenceSource.sequenceId ?? "imported-dialogue"),
      startNodeId: String(sequenceSource.startNodeId ?? nodes[0]?.id ?? ""),
      pauseMode: sequenceSource.pauseMode === "continue" ? "continue" as const : "pause" as const,
      defaultCharactersPerSecond: Number(sequenceSource.defaultCharactersPerSecond ?? 34),
      nodes: nodes.map((rawNode: Record<string, any>, nodeIndex: number) => {
        const actions = Array.isArray(rawNode.actions) ? rawNode.actions as Array<Record<string, any>> : [];
        const defaultContinue = actions.find((action) => action.meowEdit?.defaultContinue === true)
          ?? (actions.length === 1 && String(actions[0].label ?? "Continue").trim() === "Continue" && !actions[0].decision && !actions[0].meowEdit?.decision
            && String(actions[0].targetNodeId ?? "") === String(nodes[nodeIndex + 1]?.id ?? "") ? actions[0] : undefined);
        return {
          id: String(rawNode.id ?? "node"),
          headline: text(rawNode.headline),
          ...(workspaceMeta.nodeNames?.[String(rawNode.id)] ? { editorLabel: String(workspaceMeta.nodeNames[String(rawNode.id)]) } : {}),
          ...(workspaceMeta.nodePositions?.[String(rawNode.id)] && typeof workspaceMeta.nodePositions[String(rawNode.id)] === "object"
            ? { editorPosition: { x: Number(workspaceMeta.nodePositions[String(rawNode.id)].x ?? 0), y: Number(workspaceMeta.nodePositions[String(rawNode.id)].y ?? 0), reverse: workspaceMeta.nodePositions[String(rawNode.id)].reverse === true } }
            : {}),
          textSpeed: typeof rawNode.textSpeed === "number" ? "default" as const : String(rawNode.textSpeed ?? "default"),
          ...(typeof rawNode.textSpeed === "number" ? { originalTextSpeed: rawNode.textSpeed } : {}),
          speakers: Array.isArray(rawNode.speakers) ? rawNode.speakers.map((speaker: Record<string, any>, index: number) => ({
            id: String(speaker.id ?? "speaker-" + (index + 1)),
            unitId: refId(speaker.unitId),
            displayName: text(speaker.displayName),
            side: speaker.side === "right" ? "right" as const : "left" as const,
            mood: String(speaker.mood ?? "Normal"),
            ...(speaker.defaultSpeed ? { defaultSpeed: speaker.defaultSpeed } : {}),
            ...(speaker.defaultFace ? { defaultFace: String(speaker.defaultFace) } : {}),
            ...(speaker.defaultIdleAnim ? { defaultIdleAnim: String(speaker.defaultIdleAnim) } : {}),
            ...(speaker.defaultAnimSpeed ? { defaultAnimSpeed: Number(speaker.defaultAnimSpeed) } : {}),
            ...(speaker.defaultVoiceEvent ? { defaultVoiceEvent: String(speaker.defaultVoiceEvent) } : {}),
            ...(speaker.defaultVoicePitch ? { defaultVoicePitch: Number(speaker.defaultVoicePitch) } : {})
          })) : [],
          segments: Array.isArray(rawNode.segments) ? rawNode.segments.map((segment: Record<string, any>) => ({
            speakerIds: Array.isArray(segment.speakerIds) ? segment.speakerIds.map(String) : [],
            text: text(segment.text),
            ...(segment.speed ? { speed: segment.speed } : {}),
            ...(segment.face ? { face: String(segment.face) } : {}),
            ...(segment.anim ? { anim: String(segment.anim) } : {}),
            ...(segment.idleAnim ? { idleAnim: String(segment.idleAnim) } : {}),
            ...(segment.animLoop !== undefined ? { animLoop: segment.animLoop === true } : {}),
            ...(segment.animSpeed ? { animSpeed: Number(segment.animSpeed) } : {}),
            ...(segment.voiceEvent ? { voiceEvent: String(segment.voiceEvent) } : {}),
            ...(segment.voicePitch ? { voicePitch: Number(segment.voicePitch) } : {}),
            ...(segment.vfx ? { vfx: String(segment.vfx) } : {}),
            ...(segment.vfxLoop !== undefined ? { vfxLoop: segment.vfxLoop === true } : {})
          })) : [],
          ...(defaultContinue
            ? { continueLabel: String(defaultContinue.label ?? "Continue"), continueTargetNodeId: String(defaultContinue.targetNodeId ?? "") }
            : rawNode.continueLabel ? { continueLabel: String(rawNode.continueLabel) } : {}),
          actions: actions.filter((action) => action !== defaultContinue).map((action, index) => {
            const decision = action.meowEdit?.decision ?? action.decision;
            return {
              label: String(action.label ?? "Continue"),
              targetNodeId: String(action.targetNodeId ?? ""),
              ...(decision ? { decision: { id: String(decision.id ?? ""), label: text(decision.label), outcomeId: String(decision.outcomeId ?? ""), outcomeLabel: text(decision.outcomeLabel, String(action.label ?? "Choice " + (index + 1))) } } : {})
            };
          })
        };
      })
    }
  };
}

export function normalizeMission(value: unknown, idFactory: IdFactory = createKey): MissionRecord {
  const source = value as Record<string, any>;
  const meta = source._meowEditWorkspace ?? {};
  const raw = source.mission ?? source;
  return {
    key: String(meta.key ?? idFactory("mission-import")),
      id: String(raw.id ?? "imported-mission"), idAuto: meta.idAuto === true,
    name: text(raw.name, String(raw.id ?? "Imported mission")),
    description: text(raw.description),
    boardPreviewUnitId: refId(raw.boardPreviewUnitId),
    questIds: refList(raw.questIds),
    events: Array.isArray(raw.events) ? raw.events
      .filter((event: unknown) => !!event && typeof event === "object" && !Array.isArray(event))
      .map((event: Record<string, any>) => ({
        ...event,
        id: String(event.id ?? idFactory("mission-event-import")),
        trigger: String(event.trigger ?? "mission-start") as MissionRecord["events"][number]["trigger"],
        ...(event.floorNumber !== undefined && event.floorNumber !== null ? { floorNumber: Number(event.floorNumber) } : {}),
        ...(event.nodeId !== undefined && event.nodeId !== null && event.nodeId !== "" ? { nodeId: String(event.nodeId) } : {}),
        actions: Array.isArray(event.actions) ? event.actions
          .filter((action: unknown) => !!action && typeof action === "object" && !Array.isArray(action))
          .map((action: Record<string, unknown>) => ({ ...action, kind: String(action.kind ?? "") })) : []
      })) : [],
    floors: Array.isArray(raw.floors) ? raw.floors.map((floor: Record<string, any>, index: number) => ({
      id: String(floor.id ?? idFactory("floor-import")), number: Number(floor.number ?? index + 1),
      mode: floor.mode === "random" || floor.mode === "mixed" ? floor.mode : "authored",
      randomSettings: {
        nodeCount: Number(floor.randomSettings?.nodeCount ?? 12),
        questNodeCount: Number(floor.randomSettings?.questNodeCount ?? 2),
        shopNodeCount: Number(floor.randomSettings?.shopNodeCount ?? 3)
      },
      questPoolMode: floor.questPoolMode === "custom" ? "custom" : "mission",
      questPoolIds: refList(floor.questPoolIds),
      shopPoolMode: floor.shopPoolMode === "custom" ? "custom" : "mission",
      shopPoolKinds: Array.isArray(floor.shopPoolKinds) ? floor.shopPoolKinds.filter((kind: string) => ["Unit", "Blessing", "Research", "SpellUnlock"].includes(kind)) : [],
      shopLevel: Number(floor.shopLevel ?? Math.min(Number(floor.number ?? index + 1), 4)),
      nodes: Array.isArray(floor.nodes) ? floor.nodes.map((node: Record<string, any>, nodeIndex: number) => ({
        id: String(node.id ?? idFactory("node-import")), label: text(node.label, "Node " + (nodeIndex + 1)),
        kind: String(node.kind ?? "Battle") as MissionRecord["floors"][number]["nodes"][number]["kind"],
        x: Number(node.x ?? 0), y: Number(node.y ?? 0),
        armyId: refId(node.armyId), questId: refId(node.questId), enemyFactionId: refId(node.enemyFactionId),
        rewardKind: String(node.rewardKind ?? "Sardines") as MissionRecord["floors"][number]["nodes"][number]["rewardKind"],
        rewardAmount: Number(node.rewardAmount ?? 10), rewardContentId: refId(node.rewardContentId),
        shopOfferMode: node.shopOfferMode === "exact" ? "exact" : "generated",
        shopOffers: Array.isArray(node.shopOffers) ? node.shopOffers.map((offer: Record<string, any>) => ({
          kind: ["Unit", "Blessing", "Research", "SpellUnlock"].includes(String(offer.kind)) ? offer.kind : "Unit",
          contentId: String(offer.contentId ?? ""), price: Number(offer.price ?? 0)
        })) : []
      })) : [],
      routes: Array.isArray(floor.routes) ? floor.routes.map((route: Record<string, any>) => ({
        id: String(route.id ?? idFactory("route-import")), fromNodeId: String(route.fromNodeId ?? ""),
        toNodeId: String(route.toNodeId ?? ""), oneWay: route.oneWay === true,
        ...(Array.isArray(route.points) && route.points.length ? {
          points: route.points
            .map((point: Record<string, any>) => ({ x: Number(point?.x), y: Number(point?.y) }))
            .filter((point: { x: number; y: number }) => Number.isInteger(point.x) && Number.isInteger(point.y))
        } : {})
      })) : []
    })) : [],
    settings: {
      startingLives: Number(raw.settings?.startingLives ?? 3), startingSardines: Number(raw.settings?.startingSardines ?? 10),
      startingNodeCount: Number(raw.settings?.startingNodeCount ?? 12),
      playerFactionId: refId(raw.settings?.playerFactionId),
      factionSelectionEnabled: raw.settings?.factionSelectionEnabled !== false,
      battleShopEnabled: raw.settings?.battleShopEnabled !== false,
      sardinePayoutEnabled: raw.settings?.sardinePayoutEnabled !== false,
      sardinePayoutBase: Number(raw.settings?.sardinePayoutBase ?? 10),
      sardinePayoutPerFloor: Number(raw.settings?.sardinePayoutPerFloor ?? 1),
      shopPoolKinds: Array.isArray(raw.settings?.shopPoolKinds) ? raw.settings.shopPoolKinds.filter((kind: string) => ["Unit", "Blessing", "Research", "SpellUnlock"].includes(kind)) : ["Unit", "Blessing", "Research", "SpellUnlock"],
      questNodeCountPerRandomFloor: Number(raw.settings?.questNodeCountPerRandomFloor ?? 2),
      shopNodeCountPerRandomFloor: Number(raw.settings?.shopNodeCountPerRandomFloor ?? 3),
      nodeGrowthPerFloor: Number(raw.settings?.nodeGrowthPerFloor ?? 2),
      continueWithGeneratedFloors: raw.settings?.continueWithGeneratedFloors === true,
      blessingsEnabled: raw.settings?.blessingsEnabled !== false,
      restoreArmyAfterLoss: raw.settings?.restoreArmyAfterLoss !== false
    }
  };
}
