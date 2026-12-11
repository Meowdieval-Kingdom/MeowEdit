import type { ArmyCatalog, ArmyRecord, ArmyUnitPlacement } from "./model";
import { armyFootprint, armyFootprintsOverlap, canPlaceArmyLevel } from "./army-catalog";

export interface ArmyPlacementMove {
  placement: ArmyUnitPlacement;
  x: number;
  y: number;
}

export function addArmyUnit(
  army: ArmyRecord,
  placement: ArmyUnitPlacement,
  canPlace?: (placement: ArmyUnitPlacement) => boolean
): boolean {
  if (!placement.unitId || army.units.some(unit => unit.x === placement.x && unit.y === placement.y)) return false;
  if (canPlace && !canPlace(placement)) return false;
  army.units.push({ ...placement, spellIds: [...(placement.spellIds ?? [])] });
  return true;
}

export function replaceArmyUnit(
  army: ArmyRecord,
  placementId: string,
  unitId: string,
  canReplace?: (unit: ArmyUnitPlacement, unitId: string) => boolean
): boolean {
  const unit = army.units.find(item => item.id === placementId);
  if (!unit || !unitId) return false;
  if (unit.unitId === unitId) return true;
  if (canReplace && !canReplace(unit, unitId)) return false;
  unit.unitId = unitId;
  unit.spellIds = [];
  return true;
}

export function moveArmyUnit(
  army: ArmyRecord,
  placementId: string,
  x: number,
  y: number,
  canMove?: (moves: readonly ArmyPlacementMove[]) => boolean
): boolean {
  const unit = army.units.find(item => item.id === placementId);
  if (!unit) return false;
  const occupant = army.units.find(item => item.id !== unit.id && item.x === x && item.y === y);
  const moves: ArmyPlacementMove[] = [{ placement: unit, x, y }];
  if (occupant) moves.push({ placement: occupant, x: unit.x, y: unit.y });
  if (canMove && !canMove(moves)) return false;
  for (const move of moves) {
    move.placement.x = move.x;
    move.placement.y = move.y;
  }
  return true;
}

export function addArmyUnitSpell(army: ArmyRecord, placementId: string, spellId: string, validSpellIds: readonly string[]): boolean {
  const unit = army.units.find(item => item.id === placementId);
  if (!unit || !spellId || !validSpellIds.includes(spellId)) return false;
  unit.spellIds ??= [];
  if (unit.spellIds.includes(spellId)) return false;
  unit.spellIds.push(spellId);
  return true;
}

export function removeArmyUnitSpell(army: ArmyRecord, placementId: string, index: number): boolean {
  const unit = army.units.find(item => item.id === placementId);
  if (!unit?.spellIds || !Number.isInteger(index) || index < 0 || index >= unit.spellIds.length) return false;
  unit.spellIds.splice(index, 1);
  return true;
}

/** Validates a set of simultaneous moves (single move or swap) against stationary units. */
export function canApplyArmyMoves(
  catalog: ArmyCatalog,
  army: ArmyRecord,
  moves: readonly ArmyPlacementMove[],
  grid: { width: number; height: number }
): boolean {
  const movingIds = new Set(moves.map(move => move.placement.id));
  const stationary = army.units.filter(unit => !movingIds.has(unit.id));
  const proposed = moves.map(move => ({ id: move.placement.id, unitId: move.placement.unitId, x: move.x, y: move.y }));
  for (const move of proposed) {
    if (!canPlaceArmyLevel(stationary, catalog, move.unitId, move.x, move.y, grid)) return false;
  }
  for (let index = 0; index < proposed.length; index++) {
    for (let other = index + 1; other < proposed.length; other++) {
      if (armyFootprintsOverlap(catalog, proposed[index], proposed[other])) return false;
    }
  }
  return true;
}

/** Finds the placement whose footprint covers a grid cell (drag hover/swap targeting). */
export function armyPlacementAtCell(
  catalog: ArmyCatalog,
  army: ArmyRecord,
  x: number,
  y: number,
  exceptId?: string
): ArmyUnitPlacement | undefined {
  return army.units.find(unit => {
    if (unit.id === exceptId) return false;
    const footprint = armyFootprint(catalog, unit.unitId);
    return x >= unit.x && x < unit.x + footprint.width && y >= unit.y && y < unit.y + footprint.height;
  });
}
