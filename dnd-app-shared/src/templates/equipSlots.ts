import type { GameTemplate } from './types';

/**
 * Ausrüstungsplätze eines Items (seit Shared 0.84.0): Die Systemwerte liegen am Item und gelten für jede Vorlage,
 * auf welchen Platz ein Item darf, sagt allein die Zuordnung Kategorie → Platz.
 * - Vorlage: `slots[].categories` = Kategorie-**Namen** (Groß-/Kleinschreibung egal), gilt für jedes Grimoire.
 * - Kampagne: `inventorySettings.equipSlots[<platz>]` = Kategorie-**IDs** und einzelne Rezept-IDs; ist ein Platz dort
 *   eingetragen, ersetzt er den Standard der Vorlage für diesen Platz.
 */
export interface EquipSlotRule {
    /** Kategorie-IDs des Grimoires. */
    categories: string[];
    /** Einzelne Rezept-IDs, die zusätzlich erlaubt sind. */
    items: string[];
}

export type EquipSlotSettings = Record<string, EquipSlotRule>;

export const MAX_EQUIP_SLOT_ENTRIES = 500;

/** Vergleichsform eines Kategorienamens. */
export function categoryKey(name: string): string {
    return name.trim().toLocaleLowerCase('de');
}

export interface EquipCandidate {
    recipeId?: string | null;
    /** Kategorien des Rezepts (ID + Name). */
    categories: readonly { id: string; name: string }[];
}

/** Plätze der Vorlage, auf die das Item darf (Reihenfolge der Vorlage). Freie Items (ohne Rezept) haben keine. */
export function equipSlotsFor(template: Pick<GameTemplate, 'slots'> | null | undefined, settings: EquipSlotSettings | null | undefined, item: EquipCandidate): string[] {
    if (!item.recipeId) return [];
    const ids = new Set(item.categories.map(c => c.id));
    const names = new Set(item.categories.map(c => categoryKey(c.name)));
    const result: string[] = [];
    for (const slot of template?.slots ?? []) {
        const own = settings?.[slot.key];
        const ok = own
            ? own.items.includes(item.recipeId) || own.categories.some(id => ids.has(id))
            : (slot.categories ?? []).some(name => names.has(categoryKey(name)));
        if (ok) result.push(slot.key);
    }
    return result;
}

/** Bereinigt die Kampagnen-Zuordnung (nur bekannte Form, leere Einträge bleiben = „nichts erlaubt“). */
export function sanitizeEquipSlots(value: unknown): EquipSlotSettings | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const result: EquipSlotSettings = {};
    const list = (v: unknown) => [...new Set((Array.isArray(v) ? v : []).filter((s): s is string => typeof s === 'string' && s.length > 0 && s.length <= 255))].slice(0, MAX_EQUIP_SLOT_ENTRIES);
    for (const [key, rule] of Object.entries(value as Record<string, unknown>)) {
        if (!key || key.length > 64 || !rule || typeof rule !== 'object') continue;
        const r = rule as Record<string, unknown>;
        result[key] = { categories: list(r.categories), items: list(r.items) };
    }
    return Object.keys(result).length ? result : undefined;
}
