import mysql from 'mysql2/promise';
import { config, mainDbConfig } from './config';
import { parseConnectionString } from './util';
import logger from './logger';
import { runGrimoireMigrations } from './MigrationManager';
import { migrateGrimoireImages } from './services/imageMigration';
import { migrateLegacyPermissions } from './services/permissions';
import { HttpError } from './httpError';

const BASE_POOL_OPTIONS = {
    idleTimeout: 60_000,
    enableKeepAlive: true,
    keepAliveInitialDelay: 30_000,
    waitForConnections: true,
} as const;

/** Pool für die Main-DB. */
export const mainPool = mysql.createPool({
    ...mainDbConfig,
    ...BASE_POOL_OPTIONS,
    connectionLimit: config.mainDb.poolSize,
    maxIdle: Math.min(config.mainDb.poolSize, 5),
});

/** Fertige Pools je Grimoire. */
const grimoirePools = new Map<string, mysql.Pool>();
/** Pools, die gerade aufgebaut werden (verhindert doppelten Aufbau bei parallelen Requests). */
const poolsInCreation = new Map<string, Promise<mysql.Pool>>();

async function createGrimoirePool(grimoireId: string): Promise<mysql.Pool> {
    const [grimoireRows]: any = await mainPool.execute('SELECT connection_string FROM Grimoires WHERE id = ?', [grimoireId]);
    if (grimoireRows.length === 0) {
        throw new HttpError(404, 'Grimoire not found.');
    }

    const dbConfig = parseConnectionString(grimoireRows[0].connection_string);

    // Migrationen über eine eigene Verbindung mit multipleStatements.
    // Der normale Pool läuft bewusst OHNE multipleStatements (kleinere Angriffsfläche bei SQL-Injection).
    logger.info('Creating pool for grimoire', { grimoireId });
    const migrationConnection = await mysql.createConnection({ ...dbConfig, multipleStatements: true, connectTimeout: 10_000 });
    try {
        await runGrimoireMigrations(migrationConnection, grimoireId);
    } finally {
        await migrationConnection.end().catch(() => undefined);
    }

    const pool = mysql.createPool({
        ...dbConfig,
        ...BASE_POOL_OPTIONS,
        connectionLimit: config.grimoireDb.poolSize,
        maxIdle: Math.min(config.grimoireDb.poolSize, 2),
    });
    // Alte Base64-Bilder einmalig in Dateien umziehen (idempotent, Fehler werden nur geloggt)
    await migrateGrimoireImages(pool, grimoireId, mainPool);
    // Rechte aus dem alten JSON (Campaigns.userPermissions) einmalig in die Tabellen übernehmen
    await migrateLegacyPermissions(pool, grimoireId);
    return pool;
}

/**
 * Pool einer Grimoire-DB OHNE Zugriffsprüfung.
 * Der Zugriff wird vorher geprüft: `campaignContext()` (Mitglied der Kampagne) bzw.
 * `requireGrimoireEditor` (Ersteller/DM) in campaignAccess.ts.
 */
export const getGrimoirePoolUnchecked = async (grimoireId: string): Promise<mysql.Pool> => {
    const existing = grimoirePools.get(grimoireId);
    if (existing) return existing;

    let creation = poolsInCreation.get(grimoireId);
    if (!creation) {
        creation = createGrimoirePool(grimoireId)
            .then(pool => {
                grimoirePools.set(grimoireId, pool);
                return pool;
            })
            .finally(() => poolsInCreation.delete(grimoireId));
        poolsInCreation.set(grimoireId, creation);
    }

    try {
        return await creation;
    } catch (error) {
        if (!(error instanceof HttpError)) {
            logger.error('Failed to create grimoire pool', { grimoireId, error });
        }
        throw error;
    }
};

/** Entfernt einen Pool (z. B. nach Änderung des Connection-Strings). */
export const invalidateGrimoirePool = async (grimoireId: string): Promise<void> => {
    const pool = grimoirePools.get(grimoireId);
    grimoirePools.delete(grimoireId);
    if (pool) await pool.end().catch(() => undefined);
};

/** Schließt alle Pools (Shutdown). */
export const closeAllPools = async (): Promise<void> => {
    await Promise.allSettled([...grimoirePools.values()].map(pool => pool.end()));
    grimoirePools.clear();
    await mainPool.end();
};
