/** Reiter der Kampagnenseite. Der DM sieht immer alle. „Welt“ fasst Questbretter und Karten zusammen. */
export const CAMPAIGN_TABS = ['recipes', 'character', 'world', 'bestiary', 'notes', 'log'] as const;
export type CampaignTab = (typeof CAMPAIGN_TABS)[number];

/**
 * Bereiche, die der DM für Spieler aus- und einblenden kann (Schlüssel in `Campaign.tabSettings`): Reiter ohne
 * Unterreiter und jeder Unterreiter einzeln. Ein Reiter mit Unterreitern ist sichtbar, solange einer davon sichtbar ist.
 */
export const TAB_SECTIONS = ['recipes', 'sheet', 'inventory', 'crafting', 'quests', 'maps', 'bestiary', 'notes', 'log', 'documents', 'privateNote'] as const;
export type TabSection = (typeof TAB_SECTIONS)[number];

export const SECTIONS_OF_TAB: Record<CampaignTab, readonly TabSection[]> = {
    recipes: ['recipes'],
    character: ['sheet', 'inventory', 'crafting'],
    world: ['quests', 'maps'],
    bestiary: ['bestiary'],
    notes: ['notes'],
    // Reiter „Chronik“: Sessions (DM-Protokoll), Dokumente der Spieler, private Notiz
    log: ['log', 'documents', 'privateNote'],
};

/**
 * Schlüssel bis Backend 3.0.0 (ganzer Reiter), `sanitizeTabSettings` übersetzt sie. `character` blendet nur noch den
 * Bogen aus: Inventar und Werkbank sollten nie mit verschwinden (Wunsch des Users 2026-12-07).
 */
export const LEGACY_TAB_KEYS = ['character', 'world'] as const;
const LEGACY_KEY_OF: Partial<Record<TabSection, (typeof LEGACY_TAB_KEYS)[number]>> = { sheet: 'character', quests: 'world', maps: 'world' };

/** Sichtbarkeit eines Bereichs: `all` für alle Spieler, `players` = Abweichungen je Spieler (Key = Username). */
export interface TabVisibility {
    all: boolean;
    players?: Record<string, boolean>;
}

/** Fehlt ein Bereich, ist er für alle sichtbar. */
export type TabSettings = Partial<Record<TabSection, TabVisibility>>;

export function isCampaignTab(value: unknown): value is CampaignTab {
    return typeof value === 'string' && (CAMPAIGN_TABS as readonly string[]).includes(value);
}

/** Sieht dieser Spieler den Bereich? (Den DM vorher selbst ausnehmen.) */
export function isSectionVisible(settings: TabSettings | null | undefined, section: TabSection, username: string | null | undefined): boolean {
    const entry = settings?.[section];
    if (!entry) return true;
    const own = username ? entry.players?.[username] : undefined;
    return typeof own === 'boolean' ? own : entry.all !== false;
}

/** Sieht dieser Spieler den Reiter, also mindestens einen seiner Bereiche? */
export function isTabVisible(settings: TabSettings | null | undefined, tab: CampaignTab, username: string | null | undefined): boolean {
    return SECTIONS_OF_TAB[tab].some(section => isSectionVisible(settings, section, username));
}

/** Bereich für alle Spieler ein-/ausblenden: Abweichungen je Spieler entfallen. */
export function setSectionForAll(settings: TabSettings | null | undefined, section: TabSection, visible: boolean): TabSettings {
    return { ...settings, [section]: { all: visible } };
}

/** Bereich für einen Spieler ein-/ausblenden. Gleich dem Wert für alle → keine Abweichung speichern. */
export function setSectionForPlayer(settings: TabSettings | null | undefined, section: TabSection, username: string, visible: boolean): TabSettings {
    const entry = settings?.[section] ?? { all: true };
    const { [username]: _old, ...players } = entry.players ?? {};
    if (visible !== entry.all) players[username] = visible;
    return { ...settings, [section]: Object.keys(players).length > 0 ? { all: entry.all, players } : { all: entry.all } };
}

/**
 * Bereinigt gespeicherte oder gesendete Einstellungen: nur bekannte Bereiche (alte Schlüssel übersetzt), nur boolesche Werte,
 * Abweichungen nur für `players` (falls angegeben) und nur, wenn sie vom Wert für alle abweichen.
 * Bereiche, die für alle sichtbar sind und keine Abweichung haben, entfallen.
 */
export function sanitizeTabSettings(input: unknown, players?: readonly string[]): TabSettings {
    const result: TabSettings = {};
    if (!input || typeof input !== 'object') return result;
    const source = input as Record<string, unknown>;
    for (const section of TAB_SECTIONS) {
        const legacyKey = LEGACY_KEY_OF[section];
        const raw = source[section] ?? (legacyKey ? source[legacyKey] : undefined);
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
        result[section] = Object.keys(overrides).length > 0 ? { all, players: overrides } : { all };
    }
    return result;
}

/** Username-Änderung: Abweichungen je Spieler umschlüsseln. `null` = nichts zu ändern. */
export function renameTabSettingsUser(settings: TabSettings, oldUsername: string, newUsername: string): TabSettings | null {
    let changed = false;
    const result: TabSettings = {};
    for (const [tab, entry] of Object.entries(settings) as [TabSection, TabVisibility][]) {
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
