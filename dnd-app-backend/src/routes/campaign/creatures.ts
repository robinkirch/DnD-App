import type { Request } from 'express';
import { emptyCreature, revealedMonster, type CreatureValues } from '@tavern/shared';
import { creatureFromMonsterSchema, creatureImportSchema, creatureRevealSchema, creatureSchema, type z } from '@tavern/shared/schemas';
import { assertCampaignDm, ctxOf, type CampaignContext } from '../../campaignAccess';
import { schemas } from '../../docs/openapi';
import { documentedRouter } from '../../http/documentedRouter';
import { notFound } from '../../httpError';
import { customLogger, entityRef, userRef } from '../../logService';
import logger from '../../logger';
import { importCreaturePackage } from '../../services/creaturePackages';
import { creatureData, listCreatures, loadCreature, type CreatureRow } from '../../services/creatures';
import { baseUrlOf, cleanupReplacedImage, copyImage, imageKeyPrefix, imageUrlFactory, processImageField, removeImage } from '../../services/images';
import { generateId } from '../../util';

/**
 * Monstersammlung: gehört zum Grimoire und gilt in allen seinen Kampagnen. Alles hier nur für den DM (auch Lesen).
 * Spieler erfahren davon nur das Bild der Figuren; ins Bestiarium kommt ein Monster erst über `reveal` (dann mit Werten, ohne Notizen).
 * Keine Protokolleinträge außer bei `reveal` (das Protokoll sehen alle).
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Creatures'] });

type CreatureInput = z.output<typeof creatureSchema>;

const summary = (req: Request) => {
    const toUrl = imageUrlFactory(baseUrlOf(req));
    return ({ id, name, alias, kind, size, hitPoints, hitDice, initiativeBonus, imageKey }: CreatureRow) =>
        ({ id, name, alias, kind, size, hitPoints, hitDice, initiativeBonus, image: toUrl(imageKey) });
};
const full = (req: Request, { imageKey: _key, ...row }: CreatureRow) => ({ ...row, image: imageUrlFactory(baseUrlOf(req))(_key) });

async function requireCreature(ctx: CampaignContext, id: string): Promise<CreatureRow> {
    const row = await loadCreature(ctx.pool, id);
    if (!row) throw notFound('Creature not found.');
    return row;
}

const insertCreature = (ctx: CampaignContext, id: string, values: CreatureValues, imageKey: string | null) => ctx.pool.execute(
    'INSERT INTO Creatures (id, name, alias, size, data, imageKey, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
    [id, values.name, values.alias, values.size, creatureData(values), imageKey, Date.now()]);

r.get('/creatures', {
    summary: 'Monstersammlung',
    description: 'Nur der DM. Alle Monster des Grimoires nach Namen, ohne Wertekasten (der kommt einzeln).',
    response: { schema: schemas.CreatureSummary.array() },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    res.json((await listCreatures(ctx.pool)).map(summary(req)));
});

r.post('/creatures', {
    live: 'creatures',
    summary: 'Monster anlegen',
    description: 'Nur der DM. Nur `name` ist Pflicht. `hitDice` nimmt auch deutsche Schreibweise („2W6+2“). D&D-Wertekästen liest das Frontend mit `parseStatBlocks` aus `@tavern/shared` aus eingefügtem Text.',
    body: creatureSchema,
    response: { status: 201, schema: schemas.Creature },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { image: input, ...values } = req.body as CreatureInput;
    const id = await generateId();
    const image = await processImageField(input, imageKeyPrefix.creature(ctx.grimoireId, id), 'monster');
    await insertCreature(ctx, id, values, image.action === 'set' ? image.key : null);
    logger.info('Creature created', { campaignId: ctx.campaignId, creatureId: id, username: ctx.username });
    res.status(201).json(full(req, await requireCreature(ctx, id)));
});

r.post('/creatures/from-monster', {
    live: 'creatures',
    summary: 'Eintrag aus dem Bestiarium in die Sammlung übernehmen',
    description: 'Nur der DM. Kopiert Name, Bild, Trefferpunkte und Beschreibung (als Notiz); der Eintrag im Bestiarium bleibt unverändert.',
    body: creatureFromMonsterSchema,
    response: { status: 201, schema: schemas.Creature },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { monsterId } = req.body as z.output<typeof creatureFromMonsterSchema>;
    const [rows]: any = await ctx.pool.execute('SELECT name, hitPoints, description, imageKey FROM Monsters WHERE id = ? AND campaignId = ?', [monsterId, ctx.campaignId]);
    const monster = rows[0];
    if (!monster) throw notFound('Monster not found.');
    const id = await generateId();
    const hitPoints = Number.parseInt(String(monster.hitPoints ?? ''), 10);
    await insertCreature(ctx, id, {
        ...emptyCreature(String(monster.name).slice(0, 100)), hitPoints: hitPoints > 0 ? hitPoints : null, notes: String(monster.description ?? '').slice(0, 10_000) || null,
    }, await copyImage(monster.imageKey, imageKeyPrefix.creature(ctx.grimoireId, id)));
    res.status(201).json(full(req, await requireCreature(ctx, id)));
});

r.post('/creatures/import', {
    live: 'creatures',
    summary: 'Monster-Paket in die Sammlung übernehmen',
    description: 'Nur der DM. Pakete siehe `GET /creature-packages`. `creatureKeys` fehlt = alle. Vorhandene Monster (schon importiert oder gleicher Name) werden übersprungen. Liegt dem Paket ein Bild bei, bekommt das Monster es mit.',
    body: creatureImportSchema,
    response: { schema: schemas.CreatureImportResult },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { packageKey, creatureKeys } = req.body as z.output<typeof creatureImportSchema>;
    const result = await importCreaturePackage(ctx.pool, ctx.grimoireId, packageKey, creatureKeys);
    logger.info('Monster package imported', { campaignId: ctx.campaignId, packageKey, username: ctx.username, ...result });
    res.json(result);
});

r.get('/creatures/:creatureId', {
    summary: 'Monster mit Wertekasten',
    description: 'Nur der DM.',
    response: { schema: schemas.Creature },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    res.json(full(req, await requireCreature(ctx, (req.params as { creatureId: string }).creatureId)));
});

r.put('/creatures/:creatureId', {
    live: 'creatures',
    summary: 'Monster speichern',
    description: 'Nur der DM. Ersetzt alle Werte; `image`: Data-URI = neu, null = entfernen, URL oder fehlt = unverändert. Figuren auf Karten und laufende Kämpfe behalten Beschriftung und Trefferpunkte.',
    body: creatureSchema,
    response: { schema: schemas.Creature },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const before = await requireCreature(ctx, (req.params as { creatureId: string }).creatureId);
    const { image: input, ...values } = req.body as CreatureInput;
    const image = await processImageField(input, imageKeyPrefix.creature(ctx.grimoireId, before.id), 'monster');
    await ctx.pool.execute('UPDATE Creatures SET name = ?, alias = ?, size = ?, data = ?, imageKey = ?, updatedAt = ? WHERE id = ?',
        [values.name, values.alias, values.size, creatureData(values), image.action === 'set' ? image.key : before.imageKey, Date.now(), before.id]);
    await cleanupReplacedImage(before.imageKey, image);
    res.json(full(req, await requireCreature(ctx, before.id)));
});

r.delete('/creatures/:creatureId', {
    live: 'creatures',
    summary: 'Monster löschen',
    description: 'Nur der DM. Figuren auf Karten bleiben stehen, verlieren aber Bild und Wertekasten.',
    response: { status: 204 },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const creature = await requireCreature(ctx, (req.params as { creatureId: string }).creatureId);
    await ctx.pool.execute('DELETE FROM Creatures WHERE id = ?', [creature.id]);
    await removeImage(creature.imageKey);
    logger.info('Creature deleted', { campaignId: ctx.campaignId, creatureId: creature.id, username: ctx.username });
    res.status(204).end();
});

r.post('/creatures/:creatureId/reveal', {
    live: 'monsters',
    summary: 'Monster den Spielern bekannt machen',
    description: 'Nur der DM. Legt im Bestiarium der Kampagne einen Eintrag mit Name an. Was dazukommt, wählt `include`: `image` (Standard), `hitPoints`, `damage` (Resistenzen/Immunitäten/Verwundbarkeiten aus den Kopfwerten), `description` (Wertekasten als Text, nie die Notizen des DM). `name` ohne Angabe: Name für die Spieler, sonst der echte.',
    body: creatureRevealSchema,
    response: { status: 201, schema: schemas.CreatureRevealed },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const creature = await requireCreature(ctx, (req.params as { creatureId: string }).creatureId);
    const body = req.body as z.output<typeof creatureRevealSchema>;
    const include = body.include;
    const name = body.name || creature.alias || creature.name;
    const id = await generateId();
    const entry = revealedMonster(creature, name);
    if (!include.hitPoints) entry.hitPoints = null;
    if (!include.description) entry.description = '';
    if (!include.damage) Object.assign(entry, { resistances: [], immunities: [], vulnerabilities: [] });
    // Schadensarten des Bestiariums: IDs aus `DamageTypes` (je Grimoire-DB), Namen englisch.
    const [typeRows]: any = await ctx.pool.execute('SELECT id, name FROM DamageTypes');
    const typeIds = new Map<string, number>((typeRows as { id: number; name: string }[]).map(row => [row.name.toLowerCase(), Number(row.id)]));
    const idsOf = (names: string[]) => JSON.stringify(names.map(n => typeIds.get(n.toLowerCase())).filter((v): v is number => v !== undefined));
    const imageKey = include.image ? await copyImage(creature.imageKey, imageKeyPrefix.monster(ctx.grimoireId, id)) : null;
    await ctx.pool.execute(
        `INSERT INTO Monsters (name, behavior, hitPoints, description, resistances, immunities, vulnerabilities, location, isNPC,
            imageKey, id, campaignId, creatorId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [name, 'neutral', entry.hitPoints, entry.description, idsOf(entry.resistances), idsOf(entry.immunities), idsOf(entry.vulnerabilities),
            '', 0, imageKey, id, ctx.campaignId, ctx.user.id]);
    await customLogger({ level: 'info', message: `Creature ${entityRef('monster', id, name)} added by ${userRef(ctx.user.id)}`, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });
    res.status(201).json({ monsterId: id, name });
});

export default r.router;
