import type { Pool } from 'mysql2/promise';
import { emptyPlayerPermissions, type PermissionLevel, type PlayerPermissions } from '@tavern/shared';
import { placeholders, withTransaction, type Queryable } from '../db';
import { parseJson } from '../util';
import logger from '../logger';

/**
 * Rechte der Spieler je Kampagne (Grimoire-DB, Migration 008):
 * `PlayerPermissions` (Zusatzrechte), `PlayerCategoryPermissions`, `PlayerRecipePermissions`.
 * Schlüssel ist `Users.id`; nach außen (API) werden die Rechte weiterhin je Username geliefert.
 * Der DM hat immer alle Rechte und bekommt keine Einträge.
 */

const LEVELS: readonly PermissionLevel[] = ['full', 'partial', 'none'];
const isLevel = (value: unknown): value is PermissionLevel => LEVELS.includes(value as PermissionLevel);

/** Rechte mehrerer Grimoire-User (Users.id → Rechte; ohne Einträge = Standard). */
export async function loadPermissionsByUserIds(db: Queryable, userIds: string[]): Promise<Map<string, PlayerPermissions>> {
    const result = new Map<string, PlayerPermissions>(userIds.map(id => [id, emptyPlayerPermissions()]));
    if (userIds.length === 0) return result;
    const ids = placeholders(userIds);
    const [flags]: any = await db.execute(`SELECT userId, canEditTracking, canEditBestiary FROM PlayerPermissions WHERE userId IN (${ids})`, userIds);
    const [categories]: any = await db.execute(`SELECT userId, categoryId, level FROM PlayerCategoryPermissions WHERE userId IN (${ids})`, userIds);
    const [recipes]: any = await db.execute(`SELECT userId, recipeId, level FROM PlayerRecipePermissions WHERE userId IN (${ids})`, userIds);

    for (const row of flags) {
        const perms = result.get(row.userId);
        if (!perms) continue;
        perms.canEditTracking = Boolean(row.canEditTracking);
        perms.canEditBestiary = Boolean(row.canEditBestiary);
    }
    for (const row of categories) {
        const perms = result.get(row.userId);
        if (perms) perms.categories[row.categoryId] = row.level;
    }
    for (const row of recipes) {
        const perms = result.get(row.userId);
        if (perms) perms.recipes[row.recipeId] = row.level;
    }
    return result;
}

/** Rechte eines Grimoire-Users. */
export async function loadPlayerPermissions(db: Queryable, userId: string): Promise<PlayerPermissions> {
    return (await loadPermissionsByUserIds(db, [userId])).get(userId) ?? emptyPlayerPermissions();
}

/** Rechte aller Spieler einer Kampagne (ohne DM), je Username. */
export async function loadCampaignPermissions(db: Queryable, campaignId: string): Promise<Record<string, PlayerPermissions>> {
    const [users]: any = await db.execute('SELECT id, username FROM Users WHERE campaignId = ? AND (isDM IS NULL OR isDM = 0)', [campaignId]);
    const byId = await loadPermissionsByUserIds(db, users.map((u: any) => u.id));
    return Object.fromEntries(users.map((u: any) => [u.username, byId.get(u.id) ?? emptyPlayerPermissions()]));
}

/** Rechte eines Users (per Username) in mehreren Kampagnen – je Kampagne, in der er Spieler (nicht DM) ist. */
export async function loadPermissionsForUsername(db: Queryable, campaignIds: string[], username: string): Promise<PlayerPermissions[]> {
    if (campaignIds.length === 0) return [];
    const [users]: any = await db.execute(
        `SELECT id FROM Users WHERE username = ? AND campaignId IN (${placeholders(campaignIds)})`, [username, ...campaignIds]);
    const byId = await loadPermissionsByUserIds(db, users.map((u: any) => u.id));
    return [...byId.values()];
}

/**
 * Ersetzt die Rechte der genannten Spieler einer Kampagne (in einer Transaktion).
 * Spieler ohne Eintrag in `permissions` bleiben unverändert, der DM wird übersprungen.
 * Unbekannte Kategorien/Rezepte werden ignoriert; Kategorie-Stufe `full` ist der Standard und wird nicht gespeichert.
 */
export async function saveCampaignPermissions(pool: Pool, campaignId: string, permissions: Record<string, PlayerPermissions>): Promise<void> {
    const usernames = Object.keys(permissions);
    if (usernames.length === 0) return;
    await withTransaction(pool, async connection => {
        const [users]: any = await connection.execute(
            `SELECT id, username FROM Users WHERE campaignId = ? AND (isDM IS NULL OR isDM = 0) AND username IN (${placeholders(usernames)})`,
            [campaignId, ...usernames]);
        for (const user of users) {
            const perms = permissions[user.username];
            await connection.execute('DELETE FROM PlayerCategoryPermissions WHERE userId = ?', [user.id]);
            await connection.execute('DELETE FROM PlayerRecipePermissions WHERE userId = ?', [user.id]);
            await connection.execute(
                `INSERT INTO PlayerPermissions (userId, canEditTracking, canEditBestiary) VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE canEditTracking = VALUES(canEditTracking), canEditBestiary = VALUES(canEditBestiary)`,
                [user.id, perms.canEditTracking ? 1 : 0, perms.canEditBestiary ? 1 : 0]);
            for (const [categoryId, level] of Object.entries(perms.categories ?? {})) {
                if (!isLevel(level) || level === 'full') continue;
                await connection.execute(
                    'INSERT INTO PlayerCategoryPermissions (userId, categoryId, level) SELECT ?, id, ? FROM Categories WHERE id = ?',
                    [user.id, level, categoryId]);
            }
            for (const [recipeId, level] of Object.entries(perms.recipes ?? {})) {
                if (!isLevel(level)) continue;
                await connection.execute(
                    'INSERT INTO PlayerRecipePermissions (userId, recipeId, level) SELECT ?, id, ? FROM Recipes WHERE id = ?',
                    [user.id, level, recipeId]);
            }
        }
    });
}

// ============================================================================= Umzug aus dem JSON

/** Marker in `_migrations` für den einmaligen Datenumzug (kein .sql, kollidiert nicht mit den Dateien). */
export const PERMISSION_DATA_MIGRATION = 'data:008_player_permissions';

/** Liest das alte JSON-Format eines Spielers: `{ <categoryId>: Stufe, canEditTracking?, canEditBestiary? }`. */
export function parseLegacyPermissions(value: unknown): PlayerPermissions {
    const perms = emptyPlayerPermissions();
    if (!value || typeof value !== 'object') return perms;
    for (const [key, level] of Object.entries(value as Record<string, unknown>)) {
        if (key === 'canEditTracking' || key === 'canEditBestiary') perms[key] = level === true;
        else if (isLevel(level)) perms.categories[key] = level;
    }
    return perms;
}

/**
 * Überträgt `Campaigns.userPermissions` (JSON, Key = Username) einmalig in die Tabellen.
 * Läuft beim ersten Pool-Aufbau je Grimoire; Fehler werden geloggt, der Marker dann nicht gesetzt.
 */
export async function migrateLegacyPermissions(pool: Pool, grimoireId: string): Promise<void> {
    try {
        const [done]: any = await pool.execute('SELECT 1 FROM _migrations WHERE name = ?', [PERMISSION_DATA_MIGRATION]);
        if (done.length > 0) return;

        const [campaigns]: any = await pool.execute('SELECT id, userPermissions FROM Campaigns WHERE userPermissions IS NOT NULL');
        let players = 0;
        for (const campaign of campaigns) {
            const json = parseJson<Record<string, unknown>>(campaign.userPermissions, {});
            const permissions = Object.fromEntries(Object.entries(json).map(([username, value]) => [username, parseLegacyPermissions(value)]));
            if (Object.keys(permissions).length === 0) continue;
            await saveCampaignPermissions(pool, campaign.id, permissions);
            players += Object.keys(permissions).length;
        }
        await pool.execute('INSERT IGNORE INTO _migrations (name) VALUES (?)', [PERMISSION_DATA_MIGRATION]);
        logger.info('Player permissions migrated from JSON', { grimoireId, campaigns: campaigns.length, players });
    } catch (error) {
        logger.error('Player permission migration failed', { grimoireId, error });
    }
}
