/**
 * Reiter der Kampagnenseite, die der DM für Spieler aus- und einblenden kann (`Campaign.tabSettings`).
 * Der DM sieht immer alle Reiter. „Welt“ fasst Questbretter und Karten zusammen.
 */
export const CAMPAIGN_TABS = ['recipes', 'character', 'world', 'bestiary', 'notes', 'log'] as const;
export type CampaignTab = (typeof CAMPAIGN_TABS)[number];

/** Sichtbarkeit eines Reiters: `all` für alle Spieler, `players` = Abweichungen je Spieler (Key = Username). */
export interface TabVisibility {
    all: boolean;
    players?: Record<string, boolean>;
}

/** Fehlt ein Reiter, ist er für alle sichtbar. */
export type TabSettings = Partial<Record<CampaignTab, TabVisibility>>;

export function isCampaignTab(value: unknown): value is CampaignTab {
    return typeof value === 'string' && (CAMPAIGN_TABS as readonly string[]).includes(value);
}

/** Sieht dieser Spieler den Reiter? (Den DM vorher selbst ausnehmen.) */
export function isTabVisible(settings: TabSettings | null | undefined, tab: CampaignTab, username: string | null | undefined): boolean {
    const entry = settings?.[tab];
    if (!entry) return true;
    const own = username ? entry.players?.[username] : undefined;
    return typeof own === 'boolean' ? own : entry.all !== false;
}

/** Reiter für alle Spieler ein-/ausblenden: Abweichungen je Spieler entfallen. */
export function setTabForAll(settings: TabSettings | null | undefined, tab: CampaignTab, visible: boolean): TabSettings {
    return { ...settings, [tab]: { all: visible } };
}

/** Reiter für einen Spieler ein-/ausblenden. Gleich dem Wert für alle → keine Abweichung speichern. */
export function setTabForPlayer(settings: TabSettings | null | undefined, tab: CampaignTab, username: string, visible: boolean): TabSettings {
    const entry = settings?.[tab] ?? { all: true };
    const { [username]: _old, ...players } = entry.players ?? {};
    if (visible !== entry.all) players[username] = visible;
    return { ...settings, [tab]: Object.keys(players).length > 0 ? { all: entry.all, players } : { all: entry.all } };
}

/**
 * Bereinigt gespeicherte oder gesendete Einstellungen: nur bekannte Reiter, nur boolesche Werte,
 * Abweichungen nur für `players` (falls angegeben) und nur, wenn sie vom Wert für alle abweichen.
 * Reiter, die für alle sichtbar sind und keine Abweichung haben, entfallen.
 */
export function sanitizeTabSettings(input: unknown, players?: readonly string[]): TabSettings {
    const result: TabSettings = {};
    if (!input || typeof input !== 'object') return result;
    for (const tab of CAMPAIGN_TABS) {
        const raw = (input as Record<string, unknown>)[tab];
        if (!raw || typeof raw !== 'object') continue;
        const all = (raw as { all?: unknown }).all !== false;
        const overrides: Record<string, boolean> = {};
        const rawPlayers = (raw as { players?: unknown }).players;
        if (rawPlayers && typeof rawPlayers === 'object') {
            for (const [username, value] of Object.entries(rawPlayers as Record<string, unknown>)) {
                if (typeof value !== 'boolean' || value === all) continue;
                if (players && !players.includes(username)) continue;
                overrides[username] = value;
            }
        }
        if (all && Object.keys(overrides).length === 0) continue;
        result[tab] = Object.keys(overrides).length > 0 ? { all, players: overrides } : { all };
    }
    return result;
}

/** Username-Änderung: Abweichungen je Spieler umschlüsseln. `null` = nichts zu ändern. */
export function renameTabSettingsUser(settings: TabSettings, oldUsername: string, newUsername: string): TabSettings | null {
    let changed = false;
    const result: TabSettings = {};
    for (const [tab, entry] of Object.entries(settings) as [CampaignTab, TabVisibility][]) {
        if (entry.players && oldUsername in entry.players) {
            const { [oldUsername]: value, ...rest } = entry.players;
            result[tab] = { all: entry.all, players: { ...rest, [newUsername]: value } };
            changed = true;
        } else {
            result[tab] = entry;
        }
    }
    return changed ? result : null;
}
