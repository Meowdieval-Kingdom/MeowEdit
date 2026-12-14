import { describe, expect, it } from "vitest";
import { validateArmy, validateMission, validateDialogue, validateQuest, validateWorkspace } from "../src/editor/validation";
import { armyFixture, missionFixture, catalog, dialogueFixture, questFixture, workspaceFixture } from "./fixtures";

describe("content validation", () => {
  it("accepts catalog-backed army units and their individual spells", () => {
    const army = armyFixture();
    army.units[0].spellIds = ["fireball"];
    expect(validateArmy(army, catalog).filter(issue => issue.level === "error")).toEqual([]);
  });

  it("accepts Army curses and validates their configured battlefield targets", () => {
    const army = armyFixture();
    army.blessingIds = ["cell-curse"];
    army.cellBlessingPicks = [{ rootId: "cracked-root", lane: -1, cells: [], locked: false, baneCells: [] }];
    expect(validateArmy(army, catalog).filter(issue => issue.level === "error")).toEqual([]);

    army.cellBlessingPicks![0].rootId = "unknown-root";
    expect(validateArmy(army, catalog).some(issue => issue.message.includes("assigned Cell Blessing or Curse"))).toBe(true);
  });

  it("requires a valid selected lane for a PickedColumn effect", () => {
    const army = armyFixture();
    army.blessingIds = ["picked-column"];
    army.cellBlessingPicks = [{ rootId: "lane-root", lane: 3, cells: [], locked: false, baneCells: [] }];
    expect(validateArmy(army, catalog).some(issue => issue.message.includes("valid lane"))).toBe(true);
    army.cellBlessingPicks[0].lane = 2;
    expect(validateArmy(army, catalog).some(issue => issue.message.includes("valid lane"))).toBe(false);
  });

  it("checks the configured count and separation of random blessing and bane fields", () => {
    const army = armyFixture();
    army.blessingIds = ["random-cells"];
    army.cellBlessingPicks = [{ rootId: "random-root", lane: -1,
      cells: [{ x: 0, y: 0 }, { x: 2, y: 2 }], locked: true, baneCells: [{ x: 1, y: 1 }] }];
    expect(validateArmy(army, catalog).filter(issue => issue.level === "error")).toEqual([]);
    army.cellBlessingPicks[0].baneCells = [];
    expect(validateArmy(army, catalog).some(issue => issue.message.includes("configured number of bane cells"))).toBe(true);
    army.cellBlessingPicks[0].cells = [{ x: 0, y: 0 }, { x: 2, y: 2 }];
    army.cellBlessingPicks[0].baneCells = [{ x: 0, y: 0 }];
    expect(validateArmy(army, catalog).some(issue => issue.message.includes("overlap"))).toBe(true);
  });

  it("accepts building placements and validates their full footprint", () => {
    const army = armyFixture();
    army.units[0].x = 2;
    army.units.push({ id: "barricade-placement", unitId: "Peasants/Chapel/1", x: 0, y: 0, spellIds: [] });
    expect(validateArmy(army, catalog).filter(issue => issue.level === "error")).toEqual([]);

    army.units[0].x = 1;
    expect(validateArmy(army, catalog).some(issue => issue.message === "Army unit and building footprints must not overlap.")).toBe(true);
    army.units[0].x = 2;
    army.units[1].x = 2;
    expect(validateArmy(army, catalog).some(issue => issue.message.includes("must fit within the 3 × 3 grid"))).toBe(true);
  });

  it("reports unit spell duplicates and unknown spells", () => {
    const army = armyFixture();
    army.units[0].spellIds = ["unknown", "unknown"];
    const messages = validateArmy(army, catalog).map(issue => issue.message);
    expect(messages).toContain("Spells assigned to each unit must not be duplicated.");
    expect(messages).toContain("Choose unit spells from the current game catalog.");
  });

  it("checks mission floors and required starter graph structure", () => {
    const mission = missionFixture();
    expect(validateMission(mission, workspaceFixture(), catalog).filter(issue => issue.level === "error")).toEqual([]);
    mission.floors[0].routes = [];
    expect(validateMission(mission, workspaceFixture(), catalog).some(issue => issue.message.includes("unreachable from Start"))).toBe(true);
  });

  it("validates mission event scopes and Army references while preserving unknown actions", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    const battle = mission.floors[0].nodes.find(node => node.kind === "Battle")!;
    mission.events = [{
      id: "boss-party", trigger: "before-battle", floorNumber: 1, nodeId: battle.id,
      actions: [{ kind: "replace-player-army", armyId: workspace.armies[0].id }]
    }];
    expect(validateMission(mission, workspace, catalog).filter(issue => issue.level === "error")).toEqual([]);

    mission.events[0].actions[0] = { kind: "replace-player-army", armyId: "missing-army" };
    mission.events[0].nodeId = "start";
    const messages = validateMission(mission, workspace, catalog).map(issue => issue.message);
    expect(messages).toContain("Mission event “boss-party”: battle triggers must target a Battle or Boss node.");
    expect(messages).toContain("Mission event “boss-party”: replace-player-army must reference an Army Editor army.");

    mission.events[0].nodeId = battle.id;
    mission.events[0].actions = [{ kind: "grant-token", tokenId: "future-content" }];
    const issues = validateMission(mission, workspace, catalog);
    expect(issues.some(issue => issue.level === "warning" && issue.message.includes("grant-token") && issue.message.includes("preserved in export"))).toBe(true);
  });

  it("flags unknown and mistyped mission event conditions with a value path", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    const battle = mission.floors[0].nodes.find(node => node.kind === "Battle")!;
    mission.events = [{
      id: "conditional", trigger: "before-battle", floorNumber: 1, nodeId: battle.id,
      conditions: [
        { key: "mystery", value: null },
        { key: "floor-n", value: "three" },
        { key: "battle-won", value: "yes" }
      ],
      actions: [{ kind: "replace-player-army", armyId: workspace.armies[0].id }]
    }];
    const errors = validateMission(mission, workspace, catalog).filter(issue => issue.level === "error");
    expect(errors.some(issue => issue.message.includes("mystery") && issue.target === "events.0.conditions.0.value")).toBe(true);
    expect(errors.some(issue => issue.message.includes("floor-n") && issue.target === "events.0.conditions.1.value")).toBe(true);
    expect(errors.some(issue => issue.message.includes("takes no argument") && issue.target === "events.0.conditions.2.value")).toBe(true);

    mission.events[0].conditions = [
      { key: "floor-n", value: 3 },
      { key: "node-kind", value: "Boss" },
      { key: "battle-won", value: null }
    ];
    expect(validateMission(mission, workspace, catalog).filter(issue => issue.level === "error")).toEqual([]);
  });

  it("validates authored board preview units against the runtime unit catalog", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    mission.boardPreviewUnitId = "Peasants/Fighter/1";
    expect(validateMission(mission, workspace, catalog).filter(issue => issue.level === "error")).toEqual([]);

    mission.boardPreviewUnitId = "Missing/Unit/1";
    expect(validateMission(mission, workspace, catalog).map(issue => issue.message))
      .toContain("Choose a board preview unit from the game catalog, or use the selected faction hero.");

    // The wire sentinel for "selected faction hero" is a valid default, never an error.
    mission.boardPreviewUnitId = "none";
    expect(validateMission(mission, workspace, catalog).filter(issue => issue.level === "error")).toEqual([]);
  });

  it("carries data-bind targets on representative issues of every record type", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    mission.settings.startingLives = 0;
    const battle = mission.floors[0].nodes.find(node => node.kind === "Battle")!;
    battle.armyId = "missing-army";
    const missionIssues = validateMission(mission, workspace, catalog);
    expect(missionIssues.find(issue => issue.message.includes("Starting lives must"))?.target).toBe("settings.startingLives");
    expect(missionIssues.find(issue => issue.message.includes("missing Army configuration"))?.target)
      .toBe("floors.0.nodes." + mission.floors[0].nodes.indexOf(battle) + ".armyId");

    const quest = workspace.quests[0];
    quest.definition.title = "";
    expect(validateQuest(quest, workspace, catalog).find(issue => issue.message.includes("Quest title is required."))?.target)
      .toBe("definition.title");

    const dialogue = workspace.dialogues[0];
    dialogue.sequence.nodes[0].segments[0].speakerIds = ["not-a-speaker"];
    expect(validateDialogue(dialogue).find(issue => issue.message.includes("refers to a speaker"))?.target)
      .toBe("nodes.0.segments.0.speakerIds");

    const army = workspace.armies[0];
    army.name = "";
    expect(validateArmy(army, catalog).find(issue => issue.message.includes("Army name is required."))?.target).toBe("name");
  });

  it("requires a configured player faction when mission faction selection is disabled", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    mission.settings.factionSelectionEnabled = false;
    expect(validateMission(mission, workspace, catalog).map(issue => issue.message))
      .toContain("Choose a player faction when faction selection is disabled.");

    mission.settings.playerFactionId = "Peasants";
    expect(validateMission(mission, workspace, catalog).filter(issue => issue.level === "error")).toEqual([]);

    // Unset ("none" sentinel / empty) means the player chooses at run start: valid only with selection enabled.
    mission.settings.playerFactionId = "none";
    expect(validateMission(mission, workspace, catalog).map(issue => issue.message))
      .toContain("Choose a player faction when faction selection is disabled.");
    mission.settings.factionSelectionEnabled = true;
    expect(validateMission(mission, workspace, catalog).filter(issue => issue.level === "error")).toEqual([]);
  });

  it("validates painted multi-cell route paths instead of requiring adjacency", () => {
    const workspace = workspaceFixture();
    const mission = workspace.missions[0];
    const floor = mission.floors[0];
    const boss = floor.nodes.find(node => node.kind === "Boss")!;
    boss.y = 4;
    const route = floor.routes.find(item => item.toNodeId === boss.id && item.fromNodeId === "battle-a-1")!;
    expect(route).toBeTruthy();
    const otherBossRoute = floor.routes.find(item => item.toNodeId === boss.id && item.fromNodeId === "battle-b-1")!;
    otherBossRoute.points = [{ x: 1, y: 2 }, { x: 1, y: 3 }];

    route.points = [{ x: -1, y: 2 }, { x: -1, y: 3 }];
    let messages = validateMission(mission, workspace, catalog).map(issue => issue.message);
    expect(messages.some(message => message.includes("step through neighbouring"))).toBe(false);
    expect(messages.some(message => message.includes("runs through another node"))).toBe(false);

    route.points = [{ x: -1, y: 3 }];
    messages = validateMission(mission, workspace, catalog).map(issue => issue.message);
    expect(messages.some(message => message.includes("step through neighbouring"))).toBe(true);

    route.points = [{ x: 1, y: 1 }];
    messages = validateMission(mission, workspace, catalog).map(issue => issue.message);
    expect(messages.some(message => message.includes("runs through another node"))).toBe(true);
  });

  it("validates exact mission shop inventory against the game catalog and price rules", () => {
    const mission = missionFixture();
    const floor = mission.floors[0];
    const shop = { ...floor.nodes[1], id: "market", label: "Market", kind: "Shop" as const, x: 2, y: 0,
      shopOfferMode: "exact" as const,
      shopOffers: [
        { kind: "Unit" as const, contentId: "Peasants/Fighter/1", price: 15 },
        { kind: "Blessing" as const, contentId: "blessing", price: 9 },
        { kind: "SpellUnlock" as const, contentId: "fireball", price: 7 }
      ] };
    floor.nodes.push(shop);
    let messages = validateMission(mission, workspaceFixture(), catalog).map(issue => issue.message);
    expect(messages.some(message => message.includes("exact shop") || message.includes("shop prices"))).toBe(false);

    shop.shopOffers.pop();
    messages = validateMission(mission, workspaceFixture(), catalog).map(issue => issue.message);
    expect(messages.some(message => message.includes("exact shop “Market”"))).toBe(false);
    shop.shopOffers.push({ kind: "SpellUnlock", contentId: "fireball", price: 7 });

    shop.shopOffers[2].contentId = "missing-spell";
    shop.shopOffers[1].price = -1;
    shop.shopOffers.push({ kind: "Unit", contentId: "Peasants/Fighter/2", price: 0 });
    shop.shopOffers.push({ kind: "Unit", contentId: "Peasants/Fighter/2", price: 0 });
    floor.shopLevel = 5;
    messages = validateMission(mission, workspaceFixture(), catalog).map(issue => issue.message);
    expect(messages.some(message => message.includes("exact shop “Market” needs one to three offers"))).toBe(true);
    expect(messages.some(message => message.includes("unknown SpellUnlock item"))).toBe(true);
    expect(messages.some(message => message.includes("prices must be whole numbers"))).toBe(true);
    expect(messages.some(message => message.includes("shop tier must be a whole number from 1 to 4"))).toBe(true);
  });

  it("reports invalid dialogue targets without warning about linear dialogues", () => {
    const dialogue = dialogueFixture();
    expect(validateDialogue(dialogue).some(issue => issue.level === "warning")).toBe(false);
    dialogue.sequence.nodes[0].actions = [{ label: "Continue", targetNodeId: "missing" }];
    expect(validateDialogue(dialogue).some(issue => issue.message.includes("missing node"))).toBe(true);
  });

  it("reports dialogue identity, speaker, text-speed, and decision errors", () => {
    const dialogue = dialogueFixture();
    dialogue.sequence.sequenceId = " ";
    dialogue.sequence.startNodeId = "missing-start";
    dialogue.sequence.defaultCharactersPerSecond = 0;
    const node = dialogue.sequence.nodes[0];
    node.id = "";
    node.speakers = [
      { id: "same", unitId: "Peasants/Fighter/1", displayName: "A", side: "left", mood: "Normal" },
      { id: "same", unitId: "Peasants/Fighter/1", displayName: "B", side: "left", mood: "Normal" },
      { id: "third", unitId: "Peasants/Fighter/1", displayName: "C", side: "right", mood: "Normal" }
    ];
    node.segments = [{ speakerIds: ["missing-speaker"], text: "" }];
    node.actions = [{ label: "Broken decision", targetNodeId: "missing", decision: { id: " ", label: "Save", outcomeId: "", outcomeLabel: "" } }];

    const messages = validateDialogue(dialogue).map(issue => issue.message);
    expect(messages).toContain("Dialogue ID is required.");
    expect(messages).toContain("Every node needs an ID.");
    expect(messages).toContain("The start node must point to an existing node.");
    expect(messages).toContain("Text speed must be at least 1 character per second.");
    expect(messages).toContain("A dialogue node can use at most two avatar slots.");
    expect(messages).toContain("Use each avatar side only once in a node.");
    expect(messages).toContain("Speaker IDs must be unique within a node.");
    expect(messages).toContain("A text segment refers to a speaker that is not in this node.");
    expect(messages).toContain("A dialogue choice points to a missing node.");
    expect(messages).toContain("A saved decision needs both a decision ID and an outcome ID.");
    expect(messages).not.toContain("No branching choices yet. Add another choice to create a branch.");
  });

  it("warns when lines in one moment switch narrator", () => {
    const dialogue = dialogueFixture();
    const node = dialogue.sequence.nodes[0];
    node.speakers = [
      { id: "elder", unitId: "Peasants/Village Elder/1", displayName: "Elder", side: "left", mood: "Normal" },
      { id: "fighter", unitId: "Peasants/Fighter/1", displayName: "Fighter", side: "right", mood: "Normal" }
    ];
    node.segments = [
      { speakerIds: ["elder"], text: "Hmm." },
      { speakerIds: ["elder"], text: "What?" },
      { speakerIds: ["fighter"], text: "Hello?!" }
    ];
    const issues = validateDialogue(dialogue);
    expect(issues.some(issue => issue.level === "warning"
      && issue.message.includes("changes narrator between lines"))).toBe(true);
    expect(issues.some(issue => issue.level === "error")).toBe(false);
  });

  it("accepts the published character-mission mission shapes that work in game", () => {
    const mission = missionFixture();
    mission.settings.startingSardines = 0;
    mission.events = [
      { id: "intro-lineup", trigger: "mission-start", floorNumber: 0, nodeId: "", actions: [{ kind: "dialogue", sequence: "test-dialogue", timing: "map" }] } as never,
      { id: "add-units", trigger: "battle-won", actions: [{ kind: "grant-blessings", ids: "ed50f643aa02496c8e0ed2d83271b3bc" }, { kind: "restart-battle" }] } as never
    ];
    const startNode = mission.floors[0].nodes.find(node => node.kind === "Start")!;
    startNode.armyId = "none";
    startNode.enemyFactionId = "none";
    const boss = mission.floors[0].nodes.find(node => node.kind === "Boss")!;
    boss.y = 1;

    const issues = validateMission(mission, workspaceFixture(), catalog);
    expect(issues.map(issue => issue.message)).toEqual([]);
  });

  it("still flags genuinely broken mission data", () => {
    const mission = missionFixture();
    mission.settings.startingSardines = -1;
    mission.events = [{
      id: "bad", trigger: "mission-start", floorNumber: 1, nodeId: "missing", actions: [{ kind: "dialogue" }]
    } as never];
    const messages = validateMission(mission, workspaceFixture(), catalog).map(issue => issue.message);
    expect(messages.some(message => message.includes("Starting Sardines"))).toBe(true);
    expect(messages.some(message => message.includes("cannot target a floor or node"))).toBe(true);
    expect(messages.some(message => message.includes("choose a supported trigger"))).toBe(false);

    const broken = missionFixture();
    broken.events = [{ id: "bad-trigger", trigger: "not-a-trigger", actions: [] } as never];
    expect(validateMission(broken, workspaceFixture(), catalog).some(issue => issue.message.includes("choose a supported trigger"))).toBe(true);
  });

  it("validates battle targets and multiple fetch item extension entries", () => {
    const workspace = workspaceFixture();
    const quest = questFixture();
    expect(validateQuest(quest, workspace, catalog).filter(issue => issue.level === "error")).toEqual([]);
    quest.definition.objectiveKind = "Fetch";
    quest.extension.fetchItems = [
      { id: "herb", displayName: "Herb", count: 2 },
      { id: "ore", displayName: "Ore", count: 1 }
    ];
    const issues = validateQuest(quest, workspace, catalog);
    expect(issues.some(issue => issue.level === "warning" && issue.message.includes("one item ID"))).toBe(false);
  });

  it("covers quest-specific setup errors for each objective and timer progress", () => {
    const workspace = workspaceFixture();
    const quest = questFixture();
    quest.definition.objectiveKind = "Escort";
    expect(validateQuest(quest, workspace, catalog).some(issue => issue.message.includes("unit that needs escorting"))).toBe(true);
    quest.definition.objectiveKind = "Fetch";
    quest.definition.itemId = "";
    quest.extension.fetchItems = [];
    expect(validateQuest(quest, workspace, catalog).some(issue => issue.message.includes("at least one item"))).toBe(true);
    quest.definition.objectiveKind = "Battle";
    quest.extension.battleTargets = [];
    expect(validateQuest(quest, workspace, catalog).some(issue => issue.message.includes("battle target"))).toBe(true);
    quest.definition.objectiveKind = "KillCount";
    quest.extension.killCount = { targetKind: "unit", targetId: "missing", count: 0 };
    expect(validateQuest(quest, workspace, catalog).some(issue => issue.message.includes("target from the game unit catalog"))).toBe(true);
    quest.extension.logicKind = "timer-project";
    quest.extension.timer.decisionId = "";
    quest.extension.timer.counterTarget = 0;
    expect(validateQuest(quest, workspace, catalog).some(issue => issue.message.includes("decision ID"))).toBe(true);
  });

  it("reports unsupported quest settings, malformed fetch items, and incomplete timer effects", () => {
    const workspace = workspaceFixture();
    const quest = questFixture();
    Object.assign(quest.definition, {
      id: " ", title: " ", sourceKind: "Unknown", objectiveKind: "Unknown", rewardKind: "Unknown",
      firstFloor: 0, repeatEveryFloors: 0, rewardAmount: -1, sourceSlot: 2, targetNodeKind: ""
    });
    let messages = validateQuest(quest, workspace, catalog).map(issue => issue.message);
    expect(messages).toContain("Quest ID is required.");
    expect(messages).toContain("Quest title is required.");
    expect(messages).toContain("Choose a supported quest source.");
    expect(messages).toContain("Choose a supported objective type.");
    expect(messages).toContain("Choose a supported reward type.");
    expect(messages).toContain("First available floor must be 1 or higher.");
    expect(messages).toContain("Repeat interval must be 1 or higher.");
    expect(messages).toContain("Reward amount cannot be negative.");
    expect(messages).toContain("Source slot must be either Any, 0, or 1.");
    expect(messages).toContain("Choose the target node type.");

    quest.definition.objectiveKind = "Fetch";
    quest.definition.itemId = "";
    quest.extension.fetchItems = [
      { id: "duplicate", displayName: " ", count: 0 },
      { id: "duplicate", displayName: "Useful item", count: 1 }
    ];
    quest.extension.dialogueLinks.offer = "missing-dialogue";
    messages = validateQuest(quest, workspace, catalog).map(issue => issue.message);
    expect(messages).toContain("Fetched item IDs must be unique.");
    expect(messages).toContain("Each fetched item needs a name and generated ID.");
    expect(messages).toContain("Fetched item quantities must be at least 1.");
    expect(messages).toContain("The offer dialogue reference is missing.");

    quest.definition.objectiveKind = "Timer";
    quest.extension.logicKind = "timer-project";
    quest.extension.timer.decisionId = "project";
    quest.extension.timer.counterTarget = 2;
    quest.extension.timer.paymentAmount = 0;
    quest.extension.timer.completionEffects = [{ kind: "unlock-path", targetId: "", label: "Bridge" }];
    quest.extension.dialogueLinks.offer = "test-dialogue";
    messages = validateQuest(quest, workspace, catalog).map(issue => issue.message);
    expect(messages.some(message => message.toLowerCase().includes("runtime support"))).toBe(false);
    expect(messages).toContain("Every completion effect needs a target ID.");
    expect(messages).toContain("The linked dialogue has no matching pay-now decision outcome.");
    expect(messages).toContain("The linked dialogue has no matching wait decision outcome.");
  });

  it("checks workspace-wide duplicate IDs and mission node references", () => {
    const workspace = workspaceFixture();
    workspace.armies.push({ ...workspace.armies[0], key: "second-army" });
    workspace.missions[0].floors[0].nodes[1].armyId = "missing-army";
    const messages = validateWorkspace(workspace, catalog).map(issue => issue.message);
    expect(messages.some(message => message.includes("Army IDs must be unique"))).toBe(true);
    expect(messages.some(message => message.includes("missing Army configuration"))).toBe(true);
  });

  it("checks generated floor limits, custom quest pools, and dangling routes", () => {
    const mission = missionFixture();
    const floor = mission.floors[0];
    floor.mode = "mixed";
    floor.randomSettings.nodeCount = 40;
    floor.questPoolMode = "custom";
    floor.questPoolIds = ["outside-pool"];
    floor.routes.push({ id: "bad", fromNodeId: "start", toNodeId: "missing", oneWay: false });
    const messages = validateMission(mission, workspaceFixture(), catalog).map(issue => issue.message);
    expect(messages.some(message => message.includes("exceed the 30-node floor limit"))).toBe(true);
    expect(messages.some(message => message.includes("outside the mission Quest pool"))).toBe(true);
    expect(messages.some(message => message.includes("no longer exists"))).toBe(true);
  });
});
