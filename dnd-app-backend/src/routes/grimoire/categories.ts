import { categorySchema, type z } from '@tavern/shared/schemas';
import { generateId } from '../../util';
import { getGrimoirePoolUnchecked } from '../../grimoirePoolManager';
import { HttpError, notFound } from '../../httpError';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';

/** Kategorien eines Grimoires (Router hängt hinter `requireGrimoireEditor`). */
const r = documentedRouter('/grimoires/:grimoireId', { tags: ['Grimoire content'] });

type CategoryInput = z.output<typeof categorySchema>;

async function upsertCategory(grimoireId: string, id: string, input: CategoryInput) {
    const pool = await getGrimoirePoolUnchecked(grimoireId);
    const order = input.order ?? 0;
    await pool.execute(
        'INSERT INTO Categories (id, name, `order`) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE name = VALUES(name), `order` = VALUES(`order`)',
        [id, input.name, order],
    );
    return { id, name: input.name, order };
}

r.post('/categories', {
    live: 'grimoire',
    summary: 'Kategorie anlegen',
    description: 'Optional mit Wunsch-`id` (409, falls vergeben).',
    body: categorySchema,
    response: { status: 201, schema: schemas.Category },
    errors: [403, 409],
}, async (req, res) => {
    const { grimoireId } = req.params as { grimoireId: string };
    const input = req.body as CategoryInput;
    const id = input.id || await generateId();
    if (input.id) {
        const [rows]: any = await (await getGrimoirePoolUnchecked(grimoireId)).execute('SELECT 1 FROM Categories WHERE id = ?', [id]);
        if (rows.length > 0) throw new HttpError(409, 'Category id already exists.');
    }
    res.status(201).json(await upsertCategory(grimoireId, id, input));
});

r.put('/categories/:categoryId', {
    live: 'grimoire',
    summary: 'Kategorie speichern (anlegen oder umbenennen)',
    body: categorySchema,
    response: { schema: schemas.Category },
    errors: [403],
}, async (req, res) => {
    const { grimoireId, categoryId } = req.params as { grimoireId: string; categoryId: string };
    res.json(await upsertCategory(grimoireId, categoryId, req.body as CategoryInput));
});

r.delete('/categories/:categoryId', {
    live: 'grimoire',
    summary: 'Kategorie löschen',
    description: 'Zuordnungen zu Rezepten entfallen (Kaskade).',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const { grimoireId, categoryId } = req.params as { grimoireId: string; categoryId: string };
    const [result]: any = await (await getGrimoirePoolUnchecked(grimoireId)).execute('DELETE FROM Categories WHERE id = ?', [categoryId]);
    if (result.affectedRows === 0) throw notFound('Category not found.');
    res.status(204).end();
});

r.delete('/categories', {
    live: 'grimoire',
    summary: 'Alle Kategorien löschen',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const { grimoireId } = req.params as { grimoireId: string };
    await (await getGrimoirePoolUnchecked(grimoireId)).execute('DELETE FROM Categories');
    res.status(204).end();
});

export default r.router;
