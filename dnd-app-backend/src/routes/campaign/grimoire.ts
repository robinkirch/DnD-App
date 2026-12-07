import { mainPool } from '../../grimoirePoolManager';
import { ctxOf } from '../../campaignAccess';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';
import { baseUrlOf } from '../../services/images';
import { getRecipesForUser } from '../../services/recipes';

/** Grimoire-Inhalte aus Sicht einer Kampagne (Rezepte nach den Rechten des Users gefiltert). */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Campaign content'] });

r.get('/grimoire', {
    summary: 'Grimoire der Kampagne (Kategorien, Seltenheiten, Rezepte)',
    description: 'Rezepte gefiltert nach den Rechten des Users in dieser Kampagne. Editoren (Grimoire-Ersteller, DM) erhalten alles inkl. `secretDescription`. Ohne `connectionString`.',
    response: { schema: schemas.Grimoire },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const [grimoireRows]: any = await mainPool.execute(
        'SELECT id, name, description, creatorUsername, color, symbol FROM Grimoires WHERE id = ?', [ctx.grimoireId]);
    const [categories] = await ctx.pool.execute('SELECT id, name, `order` FROM Categories ORDER BY `order` DESC');
    const [rarities] = await ctx.pool.execute('SELECT id, name, color, `order` FROM Rarities ORDER BY `order`');
    const recipes = await getRecipesForUser(ctx.pool, ctx.grimoireId, ctx.username, baseUrlOf(req), ctx.campaignId);

    res.json({
        ...(grimoireRows[0] ?? { id: ctx.grimoireId, name: '', description: null, creatorUsername: '' }),
        categories,
        rarities,
        recipes,
    });
});

r.get('/damage-types', {
    summary: 'Schadensarten (für Resistenzen/Immunitäten im Bestiarium)',
    response: { schema: schemas.DamageType.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const [rows] = await ctx.pool.execute('SELECT id, name, category FROM DamageTypes ORDER BY category, name');
    res.json(rows);
});

export default r.router;
