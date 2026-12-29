import type { ItemTemplateData } from '@tavern/shared';
import { saveItemTemplateDataSchema, templateDataQuerySchema, type z } from '@tavern/shared/schemas';
import type { Request, Response } from 'express';
import { getGrimoirePoolUnchecked } from '../../grimoirePoolManager';
import { notFound } from '../../httpError';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';
import { parseJson } from '../../util';
import { assertValidItemData } from '../../services/templates';

/**
 * Systemwerte der Grimoire-Items (Modifikatoren, Aktionen, Felder, weitere belegte Plätze) – eine Fassung je Item,
 * gültig für jede Spielvorlage (Tabelle `RecipeItemData`). Auf welchen Platz ein Item darf, kommt aus der Zuordnung
 * Kategorie → Platz (Vorlage + Kampagne), nicht aus den Werten.
 * Die alten Routen `…/template-data` bleiben als veraltete Aliase (die Vorlage wird ignoriert).
 * Router hängt hinter `requireGrimoireEditor` (Grimoire-Ersteller oder DM einer Kampagne des Grimoires).
 */
const r = documentedRouter('/grimoires/:grimoireId', { tags: ['Grimoire content'] });

async function listItemData(req: Request, res: Response) {
    const { grimoireId } = req.params as { grimoireId: string };
    const pool = await getGrimoirePoolUnchecked(grimoireId);
    const [rows]: any = await pool.execute('SELECT recipeId, data FROM RecipeItemData');
    res.json(Object.fromEntries(rows.map((row: any) => [row.recipeId, parseJson(row.data, {})])));
}

async function saveItemData(req: Request, res: Response) {
    const { grimoireId, recipeId } = req.params as { grimoireId: string; recipeId: string };
    const { data } = req.body as z.output<typeof saveItemTemplateDataSchema>;
    const { slot: _ignored, equipSlots: _output, categories: _names, ...values } = data as ItemTemplateData;
    assertValidItemData(values);
    const pool = await getGrimoirePoolUnchecked(grimoireId);
    const [recipe]: any = await pool.execute('SELECT id FROM Recipes WHERE id = ?', [recipeId]);
    if (!recipe[0]) throw notFound('Recipe not found.');
    await pool.execute(
        `INSERT INTO RecipeItemData (recipeId, data, updatedAt) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data), updatedAt = VALUES(updatedAt)`,
        [recipeId, JSON.stringify(values), Date.now()]);
    res.status(204).end();
}

async function deleteItemData(req: Request, res: Response) {
    const { grimoireId, recipeId } = req.params as { grimoireId: string; recipeId: string };
    const pool = await getGrimoirePoolUnchecked(grimoireId);
    await pool.execute('DELETE FROM RecipeItemData WHERE recipeId = ?', [recipeId]);
    res.status(204).end();
}

r.get('/item-data', {
    summary: 'Systemwerte aller Items',
    description: 'Eine Fassung je Item, gültig für jede Spielvorlage (Werte, die eine Vorlage nicht kennt, wirken dort nicht).',
    response: { schema: schemas.ItemTemplateDataMap },
}, listItemData);

r.put('/recipes/:recipeId/item-data', {
    live: 'grimoire',
    summary: 'Systemwerte eines Items speichern',
    description: 'Formeln werden auf Syntax geprüft. `slot` und `equipSlots` werden nicht gespeichert (der Platz kommt aus der Zuordnung Kategorie → Platz).',
    body: saveItemTemplateDataSchema,
    response: { status: 204 },
}, saveItemData);

r.delete('/recipes/:recipeId/item-data', {
    live: 'grimoire',
    summary: 'Systemwerte eines Items entfernen',
    response: { status: 204 },
}, deleteItemData);

// ----------------------------------------------------------------------------- veraltet (bis Backend 3.63)

r.get('/template-data', {
    summary: 'Veraltet: wie GET /item-data (templateId wird ignoriert)',
    query: templateDataQuerySchema,
    response: { schema: schemas.ItemTemplateDataMap },
}, listItemData);

r.put('/recipes/:recipeId/template-data/:templateId', {
    live: 'grimoire',
    summary: 'Veraltet: wie PUT /recipes/:recipeId/item-data (templateId wird ignoriert)',
    body: saveItemTemplateDataSchema,
    response: { status: 204 },
}, saveItemData);

r.delete('/recipes/:recipeId/template-data/:templateId', {
    live: 'grimoire',
    summary: 'Veraltet: wie DELETE /recipes/:recipeId/item-data (templateId wird ignoriert)',
    response: { status: 204 },
}, deleteItemData);

export default r.router;
