import type { EditorContext } from "./editor-context";
import { compactDialogueGraph } from "./dialogue-graph";

export function onDialogueAction(ctx: EditorContext, button: HTMLButtonElement, action: string | undefined): boolean {
  switch (action) {case "select-node":
      ctx.workspace.activeNodeId = button.dataset.nodeId ?? null;
      ctx.render();
      return true;
    case "select-editor-step":
      ctx.activeEditorStep = Math.max(0, Number(button.dataset.step ?? 0));
      if (ctx.currentMission()) ctx.selectedMissionEventId = null;
      ctx.render();
      return true;
    case "guided-add-node":
      ctx.activeEditorStep = 0;
      ctx.addNode();
      return true;
    case "dialogue-graph-zoom-in": ctx.activeDialogueGraph()?.zoom_in(); return true;
    case "dialogue-graph-zoom-out": ctx.activeDialogueGraph()?.zoom_out(); return true;
    case "dialogue-graph-zoom-reset": ctx.activeDialogueGraph()?.zoom_reset(); return true;
    case "dialogue-graph-arrange": {
      const dialogue = ctx.currentDialogue();
      if (!dialogue) return true;
      compactDialogueGraph(dialogue, ctx.root.querySelector<HTMLElement>("[data-dialogue-node-graph]")?.clientWidth ?? 0);
      ctx.saveWorkspace();
      ctx.render();
      return true;
    }
    case "add-node": ctx.addNode(); return true;
    case "preview-next-line": {
      ctx.workspace.previewLineIndex = (ctx.workspace.previewLineIndex ?? 0) + 1;
      ctx.render();
      return true;
    }
    case "preview-choice": {
      const target = button.dataset.target ?? "";
      if (target) {
        ctx.workspace.activeNodeId = target;
        ctx.workspace.previewLineIndex = 0;
        ctx.render();
      } else {
        ctx.showToast("End dialogue closes this conversation.");
      }
      return true;
    }
    case "preview-reset": {
      const record = ctx.currentDialogue();
      if (record) {
        ctx.workspace.activeNodeId = record.sequence.startNodeId;
        ctx.workspace.previewLineIndex = 0;
        ctx.render();
      }
      return true;
    }
    
    default: return false;
  }
}
