import type { EditorContext } from "./editor-context";
import { armyPlacementAtCell } from "./army-domain";

export const dragState: {
  armyDragDraft: { placementId: string; startX: number; startY: number; pointerId: number; dragging: boolean } | null;
  suppressClick: boolean;
} = { armyDragDraft: null, suppressClick: false };

let linkedContextKey: string | null = null;
let linkedMapKey: string | null = null;
let missionPlugDownX = 0;
let missionPlugDownY = 0;

export function resetLinkedContext(): void {
  linkedContextKey = null;
  linkedMapKey = null;
}

export function resetPointerDrag(): void {
  dragState.armyDragDraft = null;
  dragState.suppressClick = false;
}

function updateMissionPlugDraft(ctx: EditorContext, clientX: number, clientY: number): void {
  if (!ctx.pendingMissionPlugFromId) return;
  const canvas = ctx.root.querySelector<HTMLElement>("[data-mission-canvas]");
  const line = ctx.root.querySelector<SVGLineElement>(".mission-route-draft");
  const source = Array.from(ctx.root.querySelectorAll<HTMLElement>('[data-mission-port="output"]'))
    .find(port => port.dataset.nodeId === ctx.pendingMissionPlugFromId);
  if (!canvas || !line || !source) return;
  const canvasRect = canvas.getBoundingClientRect();
  const sourceRect = source.getBoundingClientRect();
  line.removeAttribute("hidden");
  line.setAttribute("x1", String(sourceRect.left + sourceRect.width / 2 - canvasRect.left));
  line.setAttribute("y1", String(sourceRect.top + sourceRect.height / 2 - canvasRect.top));
  line.setAttribute("x2", String(clientX - canvasRect.left));
  line.setAttribute("y2", String(clientY - canvasRect.top));
}

function clearMissionPlugDraft(ctx: EditorContext): void {
  ctx.root.querySelector<SVGLineElement>(".mission-route-draft")?.setAttribute("hidden", "");
  ctx.root.querySelector<HTMLElement>(".mission-node.is-route-source")?.classList.remove("is-route-source");
}

function armyCellAtPoint(rootEl: HTMLElement, clientX: number, clientY: number): { x: number; y: number } | undefined {
  const cells = rootEl.querySelectorAll<HTMLButtonElement>("[data-army-cell]");
  if (!cells) return undefined;
  for (const cell of cells) {
    const rect = cell.getBoundingClientRect();
    if (clientX >= rect.left && clientX <= rect.right && clientY >= rect.top && clientY <= rect.bottom) {
      return { x: Number(cell.dataset.x), y: Number(cell.dataset.y) };
    }
  }
  return undefined;
}

export function installPointerInteractions(getCtx: () => EditorContext, rootEl: HTMLElement): void {
  rootEl.addEventListener("pointerdown", event => {
    const ctx = getCtx();
    const target = event.target;
    if (!(target instanceof Element)) return;
    const armyPlacement = target.closest<HTMLElement>("[data-army-placement]");
    if (armyPlacement && event.button === 0 && armyPlacement.dataset.placementId) {
      dragState.armyDragDraft = { placementId: armyPlacement.dataset.placementId, startX: event.clientX, startY: event.clientY, pointerId: event.pointerId, dragging: false };
    }
    const port = target.closest<HTMLElement>('[data-mission-port="output"]');
    if (!port || ctx.missionInteractionMode === "add") return;
    ctx.pendingMissionPlugFromId = port.dataset.nodeId ?? null;
    if (!ctx.pendingMissionPlugFromId) return;
    missionPlugDownX = event.clientX;
    missionPlugDownY = event.clientY;
    port.closest<HTMLElement>("[data-mission-node]")?.classList.add("is-route-source");
    event.preventDefault();
    updateMissionPlugDraft(ctx, event.clientX, event.clientY);
  });

  function setLinkedContext(ctx: EditorContext, key: string | null): void {
    if (linkedContextKey === key) return;
    if (linkedContextKey)
      ctx.root.querySelectorAll('.context-sidebar [data-key="' + linkedContextKey + '"]').forEach(element => element.classList.remove("is-linked"));
    linkedContextKey = key;
    if (!key) return;
    ctx.root.querySelectorAll('.context-sidebar [data-key="' + key + '"]').forEach(element => {
      element.classList.add("is-linked");
      element.scrollIntoView({ block: "nearest" });
    });
  }

  rootEl.addEventListener("mouseover", event => {
    const ctx = getCtx();
    const target = event.target;
    if (!(target instanceof Element)) return;
    const nodeElement = target.closest<HTMLElement>("[data-mission-node]");
    if (nodeElement) {
      setLinkedMapNodes(ctx, null);
      const node = ctx.currentMission()?.floors.flatMap(floor => floor.nodes).find(item => item.id === nodeElement.dataset.nodeId);
      if (!node) return;
      let key: string | null = null;
      if (node.kind === "Quest" && node.questId)
        key = ctx.workspace.quests.find(item => item.definition.id === node.questId)?.key ?? null;
      else if ((node.kind === "Battle" || node.kind === "Boss") && node.armyId)
        key = ctx.workspace.armies.find(item => item.id === node.armyId || item.key === node.armyId)?.key ?? null;
      setLinkedContext(ctx, key);
      return;
    }
    const contextEntry = target.closest<HTMLElement>(".context-sidebar [data-key]");
    if (contextEntry) {
      setLinkedContext(ctx, null);
      setLinkedMapNodes(ctx, contextEntry.dataset.key ?? null);
      return;
    }
    setLinkedContext(ctx, null);
    setLinkedMapNodes(ctx, null);
  });

  function setLinkedMapNodes(ctx: EditorContext, key: string | null): void {
    if (linkedMapKey === key) return;
    ctx.root.querySelectorAll("[data-mission-node].is-linked").forEach(element => element.classList.remove("is-linked"));
    linkedMapKey = key;
    if (!key) return;
    const mission = ctx.currentMission();
    if (!mission) return;
    const quest = ctx.workspace.quests.find(item => item.key === key);
    const army = ctx.workspace.armies.find(item => item.key === key);
    if (!quest && !army) return;
    const nodeIds = new Set<string>();
    for (const floor of mission.floors) for (const node of floor.nodes) {
      if (quest && node.kind === "Quest" && node.questId === quest.definition.id) nodeIds.add(node.id);
      if (army && (node.kind === "Battle" || node.kind === "Boss") && node.armyId && (army.id === node.armyId || army.key === node.armyId)) nodeIds.add(node.id);
    }
    ctx.root.querySelectorAll<HTMLElement>("[data-mission-node]").forEach(element => {
      if (element.dataset.nodeId && nodeIds.has(element.dataset.nodeId)) element.classList.add("is-linked");
    });
  }

  rootEl.addEventListener("mouseout", event => {
    const ctx = getCtx();
    const target = event.target;
    if (!(target instanceof Element)) return;
    const related = event.relatedTarget;
    const nodeElement = target.closest<HTMLElement>("[data-mission-node]");
    if (nodeElement && !(related instanceof Element && nodeElement.contains(related)))
      setLinkedContext(ctx, null);
    const contextEntry = target.closest<HTMLElement>(".context-sidebar [data-key]");
    if (contextEntry && !(related instanceof Element && contextEntry.contains(related)))
      setLinkedMapNodes(ctx, null);
  });

  rootEl.addEventListener("pointermove", event => {
    const ctx = getCtx();
    if (dragState.armyDragDraft && dragState.armyDragDraft.pointerId === event.pointerId) {
      if (!dragState.armyDragDraft.dragging && Math.hypot(event.clientX - dragState.armyDragDraft.startX, event.clientY - dragState.armyDragDraft.startY) > 6) {
        dragState.armyDragDraft.dragging = true;
        ctx.root.querySelector("[data-army-grid]")?.classList.add("is-army-dragging");
      }
      if (dragState.armyDragDraft.dragging) {
        ctx.root.querySelectorAll(".army-grid-cell.is-drop-target").forEach(cell => cell.classList.remove("is-drop-target"));
        ctx.root.querySelectorAll(".army-grid-placement.is-swap-target").forEach(placement => placement.classList.remove("is-swap-target"));
        const cell = armyCellAtPoint(ctx.root, event.clientX, event.clientY);
        if (cell) {
          const army = ctx.currentArmy();
          const occupant = army ? armyPlacementAtCell(ctx.armyCatalog, army, cell.x, cell.y, dragState.armyDragDraft.placementId) : undefined;
          if (occupant) {
            Array.from(ctx.root.querySelectorAll<HTMLElement>("[data-army-placement]")).find(placement => placement.dataset.placementId === occupant.id)?.classList.add("is-swap-target");
          } else {
            ctx.root.querySelector<HTMLElement>('[data-army-cell][data-x="' + cell.x + '"][data-y="' + cell.y + '"]')?.classList.add("is-drop-target");
          }
        }
      }
    }
    if (ctx.pendingMissionPlugFromId) {
      // Only a real drag (not a plain click on the plug) drops any route selection.
      if (Math.hypot(event.clientX - missionPlugDownX, event.clientY - missionPlugDownY) > 6) ctx.selectedMissionRouteId = null;
      updateMissionPlugDraft(ctx, event.clientX, event.clientY);
    }
  });

  document.addEventListener("pointerup", event => {
    const ctx = getCtx();
    const armyDraft = dragState.armyDragDraft;
    if (armyDraft && armyDraft.pointerId === event.pointerId) {
      dragState.armyDragDraft = null;
      ctx.root.querySelector("[data-army-grid]")?.classList.remove("is-army-dragging");
      ctx.root.querySelectorAll(".army-grid-cell.is-drop-target").forEach(cell => cell.classList.remove("is-drop-target"));
      ctx.root.querySelectorAll(".army-grid-placement.is-swap-target").forEach(placement => placement.classList.remove("is-swap-target"));
      if (armyDraft.dragging) {
        dragState.suppressClick = true;
        window.setTimeout(() => { dragState.suppressClick = false; }, 0);
        const cell = armyCellAtPoint(ctx.root, event.clientX, event.clientY);
        if (cell) ctx.moveArmyPlacementTo(armyDraft.placementId, cell.x, cell.y);
      }
    }
    const fromNodeId = ctx.pendingMissionPlugFromId;
    if (!fromNodeId) return;
    const target = event.target;
    const port = target instanceof Element ? target.closest<HTMLElement>('[data-mission-port="input"]') : null;
    const toNodeId = port?.dataset.nodeId ?? null;
    ctx.pendingMissionPlugFromId = null;
    clearMissionPlugDraft(ctx);
    if (!toNodeId) return;
    if (fromNodeId === toNodeId) {
      // A plain click on the plug (no drag) is a silent cancel, not an error.
      if (Math.hypot(event.clientX - missionPlugDownX, event.clientY - missionPlugDownY) > 6)
        ctx.showToast("Drop the plug on a different node.", "warning");
      return;
    }
    ctx.connectMissionPlugs(fromNodeId, toNodeId);
  });

  rootEl.addEventListener("keydown", event => {
    const ctx = getCtx();
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (event.key === "Escape" && (ctx.selectedMissionRouteId || ctx.pendingMissionPlugFromId)) {
      ctx.selectedMissionRouteId = null;
      ctx.pendingMissionPlugFromId = null;
      clearMissionPlugDraft(ctx);
      ctx.render();
      return;
    }
    if (!target.matches("[data-mission-route-id]") || !["Enter", " "].includes(event.key)) return;
    event.preventDefault();
    ctx.selectedMissionRouteId = target.getAttribute("data-mission-route-id");
    ctx.render();
  });

  rootEl.addEventListener("dragstart", event => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[data-mission-port]")) { event.preventDefault(); return; }
    const routePoint = target.closest<HTMLElement>("[data-route-point]");
    if (routePoint && event.dataTransfer) {
      event.dataTransfer.setData("text/plain", "route-point:" + (routePoint.dataset.routeId ?? "") + ":" + (routePoint.dataset.pointIndex ?? ""));
      event.dataTransfer.effectAllowed = "move";
      return;
    }
    const node = target.closest<HTMLElement>("[data-mission-node]");
    if (!node || !event.dataTransfer) return;
    event.dataTransfer.setData("text/plain", node.dataset.nodeId ?? "");
    event.dataTransfer.effectAllowed = "move";
  });

  rootEl.addEventListener("dragover", event => {
    const target = event.target;
    if (!(target instanceof Element) || !target.closest("[data-mission-canvas]")) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  });

  rootEl.addEventListener("drop", event => {
    const ctx = getCtx();
    const target = event.target;
    if (!(target instanceof Element)) return;
    const canvas = target.closest<HTMLElement>("[data-mission-canvas]");
    const nodeId = event.dataTransfer?.getData("text/plain");
    if (!canvas || !nodeId) return;
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    const snap = Number(canvas.dataset.snap ?? 120);
    const x = Math.round((event.clientX - rect.left - Number(canvas.dataset.offsetX ?? 0)) / snap);
    const y = Math.round((Number(canvas.dataset.offsetY ?? 0) - (event.clientY - rect.top)) / snap);
    if (nodeId.startsWith("route-point:")) {
      const [, routeId, pointIndex] = nodeId.split(":");
      ctx.moveRoutePoint(routeId ?? "", Number(pointIndex), x, y);
      return;
    }
    ctx.moveMissionNodeTo(nodeId, x, y);
  });
}
