import { escapeHtml } from "./fields";
import type { Workspace } from "./model";

export const CONTEXT_ICONS: Record<string, string> = {
  set: "◆", missions: "🪶", quests: "!", dialogues: "💬", armies: "⚔"
};

const foldedContextGroups = new Set<string>();
let contextFoldedLoaded = false;
let lastContextActiveKey = "";
const CONTEXT_FOLDED_STORAGE_KEY = "meowedit.context-folded.v1";

function loadContextFoldedGroups(): void {
  if (contextFoldedLoaded) return;
  contextFoldedLoaded = true;
  try {
    const raw = localStorage.getItem(CONTEXT_FOLDED_STORAGE_KEY);
    if (raw) for (const id of JSON.parse(raw) as string[]) foldedContextGroups.add(id);
  } catch { /* storage unavailable (private mode / tests) */ }
}

export function setContextGroupFolded(id: string, folded: boolean): void {
  loadContextFoldedGroups();
  if (folded) foldedContextGroups.add(id);
  else foldedContextGroups.delete(id);
  try { localStorage.setItem(CONTEXT_FOLDED_STORAGE_KEY, JSON.stringify([...foldedContextGroups])); } catch { /* ignore */ }
}

export function renderContextSidebar(workspace: Workspace, openKeys: string[] = [], activeKey = ""): string {
  loadContextFoldedGroups();
  const open = new Set(openKeys);
  const effectiveActiveKey = activeKey || workspace.selectedKey || "";
  const groupMembers = new Map<string, Set<string>>();
  const leaf = (section: string, key: string, label: string, depth: number) =>
    '<button type="button" class="context-item context-depth-' + depth + (key === effectiveActiveKey ? " is-active" : "") +
    '" data-action="editor-switch-tab" data-section="' + escapeHtml(section) + '" data-key="' + escapeHtml(key) + '"' +
    (key === effectiveActiveKey ? ' aria-current="true"' : "") + '>' +
    '<span class="context-icon">' + CONTEXT_ICONS[section] + "</span>" + escapeHtml(label) + "</button>";
  const group = (id: string, label: string, icon: string, children: string, childKeys: string[], depth: number, key = "", section = "") => {
    const members = new Set<string>();
    for (const child of childKeys) {
      if (groupMembers.has(child)) for (const member of groupMembers.get(child)!) members.add(member);
      else members.add(child);
    }
    groupMembers.set(id, members);
    const hasActive = !!effectiveActiveKey && (members.has(effectiveActiveKey) || key === effectiveActiveKey);
    const hasOpenTab = (!!key && open.has(key)) || childKeys.some(item => open.has(item)) || [...members].some(member => open.has(member));
    // A newly activated record unfolds its ancestor branch; a manual fold of the
    // active record's own group is preserved until the active record changes.
    if (effectiveActiveKey && effectiveActiveKey !== lastContextActiveKey && members.has(effectiveActiveKey))
      foldedContextGroups.delete(id);
    const expanded = !!(children && !foldedContextGroups.has(id) && (hasActive || hasOpenTab));
    return '<div class="context-group context-depth-' + depth + '">' +
      '<button type="button" class="context-toggle' + (expanded ? " is-open" : "") +
      (key && key === effectiveActiveKey ? " is-active" : "") + (hasActive ? " has-active" : "") +
      '" data-action="context-toggle" data-group="' + escapeHtml(id) + '"' +
      (key ? ' data-key="' + escapeHtml(key) + '" data-section="' + escapeHtml(section) + '"' : "") + ' aria-expanded="' + expanded + '">' +
      '<span class="context-caret">' + (expanded ? "▾" : "▸") + '</span><span class="context-icon">' + icon + "</span>" +
      escapeHtml(label) + "</button>" +
      '<div class="context-children" data-context-group="' + escapeHtml(id) + '"' + (expanded ? "" : " hidden") + ">" + children + "</div></div>";
  };

  const dialoguesForQuest = (quest: typeof workspace.quests[number]) => {
    const keys = new Set<string>();
    Object.values(quest.extension.dialogueLinks ?? {}).flat().forEach(ref => {
      const id = typeof ref === "string" ? ref : (ref as { id?: string })?.id;
      const dialogue = workspace.dialogues.find(item => item.sequence.sequenceId === id || item.key === id);
      if (dialogue) keys.add(dialogue.key);
    });
    return [...keys];
  };
  const armiesForQuest = (quest: typeof workspace.quests[number]) => {
    const keys = new Set<string>();
    for (const target of quest.extension.battleTargets ?? []) {
      const rawId = (target as { armyId?: unknown }).armyId;
      const id = typeof rawId === "string" ? rawId : (rawId as { id?: string } | undefined)?.id;
      const army = id ? workspace.armies.find(item => item.id === id || item.key === id) : undefined;
      if (army) keys.add(army.key);
    }
    return [...keys];
  };
  const dialoguesForMission = (mission: typeof workspace.missions[number]) => {
    const keys = new Set<string>();
    for (const event of mission.events ?? []) for (const action of event.actions ?? []) {
      if ((action as { kind?: string }).kind !== "dialogue") continue;
      const raw = (action as { sequence?: unknown }).sequence
        ?? (action as { parameters?: Array<{ key: string; value: unknown }> }).parameters?.find(parameter => parameter.key === "sequence")?.value;
      const id = typeof raw === "string" ? raw : (raw as { id?: string } | undefined)?.id;
      const dialogue = id ? workspace.dialogues.find(item => item.sequence.sequenceId === id || item.key === id) : undefined;
      if (dialogue) keys.add(dialogue.key);
    }
    return [...keys];
  };
  const questGroup = (quest: typeof workspace.quests[number], depth: number) => {
    const dialogueKeys = dialoguesForQuest(quest);
    const armyKeys = armiesForQuest(quest);
    const children = dialogueKeys.map(key => {
      const dialogue = workspace.dialogues.find(item => item.key === key)!;
      return leaf("dialogues", key, dialogue.sequence.sequenceId || key, depth + 1);
    }).join("") + armyKeys.map(key => {
      const army = workspace.armies.find(item => item.key === key)!;
      return leaf("armies", key, army.name || army.id, depth + 1);
    }).join("");
    return group("quest:" + quest.key, quest.definition.title || quest.definition.id, CONTEXT_ICONS.quests,
      children, [...dialogueKeys, ...armyKeys], depth, quest.key, "quests");
  };

  // Anything already placed under a mission/quest/army branch is not repeated in "Other content".
  const contextualQuests = new Set(
    workspace.missions.flatMap(mission => [
      ...mission.questIds,
      ...mission.floors.flatMap(floor => floor.nodes.map(node => node.questId).filter(Boolean) as string[])
    ].flatMap(id => {
      const quest = workspace.quests.find(item => item.definition.id === id);
      return quest ? [quest.key] : [];
    })));
  const contextualDialogues = new Set([
    ...workspace.quests.flatMap(dialoguesForQuest),
    ...workspace.missions.flatMap(dialoguesForMission)
  ]);
  const contextualArmies = new Set<string>([
    ...workspace.missions.flatMap(mission => [
      ...mission.floors.flatMap(floor => floor.nodes.map(node => node.armyId).filter(Boolean)),
      ...mission.events.flatMap(event => event.actions.map(action => String(action.armyId ?? ""))).filter(Boolean)
    ].flatMap(id => {
      const army = workspace.armies.find(item => item.id === id || item.key === id);
      return army ? [army.key] : [];
    })),
    ...workspace.quests.flatMap(armiesForQuest)
  ]);

  const missionItems = workspace.missions.map(mission => {
    const missionQuestIds = [...new Set([
      ...mission.questIds,
      ...mission.floors.flatMap(floor => floor.nodes.map(node => node.questId).filter(Boolean) as string[])
    ])];
    const questGroups = missionQuestIds.flatMap(id => {
      const quest = workspace.quests.find(item => item.definition.id === id);
      return quest ? [questGroup(quest, 2)] : [];
    });
    const questDialogueKeys = new Set(missionQuestIds.flatMap(id => {
      const quest = workspace.quests.find(item => item.definition.id === id);
      return quest ? dialoguesForQuest(quest) : [];
    }));
    const missionDialogueKeys = dialoguesForMission(mission).filter(key => !questDialogueKeys.has(key));
    const dialogueLinks = missionDialogueKeys.map(key => {
      const dialogue = workspace.dialogues.find(item => item.key === key)!;
      return leaf("dialogues", key, dialogue.sequence.sequenceId || key, 2);
    }).join("");
    const questArmyKeys = new Set(missionQuestIds.flatMap(id => {
      const quest = workspace.quests.find(item => item.definition.id === id);
      return quest ? armiesForQuest(quest) : [];
    }));
    const missionArmyIds = [
      ...mission.floors.flatMap(floor => floor.nodes.map(node => node.armyId).filter(Boolean)),
      ...mission.events.flatMap(event => event.actions.map(action => String(action.armyId ?? ""))).filter(Boolean)
    ];
    const armyLinks = workspace.armies
      .filter(army => !questArmyKeys.has(army.key) && missionArmyIds.some(id => army.id === id || army.key === id))
      .map(army => leaf("armies", army.key, army.name || army.id, 2));
    const childKeys = [
      ...missionQuestIds.flatMap(id => {
        const quest = workspace.quests.find(item => item.definition.id === id);
        return quest ? ["quest:" + quest.key, quest.key] : [];
      }),
      ...missionDialogueKeys,
      ...workspace.armies.filter(army => missionArmyIds.some(id => army.id === id || army.key === id)).map(army => army.key)
    ];
    return group("mission:" + mission.key, mission.name || mission.id, CONTEXT_ICONS.missions,
      questGroups.join("") + dialogueLinks + armyLinks.join(""), childKeys, 1, mission.key, "missions");
  }).join("");

  const standaloneQuests = workspace.quests.filter(quest => !contextualQuests.has(quest.key));
  const looseDialogues = workspace.dialogues.filter(dialogue => !contextualDialogues.has(dialogue.key));
  const looseArmies = workspace.armies.filter(army => !contextualArmies.has(army.key));
  const others = standaloneQuests.map(quest => questGroup(quest, 1)).join("") +
    looseDialogues.map(dialogue => leaf("dialogues", dialogue.key, dialogue.sequence.sequenceId || dialogue.key, 1)).join("") +
    looseArmies.map(army => leaf("armies", army.key, army.name || army.id, 1)).join("");
  const otherKeys = [
    ...standaloneQuests.flatMap(quest => ["quest:" + quest.key, quest.key]),
    ...looseDialogues.map(dialogue => dialogue.key),
    ...looseArmies.map(army => army.key)
  ];
  lastContextActiveKey = effectiveActiveKey;
  return '<aside class="context-sidebar"><div class="context-heading"><strong>Set context</strong>' +
    '<button type="button" class="icon-button" data-action="toggle-context" aria-label="Collapse context">×</button></div>' +
    '<div class="context-list">' +
    group("missions", "Missions", CONTEXT_ICONS.missions, missionItems,
      workspace.missions.flatMap(mission => ["mission:" + mission.key, mission.key]), 0) +
    group("other", "Other content", CONTEXT_ICONS.set, others, otherKeys, 0) +
    "</div></aside>";
}
