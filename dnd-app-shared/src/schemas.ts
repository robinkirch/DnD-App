import { STORAGE_KINDS, type StorageKind } from './storageStats';
import { z } from 'zod';
import { DICE_COLOR_PATTERN, MAIL_LANGUAGES, MAX_AMMO_SLOTS, DEFAULT_INVITE_DAYS, MAX_INVITE_DAYS, PASSWORD_MIN_LENGTH, PERMISSION_LEVELS, RECOVERY_METHODS, USER_ROLES } from './constants';
import { isValidIngredientQuantity } from './ingredients';
import { REF_TYPES } from './refs';
import { LEGACY_TAB_KEYS, TAB_SECTIONS } from './tabs';
import { CAMPAIGN_DESIGNS } from './designs';
import { GRIMOIRE_COLOR_KEYS, GRIMOIRE_SYMBOLS } from './grimoireLook';

/**
 * API-Vertrag (zod): Request-Schemas (Validierung im Backend) und Antwort-Schemas (OpenAPI-Doku,
 * Typen fürs Frontend). Import über `@tavern/shared/schemas` (eigener Einstiegspunkt, damit zod
 * nur dort geladen wird).
 *
 * Grundsatz Requests: Pflichtfelder, Typen und DB-Grenzen (Längen, Enums) prüfen, unbekannte
 * Felder durchlassen (`loose`).
 */

/** zod-Instanz dieses Pakets (das Backend erweitert sie für die OpenAPI-Erzeugung). */
export { z };

// =============================================================================
// Bausteine
// =============================================================================

const MAX_ID = 255;

/** Pflicht-Text (getrimmt, nicht leer). */
export const requiredText = (max = 255) => z.string().trim().min(1).max(max);

/** Optionale ID: fehlt, null oder leerer String sind erlaubt. */
const optionalId = z.string().max(MAX_ID).nullish();

/** Leere Strings → null, sonst Ganzzahl. Für Formularfelder wie "HP". */
const optionalInt = z.preprocess(
    v => (v === '' || v === undefined ? null : v),
    z.coerce.number().int().nullable(),
).optional();

/** Positive Ganzzahl, auch als String ("3"). */
export const positiveInt = z.coerce.number().int().positive();

/** Text oder Zahl → Text (z. B. Wert/Belohnung). */
const textOrNumber = (max = 255) => z.union([z.string().max(max), z.number()]).nullish()
    .transform(v => (v === null || v === undefined ? v : String(v)));

/** Bildfeld: Data-URI (neues Bild), Bild-URL (unverändert), null/"" (entfernen) oder fehlt (unverändert). */
const imageField = z.string().nullish().describe('Data-URI = neues Bild · URL oder fehlt = unverändert · null/"" = entfernen');

/** Leerer String → null (für optionale Enum-Felder aus Formularen). */
const emptyToNull = <T extends z.ZodTypeAny>(schema: T) => z.preprocess(v => (v === '' ? null : v), schema);

export const permissionLevelSchema = z.enum(PERMISSION_LEVELS);

/** Rechte eines Spielers (siehe `PlayerPermissions`). Fehlende Felder = keine Einschränkung/kein Zusatzrecht. */
export const playerPermissionsSchema = z.object({
    categories: z.record(z.string(), permissionLevelSchema).default({}),
    recipes: z.record(z.string(), permissionLevelSchema).default({}),
    canEditTracking: z.boolean().default(false),
    canEditBestiary: z.boolean().default(false),
});
export const MONSTER_BEHAVIORS = ['aggressive', 'neutral', 'friendly'] as const;
export const QUEST_TYPES = ['guild', 'personal', 'main', 'other'] as const;
export const QUEST_STATUSES = ['accepted', 'done', 'declined', 'none'] as const;

// =============================================================================
// Requests: Auth / eigener Account
// =============================================================================

export const loginSchema = z.object({
    username: requiredText(),
    password: z.string().min(1),
});

/** Neues Passwort (Registrierung, Reset, Änderung). */
export const newPasswordField = z.string().min(PASSWORD_MIN_LENGTH).max(200);
/** E-Mail-Adresse (getrimmt, klein geschrieben). */
export const emailField = z.string().trim().toLowerCase().email().max(255);
export const recoveryMethodSchema = z.enum(RECOVERY_METHODS);
/** Sprache der E-Mails (Standard: Deutsch). */
const mailLanguage = z.enum(MAIL_LANGUAGES).optional();

export const registerSchema = z.object({
    username: requiredText(),
    password: newPasswordField,
    /** 'dm' | 'player' (Groß-/Kleinschreibung egal). Rolle "dm" verlangt `recoveryMethod: 'email'`. */
    role: z.string().min(1),
    avatar: imageField,
    /** Passwort-Wiederherstellung: 'dm' (Standard) oder 'email' (dann ist `email` Pflicht). */
    recoveryMethod: recoveryMethodSchema.default('dm'),
    email: emailField.nullish(),
    language: mailLanguage,
}).loose().superRefine((value, ctx) => {
    if (value.recoveryMethod === 'email' && !value.email) {
        ctx.addIssue({ code: 'custom', path: ['email'], message: 'Email is required for the email recovery method.' });
    }
});

/** POST /auth/forgot-password – Username oder E-Mail-Adresse. */
export const forgotPasswordSchema = z.object({
    identifier: requiredText(),
    language: mailLanguage,
});

/** POST /auth/reset-password – Token aus dem Link + neues Passwort. */
export const resetPasswordSchema = z.object({
    token: z.string().trim().min(20).max(200),
    password: newPasswordField,
});

/** POST /auth/verify-email – Token aus dem Bestätigungslink. */
export const verifyEmailSchema = z.object({
    token: z.string().trim().min(20).max(200),
});

/** PATCH /me/recovery – Methode wechseln oder E-Mail ändern. */
export const updateRecoverySchema = z.object({
    currentPassword: z.string().min(1),
    method: recoveryMethodSchema,
    /** Pflicht bei 'email', wenn noch keine Adresse hinterlegt ist oder sie sich ändern soll. */
    email: emailField.nullish(),
    language: mailLanguage,
});

/** POST /me/recovery/resend – Bestätigungsmail erneut senden. */
export const resendVerificationSchema = z.object({ language: mailLanguage });

/** POST /me/password – neues Passwort nach Anmeldung mit Einmal-Passwort (ohne altes Passwort). */
export const changePasswordSchema = z.object({ newPassword: newPasswordField });

/** POST /me/delete – eigenes Konto endgültig löschen. */
export const deleteAccountSchema = z.object({ currentPassword: z.string().min(1) });

export const usernameQuerySchema = z.object({ username: requiredText() });

/** PATCH /me – Profil ändern. `currentPassword` ist immer nötig. */
export const updateProfileSchema = z.object({
    currentPassword: z.string().min(1),
    username: z.string().trim().max(255).nullish().describe('Neuer Username (optional)'),
    /** Neues Passwort (leer/fehlt = unverändert). Meldet alle anderen Sitzungen ab. */
    newPassword: z.union([z.literal(""), newPasswordField]).nullish(),
    avatar: imageField,
    /** campaignId → Charaktername */
    characterNames: z.record(z.string(), z.string().max(255)).nullish(),
    /** campaignId → Charakterbild: Data-URI = neu, null/"" = entfernen, URL = unverändert */
    characterImages: z.record(z.string(), z.string().nullable()).nullish(),
}).loose();

// =============================================================================
// Requests: Kampagnen
// =============================================================================

export const createCampaignSchema = z.object({
    name: requiredText(),
    description: requiredText(10_000),
    grimoireId: requiredText(),
    image: imageField,
    /** Spielvorlage (Standard: D&D 5e). Es gilt die neueste veröffentlichte Version. */
    templateId: z.string().max(64).optional(),
}).loose();

/** Sichtbarkeit der Kampagnen-Reiter für Spieler (siehe `TabSettings` in tabs.ts). */
export const tabVisibilitySchema = z.object({
    all: z.boolean(),
    players: z.record(z.string(), z.boolean()).optional().describe('Abweichung je Spieler (Key = Username)'),
});
export const tabSettingsSchema = z.partialRecord(z.enum([...TAB_SECTIONS, ...LEGACY_TAB_KEYS]), tabVisibilitySchema)
    .describe(`Fehlt ein Bereich, ist er für alle sichtbar. Bereiche: ${TAB_SECTIONS.join(', ')}. Veraltet, nur beim Schreiben: ${LEGACY_TAB_KEYS.join(', ')}`);

/** POST /campaigns/:id/invite – neuer Einladungslink (ersetzt den bisherigen). */
export const createInviteSchema = z.object({
    days: z.number().int().min(1).max(MAX_INVITE_DAYS).default(DEFAULT_INVITE_DAYS).describe('Gültigkeit in Tagen'),
});

/** POST /invites/lookup und /invites/accept */
export const inviteTokenSchema = z.object({ token: z.string().min(1).max(64) });

/** PUT /campaigns/:id – alle Einstellungen (Allgemein, Rechte, Inventar, Kalender, Wetter, Tracking). Spieler kommen nur per Einladungslink dazu. */
export const updateCampaignSchema = z.object({
    name: requiredText(),
    description: z.string().max(10_000).nullish(),
    grimoireId: optionalId,
    image: imageField,
    inventorySettings: z.record(z.string(), z.unknown()).nullish(),
    /** username → Rechte. Fehlt das Feld, bleiben die Rechte unverändert; Spieler ohne Eintrag ebenso. */
    userPermissions: z.record(z.string(), playerPermissionsSchema).nullish(),
    calendarSettings: z.record(z.string(), z.unknown()).nullish(),
    weatherSettings: z.record(z.string(), z.unknown()).nullish(),
    tracking: z.record(z.string(), z.unknown()).nullish(),
    /** Reiter für Spieler ein-/ausblenden. Fehlt das Feld, bleibt es unverändert (nur mit Grimoire). */
    tabSettings: tabSettingsSchema.nullish(),
}).loose();

export const trackingSchema = z.object({
    tracking: z.record(z.string(), z.unknown()),
});

// =============================================================================
// Requests: Grimoires / Rezepte
// =============================================================================

const grimoireLookFields = {
    color: z.enum(GRIMOIRE_COLOR_KEYS).nullish().describe('Einbandfarbe im Regal; bei PUT: fehlt = unverändert, null = automatisch'),
    symbol: z.enum(GRIMOIRE_SYMBOLS).nullish().describe('Symbol auf dem Einband; bei PUT: fehlt = unverändert, null = automatisch'),
};

export const createGrimoireSchema = z.object({
    name: requiredText(),
    description: z.string().max(10_000).nullish(),
    ...grimoireLookFields,
    /** `Server=…;Port=…;User Id=…;Password=…;Database=…` */
    connectionString: z.string().min(1).max(2000),
}).loose();

export const updateGrimoireSchema = z.object({
    name: requiredText(),
    description: z.string().max(10_000).nullish(),
    ...grimoireLookFields,
    connectionString: z.string().max(2000).nullish().describe('Leer/fehlt = unverändert'),
}).loose();

export const recipeSchema = z.object({
    id: optionalId.describe('Nur bei POST: optionale Wunsch-ID'),
    name: requiredText(),
    description: z.string().max(50_000).nullish(),
    secretDescription: z.string().max(50_000).nullish(),
    rarityId: optionalId,
    image: imageField,
    value: textOrNumber(),
    aliases: z.string().max(255).nullish(),
    isFood: z.boolean().nullish(),
    isBackpack: z.boolean().nullish(),
    metadata: z.unknown().optional(),
    categoryIds: z.array(z.string().max(MAX_ID)).nullish(),
    components: z.array(z.object({
        recipeId: z.string().min(1).max(MAX_ID),
        quantity: z.union([z.string().trim().max(255), z.number()]).refine(isValidIngredientQuantity, 'Invalid quantity.').transform(String)
            .describe('Zahl, Bruch („1/2“) oder Text („Etwas“ = 1 Stück), siehe `ingredientQuantity()`'),
    }).loose()).nullish(),
}).loose();

export const categorySchema = z.object({
    id: optionalId,
    name: requiredText(),
    order: z.coerce.number().int().optional(),
}).loose();

export const raritySchema = z.object({
    id: optionalId,
    name: requiredText(),
    color: z.string().max(255).nullish(),
}).loose();

// =============================================================================
// Requests: Kampagnen-Inhalte
// =============================================================================

export const monsterSchema = z.object({
    id: optionalId,
    name: requiredText(),
    image: imageField,
    behavior: emptyToNull(z.enum(MONSTER_BEHAVIORS).nullish()),
    hitPoints: optionalInt,
    description: z.string().max(60_000).nullish(),
    resistances: z.array(z.unknown()).nullish(),
    immunities: z.array(z.unknown()).nullish(),
    vulnerabilities: z.array(z.unknown()).nullish(),
    location: z.string().max(255).nullish(),
    isNPC: z.boolean().nullish(),
}).loose();

export const noteSchema = z.object({
    id: optionalId,
    title: requiredText(),
    content: z.string().max(60_000).nullish(),
    image: imageField,
    location: z.string().max(255).nullish(),
    tags: z.array(z.string()).nullish(),
    /** Nur der DM; fehlt es beim Ändern, bleibt der Wert. */
    hidden: z.boolean().nullish(),
}).loose();

export const questBoardSchema = z.object({
    id: optionalId,
    cityName: requiredText(),
    /** Nur DM: Brett für Spieler verbergen. */
    hidden: z.boolean().optional(),
}).loose();

/** Brett verbergen/aufdecken (nur DM). */
export const questBoardPatchSchema = z.object({
    hidden: z.boolean(),
});

export const questSchema = z.object({
    id: optionalId,
    name: requiredText(),
    description: z.string().max(60_000).nullish(),
    type: emptyToNull(z.enum(QUEST_TYPES).nullish()),
    reward: textOrNumber(150),
    status: emptyToNull(z.enum(QUEST_STATUSES).nullish()),
    /** Nur DM: Auftrag für Spieler verbergen. Fehlt = unverändert (bzw. sichtbar beim Anlegen). */
    hidden: z.boolean().optional(),
}).loose();

export const sessionSchema = z.object({
    id: optionalId,
    name: requiredText(50),
    /** YYYY-MM-DD (oder ISO-Datum) */
    date: z.union([z.string().min(1), z.date()]),
    number: optionalInt,
}).loose();

export const sessionNoteSchema = z.object({
    note: z.string().max(16_000_000).nullish(),
}).loose();

// =============================================================================
// Requests: Inventar
// =============================================================================

/** Ziel-Container: Hauptinventar eines Spielers (auch des eigenen) oder ein Gruppeninventar. */
export const inventoryTargetSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('player'), username: requiredText() }),
    z.object({ kind: z.literal('group'), name: requiredText() }),
]);

const inventoryItemFields = {
    name: requiredText(),
    recipeId: optionalId,
    description: z.string().max(60_000).nullish(),
    quantity: z.preprocess(v => (v === '' ? undefined : v), positiveInt.optional()),
    value: textOrNumber(),
    /** Gruppeninventar; leer/null = Hauptinventar */
    inventoryName: z.string().max(255).nullish(),
    slotNumber: z.preprocess(v => (v === '' ? null : v), z.coerce.number().int().nullable()).optional(),
    /** Beutel im Hauptinventar; fehlt/passt nicht = der Server wählt den passendsten. */
    bagId: z.string().max(40).nullish(),
    isLocked: z.boolean().nullish(),
    metadata: z.unknown().optional(),
};

export const createInventoryItemSchema = z.object({
    ...inventoryItemFields,
    /** Nur DM: Username des Spielers, der das Item bekommt (dessen Hauptinventar). */
    owner: z.string().trim().max(255).nullish(),
}).loose();

export const updateInventoryItemSchema = z.object({
    ...inventoryItemFields,
    isTemporary: z.boolean().nullish(),
    isCurrentBackpack: z.boolean().nullish(),
}).loose();

export const setQuantitySchema = z.object({ quantity: positiveInt });

export const moveItemSchema = z.object({
    target: inventoryTargetSchema,
    /** Nur beim Verschieben im selben Container: Ziel-Slot (stapeln/tauschen). Sonst nächster freier Slot. */
    slot: z.coerce.number().int().min(0).nullish(),
    /** Hauptinventar: Ziel-Beutel (mit `slot`); fehlt = derselbe Beutel bzw. der passendste. */
    bagId: z.string().max(40).nullish(),
});

/** PUT /inventory/players/:username/bags/:bagId – eigener Name eines Beutels (leer/null = Name des DM). */
export const bagNameSchema = z.object({ name: z.string().trim().max(40).nullable() });

/** POST /inventory/items/:itemId/ammo – Item auf einen Munitionsplatz legen. */
export const ammoMoveSchema = z.object({
    /** Spieler, dessen Munitionsplätze gemeint sind (Standard: der Aufrufer; andere nur als DM). */
    username: requiredText().optional(),
    /** Platz (0-basiert). Fehlt: Platz mit derselben Munition, sonst der erste freie. */
    slot: z.coerce.number<string | number>().int().min(0).max(MAX_AMMO_SLOTS - 1).nullish(),
});

export const splitItemSchema = z.object({
    amount: positiveInt,
    /** Fehlt = derselbe Container wie das Quell-Item. */
    target: inventoryTargetSchema.optional(),
});

export const backpackSchema = z.object({
    /** Item-ID des Rucksacks oder null = Rucksack ablegen. */
    itemId: z.string().max(MAX_ID).nullable(),
});

export const moneySchema = z.object({
    value: z.string().regex(/^\s*\d*\s*,\s*\d*\s*,\s*\d*\s*$/, 'Expected "gold,silver,copper"'),
}).loose();

export const craftingSchema = z.object({
    recipeId: requiredText(),
    /** Wie oft herstellen (Standard 1). */
    quantity: z.coerce.number().int().min(1).max(99).default(1),
    /**
     * Herkunft fehlender Zutaten: Zutat-Rezept-ID → Name eines Gruppeninventars.
     * Zuerst wird immer das eigene Hauptinventar genutzt; nur der fehlende Rest kommt aus dem genannten Gruppeninventar.
     */
    sources: z.record(z.string().max(MAX_ID), z.string().min(1).max(255)).optional(),
});

// =============================================================================
// Antworten (Vertrag für Doku und Frontend)
// =============================================================================

export const apiErrorSchema = z.object({
    error: z.string(),
    requestId: z.string().optional(),
});

/** Passwort-Wiederherstellung eines Accounts (nur für den Account selbst). */
export const recoverySchema = z.object({
    method: recoveryMethodSchema,
    /** Bestätigte Adresse (nur sie wird für den Reset benutzt). */
    email: z.string().nullable(),
    /** Eingetragen, aber noch nicht bestätigt. */
    pendingEmail: z.string().nullable(),
});

export const userProfileSchema = z.object({
    username: z.string(),
    role: z.enum(USER_ROLES),
    avatar: z.string().nullable().optional(),
    recovery: recoverySchema.optional(),
});

export const loginResponseSchema = userProfileSchema.extend({
    token: z.string(),
    /** Angemeldet mit Einmal-Passwort: bis `POST /me/password` sind nur `GET /me` und diese Route erlaubt. */
    mustChangePassword: z.boolean().optional(),
});

/** Antwort von POST /me/password. */
export const changePasswordResponseSchema = z.object({ user: userProfileSchema, token: z.string() });

/** Einmal-Passwort, das der DM einem Spieler gibt (wird nur einmal angezeigt). */
export const temporaryPasswordResponseSchema = z.object({
    password: z.string(),
    /** Ablauf in ms seit 1970. */
    expiresAt: z.number(),
});

/** GET /campaigns/:id/account-recovery – Spieler der Kampagne und ob der DM ihr Passwort zurücksetzen kann. */
export const campaignRecoveryListSchema = z.array(z.object({
    username: z.string(),
    characterName: z.string().nullable(),
    method: recoveryMethodSchema,
    /** false bei E-Mail-Methode oder Accounts mit Rolle "dm". */
    canReset: z.boolean(),
    /** Aktives Einmal-Passwort bis (ms seit 1970), sonst null. */
    temporaryPasswordExpiresAt: z.number().nullable(),
    /** Gerade gesperrt nach zu vielen falschen Anmeldungen (der DM kann das aufheben). */
    loginLocked: z.boolean(),
}));

/** Aktiver Einladungslink einer Kampagne (nur DM). Das Frontend baut daraus `/join?token=…`. */
export const campaignInviteSchema = z.object({
    token: z.string(),
    /** Ablauf in ms seit 1970. */
    expiresAt: z.number(),
});
export const campaignInviteStateSchema = z.object({ invite: campaignInviteSchema.nullable() });

/** POST /invites/lookup – was der Eingeladene vor dem Beitritt sieht. */
export const invitePreviewSchema = z.object({
    campaignId: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    dmUsername: z.string(),
    member: z.boolean().describe('Der angemeldete User ist schon dabei'),
});
export const inviteAcceptedSchema = z.object({ campaignId: z.string() });

/** Einführung: gesehene Touren und zuletzt gelesene Changelog-Version (je Account, alle Geräte). */
export const onboardingSchema = z.object({
    completedTours: z.array(z.string()),
    /** Version des zuletzt gelesenen Changelog-Eintrags (z. B. "1.1.0"), null = noch nie geöffnet. */
    lastSeenChangelog: z.string().nullable(),
});

/** PATCH /me/onboarding – `completedTours` werden hinzugefügt (nicht ersetzt), `resetTours` leert die Liste. */
export const updateOnboardingSchema = z.object({
    completedTours: z.array(z.string().min(1).max(64)).max(50).optional(),
    lastSeenChangelog: z.string().min(1).max(32).optional(),
    resetTours: z.boolean().optional(),
});

export const updateProfileResponseSchema = z.object({
    user: userProfileSchema,
    /** Neues Token (der Username steckt im Token). */
    token: z.string(),
    /** Grimoire-DBs, die nicht aktualisiert werden konnten (leer = alles ok). */
    failedGrimoires: z.array(z.string()),
});

export const characterDataSchema = z.record(z.string(), z.object({
    campaignName: z.string(),
    characterName: z.string(),
    characterImage: z.string().nullable().describe('Signierte Bild-URL oder null (dann Benutzerbild verwenden)'),
    diceColor: z.string().nullable().optional().describe('Selbst gewählte Würfelfarbe (#rrggbb) in dieser Kampagne, null = automatisch'),
}));

const bytesSchema = z.number().int().min(0);
const storageKindSchema = z.object({ bytes: bytesSchema, count: z.number().int() });
const storageKindsSchema = z.object(Object.fromEntries(STORAGE_KINDS.map(kind => [kind, storageKindSchema])) as Record<StorageKind, typeof storageKindSchema>);

/** GET /me/storage – Speicherstatistik eines DMs (Bytes; Dateien = Bilder mit Vorschau und Sounds). */
export const storageStatsSchema = z.object({
    bytes: bytesSchema.describe('Alle Dateien der eigenen Kampagnen und Grimoires'),
    byKind: storageKindsSchema,
    databaseBytes: bytesSchema.describe('Datenbanken der eigenen Grimoires (Schätzung)'),
    campaigns: z.array(z.object({
        id: z.string(),
        name: z.string(),
        grimoireName: z.string().nullable(),
        available: z.boolean().describe('false = Grimoire-Datenbank nicht erreichbar, Werte unvollständig'),
        bytes: bytesSchema,
        byKind: storageKindsSchema,
        counts: z.object({ players: z.number(), maps: z.number(), sounds: z.number(), notes: z.number(), monsters: z.number(), quests: z.number(), sessions: z.number() }),
        maps: z.array(z.object({ id: z.string(), name: z.string(), bytes: bytesSchema })),
    })),
    grimoires: z.array(z.object({
        id: z.string(), name: z.string(), available: z.boolean(), bytes: bytesSchema, byKind: storageKindsSchema, databaseBytes: bytesSchema.nullable(),
    })),
    largest: z.array(z.object({
        kind: z.enum(STORAGE_KINDS), id: z.string(), name: z.string(), bytes: bytesSchema, campaignId: z.string().nullable(), grimoireId: z.string().nullable(),
    })),
});
export type StorageStats = z.output<typeof storageStatsSchema>;

export const campaignPlayerSchema = z.object({
    username: z.string(),
    role: z.string().optional(),
    avatar: z.string().nullable().optional(),
    characterName: z.string().nullable().optional().describe('Charaktername in dieser Kampagne'),
    characterImage: z.string().nullable().optional().describe('Signierte Bild-URL des Charakterbilds dieser Kampagne'),
    design: z.enum(CAMPAIGN_DESIGNS).optional().describe('Design der Kampagnenseiten, das dieser Spieler gewählt hat'),
    diceColor: z.string().nullable().optional().describe('Selbst gewählte Würfelfarbe (#rrggbb), null = automatisch aus dem Username'),
});

/** PUT /campaigns/:id/design – eigenes Design in dieser Kampagne. */
export const campaignDesignSchema = z.object({ design: z.enum(CAMPAIGN_DESIGNS) });

/** PUT /campaigns/:id/dice-color – eigene Würfelfarbe in dieser Kampagne (`null` = automatisch). */
export const campaignDiceColorSchema = z.object({ diceColor: z.string().regex(DICE_COLOR_PATTERN, 'Expected a color like #a1b2c3.').nullable() });

export const campaignSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    creatorUsername: z.string(),
    /** DM der Kampagne (aktuell = creatorUsername). Für DM-Prüfungen `isCampaignDm()` nutzen. */
    dmUsername: z.string(),
    image: z.string().nullable(),
    grimoireId: z.string().nullable(),
    invitedUsernames: z.array(campaignPlayerSchema),
    inventorySettings: z.record(z.string(), z.unknown()).optional(),
    userPermissions: z.record(z.string(), playerPermissionsSchema).optional(),
    calendarSettings: z.record(z.string(), z.unknown()).nullable().optional(),
    weatherSettings: z.record(z.string(), z.unknown()).optional(),
    tracking: z.record(z.string(), z.unknown()).nullable().optional(),
    /** Spielvorlage der Kampagne (feste Version). */
    templateId: z.string().nullable().optional(),
    templateVersion: z.number().nullable().optional(),
    /** Sichtbarkeit der Reiter für Spieler (der DM sieht immer alle). */
    tabSettings: tabSettingsSchema.optional(),
}).loose();

export const categoryResponseSchema = z.object({ id: z.string(), name: z.string(), order: z.number() });
export const rarityResponseSchema = z.object({ id: z.string(), name: z.string(), color: z.string().nullable(), order: z.number() });

export const recipeResponseSchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string(),
    secretDescription: z.string().nullable().describe('Nur für Grimoire-Ersteller/DM, sonst null'),
    rarityId: z.string().nullable(),
    image: z.string().nullable().describe('Signierte Bild-URL oder null'),
    value: z.string().nullable(),
    aliases: z.string().nullable(),
    isFood: z.union([z.boolean(), z.number()]),
    isBackpack: z.union([z.boolean(), z.number()]),
    metadata: z.unknown(),
    categoryIds: z.array(z.string()),
    components: z.array(z.object({ recipeId: z.string(), quantity: z.union([z.string(), z.number()]) })),
    permissionLevel: permissionLevelSchema,
}).loose();

export const grimoireSummarySchema = z.object({
    id: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    creatorUsername: z.string(),
    color: z.string().nullish(),
    symbol: z.string().nullish(),
});

export const grimoireSchema = grimoireSummarySchema.extend({
    /** Nur für den Ersteller. */
    connectionString: z.string().optional(),
    categories: z.array(categoryResponseSchema),
    rarities: z.array(rarityResponseSchema),
    recipes: z.array(recipeResponseSchema),
});

export const damageTypeSchema = z.object({ id: z.number(), name: z.string(), category: z.string() });

export const monsterResponseSchema = z.object({
    id: z.string(),
    campaignId: z.string(),
    name: z.string(),
    image: z.string().nullable(),
    behavior: z.enum(MONSTER_BEHAVIORS).nullable(),
    hitPoints: z.number().nullable(),
    description: z.string().nullable(),
    resistances: z.array(z.unknown()),
    immunities: z.array(z.unknown()),
    vulnerabilities: z.array(z.unknown()),
    location: z.string().nullable(),
    isNPC: z.boolean(),
    creatorId: z.string(),
    creatorUsername: z.string(),
    creatorName: z.string().describe('Anzeigename: Charaktername in dieser Kampagne, sonst Username'),
    refs: z.record(z.string(), z.lazy(() => resolvedRefSchema)).optional()
        .describe('Verweise im Markdown (`#ref/<typ>/<id>`), Schlüssel `<typ>:<id>`, für den Betrachter aufgelöst'),
}).loose();

export const noteResponseSchema = z.object({
    id: z.string(),
    campaignId: z.string(),
    title: z.string(),
    content: z.string().nullable(),
    image: z.string().nullable(),
    location: z.string().nullable(),
    tags: z.array(z.string()),
    creatorId: z.string(),
    creatorUsername: z.string(),
    creatorName: z.string().describe('Anzeigename: Charaktername in dieser Kampagne, sonst Username'),
    hidden: z.boolean().describe('Verborgen: nur der DM sieht die Notiz (Spieler bekommen sie nie)'),
    refs: z.record(z.string(), z.lazy(() => resolvedRefSchema)).optional()
        .describe('Verweise im Markdown (`#ref/<typ>/<id>`), Schlüssel `<typ>:<id>`, für den Betrachter aufgelöst'),
}).loose();

export const questResponseSchema = z.object({
    id: z.string(),
    questBoardId: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    type: z.enum(QUEST_TYPES).nullable(),
    reward: z.string().nullable(),
    status: z.enum(QUEST_STATUSES).nullable(),
    /** Wer die Quest angenommen hat (Charakter, sonst Username/Benutzerbild); null bei offen/abgelehnt. */
    acceptedBy: z.object({ username: z.string(), name: z.string(), image: z.string().nullable() }).nullable().optional(),
    /** Für Spieler verborgen (Spieler bekommen verborgene Aufträge nie). */
    hidden: z.boolean(),
});

export const questBoardResponseSchema = z.object({
    id: z.string(),
    campaignId: z.string(),
    cityName: z.string(),
    /** Für Spieler verborgen (Spieler bekommen verborgene Bretter nie). */
    hidden: z.boolean(),
    quests: z.array(questResponseSchema),
});

/** Aufgelöster Verweis (siehe `refs.ts`). */
export const resolvedRefSchema = z.object({
    type: z.enum(REF_TYPES),
    id: z.string(),
    name: z.string(),
    exists: z.boolean().describe('Eintrag existiert noch'),
    access: z.boolean().describe('Betrachter darf den Eintrag sehen (sonst nur Text)'),
    image: z.string().nullable().optional().describe('Nur Spieler: Charakter- bzw. Benutzerbild'),
});

export const logPartSchema = z.union([
    z.object({ kind: z.literal('text'), text: z.string() }),
    z.object({ kind: z.literal('ref'), ref: resolvedRefSchema }),
]);

export const sessionLogSchema = z.object({
    id: z.string(),
    sessionId: z.string().nullable(),
    campaignId: z.string(),
    creatorId: z.string(),
    time: z.string(),
    logLevel: z.string(),
    message: z.string().nullable(),
    creator: z.object({ name: z.string(), image: z.string().nullable() }).nullable().optional()
        .describe('Charaktername/-bild, sonst Username/Benutzerbild'),
    parts: z.array(logPartSchema).optional()
        .describe('`message` in Teilen: Text und Verweise (Spieler, Rezepte, Monster, Notizen, Quests), für den Betrachter aufgelöst'),
});

export const sessionResponseSchema = z.object({
    id: z.string(),
    campaignId: z.string(),
    name: z.string().nullable(),
    date: z.string(),
    number: z.number().nullable(),
});

export const sessionNoteResponseSchema = z.object({
    id: z.string(),
    sessionId: z.string(),
    note: z.string().nullable(),
    refs: z.record(z.string(), resolvedRefSchema).optional()
        .describe('Verweise im Markdown (`#ref/<typ>/<id>`), Schlüssel `<typ>:<id>`, für den Betrachter aufgelöst'),
});

export const sessionWithDetailsSchema = sessionResponseSchema.extend({
    logs: z.array(sessionLogSchema),
    note: sessionNoteResponseSchema,
});

export const inventoryItemResponseSchema = z.object({
    id: z.string(),
    campaignId: z.string(),
    userId: z.string(),
    recipeId: z.string().nullable().describe('Verknüpftes Grimoire-Rezept, null = freies Item'),
    name: z.string(),
    description: z.string().nullable(),
    quantity: z.number(),
    value: z.string().nullable(),
    image: z.string().describe('Signierte Bild-URL des Rezepts oder ""'),
    inventoryName: z.string().nullable(),
    slotNumber: z.number(),
    bagId: z.string().nullable().optional().describe('Beutel im Hauptinventar eines Spielers'),
    equipSlot: z.string().nullable().optional().describe('Ausrüstungsplatz (nur Hauptinventar); ausgerüstete Items zählen nicht zur Grenze an Plätzen oder Gewicht'),
    isCustom: z.boolean(),
    isLocked: z.boolean(),
    isTemporary: z.boolean(),
    isCurrentBackpack: z.boolean(),
    isFood: z.boolean(),
    isBackpack: z.boolean(),
    metadata: z.unknown(),
    customMetadata: z.unknown(),
}).loose();

export const moneyResponseSchema = z.object({ id: z.string(), value: z.string().describe('"gold,silver,copper"') }).loose();

export const capacityResponseSchema = z.object({
    capacity: z.number().nullable().describe('null = unbegrenzt (Modus "free")'),
    freeMode: z.boolean(),
    usedSlots: z.number(),
    backpackSlots: z.number().describe('Zusätzliche Plätze des getragenen Rucksacks (`slots` in den Rezept-Metadaten)'),
    backpackWeight: z.number().optional().describe('Zusätzliches Tragegewicht des getragenen Rucksacks (`carryWeight` in den Rezept-Metadaten), in `weight.limit` enthalten'),
    /** Was für diesen Spieler gilt: Plätze oder Tragegewicht (siehe `playerUsesWeight`). */
    mode: z.enum(['slots', 'weight']).optional(),
    /** Nur im Gewichtsmodus: Gesamtgewicht, Limit (null = unbegrenzt), Einheit, Anzahl Items über dem Limit. */
    weight: z.object({ total: z.number(), limit: z.number().nullable(), unit: z.string(), overweight: z.number() }).optional(),
    /** Beutel des Spielers in Reihenfolge, mit Belegung (Plätze bzw. Gewicht, je nach `mode`). */
    bags: z.array(z.object({
        id: z.string(),
        name: z.string().describe('Name des DM, leer = Standardname'),
        ownName: z.string().nullable().describe('Vom Spieler vergebener Name'),
        accepts: z.enum(['all', 'food', 'key', 'categories']),
        categoryIds: z.array(z.string()),
        size: z.number().nullable(),
        count: z.enum(['yes', 'no', 'flat']),
        flat: z.number(),
        overridden: z.boolean().optional(),
        own: z.boolean().optional(),
        used: z.number(),
        counted: z.number(),
        free: z.number().nullable().describe('So viel passt noch hinein, null = unbegrenzt'),
        extent: z.number(),
        equipped: z.number().optional().describe('Ausgerüstete Items im Beutel: zählen nicht, belegen aber je einen Platz (der Beutel hat so viele Plätze mehr)'),
    })).optional(),
});

/** Entfernter Spieler, der noch Items oder Geld hat (`GET /campaigns/:id/inventory/former-players`). */
export const formerPlayerSchema = z.object({
    username: z.string(),
    characterName: z.string().nullable(),
    items: z.number().describe('Anzahl Item-Stapel'),
    money: z.string().describe('"gold,silver,copper"'),
});

export const itemIdResponseSchema = z.object({ itemId: z.string() });
export const moveResultSchema = z.object({
    result: z.enum(['moved', 'merged', 'swapped', 'stacked', 'transferred', 'unchanged']),
    slot: z.number().optional(),
    /** Beutel im Hauptinventar eines Spielers. */
    bagId: z.string().optional(),
});
export const splitResultSchema = z.object({ newItemId: z.string(), slot: z.number(), isTemporary: z.boolean() });

export type RecipeInput = z.output<typeof recipeSchema>;
export type InventoryTarget = z.output<typeof inventoryTargetSchema>;
export type MoveResult = z.output<typeof moveResultSchema>;
export type FormerPlayer = z.output<typeof formerPlayerSchema>;
export type CapacityResponse = z.output<typeof capacityResponseSchema>;
export type UpdateProfileInput = z.input<typeof updateProfileSchema>;
export type UpdateProfileResponse = z.output<typeof updateProfileResponseSchema>;
export type Onboarding = z.output<typeof onboardingSchema>;
export type Recovery = z.output<typeof recoverySchema>;
export type CampaignInvite = z.output<typeof campaignInviteSchema>;
export type InvitePreview = z.output<typeof invitePreviewSchema>;
export type LoginResponse = z.output<typeof loginResponseSchema>;
export type ChangePasswordResponse = z.output<typeof changePasswordResponseSchema>;
export type TemporaryPasswordResponse = z.output<typeof temporaryPasswordResponseSchema>;
export type CampaignRecoveryEntry = z.output<typeof campaignRecoveryListSchema>[number];

// =============================================================================
// Spielvorlagen, Charaktere, Würfe (siehe templates/schema.ts)
// =============================================================================
export * from './templates/schema';

// =============================================================================
// Karten (siehe maps.ts)
// =============================================================================
export * from './mapSchemas';

// =============================================================================
// Kampf (siehe combat.ts)
// =============================================================================
export * from './combatSchemas';

// =============================================================================
// Monstersammlung (siehe creatures.ts)
// =============================================================================
export * from './creatureSchemas';

// =============================================================================
// Dokumente der Spieler (siehe documents.ts)
// =============================================================================
export * from './documentSchemas';

// =============================================================================
// Live-Updates (siehe live.ts)
// =============================================================================
export * from './liveSchemas';
