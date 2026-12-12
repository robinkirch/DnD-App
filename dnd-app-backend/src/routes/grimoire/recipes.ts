import type { Request } from 'express';
import type { PoolConnection } from 'mysql2/promise';
import { recipeSchema, type RecipeInput } from '@tavern/shared/schemas';
import { generateId } from '../../util';
import logger from '../../logger';
import { getGrimoirePoolUnchecked } from '../../grimoirePoolManager';
import { withTransaction } from '../../db';
import { HttpError, notFound } from '../../httpError';
import { baseUrlOf, cleanupReplacedImage, imageKeyOf, imageKeyPrefix, processImageField, removeImage } from '../../services/images';
import { fetchAllRecipesWithDetails } from '../../services/recipes';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';

/** Rezepte eines Grimoires bearbeiten (Router hängt hinter `requireGrimoireEditor`). */
const r = documentedRouter('/grimoires/:grimoireId', { tags: ['Grimoire content'] });

async function loadRecipe(req: Request, grimoireId: string, recipeId: string) {
    const pool = await getGrimoirePoolUnchecked(grimoireId);
    const [recipe] = await fetchAllRecipesWithDetails(pool, grimoireId, baseUrlOf(req), recipeId);
    return recipe ? { ...recipe, permissionLevel: 'full' } : undefined;
}

/** Rezept anlegen (exists=false) oder vollständig ersetzen; Kategorien und Zutaten werden ersetzt. */
async function saveRecipe(connection: PoolConnection, grimoireId: string, id: string, recipe: RecipeInput, exists: boolean) {
    const oldKey = exists ? await imageKeyOf(connection, 'Recipes', id) : null;
    const image = await processImageField(recipe.image, imageKeyPrefix.recipe(grimoireId, id), 'recipe');
    const metadata = recipe.metadata === undefined || recipe.metadata === null || recipe.metadata === ''
        ? null
        : (typeof recipe.metadata === 'string' ? recipe.metadata : JSON.stringify(recipe.metadata));
    const values = [
        recipe.name, recipe.description ?? '', recipe.secretDescription || null, recipe.rarityId || null,
        recipe.value || null, recipe.aliases || null, recipe.isFood ? 1 : 0, recipe.isBackpack ? 1 : 0, metadata,
    ];

    if (exists) {
        await connection.execute(
            `UPDATE Recipes SET name = ?, description = ?, secretDescription = ?, rarityId = ?, value = ?, aliases = ?,
                isFood = ?, isBackpack = ?, metadata = ?${image.action === 'set' ? ', imageKey = ?, image = NULL' : ''} WHERE id = ?`,
            image.action === 'set' ? [...values, image.key, id] : [...values, id],
        );
    } else {
        await connection.execute(
            `INSERT INTO Recipes (name, description, secretDescription, rarityId, value, aliases, isFood, isBackpack, metadata, imageKey, id)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [...values, image.action === 'set' ? image.key : null, id],
        );
    }

    await cleanupReplacedImage(oldKey, image);

    await connection.execute('DELETE FROM RecipeCategories WHERE recipeId = ?', [id]);
    for (const categoryId of new Set(recipe.categoryIds ?? [])) {
        await connection.execute('INSERT INTO RecipeCategories (recipeId, categoryId) VALUES (?, ?)', [id, categoryId]);
    }
    await connection.execute('DELETE FROM RecipeComponents WHERE parentRecipeId = ?', [id]);
    const seen = new Set<string>();
    for (const component of recipe.components ?? []) {
        if (seen.has(component.recipeId)) continue; // Primärschlüssel (parent, component)
        seen.add(component.recipeId);
        await connection.execute('INSERT INTO RecipeComponents (parentRecipeId, componentRecipeId, quantity) VALUES (?, ?, ?)',
            [id, component.recipeId, component.quantity]);
    }
}

const recipeExists = async (connection: PoolConnection, id: string) => {
    const [rows]: any = await connection.execute('SELECT 1 FROM Recipes WHERE id = ? FOR UPDATE', [id]);
    return rows.length > 0;
};

r.post('/recipes', {
    live: 'grimoire',
    summary: 'Rezept anlegen',
    description: 'Optional mit Wunsch-`id` (409, falls vergeben). Kategorien und Zutaten werden mitgespeichert.',
    body: recipeSchema,
    response: { status: 201, schema: schemas.Recipe },
    errors: [403, 409],
}, async (req, res) => {
    const { grimoireId } = req.params as { grimoireId: string };
    const recipe = req.body as RecipeInput;
    const id = recipe.id || await generateId();

    await withTransaction(await getGrimoirePoolUnchecked(grimoireId), async connection => {
        if (recipe.id && await recipeExists(connection, id)) throw new HttpError(409, 'Recipe id already exists.');
        await saveRecipe(connection, grimoireId, id, recipe, false);
    });
    logger.info('Recipe created', { grimoireId, recipeId: id, username: req.user!.username });
    res.status(201).json(await loadRecipe(req, grimoireId, id));
});

r.put('/recipes/:recipeId', {
    live: 'grimoire',
    summary: 'Rezept speichern (anlegen oder ersetzen)',
    description: '`image`: Data-URI = neu, URL/fehlt = unverändert, null = entfernen.',
    body: recipeSchema,
    response: { schema: schemas.Recipe },
    errors: [403],
}, async (req, res) => {
    const { grimoireId, recipeId } = req.params as { grimoireId: string; recipeId: string };
    await withTransaction(await getGrimoirePoolUnchecked(grimoireId), async connection => {
        await saveRecipe(connection, grimoireId, recipeId, req.body as RecipeInput, await recipeExists(connection, recipeId));
    });
    logger.info('Recipe saved', { grimoireId, recipeId, username: req.user!.username });
    res.json(await loadRecipe(req, grimoireId, recipeId));
});

r.delete('/recipes/:recipeId', {
    live: 'grimoire',
    summary: 'Rezept löschen',
    description: 'Inventar-Items mit diesem Rezept werden zu eigenen Items; Verwendungen als Zutat entfallen.',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const { grimoireId, recipeId } = req.params as { grimoireId: string; recipeId: string };
    const imageKey = await withTransaction(await getGrimoirePoolUnchecked(grimoireId), async connection => {
        if (!(await recipeExists(connection, recipeId))) throw notFound('Recipe not found.');
        const key = await imageKeyOf(connection, 'Recipes', recipeId);
        await connection.execute('UPDATE InventoryItems SET recipeId = NULL, isCustom = 1 WHERE recipeId = ?', [recipeId]);
        await connection.execute('DELETE FROM Recipes WHERE id = ?', [recipeId]); // Kategorien/Zutaten per Kaskade
        return key;
    });
    await removeImage(imageKey);
    logger.info('Recipe deleted', { grimoireId, recipeId, username: req.user!.username });
    res.status(204).end();
});

export default r.router;
