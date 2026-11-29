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

/** Sprachen für E-Mails (sonst Deutsch). */
export const MAIL_LANGUAGES = ['de', 'en'] as const;
export type MailLanguage = (typeof MAIL_LANGUAGES)[number];

/** Einführungs-Touren der Oberfläche (Frontend). Neue Touren hier ergänzen. */
export const TOUR_IDS = ['dashboard', 'campaign', 'inventory'] as const;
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
