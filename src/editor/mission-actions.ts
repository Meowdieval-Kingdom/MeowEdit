import type { EditorContext } from "./editor-context";
import { CONDITIONS } from "../content/registries";
import { createMissionFloor, createNodeMissionEvent, missingSecondChanceActions, removeMissionFloor, removeMissionNode } from "./mission-domain";
import type { AdventureNodeKind, MissionFloorMode, MissionRecord } from "./model";

export function onMissionAction(ctx: EditorContext, button: HTMLButtonElement, action: string | undefined): boolean {
  switch (action) {
    case "mission-show-issues": {
      const target = ctx.root.querySelector<HTMLElement>("#mission-validation");
      if (!target) return true;
      target.scrollIntoView?.({ behavior: "smooth", block: "start" });
      target.classList.add("issue-focus-flash");
      window.setTimeout(() => target.classList.remove("issue-focus-flash"), 2000);
      return true;
    }
    case "mission-add-floor": ctx.addMissionFloor(); return true;
    case "mission-add-event": ctx.addMissionEvent(); return true;
    case "mission-open-event": ctx.openMissionEventDialog(button.dataset.eventId ?? ""); return true;
    case "mission-add-node-event": {
      const mission = ctx.currentMission();
      const floor = ctx.currentMissionFloor(mission);
      const node = floor?.nodes.find(item => item.id === ctx.selectedMissionNodeId);
      if (!mission || !floor || !node) return true;
      const event = createNodeMissionEvent(
        ctx.uniqueId("event-" + (mission.events.length + 1), mission.events.map(item => item.id), "mission-event"),
        node.kind, floor.number, node.id);
      mission.events.push(event);
      ctx.selectedMissionEventId = event.id;
      ctx.saveWorkspace();
      ctx.render();
      ctx.openMissionEventDialog(event.id);
      return true;
    }
    case "mission-edit-events": {
      const mission = ctx.currentMission();
      if (!mission?.events.length) return true;
      ctx.selectedMissionEventId = null;
      if (ctx.editorMode === "guided") ctx.activeEditorStep = Math.max(0, ctx.activeEditorStep - 1);
      ctx.render(); return true;
    }
    case "mission-select-event": {
      const event = ctx.currentMission()?.events.find(item => item.id === button.dataset.eventId);
      if (!event) return true;
      ctx.selectedMissionEventId = event.id;
      ctx.render(); return true;
    }
    case "mission-events-back": ctx.selectedMissionEventId = null; ctx.render(); return true;
    case "mission-remove-event": {
      const mission = ctx.currentMission();
      const index = mission?.events.findIndex(item => item.id === button.dataset.eventId) ?? -1;
      if (!mission || index < 0) return true;
      mission.events.splice(index, 1);
      if (ctx.selectedMissionEventId === button.dataset.eventId) ctx.selectedMissionEventId = null;
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-add-event-action": {
      const event = ctx.currentMission()?.events.find(item => item.id === (button.dataset.eventId ?? ctx.selectedMissionEventId));
      if (!event || event.actions.some(item => item.kind === "replace-player-army")) return true;
      event.actions.push({ kind: "replace-player-army", armyId: "" });
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-add-event-action-kind": {
      const event = ctx.currentMission()?.events.find(item => item.id === (button.dataset.eventId ?? ctx.selectedMissionEventId));
      const kind = button.dataset.kind ?? "";
      if (!event || !["dialogue", "grant-blessings", "restart-battle"].includes(kind)) return true;
      if (kind === "dialogue")
        event.actions.push({ kind, sequence: ctx.workspace.dialogues[0]?.sequence.sequenceId ?? "", timing: "in-battle" });
      else if (kind === "grant-blessings")
        event.actions.push({ kind, ids: "" });
      else
        event.actions.push({ kind });
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-add-second-chance": {
      const mission = ctx.currentMission();
      const event = mission?.events.find(item => item.id === (button.dataset.eventId ?? ctx.selectedMissionEventId));
      if (!mission || !event || event.actions.some(item => item.kind === "replace-player-army")) return true;
      const dialogue = mission.questIds.length
        ? ctx.workspace.dialogues.find(record => mission.questIds.includes(record.sequence.sequenceId))
        : undefined;
      const sequence = dialogue?.sequence.sequenceId ?? ctx.workspace.dialogues[0]?.sequence.sequenceId ?? "";
      for (const action of missingSecondChanceActions(sequence, new Set(event.actions.map(item => item.kind))))
        event.actions.push(action);
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-remove-event-action": {
      const event = ctx.currentMission()?.events.find(item => item.id === (button.dataset.eventId ?? ctx.selectedMissionEventId));
      const index = Number(button.dataset.index);
      const editable = ["replace-player-army", "dialogue", "grant-blessings", "restart-battle"];
      if (!event || !Number.isInteger(index) || index < 0 || index >= event.actions.length
        || !editable.includes(event.actions[index].kind)) return true;
      event.actions.splice(index, 1);
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-add-event-condition": {
      const event = ctx.currentMission()?.events.find(item => item.id === (button.dataset.eventId ?? ctx.selectedMissionEventId));
      if (!event) return true;
      event.conditions ??= [];
      event.conditions.push({ key: CONDITIONS[0]?.kind ?? "", value: null });
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-remove-event-condition": {
      const event = ctx.currentMission()?.events.find(item => item.id === (button.dataset.eventId ?? ctx.selectedMissionEventId));
      const index = Number(button.dataset.index);
      if (!event || !event.conditions || !Number.isInteger(index) || index < 0 || index >= event.conditions.length) return true;
      event.conditions.splice(index, 1);
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-remove-floor": {
      const mission = ctx.currentMission();
      const floor = ctx.currentMissionFloor(mission);
      if (!mission || !floor || mission.floors.length <= 1) return true;
      if (!window.confirm("Remove Floor " + floor.number + " and all its nodes and routes?")) return true;
      removeMissionFloor(mission, floor.id);
      ctx.selectedMissionFloorId = mission.floors[0]?.id ?? null;
      ctx.selectedMissionNodeId = mission.floors[0]?.nodes[0]?.id ?? null;
      ctx.missionInteractionMode = "select"; ctx.missionAddMenuOpen = false; ctx.pendingMissionPlugFromId = null; ctx.selectedMissionRouteId = null;
      ctx.saveWorkspace(); ctx.render(); ctx.showToast("Floor removed."); return true;
    }
    case "mission-select-floor": {
      const floor = ctx.currentMission()?.floors.find(item => item.id === button.dataset.floorId);
      if (!floor) return true;
      ctx.selectedMissionFloorId = floor.id;
      ctx.selectedMissionNodeId = floor.nodes[0]?.id ?? null;
      ctx.missionInteractionMode = "select"; ctx.missionAddMenuOpen = false; ctx.pendingMissionPlugFromId = null; ctx.selectedMissionRouteId = null;
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-set-floor-mode": {
      const floor = ctx.currentMissionFloor();
      const mode = button.dataset.mode as MissionFloorMode;
      if (!floor || !["authored", "random", "mixed"].includes(mode)) return true;
      if (mode !== "random" && floor.mode === "random" && floor.nodes.length === 0) {
        const replacement = createMissionFloor(floor.number, mode);
        floor.nodes = replacement.nodes; floor.routes = replacement.routes;
      }
      floor.mode = mode; ctx.missionInteractionMode = "select"; ctx.missionAddMenuOpen = false; ctx.pendingMissionPlugFromId = null; ctx.selectedMissionRouteId = null;
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-toggle-floor-pool-mode": {
      const mission = ctx.currentMission();
      const floor = ctx.currentMissionFloor(mission);
      if (!mission || !floor) return true;
      if (floor.questPoolMode === "custom") {
        floor.questPoolMode = "mission";
        floor.questPoolIds = [];
      } else {
        floor.questPoolMode = "custom";
        floor.questPoolIds = [...mission.questIds];
      }
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-toggle-floor-quest": {
      const mission = ctx.currentMission();
      const floor = ctx.currentMissionFloor(mission);
      const questId = button.dataset.questId ?? "";
      if (!mission || !floor || !questId || !mission.questIds.includes(questId)) return true;
      floor.questPoolIds = floor.questPoolIds.includes(questId)
        ? floor.questPoolIds.filter(id => id !== questId)
        : [...floor.questPoolIds, questId];
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-toggle-shop-pool": {
      const mission = ctx.currentMission();
      const floor = ctx.currentMissionFloor(mission);
      const kind = button.dataset.kind as MissionRecord["settings"]["shopPoolKinds"][number];
      if (!mission || !["Unit", "Blessing", "Research", "SpellUnlock"].includes(kind)) return true;
      const pools = button.dataset.scope === "floor" && floor ? floor.shopPoolKinds : mission.settings.shopPoolKinds;
      const next = pools.includes(kind) ? pools.filter(item => item !== kind) : [...pools, kind];
      if (button.dataset.scope === "floor" && floor) floor.shopPoolKinds = next;
      else mission.settings.shopPoolKinds = next;
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-toggle-floor-shop-mode": {
      const mission = ctx.currentMission();
      const floor = ctx.currentMissionFloor(mission);
      if (!mission || !floor) return true;
      if (floor.shopPoolMode === "custom") {
        floor.shopPoolMode = "mission";
        floor.shopPoolKinds = [];
      } else {
        floor.shopPoolMode = "custom";
        floor.shopPoolKinds = [...mission.settings.shopPoolKinds];
      }
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-toggle-battle-shop-pool": {
      const node = ctx.currentMissionFloor()?.nodes.find(item => item.id === ctx.selectedMissionNodeId);
      const kind = button.dataset.kind as MissionRecord["settings"]["shopPoolKinds"][number];
      if (!node || node.kind !== "Battle" || !["Unit", "Blessing", "Research", "SpellUnlock"].includes(kind)) return true;
      const pools = node.shopPoolKinds ?? [];
      node.shopPoolKinds = pools.includes(kind) ? pools.filter(item => item !== kind) : [...pools, kind];
      node.shopPoolMode = "custom";
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-add-shop-pool": {
      ctx.workspace.shopPools = [...(ctx.workspace.shopPools ?? []), { id: "", name: "New pool", kinds: [] }];
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-remove-shop-pool": {
      const index = Number(button.dataset.index);
      if (!Number.isInteger(index) || index < 0) return true;
      ctx.workspace.shopPools = (ctx.workspace.shopPools ?? []).filter((_, poolIndex) => poolIndex !== index);
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-toggle-defined-shop-pool": {
      const index = Number(button.dataset.index);
      const pool = ctx.workspace.shopPools?.[index];
      const kind = button.dataset.kind as MissionRecord["settings"]["shopPoolKinds"][number];
      if (!pool || !["Unit", "Blessing", "Research", "SpellUnlock"].includes(kind)) return true;
      pool.kinds = pool.kinds.includes(kind) ? pool.kinds.filter(item => item !== kind) : [...pool.kinds, kind];
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-add-shop-offer": {
      const nodeId = button.dataset.nodeId ?? ctx.selectedMissionNodeId;
      const node = ctx.currentMissionFloor()?.nodes.find(item => item.id === nodeId);
      if (!node || (node.kind !== "Shop" && node.kind !== "Battle") || node.shopOffers.length >= 3) return true;
      node.shopOffers.push({ kind: "Unit", contentId: "", price: 0 });
      node.shopOfferMode = "exact";
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-remove-shop-offer": {
      const node = ctx.currentMissionFloor()?.nodes.find(item => item.id === ctx.selectedMissionNodeId);
      const index = Number(button.dataset.index);
      if (!node || (node.kind !== "Shop" && node.kind !== "Battle") || !Number.isInteger(index) || index < 0 || index >= node.shopOffers.length) return true;
      node.shopOffers.splice(index, 1);
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-node-tool": {
      const kind = button.dataset.kind as AdventureNodeKind;
      if (!["Start", "Battle", "Reward", "Boss", "Quest", "Shop", "End"].includes(kind)) return true;
      if (ctx.missionInteractionMode === "add" && ctx.missionNodeKindDraft === kind) {
        ctx.missionInteractionMode = "select";
      } else {
        ctx.missionNodeKindDraft = kind;
        ctx.missionInteractionMode = "add";
      }
      ctx.missionAddMenuOpen = false;
      ctx.pendingMissionPlugFromId = null;
      ctx.selectedMissionRouteId = null;
      ctx.render(); return true;
    }
    case "mission-toggle-add-menu":
      ctx.missionAddMenuOpen = !ctx.missionAddMenuOpen;
      ctx.missionInteractionMode = "select";
      ctx.render(); return true;
    case "mission-select-mode":
      ctx.missionInteractionMode = "select";
      ctx.missionAddMenuOpen = false;
      ctx.pendingMissionPlugFromId = null;
      ctx.render(); return true;
    case "mission-toggle-route-direction": {
      const floor = ctx.currentMissionFloor();
      const route = floor?.routes.find(item => item.id === button.dataset.routeId);
      if (!route) return true;
      route.oneWay = !route.oneWay;
      ctx.selectedMissionRouteId = route.id;
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-cell": ctx.handleMissionCell(Number(button.dataset.x), Number(button.dataset.y)); return true;
    case "mission-node": ctx.selectMissionNode(button.dataset.nodeId ?? ""); return true;
    case "mission-remove-node": {
      const floor = ctx.currentMissionFloor();
      if (!floor || !ctx.selectedMissionNodeId) return true;
      removeMissionNode(floor, ctx.selectedMissionNodeId);
      ctx.selectedMissionNodeId = floor.nodes[0]?.id ?? null; ctx.missionInteractionMode = "select";
      if (ctx.editorMode === "guided") ctx.activeEditorStep = 1;
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-back-to-map":
      ctx.activeEditorStep = 1;
      ctx.missionInteractionMode = "select";
      ctx.missionAddMenuOpen = false;
      ctx.pendingMissionPlugFromId = null;
      ctx.render();
      return true;
    case "mission-remove-route": {
      const floor = ctx.currentMissionFloor();
      if (!floor) return true;
      floor.routes = floor.routes.filter(route => route.id !== button.dataset.routeId);
      ctx.selectedMissionRouteId = null;
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "mission-toggle-quest": {
      const mission = ctx.currentMission();
      const questId = button.dataset.questId ?? "";
      if (!mission || !questId) return true;
      if (mission.questIds.includes(questId)) {
        mission.questIds = mission.questIds.filter(id => id !== questId);
        for (const floor of mission.floors) {
          floor.questPoolIds = floor.questPoolIds.filter(id => id !== questId);
          for (const node of floor.nodes) if (node.questId === questId) node.questId = "";
        }
      } else mission.questIds.push(questId);
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    
    default: return false;
  }
}
