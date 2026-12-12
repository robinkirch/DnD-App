import { Router } from 'express';
import { createGrimoireSchema, updateGrimoireSchema, type z } from '@tavern/shared/schemas';
import logger from '../logger';
import { config } from '../config';
import { generateId, parseConnectionString } from '../util';
import { getGrimoirePoolUnchecked, invalidateGrimoirePool, mainPool } from '../grimoirePoolManager';
import { migrateDatabase, GRIMOIRE_MIGRATIONS } from '../MigrationManager';
import { badRequest, forbidden, notFound } from '../httpError';
import { requireDmRole } from '../middleware/auth';
import { requireGrimoireEditor } from '../campaignAccess';
import { baseUrlOf } from '../services/images';
import { getRecipesForUser } from '../services/recipes';
import { documentedRouter } from '../http/documentedRouter';
import { schemas } from '../docs/openapi';
import recipesRouter from './grimoire/recipes';
import categoriesRouter from './grimoire/categories';
import raritiesRouter from './grimoire/rarities';
import templateDataRouter from './grimoire/templateData';
import itemImportRouter from './grimoire/itemImport';

/**
 * Grimoires (Rezeptbücher mit eigener externer DB) verwalten.
 * Anlegen: globale Rolle `dm`. Lesen: Ersteller oder DM einer Kampagne mit diesem Grimoire.
 * Ändern/Löschen: nur der Ersteller. Inhalte (Rezepte, Kategorien, Seltenheiten): Unter-Router.
 */
const r = documentedRouter('/grimoires', { tags: ['Grimoires'] });

const SUMMARY_COLUMNS = 'id, name, description, creatorUsername, color, symbol';

/**
 * Prüft einen Connection-String: Server und Datenbank müssen gesetzt sein, und – falls
 * `GRIMOIRE_DB_HOSTS` konfiguriert ist – der Host muss erlaubt sein. Verhindert, dass das
 * Backend zu beliebigen Hosts im internen Netz verbindet.
 */
function validateConnectionString(connectionString: string) {
    const dbConfig = parseConnectionString(connectionString);
    if (!dbConfig.database || !dbConfig.host) {
        throw badRequest('Invalid connection string format. Server and Database are required.');
    }
    const allowed = config.grimoireDb.allowedHosts;
    if (allowed.length > 0 && !allowed.includes(String(dbConfig.host).toLowerCase())) {
        throw forbidden('This database host is not allowed.');
    }
    return dbConfig;
}

async function getOwnGrimoire(grimoireId: string, username: string) {
    const [rows]: any = await mainPool.execute(`SELECT ${SUMMARY_COLUMNS}, connection_string FROM Grimoires WHERE id = ?`, [grimoireId]);
    if (!rows[0] || rows[0].creatorUsername !== username) throw notFound('Grimoire not found or access denied.');
    return rows[0];
}

r.get('/', {
    summary: 'Eigene Grimoires',
    response: { schema: schemas.GrimoireSummary.array() },
}, async (req, res) => {
    const [rows] = await mainPool.execute(`SELECT ${SUMMARY_COLUMNS} FROM Grimoires WHERE creatorUsername = ?`, [req.user!.username]);
    res.json(rows);
});

r.post('/', {
    live: null,
    summary: 'Grimoire anlegen',
    description: 'Nur globale Rolle `dm`. Verbindet zur externen DB und legt dort das Schema per Migration an (bestehende Daten bleiben erhalten). Host-Allowlist: `GRIMOIRE_DB_HOSTS`.',
    body: createGrimoireSchema,
    response: { status: 201, schema: schemas.GrimoireSummary },
    errors: [403],
    middleware: [requireDmRole],
}, async (req, res) => {
    const input = req.body as z.output<typeof createGrimoireSchema>;
    const dbConfig = validateConnectionString(input.connectionString);

    try {
        await migrateDatabase(dbConfig, GRIMOIRE_MIGRATIONS, 'new grimoire');
    } catch (error: any) {
        logger.warn('Could not prepare new grimoire database', { error, requestId: req.requestId });
        if (['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ER_ACCESS_DENIED_ERROR', 'ER_BAD_DB_ERROR'].includes(error?.code)) {
            throw badRequest('Could not connect to the database. Please check the connection string.');
        }
        throw error;
    }

    const id = await generateId();
    await mainPool.execute(
        'INSERT INTO Grimoires (id, creatorUsername, name, description, connection_string, color, symbol) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [id, req.user!.username, input.name, input.description ?? '', input.connectionString, input.color ?? null, input.symbol ?? null],
    );
    logger.info('Grimoire created', { grimoireId: id, username: req.user!.username });
    res.status(201).json({ id, name: input.name, description: input.description ?? '', creatorUsername: req.user!.username, color: input.color ?? null, symbol: input.symbol ?? null });
});

r.get('/:grimoireId', {
    summary: 'Grimoire mit Kategorien, Seltenheiten und allen Rezepten',
    description: 'Ersteller oder DM einer Kampagne mit diesem Grimoire. `connectionString` nur für den Ersteller.',
    response: { schema: schemas.Grimoire },
    errors: [403],
    middleware: [requireGrimoireEditor],
}, async (req, res) => {
    const { grimoireId } = req.params as { grimoireId: string };
    const username = req.user!.username;
    const [rows]: any = await mainPool.execute(`SELECT ${SUMMARY_COLUMNS}, connection_string FROM Grimoires WHERE id = ?`, [grimoireId]);
    if (!rows[0]) throw notFound('Grimoire not found.');
    const { connection_string, ...grimoire } = rows[0];

    const pool = await getGrimoirePoolUnchecked(grimoireId);
    const [categories] = await pool.execute('SELECT id, name, `order` FROM Categories ORDER BY `order` DESC');
    const [rarities] = await pool.execute('SELECT id, name, color, `order` FROM Rarities ORDER BY `order`');
    const recipes = await getRecipesForUser(pool, grimoireId, username, baseUrlOf(req));

    res.json({
        ...grimoire,
        ...(grimoire.creatorUsername === username ? { connectionString: connection_string } : {}),
        categories,
        rarities,
        recipes,
    });
});

r.put('/:grimoireId', {
    live: 'grimoire',
    summary: 'Grimoire ändern',
    description: 'Nur der Ersteller. Ein neuer Connection-String wird geprüft und migriert, bevor er gespeichert wird.',
    body: updateGrimoireSchema,
    response: { schema: schemas.GrimoireSummary },
    errors: [403],
}, async (req, res) => {
    const { grimoireId } = req.params as { grimoireId: string };
    const input = req.body as z.output<typeof updateGrimoireSchema>;
    const current = await getOwnGrimoire(grimoireId, req.user!.username);

    const connectionString = input.connectionString?.trim() || current.connection_string;
    // Fehlt = unverändert, null = automatisch
    const color = input.color === undefined ? current.color ?? null : input.color;
    const symbol = input.symbol === undefined ? current.symbol ?? null : input.symbol;
    const changed = connectionString !== current.connection_string;
    if (changed) await migrateDatabase(validateConnectionString(connectionString), GRIMOIRE_MIGRATIONS, `grimoire:${grimoireId}`);

    await mainPool.execute('UPDATE Grimoires SET name = ?, description = ?, connection_string = ?, color = ?, symbol = ? WHERE id = ?',
        [input.name, input.description ?? '', connectionString, color, symbol, grimoireId]);
    if (changed) await invalidateGrimoirePool(grimoireId);

    logger.info('Grimoire updated', { grimoireId, username: req.user!.username });
    res.json({ id: grimoireId, name: input.name, description: input.description ?? '', creatorUsername: current.creatorUsername, color, symbol });
});

r.delete('/:grimoireId', {
    live: null,
    summary: 'Grimoire entfernen',
    description: 'Nur der Ersteller. Entfernt nur den Eintrag (Kampagnen verlieren die Verknüpfung); die externe Datenbank bleibt unangetastet.',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const { grimoireId } = req.params as { grimoireId: string };
    await getOwnGrimoire(grimoireId, req.user!.username);
    await mainPool.execute('DELETE FROM Grimoires WHERE id = ?', [grimoireId]);
    await invalidateGrimoirePool(grimoireId);
    logger.info('Grimoire removed', { grimoireId, username: req.user!.username });
    res.status(204).end();
});

// Inhalte: nur Ersteller oder DM einer Kampagne mit diesem Grimoire
const content = Router({ mergeParams: true });
content.use(recipesRouter, categoriesRouter, raritiesRouter, templateDataRouter, itemImportRouter);
r.router.use('/:grimoireId', requireGrimoireEditor, content);

export default r.router;
