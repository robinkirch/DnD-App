import crypto from 'crypto';
import type { Connection, Pool } from 'mysql2/promise';
import { mainPool } from '../grimoirePoolManager';
import { generateId } from '../util';

/** Mitglieder einer Kampagne: Einladungslinks (Main-DB) und User-Einträge in der Grimoire-DB. */

/** Legt fehlende Kampagnen-User in der Grimoire-DB an (bestehende werden übersprungen). */
export async function addUsersToGrimoire(pool: Pool | Connection, campaignId: string, usernames: string[], dmName: string) {
    for (const player of new Set(usernames)) {
        const [rows]: any = await pool.execute('SELECT 1 FROM Users WHERE username = ? AND campaignId = ?', [player, campaignId]);
        if (rows.length > 0) continue;
        await pool.execute(
            'INSERT INTO Users (id, campaignId, username, characterName, isDM) VALUES (?, ?, ?, NULL, ?)',
            [await generateId(), campaignId, player, player === dmName ? 1 : 0],
        );
    }
}

/** Usernames aller aktuellen Mitglieder (inkl. DM). Entfernte Spieler behalten ihren Eintrag in der Grimoire-DB. */
export async function campaignMemberNames(campaignId: string): Promise<string[]> {
    const [rows]: any = await mainPool.execute('SELECT username FROM CampaignPlayers WHERE campaignId = ?', [campaignId]);
    return rows.map((row: { username: string }) => row.username);
}

/** Aktiver Einladungslink der Kampagne, abgelaufen/keiner → null. */
export async function getInvite(campaignId: string): Promise<{ token: string; expiresAt: number } | null> {
    const [rows]: any = await mainPool.execute('SELECT token, expiresAt FROM CampaignInvites WHERE campaignId = ?', [campaignId]);
    const row = rows[0];
    return row && Number(row.expiresAt) > Date.now() ? { token: row.token, expiresAt: Number(row.expiresAt) } : null;
}

/** Neuer Link; ein bisheriger wird ersetzt und damit ungültig. */
export async function createInvite(campaignId: string, days: number): Promise<{ token: string; expiresAt: number }> {
    const token = crypto.randomBytes(24).toString('base64url');
    const expiresAt = Date.now() + days * 86_400_000;
    await mainPool.execute('REPLACE INTO CampaignInvites (campaignId, token, expiresAt) VALUES (?, ?, ?)', [campaignId, token, expiresAt]);
    return { token, expiresAt };
}
