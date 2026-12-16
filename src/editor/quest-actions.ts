import type { EditorContext } from "./editor-context";
import { createKey, type QuestRecord } from "./model";
import { getBridgeFetch, getBridgeUserId } from "../bridge-context";
import type { ContentSetDocument } from "../content/types";
import { normalizeQuest } from "./import-normalizers";

export function onQuestAction(ctx: EditorContext, button: HTMLButtonElement, action: string | undefined): boolean {
  switch (action) {case "new-quest": ctx.addQuest(); return true;
    case "create-mission-node-quest": {
      const context = ctx.missionRelatedContext("quest-node");
      if (context) ctx.addQuest(context);
      return true;
    }
    case "open-mission-node-quest": {
      const quest = ctx.workspace.quests.find(item => item.definition.id === button.dataset.questId);
      const context = ctx.missionRelatedContext("quest-node");
      if (quest && context) ctx.openRelatedRecord("quest", quest.key, context);
      return true;
    }
    case "open-mission-pool-quest": {
      const quest = ctx.workspace.quests.find(item => item.definition.id === button.dataset.questId);
      const context = ctx.missionRelatedContext("quest-pool");
      if (quest && context) ctx.openRelatedRecord("quest", quest.key, context);
      return true;
    }
    case "create-mission-pool-quest": {
      const context = ctx.missionRelatedContext("quest-pool", true);
      if (context) ctx.addQuest(context);
      return true;
    }
    case "create-quest-battle-army": {
      const context = ctx.questRelatedContext("army", button.dataset.targetId ?? "");
      if (context) ctx.addArmy(context);
      return true;
    }
    case "open-quest-battle-army": {
      const army = ctx.workspace.armies.find(item => item.id === button.dataset.armyId);
      const context = ctx.questRelatedContext("army", button.dataset.targetId ?? "");
      if (army && context) ctx.openRelatedRecord("army", army.key, context);
      return true;
    }
    case "create-quest-dialogue": {
      const slot = button.dataset.slot as keyof QuestRecord["extension"]["dialogueLinks"];
      if (["offer", "active", "completion", "failure"].includes(slot)) {
        const context = ctx.questDialogueContext(slot);
        if (context) ctx.addDialogue(context);
      }
      return true;
    }
    case "open-quest-dialogue": {
      const dialogue = ctx.workspace.dialogues.find(item => item.sequence.sequenceId === button.dataset.dialogueId);
      const slot = button.dataset.slot as keyof QuestRecord["extension"]["dialogueLinks"];
      if (dialogue && ["offer", "active", "completion", "failure"].includes(slot)) {
        const context = ctx.questDialogueContext(slot);
        if (context) ctx.openRelatedRecord("dialogue", dialogue.key, context);
      }
      return true;
    }
    case "import-set-quest": {
      const mission = ctx.currentMission();
      const setId = button.dataset.setId ?? "";
      const questId = button.dataset.questId ?? "";
      if (!mission || !questId) return true;
      if (ctx.workspace.quests.some(quest => quest.definition.id === questId)) {
        if (!mission.questIds.includes(questId)) mission.questIds.push(questId);
        ctx.saveWorkspace(); ctx.render(); return true;
      }
      let records: Record<string, { draft?: ContentSetDocument }> = {};
      try { records = JSON.parse(localStorage.getItem("meowedit.v2.sets." + (getBridgeUserId() ?? "local")) ?? "{}"); } catch { /* no library */ }
      let quest = records[setId]?.draft?.quests.find(item => item.id === questId);
      if (!quest) {
        void (async () => {
          try {
            const fetchFn = getBridgeFetch();
            if (!fetchFn) return;
            const response = await fetchFn("/v1/editor/mission-sets/" + encodeURIComponent(setId));
            const loaded = await response.json() as { draft?: ContentSetDocument };
            const fetched = loaded.draft?.quests.find(item => item.id === questId);
            if (!fetched) { ctx.showToast("That quest is no longer available.", "warning"); return; }
            ctx.workspace.quests.push(normalizeQuest(fetched, createKey));
            mission.questIds.push(questId);
            ctx.saveWorkspace(); ctx.render();
            ctx.showToast("Quest added from " + setId + ".");
          } catch { ctx.showToast("That quest is no longer available.", "warning"); }
        })();
        return true;
      }
      ctx.workspace.quests.push(normalizeQuest(quest, createKey));
      mission.questIds.push(questId);
      ctx.saveWorkspace(); ctx.render();
      ctx.showToast("Quest added from " + setId + ".");
      return true;
    }
    
    default: return false;
  }
}
