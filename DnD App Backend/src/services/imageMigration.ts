import type { Pool } from 'mysql2/promise';
import logger from '../logger';
import { generateId } from '../util';
import { imageKeyPrefix, storeDataUri, type ImageKind } from './images';

/**
 * Einmaliger Umzug der Base64-Bilder (LONGTEXT) in Dateien unter `UPLOAD_DIR`.
 *
 * - Idempotent: bearbeitet nur Zeilen mit altem Bild und noch ohne Schlüssel.
 * - Liest jedes Bild einzeln (nie alle LONGTEXT-Werte auf einmal).
 * - Die alten Spalten bleiben unverändert erhalten (Rückfallebene; Entfernen später per Migration).
 * - Fehler einzelner Bilder werden geloggt und beim nächsten Lauf erneut versucht.
 *
 * Main-DB: beim Start (Benutzerbilder, Kampagnenbilder ohne Grimoire).
 * Grimoire-DB: beim ersten Pool-Aufbau (Rezepte, Monster, Notizen, Charakterbilder, Kampagnenbilder).
 */

type Db = Pick<Pool, 'execute'>;

interface ColumnJob {
    table: string;
    idColumn: string;
    from: string;
    to: string;
    kind: ImageKind;
    prefix: (id: string) => string;
    label: string;
}

const isDataUri = (value: unknown): value is string => typeof value === 'string' && value.startsWith('data:image');

async function migrateColumn(db: Db, job: ColumnJob): Promise<number> {
    const [rows]: any = await db.execute(
        `SELECT ${job.idColumn} AS id FROM ${job.table}
         WHERE ${job.to} IS NULL AND ${job.from} IS NOT NULL AND ${job.from} <> ''`,
    );
    let migrated = 0;
    for (const { id } of rows) {
        try {
            const [[row]]: any = await db.execute(`SELECT ${job.from} AS image FROM ${job.table} WHERE ${job.idColumn} = ?`, [id]);
            if (!isDataUri(row?.image)) continue;
            const key = await storeDataUri(row.image, job.prefix(String(id)), job.kind);
            await db.execute(`UPDATE ${job.table} SET ${job.to} = ? WHERE ${job.idColumn} = ? AND ${job.to} IS NULL`, [key, id]);
            migrated++;
        } catch (error) {
            logger.warn('Image migration failed for one entry', { table: job.table, id, error });
        }
    }
    if (migrated > 0) logger.info(`Migrated ${migrated} ${job.label} to files`);
    return migrated;
}

/** Main-DB: Benutzerbilder und Kampagnenbilder von Kampagnen ohne Grimoire. */
export async function migrateMainImages(mainDb: Db): Promise<void> {
    try {
        // Benutzerbilder: zufällige Datei-ID (der Username gehört nicht in den Dateinamen)
        const [users]: any = await mainDb.execute(
            "SELECT username FROM Users WHERE avatarKey IS NULL AND avatar IS NOT NULL AND avatar <> ''");
        for (const { username } of users) {
            try {
                const [[row]]: any = await mainDb.execute('SELECT avatar FROM Users WHERE username = ?', [username]);
                if (!isDataUri(row?.avatar)) continue;
                const key = await storeDataUri(row.avatar, imageKeyPrefix.avatar(await generateId()), 'avatar');
                await mainDb.execute('UPDATE Users SET avatarKey = ? WHERE username = ? AND avatarKey IS NULL', [key, username]);
            } catch (error) {
                logger.warn('Avatar migration failed', { error });
            }
        }
        // Kampagnen mit Grimoire übernimmt migrateGrimoireImages (dort liegt das größere Bild)
        await migrateCampaignsWithoutGrimoire(mainDb);
    } catch (error) {
        logger.error('Main image migration failed', { error });
    }
}

async function migrateCampaignsWithoutGrimoire(mainDb: Db): Promise<void> {
    const [rows]: any = await mainDb.execute(
        "SELECT id FROM Campaigns WHERE grimoireId IS NULL AND imageKey IS NULL AND image IS NOT NULL AND image <> ''");
    for (const { id } of rows) {
        try {
            const [[row]]: any = await mainDb.execute('SELECT image FROM Campaigns WHERE id = ?', [id]);
            if (!isDataUri(row?.image)) continue;
            const key = await storeDataUri(row.image, imageKeyPrefix.campaign(id), 'campaign');
            await mainDb.execute('UPDATE Campaigns SET imageKey = ? WHERE id = ? AND imageKey IS NULL', [key, id]);
        } catch (error) {
            logger.warn('Campaign image migration failed', { campaignId: id, error });
        }
    }
}

/**
 * Grimoire-DB: Rezepte, Monster, Notizen, Charakterbilder – und Kampagnenbilder der Kampagnen dieses Grimoires
 * (Quelle: das große Bild der Grimoire-Kopie, sonst das kleine aus der Main-DB; Ziel: Main-DB `Campaigns.imageKey`).
 */
export async function migrateGrimoireImages(pool: Db, grimoireId: string, mainDb: Db): Promise<void> {
    try {
        await migrateColumn(pool, { table: 'Recipes', idColumn: 'id', from: 'image', to: 'imageKey', kind: 'recipe',
            prefix: id => imageKeyPrefix.recipe(grimoireId, id), label: `recipe images (grimoire ${grimoireId})` });
        await migrateColumn(pool, { table: 'Monsters', idColumn: 'id', from: 'image', to: 'imageKey', kind: 'monster',
            prefix: id => imageKeyPrefix.monster(grimoireId, id), label: `monster images (grimoire ${grimoireId})` });
        await migrateColumn(pool, { table: 'Notes', idColumn: 'id', from: 'image', to: 'imageKey', kind: 'note',
            prefix: id => imageKeyPrefix.note(grimoireId, id), label: `note images (grimoire ${grimoireId})` });
        await migrateColumn(pool, { table: 'Users', idColumn: 'id', from: 'characterImage', to: 'characterImageKey', kind: 'character',
            prefix: id => imageKeyPrefix.character(grimoireId, id), label: `character images (grimoire ${grimoireId})` });

        // Kampagnenbilder der Kampagnen dieses Grimoires
        const [campaigns]: any = await mainDb.execute(
            'SELECT id FROM Campaigns WHERE grimoireId = ? AND imageKey IS NULL', [grimoireId]);
        for (const { id } of campaigns) {
            // Reihenfolge: großes Bild aus der Grimoire-Kopie, sonst das kleine aus der Main-DB.
            // Das alte Backend hat das große Bild in eine TEXT-Spalte (max. 65.535 Zeichen) geschrieben –
            // größere Bilder sind dort abgeschnitten und nicht lesbar. Dann greift die vollständige Main-Version.
            const candidates: { label: string; read: () => Promise<unknown> }[] = [
                { label: 'grimoire', read: async () => ((await pool.execute('SELECT image FROM Campaigns WHERE id = ?', [id])) as any)[0][0]?.image },
                { label: 'main', read: async () => ((await mainDb.execute('SELECT image FROM Campaigns WHERE id = ?', [id])) as any)[0][0]?.image },
            ];
            const failures: { source: string; error: unknown }[] = [];
            for (const candidate of candidates) {
                try {
                    const image = await candidate.read();
                    if (!isDataUri(image)) continue;
                    const key = await storeDataUri(image, imageKeyPrefix.campaign(id), 'campaign');
                    await mainDb.execute('UPDATE Campaigns SET imageKey = ? WHERE id = ? AND imageKey IS NULL', [key, id]);
                    if (failures.length > 0) {
                        logger.info('Campaign image migrated from fallback source', { campaignId: id, source: candidate.label });
                    }
                    failures.length = 0;
                    break;
                } catch (error) {
                    failures.push({ source: candidate.label, error });
                }
            }
            if (failures.length > 0) {
                logger.warn('Campaign image migration failed', { campaignId: id, failures });
            }
        }
    } catch (error) {
        logger.error('Grimoire image migration failed', { grimoireId, error });
    }
}
