import { campaignDesign, DICE_COLOR_PATTERN, type CampaignDesign } from '@tavern/shared';
import { getGrimoirePoolUnchecked, mainPool } from '../grimoirePoolManager';
import logger from '../logger';
import { imageUrlFactory } from './images';

/**
 * Charaktername und Charakterbild je Spieler und Kampagne (Grimoire-Tabelle `Users`).
 * Bilder kommen als signierte URL (Datei unter `UPLOAD_DIR`) oder null.
 * Fallback auf das Benutzerbild (Main-DB) übernimmt der Aufrufer bzw. das Frontend.
 */
export interface CharacterInfo {
    /** Grimoire-`Users.id` (auch `creatorId` in Logs). */
    id: string;
    username: string;
    characterName: string | null;
    characterImage: string | null;
    design: CampaignDesign;
    /** Selbst gewählte Würfelfarbe (#rrggbb) oder null (automatisch). */
    diceColor: string | null;
}

/** Gespeicherte Würfelfarbe prüfen (nur `#rrggbb`, sonst automatisch). */
export const diceColorOf = (value: unknown): string | null => (typeof value === 'string' && DICE_COLOR_PATTERN.test(value) ? value.toLowerCase() : null);

const key = (campaignId: string, username: string) => `${campaignId}:${username}`;

/** Charaktere mehrerer Kampagnen, gebündelt je Grimoire-DB. Nicht erreichbare Grimoires werden übersprungen. */
export async function loadCharacters(campaigns: { id: string; grimoireId: string | null }[], baseUrl: string): Promise<Map<string, CharacterInfo>> {
    const result = new Map<string, CharacterInfo>();
    const byGrimoire = new Map<string, string[]>();
    for (const c of campaigns) if (c.grimoireId) byGrimoire.set(c.grimoireId, [...(byGrimoire.get(c.grimoireId) ?? []), c.id]);
    const url = imageUrlFactory(baseUrl);

    for (const [grimoireId, ids] of byGrimoire) {
        try {
            const pool = await getGrimoirePoolUnchecked(grimoireId);
            const [rows]: any = await pool.execute(
                `SELECT id, campaignId, username, characterName, characterImageKey, design, diceColor
                 FROM Users WHERE campaignId IN (${ids.map(() => '?').join(',')})`,
                ids,
            );
            for (const row of rows) {
                result.set(key(row.campaignId, row.username), {
                    id: row.id,
                    username: row.username,
                    characterName: (row.characterName ?? '').trim() || null,
                    characterImage: url(row.characterImageKey),
                    design: campaignDesign(row.design),
                    diceColor: diceColorOf(row.diceColor),
                });
            }
        } catch (error) {
            logger.warn('Could not load characters from grimoire', { grimoireId, error });
        }
    }
    return result;
}

export const characterOf = (characters: Map<string, CharacterInfo>, campaignId: string, username: string) =>
    characters.get(key(campaignId, username));

/** Benutzerbilder (Main-DB) als signierte URLs, für den Fallback ohne Charakterbild. */
export async function loadAvatars(usernames: string[], baseUrl: string): Promise<Map<string, string | null>> {
    const unique = [...new Set(usernames)];
    if (unique.length === 0) return new Map();
    const [rows]: any = await mainPool.execute(
        `SELECT username, avatarKey FROM Users WHERE username IN (${unique.map(() => '?').join(',')})`, unique);
    const url = imageUrlFactory(baseUrl);
    return new Map(rows.map((row: any) => [row.username, url(row.avatarKey)]));
}
