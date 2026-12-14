import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { UnitRoster } from "../src/editor/model";
import { includeArmyUnitsInRoster } from "../src/editor/roster";
import { escapeHtml, guidedStepForAdvancedSection, missionConfiguredSteps, renderApp, renderArmyAbilityPreview, renderArmyEntityPreview, renderDialoguePreview, renderLivePreview, renderValidationSummary, setGuidedStepListOpen } from "../src/editor/view";
import { armyFixture, catalog, dialogueFixture, rosterFixture, workspaceFixture } from "./fixtures";

function dom(html: string): HTMLElement {
  const element = document.createElement("div");
  element.innerHTML = html;
  return element;
}

describe("editor rendering", () => {
  it("escapes content before putting it into HTML", () => {
    expect(escapeHtml(`<script a="b">'&`)).toBe("&lt;script a=&quot;b&quot;&gt;&#39;&amp;");
  });

  it("renders replacement and selected-unit spell controls for the current field", () => {
    const workspace = workspaceFixture();
    workspace.armies[0].units[0].spellIds = ["fireball"];
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: "placement-1" });
    expect(html).toContain("Replace selected field");
    expect(html).toContain('data-action="replace-army-placement"');
    expect(html).toContain('id="army-unit-spell-picker"');
    expect(html).toContain("SPELLS FOR THIS UNIT");
    expect(html).toContain("Fireball");
    expect(html).toContain('aria-label="Jump to editor section"');
    expect(html).toContain('data-section="army-lineup"');
    expect(html).toContain('aria-label="Army ability type"');
    expect(html).toContain("Army abilities");
    expect(html).not.toContain('id="army-blessing-picker"');
    expect(html).not.toContain('id="army-curse-picker"');
  });

  it("keeps Army Guided tasks separate and previews unit, building, and ability data", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "army";
    workspace.selectedKey = workspace.armies[0].key;

    const name = dom(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" }));
    expect(name.textContent).toContain("Army name");
    expect(name.querySelector("#army-unit-picker")).toBeNull();
    expect(name.querySelector("[data-army-grid]")).toBeNull();

    const units = dom(renderApp(workspace, rosterFixture, catalog, [], { step: 1, mode: "guided" }));
    expect(units.textContent).toContain("Choose units");
    expect(units.querySelector("[data-army-grid]")).toBeNull();
    expect(units.querySelector('[aria-label="Catalog type"]')).not.toBeNull();
    expect(units.textContent).toContain("Units");
    expect(units.textContent).toContain("Buildings");
    expect(units.textContent).toContain("Health");
    expect(units.textContent).toContain("A sturdy test fighter.");
    expect(units.querySelector('img[src="./avatars/Peasants-Fighter-1.png"]')).not.toBeNull();
    expect(units.querySelector(".army-stats-portrait")).not.toBeNull();
    expect(units.querySelectorAll(".army-stats-card")).toHaveLength(1);

    const position = dom(renderApp(workspace, rosterFixture, catalog, [], { step: 2, mode: "guided", selectedArmyPlacementId: "placement-1" }));
    expect(position.querySelector("[data-army-grid]")).not.toBeNull();
    expect(position.querySelector("[data-army-placement]")?.getAttribute("aria-label")).toContain("Drag to move");
    expect(position.querySelector("[data-army-placement]")).not.toBeNull();
    expect(position.querySelector('img[src="./avatars/Peasants-Fighter-1.png"]')).not.toBeNull();
    expect(position.querySelectorAll(".army-stats-card")).toHaveLength(1);

    const advanced = dom(renderApp(workspace, rosterFixture, catalog, [], { step: 2, mode: "full", selectedArmyPlacementId: "placement-1" }));
    expect(advanced.querySelectorAll(".army-stats-card")).toHaveLength(1);

    const building = renderArmyEntityPreview(catalog, "Peasants/Chapel/1", 1, "buildings");
    expect(building).toContain("BUILDING · LEVEL 1");
    expect(building).toContain("2 × 1");
    expect(building).toContain("A sturdy chapel that anchors the line.");

    const effect = renderArmyAbilityPreview(catalog, "fireball", "spells");
    expect(effect).toContain("Deals fire damage to nearby enemies.");
    expect(effect).toContain("5 mana");
  });

  it("keeps browsing in the top bar and transfer actions out of it", () => {
    const root = dom(renderApp(workspaceFixture(), rosterFixture, catalog, [], { step: 0, mode: "full" }));
    const topbar = root.querySelector(".topbar")!;

    expect(root.querySelector(".sidebar")).toBeNull();
    expect(topbar.querySelector('[data-action="open-content-picker"]')).not.toBeNull();
    expect(root.querySelector("#import-file")).toBeNull();
    for (const action of ["open-import", "export-active", "export-package", "delete-active", "delete-item"])
      expect(topbar.querySelector('[data-action="' + action + '"]')).toBeNull();
    expect(root.querySelector(".content-picker-dialog")).not.toBeNull();
    expect(root.querySelector('[data-action="delete-item"]')).not.toBeNull();
  });

  it("shows ability previews, separates curses, and focuses selected cell targets", () => {
    const workspace = workspaceFixture();
    const army = workspace.armies[0];
    army.spellIds = ["fireball"];
    army.blessingIds = ["blessing"];
    workspace.selectedType = "army";
    workspace.selectedKey = army.key;

    const spells = renderApp(workspace, rosterFixture, catalog, [], { step: 3, mode: "guided" });
    expect(spells).toContain('class="army-context-muted"');
    expect(spells).toContain('title="Deals fire damage to nearby enemies.');
    expect(spells).toContain('id="army-spell-preview"');
    const blessings = renderApp(workspace, rosterFixture, catalog, [], { step: 4, mode: "guided" });
    expect(blessings).toContain('id="army-blessing-preview"');
    expect(blessings).toContain("Boosts armor for the battle.");

    army.blessingIds.push("picked-column", "cell-curse");
    const focusedBlessing = renderApp(workspace, rosterFixture, catalog, [], { step: 4, mode: "guided" });
    expect(focusedBlessing).toContain('data-action="configure-battlefield-effect"');
    expect(focusedBlessing).toContain('data-kind="blessings" data-filter="field"');
    expect(focusedBlessing).toContain("Field effects · 2");
    expect(focusedBlessing).toContain('class="army-chip-area">Choose a lane</small>');
    expect(focusedBlessing).toContain("FIELD · Choose a lane");
    const curses = renderApp(workspace, rosterFixture, catalog, [], { step: 5, mode: "guided" });
    expect(curses).toContain('id="army-curse-preview"');
    expect(curses).toContain("Cracked Front");
    expect(curses).toContain("Curse");
    expect(curses).toContain('data-kind="curses" data-filter="field"');
    expect(curses).toContain("Field effects · 1");
    expect(curses).toContain("FIELD · Back row · Bane: Front row");

    const cellFocus = renderApp(workspace, rosterFixture, catalog, [], { step: 4, mode: "guided", selectedArmyPlacementId: null, armyCatalogKind: "units", helpVisible: false, cellFocus: { abilityId: "picked-column", region: "boon" } });
    expect(cellFocus).toContain('role="dialog" aria-modal="true" aria-label="Configure battlefield fields"');
    expect(cellFocus).toContain("Enemy side →");
    expect(cellFocus).toContain('data-action="pick-cell-blessing-lane"');
    expect(cellFocus).toContain("Attack Speed +10%.");
  });

  it("renders empty-workspace actions and validation summaries", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = null;
    workspace.selectedKey = null;
    expect(renderApp(workspace, rosterFixture, catalog, []).toLowerCase()).toContain("what are you making?");
    expect(renderValidationSummary([{ level: "error", message: "Fix <field>" }])).toContain("Fix &lt;field&gt;");
  });

  it("keeps optional help out of the default view and exposes it in either editor mode", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "dialogue";
    workspace.selectedKey = workspace.dialogues[0].key;

    const guided = renderApp(workspace, rosterFixture, catalog, [], { step: 1, mode: "guided" });
    expect(guided).toContain('class="guided-intro help-copy"');
    expect(guided).toContain('data-action="toggle-help"');
    expect(guided).toContain('aria-pressed="false"');
    expect(guided).not.toContain("Draft saved");
    // Guided mode keeps the header toggle and now also shows the topbar toggle.
    expect(guided.match(/data-action="toggle-help"/g)).toHaveLength(2);

    const guidedHelp = renderApp(workspace, rosterFixture, catalog, [], { step: 1, mode: "guided", selectedArmyPlacementId: null, armyCatalogKind: "units", helpVisible: true });
    expect(guidedHelp).toContain('class="app-shell guided-shell help-visible"');
    expect(guidedHelp).toContain('aria-pressed="true"');
    expect(guidedHelp).toContain("Hide help");

    const advancedHelp = renderApp(workspace, rosterFixture, catalog, [], { step: 1, mode: "full", selectedArmyPlacementId: null, armyCatalogKind: "units", helpVisible: true });
    expect(advancedHelp).toContain('class="app-shell help-visible"');
    expect(advancedHelp).toContain('class="help-copy"');

    const missionWorkspace = workspaceFixture();
    missionWorkspace.selectedType = "mission";
    missionWorkspace.selectedKey = missionWorkspace.missions[0].key;
    const missionStart = renderApp(missionWorkspace, rosterFixture, catalog, [], { step: 0, mode: "guided" });
    expect(missionStart).toContain('id="mission-step-title">Name</h1>');
    expect(missionStart).toContain('data-action="toggle-step-list"');
    expect(missionStart).toContain('data-action="editor-next"');
    expect(missionStart).not.toContain("Randomizer settings only");

    const armyWorkspace = workspaceFixture();
    armyWorkspace.selectedType = "army";
    armyWorkspace.selectedKey = armyWorkspace.armies[0].key;
    expect(renderApp(armyWorkspace, rosterFixture, catalog, [], { step: 0, mode: "full" })).toContain('class="army-data-note help-copy"');
  });

  it("keeps the full mission editor compact and surfaces node events in context", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const mission = workspace.missions[0];
    mission.questIds = ["test-quest"];
    mission.events = [{ id: "event-1", trigger: "node-cleared", floorNumber: 1, nodeId: "battle-a-1", actions: [] }];
    const view = { selectedFloorId: mission.floors[0].id, selectedNodeId: "battle-a-1", interactionMode: "select" as const, nodeKind: "Battle" as const, addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: null };
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, missionViewState: view });
    expect(html).not.toContain("Available quests");
    expect(html).toContain("Mission events · 1");
    expect(html).toContain("Events on this node · 1");
    expect(html).toContain('data-action="mission-open-event"');
    expect(html).toContain('data-action="mission-add-node-event"');
    expect(html).toContain('id="mission-event-dialog"');
  });

  it("shows the set context hierarchy in the editor", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    workspace.missions[0].questIds = ["test-quest"];
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" });
    expect(html).toContain('class="context-sidebar"');
    expect(html).toContain('data-action="toggle-context"');
    expect(html).toContain('data-action="editor-switch-tab"');
    expect(html).toContain("Test Quest");
  });

  it("shows contextualized content once and marks the active tab in the context sidebar", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    workspace.missions[0].questIds = ["test-quest"];
    workspace.missions[0].floors[0].nodes[0].armyId = "test-army";
    workspace.quests[0].extension.dialogueLinks = {
      offer: "test-dialogue", active: "", failure: "", completion: ""
    };
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, armyCatalogKind: "units", helpVisible: false, questLibrary: [], editorTabs: [], activeTabKey: "dialogue-key" });
    const start = html.indexOf('class="context-sidebar"');
    const context = html.slice(start, html.indexOf("</aside>", start));
    expect(context).toContain("Other content");
    expect(context.match(/data-key="dialogue-key"/g)).toHaveLength(1);
    expect(context.match(/data-key="army-key"/g)).toHaveLength(1);
    expect(context).toContain('data-key="dialogue-key" aria-current="true"');
  });

  it("expands the active context branch when only the quest tab is open", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "quest";
    workspace.selectedKey = "quest-key";
    workspace.missions[0].questIds = ["test-quest"];
    workspace.quests[0].extension.dialogueLinks = {
      offer: "test-dialogue", active: "", failure: "", completion: ""
    };
    const html = renderApp(workspace, rosterFixture, catalog, [], {
      step: 0, mode: "full", selectedArmyPlacementId: null, armyCatalogKind: "units", helpVisible: false,
      questLibrary: [],
      editorTabs: [{ section: "quests", key: "quest-key", label: "Test Quest" }],
      activeTabKey: "quest-key"
    });
    const start = html.indexOf('class="context-sidebar"');
    const context = html.slice(start, html.indexOf("</aside>", start));
    expect(context).not.toContain('data-context-group="missions" hidden');
    expect(context).not.toContain('data-context-group="mission:mission-key" hidden');
    expect(context).not.toContain('data-context-group="quest:quest-key" hidden');
    expect(context).toContain('data-group="quest:quest-key" data-key="quest-key" data-section="quests"');
    expect(context).toContain("has-active");
  });

  it("nests quest battle armies and mission event dialogues under their owners once", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = "mission-key";
    workspace.missions[0].questIds = ["test-quest"];
    workspace.quests[0].extension.dialogueLinks = { offer: "", active: "", failure: "", completion: "" };
    workspace.quests[0].extension.battleTargets = [
      { id: "battle-1", label: "Battle 1", nodeKind: "Battle", floorOffset: 0, armyId: "test-army" }
    ];
    workspace.missions[0].events = [{
      id: "intro-dialogue", trigger: "mission-start", floorNumber: 1, nodeId: "", conditions: [], oneShot: "per-run",
      actions: [{ kind: "dialogue", sequence: "test-dialogue", timing: "in-battle" }]
    }];
    const html = renderApp(workspace, rosterFixture, catalog, [], {
      step: 0, mode: "full", selectedArmyPlacementId: null, armyCatalogKind: "units", helpVisible: false,
      questLibrary: [], editorTabs: [], activeTabKey: ""
    });
    const start = html.indexOf('class="context-sidebar"');
    const context = html.slice(start, html.indexOf("</aside>", start));
    expect(context.match(/data-key="army-key"/g)).toHaveLength(1);
    expect(context.match(/data-key="dialogue-key"/g)).toHaveLength(1);
    const other = context.slice(context.indexOf("Other content"));
    expect(other).not.toContain('data-key="army-key"');
    expect(other).not.toContain('data-key="dialogue-key"');
  });

  it("puts the focused guided step above the dialogue map", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "dialogue";
    workspace.selectedKey = workspace.dialogues[0].key;
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" });
    expect(html).toContain('class="guided-map-context"');
    expect(html.indexOf('class="guided-step-screen"')).toBeLessThan(html.indexOf('class="guided-map-context"'));
    expect(html).toContain('data-action="open-full-editor"');
  });

  it("shows German locale extra editors only in advanced mode", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "quest";
    workspace.selectedKey = workspace.quests[0].key;
    const advanced = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" });
    expect(advanced).toContain('data-bind="locales.de.definition.title"');
    expect(advanced).toContain('data-bind="locales.de.definition.description"');
    expect(advanced).toContain("German (de)");
    const guided = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" });
    expect(guided).not.toContain("locales.de.");

    const missionWorkspace = workspaceFixture();
    missionWorkspace.selectedType = "mission";
    missionWorkspace.selectedKey = missionWorkspace.missions[0].key;
    const missionAdvanced = renderApp(missionWorkspace, rosterFixture, catalog, [], { step: 0, mode: "full" });
    expect(missionAdvanced).toContain('data-bind="locales.de.name"');
    expect(missionAdvanced).toContain('data-bind="locales.de.description"');

    const dialogueWorkspace = workspaceFixture();
    dialogueWorkspace.selectedType = "dialogue";
    dialogueWorkspace.selectedKey = dialogueWorkspace.dialogues[0].key;
    const dialogueAdvanced = renderApp(dialogueWorkspace, rosterFixture, catalog, [], { step: 0, mode: "full" });
    expect(dialogueAdvanced).toContain('data-bind="locales.de.nodes.0.segments.0.text"');
  });

  it("offers previous and next moment navigation in guided dialogue", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "dialogue";
    workspace.selectedKey = workspace.dialogues[0].key;
    const sequence = workspace.dialogues[0].sequence;
    sequence.nodes.push({ ...sequence.nodes[0], id: "moment-2", headline: "Second", actions: [] });
    workspace.activeNodeId = sequence.nodes[0].id;
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" });
    expect(html).toContain("← Previous moment");
    expect(html).toContain('data-node-id="moment-2"');
    expect(html).toContain("Next moment →");
  });

  it("exposes the quest node narrator unit in guided and advanced authoring", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "quest";
    workspace.selectedKey = workspace.quests[0].key;
    const guided = renderApp(workspace, rosterFixture, catalog, [], { step: 2, mode: "guided" });
    const advanced = renderApp(workspace, rosterFixture, catalog, [], { step: 2, mode: "full" });
    for (const html of [guided, advanced]) {
      expect(html).toContain("Node narrator unit (optional)");
      expect(html).toContain('data-bind="definition.mapNarratorUnitId"');
      expect(html).toContain('data-bind="definition.speakerUnitId"');
      expect(html).toContain("No unit on node");
      expect(html).toContain("Dialogue speaker (optional)");
    }
  });

  it("offers the battle-lost trigger and editable second-chance actions", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const battle = workspace.missions[0].floors[0].nodes.find(node => node.kind === "Battle")!;
    workspace.missions[0].events = [{
      id: "second-chance", trigger: "battle-lost", floorNumber: 1, nodeId: battle.id,
      conditions: [], oneShot: "per-run",
      actions: [
        { kind: "dialogue", sequence: "test-dialogue", timing: "in-battle" },
        { kind: "grant-blessings", ids: "Blessing - Bulwark [Keyword]" },
        { kind: "restart-battle" }
      ]
    }];
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, armyCatalogKind: "units", helpVisible: true });
    expect(html).toContain("When a battle is lost");
    expect(html).toContain("＋ Second chance (dialogue + boost + retry)");
    expect(html).toContain('data-bind="events.0.actions.0.sequence"');
    expect(html).toContain('data-bind="events.0.actions.0.timing"');
    expect(html).toContain('data-bind="events.0.actions.1.ids"');
    expect(html).toContain("Retry the battle");
  });

  it("renders a battle-lost event exactly once in the mission events overview", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const mission = workspace.missions[0];
    const battle = mission.floors[0].nodes.find(node => node.kind === "Battle")!;
    mission.events = [{
      id: "thrower-second-chance", trigger: "battle-lost", floorNumber: 1, nodeId: battle.id,
      conditions: [], oneShot: "per-run",
      actions: [
        { kind: "dialogue", sequence: "test-dialogue", timing: "in-battle" },
        { kind: "grant-blessings", ids: "Blessing - Bulwark [Keyword]" },
        { kind: "restart-battle" }
      ]
    }];
    const view = { selectedFloorId: mission.floors[0].id, selectedNodeId: "start", interactionMode: "select" as const, nodeKind: "Battle" as const, addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: null };
    const renderOverview = (selectedMissionEventId: string | null) => {
      const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, missionViewState: view, selectedMissionEventId });
      return dom(html).querySelector(".mission-events-overview") as HTMLElement;
    };
    // Form <option> labels are control data, not rendered overview copy, so ignore them.
    const visibleTriggerCount = (overview: HTMLElement) => {
      const clone = overview.cloneNode(true) as HTMLElement;
      clone.querySelectorAll("option").forEach(option => option.remove());
      return ((clone.textContent ?? "").match(/When a battle is lost/g) ?? []).length;
    };

    const listOverview = renderOverview(null);
    expect(listOverview.querySelectorAll(".mission-event-list-row")).toHaveLength(1);
    expect(visibleTriggerCount(listOverview)).toBe(1);

    // Focusing an event replaces its row with the editor instead of duplicating it.
    const focusedOverview = renderOverview("thrower-second-chance");
    expect(focusedOverview.querySelector('[data-action="mission-select-event"]')).toBeNull();
    expect(focusedOverview.querySelector(".mission-event-editor")).not.toBeNull();
    expect(visibleTriggerCount(focusedOverview)).toBe(1);
  });

  it("places disconnected node ports on the edges and widens route hit areas", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const mission = workspace.missions[0];
    const floor = mission.floors[0];
    floor.nodes.push({
      id: "quest-new", label: "Quest 9", kind: "Quest" as const, x: 5, y: 0,
      armyId: "", questId: "", enemyFactionId: "", rewardKind: "Sardines" as const,
      rewardAmount: 0, rewardContentId: "", shopOfferMode: "generated" as const, shopOffers: []
    });
    const routeId = floor.routes[0]?.id ?? null;
    const view = { selectedFloorId: floor.id, selectedNodeId: floor.nodes[0].id, interactionMode: "select" as const, nodeKind: "Battle" as const, addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: routeId };
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, missionViewState: view });
    const root = dom(html);
    const input = root.querySelector('[data-mission-port="input"][data-node-id="quest-new"]') as HTMLElement;
    const output = root.querySelector('[data-mission-port="output"][data-node-id="quest-new"]') as HTMLElement;
    expect(input).not.toBeNull();
    expect(output).not.toBeNull();
    expect(input.getAttribute("style")).not.toContain("left:50%");
    expect(output.getAttribute("style")).not.toContain("left:50%");
    expect(input.getAttribute("style")).not.toBe(output.getAttribute("style"));
    if (routeId) {
      expect(root.querySelector(".mission-route-hit")).not.toBeNull();
      expect(root.querySelector(".mission-route-remove-float")).not.toBeNull();
    }
  });

  it("labels blessing levels in shop offer options", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const mission = workspace.missions[0];
    const shop = mission.floors[0].nodes.find(node => node.kind === "Battle")!;
    shop.kind = "Shop" as never;
    shop.shopOfferMode = "exact";
    shop.shopOffers = [{ kind: "Blessing", contentId: "blessing", price: 1 }];
    const view = { selectedFloorId: mission.floors[0].id, selectedNodeId: shop.id, interactionMode: "select" as const, nodeKind: "Battle" as const, addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: null };
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, missionViewState: view });
    const labels = [...dom(html).querySelectorAll("option")].map(option => option.textContent ?? "");
    expect(labels.some(label => label.includes("Level 1"))).toBe(true);
  });

  it("summarizes a battle-lost second-chance event from action parameters", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const mission = workspace.missions[0];
    const battle = mission.floors[0].nodes.find(node => node.kind === "Battle")!;
    mission.events = [{
      id: "second-chance", trigger: "battle-lost", floorNumber: 1, nodeId: battle.id,
      conditions: [], oneShot: "per-run",
      actions: [
        { kind: "dialogue", parameters: [{ key: "sequence", value: "test-dialogue" }, { key: "timing", value: "in-battle" }] },
        { kind: "grant-blessings", parameters: [{ key: "ids", value: "Blessing - Bulwark [Keyword]|Blessing - Sharpened Claws [Keyword]" }] },
        { kind: "restart-battle", parameters: [] }
      ]
    }];
    const view = { selectedFloorId: mission.floors[0].id, selectedNodeId: battle.id, interactionMode: "select" as const, nodeKind: "Battle" as const, addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: null };
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, missionViewState: view });
    expect(html).toContain("When a battle is lost");
    expect(html).toContain("Dialogue: test-dialogue");
    expect(html).toContain("Blessings: 2 granted");
    expect(html).toContain("Retry the battle");
    expect(html).not.toContain("No supported action");
  });

  it("renders a typed conditions editor for mission events", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const battle = workspace.missions[0].floors[0].nodes.find(node => node.kind === "Battle")!;
    workspace.missions[0].events = [{
      id: "conditional", trigger: "before-battle", floorNumber: 1, nodeId: battle.id,
      conditions: [
        { key: "floor-n", value: 3 },
        { key: "node-kind", value: "Boss" },
        { key: "quest-id", value: "test-quest" },
        { key: "battle-won", value: null }
      ],
      actions: [{ kind: "replace-player-army", armyId: "test-army" }]
    }];
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, armyCatalogKind: "units", helpVisible: false, questLibrary: [], editorTabs: [], activeTabKey: "mission-key" });
    expect(html).toContain("Conditions");
    expect(html).toContain('data-action="mission-add-event-condition"');
    expect(html).toContain('data-action="mission-remove-event-condition"');
    // Each row binds its key and typed argument to the persisted condition path.
    expect(html).toContain('data-bind="events.0.conditions.0.key"');
    expect(html).toContain('<input type="number" data-bind="events.0.conditions.0.value"');
    expect(html).toContain('data-bind="events.0.conditions.1.value"');
    expect(html).toContain('data-bind="events.0.conditions.2.value"');
    // The enum argument offers the node kinds, and the quest argument offers roster quests.
    expect(html).toContain(">Boss</option>");
    expect(html).toContain(">Test Quest</option>");
    // A condition that takes no argument shows the "No argument" hint instead of an input.
    expect(html).toContain("No argument");
    expect(html).not.toContain('data-bind="events.0.conditions.3.value"');
  });

  it("renders open-content tabs when more than one record is open", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "quest";
    workspace.selectedKey = workspace.quests[0].key;
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, armyCatalogKind: "units", helpVisible: false, questLibrary: [], editorTabs: [
        { section: "quests", key: "quest-key", label: "Test Quest" },
        { section: "missions", key: "mission-key", label: "Test Mission" }
      ], activeTabKey: "quest-key" });
    expect(html).toContain('class="editor-tabs"');
    expect(html).toContain('data-action="editor-switch-tab"');
    expect(html).toContain('data-action="editor-close-tab"');
    expect(html).toContain("Test Mission");
  });

  it("only offers a random quest pool when the floor actually generates quest nodes", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const mission = workspace.missions[0];
    mission.questIds = ["test-quest"];
    mission.floors[0].mode = "authored";
    mission.floors[0].randomSettings.questNodeCount = 0;
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" })).not.toContain("Random quest pool");

    mission.floors[0].mode = "mixed";
    mission.floors[0].randomSettings.questNodeCount = 2;
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" })).toContain("Random quest pool");
  });

  it("shows granted blessing details for spells and lays out army panels side by side", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "army";
    workspace.selectedKey = workspace.armies[0].key;
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" });
    expect(html).toContain('class="army-compact-panels"');
    const granting = catalog.spells.find(spell => JSON.stringify(spell.mechanics ?? {}).includes("GrantAbilitySpell"));
    if (granting) {
      const name = (granting.mechanics as { abilityData?: { abilityname?: string } })?.abilityData?.abilityname;
      if (name) expect(html).toContain("Grants " + name);
    }
  });

  it("keeps Dialogue Guided sequential and shows all advanced fields for quick edits", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "dialogue";
    workspace.selectedKey = workspace.dialogues[0].key;
    for (let step = 0; step < 4; step++) {
      const guided = renderApp(workspace, rosterFixture, catalog, [], { step: step, mode: "guided" });
      expect(guided).toContain("Dialogue map");
    }
    const firstGuided = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" });
    expect(firstGuided).toContain("Step 1 of 4");
    expect(firstGuided).toContain("When a different character takes over, add a new moment.");
    expect(firstGuided).not.toContain("Custom moment name (optional)");
    expect(firstGuided).toContain("Moment name (optional)");
    expect(firstGuided).not.toContain('data-guided-autofocus data-bind="nodes.0.editorLabel"');
    const advanced = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" });
    for (const section of ["dialogue-sequence", "dialogue-moment", "dialogue-speakers", "dialogue-lines", "dialogue-choices", "dialogue-preview"]) {
      expect(advanced).toContain('id="' + section + '"');
      expect(advanced).toContain('data-section="' + section + '"');
    }
    expect(advanced).toContain('data-bind="sequenceId"');
    expect(advanced).toContain('data-bind="nodes.0.segments.0.text"');
    expect(advanced).not.toContain("DIALOGUE · ADVANCED");
    const record = dialogueFixture();
    record.sequence.nodes[0].headline = "<Opening>";
    const previewWorkspace = { ...workspace, activeNodeId: "opening" };
    const preview = renderDialoguePreview(record, previewWorkspace, rosterFixture);
    expect(preview).toContain("&lt;Opening&gt;");
    expect(preview).toContain("data-layout=\"none\"");
    expect(renderLivePreview(previewWorkspace, rosterFixture)).toContain("DIALOGUE PREVIEW");
  });

  it("shows unknown army units as invalid instead of a fake catalog unit", () => {
    const realCatalog = JSON.parse(readFileSync(path.resolve(process.cwd(), "public/army-catalog.json"), "utf8"));
    const workspace = workspaceFixture();
    workspace.selectedType = "army";
    const army = armyFixture();
    army.units[0].unitId = "Missing/Fighter/1";
    workspace.armies = [army];
    workspace.selectedKey = army.key;
    const html = renderApp(workspace, rosterFixture, realCatalog, [], { step: 0, mode: "full" });
    expect(html).toContain("army-grid-placement is-invalid");
    expect(html).toContain("Unknown unit");
    expect(html).toContain("pick a unit");
    expect(html).not.toContain("<strong>Missing/Fighter/1</strong>");
  });

  it("shows one dialogue line at a time in the preview", () => {
    const record = dialogueFixture();
    record.sequence.nodes[0].segments = [
      { speakerIds: ["elder"], text: "First sentence." },
      { speakerIds: ["elder"], text: "Second sentence." }
    ];
    const workspace = workspaceFixture();
    const first = renderDialoguePreview(record, { ...workspace, activeNodeId: "opening" }, rosterFixture);
    expect(first).toContain("First sentence.");
    expect(first).not.toContain("Second sentence.");
    expect(first).toContain("Line 1 of 2");
    expect(first).toContain('data-action="preview-next-line"');
    const second = renderDialoguePreview(record,
      { ...workspace, activeNodeId: "opening", previewLineIndex: 1 }, rosterFixture);
    expect(second).toContain("Second sentence.");
    expect(second).not.toContain("First sentence.");
    expect(second).toContain("Line 2 of 2");
    expect(second).toContain('data-action="preview-choice"');
    expect(second).not.toContain('data-action="preview-next-line"');
  });

  it("keeps Quest Guided sequential and exposes all advanced sections together", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "quest";
    workspace.selectedKey = workspace.quests[0].key;
    for (let step = 0; step < 7; step++) expect(renderApp(workspace, rosterFixture, catalog, [], { step: step, mode: "guided" })).toContain("Step " + (step + 1) + " of 7");
    const speaker = renderApp(workspace, rosterFixture, catalog, [], { step: 2, mode: "guided" });
    expect(speaker).toContain("Node narrator unit (optional)");
    expect(speaker).not.toContain('data-bind="definition.offerText"');
    const offer = renderApp(workspace, rosterFixture, catalog, [], { step: 3, mode: "guided" });
    expect(offer).toContain('data-bind="definition.offerText"');
    expect(offer).toContain('data-bind="extension.dialogueLinks.offer"');
    expect(offer).toContain('data-action="create-quest-dialogue" data-slot="offer"');
    expect(offer).not.toContain('data-bind="definition.activeText"');
    const inProgress = renderApp(workspace, rosterFixture, catalog, [], { step: 4, mode: "guided" });
    expect(inProgress).toContain('data-bind="definition.activeText"');
    expect(inProgress).toContain('data-bind="extension.dialogueLinks.active"');
    expect(inProgress).toContain('data-action="create-quest-dialogue" data-slot="active"');
    expect(inProgress).not.toContain('data-bind="definition.offerText"');
    const advanced = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" });
    for (const section of ["details", "objective", "story", "reward", "dialogues", "progress", "effects", "review"]) {
      expect(advanced).toContain('id="quest-' + section + '"');
      expect(advanced).toContain('data-section="quest-' + section + '"');
    }
    expect(advanced).toContain('data-bind="extension.dialogueLinks.offer"');
    expect(advanced).toContain('data-bind="definition.id"');
    expect(advanced).toContain('class="advanced-rule-disclosure" open');
    expect(advanced).not.toContain("QUEST · ADVANCED");
    for (const objectiveKind of ["Escort", "Fetch", "KillCount", "ClearFloor", "Timer"] as const) {
      workspace.quests[0].definition.objectiveKind = objectiveKind;
      expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" })).toContain("What should the player do?");
    }
  });

  it("shows configured Quest targets, linked dialogues, spacing rules, and effects in Guided review", () => {
    const workspace = workspaceFixture();
    const quest = workspace.quests[0];
    quest.definition.objectiveKind = "Fetch";
    quest.extension.fetchItems = [{ id: "sealed-letter", displayName: "Sealed letter", count: 2 }];
    quest.extension.dialogueLinks = { offer: "test-dialogue", active: "progress-sequence", completion: "done-sequence", failure: "failure-sequence" };
    quest.extension.minimumNodeDistances = [{ id: "distance-1", fromNodeKind: "Quest", toNodeKind: "Reward", minimumHops: 3 }];
    quest.extension.completionEffects = [{ kind: "unlock-path", targetId: "north-route", label: "Open the north route" }];
    workspace.selectedType = "quest";
    workspace.selectedKey = quest.key;

    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 6, mode: "guided" });
    expect(html).not.toContain("What the player experiences");
    expect(html).not.toContain("Follow the configured objective.");
    expect(html).toContain("2 × Sealed letter");
    expect(html).toContain("Offer: Moment 1 (test-dialogue)");
    expect(html).toContain("Progress: Progress Sequence (progress-sequence)");
    expect(html).toContain("Completion: Done Sequence (done-sequence)");
    expect(html).toContain("Failure: Failure Sequence (failure-sequence)");
    expect(html).toContain("Quest → Reward: at least 3 map steps");
    expect(html).toContain("Open the north route");
  });

  it("summarizes each supported Quest objective in Guided review", () => {
    const workspace = workspaceFixture();
    const quest = workspace.quests[0];
    workspace.selectedType = "quest";
    workspace.selectedKey = quest.key;
    const renderSummary = () => renderApp(workspace, rosterFixture, catalog, [], { step: 6, mode: "guided" });

    quest.definition.objectiveKind = "Escort";
    quest.definition.escortUnitId = "Peasants/Fighter/1";
    quest.definition.targetNodeKind = "Reward";
    quest.definition.targetFloorOffset = 1;
    expect(renderSummary()).toContain("Escort Peasants/Fighter/1 to Reward (floor +1).");

    quest.definition.objectiveKind = "Battle";
    quest.extension.battleTargets = [{ id: "battle-one", label: "Bandit camp", nodeKind: "Battle", floorOffset: 1, armyId: "bandit-army" }];
    expect(renderSummary()).toContain("Bandit camp (Battle, floor +1, Army bandit-army)");

    quest.definition.objectiveKind = "ClearFloor";
    quest.definition.targetFloorOffset = 2;
    expect(renderSummary()).toContain("Clear floor +2.");

    quest.definition.objectiveKind = "KillCount";
    quest.extension.killCount = { targetKind: "building-faction", targetId: "Critters", count: 4 };
    expect(renderSummary()).toContain("Defeat 4 buildings of faction Critters.");

    quest.definition.objectiveKind = "Timer";
    quest.extension.logicKind = "timer-project";
    quest.extension.timer.paymentAmount = 15;
    quest.extension.timer.paymentResource = "Sardines";
    quest.extension.timer.paymentCompletesImmediately = true;
    quest.extension.timer.counterTarget = 3;
    quest.extension.timer.counterLabel = "Completed battles";
    expect(renderSummary()).toContain("Pay 15 Sardines to finish immediately, or wait for 3 completed battles.");
  });

  it("shows per-unit and per-building spell assignments in Army Guided review", () => {
    const workspace = workspaceFixture();
    const army = workspace.armies[0];
    army.units[0].spellIds = ["fireball"];
    army.units.push({ id: "barricade-placement", unitId: "Peasants/Chapel/1", x: 1, y: 0, spellIds: ["shield"] });
    workspace.selectedType = "army";
    workspace.selectedKey = army.key;

    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 6, mode: "guided" });
    expect(html).toContain("Spells by lineup entry");
    expect(html).toContain("Fighter: Fireball");
    expect(html).toContain("Chapel: Shield");
  });

  it("renders mission editor variants and floor map states", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const view = { selectedFloorId: workspace.missions[0].floors[0].id, selectedNodeId: "start", interactionMode: "select" as const, nodeKind: "Battle" as const, addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: null };
    const advanced = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, missionViewState: view });
    expect(advanced).toContain('data-bind="boardPreviewUnitId"');
    expect(advanced).toContain('value="Peasants/Fighter/1"');
    expect(advanced).toContain("Use selected faction hero");
    expect(advanced).toContain('data-bind="settings.factionSelectionEnabled"');
    expect(advanced).toContain("Allow faction selection");
    expect(advanced).not.toContain("ADVENTURE NODE MAP");
    for (const section of ["mission-basics", "mission-floors", "mission-map", "mission-events", "mission-shops", "mission-starting-run", "mission-progression"]) {
      expect(advanced).toContain('id="' + section + '"');
      expect(advanced).toContain('data-section="' + section + '"');
    }
    expect(advanced).not.toContain("MISSION · ADVANCED");
    expect(advanced).toContain('details class="mission-advanced-node" open');
    expect(advanced).not.toContain("Random quest pool");
    const nameStep = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided", selectedArmyPlacementId: null, missionViewState: view });
    expect(nameStep).toContain("Step 1 of 8");
    expect(nameStep).toContain('data-bind="name"');
    expect(nameStep).not.toContain('data-mission-canvas');
    expect(nameStep).not.toContain('class="mission-settings-panel"');
    const floorStep = renderApp(workspace, rosterFixture, catalog, [], { step: 1, mode: "guided", selectedArmyPlacementId: null, missionViewState: view });
    expect(floorStep).toContain("Step 2 of 8");
    expect(floorStep).toContain("Choose the boards");
    expect(floorStep).toContain("Place nodes and connect routes");
    expect(floorStep).toContain('data-mission-port="output"');
    expect(floorStep).toMatch(/style="left:\d[^"]*" data-mission-port="output"/);
    expect(floorStep).toContain('data-action="mission-toggle-add-menu"');
    expect(floorStep).toContain('class="mission-route-distance"');
    expect(floorStep).toContain("map distance 1 step");
    expect(floorStep).toContain("grid cell 0, 0");
    expect(floorStep).not.toContain('data-action="mission-connect-mode"');
    const nodeStep = renderApp(workspace, rosterFixture, catalog, [], { step: 2, mode: "guided", selectedArmyPlacementId: null, missionViewState: view });
    expect(nodeStep).toContain("Step 3 of 8");
    expect(nodeStep).toContain('data-action="mission-back-to-map"');
    expect(nodeStep).toContain('class="mission-node-layout"');
    expect(nodeStep).toContain('data-action="mission-back-to-map"');
    expect(nodeStep).toContain('data-mission-canvas');
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 3, mode: "guided", selectedArmyPlacementId: null, missionViewState: view })).toContain("Find a quest");
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 7, mode: "guided", selectedArmyPlacementId: null, missionViewState: view })).toContain("Review your mission");
    workspace.missions[0].floors[0].mode = "random";
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, missionViewState: view })).toContain("GENERATED BOARD");
  });

  it("renders mission event editing as an optional guided step and an advanced section", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    const army = workspace.armies[0];
    const battleId = mission.floors[0].nodes.find(node => node.kind === "Battle")!.id;
    mission.events = [{ id: "event-battle", trigger: "before-battle", floorNumber: 1, nodeId: battleId,
      actions: [{ kind: "replace-player-army", armyId: army.id }] }];
    workspace.selectedType = "mission";
    workspace.selectedKey = mission.key;
    const view = { selectedFloorId: mission.floors[0].id, selectedNodeId: "start", interactionMode: "select" as const, nodeKind: "Battle" as const, addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: null };

    const advanced = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full", selectedArmyPlacementId: null, missionViewState: view });
    expect(advanced).toContain('id="mission-events"');
    expect(advanced).toContain('data-bind="events.0.trigger"');
    expect(advanced).toContain('data-bind="events.0.actions.0.armyId"');
    expect(advanced).toContain("Create army");
    expect(advanced).toContain("Edit linked army");

    const eventStep = renderApp(workspace, rosterFixture, catalog, [], { step: 7, mode: "guided", selectedArmyPlacementId: null, missionViewState: view, armyCatalogKind: "units", helpVisible: false, selectedMissionEventId: "event-battle" });
    expect(eventStep).toContain("Step 8 of 9 · Mission");
    expect(eventStep).toContain('class="mission-event-editor mission-event-focus"');
    expect(eventStep).toContain('data-bind="events.0.floorNumber"');
    expect(eventStep).toContain('<option value="battle-a-1" selected>Battle 1 · Battle</option>');

    const review = renderApp(workspace, rosterFixture, catalog, [], { step: 8, mode: "guided", selectedArmyPlacementId: null, missionViewState: view });
    expect(review).toContain("Review your mission");
    expect(review).toContain("Before a battle · Floor 1 · Battle 1");
  });

  it("keeps generated-floor rules inside the Mission settings step and offers a quest library", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const view = { selectedFloorId: workspace.missions[0].floors[0].id, selectedNodeId: "start", interactionMode: "select" as const, nodeKind: "Battle" as const, addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: null };
    let settingsStep = -1;
    for (let step = 0; step < 9; step++) {
      const html = renderApp(workspace, rosterFixture, catalog, [], { step: step, mode: "guided", selectedArmyPlacementId: null, missionViewState: view });
      if (html.includes("Continue with generated floors")) {
        settingsStep = step;
        expect(html).toContain("Starting Sardines");
        expect(html).toContain("Mission settings");
      }
    }
    expect(settingsStep).toBeGreaterThanOrEqual(0);

    const quests = renderApp(workspace, rosterFixture, catalog, [], { step: 3, mode: "guided", selectedArmyPlacementId: null, missionViewState: view, armyCatalogKind: "units", helpVisible: false, questLibrary: [{ setId: "other-set", id: "existing-quest", title: "Existing quest" }] });
    expect(quests).toContain("Find a quest");
    expect(quests).toContain('data-action="import-set-quest"');
    expect(quests).toContain("Existing quest");
  });

  it("reviews every Mission floor, authored reference, quest pool, and run setting", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    const randomFloor = {
      ...mission.floors[0], id: "floor-two", number: 2, mode: "random" as const,
      nodes: [], routes: [], randomSettings: { nodeCount: 18, questNodeCount: 2, shopNodeCount: 4 }
    };
    const mixedFloor = {
      ...mission.floors[0], id: "floor-three", number: 3, mode: "mixed" as const,
      randomSettings: { nodeCount: 2, questNodeCount: 1, shopNodeCount: 1 }
    };
    mission.floors.push(randomFloor, mixedFloor);
    mission.questIds = [workspace.quests[0].definition.id];
    mission.settings.startingLives = 5;
    mission.settings.startingSardines = 42;
    mission.settings.playerFactionId = "Peasants";
    mission.settings.continueWithGeneratedFloors = true;
    mission.settings.nodeGrowthPerFloor = 3;
    workspace.armies[0].id = "bridge-guards";
    workspace.armies[0].name = "Bridge Guards";
    mission.floors[0].nodes[1].armyId = "bridge-guards";
    workspace.selectedType = "mission";
    workspace.selectedKey = mission.key;
    const view = { selectedFloorId: mission.floors[0].id, selectedNodeId: "start", interactionMode: "select" as const, nodeKind: "Battle" as const, addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: null };

    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 10, mode: "guided", selectedArmyPlacementId: null, missionViewState: view });
    expect(html).toContain("Floor 1 · Hand placed");
    expect(html).toContain("Floor 2 · Random");
    expect(html).toContain("Floor 3 · Mixed");
    expect(html).toContain("18 generated nodes · 2 Quest nodes · 4 Shops");
    expect(html).toContain("Mixed · 4 placed nodes · 4 routes · 2 generated nodes · 1 Quest node · 1 Shop");
    expect(html).toContain("Battle 1 · Battle · Army Bridge Guards (bridge-guards)");
    expect(html).toContain("Start ↔ Battle 1");
    expect(html).toContain("Test Quest (test-quest)");
    expect(html).toContain("5 lives · 42 Sardines · Peasants");
    expect(html).toContain("continues with generated floors");
    expect(html).not.toContain("Current floor");
  });

  it("keeps manual stable IDs out of every guided editor", () => {
    const workspace = workspaceFixture();

    workspace.selectedType = "dialogue";
    workspace.selectedKey = workspace.dialogues[0].key;
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" })).not.toContain('data-bind="sequenceId"');
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" })).toContain('data-bind="sequenceId"');

    workspace.selectedType = "quest";
    workspace.selectedKey = workspace.quests[0].key;
    const guidedQuest = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" });
    expect(guidedQuest).not.toContain('data-bind="definition.id"');
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" })).not.toContain("Stable ID");
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" })).toContain('data-bind="definition.id"');

    workspace.selectedType = "army";
    workspace.selectedKey = workspace.armies[0].key;
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" })).not.toContain('data-bind="id"');
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" })).toContain('data-bind="id"');

    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" })).not.toContain('data-bind="id"');
    expect(renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" })).toContain('data-bind="id"');
  });

  it("puts generated board controls in a focused guided settings surface", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    mission.floors[0].mode = "random";
    mission.floors[0].nodes = [];
    mission.floors[0].routes = [];
    workspace.selectedType = "mission";
    workspace.selectedKey = mission.key;

    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 1, mode: "guided" });
    expect(html).toContain('class="mission-floor-tabs"');
    expect(html).toContain('class="mission-mode-switch"');
    expect(html).toContain('class="mission-random-settings"');
    expect(html).toContain("Total nodes");
  });

  it("keeps the mission validation badge separate from the Guided mode button", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    mission.floors[0].nodes[0].x = 1;
    workspace.selectedType = "mission";
    workspace.selectedKey = mission.key;

    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" });
    const actions = html.match(/<div class="mission-heading-actions">([\s\S]*?)<\/div>/)?.[1] ?? "";
    expect(actions).toContain('class="mission-validation-badge has-errors"');
    expect(actions).toMatch(/\d+ to fix/);
    expect(actions).toContain('data-action="mission-show-issues"');
    expect(html).toContain('id="mission-validation"');
    expect(html).toContain('class="issue-list"');
    expect(actions).toContain('data-action="open-guided-editor"');
  });

  it("renders the default mission map with Start at the bottom and Boss at the top", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    workspace.selectedType = "mission";
    workspace.selectedKey = mission.key;
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "full" });
    const topOf = (nodeId: string) => Number(html.match(new RegExp('data-node-id="' + nodeId + '"[^>]*top:(\\d+)px'))?.[1]);
    const startTop = topOf("start");
    const bossTop = topOf(mission.floors[0].nodes.find(node => node.kind === "Boss")!.id);
    expect(startTop).toBeGreaterThan(bossTop);
  });

  it("renders contextual return actions and linked-content shortcuts", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    workspace.selectedType = "mission";
    workspace.selectedKey = mission.key;
    const view = { selectedFloorId: mission.floors[0].id, selectedNodeId: "battle-a-1", interactionMode: "select" as const, nodeKind: "Battle" as const, addMenuOpen: false, pendingPlugFromId: null, selectedRouteId: null };
    const returnState = { parent: "Mission" as const, label: mission.name };
    const missionHtml = renderApp(workspace, rosterFixture, catalog, [], { step: 2, mode: "guided", selectedArmyPlacementId: null, missionViewState: view, relatedReturnState: returnState });
    expect(missionHtml).toContain('data-action="return-to-parent"');
    expect(missionHtml).toContain('data-action="create-mission-army"');

    workspace.selectedType = "quest";
    workspace.selectedKey = workspace.quests[0].key;
    const questHtml = renderApp(workspace, rosterFixture, catalog, [], { step: 4, mode: "full", selectedArmyPlacementId: null, missionViewState: view, relatedReturnState: { parent: "Quest", label: "Test Quest" } });
    expect(questHtml).toContain('data-action="create-quest-dialogue"');
    expect(questHtml).toContain('data-slot="offer"');
    expect(questHtml).toContain('data-action="return-to-parent"');
  });

  it("renders captured character portraits and falls back for an empty dialogue", () => {
    const record = dialogueFixture();
    record.sequence.nodes[0].speakers = [{ id: "speaker", unitId: "Peasants/Fighter/1", displayName: "Fighter", side: "left", mood: "Normal" }];
    record.sequence.nodes[0].segments[0].speakerIds = ["speaker"];
    const roster: UnitRoster = { ...rosterFixture, units: [{ id: "Peasants/Fighter/1", displayName: "Fighter", faction: "Peasants", portrait: "/fighter.png", moods: ["Normal"] }] };
    const previewHtml = renderDialoguePreview(record, { ...workspaceFixture(), activeNodeId: null }, roster);
    expect(previewHtml).toContain("/fighter.png");
    expect(previewHtml).toContain('src="./game-preview/shopframeback.png"');
    expect(previewHtml).toContain('src="./game-preview/shopframefront.png"');

    record.sequence.nodes[0].speakers[0] = { id: "speaker", unitId: "Neutral/Stray/1", displayName: "Stray", side: "left", mood: "Normal" };
    const armyRoster = includeArmyUnitsInRoster(rosterFixture, {
      ...catalog,
      units: [...catalog.units, {
        id: "Neutral/Stray/1", name: "Stray", factionId: "Neutral", faction: "Neutral",
        levels: [{ id: "Neutral/Stray/1", name: "Stray", level: 1, previewImage: "./avatars/Neutral-Stray-1.png" }]
      }]
    });
    expect(renderDialoguePreview(record, { ...workspaceFixture(), activeNodeId: null }, armyRoster)).toContain('src="./avatars/Neutral-Stray-1.png"');

    record.sequence.nodes = [];
    expect(renderDialoguePreview(record, { ...workspaceFixture(), activeNodeId: null }, roster)).toContain("Add a node to see the dialogue preview");
  });

  it("keeps guided step navigation visible and marks configured steps in the toggle list", () => {
    setGuidedStepListOpen(true);
    try {
      const workspace = workspaceFixture();
      workspace.selectedType = "dialogue";
      workspace.selectedKey = workspace.dialogues[0].key;
      const html = renderApp(workspace, rosterFixture, catalog, [], { step: 0, mode: "guided" });
      expect(html).toContain('class="workflow-step-nav"');
      expect(html).toContain('data-action="toggle-step-list"');
      expect(html).toContain('data-action="editor-goto-step"');
      expect(html).toContain('class="guided-step-done"');
      expect(html).toContain("Step 1 of 4");
    } finally {
      setGuidedStepListOpen(false);
    }
  });

  it("maps the advanced section in view to its guided step", () => {
    const steps = ["Name", "Floors", "Node", "Quests", "Shop pools", "Mission settings", "Events", "Review"];
    expect(guidedStepForAdvancedSection("mission-map", steps)).toBe(2);
    expect(guidedStepForAdvancedSection("mission-shops", steps)).toBe(4);
    expect(guidedStepForAdvancedSection("unknown-section", steps)).toBe(0);
    expect(missionConfiguredSteps(workspaceFixture().missions[0], steps)[0]).toBe(true);
  });

  it("uses Back to map instead of prev/next inside a focused mission node", () => {
    const workspace = workspaceFixture();
    workspace.selectedType = "mission";
    workspace.selectedKey = workspace.missions[0].key;
    const steps = ["Name", "Floors", "Node", "Review"];
    expect(steps).toContain("Node");
    const html = renderApp(workspace, rosterFixture, catalog, [], { step: 2, mode: "guided" });
    expect(html).toContain('data-action="mission-back-to-map"');
    expect(html).not.toContain('data-action="editor-next"');
  });
});


