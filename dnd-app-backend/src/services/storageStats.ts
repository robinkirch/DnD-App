import { STORAGE_KINDS, type StorageKind } from '@tavern/shared';
import type { StorageStats } from '@tavern/shared/schemas';
import { placeholders, type Queryable } from '../db';
import { getGrimoirePoolUnchecked, mainPool } from '../grimoirePoolManager';
import logger from '../logger';
import { parseTiles } from './mapTiles';
import { storage } from './storage';

/**
 * Speicherstatistik eines DMs: eigene Kampagnen und eigene Grimoires. Die Schlüssel kommen aus der Datenbank, die Größen von den
 * Dateien selbst (Bild + Vorschau) – nichts wird gespeichert, es gibt also keinen Zähler, der falsch werden kann.
 * Profilbilder zählen nicht (sie gehören den Spielern).
 */
interface FileRef { kind: StorageKind; id: string; name: string; keys: string[]; bytes?: number; campaignId: string | null; grimoireId: string | null }
type Entry = StorageStats['largest'][number];
type Counts = StorageStats['campaigns'][number]['counts'];

const LARGEST = 10;
const PARALLEL = 24;

/** Größen lesen, höchstens `PARALLEL` Dateien gleichzeitig. */
async function measure(files: FileRef[]): Promise<Entry[]> {
    const result: Entry[] = new Array(files.length);
    let next = 0;
    const worker = async () => {
        while (next < files.length) {
            const i = next++;
            const { keys, bytes, ...file } = files[i];
            let sum = bytes ?? 0;
            for (const key of keys) sum += await storage.size(key);
            result[i] = { ...file, bytes: sum };
        }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, files.length) }, worker));
    return result;
}

function summarize(entries: Entry[]) {
    const byKind = Object.fromEntries(STORAGE_KINDS.map(kind => [kind, { bytes: 0, count: 0 }])) as Record<StorageKind, { bytes: number; count: number }>;
    for (const entry of entries) {
        byKind[entry.kind].bytes += entry.bytes;
        // Fehlt die Datei auf dem Server, zählt sie nicht
        if (entry.bytes > 0) byKind[entry.kind].count++;
    }
    return { bytes: entries.reduce((sum, e) => sum + e.bytes, 0), byKind };
}

const rowsOf = async (db: Queryable, sql: string, params: string[] = []): Promise<any[]> => ((await db.execute(sql, params)) as any)[0];
const emptyCounts = (): Counts => ({ players: 0, maps: 0, sounds: 0, notes: 0, monsters: 0, quests: 0, sessions: 0 });

async function campaignFiles(db: Queryable, grimoireId: string, ids: string[], counts: Map<string, Counts>): Promise<FileRef[]> {
    const marks = placeholders(ids);
    const [maps, sounds, notes, monsters, users, numbers] = await Promise.all([
        rowsOf(db, `SELECT m.id, m.campaignId, m.name, m.imageKey, m.tiles, f.renderedKey FROM Maps m LEFT JOIN MapFog f ON f.mapId = m.id WHERE m.campaignId IN (${marks})`, ids),
        rowsOf(db, `SELECT id, campaignId, name, sizeBytes FROM CampaignSounds WHERE campaignId IN (${marks})`, ids),
        rowsOf(db, `SELECT id, campaignId, title AS name, imageKey FROM Notes WHERE campaignId IN (${marks}) AND imageKey IS NOT NULL`, ids),
        rowsOf(db, `SELECT id, campaignId, name, imageKey FROM Monsters WHERE campaignId IN (${marks}) AND imageKey IS NOT NULL`, ids),
        rowsOf(db, `SELECT id, campaignId, COALESCE(NULLIF(TRIM(characterName), ''), username) AS name, characterImageKey AS imageKey
                    FROM Users WHERE campaignId IN (${marks}) AND characterImageKey IS NOT NULL`, ids),
        rowsOf(db, `SELECT 'notes' AS what, campaignId, COUNT(*) AS n FROM Notes WHERE campaignId IN (${marks}) GROUP BY campaignId
                    UNION ALL SELECT 'monsters', campaignId, COUNT(*) FROM Monsters WHERE campaignId IN (${marks}) GROUP BY campaignId
                    UNION ALL SELECT 'sessions', campaignId, COUNT(*) FROM Sessions WHERE campaignId IN (${marks}) GROUP BY campaignId
                    UNION ALL SELECT 'quests', b.campaignId, COUNT(*) FROM Quests q JOIN QuestBoards b ON b.id = q.questBoardId WHERE b.campaignId IN (${marks}) GROUP BY b.campaignId`,
            [...ids, ...ids, ...ids, ...ids]),
    ]);
    for (const row of numbers) {
        const entry = counts.get(String(row.campaignId));
        if (entry) entry[row.what as 'notes' | 'monsters' | 'sessions' | 'quests'] = Number(row.n);
    }
    for (const [what, rows] of [['maps', maps], ['sounds', sounds]] as const) {
        for (const row of rows) {
            const entry = counts.get(String(row.campaignId));
            if (entry) entry[what]++;
        }
    }
    const files = (kind: StorageKind, rows: any[]) => rows.map((row): FileRef => ({
        kind, id: String(row.id), name: String(row.name ?? ''), campaignId: String(row.campaignId), grimoireId,
        // Karten: dazu das Bild mit eingerechnetem Nebel für die Spieler
        keys: [...new Set([row.imageKey, row.renderedKey].filter(Boolean).map(String))],
        ...(row.sizeBytes === undefined ? {} : { bytes: Number(row.sizeBytes) || 0 }),
        // Original und Kacheln (gemessen beim Schneiden)
        ...(row.tiles ? { bytes: (parseTiles(row.tiles)?.bytes ?? 0) + (parseTiles(row.tiles)?.originalBytes ?? 0) } : {}),
    }));
    return [...files('maps', maps), ...files('sounds', sounds), ...files('notes', notes), ...files('monsters', monsters), ...files('portraits', users)];
}

async function grimoireFiles(db: Queryable, grimoireId: string): Promise<FileRef[]> {
    const [recipes, creatures] = await Promise.all([
        rowsOf(db, 'SELECT id, name, imageKey FROM Recipes WHERE imageKey IS NOT NULL'),
        rowsOf(db, 'SELECT id, name, imageKey FROM Creatures WHERE imageKey IS NOT NULL'),
    ]);
    const files = (kind: StorageKind, rows: any[]) => rows.map((row): FileRef => ({ kind, id: String(row.id), name: String(row.name ?? ''), keys: [String(row.imageKey)], campaignId: null, grimoireId }));
    return [...files('recipes', recipes), ...files('monsters', creatures)];
}

export async function storageStats(username: string): Promise<StorageStats> {
    const [campaigns, grimoires] = await Promise.all([
        rowsOf(mainPool, // DM-Regel
            `SELECT c.id, c.name, c.imageKey, c.grimoireId, g.name AS grimoireName,
                    (SELECT COUNT(*) FROM CampaignPlayers cp WHERE cp.campaignId = c.id AND cp.username <> c.creatorUsername) AS players
             FROM Campaigns c LEFT JOIN Grimoires g ON g.id = c.grimoireId WHERE c.creatorUsername = ? ORDER BY c.name`, [username]),
        rowsOf(mainPool, 'SELECT id, name FROM Grimoires WHERE creatorUsername = ? ORDER BY name', [username]),
    ]);
    const counts = new Map<string, Counts>(campaigns.map(c => [String(c.id), { ...emptyCounts(), players: Number(c.players) || 0 }]));
    const owned = new Set(grimoires.map(g => String(g.id)));
    const files: FileRef[] = campaigns.filter(c => c.imageKey)
        .map(c => ({ kind: 'portraits', id: String(c.id), name: String(c.name), keys: [String(c.imageKey)], campaignId: String(c.id), grimoireId: null }));
    const down = new Set<string>();
    const databaseBytes = new Map<string, number>();

    await Promise.all([...new Set([...owned, ...campaigns.filter(c => c.grimoireId).map(c => String(c.grimoireId))])].map(async id => {
        try {
            const pool = await getGrimoirePoolUnchecked(id);
            const ids = campaigns.filter(c => String(c.grimoireId) === id).map(c => String(c.id));
            const [inCampaigns, inGrimoire, size] = await Promise.all([
                ids.length > 0 ? campaignFiles(pool, id, ids, counts) : [],
                owned.has(id) ? grimoireFiles(pool, id) : [],
                // Schätzung der Datenbank (InnoDB), umfasst alle Kampagnen dieses Grimoires
                owned.has(id) ? rowsOf(pool, 'SELECT SUM(data_length + index_length) AS bytes FROM information_schema.TABLES WHERE table_schema = DATABASE()') : null,
            ]);
            files.push(...inCampaigns, ...inGrimoire);
            if (size) databaseBytes.set(id, Number(size[0]?.bytes) || 0);
        } catch (error) {
            // Eine nicht erreichbare Datenbank soll die übrige Statistik nicht verhindern
            down.add(id);
            logger.warn('Could not read storage stats', { grimoireId: id, error });
        }
    }));

    const entries = (await measure(files)).sort((a, b) => b.bytes - a.bytes);
    return {
        ...summarize(entries),
        databaseBytes: [...databaseBytes.values()].reduce((a, b) => a + b, 0),
        campaigns: campaigns.map(c => {
            const own = entries.filter(e => e.campaignId === String(c.id));
            return {
                id: String(c.id), name: String(c.name), grimoireName: c.grimoireName ?? null, available: !down.has(String(c.grimoireId)),
                ...summarize(own), counts: counts.get(String(c.id))!,
                maps: own.filter(e => e.kind === 'maps').map(({ id, name, bytes }) => ({ id, name, bytes })),
            };
        }),
        grimoires: grimoires.map(g => {
            const id = String(g.id);
            return {
                id, name: String(g.name), available: !down.has(id), ...summarize(entries.filter(e => e.campaignId === null && e.grimoireId === id)),
                databaseBytes: databaseBytes.get(id) ?? null,
            };
        }),
        largest: entries.filter(e => e.bytes > 0).slice(0, LARGEST),
    };
}
