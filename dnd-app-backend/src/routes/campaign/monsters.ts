import type { Request } from 'express';
import { monsterSchema, type z } from '@tavern/shared/schemas';
import { generateId, getUsersByIds, parseJson } from '../../util';
import logger from '../../logger';
import { customLogger, displayNames, entityRef, userRef } from '../../logService';
import { HttpError, notFound } from '../../httpError';
import { assertCanEditEntry, ctxOf, type CampaignContext } from '../../campaignAccess';
import { loadPlayerPermissions } from '../../services/permissions';
import { baseUrlOf, cleanupReplacedImage, imageKeyOf, imageKeyPrefix, imageUrlFactory, processImageField, removeImage } from '../../services/images';
import { withMarkdownRefs } from '../../services/refs';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';

/**
 * Bestiarium einer Kampagne. Lesen und Anlegen: alle Mitglieder.
 * Ändern und Löschen: Ersteller des Eintrags, DM der Kampagne oder Spieler mit `canEditBestiary`.
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Monsters'] });

type MonsterInput = z.output<typeof monsterSchema>;

/** Spielerrecht „Bestiarium bearbeiten“: auch fremde Einträge ändern und löschen. */
async function canEditAllMonsters(ctx: CampaignContext): Promise<boolean> {
    return ctx.isDm || (await loadPlayerPermissions(ctx.pool, ctx.user.id)).canEditBestiary;
}

/** Monster der Kampagne laden (optional nur eines), Bild als signierte URL. */
async function loadMonsters(req: Request, ctx: CampaignContext, monsterId?: string) {
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, campaignId, name, behavior, hitPoints, description, resistances, immunities, vulnerabilities,
                location, isNPC, creatorId, imageKey
         FROM Monsters WHERE campaignId = ? ${monsterId ? 'AND id = ?' : ''}`,
        monsterId ? [ctx.campaignId, monsterId] : [ctx.campaignId],
    );
    const creators = await getUsersByIds(ctx.pool, rows.map((row: any) => row.creatorId));
    const names = await displayNames(ctx.pool, rows.map((row: any) => row.creatorId).filter(Boolean));
    const toUrl = imageUrlFactory(baseUrlOf(req));
    const entries = rows.map(({ imageKey, ...row }: any) => ({
        ...row,
        image: toUrl(imageKey),
        isNPC: Boolean(row.isNPC),
        creatorUsername: creators.get(row.creatorId)?.name ?? '',
        creatorName: names.get(row.creatorId) ?? '',
        resistances: parseJson(row.resistances, []),
        immunities: parseJson(row.immunities, []),
        vulnerabilities: parseJson(row.vulnerabilities, []),
    }));
    return withMarkdownRefs({ pool: ctx.pool, baseUrl: baseUrlOf(req), grimoireId: ctx.grimoireId, campaignId: ctx.campaignId, username: ctx.username, isDm: ctx.isDm }, entries as any[], 'description');
}

/** Anlegen oder vollständig ersetzen (Bild: siehe processImageField). */
async function saveMonster(ctx: CampaignContext, id: string, input: MonsterInput, exists: boolean) {
    const oldKey = exists ? await imageKeyOf(ctx.pool, 'Monsters', id) : null;
    const image = await processImageField(input.image, imageKeyPrefix.monster(ctx.grimoireId, id), 'monster');
    const values = [
        input.name,
        input.behavior || 'neutral',
        input.hitPoints ?? null,
        input.description || '',
        JSON.stringify(input.resistances || []),
        JSON.stringify(input.immunities || []),
        JSON.stringify(input.vulnerabilities || []),
        input.location || '',
        input.isNPC ? 1 : 0,
    ];

    if (exists) {
        await ctx.pool.execute(
            `UPDATE Monsters SET name = ?, behavior = ?, hitPoints = ?, description = ?, resistances = ?, immunities = ?,
                vulnerabilities = ?, location = ?, isNPC = ?${image.action === 'set' ? ', imageKey = ?, image = NULL' : ''} WHERE id = ? AND campaignId = ?`,
            image.action === 'set' ? [...values, image.key, id, ctx.campaignId] : [...values, id, ctx.campaignId],
        );
    } else {
        await ctx.pool.execute(
            `INSERT INTO Monsters (name, behavior, hitPoints, description, resistances, immunities, vulnerabilities, location, isNPC,
                imageKey, id, campaignId, creatorId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [...values, image.action === 'set' ? image.key : null, id, ctx.campaignId, ctx.user.id],
        );
    }
    await cleanupReplacedImage(oldKey, image);
    const kind = input.isNPC ? 'NPC' : 'Creature';
    await customLogger({ level: 'info', message: `${kind} ${entityRef('monster', id, input.name)} ${exists ? 'updated' : 'added'} by ${userRef(ctx.user.id)}`, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });
}

async function findMonster(ctx: CampaignContext, id: string): Promise<{ campaignId: string; creatorId: string } | undefined> {
    const [rows]: any = await ctx.pool.execute('SELECT campaignId, creatorId FROM Monsters WHERE id = ?', [id]);
    return rows[0];
}

r.get('/monsters', {
    summary: 'Bestiarium der Kampagne',
    response: { schema: schemas.Monster.array() },
}, async (req, res) => {
    res.json(await loadMonsters(req, ctxOf(req)));
});

r.post('/monsters', {
    live: 'monsters',
    summary: 'Monster/NPC anlegen',
    description: 'Alle Mitglieder. Optional mit Wunsch-`id` (409, falls vergeben).',
    body: monsterSchema,
    response: { status: 201, schema: schemas.Monster },
    errors: [409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const input = req.body as MonsterInput;
    const id = input.id || await generateId();
    if (input.id && await findMonster(ctx, id)) throw new HttpError(409, 'Monster id already exists.');

    await saveMonster(ctx, id, input, false);
    logger.info('Monster created', { campaignId: ctx.campaignId, monsterId: id, username: ctx.username });
    res.status(201).json((await loadMonsters(req, ctx, id))[0]);
});

r.put('/monsters/:monsterId', {
    live: 'monsters',
    summary: 'Monster/NPC speichern (anlegen oder ersetzen)',
    description: 'Existiert die ID, dürfen nur Ersteller, DM oder Spieler mit `canEditBestiary` ändern. Sonst wird das Monster mit dieser ID angelegt.',
    body: monsterSchema,
    response: { schema: schemas.Monster },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { monsterId } = req.params as { monsterId: string };
    const existing = await findMonster(ctx, monsterId);
    if (existing) assertCanEditEntry(ctx, existing, await canEditAllMonsters(ctx));

    await saveMonster(ctx, monsterId, req.body as MonsterInput, !!existing);
    logger.info('Monster saved', { campaignId: ctx.campaignId, monsterId, username: ctx.username });
    res.json((await loadMonsters(req, ctx, monsterId))[0]);
});

r.delete('/monsters/:monsterId', {
    live: 'monsters',
    summary: 'Monster/NPC löschen',
    description: 'Ersteller des Eintrags, DM oder Spieler mit `canEditBestiary`.',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { monsterId } = req.params as { monsterId: string };
    const existing = await findMonster(ctx, monsterId);
    if (!existing) throw notFound('Monster not found.');
    assertCanEditEntry(ctx, existing, await canEditAllMonsters(ctx));

    const imageKey = await imageKeyOf(ctx.pool, 'Monsters', monsterId);
    const [nameRows]: any = await ctx.pool.execute('SELECT name, isNPC FROM Monsters WHERE id = ?', [monsterId]);
    await ctx.pool.execute('DELETE FROM Monsters WHERE id = ? AND campaignId = ?', [monsterId, ctx.campaignId]);
    await removeImage(imageKey);
    logger.info('Monster deleted', { campaignId: ctx.campaignId, monsterId, username: ctx.username });
    await customLogger({ level: 'warn', message: `${nameRows[0]?.isNPC ? 'NPC' : 'Creature'} ${entityRef('monster', monsterId, nameRows[0]?.name ?? monsterId)} deleted by ${userRef(ctx.user.id)}`, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });
    res.status(204).end();
});

export default r.router;
