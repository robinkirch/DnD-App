import { randomBytes } from 'crypto';
import type { Pool } from 'mysql2/promise';
import { moneyItemId, refHref, renameTabSettingsUser, sanitizeTabSettings } from '@tavern/shared';
import { getGrimoirePoolUnchecked, mainPool } from '../grimoirePoolManager';
import { HttpError } from '../httpError';
import { customLogger, userRef } from '../logService';
import logger from '../logger';
import { parseJson } from '../util';
import { removeImage } from './images';
import { renamePlayerInventoryKeys } from './inventory';

/** Username eines Spielers in einer Kampagne (Grimoire-DB) ändern, samt allem, was am Namen hängt. Rechte hängen an `Users.id`. */
export async function renamePlayerInCampaign(pool: Pool, campaignId: string, oldUsername: string, newUsername: string) {
    await pool.execute('UPDATE InventoryItems SET id = ? WHERE id = ? AND campaignId = ?',
        [moneyItemId(newUsername, campaignId), moneyItemId(oldUsername, campaignId), campaignId]);
    await pool.execute('UPDATE Users SET username = ? WHERE username = ? AND campaignId = ?', [newUsername, oldUsername, campaignId]);
    // Munitionsplätze und Inventargröße je Spieler
    await renamePlayerInventoryKeys(pool, campaignId, oldUsername, newUsername);
    // Verweise auf Spieler und Spielerfiguren auf Karten
    await pool.execute("UPDATE MapMarkers SET refId = ? WHERE refType = 'user' AND refId = ? AND campaignId = ?", [newUsername, oldUsername, campaignId]);
    // Verweise auf den Spieler in Texten (Markdown-Links)
    const link = [`(${refHref('user', oldUsername)})`, `(${refHref('user', newUsername)})`];
    await pool.execute('UPDATE Monsters SET description = REPLACE(description, ?, ?) WHERE campaignId = ?', [...link, campaignId]);
    await pool.execute('UPDATE Notes SET content = REPLACE(content, ?, ?) WHERE campaignId = ?', [...link, campaignId]);
    await pool.execute('UPDATE SessionNotes SET note = REPLACE(note, ?, ?) WHERE sessionId IN (SELECT id FROM Sessions WHERE campaignId = ?)', [...link, campaignId]);
    // Abweichungen bei den sichtbaren Reitern
    const [tabRows]: any = await pool.execute('SELECT tabSettings FROM Campaigns WHERE id = ?', [campaignId]);
    const renamedTabs = renameTabSettingsUser(sanitizeTabSettings(parseJson(tabRows[0]?.tabSettings, {})), oldUsername, newUsername);
    if (renamedTabs) await pool.execute('UPDATE Campaigns SET tabSettings = ? WHERE id = ?', [JSON.stringify(renamedTabs), campaignId]);
}

/** Eigene Kampagnen und Grimoires: müssen vor dem Löschen des Kontos weg (sie betreffen auch andere). */
export async function ownedContent(username: string): Promise<{ campaigns: string[]; grimoires: string[] }> {
    const [campaigns]: any = await mainPool.execute('SELECT name FROM Campaigns WHERE creatorUsername = ? ORDER BY name', [username]);
    const [grimoires]: any = await mainPool.execute('SELECT name FROM Grimoires WHERE creatorUsername = ? ORDER BY name', [username]);
    return { campaigns: campaigns.map((row: any) => row.name), grimoires: grimoires.map((row: any) => row.name) };
}

/**
 * Konto löschen (Passwort und eigene Inhalte sind schon geprüft).
 * In den Grimoire-DBs bleiben Charakter, Inventar und Beiträge für die Gruppe erhalten, aber ohne Benutzernamen und Charakterbild:
 * der Name wird durch ein Kürzel ersetzt. Das ist auch nötig, damit niemand mit demselben Namen später den Charakter übernimmt.
 * Durchsucht werden alle Grimoires, weil auch frühere Kampagnen noch Einträge haben.
 */
export async function deleteAccount(username: string): Promise<void> {
    const alias = `deleted-${randomBytes(5).toString('hex')}`;
    const [grimoires]: any = await mainPool.execute('SELECT id FROM Grimoires');
    const [memberRows]: any = await mainPool.execute(
        'SELECT c.id, c.grimoireId FROM CampaignPlayers cp JOIN Campaigns c ON c.id = cp.campaignId WHERE cp.username = ?', [username]);
    const memberCampaigns = new Set(memberRows.map((row: any) => String(row.id)));
    const memberGrimoires = new Set(memberRows.map((row: any) => String(row.grimoireId)));

    // Erst alles finden, dann ändern: Ist eine Datenbank einer aktuellen Kampagne nicht erreichbar, bleibt das Konto unverändert
    const entries = (await Promise.all((grimoires as { id: string }[]).map(async ({ id: grimoireId }) => {
        try {
            const pool = await getGrimoirePoolUnchecked(grimoireId);
            const [rows]: any = await pool.execute('SELECT id, campaignId, characterImageKey FROM Users WHERE username = ?', [username]);
            return (rows as any[]).map(row => ({ pool, id: String(row.id), campaignId: String(row.campaignId), imageKey: row.characterImageKey as string | null }));
        } catch (error) {
            if (memberGrimoires.has(grimoireId)) throw new HttpError(503, 'The database of one of your campaigns cannot be reached. Please try again later.', true);
            logger.warn('Account deletion: grimoire not reachable', { grimoireId, error });
            return [];
        }
    }))).flat();

    for (const entry of entries) {
        if (memberCampaigns.has(entry.campaignId)) {
            await customLogger({ level: 'info', message: `${userRef(entry.id)} left the campaign (account deleted)`, campaignId: entry.campaignId, user: { id: entry.id, name: alias } as any, pool: entry.pool });
        }
        await entry.pool.execute('UPDATE Users SET characterImage = NULL, characterImageKey = NULL WHERE id = ?', [entry.id]);
        await entry.pool.execute('DELETE FROM MapPresence WHERE userId = ?', [entry.id]);
        await renamePlayerInCampaign(entry.pool, entry.campaignId, username, alias);
        await removeImage(entry.imageKey);
    }

    const [userRows]: any = await mainPool.execute('SELECT avatarKey FROM Users WHERE username = ?', [username]);
    await mainPool.execute('UPDATE Users SET tempPasswordCreatedBy = NULL WHERE tempPasswordCreatedBy = ?', [username]);
    // Mitgliedschaften, Links und eigene Spielvorlagen folgen per ON DELETE CASCADE
    await mainPool.execute('DELETE FROM Users WHERE username = ?', [username]);
    await removeImage(userRows[0]?.avatarKey);
    logger.info('Account deleted', { alias, campaigns: entries.length });
}
