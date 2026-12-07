import { applyRecipePermission, emptyPlayerPermissions, mostPermissive, recipePermission, type PermissionLevel, type PlayerPermissions } from '@tavern/shared';
import type { Queryable } from '../db';
import { mainPool } from '../grimoirePoolManager';
import { isGrimoireEditor } from '../campaignAccess';
import { notFound } from '../httpError';
import { loadPermissionsForUsername } from './permissions';
import { imageUrlFactory } from './images';

/**
 * Rezepte laden und – für Spieler – nach den Kampagnen-Rechten (full/partial/none) filtern.
 * Die Regeln selbst stehen in `@tavern/shared` (`recipePermission`, `applyRecipePermission`).
 */

/** Spalten von `Recipes` ohne Bilddaten (nur der Dateischlüssel für die Bild-URL). */
const RECIPE_COLUMNS = 'id, name, description, secretDescription, rarityId, value, aliases, isFood, isBackpack, metadata, imageKey';

/**
 * Alle Rezepte eines Grimoires inkl. Kategorie-IDs und Komponenten, nach Name sortiert.
 * `image` enthält eine signierte Bild-URL (oder null) statt Base64. Mit `recipeId` nur dieses eine Rezept.
 */
export async function fetchAllRecipesWithDetails(db: Queryable, grimoireId: string, baseUrl: string, recipeId?: string) {
    const filter = recipeId ? ' WHERE id = ?' : '';
    const [recipes]: any = await db.execute(`SELECT ${RECIPE_COLUMNS} FROM Recipes${filter}`, recipeId ? [recipeId] : []);
    const [categories]: any = await db.execute(`SELECT recipeId, categoryId FROM RecipeCategories${recipeId ? ' WHERE recipeId = ?' : ''}`, recipeId ? [recipeId] : []);
    const [components]: any = await db.execute(`SELECT parentRecipeId, componentRecipeId, quantity FROM RecipeComponents${recipeId ? ' WHERE parentRecipeId = ?' : ''}`, recipeId ? [recipeId] : []);

    const categoriesByRecipe = new Map<string, string[]>();
    for (const c of categories) {
        const list = categoriesByRecipe.get(c.recipeId) ?? [];
        list.push(c.categoryId);
        categoriesByRecipe.set(c.recipeId, list);
    }

    const componentsByRecipe = new Map<string, { recipeId: string; quantity: string }[]>();
    for (const c of components) {
        const list = componentsByRecipe.get(c.parentRecipeId) ?? [];
        list.push({ recipeId: c.componentRecipeId, quantity: c.quantity });
        componentsByRecipe.set(c.parentRecipeId, list);
    }

    const toUrl = imageUrlFactory(baseUrl);
    return (recipes as any[])
        .map(({ imageKey, ...recipe }) => ({
            ...recipe,
            image: toUrl(imageKey),
            categoryIds: categoriesByRecipe.get(recipe.id) ?? [],
            components: componentsByRecipe.get(recipe.id) ?? [],
        }))
        .sort((a, b) => String(a.name ?? '').localeCompare(String(b.name ?? ''), undefined, { sensitivity: 'base' }));
}

/** Zugriff eines Users auf die Rezepte eines Grimoires. */
export type RecipeAccess =
    | { editor: true }
    | { editor: false; permissionSets: PlayerPermissions[] };

/**
 * Ermittelt die Rezept-Rechte eines Users.
 * - Editor (Grimoire-Ersteller oder DM einer Kampagne des Grimoires): alles.
 * - Mit `campaignId`: Rechte des Users in genau dieser Kampagne (Mitgliedschaft wird geprüft).
 * - Ohne `campaignId`: großzügigste Stufe über alle Kampagnen des Users mit diesem Grimoire.
 */
export async function getRecipeAccess(
    grimoirePool: Queryable,
    grimoireId: string,
    username: string,
    campaignId?: string,
): Promise<RecipeAccess> {
    if (await isGrimoireEditor(grimoireId, username)) return { editor: true };

    const [campaignRows]: any = await mainPool.execute(
        `SELECT c.id FROM Campaigns c JOIN CampaignPlayers cp ON cp.campaignId = c.id
         WHERE c.grimoireId = ? AND cp.username = ? ${campaignId ? 'AND c.id = ?' : ''}`,
        campaignId ? [grimoireId, username, campaignId] : [grimoireId, username],
    );
    if (campaignId && campaignRows.length === 0) throw notFound('Campaign not found or access denied.');
    if (campaignRows.length === 0) return { editor: false, permissionSets: [emptyPlayerPermissions()] };

    const ids: string[] = campaignRows.map((r: any) => r.id);
    const sets = await loadPermissionsForUsername(grimoirePool, ids, username);
    return { editor: false, permissionSets: sets.length > 0 ? sets : [emptyPlayerPermissions()] };
}

/** Stufe eines Rezepts für einen Spieler (großzügigste über alle Rechte-Sätze). */
export function permissionFor(recipe: { id: string; categoryIds: string[] }, access: RecipeAccess): PermissionLevel {
    if (access.editor) return 'full';
    return access.permissionSets
        .map(set => recipePermission(recipe, set))
        .reduce<PermissionLevel>(mostPermissive, 'none');
}

/**
 * Filtert Rezepte für einen User: Editoren bekommen alles, Spieler nur, was ihre Stufe erlaubt
 * (`none` entfällt, `partial` ohne Beschreibung/Zutaten, `secretDescription` immer entfernt).
 * Jedes Rezept bekommt `permissionLevel`.
 */
export function filterRecipesForAccess<T extends { id: string; categoryIds: string[]; description?: unknown; components?: unknown; secretDescription?: unknown }>(
    recipes: T[],
    access: RecipeAccess,
) {
    if (access.editor) return recipes.map(recipe => ({ ...recipe, permissionLevel: 'full' as PermissionLevel }));
    return recipes.flatMap(recipe => {
        const filtered = applyRecipePermission(recipe, permissionFor(recipe, access));
        return filtered ? [filtered] : [];
    });
}

/** Rezepte laden und für den User filtern. */
export async function getRecipesForUser(
    grimoirePool: Queryable,
    grimoireId: string,
    username: string,
    baseUrl: string,
    campaignId?: string,
) {
    const [recipes, access] = await Promise.all([
        fetchAllRecipesWithDetails(grimoirePool, grimoireId, baseUrl),
        getRecipeAccess(grimoirePool, grimoireId, username, campaignId),
    ]);
    return filterRecipesForAccess(recipes, access);
}
