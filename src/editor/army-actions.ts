import type { EditorContext } from "./editor-context";
import { removeArmyUnitSpell } from "./army-domain";
import { resolveArmyLevel } from "./army-catalog";

export function onArmyAction(ctx: EditorContext, button: HTMLButtonElement, action: string | undefined): boolean {
  switch (action) {case "army-ability-filter": {
      const kind = button.dataset.kind;
      const filter = button.dataset.filter;
      if ((kind === "spells" || kind === "blessings" || kind === "curses") && (filter === "all" || filter === "field")) {
        ctx.armyAbilityFilters[kind] = filter;
        ctx.render();
      }
      return true;
    }
    case "army-ability-category": {
      const kind = button.dataset.kind;
      if (kind === "spells" || kind === "blessings" || kind === "curses") {
        ctx.armyAbilityCategory = kind;
        ctx.render();
      }
      return true;
    }
    case "place-army-unit": {
      const army = ctx.currentArmy();
      if (!army) return true;
      const x = Number(button.dataset.x); const y = Number(button.dataset.y);
      ctx.addArmyUnitAt(x, y, ctx.selectedArmyPickerLevelId() ?? ""); return true;
    }
    case "select-army-placement": {
      ctx.selectedArmyPlacementId = button.dataset.placementId ?? null;
      const selected = ctx.currentArmy()?.units.find(unit => unit.id === ctx.selectedArmyPlacementId);
      const resolved = selected ? resolveArmyLevel(ctx.armyCatalog, selected.unitId) : undefined;
      if (resolved) ctx.armyCatalogKind = resolved.kind;
      ctx.render(); return true;
    }
    case "army-catalog-kind": {
      const kind = button.dataset.kind;
      if (kind === "units" || kind === "buildings") { ctx.armyCatalogKind = kind; ctx.render(); }
      return true;
    }
    case "remove-army-placement": {
      const army = ctx.currentArmy();
      if (!army) return true;
      const id = button.dataset.placementId ?? "";
      army.units = army.units.filter(unit => unit.id !== id);
      if (ctx.selectedArmyPlacementId === id) ctx.selectedArmyPlacementId = null;
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "nudge-army-placement": {
      const army = ctx.currentArmy();
      const unit = army?.units.find(item => item.id === (button.dataset.placementId ?? ""));
      if (!army || !unit) return true;
      ctx.moveArmyPlacementTo(unit.id, unit.x + Number(button.dataset.dx ?? 0), unit.y + Number(button.dataset.dy ?? 0));
      return true;
    }
    case "add-army-spell": ctx.addArmyAbility("spell"); return true;
    case "add-army-blessing": ctx.addArmyAbility("blessing"); return true;
    case "add-army-curse": ctx.addArmyAbility("curse"); return true;
    case "select-army-ability": {
      const id = button.dataset.abilityId ?? "";
      const kind = button.dataset.kind;
      const army = ctx.currentArmy();
      const activeIds = kind === "spells" ? army?.spellIds : army?.blessingIds;
      if (!army || !id || !activeIds?.includes(id) || (kind !== "spells" && kind !== "blessings" && kind !== "curses")) return true;
      ctx.armyAbilityCategory = kind;
      ctx.armyAbilitySelections[kind] = id;
      ctx.render();
      return true;
    }
    case "add-army-unit-spell": ctx.addSelectedArmyUnitSpell(); return true;
    case "remove-army-unit-spell": {
      const army = ctx.currentArmy();
      if (!army || !ctx.selectedArmyPlacementId || !removeArmyUnitSpell(army, ctx.selectedArmyPlacementId, Number(button.dataset.index))) return true;
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "remove-army-spell": {
      const army = ctx.currentArmy(); if (!army) return true;
      army.spellIds.splice(Number(button.dataset.index), 1); ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "remove-army-blessing": {
      const army = ctx.currentArmy(); if (!army) return true;
      const [removedId] = army.blessingIds.splice(Number(button.dataset.index), 1);
      const allBlessings = ctx.armyCatalog.blessings.concat(ctx.armyCatalog.curses ?? []);
      const removed = allBlessings.find(item => item.id === removedId);
      const rootId = String(removed?.mechanics?.rootPersistentId ?? removed?.mechanics?.persistentId ?? removedId);
      if (!army.blessingIds.some(id => {
        const ability = allBlessings.find(item => item.id === id);
        return String(ability?.mechanics?.rootPersistentId ?? ability?.mechanics?.persistentId ?? id) === rootId;
      })) army.cellBlessingPicks = (army.cellBlessingPicks ?? []).filter(pick => pick.rootId !== rootId);
      if (ctx.selectedArmyBattlefieldEffectId === removedId) ctx.selectedArmyBattlefieldEffectId = null;
      ctx.saveWorkspace(); ctx.render(); return true;
    }
    case "cell-blessing-region": {
      const region = button.dataset.region;
      if (region === "boon" || region === "bane") { ctx.selectedArmyCellRegion = region; ctx.render(); }
      return true;
    }
    
    default: return false;
  }
}
