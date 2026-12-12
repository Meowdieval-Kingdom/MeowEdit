import { armyFootprint, armyGridSize, resolveArmyLevel, type ArmyCatalogKind } from "./army-catalog";
import { escapeHtml, inputField, checkboxField, pickerField, actionButton, sortedBlessings, renderAdvancedSectionNav, renderWorkflowFooter, renderGuidedEditorHeader } from "./fields";
import type { ArmyCatalog, ArmyCatalogAbility, ArmyCatalogLevel, ArmyCatalogUnit, ArmyRecord, ArmyUnitPlacement, UnitRoster } from "./model";
import type { ArmyAbilityFilters, ArmyAbilityKind, ArmyAbilitySelections, EditorMode, RelatedEditorReturnState } from "./view";
import { reviewList } from "./quest-view";
import { setGuidedFinalStepActive, guidedContextUnmuted } from "./fields";

const armyStats: Array<[keyof NonNullable<ArmyCatalogLevel["stats"]>, string]> = [
  ["maxHealth", "Health"], ["maxMana", "Mana"], ["manaRegen", "Mana regen"], ["attackDamage", "Attack"],
  ["attackSpeed", "Attack speed"], ["attackRange", "Range"], ["minAttackRange", "Min. range"], ["critChance", "Critical chance"],
  ["spellPower", "Spell power"], ["armorResist", "Armor"], ["magicResist", "Magic resist"], ["movementSpeed", "Movement"]
];

const defaultArmyAbilityFilters: ArmyAbilityFilters = { spells: "all", blessings: "all", curses: "all" };
const defaultArmyAbilitySelections: ArmyAbilitySelections = { spells: "", blessings: "", curses: "" };

export function armyLevelMarkup(entity: ArmyCatalogUnit | undefined, level: ArmyCatalogLevel | undefined, kind: ArmyCatalogKind, portrait?: string): string {
  if (!entity || !level) return '<div class="army-preview-empty">Choose a unit or building to see its stats.</div>';
  const metrics = armyStats.map(([key, label]) => {
    const value = level.stats?.[key];
    return value === undefined ? "" : '<div><dt>' + label + '</dt><dd>' + escapeHtml(key === "critChance" ? Math.round(value * 100) + "%" : value) + '</dd></div>';
  }).join("");
  const footprint = level.footprint ?? { width: 1, height: 1 };
  const artwork = portrait
    ? '<img src="' + escapeHtml(portrait) + '" alt="' + escapeHtml(entity.name) + ' preview" loading="lazy">'
    : '<div class="army-preview-placeholder" aria-label="No captured preview for ' + escapeHtml(entity.name) + '"><span>' + escapeHtml(entity.name.slice(0, 1)) + '</span><small>Preview not captured</small></div>';
  return '<article class="army-stats-card"><header><div><span class="eyebrow">' + (kind === "buildings" ? "BUILDING" : "UNIT") + ' · LEVEL ' + level.level + '</span><h3>' + escapeHtml(entity.name) + '</h3><small>' + escapeHtml(entity.faction) + (level.tier ? ' · Tier ' + level.tier : "") + '</small></div><span class="army-footprint-badge">' + footprint.width + ' × ' + footprint.height + '</span></header>' +
    '<div class="army-stats-body"><figure class="army-stats-portrait">' + artwork + '</figure><div class="army-stats-details">' + (level.description ? '<p class="army-stat-description">' + escapeHtml(level.description) + '</p>' : "") + (metrics ? '<dl class="army-stat-grid">' + metrics + '</dl>' : "") + '</div></div></article>';
}

export function armyLevelPreviewPath(entityId: string, level: ArmyCatalogLevel | undefined, kind: ArmyCatalogKind, roster: UnitRoster): string | undefined {
  if (level?.previewImage) return level.previewImage;
  const exact = roster.units.find(item => item.id === entityId)?.portrait;
  if (exact) return exact;
  const rootId = entityId.replace(/\/\d+$/, "/1");
  return kind === "units" ? roster.units.find(item => item.id === rootId)?.portrait : undefined;
}

export function renderArmyEntityPreview(catalog: ArmyCatalog, entityId: string, levelNumber: number, kind: ArmyCatalogKind, roster: UnitRoster = { schemaVersion: 1, rosterVersion: "", source: "", units: [] }): string {
  const entity = catalog[kind].find(item => item.id === entityId);
  const level = entity?.levels.find(item => item.level === levelNumber) ?? entity?.levels[0];
  return armyLevelMarkup(entity, level, kind, armyLevelPreviewPath(entityId, level, kind, roster));
}

export function renderArmyAbilityPreview(catalog: ArmyCatalog, abilityId: string, kind: "spells" | "blessings" | "curses"): string {
  const entries = kind === "spells" ? catalog.spells : kind === "curses" ? catalog.curses ?? [] : [...catalog.blessings, ...(catalog.curses ?? [])];
  const ability = entries.find(item => item.id === abilityId);
  if (!ability) return '<div class="army-preview-empty">Choose a ' + (kind === "spells" ? "spell" : kind === "curses" ? "curse" : "blessing") + ' to preview its effect.</div>';
  const details = [ability.level ? "Level " + ability.level : "", ability.tier ? "Tier " + ability.tier : "",
    ability.isAdventureOnly ? "Adventure only" : "",
    (ability.manaCost ?? 0) > 0 ? ability.manaCost + " mana" : "", (ability.coinCost ?? 0) > 0 ? ability.coinCost + " coins" : "",
    (ability.healthCost ?? 0) > 0 ? ability.healthCost + " health" : "", (ability.cooldown ?? 0) > 0 ? ability.cooldown + "s cooldown" : "",
    ability.maxTargets ? "Up to " + ability.maxTargets + " targets" : ""].filter(Boolean).join(" · ");
  const mechanics = ability.mechanics ?? {};
  const family = ability.family === "cell" ? "Field · " + battlefieldTargetSummary(ability) : ability.family === "grid" ? "Grid · " + String(mechanics.effect ?? "") : ability.family === "economy" ? "Economy" : "";
  const cellEffect = mechanics.effect && typeof mechanics.effect === "object" ? mechanics.effect as { name?: string; description?: string } : undefined;
  const baneEffect = mechanics.baneEffect && typeof mechanics.baneEffect === "object" ? mechanics.baneEffect as { name?: string; description?: string } : undefined;
  const effectDetails = ability.family === "cell" ? '<div class="army-cell-effect-summary"><strong>' + escapeHtml(family) + '</strong>' +
    (cellEffect?.description ? '<span>Effect · ' + escapeHtml(cellEffect.description) + '</span>' : "") +
    (baneEffect?.description ? '<span>Bane · ' + escapeHtml(baneEffect.description) + '</span>' : "") +
    (mechanics.rangedOnly === true ? '<span>Ranged units only</span>' : "") + '</div>' : "";
  const hasLanePicker = String(mechanics.rule) === "PickedColumn" || String(mechanics.baneRule) === "PickedColumn";
  const hasCellPicker = String(mechanics.rule) === "RandomCells" || String(mechanics.baneRule) === "RandomCells";
  const targetingAction = ability.family === "cell" && kind !== "spells" && (hasLanePicker || hasCellPicker)
    ? actionButton("add-configure-battlefield-effect", hasLanePicker ? "Choose lane" : "Choose fields", "button button-small army-ability-configure", ' data-ability-id="' + escapeHtml(ability.id) + '" data-kind="' + kind + '" aria-label="Add and choose affected ' + (hasLanePicker ? "lane" : "fields") + ' for ' + escapeHtml(ability.name) + '"')
    : "";
  return '<article class="army-ability-preview' + (ability.isCurse ? ' is-curse' : '') + '"><div class="army-ability-preview-heading"><strong>' + escapeHtml(ability.name) + (ability.isCurse ? ' <small>Curse</small>' : '') + '</strong>' + targetingAction + '</div>' + (details ? '<span>' + escapeHtml(details) + '</span>' : "") +
    '<p>' + escapeHtml(ability.description || "No effect description is available in the game catalog.") + '</p>' + effectDetails + '</article>';
}

export function armyAbilityChip(catalog: ArmyCatalog, id: string, index: number, kind: "spell" | "blessing" | "curse" | "unit-spell"): string {
  const ability = (kind === "blessing" ? [...catalog.blessings, ...(catalog.curses ?? [])] : kind === "curse" ? catalog.curses ?? [] : catalog.spells).find(item => item.id === id);
  const action = kind === "blessing" || kind === "curse" ? "remove-army-blessing" : kind === "unit-spell" ? "remove-army-unit-spell" : "remove-army-spell";
  const area = ability ? battlefieldTargetSummary(ability) : null;
  const title = [ability?.description, ability?.tier ? "Tier " + ability.tier : "", ability?.level ? "Level " + ability.level : "",
    ability?.manaCost ? "Mana " + ability.manaCost : "", ability?.coinCost ? "Coins " + ability.coinCost : "",
    ability?.healthCost ? "Health " + ability.healthCost : "", ability?.cooldown ? "Cooldown " + ability.cooldown + "s" : "",
    ability?.maxTargets ? "Max targets " + ability.maxTargets : "", area ?? ""].filter(Boolean).join("\n");
  const name = escapeHtml(ability?.name ?? id);
  const label = '<button type="button" class="army-chip-select" data-action="' + (area ? "configure-battlefield-effect" : "select-army-ability") + '" data-kind="' + (kind === "spell" || kind === "unit-spell" ? "spells" : kind === "curse" ? "curses" : "blessings") + '" data-ability-id="' + escapeHtml(id) + '" aria-label="View or edit ' + name + (area ? ': ' + escapeHtml(area) : "") + '" title="' + escapeHtml(area ? "Configure battlefield fields" : "View ability details") + '"><span>' + name + '</span>' + (area ? '<small class="army-chip-area">' + escapeHtml(area) + '</small>' : '') + '</button>';
  return '<span class="army-chip" title="' + escapeHtml(title || "No effect description is available in the game catalog.") + '" tabindex="0">' + label +
    (ability?.level && ability.level > 1 ? ' <small>Lv ' + ability.level + '</small>' : "") +
    actionButton(action, "×", "chip-remove", ' data-index="' + index + '" aria-label="Remove ' + name + '"') + '</span>';
}

export function renderArmyGrid(record: ArmyRecord, size: { width: number; height: number }, catalog: ArmyCatalog, roster: UnitRoster, selectedId: string | null): string {
  const visualWidth = Math.max(5, size.width, ...record.units.map(unit => unit.x + armyFootprint(catalog, unit.unitId).width));
  const visualHeight = Math.max(5, size.height, ...record.units.map(unit => unit.y + armyFootprint(catalog, unit.unitId).height));
  const cells = Array.from({ length: visualWidth * visualHeight }, (_, index) => {
    const x = index % visualWidth, y = Math.floor(index / visualWidth), active = x < size.width && y < size.height;
    const occupied = record.units.some(unit => { const fp = armyFootprint(catalog, unit.unitId); return x >= unit.x && x < unit.x + fp.width && y >= unit.y && y < unit.y + fp.height; });
    return '<button type="button" class="army-grid-cell' + (active ? " is-active" : " is-outside") + (occupied ? " is-covered" : "") + '" data-action="place-army-unit" data-army-cell data-x="' + x + '" data-y="' + y + '" style="grid-column:' + (x + 1) + ';grid-row:' + (y + 1) + '"' + (!active || occupied ? " disabled" : "") + ' aria-label="Grid cell ' + (x + 1) + ', ' + (y + 1) + '">' + (active && !occupied ? '<span class="army-cell-plus">+</span>' : active ? "" : '<span class="army-cell-lock">·</span>') + '</button>';
  }).join("");
  const tiles = record.units.map(unit => {
    const resolved = resolveArmyLevel(catalog, unit.unitId), fp = armyFootprint(catalog, unit.unitId);
    const portrait = armyLevelPreviewPath(unit.unitId, resolved?.level, resolved?.kind ?? "units", roster);
    const name = resolved?.entity.name ?? "Unknown unit";
    const title = (resolved ? name : "Unknown unit “" + unit.unitId + "” — choose a catalog unit")
      + (resolved?.kind === "buildings" ? " · Building" : "") + " · " + fp.width + " × " + fp.height
      + " · Cell " + (unit.x + 1) + ", " + (unit.y + 1);
    return '<button type="button" class="army-grid-placement' + (selectedId === unit.id ? " is-selected" : "")
      + (resolved ? "" : " is-invalid") + '" data-action="select-army-placement" data-placement-id="' + escapeHtml(unit.id)
      + '" data-army-placement style="grid-column:' + (unit.x + 1) + ' / span ' + fp.width + ';grid-row:' + (unit.y + 1) + ' / span ' + fp.height
      + '" title="' + escapeHtml(title) + '" aria-label="' + escapeHtml(title + ". Drag to move or swap positions, or use the arrow buttons in the lineup list to nudge it.") + '">'
      + (portrait ? '<img src="' + escapeHtml(portrait) + '" alt="">' : '<span class="army-unit-initial">?</span>')
      + '<strong>' + escapeHtml(name) + '</strong><small>' + (resolved
        ? (resolved.kind === "buildings" ? "Building · " : "") + 'Lv ' + (resolved.level.level ?? "?") + ' · ' + fp.width + '×' + fp.height
        : escapeHtml(unit.unitId) + ' · pick a unit') + '</small></button>';
  }).join("");
  return '<div class="army-grid" data-army-grid role="group" aria-label="Enemy battle grid" style="--army-grid-columns:' + visualWidth + ';--army-grid-rows:' + visualHeight + '">' + cells + tiles + '</div>';
}

export function renderArmyPlacementList(record: ArmyRecord, catalog: ArmyCatalog, selectedId: string | null): string {
  const rows = record.units.map((unit, index) => {
    const resolved = resolveArmyLevel(catalog, unit.unitId), fp = armyFootprint(catalog, unit.unitId);
    return '<div class="army-unit-row' + (unit.id === selectedId ? " is-selected" : "") + (resolved ? "" : " is-invalid") + '"><button type="button" data-action="select-army-placement" data-placement-id="' + escapeHtml(unit.id) + '"><span>' + String(index + 1).padStart(2, "0") + '</span><strong>' + escapeHtml(resolved?.entity.name ?? "Unknown unit") + '</strong><small>' + (resolved
      ? (resolved.kind === "buildings" ? "Building · " : "") + 'Lv ' + (resolved.level.level ?? "?") + ' · ' + fp.width + "×" + fp.height + ' · ' + (unit.x + 1) + ',' + (unit.y + 1)
      : escapeHtml(unit.unitId) + ' · pick a unit') + '</small></button>' +
      actionButton("remove-army-placement", "×", "icon-button", ' data-placement-id="' + escapeHtml(unit.id) + '" aria-label="Remove from army" title="Remove from army"') +
      (unit.id === selectedId
        ? '<span class="army-nudge" role="group" aria-label="Move selected unit">' +
          actionButton("nudge-army-placement", "←", "army-nudge-button", ' data-placement-id="' + escapeHtml(unit.id) + '" data-dx="-1" data-dy="0" aria-label="Move left" title="Move left"') +
          actionButton("nudge-army-placement", "↑", "army-nudge-button", ' data-placement-id="' + escapeHtml(unit.id) + '" data-dx="0" data-dy="-1" aria-label="Move up" title="Move up"') +
          actionButton("nudge-army-placement", "↓", "army-nudge-button", ' data-placement-id="' + escapeHtml(unit.id) + '" data-dx="0" data-dy="1" aria-label="Move down" title="Move down"') +
          actionButton("nudge-army-placement", "→", "army-nudge-button", ' data-placement-id="' + escapeHtml(unit.id) + '" data-dx="1" data-dy="0" aria-label="Move right" title="Move right"') +
          '</span>'
        : "") + '</div>';
  }).join("");
  return '<div class="army-unit-list"><h3>Army lineup <span>' + record.units.length + '</span></h3>' + (rows || '<p class="army-empty">No units or buildings added yet.</p>') + '</div>';
}

export function renderArmyPicker(catalog: ArmyCatalog, kind: ArmyCatalogKind, placement: ArmyUnitPlacement | undefined, roster: UnitRoster): string {
  const picked = placement ? resolveArmyLevel(catalog, placement.unitId) : undefined;
  const actualKind = kind, entries = catalog[actualKind];
  const entity = entries.find(item => item.id === picked?.entity.id) ?? entries[0], levelNumber = picked?.level.level ?? entity?.levels[0]?.level ?? 1;
  const levels = entity?.levels.map(item => [String(item.level), "Level " + item.level] as [string, string]) ?? [];
  return '<section class="army-picker-section"><div class="army-catalog-tabs" role="group" aria-label="Catalog type">' +
    actionButton("army-catalog-kind", "Units", "army-catalog-tab" + (actualKind === "units" ? " is-active" : ""), ' data-kind="units" aria-pressed="' + (actualKind === "units") + '"') +
    actionButton("army-catalog-kind", "Buildings", "army-catalog-tab" + (actualKind === "buildings" ? " is-active" : ""), ' data-kind="buildings" aria-pressed="' + (actualKind === "buildings") + '"') + '</div>' +
    (entries.length ? '<div class="form-grid">' + pickerField("army-unit-picker", actualKind === "buildings" ? "Building" : "Unit", entity?.id ?? "", entries.map(item => [item.id, item.name + " · " + item.faction] as [string, string])) +
      pickerField("army-level-picker", "Level", levelNumber, levels) + '</div><div id="army-entity-preview">' + renderArmyEntityPreview(catalog, entity?.id ?? "", levelNumber, actualKind, roster) + '</div>' +
      '<div class="army-picker-actions">' + actionButton("add-selected-army-unit", "＋ Add to army", "button button-primary") + (placement ? actionButton("replace-army-placement", "Replace selected field", "button button-outline") : "") + '</div>' :
      '<p class="army-empty">No ' + actualKind + ' are present in the game catalog.</p>') + '</section>';
}

/** Spell mechanics can grant a named blessing; surface its description as a tooltip. */

export function spellBlessingTooltip(catalog: ArmyCatalog, spell: ArmyCatalogAbility): string {
  const mechanics = spell.mechanics as { abilityData?: { abilityname?: string } } | undefined;
  const name = mechanics?.abilityData?.abilityname;
  if (!name) return "";
  const blessing = catalog.blessings.find(item => item.name === name || item.id === name);
  if (!blessing?.description) return "";
  return "Grants " + blessing.name + ": " + blessing.description.replace(/<[^>]+>/g, "");
}

export function renderArmyAbilityPicker(catalog: ArmyCatalog, kind: "spells" | "blessings" | "curses", ids: string[], sourceIds: string[] = ids, filter: "all" | "field" = "all", selectedId = ""): string {
  const entries = kind === "spells" ? catalog.spells : kind === "curses" ? catalog.curses ?? [] : sortedBlessings(catalog);
  const assignedIds = ids.filter(id => entries.some(entry => entry.id === id));
  const chips = assignedIds.map(id => armyAbilityChip(catalog, id, sourceIds.indexOf(id), kind === "spells" ? "spell" : kind === "curses" ? "curse" : "blessing")).join("");
  const fieldEntries = entries.filter(item => battlefieldTargetSummary(item));
  const visibleEntries = filter === "field" ? fieldEntries : entries;
  const options = visibleEntries.map(item => [item.id, item.name + (item.level && (kind !== "spells" || item.level > 1) ? " · Level " + item.level : "") +
    (item.isAdventureOnly ? " · Adventure only" : "") + (battlefieldTargetSummary(item) ? " · " + (filter === "field" ? "" : "FIELD · ") + battlefieldTargetSummary(item) : "") + (ids.includes(item.id) ? " · In army" : ""),
    kind === "spells" ? spellBlessingTooltip(catalog, item) : ""] as [string, string, string]);
  const pickerId = kind === "spells" ? "army-spell-picker" : kind === "curses" ? "army-curse-picker" : "army-blessing-picker";
  const label = kind === "spells" ? "Spell" : kind === "curses" ? "Curse" : "Blessing";
  const action = kind === "spells" ? "add-army-spell" : kind === "curses" ? "add-army-curse" : "add-army-blessing";
  const previewId = kind === "spells" ? "army-spell-preview" : kind === "curses" ? "army-curse-preview" : "army-blessing-preview";
  const filters = fieldEntries.length ? '<div class="army-ability-filters" role="group" aria-label="Filter ' + label + ' list">' +
    actionButton("army-ability-filter", "All", "army-ability-filter" + (filter === "all" ? " is-active" : ""), ' data-kind="' + kind + '" data-filter="all" aria-pressed="' + (filter === "all") + ' aria-label="Show all ' + label.toLowerCase() + 's"') +
    actionButton("army-ability-filter", "Field effects · " + fieldEntries.length, "army-ability-filter" + (filter === "field" ? " is-active" : ""), ' data-kind="' + kind + '" data-filter="field" aria-pressed="' + (filter === "field") + ' aria-label="Show field-effect ' + label.toLowerCase() + 's"') +
    '</div>' : "";
  return '<div class="army-ability-picker">' + filters + '<div class="army-add-row">' + pickerField(pickerId, label, selectedId, [["", filter === "field" ? "Choose a field effect" : "Choose a " + label.toLowerCase()], ...options]) +
    actionButton(action, ids.includes(selectedId) ? "Added" : "Add", "button button-small", ids.includes(selectedId) ? " disabled" : "") + '</div><div id="' + previewId + '">' + renderArmyAbilityPreview(catalog, selectedId, kind) + '</div><div class="army-active-list" aria-label="Active ' + label.toLowerCase() + 's"><span class="army-active-list-label">In this army</span><div class="army-chips">' + (chips || '<p class="section-note">None added.</p>') + '</div></div></div>';
}

export function renderArmyAbilityTabs(record: ArmyRecord, catalog: ArmyCatalog, selected: ArmyAbilityKind): string {
  const counts: Record<ArmyAbilityKind, number> = {
    spells: record.spellIds.filter(id => catalog.spells.some(item => item.id === id)).length,
    blessings: record.blessingIds.filter(id => catalog.blessings.some(item => item.id === id)).length,
    curses: record.blessingIds.filter(id => (catalog.curses ?? []).some(item => item.id === id)).length
  };
  const labels: Array<[ArmyAbilityKind, string]> = [["spells", "Spells"], ["blessings", "Blessings"], ["curses", "Curses"]];
  return '<div class="army-ability-tabs" role="group" aria-label="Army ability type">' + labels.map(([kind, label]) =>
    actionButton("army-ability-category", label + '<span>' + counts[kind] + '</span>', "army-ability-tab" + (selected === kind ? " is-active" : ""), ' aria-pressed="' + (selected === kind) + '" data-kind="' + kind + '"')
  ).join("") + '</div>';
}

export function armyAbilityById(catalog: ArmyCatalog, id: string) {
  return [...catalog.blessings, ...(catalog.curses ?? [])].find(item => item.id === id);
}

export function cellRuleLabel(rule: unknown): string {
  const labels: Record<string, string> = {
    None: "No cell region", FrontRow: "Front row", BackRow: "Back row", OuterColumns: "Outer columns",
    Corners: "Corner fields", Centre: "Center field", NoAdjacentAlly: "Fields with no adjacent ally",
    PickedColumn: "Selected lane", MovingCell: "Moving field", RandomCells: "Chosen fields"
  };
  return labels[String(rule)] ?? "Cell field";
}

export function battlefieldTargetSummary(ability: ArmyCatalogAbility): string | null {
  if (ability.family !== "cell") return null;
  const mechanics = ability.mechanics ?? {};
  const describeRule = (rule: unknown, count: unknown) => String(rule) === "RandomCells"
    ? "Random fields ×" + Math.max(1, Number(count) || 1)
    : String(rule) === "PickedColumn" ? "Choose a lane" : cellRuleLabel(rule);
  const boon = describeRule(mechanics.rule, mechanics.cellCount);
  const baneRule = String(mechanics.baneRule ?? "None");
  return baneRule === "None" ? boon : boon + " · Bane: " + describeRule(baneRule, mechanics.baneCellCount);
}

export function renderArmyCellTargetFocus(record: ArmyRecord, catalog: ArmyCatalog, roster: UnitRoster, abilityId: string, region: "boon" | "bane"): string {
  const ability = armyAbilityById(catalog, abilityId);
  if (!ability || ability.family !== "cell") return "";
  const mechanics = ability.mechanics ?? {};
  const size = armyGridSize(catalog, Math.max(1, record.previewFloor || 1), record.blessingIds);
  const rootId = String(mechanics.rootPersistentId ?? mechanics.persistentId ?? ability.id);
  const pick = record.cellBlessingPicks?.find(item => item.rootId === rootId) ?? { rootId, lane: -1, cells: [], locked: false, baneCells: [] };
  const rule = String(region === "boon" ? mechanics.rule ?? "None" : mechanics.baneRule ?? "None");
  const count = Number(region === "boon" ? mechanics.cellCount ?? 1 : mechanics.baneCellCount ?? 1);
  const isEditable = rule === "PickedColumn" || rule === "RandomCells";
  const targetCells = region === "boon" ? pick.cells : pick.baneCells;
  const selected = new Set(targetCells.map(cell => cell.x + "," + cell.y));
  const boonRule = String(mechanics.rule ?? "None"), baneRule = String(mechanics.baneRule ?? "None");
  const boonCells = new Set(pick.cells.map(cell => cell.x + "," + cell.y));
  const baneCells = new Set(pick.baneCells.map(cell => cell.x + "," + cell.y));
  const laneUnitNames = Array.from({ length: size.height }, (_, lane) => record.units
    .filter(unit => {
      const footprint = armyFootprint(catalog, unit.unitId);
      return lane >= unit.y && lane < unit.y + footprint.height;
    })
    .map(unit => resolveArmyLevel(catalog, unit.unitId)?.entity.name ?? unit.unitId));
  const isolatedCells = new Set<string>();
  for (const unit of record.units) {
    const footprint = armyFootprint(catalog, unit.unitId);
    const hasNeighbor = record.units.some(other => {
      if (other.id === unit.id) return false;
      const otherFootprint = armyFootprint(catalog, other.unitId);
      return other.x < unit.x + footprint.width + 1 && other.x + otherFootprint.width > unit.x - 1 &&
        other.y < unit.y + footprint.height + 1 && other.y + otherFootprint.height > unit.y - 1;
    });
    if (!hasNeighbor) {
      for (let x = unit.x; x < unit.x + footprint.width; x++)
        for (let y = unit.y; y < unit.y + footprint.height; y++) isolatedCells.add(x + "," + y);
    }
  }
  const contains = (cellRule: string, x: number, y: number, isBane: boolean) => {
    const key = x + "," + y;
    if (cellRule === "PickedColumn") return pick.lane >= 0 && y === pick.lane;
    if (cellRule === "RandomCells") return (isBane ? baneCells : boonCells).has(key);
    if (cellRule === "FrontRow") return x === size.width - 1;
    if (cellRule === "BackRow") return x === 0;
    if (cellRule === "OuterColumns") return y === 0 || y === size.height - 1;
    if (cellRule === "Corners") return (x === 0 || x === size.width - 1) && (y === 0 || y === size.height - 1);
    if (cellRule === "Centre") return (x === Math.floor((size.width - 1) / 2) || x === Math.ceil((size.width - 1) / 2)) &&
      (y === Math.floor((size.height - 1) / 2) || y === Math.ceil((size.height - 1) / 2));
    if (cellRule === "MovingCell") return x === 0 && y === 0;
    if (cellRule === "NoAdjacentAlly") return isolatedCells.has(key);
    return false;
  };
  const cells = Array.from({ length: size.width * size.height }, (_, index) => {
    const x = index % size.width, y = Math.floor(index / size.width), key = x + "," + y;
    const hasBoon = contains(boonRule, x, y, false), hasBane = contains(baneRule, x, y, true);
    const isSelected = selected.has(key);
    const laneSelected = rule === "PickedColumn" && pick.lane === y;
    const cellClass = 'army-cell-target' + (hasBoon ? ' is-boon' : '') + (hasBane ? ' is-bane' : '') +
      (isSelected ? ' is-current-target' : '') + (laneSelected ? ' is-lane-selected' : '');
    const content = hasBoon ? '<span>✦</span>' : hasBane ? '<span>⌁</span>' : '<small>' + (x + 1) + ',' + (y + 1) + '</small>';
    if (rule === "PickedColumn") {
      const unitNames = laneUnitNames[y];
      const details = unitNames.length ? "; affects " + unitNames.join(", ") : "; no units in this lane yet";
      const laneLabel = x === 0 ? ' data-lane-label="Lane ' + (y + 1) + '"' : '';
      return '<button type="button" class="' + cellClass + ' army-lane-cell" data-action="pick-cell-blessing-lane" data-y="' + y + '"' + laneLabel +
        ' tabindex="' + (x === 0 ? "0" : "-1") + '" style="grid-column:' + (x + 1) + ';grid-row:' + (y + 1) + '" aria-pressed="' + laneSelected +
        '" aria-label="Choose lane ' + (y + 1) + ' from field ' + (x + 1) + ', ' + (y + 1) + escapeHtml(details) + '" title="Choose lane ' + (y + 1) + escapeHtml(details) + '">' + content + '</button>';
    }
    const disabled = !isEditable || region === "bane" && rule === "RandomCells" && boonCells.has(key) && !isSelected ||
      rule === "RandomCells" && !isSelected && targetCells.length >= count;
    return '<button type="button" class="' + cellClass + '" data-action="toggle-cell-blessing-cell"' +
      ' data-x="' + x + '" data-y="' + y + '"' + (disabled ? ' disabled' : '') +
      ' aria-pressed="' + isSelected + '" aria-label="Field ' + (x + 1) + ', ' + (y + 1) +
      (hasBoon ? ", blessed" : "") + (hasBane ? ", cursed" : "") + '">' + content + '</button>';
  }).join("");
  const selectedLaneUnits = rule === "PickedColumn" && pick.lane >= 0 ? record.units.filter(unit => {
    const footprint = armyFootprint(catalog, unit.unitId);
    return pick.lane >= unit.y && pick.lane < unit.y + footprint.height;
  }) : [];
  const units = record.units.map(unit => {
    const resolved = resolveArmyLevel(catalog, unit.unitId);
    const footprint = armyFootprint(catalog, unit.unitId);
    const portrait = armyLevelPreviewPath(unit.unitId, resolved?.level, resolved?.kind ?? "units", roster);
    const name = resolved?.entity.name ?? unit.unitId;
    const inSelectedLane = boonRule === "PickedColumn" && selectedLaneUnits.some(candidate => candidate.id === unit.id);
    return '<div class="army-cell-target-unit' + (inSelectedLane ? ' is-in-selected-lane' : '') + '" style="grid-column:' + (unit.x + 1) + ' / span ' + footprint.width + ';grid-row:' + (unit.y + 1) + ' / span ' + footprint.height + '" title="' + escapeHtml(name + (inSelectedLane ? " · in selected lane" : "")) + '">' +
      (portrait ? '<img src="' + escapeHtml(portrait) + '" alt="">' : '<b>' + escapeHtml(name.slice(0, 1)) + '</b>') + '<small>' + escapeHtml(name) + '</small></div>';
  }).join("");
  const title = region === "boon" ? "Blessing field" : "Bane field";
  const required = rule === "PickedColumn" ? "Choose a lane. It runs from the rear edge toward the enemy." :
    rule === "RandomCells" ? "Choose " + count + (count === 1 ? " field." : " fields.") : rule === "MovingCell" ? "The highlighted field moves each round." :
    rule === "NoAdjacentAlly" ? "The game checks nearby allies at combat start." : "This area follows the selected game's cell rule.";
  const hasBane = baneRule !== "None";
  return '<div class="army-cell-focus-backdrop"><section class="army-cell-focus" role="dialog" aria-modal="true" aria-label="Configure battlefield fields">' +
    '<header><div><span class="eyebrow">' + (ability.isCurse ? "CURSE" : "CELL BLESSING") + '</span><h2>' + escapeHtml(ability.name) + '</h2></div>' +
    actionButton("close-cell-blessing-focus", "Done", "button button-primary") + '</header>' +
    '<div class="army-cell-focus-details"><div><strong>' + escapeHtml(cellRuleLabel(mechanics.rule)) + '</strong><span>' + escapeHtml(String(mechanics.effect && typeof mechanics.effect === "object" ? (mechanics.effect as { description?: string }).description ?? "" : "")) + '</span></div>' +
    (hasBane ? '<div><strong>' + escapeHtml(cellRuleLabel(mechanics.baneRule)) + '</strong><span>' + escapeHtml(String((mechanics.baneEffect as { description?: string } | undefined)?.description ?? "")) + '</span></div>' : '') + '</div>' +
    (hasBane ? '<div class="army-cell-region-tabs">' + actionButton("cell-blessing-region", "Blessing · " + escapeHtml(cellRuleLabel(mechanics.rule)), "button button-small" + (region === "boon" ? " is-active" : ""), ' data-region="boon"') +
      actionButton("cell-blessing-region", "Bane · " + escapeHtml(cellRuleLabel(mechanics.baneRule)), "button button-small" + (region === "bane" ? " is-active" : ""), ' data-region="bane"') + '</div>' : '<div class="army-cell-region-tabs"><strong>' + escapeHtml(title) + ' · ' + escapeHtml(cellRuleLabel(mechanics.rule)) + '</strong></div>') +
    '<p class="army-cell-instruction">' + escapeHtml(required) + ' <span>Enemy side →</span></p>' +
    '<div class="army-cell-target-grid" role="group" aria-label="Battlefield fields" style="--army-grid-columns:' + size.width + ';--army-grid-rows:' + size.height + '">' + cells + units + '</div>' +
    (rule === "PickedColumn" ? '<p class="section-note">' + (pick.lane >= 0 ? 'Lane ' + (pick.lane + 1) + ' selected · affects ' + selectedLaneUnits.length + (selectedLaneUnits.length === 1 ? ' lineup entry.' : ' lineup entries.') : 'Choose one lane. Each lane runs from the rear edge toward the enemy.') + '</p>' :
      isEditable ? '<p class="section-note">' + targetCells.length + ' of ' + count + ' selected</p>' : '') +
    '</section></div>';
}

export function renderArmyEditor(record: ArmyRecord, catalog: ArmyCatalog, roster: UnitRoster, mode: EditorMode, selectedArmyPlacementId: string | null, activeStep: number, catalogKind: ArmyCatalogKind, helpVisible: boolean, returnState?: RelatedEditorReturnState, cellFocus?: { abilityId: string | null; region: "boon" | "bane" }, abilityFilters: ArmyAbilityFilters = defaultArmyAbilityFilters, abilityCategory: ArmyAbilityKind = "spells", abilitySelections: ArmyAbilitySelections = defaultArmyAbilitySelections): string {
  const floor = Math.max(1, Math.min(99, record.previewFloor || 1)), size = armyGridSize(catalog, floor, record.blessingIds);
  const selected = record.units.find(item => item.id === selectedArmyPlacementId), resolved = selected ? resolveArmyLevel(catalog, selected.unitId) : undefined;
  const actualKind = catalogKind;
  const list = renderArmyPlacementList(record, catalog, selectedArmyPlacementId), grid = renderArmyGrid(record, size, catalog, roster, selectedArmyPlacementId);
  const picker = renderArmyPicker(catalog, actualKind, selected, roster);
  const board = '<div class="army-board-column"><div class="army-board-heading"><div><h2>' + size.width + ' × ' + size.height + '</h2></div>' + inputField("Battle floor", "previewFloor", floor, { type: "number", min: 1, max: 99, rerender: true }) + '</div><p class="section-note help-copy">Select a field and click an open cell to move it. Drag onto another placement to swap positions.</p>' + grid + '</div>';
  const unitSpellIds = selected?.spellIds ?? [], unitSpells = unitSpellIds.map((id, index) => armyAbilityChip(catalog, id, index, "unit-spell")).join("");
  const unitSpellPanel = selected ? '<section class="army-unit-spells"><span class="eyebrow">SPELLS FOR THIS ' + (resolved?.kind === "buildings" ? "BUILDING" : "UNIT") + '</span><div class="army-add-row">' + pickerField("army-unit-spell-picker", "Spell", "", [["", "Choose a spell"], ...catalog.spells.map(item => [item.id, item.name, spellBlessingTooltip(catalog, item)] as [string, string, string])]) + actionButton("add-army-unit-spell", "Add", "button button-small") + '</div><div id="army-unit-spell-preview">' + renderArmyAbilityPreview(catalog, "", "spells") + '</div><div class="army-chips">' + (unitSpells || '<p class="section-note">No spells assigned.</p>') + '</div></section>' : '<p class="section-note help-copy">Select a lineup entry to edit its spells.</p>';
  const selectedStats = selected && resolved ? armyLevelMarkup(resolved.entity, resolved.level, resolved.kind, armyLevelPreviewPath(selected.unitId, resolved.level, resolved.kind, roster)) : '<div class="army-preview-empty">Select a unit or building to see full stats.</div>';
  const detail = selected ? selectedStats + unitSpellPanel : '<div class="army-preview-empty">Select a unit or building to see full stats and edit its spells.</div>';
  const spells = record.spellIds.map((id, index) => armyAbilityChip(catalog, id, index, "spell")).join("");
  const blessings = record.blessingIds.map((id, index) => armyAbilityChip(catalog, id, index, "blessing")).join("");
  const cellFocusOverlay = cellFocus?.abilityId ? renderArmyCellTargetFocus(record, catalog, roster, cellFocus.abilityId, cellFocus.region) : "";
  const perEntrySpellReview = record.units.map(placement => {
    const entry = resolveArmyLevel(catalog, placement.unitId);
    const name = entry?.entity.name || placement.unitId;
    const assigned = placement.spellIds.map(id => catalog.spells.find(spell => spell.id === id)?.name || id);
    return name + ": " + (assigned.length ? assigned.join(", ") : "no spells");
  });
  const steps = ["Name", "Choose units", "Arrange grid", "Army spells", "Blessings", "Curses", "Review"];
  if (mode === "guided") {
    const step = Math.max(0, Math.min(steps.length - 1, activeStep));
    setGuidedFinalStepActive(step === steps.length - 1);
    let screen = "";
    if (step === 0) screen = '<div class="army-name-focus"><label class="field"><span class="field-label">Army name</span><input data-bind="name" value="' + escapeHtml(record.name) + '" placeholder="Bridge guards" autocomplete="off"></label></div>';
    else if (step === 1) screen = '<div class="army-guided-units"><section class="army-focus-panel"><p class="section-note help-copy">Choose the lineup now; arrange the positions next.</p>' + picker + '</section><aside class="army-secondary-panel">' + list + (selected ? unitSpellPanel : '') + '</aside></div>';
    else if (step === 2) screen = '<div class="army-guided-position"><section class="army-position-focus">' + board + list + '</section><aside class="army-position-inspector">' + detail + '</aside></div>';
    else if (step >= 3 && step <= 5) {
      const abilityKind = step === 3 ? "spells" : step === 4 ? "blessings" : "curses";
      const entries = abilityKind === "spells" ? record.spellIds : record.blessingIds;
      screen = '<div class="army-guided-loadout"><section class="army-focus-panel">' + renderArmyAbilityPicker(catalog, abilityKind, entries, abilityKind === "spells" ? entries : record.blessingIds, abilityFilters[abilityKind], abilitySelections[abilityKind]) +
        '</section><div class="army-context-muted"><strong>Army setup</strong><span>' + record.units.length + ' lineup entries</span></div></div>';
    } else screen = '<section class="army-review"><dl><div><dt>Name</dt><dd>' + escapeHtml(record.name || "Untitled army") + '</dd></div><div><dt>Board</dt><dd>Floor ' + floor + ' · ' + size.width + ' × ' + size.height + '</dd></div><div><dt>Lineup</dt><dd>' + record.units.length + ' units and buildings</dd></div><div><dt>Army spells</dt><dd>' + record.spellIds.length + '</dd></div><div><dt>Blessings and curses</dt><dd>' + record.blessingIds.length + '</dd></div></dl>' + list + '<div class="army-review-effects"><span>Spells</span><div class="army-chips">' + (spells || "<small>None</small>") + '</div><span>Blessings / curses</span><div class="army-chips">' + (blessings || "<small>None</small>") + '</div></div>' + reviewList("Spells by lineup entry", perEntrySpellReview) + '</section>';
    return '<main class="workspace-main army-editor guided-editor' + (guidedContextUnmuted ? ' guided-context-unmuted' : '') + ' army-guided-step-' + step + '">' + renderGuidedEditorHeader("Army", record.name || "New army", returnState, helpVisible) + '<div class="army-guided-progress" role="progressbar" aria-label="Army setup" aria-valuemin="1" aria-valuemax="' + steps.length + '" aria-valuenow="' + (step + 1) + '"><span style="width:' + ((step + 1) / steps.length * 100) + '%"></span></div><section class="army-guided-screen"><div class="army-guided-heading"><span>Step ' + (step + 1) + ' of ' + steps.length + '</span><h1>' + steps[step] + '</h1></div>' + screen + '</section>' + renderWorkflowFooter(steps, step, "Ready to export", [
      !!record.name.trim(),
      record.units.length > 0,
      record.units.some(unit => unit.x !== 0 || unit.y !== 0) || record.units.length > 0,
      record.spellIds.length > 0,
      record.blessingIds.some(id => catalog.blessings.some(item => item.id === id)),
      record.blessingIds.some(id => (catalog.curses ?? []).some(item => item.id === id)),
      false
    ]) + '</main>' + cellFocusOverlay;
  }
  const activeAbilityIds = abilityCategory === "spells" ? record.spellIds : record.blessingIds;
  const armyAbilities = '<section class="army-wide-abilities" id="army-loadout"><div class="army-loadout-heading"><div><span class="eyebrow">LOADOUT</span><h2>Army abilities</h2></div>' +
    renderArmyAbilityTabs(record, catalog, abilityCategory) + '</div><div class="army-loadout-picker">' +
    renderArmyAbilityPicker(catalog, abilityCategory, activeAbilityIds, activeAbilityIds, abilityFilters[abilityCategory], abilitySelections[abilityCategory]) + '</div></section>';
  const advancedSections = [
    { id: "army-identity", label: "Basics" }, { id: "army-placement", label: "Formation" },
    { id: "army-lineup", label: "Lineup" }, { id: "army-loadout", label: "Loadout" }
  ];
  return '<main class="workspace-main army-editor full-army-editor"><div class="workspace-heading"><div><h1>' + escapeHtml(record.name || record.id || "Untitled army") + '</h1><p class="help-copy">Edit the complete lineup and loadout here, or switch to Guided flow to build it in focused steps.</p></div><div class="heading-status">' + actionButton("open-guided-editor", "✦ Guided flow", "button button-mode-guided") + '</div></div>' +
    renderAdvancedSectionNav(advancedSections) +
    '<section class="army-identity" id="army-identity"><label class="field"><span class="field-label">Army name</span><input data-bind="name" value="' + escapeHtml(record.name) + '" placeholder="Bridge guards"></label>' + inputField("Army ID (system managed)", "id", record.id, { readOnly: true, hint: "Generated automatically; referenced by quest nodes." }) + checkboxField("Hidden from player list", "hidden", record.hidden === true, "Published but omitted from army selection.") + '</section>' +
    '<section class="army-layout" id="army-placement">' + board + '<aside class="army-pickers">' + picker + unitSpellPanel + '</aside></section>' +
    '<div class="army-compact-panels">' + armyAbilities + '<section class="army-roster-section" id="army-lineup"><div class="section-heading"><div><h2>Lineup</h2><p class="help-copy">Select a row to preview it in the formation and edit its spells.</p></div></div>' + list + '</section></div>' +
    '<section class="army-data-note help-copy"><strong>Published with the set</strong><p>Authored Armies are included in published packages and loaded by the game for Battle/Boss nodes and quest battle targets.</p></section></main>' + cellFocusOverlay;
}
