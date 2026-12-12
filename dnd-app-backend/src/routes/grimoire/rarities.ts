import { raritySchema, type z } from '@tavern/shared/schemas';
import { generateId } from '../../util';
import { getGrimoirePoolUnchecked } from '../../grimoirePoolManager';
import { withTransaction } from '../../db';
import { HttpError, notFound } from '../../httpError';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';

/** Seltenheiten eines Grimoires (Router hängt hinter `requireGrimoireEditor`). */
const r = documentedRouter('/grimoires/:grimoireId', { tags: ['Grimoire content'] });

type RarityInput = z.output<typeof raritySchema>;

/** Anlegen (neue Einträge ans Ende der Sortierung) oder Name/Farbe ändern. */
async function upsertRarity(grimoireId: string, id: string, input: RarityInput) {
    return withTransaction(await getGrimoirePoolUnchecked(grimoireId), async connection => {
        const [existing]: any = await connection.execute('SELECT `order` FROM Rarities WHERE id = ? FOR UPDATE', [id]);
        let order: number;
        if (existing[0]) {
            order = existing[0].order;
            await connection.execute('UPDATE Rarities SET name = ?, color = ? WHERE id = ?', [input.name, input.color ?? null, id]);
        } else {
            const [rows]: any = await connection.execute('SELECT MAX(`order`) AS maxOrder FROM Rarities');
            order = (rows[0]?.maxOrder ?? 0) + 1;
            await connection.execute('INSERT INTO Rarities (id, name, color, `order`) VALUES (?, ?, ?, ?)', [id, input.name, input.color ?? null, order]);
        }
        return { id, name: input.name, color: input.color ?? null, order };
    });
}

r.post('/rarities', {
    live: 'grimoire',
    summary: 'Seltenheit anlegen',
    description: 'Optional mit Wunsch-`id` (409, falls vergeben). Neue Einträge kommen ans Ende der Sortierung.',
    body: raritySchema,
    response: { status: 201, schema: schemas.Rarity },
    errors: [403, 409],
}, async (req, res) => {
    const { grimoireId } = req.params as { grimoireId: string };
    const input = req.body as RarityInput;
    const id = input.id || await generateId();
    if (input.id) {
        const [rows]: any = await (await getGrimoirePoolUnchecked(grimoireId)).execute('SELECT 1 FROM Rarities WHERE id = ?', [id]);
        if (rows.length > 0) throw new HttpError(409, 'Rarity id already exists.');
    }
    res.status(201).json(await upsertRarity(grimoireId, id, input));
});

r.put('/rarities/:rarityId', {
    live: 'grimoire',
    summary: 'Seltenheit speichern (anlegen oder ändern)',
    body: raritySchema,
    response: { schema: schemas.Rarity },
    errors: [403],
}, async (req, res) => {
    const { grimoireId, rarityId } = req.params as { grimoireId: string; rarityId: string };
    res.json(await upsertRarity(grimoireId, rarityId, req.body as RarityInput));
});

r.delete('/rarities/:rarityId', {
    live: 'grimoire',
    summary: 'Seltenheit löschen',
    description: 'Rezepte mit dieser Seltenheit verlieren die Zuordnung (Kaskade SET NULL).',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const { grimoireId, rarityId } = req.params as { grimoireId: string; rarityId: string };
    const [result]: any = await (await getGrimoirePoolUnchecked(grimoireId)).execute('DELETE FROM Rarities WHERE id = ?', [rarityId]);
    if (result.affectedRows === 0) throw notFound('Rarity not found.');
    res.status(204).end();
});

r.delete('/rarities', {
    live: 'grimoire',
    summary: 'Alle Seltenheiten löschen',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const { grimoireId } = req.params as { grimoireId: string };
    await (await getGrimoirePoolUnchecked(grimoireId)).execute('DELETE FROM Rarities');
    res.status(204).end();
});

export default r.router;
