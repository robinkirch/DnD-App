import type { InventoryItem, Recipe, RecipeComponent } from '@/lib/types';
import { ammoSlotIndex } from '@tavern/shared';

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

export type ComponentStatus = 'success' | 'fail' | 'unknown';

/** Vorrat einer Zutat im Inventar und ob er reicht. Mengen wie „1/2“ lassen sich nicht vergleichen → unknown. */
export function componentStatus(component: RecipeComponent, inventory: InventoryItem[]) {
    const invItem = inventory.find(i => !i.isCustom && i.recipeId === component.recipeId);
    const current = String(invItem?.quantity || '0');
    const required = String(component.quantity || '0');
    let status: ComponentStatus = 'unknown';
    if (!current.includes('/') && !required.includes('/')) {
        const currentNum = parseFloat(current);
        const requiredNum = parseFloat(required);
        if (!isNaN(currentNum) && !isNaN(requiredNum)) status = currentNum >= requiredNum ? 'success' : 'fail';
    }
    return { invItem, status };
}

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
    /** Benötigte Menge je Herstellung; null bei nicht auswertbaren Mengen wie „1/2“. */
    need: number | null;
    /** Vorrat im eigenen Hauptinventar. */
    have: number;
    /** Gruppeninventare mit Vorrat dieser Zutat (nur > 0). */
    groups: GroupStock[];
    /** Für eine Herstellung reicht das eigene Inventar. */
    ok: boolean;
}

export type CraftState = 'ok' | 'near' | 'no';

/** Wie oft eine Zutat für die Herstellung reicht (mit größtem Gruppenvorrat, da der Rest aus genau einem Gruppeninventar kommt). */
function partMax(part: CraftPart, withGroups: boolean): number {
    const extra = withGroups && part.need !== null ? Math.max(0, ...part.groups.map(g => g.have)) : 0;
    if (part.need === null) return part.have > 0 ? 1 : 0;
    if (part.need <= 0) return Infinity;
    return Math.floor((part.have + extra) / part.need);
}

/**
 * Zutaten mit Vorrat und wie oft das Rezept herstellbar ist.
 * `ownMax`: nur mit dem eigenen Inventar. `max`: zusätzlich mit je einem Gruppeninventar pro fehlender Zutat.
 * `missing`: Zutaten, die auch mit Gruppeninventaren nicht reichen. „near“ = genau eine solche Zutat.
 */
export function craftInfo(recipe: Recipe, inventory: InventoryItem[], groupInventories: OtherInventory[] = []) {
    const groups = groupInventories.filter(g => g.type === 'group');
    const parts: CraftPart[] = (recipe.components ?? []).map(c => {
        const raw = String(c.quantity ?? '');
        const need = raw.includes('/') || isNaN(parseFloat(raw)) ? null : parseFloat(raw);
        const have = ownedQuantity(c.recipeId, inventory);
        const stocks = groups.map(g => ({ name: g.name, have: ownedQuantity(c.recipeId, g.items) })).filter(g => g.have > 0);
        return { recipeId: c.recipeId, need, have, groups: stocks, ok: need === null ? have > 0 : have >= need };
    });
    const limit = (withGroups: boolean) => {
        if (parts.length === 0) return 0;
        let value = Math.min(...parts.map(p => partMax(p, withGroups)));
        if (!Number.isFinite(value)) value = 1;
        // Nicht auswertbare Mengen: höchstens einmal (das Backend prüft verbindlich)
        if (parts.some(p => p.need === null) && value > 1) value = 1;
        return value;
    };
    const ownMax = limit(false);
    const max = limit(true);
    const missing = parts.filter(p => partMax(p, true) < 1);
    const state: CraftState = max > 0 ? 'ok' : missing.length === 1 ? 'near' : 'no';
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
        .filter(p => p.need !== null && p.have < p.need * amount)
        .map(p => {
            const missing = (p.need as number) * amount - p.have;
            return { part: p, missing, options: p.groups.filter(g => g.have >= missing) };
        });
}

/** Rezepte, die der Spieler herstellen kann (vollständig bekannt, mit Zutaten). */
export function craftableRecipes(recipes: Recipe[]): Recipe[] {
    return recipes.filter(r => (r.components?.length ?? 0) > 0 && (r.permissionLevel ?? 'full') === 'full');
}

