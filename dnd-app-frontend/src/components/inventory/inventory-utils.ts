import type { InventoryItem, Recipe } from '@/lib/types';
import { ammoSlotIndex, ingredientTotal, ingredientUses } from '@tavern/shared';

/** Ein weiteres Inventar neben dem eigenen: Gruppeninventar oder (DM-Ansicht) Hauptinventar eines Spielers. */
export interface OtherInventory {
    name: string;
    size: number;
    items: InventoryItem[];
    type: 'group' | 'player';
    /** Nur Spielerinventare (DM-Ansicht): Munitionsplätze des Spielers. */
    ammo?: AmmoSlots;
    /** Nur Spielerinventare im Gewichtsmodus: getragenes Gewicht. */
    weight?: { total: number; limit: number | null; unit: string; overweight: number };
    /** Nur Spielerinventare: Rucksäcke samt „Kein Rucksack“. */
    backpacks?: InventoryItem[];
}

/** Munitionsplätze eines Spielers („Köcher“): Anzahl und die Items darauf (Slot -100, -101, …). */
export interface AmmoSlots {
    slots: number;
    items: InventoryItem[];
}

/** Item liegt auf einem Munitionsplatz (nicht im Raster). */
export const isOnAmmoSlot = (item: InventoryItem) => ammoSlotIndex(item.slotNumber) !== null;

export interface Coins {
    gold: number;
    silver: number;
    copper: number;
}

/** Anzeige-Kapazität im Modus "free" (unbegrenzt). */
export const FREE_ITEM_SPACES = 9999;

/** Metadaten eines Items als Objekt (vom Backend als JSON-String oder bereits als Objekt). */
export function parseMeta(item: Pick<InventoryItem, 'metadata'> | null | undefined): Record<string, any> {
    const raw: unknown = item?.metadata;
    if (!raw) return {};
    if (typeof raw === 'object') return raw as Record<string, any>;
    try {
        return JSON.parse(String(raw)) ?? {};
    } catch {
        return {};
    }
}

/** Item liegt im Hauptinventar (nicht in einem Gruppeninventar). */
export const isInMainInventory = (item: InventoryItem) => item.inventoryName === null || item.inventoryName === 'default';

/** Zusätzliche Slots eines Rucksacks. */
export function backpackSlots(backpack: InventoryItem | null | undefined): number {
    if (!backpack || backpack.id === '0') return 0;
    return Number(parseMeta(backpack).slots) || 0;
}

/** Zusätzliches Tragegewicht eines Rucksacks (Metadaten `carryWeight`, wie im Backend). */
export const backpackCarryWeight = (backpack: InventoryItem | null | undefined) => Math.max(0, Number(parseMeta(backpack).carryWeight) || 0);

/** Nahrungswert aller Essens-Items im Hauptinventar. */
export function totalFood(items: InventoryItem[]): number {
    return items
        .filter(item => isInMainInventory(item) && item.isFood)
        .reduce((sum, item) => sum + ((Number(item.quantity) || 1) * Number(parseMeta(item).food) || 0), 0);
}

/** Virtuelles Item „Schlüsselbund“ (nur im Client, wie die Nahrungsanzeige). */
export const KEYRING_ITEM_ID = '-9997';

export const isFoodItem = (item: InventoryItem) => Boolean(item.isFood || parseMeta(item).isFood);
export const isKeyItem = (item: InventoryItem) => !isFoodItem(item) && Boolean(parseMeta(item).isKey);

/**
 * Hauptinventar aufteilen (aktiver Rucksack fehlt).
 *
 * Regel für Essen und Schlüssel (gleich im Backend, `normalizeBags`): alle Items einer Art teilen sich
 * **einen** Slot. Ein einzelnes Item liegt normal im Grid; bei mehreren zeigt das Grid einen Sammel-Block
 * (Nahrung bzw. Schlüsselbund) und die Items liegen im Beutel (`food`/`keys`, nur dann `bagged`).
 */
export function categorize(items: InventoryItem[]) {
    const food: InventoryItem[] = [];
    const keys: InventoryItem[] = [];
    const normal: InventoryItem[] = [];
    for (const item of items) {
        if (!isInMainInventory(item) || item.isCurrentBackpack || isOnAmmoSlot(item)) continue;
        if (isFoodItem(item)) food.push(item);
        else if (isKeyItem(item)) keys.push(item);
        else normal.push(item);
    }
    const byName = (a: InventoryItem, b: InventoryItem) => a.name.localeCompare(b.name);
    return {
        food: food.sort(byName),
        keys: keys.sort(byName),
        normal,
        foodBagged: food.length > 1,
        keysBagged: keys.length > 1,
    };
}

/** Belegte Slots wie im Backend: eindeutige Slot-Nummern der Grid-Einträge (ein Beutel zählt einmal). */
export const countUsedSlots = (gridItems: InventoryItem[]) =>
    new Set(gridItems.map(i => Number(i.slotNumber)).filter(slot => Number.isInteger(slot) && slot >= 0)).size;

/** Doppelte Slots (Altdaten) auf den nächsten freien Slot schieben, damit kein Item verdeckt wird. */
export function spreadDuplicateSlots(items: InventoryItem[]): InventoryItem[] {
    const used = new Set<number>();
    return items.map(item => {
        let slot = Number(item.slotNumber);
        while (used.has(slot)) slot++;
        used.add(slot);
        return { ...item, slotNumber: slot };
    });
}

export function parseCoins(value: string | null | undefined): Coins {
    const [gold, silver, copper] = (value ?? '').split(',').map(v => Number(v) || 0);
    return { gold: gold ?? 0, silver: silver ?? 0, copper: copper ?? 0 };
}

export const formatCoins = (coins: Coins) => `${coins.gold},${coins.silver},${coins.copper}`;

/** Rezepte, für die mindestens eine Zutat im Inventar liegt. */
export function recipesWithIngredientsInInventory(recipes: Recipe[], inventory: InventoryItem[]): Recipe[] {
    const owned = new Set(inventory.filter(i => !i.isCustom).map(i => i.recipeId));
    return recipes.filter(recipe => recipe.components?.some(comp => owned.has(comp.recipeId)));
}

// ============================================================================= Werkbank (Crafting)

/** Vorrat eines Rezept-Items im eigenen Inventar (alle Stapel, ohne getragenen Rucksack – wie das Backend). */
export function ownedQuantity(recipeId: string, inventory: InventoryItem[]): number {
    return inventory
        .filter(i => !i.isCustom && i.recipeId === recipeId && !i.isCurrentBackpack)
        .reduce((sum, i) => sum + (Number(i.quantity) || 0), 0);
}

/** Vorrat einer Zutat in einem Gruppeninventar. */
export interface GroupStock {
    name: string;
    have: number;
}

export interface CraftPart {
    recipeId: string;
    /** Menge laut Rezept, auch „1/2“ oder „Etwas“. Verbrauch in Stück: `ingredientTotal(quantity, anzahl)`. */
    quantity: string;
    /** Vorrat im eigenen Hauptinventar. */
    have: number;
    /** Gruppeninventare mit Vorrat dieser Zutat (nur > 0). */
    groups: GroupStock[];
    /** Für eine Herstellung reicht das eigene Inventar. */
    ok: boolean;
}

export type CraftState = 'ok' | 'near' | 'no';

/** Höchstens so oft auf einmal (Grenze der API). */
const MAX_CRAFT = 99;

/** Wie oft eine Zutat für die Herstellung reicht (mit größtem Gruppenvorrat, da der Rest aus genau einem Gruppeninventar kommt). */
function partMax(part: CraftPart, withGroups: boolean): number {
    const extra = withGroups ? Math.max(0, ...part.groups.map(g => g.have)) : 0;
    return ingredientUses(part.quantity, part.have + extra);
}

/** Anteil der vorhandenen Zutaten für eine Herstellung (0–1, jede Zutat zählt gleich, mit größtem Gruppenvorrat). */
function coverage(parts: CraftPart[]): number {
    if (parts.length === 0) return 0;
    return parts.reduce((sum, p) => {
        const need = ingredientTotal(p.quantity);
        return sum + (need > 0 ? Math.min(1, (p.have + Math.max(0, ...p.groups.map(g => g.have))) / need) : 1);
    }, 0) / parts.length;
}

/**
 * Zutaten mit Vorrat und wie oft das Rezept herstellbar ist.
 * `ownMax`: nur mit dem eigenen Inventar. `max`: zusätzlich mit je einem Gruppeninventar pro fehlender Zutat.
 * `missing`: Zutaten, die auch mit Gruppeninventaren nicht reichen. „near“ = genau eine solche Zutat
 * und mindestens die Hälfte der Zutaten ist da (sonst wäre ein Rezept mit nur einer Zutat immer „fast“ herstellbar).
 */
export function craftInfo(recipe: Recipe, inventory: InventoryItem[], groupInventories: OtherInventory[] = []) {
    const groups = groupInventories.filter(g => g.type === 'group');
    const parts: CraftPart[] = (recipe.components ?? []).map(c => {
        const quantity = String(c.quantity ?? '');
        const have = ownedQuantity(c.recipeId, inventory);
        const stocks = groups.map(g => ({ name: g.name, have: ownedQuantity(c.recipeId, g.items) })).filter(g => g.have > 0);
        return { recipeId: c.recipeId, quantity, have, groups: stocks, ok: have >= ingredientTotal(quantity) };
    });
    const limit = (withGroups: boolean) => (parts.length === 0 ? 0 : Math.min(MAX_CRAFT, ...parts.map(p => partMax(p, withGroups))));
    const ownMax = limit(false);
    const max = limit(true);
    const missing = parts.filter(p => partMax(p, true) < 1);
    const state: CraftState = max > 0 ? 'ok' : missing.length === 1 && coverage(parts) >= 0.5 ? 'near' : 'no';
    return { parts, missing, max, ownMax, state };
}

/** Zutat, deren Rest bei `amount` Herstellungen aus einem Gruppeninventar kommen muss. */
export interface GroupNeed {
    part: CraftPart;
    /** Fehlende Menge nach Abzug des eigenen Vorrats. */
    missing: number;
    /** Gruppeninventare, die den Rest allein abdecken. */
    options: GroupStock[];
}

/** Welche Zutaten bei `amount` Herstellungen aus Gruppeninventaren kommen (eigenes Inventar zuerst, wie im Backend). */
export function groupNeeds(parts: CraftPart[], amount: number): GroupNeed[] {
    return parts
        .filter(p => p.have < ingredientTotal(p.quantity, amount))
        .map(p => {
            const missing = ingredientTotal(p.quantity, amount) - p.have;
            return { part: p, missing, options: p.groups.filter(g => g.have >= missing) };
        });
}

/** Rezepte, die der Spieler herstellen kann (vollständig bekannt, mit Zutaten). */
export function craftableRecipes(recipes: Recipe[]): Recipe[] {
    return recipes.filter(r => (r.components?.length ?? 0) > 0 && (r.permissionLevel ?? 'full') === 'full');
}

