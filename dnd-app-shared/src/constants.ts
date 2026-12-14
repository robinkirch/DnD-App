/** Rollen eines Accounts (global, wird bei der Registrierung gewählt). */
export const USER_ROLES = ['dm', 'player'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/**
 * Normalisiert Rollenwerte aus Client oder Datenbank ('DM', 'Player', 'dm' …).
 * Gibt null zurück, wenn der Wert keine gültige Rolle ist.
 */
export function normalizeRole(value: unknown): UserRole | null {
    if (typeof value !== 'string') return null;
    const role = value.trim().toLowerCase();
    return (USER_ROLES as readonly string[]).includes(role) ? (role as UserRole) : null;
}

/**
 * Passwort-Wiederherstellung je Account: 'dm' = DM einer gemeinsamen Kampagne erzeugt ein Einmal-Passwort,
 * 'email' = Link an die bestätigte E-Mail-Adresse. Accounts mit der Rolle "dm" müssen 'email' nutzen.
 */
export const RECOVERY_METHODS = ['dm', 'email'] as const;
export type RecoveryMethod = (typeof RECOVERY_METHODS)[number];

/** Mindestlänge für neue Passwörter (Registrierung, Reset, Änderung). */
export const PASSWORD_MIN_LENGTH = 8;

/** Gültigkeit eines Einladungslinks in Tagen (Auswahl im Frontend, die API nimmt 1 bis MAX_INVITE_DAYS). */
export const INVITE_DAYS = [1, 3, 7, 14, 30] as const;
export const DEFAULT_INVITE_DAYS = 7;
export const MAX_INVITE_DAYS = 30;

/** Sprachen für E-Mails (sonst Deutsch). */
export const MAIL_LANGUAGES = ['de', 'en'] as const;
export type MailLanguage = (typeof MAIL_LANGUAGES)[number];

/** Einführungs-Touren der Oberfläche (Frontend). Neue Touren hier ergänzen. */
export const TOUR_IDS = ['dashboard', 'campaign', 'inventory', 'character', 'templateBuilder', 'map', 'mapEditor'] as const;
export type TourId = (typeof TOUR_IDS)[number];

/** Zugriffsstufen für Rezept-Kategorien. */
export const PERMISSION_LEVELS = ['full', 'partial', 'none'] as const;

/** Log-Level, wie sie in der Tabelle `Logs` der Grimoire-DB gespeichert werden. */
export const DB_LOG_LEVELS = ['Information', 'Warning', 'Error', 'Critical', 'None'] as const;
export type DbLogLevel = (typeof DB_LOG_LEVELS)[number];

/**
 * Feste Sonder-IDs im Inventar.
 * Food und StandardBag existieren nur im Client, Money wird in der DB gespeichert.
 */
export const SPECIAL_ITEM_IDS = {
    Food: '-9999',
    StandardBag: '-10000',
} as const;

/** Präfix der Geld-Items in `InventoryItems.id`. */
export const MONEY_ITEM_PREFIX = '-9998';

/**
 * ID des Geld-Items eines Spielers.
 * Achtung: enthält den Username. Wird ein Username geändert, muss die ID mitmigriert werden.
 */
export function moneyItemId(username: string, campaignId: string): string {
    return `${MONEY_ITEM_PREFIX}-${username}-${campaignId}`;
}

export function isMoneyItemId(id: string | number | null | undefined): boolean {
    return id != null && String(id).startsWith(MONEY_ITEM_PREFIX);
}

/** Header, über den Backend und Client eine Request-ID austauschen. */
export const REQUEST_ID_HEADER = 'X-Request-Id';

/**
 * DM einer Kampagne. Aktuell ist das der Ersteller der Kampagne.
 * Einzige Stelle für diese Regel (Frontend und Backend): Wird die DM-Rolle später
 * übertragbar, wird nur diese Funktion (bzw. das zugrunde liegende Feld) angepasst.
 */
export function campaignDmUsername(campaign: { creatorUsername: string; dmUsername?: string | null }): string {
    return campaign.dmUsername || campaign.creatorUsername;
}

/** Ist der User DM dieser Kampagne? Ersetzt Prüfungen auf die globale Rolle `dm`. */
export function isCampaignDm(campaign: { creatorUsername: string; dmUsername?: string | null } | null | undefined, username: string | null | undefined): boolean {
    return !!campaign && !!username && campaignDmUsername(campaign) === username;
}

// ============================================================================= Munition („Köcher“)

/**
 * Munitionsplätze eines Spielers: Items in seinem Hauptinventar (`inventoryName IS NULL`) auf den Slots
 * -100, -101, … (Platz 0 = -100). Negative Slots zählen nicht zur Kapazität und nicht zum Raster.
 * Geld (-9998), aktiver Rucksack (-1) und „Kein Rucksack“ (-10000) liegen außerhalb dieses Bereichs.
 */
export const AMMO_SLOT_BASE = -100;
/** Höchstzahl Munitionsplätze pro Spieler. */
export const MAX_AMMO_SLOTS = 20;

/** Slot-Nummer des Munitionsplatzes `index` (0-basiert). */
export const ammoSlotNumber = (index: number) => AMMO_SLOT_BASE - index;

/** Munitionsplatz (0-basiert) einer Slot-Nummer, sonst null. */
export function ammoSlotIndex(slotNumber: unknown): number | null {
    const n = Number(slotNumber);
    return Number.isInteger(n) && n <= AMMO_SLOT_BASE && n > AMMO_SLOT_BASE - MAX_AMMO_SLOTS ? AMMO_SLOT_BASE - n : null;
}

/**
 * Munition einer Kampagne (`inventorySettings.ammo`): Grimoire-Kategorien, deren Items hinein dürfen, und
 * Abweichungen der Platzzahl je Spieler (Key = Username; fehlt = Standard der Spielvorlage, 0 = keine Plätze).
 * Name und Standard-Plätze kommen seit Shared 0.18.0 aus der Spielvorlage (`template.ammo`); `name` ist nur noch Altwert.
 */
export interface AmmoSettings {
    /** Altwert (vor Shared 0.18.0); angezeigt wird der Name aus der Spielvorlage. */
    name?: string;
    categoryIds: string[];
    slots: Record<string, number>;
}

/**
 * Anzahl Munitionsplätze eines Spielers (0 … MAX_AMMO_SLOTS): eigene Angabe, sonst `defaultSlots` (Standard der
 * Spielvorlage). Ohne erlaubte Kategorie gibt es keine Plätze.
 */
export function ammoSlotsFor(ammo: Partial<AmmoSettings> | null | undefined, username: string, defaultSlots = 0): number {
    if (!ammo?.categoryIds?.length) return 0;
    const own = ammo.slots?.[username];
    const n = own === undefined || own === null || (own as unknown) === '' ? defaultSlots : Math.floor(Number(own) || 0);
    return Math.max(0, Math.min(MAX_AMMO_SLOTS, n));
}

/** Höchste Inventargröße pro Spieler (Überschreibung der Standardgröße). */
export const MAX_PLAYER_INVENTORY_SIZE = 1000;

/**
 * Inventargröße eines Spielers im Modus "limited": eigene Größe aus `inventorySettings.playerSizes`
 * (Key = Username), sonst die Standardgröße der Kampagne. Ohne aktiven Rucksack.
 */
export function playerBaseSize(settings: { defaultSize?: number | null; playerSizes?: Record<string, number> | null } | null | undefined, username: string | null | undefined): number {
    const own = username ? Math.floor(Number(settings?.playerSizes?.[username])) : NaN;
    if (Number.isInteger(own) && own > 0) return Math.min(own, MAX_PLAYER_INVENTORY_SIZE);
    return Number(settings?.defaultSize) || 0;
}

/** Höchstes Tragegewicht, das sich einstellen lässt. */
export const MAX_CARRY_WEIGHT = 100_000;

/** Tragegewicht eines Spielers im Gewichtsmodus: eigener Wert, sonst Standard der Kampagne; null = unbegrenzt. */
export function playerWeightLimit(settings: { weightDefault?: number | null; playerWeights?: Record<string, number> | null } | null | undefined, username: string | null | undefined): number | null {
    const own = username ? Number(settings?.playerWeights?.[username]) : NaN;
    if (Number.isFinite(own) && own > 0) return Math.min(own, MAX_CARRY_WEIGHT);
    const base = Number(settings?.weightDefault);
    return Number.isFinite(base) && base > 0 ? Math.min(base, MAX_CARRY_WEIGHT) : null;
}

/**
 * Gilt für diesen Spieler das Gewicht? Nur wenn die Spielvorlage nach Gewicht begrenzt. Ist kein Tragegewicht gesetzt,
 * die Kampagne aber auf Plätze begrenzt, gelten die Plätze; ohne beides zählt das Gewicht ohne Limit.
 */
export function playerUsesWeight(
    ruleMode: 'slots' | 'weight',
    settings: (NonNullable<Parameters<typeof playerBaseSize>[0]> & NonNullable<Parameters<typeof playerWeightLimit>[0]> & { type?: string }) | null | undefined,
    username: string | null | undefined,
): boolean {
    if (ruleMode !== 'weight') return false;
    return playerWeightLimit(settings, username) !== null || settings?.type !== 'limited' || playerBaseSize(settings, username) <= 0;
}

/**
 * Markiert im Gewichtsmodus die Items, die über das Limit gehen: Reihenfolge nach Slot (Köcher und Sonder-Slots zuerst),
 * Gewicht = Stückgewicht × Menge. Items ohne Gewicht sind nie über dem Limit.
 * @returns IDs der Items über dem Limit und das Gesamtgewicht
 */
export function overweightItems<T extends { id: string; slotNumber: number | string | null; quantity: number | string }>(
    items: readonly T[], weightOf: (item: T) => number, limit: number | null,
): { ids: Set<string>; total: number } {
    const sorted = [...items].sort((a, b) => Number(a.slotNumber ?? 0) - Number(b.slotNumber ?? 0));
    const ids = new Set<string>();
    let total = 0;
    for (const item of sorted) {
        const weight = Math.max(0, weightOf(item)) * Math.max(0, Number(item.quantity) || 0);
        total += weight;
        if (limit !== null && weight > 0 && total > limit + 1e-9) ids.add(item.id);
    }
    return { ids, total: Math.round(total * 100) / 100 };
}

/** Darf das Rezept auf einen Munitionsplatz (liegt in einer der Munitions-Kategorien)? */
export function isAmmoRecipe(recipe: { categoryIds?: readonly string[] | null } | null | undefined, ammo: Partial<AmmoSettings> | null | undefined): boolean {
    const allowed = ammo?.categoryIds ?? [];
    return allowed.length > 0 && (recipe?.categoryIds ?? []).some(id => allowed.includes(id));
}

/** Selbst gewählte Würfelfarbe je Kampagne: Hex-Farbe `#rrggbb`. */
export const DICE_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
