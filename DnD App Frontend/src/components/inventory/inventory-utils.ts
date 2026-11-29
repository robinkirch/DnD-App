import type { InventoryItem, Recipe, RecipeComponent } from '@/lib/types';

/** Ein weiteres Inventar neben dem eigenen: Gruppeninventar oder (DM-Ansicht) Hauptinventar eines Spielers. */
export interface OtherInventory {
    name: string;
    size: number;
    items: InventoryItem[];
    type: 'group' | 'player';
}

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
        if (!isInMainInventory(item) || item.isCurrentBackpack) continue;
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

export interface CraftPart {
    recipeId: string;
    /** Benötigte Menge je Herstellung; null bei nicht auswertbaren Mengen wie „1/2“. */
    need: number | null;
    have: number;
    ok: boolean;
}

export type CraftState = 'ok' | 'near' | 'no';

/** Zutaten mit Vorrat, wie oft das Rezept herstellbar ist und ob „fast“ (genau eine Zutat fehlt). */
export function craftInfo(recipe: Recipe, inventory: InventoryItem[]) {
    const parts: CraftPart[] = (recipe.components ?? []).map(c => {
        const raw = String(c.quantity ?? '');
        const need = raw.includes('/') || isNaN(parseFloat(raw)) ? null : parseFloat(raw);
        const have = ownedQuantity(c.recipeId, inventory);
        return { recipeId: c.recipeId, need, have, ok: need === null ? have > 0 : have >= need };
    });
    const missing = parts.filter(p => !p.ok);
    const counted = parts.filter(p => p.need !== null && p.need > 0);
    let max = counted.length > 0 ? Math.min(...counted.map(p => Math.floor(p.have / (p.need as number)))) : (missing.length === 0 ? 1 : 0);
    if (missing.length > 0) max = 0;
    // Nicht auswertbare Mengen: höchstens einmal (das Backend prüft verbindlich)
    if (parts.some(p => p.need === null) && max > 1) max = 1;
    const state: CraftState = max > 0 ? 'ok' : missing.length === 1 ? 'near' : 'no';
    return { parts, missing, max, state };
}

/** Rezepte, die der Spieler herstellen kann (vollständig bekannt, mit Zutaten). */
export function craftableRecipes(recipes: Recipe[]): Recipe[] {
    return recipes.filter(r => (r.components?.length ?? 0) > 0 && (r.permissionLevel ?? 'full') === 'full');
}

