import type { PermissionLevel, PlayerPermissions } from './types';

/** Rechte eines Spielers ohne Einträge (alles erlaubt außer Tracking/fremde Bestiarium-Einträge). */
export function emptyPlayerPermissions(): PlayerPermissions {
    return { categories: {}, recipes: {}, canEditTracking: false, canEditBestiary: false };
}

/**
 * Rezept-Rechte (full/partial/none) – gemeinsame Logik für Backend (Filterung) und Frontend (Anzeige).
 *
 * Regeln:
 * - Ausnahme für das Rezept (`recipes[recipeId]`) hinterlegt → diese Stufe gilt (auch großzügiger als die Kategorie).
 * - Sonst: Kategorie ohne Eintrag → `full`; die strengste Kategorie des Rezepts gilt (`none` vor `partial` vor `full`).
 * - Keine Rechte hinterlegt → `full`.
 */
export function recipePermission(
    recipe: { id: string; categoryIds?: readonly string[] | null },
    permissions: Readonly<Pick<PlayerPermissions, 'categories' | 'recipes'>> | null | undefined,
): PermissionLevel {
    if (!permissions) return 'full';
    const override = permissions.recipes?.[recipe.id];
    if (override) return override;

    const categories = permissions.categories ?? {};
    let level: PermissionLevel = 'full';
    for (const categoryId of recipe.categoryIds ?? []) {
        const perm = categories[categoryId] ?? 'full';
        if (perm === 'none') return 'none';
        if (perm === 'partial') level = 'partial';
    }
    return level;
}

/** Wie viel Zugriff gewährt eine Stufe? (für „großzügigste Stufe“ über mehrere Kampagnen) */
const RANK: Record<PermissionLevel, number> = { none: 0, partial: 1, full: 2 };

/** Die großzügigere von zwei Stufen. */
export function mostPermissive(a: PermissionLevel, b: PermissionLevel): PermissionLevel {
    return RANK[a] >= RANK[b] ? a : b;
}

/**
 * Wendet eine Stufe auf ein Rezept an (für Spieler):
 * - `none` → null (Rezept wird nicht ausgeliefert)
 * - `partial` → ohne Beschreibung und Zutaten
 * - `full` → vollständig
 * `secretDescription` wird für Spieler immer entfernt.
 */
export function applyRecipePermission<T extends { description?: unknown; components?: unknown; secretDescription?: unknown }>(
    recipe: T,
    level: PermissionLevel,
): (Omit<T, 'secretDescription'> & { permissionLevel: PermissionLevel; secretDescription: null }) | null {
    if (level === 'none') return null;
    const base = { ...recipe, secretDescription: null, permissionLevel: level };
    if (level === 'partial') {
        return { ...base, description: '', components: [] };
    }
    return base;
}
