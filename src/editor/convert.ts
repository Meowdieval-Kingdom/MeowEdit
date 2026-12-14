import { localized, namedRef } from "../content/factory";
import type {
  MissionEvent,
  ContentSetDocument,
  DialogueDecision,
  DialogueSpeedSetting,
  GameCapabilities
} from "../content/types";
import {
  emptyQuestExtension,
  type AdventureQuestDefinition,
  type ArmyRecord,
  type MissionRecord,
  type DialogueNode,
  type DialogueRecord,
  type QuestRecord,
  type ShopPoolDefinition,
  type Workspace
} from "./model";

/**
 * One-way conversion at the cloud boundary only. The editor itself uses native
 * editor records, so Drawflow positions, editor labels and placement IDs stay intact.
 */

const text = (value: { default?: string } | undefined): string => value?.default ?? "";
const ref = (value: { id?: string } | undefined): string => value?.id ?? "";
/** Optional mission references treat the legacy "none" sentinel as unset (backend/Unity accept omission). */
const refOrEmpty = (value: { id?: string } | undefined): string => {
  const id = ref(value);
  return id === "none" ? "" : id;
};

type LocaleMap = Record<string, Record<string, string>>;

/** Copies authored locale variants (e.g. draft `locales.de`) into the workspace sidecar. */
function collectLocales(target: LocaleMap, path: string, value: { locales?: Record<string, string> } | undefined): void {
  const entries = Object.entries(value?.locales ?? {}).filter(([, entry]) => typeof entry === "string" && entry.length > 0);
  if (entries.length) target[path] = Object.fromEntries(entries);
}

/** Rebuilds a localized draft value from the plain editor text plus preserved variants. */
function localizedWith(source: { locales?: LocaleMap } | undefined, path: string, plain: string): { default: string; locales: Record<string, string> } {
  return { default: plain, locales: { ...(source?.locales?.[path] ?? {}) } };
}

function decisionOf(decision: DialogueDecision | undefined): import("./model").DialogueDecision | undefined {
  if (!decision || !decision.id && !decision.outcomeId) return undefined;
  return {
    id: decision.id,
    label: text(decision.label),
    outcomeId: decision.outcomeId,
    outcomeLabel: text(decision.outcomeLabel)
  };
}

function fallbackDecision(id: string): DialogueDecision {
  return { id, label: localized(""), outcomeId: "", outcomeLabel: localized("") };
}

function speedToV1(value: number): string {
  return value >= 60 ? "fast" : value <= 20 ? "slow" : "default";
}

export function toContentSpeed(value: string, base: number): number {
  return value === "fast" ? base * 1.5 : value === "slow" ? base * 0.5 : base;
}

function speedFromDoc(value: DialogueSpeedSetting | undefined): DialogueSpeedSetting | undefined {
  if (!value) return undefined;
  return {
    ...(typeof value.preset === "string" ? { preset: value.preset } : {}),
    ...(typeof value.charactersPerSecond === "number" ? { charactersPerSecond: value.charactersPerSecond } : {}),
    ...(Array.isArray(value.cadence) ? { cadence: structuredClone(value.cadence) } : {})
  };
}

function speedToDoc(value: DialogueSpeedSetting | undefined): DialogueSpeedSetting | undefined {
  if (!value) return undefined;
  return {
    ...(typeof value.preset === "string" && value.preset ? { preset: value.preset } : {}),
    ...(typeof value.charactersPerSecond === "number" && value.charactersPerSecond > 0
      ? { charactersPerSecond: value.charactersPerSecond } : {}),
    ...(Array.isArray(value.cadence) ? { cadence: structuredClone(value.cadence) } : {})
  };
}

/** Converts the authoritative structured draft into the shape the editor screens render. */
export function draftToWorkspace(
  draft: ContentSetDocument,
  capabilities: GameCapabilities,
  selected?: { section: string; index: number }
): Workspace {
  const dialogues: DialogueRecord[] = draft.dialogues.map(doc => {
    const locales: LocaleMap = {};
    doc.nodes.forEach((node, nodeIndex) => {
      collectLocales(locales, `nodes.${nodeIndex}.headline`, node.headline);
      node.speakers.forEach((speaker, speakerIndex) =>
        collectLocales(locales, `nodes.${nodeIndex}.speakers.${speakerIndex}.displayName`, speaker.displayName));
      node.segments.forEach((segment, segmentIndex) =>
        collectLocales(locales, `nodes.${nodeIndex}.segments.${segmentIndex}.text`, segment.text));
      node.actions.forEach((action, actionIndex) => {
        collectLocales(locales, `nodes.${nodeIndex}.actions.${actionIndex}.label`, action.label);
        collectLocales(locales, `nodes.${nodeIndex}.actions.${actionIndex}.decision.label`, action.meowEdit?.decision?.label);
        collectLocales(locales, `nodes.${nodeIndex}.actions.${actionIndex}.decision.outcomeLabel`, action.meowEdit?.decision?.outcomeLabel);
      });
    });
    return {
      key: doc.sequenceId, sequenceIdAuto: false,
      hidden: doc.hidden,
      ...(Object.keys(locales).length ? { locales } : {}),
      sequence: {
        schemaVersion: 1,
        sequenceId: doc.sequenceId,
        startNodeId: doc.startNodeId,
        pauseMode: doc.pauseMode === "continue" ? "continue" : "pause",
        defaultCharactersPerSecond: doc.defaultCharactersPerSecond,
        nodes: doc.nodes.map(node => {
          const implicit = node.actions.length === 1 && node.actions[0].meowEdit?.defaultContinue === true;
          return {
            id: node.id,
            headline: text(node.headline),
            continueLabel: implicit ? text(node.actions[0].label) : undefined,
            continueTargetNodeId: implicit ? node.actions[0].targetNodeId : undefined,
            textSpeed: speedToV1(node.textSpeed),
            originalTextSpeed: node.textSpeed,
            speakers: node.speakers.map(speaker => ({
              id: speaker.id, unitId: ref(speaker.unitId), displayName: text(speaker.displayName),
              side: speaker.side === "right" ? "right" as const : "left" as const, mood: speaker.mood,
              ...(speedFromDoc(speaker.defaultSpeed) ? { defaultSpeed: speedFromDoc(speaker.defaultSpeed) } : {}),
              ...(speaker.defaultFace ? { defaultFace: speaker.defaultFace } : {}),
              ...(speaker.defaultIdleAnim ? { defaultIdleAnim: speaker.defaultIdleAnim } : {}),
              ...(speaker.defaultAnimSpeed ? { defaultAnimSpeed: speaker.defaultAnimSpeed } : {}),
              ...(speaker.defaultVoiceEvent ? { defaultVoiceEvent: speaker.defaultVoiceEvent } : {}),
              ...(speaker.defaultVoicePitch ? { defaultVoicePitch: speaker.defaultVoicePitch } : {})
            })),
            segments: node.segments.map(segment => ({
              speakerIds: [...segment.speakerIds], text: text(segment.text),
              ...(speedFromDoc(segment.speed) ? { speed: speedFromDoc(segment.speed) } : {}),
              ...(segment.face ? { face: segment.face } : {}),
              ...(segment.anim ? { anim: segment.anim } : {}),
              ...(segment.idleAnim ? { idleAnim: segment.idleAnim } : {}),
              ...(segment.animLoop !== undefined ? { animLoop: segment.animLoop } : {}),
              ...(segment.animSpeed ? { animSpeed: segment.animSpeed } : {}),
              ...(segment.voiceEvent ? { voiceEvent: segment.voiceEvent } : {}),
              ...(segment.vfx ? { vfx: segment.vfx } : {}),
              ...(segment.vfxLoop !== undefined ? { vfxLoop: segment.vfxLoop } : {}),
              ...(segment.voicePitch ? { voicePitch: segment.voicePitch } : {})
            })),
            actions: implicit ? [] : node.actions.map(action => {
              const decision = decisionOf(action.meowEdit?.decision);
              return {
                label: text(action.label), targetNodeId: action.targetNodeId,
                ...(decision ? { decision } : {})
              };
            })
          } satisfies DialogueNode;
        })
      }
    };
  });

  const quests: QuestRecord[] = draft.quests.map(doc => {
    const ext = doc.meowEdit ?? emptyQuestExtension();
    const definition: AdventureQuestDefinition = {
      id: doc.id, title: text(doc.title), description: text(doc.description),
      sourceKind: doc.sourceKind ?? "QuestGiver", sourceSlot: Number(doc.sourceSlot ?? -1),
      firstFloor: doc.firstFloor ?? 1, repeatEveryFloors: doc.repeatEveryFloors ?? 0,
      priority: doc.priority ?? 0, objectiveKind: doc.objectiveKind ?? capabilities.enums.objectiveKind[0] ?? "Fetch",
      targetNodeKind: doc.targetNodeKind ?? "", targetFloorOffset: doc.targetFloorOffset ?? 0,
      escortUnitId: ref(doc.escortUnitId), itemId: ref(doc.itemId),
      speakerUnitId: ref(doc.speakerUnitId), mapNarratorUnitId: doc.mapNarratorUnitId,
      speakerName: text(doc.speakerName),
      offerText: text(doc.offerText), activeText: text(doc.activeText),
      acceptLabel: text(doc.acceptLabel), declineLabel: text(doc.declineLabel),
      autoAccept: doc.autoAccept === true,
      rewardKind: doc.rewardKind ?? capabilities.enums.rewardKind[0] ?? "Sardines",
      rewardAmount: doc.rewardAmount ?? 0, rewardContentId: ref(doc.rewardContentId),
      ...(speedFromDoc(doc.speakerSpeed) ? { speakerSpeed: speedFromDoc(doc.speakerSpeed) } : {}),
      ...(doc.speakerFace ? { speakerFace: doc.speakerFace } : {}),
      ...(doc.speakerIdleAnim ? { speakerIdleAnim: doc.speakerIdleAnim } : {}),
      ...(doc.speakerAnimSpeed ? { speakerAnimSpeed: doc.speakerAnimSpeed } : {})
    };
    const locales: LocaleMap = {};
    collectLocales(locales, "definition.title", doc.title);
    collectLocales(locales, "definition.description", doc.description);
    collectLocales(locales, "definition.speakerName", doc.speakerName);
    collectLocales(locales, "definition.offerText", doc.offerText);
    collectLocales(locales, "definition.activeText", doc.activeText);
    collectLocales(locales, "definition.acceptLabel", doc.acceptLabel);
    collectLocales(locales, "definition.declineLabel", doc.declineLabel);
    collectLocales(locales, "extension.timer.counterLabel", ext.timer?.counterLabel);
    (ext.timer?.completionEffects ?? []).forEach((effect, i) =>
      collectLocales(locales, `extension.timer.completionEffects.${i}.label`, effect.label));
    (ext.completionEffects ?? []).forEach((effect, i) =>
      collectLocales(locales, `extension.completionEffects.${i}.label`, effect.label));
    (ext.fetchItems ?? []).forEach((item, i) =>
      collectLocales(locales, `extension.fetchItems.${i}.displayName`, item.displayName));
    (ext.battleTargets ?? []).forEach((target, i) =>
      collectLocales(locales, `extension.battleTargets.${i}.label`, target.label));
    return {
      key: doc.id, idAuto: false, definition,
      hidden: doc.hidden,
      ...(Object.keys(locales).length ? { locales } : {}),
      extraDialogueLinks: {
        offer: (ext.dialogueLinks?.offer ?? []).map(item => item.id).filter(Boolean),
        active: (ext.dialogueLinks?.active ?? []).map(item => item.id).filter(Boolean),
        completion: (ext.dialogueLinks?.completion ?? []).map(item => item.id).filter(Boolean),
        failure: (ext.dialogueLinks?.failure ?? []).map(item => item.id).filter(Boolean)
      },
      extension: {
        schemaVersion: 1,
        dialogueLinks: {
          offer: ref(ext.dialogueLinks?.offer?.[0]), active: ref(ext.dialogueLinks?.active?.[0]),
          completion: ref(ext.dialogueLinks?.completion?.[0]), failure: ref(ext.dialogueLinks?.failure?.[0])
        },
        logicKind: ext.logicKind === "timer-project" ? "timer-project" : "standard",
        timer: {
          decisionId: ref(ext.timer?.decisionId), payOutcomeId: ref(ext.timer?.payOutcomeId),
          waitOutcomeId: ref(ext.timer?.waitOutcomeId), counterId: ref(ext.timer?.counterId),
          counterTarget: ext.timer?.counterTarget ?? 3, counterLabel: text(ext.timer?.counterLabel),
          countEvent: ext.timer?.countEvent === "battle-won" ? "battle-won" : "any-battle-completed",
          paymentResource: "Sardines", paymentAmount: ext.timer?.paymentAmount ?? 0,
          paymentCompletesImmediately: ext.timer?.paymentCompletesImmediately === true,
          completionEffects: (ext.timer?.completionEffects ?? []).map(effect => ({
            kind: effect.kind as "play-event" | "unlock-path" | "unlock-shop-item",
            targetId: ref(effect.targetId), label: text(effect.label)
          }))
        },
        completionEffects: (ext.completionEffects ?? []).map(effect => ({
          kind: effect.kind as "play-event" | "unlock-path" | "unlock-shop-item",
          targetId: ref(effect.targetId), label: text(effect.label)
        })),
        fetchItems: (ext.fetchItems ?? []).map(item => ({
          id: item.id, displayName: text(item.displayName), count: item.count
        })),
        battleTargets: (ext.battleTargets ?? []).map(target => ({
          id: target.id, label: text(target.label), nodeKind: target.nodeKind,
          floorOffset: target.floorOffset, armyId: refOrEmpty(target.armyId)
        })),
        killCount: ext.killCount ? {
          targetKind: ext.killCount.targetKind as "unit" | "faction" | "building-faction",
          targetId: ref(ext.killCount.targetId), count: ext.killCount.count
        } : null,
        minimumNodeDistances: (ext.minimumNodeDistances ?? []).map(rule => ({
          id: rule.id, fromNodeKind: rule.fromNodeKind, toNodeKind: rule.toNodeKind,
          minimumHops: rule.minimumHops
        }))
      }
    };
  });

  const armies: ArmyRecord[] = draft.armies.map(doc => {
    const locales: LocaleMap = {};
    collectLocales(locales, "name", doc.name);
    return {
      key: doc.id, id: doc.id, idAuto: false, name: text(doc.name), previewFloor: 1,
      hidden: doc.hidden,
      ...(Object.keys(locales).length ? { locales } : {}),
      units: doc.units.map((unit, index) => ({
        id: `placement-${index}`, unitId: ref(unit.unitId),
        x: unit.x, y: unit.y, spellIds: unit.spellIds.map(item => item.id)
      })),
      spellIds: doc.spellIds.map(item => item.id),
      blessingIds: doc.blessingIds.map(item => item.id),
      cellBlessingPicks: (doc.CellBlessingPicks ?? []).map(pick => ({
        rootId: ref(pick.RootId), lane: Number(pick.Lane),
        cells: pick.Cells as Array<{ x: number; y: number }>, locked: pick.Locked,
        baneCells: pick.BaneCells as Array<{ x: number; y: number }>
      }))
    };
  });

  const missions: MissionRecord[] = draft.missions.map(doc => {
    const locales: LocaleMap = {};
    collectLocales(locales, "name", doc.name);
    collectLocales(locales, "description", doc.description);
    doc.floors.forEach((floor, floorIndex) => floor.nodes.forEach((node, nodeIndex) =>
      collectLocales(locales, `floors.${floorIndex}.nodes.${nodeIndex}.label`, node.label)));
    return {
    key: doc.id, id: doc.id, idAuto: false, name: text(doc.name), description: text(doc.description),
    hidden: doc.hidden,
    ...(Object.keys(locales).length ? { locales } : {}),
    boardPreviewUnitId: refOrEmpty(doc.boardPreviewUnitId),
    questIds: doc.questIds.map(item => item.id).filter(id => id && id !== "none"),
    floors: doc.floors.map(floor => ({
      id: floor.id, number: floor.number, mode: floor.mode as MissionRecord["floors"][number]["mode"],
      questPoolMode: floor.questPoolMode as "mission" | "custom", questPoolIds: floor.questPoolIds.map(item => item.id).filter(id => id && id !== "none"),
      shopPoolMode: floor.shopPoolMode as "mission" | "custom", shopPoolKinds: [...floor.shopPoolKinds] as MissionRecord["floors"][number]["shopPoolKinds"],
      shopLevel: floor.shopLevel, randomSettings: { ...floor.randomSettings },
      nodes: floor.nodes.map(node => ({
        id: node.id, label: text(node.label), kind: node.kind as MissionRecord["floors"][number]["nodes"][number]["kind"],
        x: node.x, y: node.y, armyId: refOrEmpty(node.armyId), questId: refOrEmpty(node.questId),
        enemyFactionId: refOrEmpty(node.enemyFactionId), rewardKind: node.rewardKind as MissionRecord["floors"][number]["nodes"][number]["rewardKind"],
        rewardAmount: node.rewardAmount, rewardContentId: refOrEmpty(node.rewardContentId),
        shopOfferMode: node.shopOfferMode === "exact" ? "exact" : "generated",
        shopOffers: node.shopOffers.map(offer => ({ kind: offer.kind as "Unit", contentId: ref(offer.contentId), price: offer.price })),
        ...(node.shopPoolId ? { shopPoolId: ref(node.shopPoolId) } : {}),
        ...(node.battleShopEnabled !== undefined ? { battleShopEnabled: node.battleShopEnabled } : {}),
        ...(node.shopPoolMode ? { shopPoolMode: node.shopPoolMode as "inherit" | "mission" | "custom" | "exact" } : {}),
        ...(node.shopPoolKinds ? { shopPoolKinds: [...node.shopPoolKinds] as MissionRecord["floors"][number]["nodes"][number]["shopPoolKinds"] } : {}),
        ...(node.shopLevel !== undefined ? { shopLevel: node.shopLevel } : {})
      })),
      routes: floor.routes.map(route => ({
        id: route.id, fromNodeId: route.fromNodeId, toNodeId: route.toNodeId, oneWay: route.oneWay,
        ...(route.points?.length ? { points: route.points.map(point => ({ x: point.x, y: point.y })) } : {})
      }))
    })),
    events: doc.events.map(event => ({
      id: event.id, trigger: event.trigger as MissionRecord["events"][number]["trigger"],
      ...(event.floorNumber !== undefined ? { floorNumber: event.floorNumber } : {}),
      ...(event.nodeId !== undefined ? { nodeId: event.nodeId } : {}),
      conditions: event.conditions?.map(condition => ({ ...condition })) ?? [],
      oneShot: event.oneShot,
      actions: event.actions.map(action => ({
        kind: action.kind,
        ...Object.fromEntries(action.parameters.map(parameter => {
          const key = parameter.key === "army" ? "armyId" : parameter.key;
          const value = parameter.value && typeof parameter.value === "object" && "id" in parameter.value
            ? String((parameter.value as { id: unknown }).id ?? "") : parameter.value;
          return [key, value];
        }))
      }))
    })),
    settings: {
      startingLives: doc.settings.startingLives, startingSardines: doc.settings.startingSardines,
      startingNodeCount: doc.settings.startingNodeCount, playerFactionId: refOrEmpty(doc.settings.playerFactionId),
      factionSelectionEnabled: doc.settings.factionSelectionEnabled, battleShopEnabled: doc.settings.battleShopEnabled,
      shopPoolKinds: [...doc.settings.shopPoolKinds] as MissionRecord["settings"]["shopPoolKinds"],
      questNodeCountPerRandomFloor: doc.settings.questNodeCountPerRandomFloor,
      shopNodeCountPerRandomFloor: doc.settings.shopNodeCountPerRandomFloor,
      nodeGrowthPerFloor: doc.settings.nodeGrowthPerFloor,
      continueWithGeneratedFloors: doc.settings.continueWithGeneratedFloors,
      sardinePayoutEnabled: doc.settings.sardinePayoutEnabled ?? true,
      sardinePayoutBase: doc.settings.sardinePayoutBase ?? 10,
      sardinePayoutPerFloor: doc.settings.sardinePayoutPerFloor ?? 1,
      blessingsEnabled: doc.settings.blessingsEnabled ?? true,
      restoreArmyAfterLoss: doc.settings.restoreArmyAfterLoss ?? true
    }
    };
  });

  const shopLocales: LocaleMap = {};
  for (const pool of draft.set.shopPools ?? []) collectLocales(shopLocales, `shopPools.${pool.id}.name`, pool.name);

  const sections: Array<{ section: string; key?: string; type: Workspace["selectedType"] }> = [
    { section: "dialogues", key: selected?.section === "dialogues" ? dialogues[selected.index]?.key : undefined, type: "dialogue" },
    { section: "quests", key: selected?.section === "quests" ? quests[selected.index]?.key : undefined, type: "quest" },
    { section: "armies", key: selected?.section === "armies" ? armies[selected.index]?.key : undefined, type: "army" },
    { section: "missions", key: selected?.section === "missions" ? missions[selected.index]?.key : undefined, type: "mission" }
  ];
  const chosen = sections.find(item => item.key);
  const first = dialogues[0] ?? quests[0] ?? armies[0] ?? missions[0];
  const firstType: Workspace["selectedType"] = dialogues.length ? "dialogue" : quests.length ? "quest"
    : armies.length ? "army" : missions.length ? "mission" : null;
  const type = chosen?.type ?? firstType;
  const key = chosen?.key ?? first?.key ?? null;
  const activeNodeId = type === "dialogue"
    ? dialogues.find(item => item.key === key)?.sequence.startNodeId ?? null : null;
  return {
    schemaVersion: 1, dialogues, quests, armies, missions,
    shopPools: (draft.set.shopPools ?? []).map(pool => ({
      id: pool.id, name: text(pool.name), kinds: [...pool.kinds] as ShopPoolDefinition["kinds"],
      ...(pool.exactOffers ? { exactOffers: pool.exactOffers.map(offer => ({ kind: offer.kind as "Unit", contentId: ref(offer.contentId), price: offer.price })) } : {})
    })),
    setHidden: draft.set.hidden ?? false,
    ...(Object.keys(shopLocales).length ? { locales: shopLocales } : {}),
    selectedType: type, selectedKey: key, activeNodeId
  };
}

/** Writes all editor screen edits back into the authoritative structured draft, preserving structured-only fields. */
export function workspaceToDraft(
  draft: ContentSetDocument,
  workspace: Workspace,
  capabilities: GameCapabilities
): void {
  const firstSpell = capabilities.ids.spells[0] ?? "spell";
  const firstBlessing = capabilities.ids.blessings[0] ?? "blessing";
  // Empty optional refs use the game's "none" sentinel instead of inventing an id.
  const refTo = (id: string, _fallback: string) => namedRef(id || "none");
  const optional = (id: string) => id ? namedRef(id) : undefined;
  // Mission node/settings refs are optional on the wire: omit unset refs instead of
  // emitting "none", which the backend reference/enum validators reject as a real id.
  const optionalRef = (id: string) => id && id !== "none" ? namedRef(id) : undefined;
  const shopPools = (workspace.shopPools ?? []).map(pool => ({
    schemaVersion: 2 as const,
    id: pool.id,
    name: localizedWith(workspace, `shopPools.${pool.id}.name`, pool.name),
    kinds: [...pool.kinds],
    ...(pool.exactOffers && pool.exactOffers.length
      ? { exactOffers: pool.exactOffers.map(offer => ({ kind: offer.kind, contentId: refTo(offer.contentId, "none"), price: offer.price })) }
      : {})
  }));
  (draft.set as { shopPools?: unknown }).shopPools = shopPools;
  (draft.set as { hidden?: boolean }).hidden = workspace.setHidden === true;
  draft.dialogues = workspace.dialogues.map(record => {
    const sequence = record.sequence;
    const nodes = sequence.nodes.map((node, nodeIndex) => {
      const implicit = !node.actions.length;
      const actions = (implicit
        ? [{ label: node.continueLabel?.trim() || "Continue", targetNodeId: node.continueTargetNodeId ?? "", decision: undefined }]
        : node.actions).map((action, actionIndex) => ({
        label: localizedWith(record, `nodes.${nodeIndex}.actions.${actionIndex}.label`, action.label), targetNodeId: action.targetNodeId,
        meowEdit: {
          decision: action.decision && action.decision.id
            ? {
              id: action.decision.id, label: localizedWith(record, `nodes.${nodeIndex}.actions.${actionIndex}.decision.label`, action.decision.label),
              outcomeId: action.decision.outcomeId, outcomeLabel: localizedWith(record, `nodes.${nodeIndex}.actions.${actionIndex}.decision.outcomeLabel`, action.decision.outcomeLabel)
            }
            : fallbackDecision(action.label || "continue"),
          defaultContinue: implicit
        }
      }));
      return {
        id: node.id, headline: localizedWith(record, `nodes.${nodeIndex}.headline`, node.headline),
        textSpeed: node.originalTextSpeed ?? toContentSpeed(String(node.textSpeed), sequence.defaultCharactersPerSecond),
        speakers: node.speakers.map((speaker, speakerIndex) => ({
          id: speaker.id, unitId: namedRef(speaker.unitId), displayName: localizedWith(record, `nodes.${nodeIndex}.speakers.${speakerIndex}.displayName`, speaker.displayName),
          side: speaker.side === "right" ? "right" : "left", mood: speaker.mood,
          ...(speedToDoc(speaker.defaultSpeed) ? { defaultSpeed: speedToDoc(speaker.defaultSpeed) } : {}),
          ...(speaker.defaultFace ? { defaultFace: speaker.defaultFace } : {}),
          ...(speaker.defaultIdleAnim ? { defaultIdleAnim: speaker.defaultIdleAnim } : {}),
          ...(speaker.defaultAnimSpeed ? { defaultAnimSpeed: speaker.defaultAnimSpeed } : {}),
          ...(speaker.defaultVoiceEvent ? { defaultVoiceEvent: speaker.defaultVoiceEvent } : {}),
          ...(speaker.defaultVoicePitch ? { defaultVoicePitch: speaker.defaultVoicePitch } : {})
        })),
        segments: node.segments.map((segment, segmentIndex) => ({
          speakerIds: [...segment.speakerIds], text: localizedWith(record, `nodes.${nodeIndex}.segments.${segmentIndex}.text`, segment.text),
          ...(speedToDoc(segment.speed) ? { speed: speedToDoc(segment.speed) } : {}),
          ...(segment.face ? { face: segment.face } : {}),
          ...(segment.anim ? { anim: segment.anim } : {}),
          ...(segment.idleAnim ? { idleAnim: segment.idleAnim } : {}),
          ...(segment.animLoop !== undefined ? { animLoop: segment.animLoop } : {}),
          ...(segment.animSpeed ? { animSpeed: segment.animSpeed } : {}),
          ...(segment.voiceEvent ? { voiceEvent: segment.voiceEvent } : {}),
          ...(segment.vfx ? { vfx: segment.vfx } : {}),
          ...(segment.vfxLoop !== undefined ? { vfxLoop: segment.vfxLoop } : {}),
          ...(segment.voicePitch ? { voicePitch: segment.voicePitch } : {})
        })),
        actions
      };
    });
    return {
      schemaVersion: 2, sequenceId: sequence.sequenceId, startNodeId: sequence.startNodeId,
      pauseMode: sequence.pauseMode, defaultCharactersPerSecond: sequence.defaultCharactersPerSecond, nodes,
      ...(record.hidden !== undefined ? { hidden: record.hidden } : {})
    } as ContentSetDocument["dialogues"][number] & Record<string, unknown> as ContentSetDocument["dialogues"][number];
  });

  draft.quests = workspace.quests.map(record => {
    const definition = record.definition;
    const ext = record.extension;
    const links = (slot: "offer" | "active" | "completion" | "failure", value: string) => {
      // extraDialogueLinks holds the draft's full slot list; its first entry was the
      // primary the editor loaded, so the current selection replaces it (keeping any
      // further preserved refs after it). Merging the old primary back in would make
      // the slot ambiguous (>1 id), which the game rejects.
      const ids = [...(value ? [value] : []), ...(record.extraDialogueLinks?.[slot] ?? []).slice(1)]
        .filter((id, index, all) => id && all.indexOf(id) === index);
      return ids.map(id => namedRef(id));
    };
    return {
      schemaVersion: 2, id: definition.id, title: localizedWith(record, "definition.title", definition.title),
      description: localizedWith(record, "definition.description", definition.description), sourceKind: definition.sourceKind,
      sourceSlot: String(definition.sourceSlot ?? -1), firstFloor: definition.firstFloor,
      repeatEveryFloors: definition.repeatEveryFloors, priority: definition.priority,
      objectiveKind: definition.objectiveKind, targetNodeKind: definition.targetNodeKind,
      targetFloorOffset: definition.targetFloorOffset,
      ...(optional(definition.escortUnitId) ? { escortUnitId: optional(definition.escortUnitId) } : {}),
      ...(optional(definition.itemId) ? { itemId: optional(definition.itemId) } : {}),
      ...(optional(definition.speakerUnitId) ? { speakerUnitId: optional(definition.speakerUnitId) } : {}),
      ...(definition.mapNarratorUnitId ? { mapNarratorUnitId: definition.mapNarratorUnitId } : {}),
      speakerName: localizedWith(record, "definition.speakerName", definition.speakerName), offerText: localizedWith(record, "definition.offerText", definition.offerText),
      activeText: localizedWith(record, "definition.activeText", definition.activeText), acceptLabel: localizedWith(record, "definition.acceptLabel", definition.acceptLabel),
      declineLabel: localizedWith(record, "definition.declineLabel", definition.declineLabel), autoAccept: definition.autoAccept,
      rewardKind: definition.rewardKind,
      rewardAmount: definition.rewardAmount,
      ...(optional(definition.rewardContentId) ? { rewardContentId: optional(definition.rewardContentId) } : {}),
      ...(record.hidden !== undefined ? { hidden: record.hidden } : {}),
      ...(speedToDoc(definition.speakerSpeed) ? { speakerSpeed: speedToDoc(definition.speakerSpeed) } : {}),
      ...(definition.speakerFace ? { speakerFace: definition.speakerFace } : {}),
      ...(definition.speakerIdleAnim ? { speakerIdleAnim: definition.speakerIdleAnim } : {}),
      ...(definition.speakerAnimSpeed ? { speakerAnimSpeed: definition.speakerAnimSpeed } : {}),
      meowEdit: {
        schemaVersion: 2,
        dialogueLinks: {
          offer: links("offer", ext.dialogueLinks.offer), active: links("active", ext.dialogueLinks.active),
          completion: links("completion", ext.dialogueLinks.completion), failure: links("failure", ext.dialogueLinks.failure)
        },
        logicKind: ext.logicKind,
        timer: {
          decisionId: refTo(ext.timer.decisionId, `decision-${definition.id}`),
          payOutcomeId: refTo(ext.timer.payOutcomeId, `outcome-pay-${definition.id}`),
          waitOutcomeId: refTo(ext.timer.waitOutcomeId, `outcome-wait-${definition.id}`),
          counterId: refTo(ext.timer.counterId, `counter-${definition.id}`),
          counterTarget: ext.timer.counterTarget, counterLabel: localizedWith(record, "extension.timer.counterLabel", ext.timer.counterLabel),
          countEvent: ext.timer.countEvent, paymentResource: "sardines",
          paymentAmount: ext.timer.paymentAmount, paymentCompletesImmediately: ext.timer.paymentCompletesImmediately,
          completionEffects: ext.timer.completionEffects.map((effect, effectIndex) => ({
            kind: effect.kind, targetId: refTo(effect.targetId, "none"), label: localizedWith(record, `extension.timer.completionEffects.${effectIndex}.label`, effect.label)
          }))
        },
        completionEffects: ext.completionEffects.map((effect, effectIndex) => ({
          kind: effect.kind, targetId: namedRef(effect.targetId), label: localizedWith(record, `extension.completionEffects.${effectIndex}.label`, effect.label)
        })),
        fetchItems: ext.fetchItems.map((item, itemIndex) => ({
          id: item.id, displayName: localizedWith(record, `extension.fetchItems.${itemIndex}.displayName`, item.displayName), count: item.count
        })),
        battleTargets: ext.battleTargets.map((target, targetIndex) => ({
          id: target.id, label: localizedWith(record, `extension.battleTargets.${targetIndex}.label`, target.label), nodeKind: target.nodeKind,
          floorOffset: target.floorOffset,
          ...(optionalRef(target.armyId) ? { armyId: optionalRef(target.armyId) } : {})
        })),
        killCount: ext.killCount ? {
          targetKind: ext.killCount.targetKind, targetId: refTo(ext.killCount.targetId, "none"), count: ext.killCount.count
        } : null,
        minimumNodeDistances: ext.minimumNodeDistances.map(rule => ({
          id: rule.id, fromNodeKind: rule.fromNodeKind, toNodeKind: rule.toNodeKind, minimumHops: rule.minimumHops
        }))
      }
    } as ContentSetDocument["quests"][number];
  });

  draft.armies = workspace.armies.map(record => {
    return {
      schemaVersion: 2, id: record.id, name: localizedWith(record, "name", record.name),
      units: record.units.map(unit => ({
        unitId: refTo(unit.unitId, "none"), x: unit.x, y: unit.y,
        spellIds: unit.spellIds.map(id => refTo(id, firstSpell))
      })),
      spellIds: record.spellIds.map(id => refTo(id, firstSpell)),
      blessingIds: record.blessingIds.map(id => refTo(id, firstBlessing)),
      CellBlessingPicks: (record.cellBlessingPicks ?? []).map(pick => ({
        RootId: refTo(pick.rootId, firstBlessing), Lane: String(pick.lane),
        Cells: pick.cells as object[], Locked: pick.locked, BaneCells: pick.baneCells as object[]
      })),
      ...(record.hidden !== undefined ? { hidden: record.hidden } : {})
    } as ContentSetDocument["armies"][number];
  });

  draft.missions = workspace.missions.map(record => {
    const events: MissionEvent[] = record.events.map(event => ({
      id: event.id, trigger: event.trigger,
      ...(event.floorNumber !== undefined ? { floorNumber: event.floorNumber } : {}),
      ...(event.nodeId !== undefined ? { nodeId: event.nodeId } : {}),
      conditions: (event.conditions ?? []).map(condition => ({
        key: condition.key, value: condition.value ?? null
      })),
      oneShot: (event.oneShot as MissionEvent["oneShot"]) ?? "per-run",
      actions: event.actions.map(action => ({
        kind: action.kind,
        parameters: Object.entries(action)
          .filter(([key]) => key !== "kind")
          .map(([key, value]) => key === "armyId"
            ? { key: "army", value: refTo(String(value ?? ""), "none") }
            : { key, value })
      }))
    }));
    return {
      schemaVersion: 2, id: record.id, name: localizedWith(record, "name", record.name), description: localizedWith(record, "description", record.description),
      boardPreviewUnitId: refTo(record.boardPreviewUnitId ?? "", "none"),
      questIds: record.questIds.filter(id => id && id !== "none").map(id => namedRef(id)),
      floors: record.floors.map((floor, floorIndex) => ({
        id: floor.id, number: floor.number, mode: floor.mode,
        questPoolMode: floor.questPoolMode, questPoolIds: floor.questPoolIds.filter(id => id && id !== "none").map(id => namedRef(id)),
        shopPoolMode: floor.shopPoolMode, shopPoolKinds: [...floor.shopPoolKinds], shopLevel: floor.shopLevel,
        randomSettings: { ...floor.randomSettings },
        nodes: floor.nodes.map((node, nodeIndex) => ({
          id: node.id, label: localizedWith(record, `floors.${floorIndex}.nodes.${nodeIndex}.label`, node.label), kind: node.kind, x: node.x, y: node.y,
          ...(optionalRef(node.armyId) ? { armyId: optionalRef(node.armyId) } : {}),
          ...(optionalRef(node.questId) ? { questId: optionalRef(node.questId) } : {}),
          ...(optionalRef(node.enemyFactionId) ? { enemyFactionId: optionalRef(node.enemyFactionId) } : {}),
          rewardKind: node.rewardKind,
          rewardAmount: node.rewardAmount,
          ...(optionalRef(node.rewardContentId) ? { rewardContentId: optionalRef(node.rewardContentId) } : {}),
          shopOfferMode: node.shopOfferMode,
          shopOffers: node.shopOffers.map(offer => ({
            kind: offer.kind, contentId: refTo(offer.contentId, "none"), price: offer.price
          })),
          ...(node.shopPoolId ? { shopPoolId: refTo(node.shopPoolId, "none") } : {}),
          ...(node.battleShopEnabled !== undefined ? { battleShopEnabled: node.battleShopEnabled } : {}),
          ...(node.shopPoolMode ? { shopPoolMode: node.shopPoolMode } : {}),
          ...(node.shopPoolKinds ? { shopPoolKinds: [...node.shopPoolKinds] } : {}),
          ...(node.shopLevel !== undefined ? { shopLevel: node.shopLevel } : {})
        })),
        routes: floor.routes.map(route => ({
          id: route.id, fromNodeId: route.fromNodeId, toNodeId: route.toNodeId, oneWay: route.oneWay,
          ...(route.points?.length ? { points: route.points.map(point => ({ x: point.x, y: point.y })) } : {})
        }))
      })),
      ...(record.hidden !== undefined ? { hidden: record.hidden } : {}),
      events,
      settings: {
        startingLives: record.settings.startingLives, startingSardines: record.settings.startingSardines,
        startingNodeCount: record.settings.startingNodeCount,
        ...(optionalRef(record.settings.playerFactionId) ? { playerFactionId: optionalRef(record.settings.playerFactionId) } : {}),
        factionSelectionEnabled: record.settings.factionSelectionEnabled,
        battleShopEnabled: record.settings.battleShopEnabled,
        shopPoolKinds: [...record.settings.shopPoolKinds],
        questNodeCountPerRandomFloor: record.settings.questNodeCountPerRandomFloor,
        shopNodeCountPerRandomFloor: record.settings.shopNodeCountPerRandomFloor,
        nodeGrowthPerFloor: record.settings.nodeGrowthPerFloor,
        continueWithGeneratedFloors: record.settings.continueWithGeneratedFloors,
        sardinePayoutEnabled: record.settings.sardinePayoutEnabled,
        sardinePayoutBase: record.settings.sardinePayoutBase,
        sardinePayoutPerFloor: record.settings.sardinePayoutPerFloor,
        blessingsEnabled: record.settings.blessingsEnabled,
        restoreArmyAfterLoss: record.settings.restoreArmyAfterLoss
      }
    } as ContentSetDocument["missions"][number];
  });
  // Keep missionOrder in lockstep with the authored mission list so a delete cannot
  // leave a dangling id that blocks publish.
  draft.set.missionOrder = workspace.missions.map(record => record.id);
}
