export type SourceKind = "QuestGiver" | "Letter" | "Item";
export type ObjectiveKind = "Escort" | "Fetch" | "Battle" | "ClearFloor" | "Timer" | "KillCount" | "ReachNode";
export type RewardKind = "Sardines" | "ExtraLife" | "Blessing";
export type TextSpeed = "default" | "fast" | "slow";
export type FaceMood = "Normal" | "Cute" | "Sleeping" | "Hurt" | "Confused" | "Mad";

/** Editor speed setting: named preset plus optional exact characters-per-second override. */
export interface DialogueSpeedSetting {
  preset?: string;
  charactersPerSecond?: number;
  cadence?: unknown[];
}

export interface DialogueSpeaker {
  id: string;
  unitId: string;
  displayName: string;
  side: "left" | "right";
  mood: FaceMood | string;
  defaultSpeed?: DialogueSpeedSetting;
  defaultFace?: string;
  defaultIdleAnim?: string;
  defaultAnimSpeed?: number;
  defaultVoiceEvent?: string;
  defaultVoicePitch?: number;
}

export interface DialogueSegment {
  speakerIds: string[];
  text: string;
  speed?: DialogueSpeedSetting;
  face?: string;
  anim?: string;
  idleAnim?: string;
  animLoop?: boolean;
  animSpeed?: number;
  voiceEvent?: string;
  voicePitch?: number;
  vfx?: string;
  vfxLoop?: boolean;
}

export interface DialogueDecision {
  id: string;
  label: string;
  outcomeId: string;
  outcomeLabel: string;
}

export interface DialogueAction {
  label: string;
  targetNodeId: string;
  decision?: DialogueDecision;
}

export interface DialogueNode {
  id: string;
  headline: string;
  /** Workspace-only editor name. Runtime headline remains the in-game speaker label. */
  editorLabel?: string;
  /** Workspace-only position used by the guided dialogue graph. */
  editorPosition?: { x: number; y: number; reverse?: boolean };
  textSpeed: TextSpeed | string;
  /** Exact structured-speed value preserved across editing. */
  originalTextSpeed?: number;
  speakers: DialogueSpeaker[];
  segments: DialogueSegment[];
  /** Label for the guaranteed single Continue button when no explicit choices exist. */
  continueLabel?: string;
  /** Workspace-only explicit destination for the implicit Continue route. */
  continueTargetNodeId?: string;
  actions: DialogueAction[];
}

export interface DialogueSequence {
  schemaVersion: 1;
  sequenceId: string;
  startNodeId: string;
  pauseMode: "pause" | "continue";
  defaultCharactersPerSecond: number;
  nodes: DialogueNode[];
}

export interface AdventureQuestDefinition {
  id: string;
  title: string;
  description: string;
  sourceKind: SourceKind | string;
  sourceSlot: number;
  firstFloor: number;
  repeatEveryFloors: number;
  priority: number;
  objectiveKind: ObjectiveKind | string;
  targetNodeKind: string;
  targetFloorOffset: number;
  escortUnitId: string;
  itemId: string;
  speakerUnitId: string;
  /** "" inherits speakerUnitId; "none" hides the node miniature. */
  mapNarratorUnitId?: string;
  speakerName: string;
  offerText: string;
  activeText: string;
  acceptLabel: string;
  declineLabel: string;
  /** Skip accept/decline and auto-accept after the offer dialogue. */
  autoAccept: boolean;
  rewardKind: RewardKind | string;
  rewardAmount: number;
  rewardContentId: string;
  /** Defaults carried into generated quest dialogue nodes. */
  speakerSpeed?: DialogueSpeedSetting;
  speakerFace?: string;
  speakerIdleAnim?: string;
  speakerAnimSpeed?: number;
}

export type CompletionEffectKind = "play-event" | "unlock-path" | "unlock-shop-item";

export interface CompletionEffect {
  kind: CompletionEffectKind;
  targetId: string;
  label: string;
}

export interface DialogueLinks {
  offer: string;
  active: string;
  completion: string;
  failure: string;
}

export interface TimerQuestLogic {
  decisionId: string;
  payOutcomeId: string;
  waitOutcomeId: string;
  counterId: string;
  counterTarget: number;
  counterLabel: string;
  countEvent: "any-battle-completed" | "battle-won";
  paymentResource: "Sardines";
  paymentAmount: number;
  paymentCompletesImmediately: boolean;
  completionEffects: CompletionEffect[];
}

export interface QuestExtension {
  schemaVersion: 1;
  dialogueLinks: DialogueLinks;
  logicKind: "standard" | "timer-project";
  timer: TimerQuestLogic;
  completionEffects: CompletionEffect[];
  fetchItems: FetchItem[];
  battleTargets: BattleTarget[];
  killCount: KillCountObjective | null;
  minimumNodeDistances: MinimumNodeDistanceRule[];
}

export interface FetchItem {
  id: string;
  displayName: string;
  count: number;
}

export interface BattleTarget {
  id: string;
  label: string;
  nodeKind: string;
  floorOffset: number;
  armyId: string;
}

export type KillCountTargetKind = "unit" | "faction" | "building-faction";

export interface KillCountObjective {
  targetKind: KillCountTargetKind;
  targetId: string;
  count: number;
}

export interface MinimumNodeDistanceRule {
  id: string;
  fromNodeKind: string;
  toNodeKind: string;
  minimumHops: number;
}

export interface ArmyUnitPlacement {
  id: string;
  unitId: string;
  x: number;
  y: number;
  spellIds: string[];
}

export interface ArmyCellBlessingPick {
  rootId: string;
  lane: number;
  cells: Array<{ x: number; y: number }>;
  locked: boolean;
  baneCells: Array<{ x: number; y: number }>;
}

/**
 * Localized variants preserved through the editor, keyed by draft field path
 * (quest: "definition.title"; dialogue: "nodes.0.segments.1.text";
 * mission: "floors.0.nodes.2.label"; workspace shop pools: "shopPools.<id>.name").
 * The default-language text stays in the plain record fields; translations live
 * here and merge back on save/export. Edited only through Advanced-mode extra
 * inputs (see ADR-0007) — externally authored locales survive round-trips.
 */
export type RecordLocales = Record<string, Record<string, string>>;

export interface ArmyRecord {
  key: string;
  id: string;
  idAuto?: boolean;
  name: string;
  previewFloor: number;
  units: ArmyUnitPlacement[];
  spellIds: string[];
  blessingIds: string[];
  cellBlessingPicks?: ArmyCellBlessingPick[];
  hidden?: boolean;
  locales?: RecordLocales;
}

export type AdventureNodeKind = "Start" | "Battle" | "Reward" | "Boss" | "Quest" | "Shop" | "End";
export type MissionFloorMode = "authored" | "random" | "mixed";
export type MissionRewardKind = "Sardines" | "ExtraLife" | "Blessing" | "UnitUnlock" | "ShopLevelUnlock" | "SpellUnlock" | "UnitReward";
export type MissionShopOfferKind = "Unit" | "Blessing" | "Research" | "SpellUnlock";

export interface MissionShopOffer {
  kind: MissionShopOfferKind;
  contentId: string;
  price: number;
}

export interface ShopPoolDefinition {
  id: string;
  name: string;
  kinds: MissionShopOfferKind[];
  exactOffers?: MissionShopOffer[];
}

export interface MissionNode {
  id: string;
  label: string;
  kind: AdventureNodeKind;
  x: number;
  y: number;
  armyId: string;
  questId: string;
  enemyFactionId: string;
  rewardKind: MissionRewardKind;
  rewardAmount: number;
  rewardContentId: string;
  shopOfferMode: "generated" | "exact";
  shopOffers: MissionShopOffer[];
  shopPoolId?: string;
  battleShopEnabled?: boolean;
  shopPoolMode?: "inherit" | "mission" | "custom" | "exact";
  shopPoolKinds?: MissionShopOfferKind[];
  shopLevel?: number;
}

export interface MissionRoutePoint {
  x: number;
  y: number;
}

export interface MissionRoute {
  id: string;
  fromNodeId: string;
  toNodeId: string;
  oneWay: boolean;
  /** Painted intermediate cells (excluding endpoints) for routes spanning more than one step. */
  points?: MissionRoutePoint[];
}

export interface MissionRandomFloorSettings {
  nodeCount: number;
  questNodeCount: number;
  shopNodeCount: number;
}

export interface MissionFloor {
  id: string;
  number: number;
  mode: MissionFloorMode;
  questPoolMode: "mission" | "custom";
  questPoolIds: string[];
  /** Pools available to generated shops on this floor, or inherited from mission settings. */
  shopPoolMode: "mission" | "custom";
  shopPoolKinds: MissionShopOfferKind[];
  /** Adventure shop tier available on this floor; capped by game progression at tier 4. */
  shopLevel: number;
  randomSettings: MissionRandomFloorSettings;
  /** Integer Adventure-map coordinates. Neighbouring nodes use the game's 8-direction grid. */
  nodes: MissionNode[];
  routes: MissionRoute[];
}

export interface MissionSettings {
  startingLives: number;
  startingSardines: number;
  startingNodeCount: number;
  playerFactionId: string;
  /** Whether the player chooses a faction when starting this mission. */
  factionSelectionEnabled: boolean;
  battleShopEnabled: boolean;
  /** Offer categories used by generated Adventure map shops. */
  shopPoolKinds: MissionShopOfferKind[];
  questNodeCountPerRandomFloor: number;
  shopNodeCountPerRandomFloor: number;
  nodeGrowthPerFloor: number;
  continueWithGeneratedFloors: boolean;
  /** Master switch for the default Sardine payout on generated reward nodes. */
  sardinePayoutEnabled: boolean;
  sardinePayoutBase: number;
  sardinePayoutPerFloor: number;
  /** Whether generated reward nodes can offer blessings. */
  blessingsEnabled: boolean;
  /** Whether the player's army is restored after a lost battle. */
  restoreArmyAfterLoss: boolean;
}

export type MissionEventTrigger = "mission-start" | "before-battle" | "after-battle" | "battle-lost" | "node-cleared";

/** Unknown action fields are retained so the mission action list can grow without losing imported data. */
export interface MissionEventAction {
  kind: string;
  [field: string]: unknown;
}

export interface ReplacePlayerArmyMissionEventAction extends MissionEventAction {
  kind: "replace-player-army";
  armyId: string;
}

export interface MissionEvent {
  id: string;
  trigger: MissionEventTrigger;
  /** Omit to apply a node/battle trigger to matching nodes on every floor. */
  floorNumber?: number;
  /** Omit to apply a node/battle trigger to all matching nodes on the selected floor scope. */
  nodeId?: string;
  actions: MissionEventAction[];
  /** Preserved structured-event data; the classic editor does not expose these fields. */
  conditions?: Array<{ key: string; value?: unknown }>;
  oneShot?: string;
}

export interface MissionRecord {
  key: string;
  id: string;
  idAuto?: boolean;
  name: string;
  description: string;
  /** Optional unit shown as the player's character on the Adventure board; empty uses the faction hero. */
  boardPreviewUnitId?: string;
  /** Selected reusable quest definitions available to Quest nodes in this mission. */
  questIds: string[];
  floors: MissionFloor[];
  events: MissionEvent[];
  settings: MissionSettings;
  hidden?: boolean;
  locales?: RecordLocales;
}

export interface ArmyCatalogLevel {
  id: string;
  name: string;
  level: number;
  description?: string;
  tier?: number;
  previewImage?: string;
  footprint?: { width: number; height: number };
  stats?: ArmyCatalogCombatStats;
}

export interface ArmyCatalogCombatStats {
  maxHealth?: number;
  maxMana?: number;
  manaRegen?: number;
  attackDamage?: number;
  attackSpeed?: number;
  attackRange?: number;
  minAttackRange?: number;
  critChance?: number;
  spellPower?: number;
  armorResist?: number;
  magicResist?: number;
  movementSpeed?: number;
}

export interface ArmyCatalogUnit {
  id: string;
  name: string;
  factionId: string;
  faction: string;
  levels: ArmyCatalogLevel[];
}

export interface ArmyCatalogAbility {
  id: string;
  name: string;
  level?: number;
  description?: string;
  tier?: number;
  manaCost?: number;
  coinCost?: number;
  healthCost?: number;
  cooldown?: number;
  maxTargets?: number;
  family?: "stat" | "cell" | "economy" | "grid";
  isCurse?: boolean;
  isAdventureOnly?: boolean;
  mechanics?: Record<string, unknown>;
  sourceHash?: string;
}

export interface ArmyCatalog {
  schemaVersion: 1;
  gridSizes: Array<{ minFloor: number; width: number; height: number }>;
  units: ArmyCatalogUnit[];
  buildings: ArmyCatalogUnit[];
  factions: Array<{ id: string; name: string }>;
  spells: ArmyCatalogAbility[];
  blessings: ArmyCatalogAbility[];
  curses?: ArmyCatalogAbility[];
}

export interface QuestRecord {
  key: string;
  idAuto?: boolean;
  definition: AdventureQuestDefinition;
  extension: QuestExtension;
  /** Additional dialogue links per slot preserved from the structured draft. */
  extraDialogueLinks?: Partial<Record<"offer" | "active" | "completion" | "failure", string[]>>;
  /** True when the structured draft had no authored kill-count objective. */
  killCountWasNull?: boolean;
  hidden?: boolean;
  locales?: RecordLocales;
}

export interface DialogueRecord {
  key: string;
  sequenceIdAuto?: boolean;
  sequence: DialogueSequence;
  hidden?: boolean;
  locales?: RecordLocales;
}

export interface Workspace {
  schemaVersion: 1;
  dialogues: DialogueRecord[];
  quests: QuestRecord[];
  armies: ArmyRecord[];
  missions: MissionRecord[];
  selectedType: "dialogue" | "quest" | "army" | "mission" | null;
  selectedKey: string | null;
  activeNodeId: string | null;
  /** Reusable shop pools defined for this set. */
  shopPools?: ShopPoolDefinition[];
  /** Localized variants for workspace-level fields (shop pool names), keyed as on records. */
  locales?: RecordLocales;
  setHidden?: boolean;
  /** Preview-only index of the current line inside a multi-line moment. */
  previewLineIndex?: number;
}

export interface UnitRosterEntry {
  id: string;
  displayName: string;
  faction: string;
  /** Army catalog progression level; used to distinguish character forms in pickers. */
  level?: number;
  portrait?: string;
  portraitCaptures?: Partial<Record<FaceMood, string>>;
  moods: FaceMood[];
}

export interface UnitRoster {
  schemaVersion: 1;
  rosterVersion: string;
  source: string;
  units: UnitRosterEntry[];
}

export const DEFAULT_MOODS: FaceMood[] = [
  "Normal",
  "Cute",
  "Sleeping",
  "Hurt",
  "Confused",
  "Mad"
];

export const DEFAULT_QUEST: AdventureQuestDefinition = {
  id: "",
  title: "",
  description: "",
  sourceKind: "QuestGiver",
  sourceSlot: -1,
  firstFloor: 1,
  repeatEveryFloors: 1,
  priority: 0,
  objectiveKind: "Battle",
  targetNodeKind: "Battle",
  targetFloorOffset: 0,
  escortUnitId: "",
  itemId: "",
  speakerUnitId: "",
  mapNarratorUnitId: "",
  speakerName: "",
  offerText: "",
  activeText: "",
  acceptLabel: "Accept",
  declineLabel: "Decline",
  autoAccept: false,
  rewardKind: "Sardines",
  rewardAmount: 10,
  rewardContentId: ""
};

export function createKey(prefix: string): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
  return prefix + "-" + random;
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function slugBase(value: string, fallback: string): string {
  return slugify(value) || fallback;
}

/** Slug-based unique ID: slugified value, numeric suffix on collision. */
export function uniqueId(value: string, existing: string[], fallback: string): string {
  const base = slugBase(value, fallback);
  let candidate = base;
  let suffix = 2;
  while (existing.includes(candidate)) {
    candidate = base + "-" + suffix;
    suffix += 1;
  }
  return candidate;
}

export function dialogueActionsForNode(sequence: DialogueSequence, node: DialogueNode): DialogueAction[] {
  if (node.actions.length > 0) return node.actions;
  const index = sequence.nodes.indexOf(node);
  return [{
    label: node.continueLabel?.trim() || "Continue",
    targetNodeId: node.continueTargetNodeId ?? sequence.nodes[index + 1]?.id ?? ""
  }];
}

export function dialogueMomentName(sequence: DialogueSequence, node: DialogueNode): string {
  const customName = node.editorLabel?.trim();
  if (customName) return customName;
  const index = sequence.nodes.indexOf(node);
  return "Moment " + (index >= 0 ? index + 1 : 1);
}

export function emptyTimerLogic(): TimerQuestLogic {
  return {
    decisionId: "",
    payOutcomeId: "pay-now",
    waitOutcomeId: "wait",
    counterId: "battle-count",
    counterTarget: 3,
    counterLabel: "Completed battles",
    countEvent: "any-battle-completed",
    paymentResource: "Sardines",
    paymentAmount: 15,
    paymentCompletesImmediately: true,
    completionEffects: []
  };
}

export function emptyQuestExtension(): QuestExtension {
  return {
    schemaVersion: 1,
    dialogueLinks: { offer: "", active: "", completion: "", failure: "" },
    logicKind: "standard",
    timer: emptyTimerLogic(),
    completionEffects: [],
    fetchItems: [],
    battleTargets: [],
    killCount: null,
    minimumNodeDistances: []
  };
}
