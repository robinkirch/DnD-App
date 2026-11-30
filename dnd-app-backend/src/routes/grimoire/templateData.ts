import { indexTemplate, parseFormula, type ItemTemplateData } from '@tavern/shared';
import { saveItemTemplateDataSchema, templateDataQuerySchema, type z } from '@tavern/shared/schemas';
import { getGrimoirePoolUnchecked } from '../../grimoirePoolManager';
import { badRequest, notFound } from '../../httpError';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';
import { parseJson } from '../../util';
import { assertCanUseTemplate, loadTemplateVersion } from '../../services/templates';

/**
 * Systemwerte der Grimoire-Items je Spielvorlage (Platz, Modifikatoren, Aktionen, Felder).
 * Router hängt hinter `requireGrimoireEditor` (Grimoire-Ersteller oder DM einer Kampagne des Grimoires).
 */
const r = documentedRouter('/grimoires/:grimoireId', { tags: ['Grimoire content'] });

/** Prüft Plätze gegen die Vorlage und Formeln auf Syntax. */
async function assertValidItemData(templateId: string, data: ItemTemplateData) {
    const { template } = await loadTemplateVersion(templateId);
    const slots = new Set((template.slots ?? []).map(s => s.key));
    for (const slot of [data.slot, ...(data.occupies ?? [])]) {
        if (slot && !slots.has(slot)) throw badRequest(`Unknown equipment slot "${slot}".`);
    }
    const checks = indexTemplate(template).checks;
    for (const action of data.actions ?? []) {
        if (!checks.has(action.check)) throw badRequest(`Unknown check "${action.check}".`);
        if (action.bonus) {
            try { parseFormula(action.bonus); } catch (error) { throw badRequest(`Action bonus: ${(error as Error).message}`); }
        }
    }
    for (const mod of data.modifiers ?? []) {
        if (mod.op === 'append' || mod.op === 'variant') continue;
        try { parseFormula(mod.value); } catch (error) { throw badRequest(`Modifier ${mod.target}: ${(error as Error).message}`); }
    }
}

r.get('/template-data', {
    summary: 'Systemwerte aller Items für eine Vorlage',
    query: templateDataQuerySchema,
    response: { schema: schemas.ItemTemplateDataMap },
}, async (req, res) => {
    const { grimoireId } = req.params as { grimoireId: string };
    const { templateId } = req.query as z.output<typeof templateDataQuerySchema>;
    const pool = await getGrimoirePoolUnchecked(grimoireId);
    const [rows]: any = await pool.execute('SELECT recipeId, data FROM RecipeTemplateData WHERE templateId = ?', [templateId]);
    res.json(Object.fromEntries(rows.map((row: any) => [row.recipeId, parseJson(row.data, {})])));
});

r.put('/recipes/:recipeId/template-data/:templateId', {
    summary: 'Systemwerte eines Items speichern',
    description: 'Vorlage muss mitgeliefert oder eigene sein. Plätze müssen in der neuesten Version der Vorlage existieren.',
    body: saveItemTemplateDataSchema,
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const { grimoireId, recipeId, templateId } = req.params as { grimoireId: string; recipeId: string; templateId: string };
    await assertCanUseTemplate(templateId, req.user!.username);
    const { data } = req.body as z.output<typeof saveItemTemplateDataSchema>;
    await assertValidItemData(templateId, data as ItemTemplateData);
    const pool = await getGrimoirePoolUnchecked(grimoireId);
    const [recipe]: any = await pool.execute('SELECT id FROM Recipes WHERE id = ?', [recipeId]);
    if (!recipe[0]) throw notFound('Recipe not found.');
    await pool.execute(
        `INSERT INTO RecipeTemplateData (recipeId, templateId, data, updatedAt) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE data = VALUES(data), updatedAt = VALUES(updatedAt)`,
        [recipeId, templateId, JSON.stringify(data), Date.now()]);
    res.status(204).end();
});

r.delete('/recipes/:recipeId/template-data/:templateId', {
    summary: 'Systemwerte eines Items entfernen',
    response: { status: 204 },
}, async (req, res) => {
    const { grimoireId, recipeId, templateId } = req.params as { grimoireId: string; recipeId: string; templateId: string };
    const pool = await getGrimoirePoolUnchecked(grimoireId);
    await pool.execute('DELETE FROM RecipeTemplateData WHERE recipeId = ? AND templateId = ?', [recipeId, templateId]);
    res.status(204).end();
});

export default r.router;
