import { z } from 'zod';
import {
    ADVANCEMENT_STEP_TYPES, BLOCK_SIZES, BLOCK_TYPES, BODY_SIZES, LAYOUT_SPLITS, FEATURE_EFFECTS, ITEM_SPELL_USES, MOVEMENT_MODES, INVENTORY_MODES, LIST_FIELD_TYPES, LIST_TYPES, MODIFIER_OPS, MODIFIER_PROFICIENCY, PROGRESSION_MODES, TEMPLATE_FORMAT, TEMPLATE_ICON_MAX, VALUE_TYPES,
} from './types';

/**
 * zod-Schema einer Spielvorlage (Struktur). Inhaltliche Prüfung (Formeln, Verweise, Zirkel) macht
 * `validateTemplate()` in engine.ts. Unbekannte Felder bleiben erhalten (`loose`), damit neuere
 * Vorlagen beim Import nicht scheitern.
 */

const key = z.string().trim().min(1).max(64);
const label = z.union([z.string().max(300), z.record(z.string(), z.string().max(300))]);
const formula = z.string().max(2000);
/** Beschreibungen (Kataloge, Merkmale): länger als ein Label. */
const longLabel = z.union([z.string().max(8000), z.record(z.string(), z.string().max(8000))]);
/** Symbol (`lucide:…`, `emblem:…`, Data-URI eines kleinen Bildes). */
const icon = z.string().max(TEMPLATE_ICON_MAX);

const layoutColumnsSchema = z.array(z.array(z.object({
    block: z.enum(BLOCK_TYPES),
    title: label.optional(),
    icon: icon.optional(),
    source: z.union([z.string().max(64), z.array(z.string().max(64)).max(100)]).optional(),
    show: z.enum(['value', 'mod']).optional(),
    columns: z.number().int().min(1).max(4).optional(),
    events: z.array(z.string().max(64)).max(10).optional(),
    style: z.enum(['tiles', 'rows']).optional(),
    variant: z.string().max(32).optional(),
    size: z.enum(BLOCK_SIZES).optional(),
    dmOnly: z.boolean().optional(),
}).loose()).max(50)).min(1).max(3);
const choiceOption = z.union([z.string().max(100), z.number(), z.object({ key: z.string().max(100), label: label.optional(), icon: icon.optional() }).loose()]);

export const modifierSchema = z.object({
    target: z.string().min(1).max(130),
    op: z.enum(MODIFIER_OPS),
    value: z.string().max(500),
    when: z.enum(['equipped', 'always', 'carried']).optional(),
    proficiency: z.enum(MODIFIER_PROFICIENCY).optional(),
}).loose();

export const listFieldSchema = z.object({
    key,
    label: label.optional(),
    type: z.enum(LIST_FIELD_TYPES),
    min: z.number().optional(),
    max: z.number().optional(),
    options: z.array(choiceOption).max(200).optional(),
    labels: z.array(label).max(200).optional(),
    fixed: z.boolean().optional(),
    display: z.enum(['dots', 'default']).optional(),
    default: z.union([z.number(), z.string(), z.boolean(), z.null()]).optional(),
}).loose();

const listEntrySchema = z.object({
    key,
    label: label.optional(),
    left: label.optional(),
    right: label.optional(),
    default: z.number().optional(),
    modifiers: z.array(modifierSchema).max(50).optional(),
}).loose();

/** Kosten im Zug: Schlüssel aus `combat.actions`. */
const turnKeys = z.array(z.string().max(64)).max(8);

type CatalogEntryInput = Record<string, unknown>;
/** Katalog-Eintrag; feste Optionen einer Auswahl sind wieder Einträge (rekursiv). */
const catalogEntrySchema: z.ZodType<CatalogEntryInput> = z.lazy(() => z.object({
    key,
    label,
    description: longLabel.optional(),
    icon: icon.optional(),
    parent: z.string().max(64).optional(),
    category: z.string().max(64).optional(),
    requires: formula.optional(),
    repeatable: z.boolean().optional(),
    effect: z.enum(FEATURE_EFFECTS).optional(),
    turn: turnKeys.optional(),
    modifiers: z.array(modifierSchema).max(50).optional(),
    features: z.array(z.object({
        key,
        label,
        description: longLabel.optional(),
        if: formula.optional(),
        modifiers: z.array(modifierSchema).max(30).optional(),
        effect: z.enum(FEATURE_EFFECTS).optional(),
        turn: turnKeys.optional(),
        extraTurn: turnKeys.optional(),
        choose: z.object({
            label: label.optional(),
            catalog: z.string().max(64).optional(),
            categories: z.array(z.string().max(64)).max(20).optional(),
            options: z.array(catalogEntrySchema).max(100).optional(),
            count: formula.optional(),
            maxPer: z.number().int().min(1).max(20).optional(),
            optional: z.boolean().optional(),
        }).loose().optional(),
        grant: z.object({ catalog: z.string().max(64), entries: z.array(z.string().max(64)).max(20) }).loose().optional(),
    }).loose()).max(80).optional(),
    items: z.array(z.object({ name: z.string().trim().min(1).max(200), quantity: z.number().int().min(1).max(999).optional() }).loose()).max(60).optional(),
    sizes: z.array(z.enum(BODY_SIZES)).max(6).optional(),
}).loose());

export const gameTemplateSchema = z.object({
    format: z.literal(TEMPLATE_FORMAT),
    formatVersion: z.number().int().min(1),
    meta: z.object({
        name: label,
        description: label.optional(),
        system: z.string().max(100).optional(),
        locale: z.string().max(10).optional(),
        license: z.string().max(2000).optional(),
    }).loose(),
    values: z.array(z.object({
        key,
        label,
        short: z.string().max(20).optional(),
        group: z.string().max(100).optional(),
        kind: z.enum(['input', 'derived']),
        type: z.enum(VALUE_TYPES).optional(),
        formula: formula.optional(),
        min: z.number().optional(),
        max: z.number().optional(),
        default: z.union([z.number(), z.string(), z.boolean(), z.null()]).optional(),
        options: z.array(choiceOption).max(200).optional(),
        editableBy: z.enum(['player', 'dm']).optional(),
        check: z.string().max(64).optional(),
        checkBonus: formula.optional(),
        hidden: z.boolean().optional(),
    }).loose()).max(500),
    catalogs: z.array(z.object({
        key,
        label,
        disabled: z.boolean().optional(),
        parent: z.string().max(64).optional(),
        allowCustom: z.boolean().optional(),
        featureList: z.string().max(64).optional(),
        pool: z.boolean().optional(),
        categories: z.array(z.object({ key, label }).loose()).max(30).optional(),
        entries: z.array(catalogEntrySchema).max(300),
    }).loose()).max(30).optional(),
    functions: z.array(z.object({ key, params: z.array(z.string().max(64)).max(10), formula }).loose()).max(100).optional(),
    tables: z.array(z.object({ key, label: label.optional(), rows: z.record(z.string(), z.union([z.number(), z.string().max(200)])) }).loose()).max(100).optional(),
    checks: z.array(z.object({
        key,
        label,
        dice: z.string().max(500),
        total: formula.optional(),
        target: z.boolean().optional(),
        outcomes: z.array(z.object({ if: formula.optional(), label, tone: z.enum(['great', 'good', 'bad', 'neutral']).optional() }).loose()).max(20).optional(),
        variants: z.array(z.object({ key, label, dice: z.string().max(500) }).loose()).max(10).optional(),
    }).loose()).max(50).optional(),
    lists: z.array(z.object({
        key,
        label,
        type: z.enum(LIST_TYPES),
        check: z.string().max(64).optional(),
        fields: z.array(listFieldSchema).max(30).optional(),
        entryFormula: formula.optional(),
        entries: z.array(listEntrySchema).max(500).optional(),
        columns: z.array(listFieldSchema).max(20).optional(),
        sum: z.number().optional(),
        checkmarks: z.boolean().optional(),
        highlightFrom: z.number().optional(),
        allowCustom: z.boolean().optional(),
        editableBy: z.enum(['player', 'dm']).optional(),
        spellAccess: z.object({ field: z.string().min(1).max(64), list: z.string().min(1).max(64) }).loose().optional(),
    }).loose()).max(100).optional(),
    resources: z.array(z.object({
        key,
        label,
        type: z.enum(['bar', 'counter', 'pool']),
        max: formula,
        temp: z.boolean().optional(),
        dice: z.string().max(500).optional(),
        markers: z.array(z.object({ at: formula, label }).loose()).max(10).optional(),
        on: z.record(z.string(), formula).optional(),
    }).loose()).max(100).optional(),
    events: z.array(z.object({ key, label }).loose()).max(20).optional(),
    slots: z.array(z.object({ key, label, count: z.number().int().min(1).max(20).optional(), categories: z.array(z.string().trim().min(1).max(100)).max(100).optional() }).loose()).max(50).optional(),
    itemFields: z.array(listFieldSchema).max(30).optional(),
    ammo: z.object({ label, defaultSlots: z.number().int().min(0).max(20).optional() }).loose().nullish(),
    body: z.object({
        sizeCatalog: z.string().max(64).nullish(),
        movement: z.array(z.object({ mode: z.enum(MOVEMENT_MODES), value: z.string().max(64) }).loose()).max(MOVEMENT_MODES.length).optional(),
        sight: z.object({ value: z.string().max(64), unit: z.enum(['m', 'ft']).optional() }).loose().nullish(),
        darkvision: z.object({ value: z.string().max(64), unit: z.enum(['m', 'ft']).optional() }).loose().nullish(),
    }).loose().nullish(),
    combat: z.object({
        speed: z.object({ value: z.string().max(64), unit: z.enum(['m', 'ft']).optional() }).loose().nullish(),
        actions: z.array(z.object({ key, label, icon: z.string().max(TEMPLATE_ICON_MAX).optional(), anytime: z.boolean().optional(),
            options: z.array(z.object({
                key, label, description: longLabel.optional(),
                rolls: z.array(z.string().max(140)).max(8).optional(),
                attacks: z.object({ match: z.array(z.string().max(40)).max(10).optional(), exclude: z.array(z.string().max(40)).max(10).optional() }).loose().optional(),
                strikes: z.array(z.object({
                    if: formula.optional(), label: label.optional(), check: z.string().max(64).optional(), bonus: formula.optional(),
                    damage: z.string().max(200).optional(), damageType: z.string().max(40).optional(),
                }).loose()).max(10).optional(),
            }).loose()).max(40).optional() }).loose()).max(8).optional(),
        attacks: z.string().max(64).optional(),
        spells: z.object({
            time: z.string().max(64), prepared: z.string().max(64).optional(), level: z.string().max(64).optional(),
            attackField: z.string().max(64).optional(), attackValue: z.string().max(64).optional(), attackCheck: z.string().max(64).optional(),
            saveField: z.string().max(64).optional(), saveValue: z.string().max(64).optional(),
            effectField: z.string().max(64).optional(), effectTypeField: z.string().max(64).optional(), scaleField: z.string().max(64).optional(),
            rangeField: z.string().max(64).optional(), noteFields: z.array(z.string().max(64)).max(8).optional(),
            freeScale: formula.optional(), slots: z.array(z.object({ resource: z.string().max(64), level: formula }).loose()).max(30).optional(),
        }).loose().nullish(),
    }).loose().nullish(),
    inventory: z.object({ mode: z.enum(INVENTORY_MODES), weightField: z.string().max(64).optional(), unit: z.string().max(20).optional() }).loose().nullish(),
    progression: z.array(z.object({
        key,
        label,
        mode: z.enum(PROGRESSION_MODES),
        value: z.string().max(64).optional(),
        level: z.string().max(64).optional(),
        table: z.string().max(64).optional(),
        lists: z.array(z.string().max(64)).max(20).optional(),
        dice: z.string().max(200).optional(),
        success: formula.optional(),
        gain: formula.optional(),
        field: z.string().max(64).optional(),
    }).loose()).max(10).optional(),
    advancement: z.array(z.object({
        track: z.string().max(64),
        when: z.string().max(500),
        type: z.enum(ADVANCEMENT_STEP_TYPES),
        label: label.optional(),
        target: z.string().max(64).optional(),
        dice: z.string().max(500).optional(),
        add: formula.optional(),
        min: z.number().optional(),
        targets: z.array(z.string().max(64)).max(50).optional(),
        amount: z.number().optional(),
        maxPer: z.number().optional(),
        cap: z.number().optional(),
        orList: z.string().max(64).optional(),
        orCatalog: z.string().max(64).optional(),
        orCategories: z.array(z.string().max(64)).max(20).optional(),
        list: z.string().max(64).optional(),
        field: z.string().max(64).optional(),
        value: z.union([z.number(), z.string()]).optional(),
        count: z.number().int().optional(),
        formula: formula.optional(),
    }).loose()).max(200).optional(),
    spells: z.object({
        fields: z.array(listFieldSchema).max(30),
        entries: z.array(z.object({ key, label }).loose()).max(5000),
    }).loose().nullish(),
    layout: z.object({
        columns: layoutColumnsSchema.optional(),
        bands: z.array(z.object({ split: z.enum(LAYOUT_SPLITS), columns: layoutColumnsSchema }).loose()).max(30).optional(),
    }).loose().nullish(),
}).loose();

export const itemTemplateDataSchema = z.object({
    slot: z.string().max(64).nullish(),
    occupies: z.array(z.string().max(64)).max(10).optional(),
    equipSlots: z.array(z.string().max(64)).max(50).optional(),
    categories: z.array(z.string().max(100)).max(50).optional(),
    modifiers: z.array(modifierSchema).max(50).optional(),
    actions: z.array(z.object({
        label,
        check: z.string().max(64),
        bonus: formula.optional(),
        damage: z.string().max(500).optional(),
        damageType: z.string().max(100).optional(),
        turn: z.string().max(64).optional(),
        requiresFree: z.array(z.string().max(64)).max(10).optional(),
    }).loose()).max(10).optional(),
    fields: z.record(z.string(), z.unknown()).optional(),
    charges: z.object({
        max: formula,
        recharge: z.array(z.object({ event: z.string().min(1).max(64), amount: z.string().min(1).max(100) })).max(5).optional(),
    }).loose().optional(),
    spells: z.array(z.object({
        spell: z.string().min(1).max(64),
        use: z.enum(ITEM_SPELL_USES),
        cost: z.number().int().min(0).max(100).optional(),
        level: z.number().int().min(0).max(30).nullish(),
        upcast: z.boolean().optional(),
        dc: z.number().int().min(0).max(100).nullish(),
        attack: z.number().int().min(-50).max(100).nullish(),
    }).loose()).max(20).optional(),
    proficient: formula.optional(),
    unproficientNote: z.string().max(500).optional(),
}).loose();

export const campaignTemplateSettingsSchema = z.object({
    requireApproval: z.boolean().optional(),
    hpMode: z.enum(['choice', 'average', 'roll']).optional(),
});

// ============================================================================= Requests

/** POST /templates – neue Vorlage (leer, als Kopie oder aus importiertem JSON). */
export const createTemplateSchema = z.object({
    name: z.string().trim().min(1).max(200),
    /** Kopie einer bestehenden Vorlage (neueste veröffentlichte Version). */
    copyFrom: z.string().max(64).optional(),
    /** Importiertes JSON (ersetzt copyFrom). */
    template: z.unknown().optional(),
});

/** PUT /templates/:id/draft – Entwurf speichern (Struktur wird geprüft, Inhalt erst beim Veröffentlichen). */
export const saveTemplateDraftSchema = z.object({ template: z.unknown() });

/** PATCH /campaigns/:id/template – Vorlage/Version der Kampagne und Einstellungen (nur DM). */
export const updateCampaignTemplateSchema = z.object({
    templateId: z.string().max(64).optional(),
    version: z.number().int().positive().optional(),
    settings: campaignTemplateSettingsSchema.optional(),
});

/** PUT /campaigns/:id/characters/:username */
export const saveCharacterSchema = z.object({
    data: z.record(z.string(), z.unknown()),
    /** `updatedAt` des Stands, auf dem die Änderung beruht. Weicht der gespeicherte ab → 409 mit dem aktuellen Charakter. Fehlt = ohne Prüfung. */
    baseUpdatedAt: z.number().nullable().optional(),
});

/** POST /campaigns/:id/characters/:username/start-items – Startausrüstung eines gewählten Katalog-Eintrags (`<katalog>:<eintrag>`). */
export const startItemsSchema = z.object({ id: z.string().regex(/^[a-z][a-z0-9_]{0,63}:[A-Za-z0-9_-]{1,64}$/) });

export const rollSourceSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('value'), key: z.string().max(64) }),
    z.object({ type: z.literal('entry'), list: z.string().max(64), entry: z.string().max(64), side: z.enum(['left', 'right']).optional() }),
    z.object({ type: z.literal('action'), itemId: z.string().max(255), index: z.number().int().min(0).max(20), part: z.enum(['attack', 'damage']) }),
    /** Zauber: `level` = Grad, mit dem er gewirkt wird (Standard: eigener Grad). */
    /** `itemId`: Zauber eines ausgerüsteten Items (Werte laut Item, z. B. fester SG). */
    z.object({ type: z.literal('spell'), spell: z.string().min(1).max(64), part: z.enum(['attack', 'effect']), level: z.number().int().min(0).max(30).optional(), cast: z.boolean().optional(), itemId: z.string().max(255).optional() }),
    z.object({ type: z.literal('dice'), dice: z.string().min(1).max(200), label: z.string().max(100).optional() }),
    /** Wurf eines eigenen Merkmals (`CharacterData.customFeatures`): `index` = Nummer des Wurfs. */
    z.object({ type: z.literal('custom'), id: z.string().max(40), index: z.number().int().min(0).max(10) }),
    /** Angriff eines Eintrags „Kann jeder“ (`combat.actions[].options[].strikes`, z. B. waffenloser Schlag). */
    z.object({ type: z.literal('option'), action: z.string().max(64), option: z.string().max(64), part: z.enum(['attack', 'damage']) }),
]);

/** POST /campaigns/:id/characters/:username/cast – Zauber wirken. `slot` = Ressource des Zauberplatzes, null = ohne Platz. */
export const castSpellSchema = z.object({
    spell: z.string().min(1).max(64),
    slot: z.string().min(1).max(64).nullish(),
    /** Zauber eines ausgerüsteten Items: Kosten laut Item (Ladungen, frei oder `slot`). */
    itemId: z.string().max(255).optional(),
    /** Grad beim Wirken mit Ladungen (höher nur, wenn das Item es erlaubt). */
    level: z.number().int().min(0).max(30).optional(),
});

/** PUT /campaigns/:id/characters/:username/items/:itemId/charges – Ladungen von Hand setzen. */
export const itemChargesSchema = z.object({ current: z.number().int().min(0).max(1000) });

/** POST /campaigns/:id/rolls – Server würfelt. `username` = für wessen Charakter (DM darf jeden). */
export const rollRequestSchema = z.object({
    source: rollSourceSchema,
    username: z.string().max(255).optional(),
    variant: z.string().max(64).nullish(),
    target: z.number().nullish(),
    /** Verdeckt: nur der Würfelnde und der DM sehen den Wurf, kein Protokolleintrag. */
    hidden: z.boolean().optional(),
    /** „?“-Wurf: alle sehen die Würfel rollen, das Ergebnis bekommt nur der DM (auch nicht der Würfelnde). Kein Protokolleintrag. */
    secret: z.boolean().optional(),
});

/** POST /campaigns/:id/characters/:username/events – Ereignis (Rast) anwenden. */
export const characterEventSchema = z.object({ event: z.string().min(1).max(64) });

/** POST /campaigns/:id/progression/award – DM vergibt Punkte (xp/thresholds) oder Meilensteine. */
export const progressionAwardSchema = z.object({
    track: z.string().min(1).max(64),
    usernames: z.array(z.string().max(255)).min(1).max(50),
    amount: z.number().int().min(-1_000_000).max(1_000_000).optional(),
    reason: z.string().max(300).optional(),
});

/** POST /campaigns/:id/characters/:username/advance – Aufstieg mit Auswahlen je Schritt (Index). */
export const advanceSchema = z.object({
    track: z.string().min(1).max(64),
    choices: z.record(z.string(), z.record(z.string(), z.unknown())).default({}),
});

/** POST /campaigns/:id/characters/:username/approve – DM gibt Aufstiege frei (oder lehnt ab). */
export const approveAdvanceSchema = z.object({ track: z.string().min(1).max(64), approve: z.boolean().default(true) });

/** POST /campaigns/:id/progression/phase – Prüfphase starten (DM). */
export const startPhaseSchema = z.object({ track: z.string().min(1).max(64) });

/** POST /campaigns/:id/progression/phase/confirm – Ergebnisse übernehmen oder verwerfen (DM). */
export const confirmPhaseSchema = z.object({ apply: z.boolean().default(true) });

/** PUT Systemwerte eines Items (Grimoire bzw. Kampagnen-Ausnahme). */
export const saveItemTemplateDataSchema = z.object({ data: itemTemplateDataSchema });

/** POST /campaigns/:id/inventory/items/:itemId/equip */
export const equipItemSchema = z.object({ slot: z.string().max(64).nullable() });

// ============================================================================= Antworten

export const templateSummarySchema = z.object({
    id: z.string(),
    name: z.string(),
    builtin: z.boolean(),
    creatorUsername: z.string().nullable(),
    system: z.string().nullable(),
    latestVersion: z.number().nullable(),
    hasDraft: z.boolean(),
    updatedAt: z.number(),
    /** Anzahl eigener Kampagnen, die die Vorlage nutzen. */
    usedBy: z.number().optional(),
});

export const templateDetailSchema = templateSummarySchema.extend({
    draft: z.unknown().nullable().describe('Entwurf (nur Ersteller), sonst null'),
    versions: z.array(z.object({ version: z.number(), publishedAt: z.number() })),
    /** Neueste veröffentlichte Version (JSON). */
    published: z.unknown().nullable(),
    editable: z.boolean(),
});

export const templateIssueSchema = z.object({ level: z.enum(['error', 'warning']), path: z.string(), message: z.string() });

export const templateVersionSchema = z.object({ templateId: z.string(), version: z.number(), template: z.unknown() });

export const campaignTemplateSchema = z.object({
    templateId: z.string(),
    version: z.number(),
    name: z.string(),
    latestVersion: z.number().nullable(),
    template: z.unknown(),
    settings: campaignTemplateSettingsSchema,
});

export const equippedItemSchema = z.object({
    id: z.string(),
    name: z.string(),
    recipeId: z.string().nullable(),
    slot: z.string(),
    data: itemTemplateDataSchema,
    /** Verbrauchte Ladungen (nur bei Items mit `data.charges`). */
    chargesUsed: z.number().optional(),
});

export const characterResponseSchema = z.object({
    username: z.string(),
    userId: z.string(),
    characterName: z.string().nullable(),
    templateVersion: z.number(),
    data: z.record(z.string(), z.unknown()),
    equipped: z.array(equippedItemSchema),
    updatedAt: z.number().nullable(),
    /** Letzter Aufstieg, der sich rückgängig machen lässt (Schnappschuss davor). `changedSince` = Bogen seitdem geändert. */
    lastAdvance: z.object({
        id: z.string(),
        track: z.string(),
        trackLabel: z.string(),
        fromLevel: z.number(),
        toLevel: z.number(),
        at: z.number(),
        by: z.string().nullable(),
        changedSince: z.boolean(),
    }).nullable().optional(),
});

export const rollResponseSchema = z.object({
    id: z.string(),
    username: z.string(),
    characterName: z.string().nullable(),
    label: z.string(),
    dice: z.string(),
    /** null = „?“-Wurf, Ergebnis nur für den DM. */
    total: z.number().nullable(),
    outcome: z.object({ label: z.string(), tone: z.string() }).nullable(),
    detail: z.unknown(),
    hidden: z.boolean(),
    /** „?“-Wurf. Für alle außer dem DM ohne `total`, `outcome`, `detail`; `faces` nur mit der Würfelart (`value` 0). */
    secret: z.boolean(),
    createdAt: z.number(),
    /** Laufende Nummer in der Kampagne (Reihenfolge der Würfel-Warteschlange). */
    seq: z.number(),
    /** Startwert für die Würfel-Animation (alle Clients zeigen damit denselben Wurf); null bei alten Würfen. */
    seed: z.number().nullable(),
    /** Einzelwürfel für die Anzeige (Seiten, Augenzahl, weggelassen). */
    faces: z.array(z.object({ sides: z.number(), value: z.number(), dropped: z.boolean() })),
    /** Charakterbild (signierte URL), sonst Benutzerbild. */
    image: z.string().nullable().optional(),
});

/** Höchstlänge einer hochgeladenen Würfel-Aufzeichnung (Zeichen). */
export const MAX_ROLL_ANIMATION_LENGTH = 600_000;

/** PUT /campaigns/:id/rolls/:rollId/animation – Aufzeichnung der 3D-Würfel (nur der Würfelnde, einmalig). */
export const rollAnimationSchema = z.object({ recording: z.string().min(2).max(MAX_ROLL_ANIMATION_LENGTH) });
/** GET …/animation: `null`, solange der Würfelnde nichts hochgeladen hat. */
export const rollAnimationResponseSchema = z.object({ recording: z.string().nullable() });

/** GET /campaigns/:id/rolls/feed – neue Würfe seit `after` (ohne `after`: nur der aktuelle Stand, keine alten Würfe). */
export const rollFeedQuerySchema = z.object({ after: z.coerce.number().int().min(0).optional() });
export const rollFeedResponseSchema = z.object({
    /** Für die nächste Abfrage als `after` mitschicken. */
    cursor: z.number(),
    rolls: z.array(rollResponseSchema),
    /** Serverzeit in ms (Abgleich mit der Geräteuhr). */
    now: z.number().optional(),
});

export const phaseResultSchema = z.object({
    username: z.string(),
    characterName: z.string().nullable(),
    results: z.array(z.object({
        list: z.string(), entry: z.string(), side: z.enum(['left', 'right']).optional(), label: z.string(),
        from: z.number(), roll: z.number(), success: z.boolean(), to: z.number(),
    })),
});

export const progressionStateSchema = z.object({
    /** Laufende Prüfphase (Spieler sehen nur ihre eigenen Ergebnisse). */
    phase: z.object({ track: z.string(), startedAt: z.number(), characters: z.array(phaseResultSchema) }).nullable(),
});

export const spellSchema = z.object({
    key: z.string(),
    label: z.string(),
    source: z.enum(['template', 'custom']),
    removedFromTemplate: z.boolean(),
    /** Felder der Zauberliste; `incomplete: true` = eigener Zauber ohne Beschreibung. */
    data: z.record(z.string(), z.unknown()),
});

/** Format einer Zauber-Datei (`{ format, formatVersion, name, spells }`). */
export const SPELL_FILE_FORMAT = 'tavern-spells';
/** POST /campaigns/:id/spells, PUT …/spells/:key – eigener Zauber (nur DM). */
export const saveSpellSchema = z.object({ label, data: z.record(z.string(), z.unknown()) });
/** POST /campaigns/:id/spells/import – Zauber im Format der Vorlage (`key`, `label`, Felder); `key` darf fehlen. */
export const importSpellsSchema = z.object({ spells: z.array(z.object({ key: key.optional(), label }).loose()).min(1).max(3000) });
/** POST /campaigns/:id/spells/import-pdf – alle Zauber aus dem PDF-Export eines Charakters von D&D Beyond (Werte ohne Beschreibung). */
export const importSpellsPdfSchema = z.object({ file: z.string().min(1).max(14_000_000) });
export const spellImportResultSchema = z.object({
    created: z.number(),
    /** Aufgefüllte eigene Zauber, denen noch etwas fehlte. */
    updated: z.number(),
    /** Schon vorhanden, unverändert. */
    skipped: z.number(),
    /** Neu oder geändert, aber weiter ohne Beschreibung. */
    incomplete: z.number(),
});
export type SpellImportResult = z.output<typeof spellImportResultSchema>;

export const itemTemplateDataMapSchema = z.record(z.string(), itemTemplateDataSchema).describe('recipeId → Systemwerte');

/** GET /grimoires/:id/template-data?templateId=… */
/** Veraltet (seit Shared 0.84.0 gelten Systemwerte für jede Vorlage): `templateId` wird ignoriert. */
export const templateDataQuerySchema = z.object({ templateId: z.string().min(1).max(64).optional() });

/** GET /campaigns/:id/rolls?limit=… */
export const rollsQuerySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).optional() });

/** POST /campaigns/:id/characters/:username/request – Spieler bittet um Freigabe eines Aufstiegs. */
export const requestAdvanceSchema = z.object({ track: z.string().min(1).max(64) });

/** Letzten Aufstieg rückgängig machen: `id` = `lastAdvance.id` (Schutz gegen doppeltes Rückgängig). */
export const undoAdvanceSchema = z.object({ id: z.string().min(1).max(64) });

// ============================================================================= Charakter-Import

/** Quellen für den Charakter-Import (vorerst nur der PDF-Export von D&D Beyond). */
export const CHARACTER_IMPORT_SOURCES = ['dndbeyond-pdf'] as const;
export type CharacterImportSource = typeof CHARACTER_IMPORT_SOURCES[number];

/**
 * Charakter importieren (nur DM): `file` = Datei als Base64 oder Data-URI. `apply: false` = nur Vorschau,
 * `apply: true` ersetzt Charakter und Aufstiegs-Historie, mit `inventory` auch das Hauptinventar des Spielers.
 */
export const characterImportSchema = z.object({
    source: z.enum(CHARACTER_IMPORT_SOURCES),
    file: z.string().min(1).max(14_000_000),
    apply: z.boolean().default(false),
    /** Längeneinheit im Export (Bewegung): `auto` = erkennen, sonst Fuß oder Meter. */
    units: z.enum(['auto', 'ft', 'm']).default('auto'),
    /** Hauptinventar (inkl. Geld, Ausrüstung, Köcher) ersetzen; `false` = das vorhandene bleibt unverändert. */
    inventory: z.boolean().default(true),
});

/** Hinweis der Vorschau: `code` für die Übersetzung, `params` als Text. */
export const importNoticeSchema = z.object({ code: z.string(), params: z.record(z.string(), z.string()).default({}) });

/** Bereiche des Abgleichs mit der Spielvorlage (Reihenfolge = Anzeige). */
export const IMPORT_CHECK_KEYS = ['class', 'abilities', 'skills', 'background', 'species', 'feats', 'spells', 'languages', 'weapons', 'armor', 'resistances'] as const;
export type ImportCheckKey = typeof IMPORT_CHECK_KEYS[number];

/**
 * Was beim Import nicht sauber ankommt. `missing` = in der Vorlage nicht vorhanden, fehlt danach im Bogen (steht in den Notizen) ·
 * `text` = nur als Text übernommen, ohne Werte und Merkmale · `approx` = dem ähnlichen Eintrag `match` zugeordnet ·
 * `created` = Zauber, der beim Übernehmen als eigener Zauber ohne Beschreibung angelegt wird ·
 * `notInExport` = der Export nennt keinen Wert, es gilt der Standard der Vorlage.
 */
export const importCheckSchema = z.object({
    key: z.enum(IMPORT_CHECK_KEYS),
    total: z.number(),
    /** Vollständig zugeordnet. */
    ok: z.number(),
    issues: z.array(z.object({ name: z.string(), result: z.enum(['missing', 'created', 'text', 'approx', 'notInExport']), match: z.string().optional() })),
});

export const characterImportPreviewSchema = z.object({
    source: z.enum(CHARACTER_IMPORT_SOURCES),
    /** Verwendete Längeneinheit (bei `auto` die erkannte). */
    units: z.enum(['ft', 'm']),
    /** Wird das Hauptinventar ersetzt? */
    inventory: z.boolean(),
    characterName: z.string(),
    /** Abgleich mit der Spielvorlage: was fehlt nach dem Import? */
    checks: z.array(importCheckSchema),
    /** Auswahlen, die der Export nicht beantwortet (danach im Bogen zu treffen). */
    openChoices: z.array(z.object({ label: z.string(), source: z.string(), missing: z.number() })),
    /** Übernommene Grundangaben (Bezeichnung aus der Vorlage, Wert, Original aus der Quelle). */
    fields: z.array(z.object({ key: z.string(), label: z.string(), value: z.string(), original: z.string().optional(), status: z.enum(['ok', 'approx', 'custom', 'missing']) })),
    items: z.array(z.object({ name: z.string(), quantity: z.number(), recipeName: z.string().nullable(), equipped: z.string().nullable() })),
    money: z.string(),
    spells: z.array(z.object({ name: z.string(), matched: z.string().nullable(), prepared: z.boolean() })),
    choices: z.array(z.object({ label: z.string(), value: z.string() })),
    bonuses: z.array(z.object({ label: z.string(), value: z.number() })),
    notices: z.array(importNoticeSchema),
});
export const characterImportResponseSchema = z.object({
    preview: characterImportPreviewSchema,
    character: characterResponseSchema.nullable(),
});

// ============================================================================= Item-Pakete

/** Format der Item-Pakete (`dnd-app-backend/item-packages/*.json` oder hochgeladen). */
export const ITEM_PACKAGE_FORMAT = 'tavern-item-package';
const packageKey = z.string().trim().min(1).max(60).regex(/^[a-z0-9][a-z0-9_-]*$/, 'Only a-z, 0-9, "_" and "-".');

export const itemPackageItemSchema = z.object({
    key: packageKey,
    name: z.string().trim().min(1).max(255),
    aliases: z.string().max(255).nullish(),
    description: z.string().max(50_000).nullish(),
    value: z.union([z.string().max(255), z.number()]).nullish(),
    /** Schlüssel aus `categories` des Pakets. */
    categories: z.array(packageKey).max(20).default([]),
    /** Schlüssel aus `rarities` des Pakets. */
    rarity: packageKey.nullish(),
    isFood: z.boolean().optional(),
    isBackpack: z.boolean().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    /** Systemwerte für `meta.templateId` (Platz, Modifikatoren, Aktionen, Felder wie Gewicht). */
    systemValues: itemTemplateDataSchema.optional(),
}).loose();

export const itemPackageSchema = z.object({
    format: z.literal(ITEM_PACKAGE_FORMAT),
    formatVersion: z.literal(1),
    /** Kennung (mitgelieferte Pakete: Dateiname). Bestimmt zusammen mit `items[].key` die Rezept-IDs. */
    key: packageKey.optional(),
    meta: z.object({
        name: label,
        description: label.optional(),
        system: z.string().max(100).optional(),
        /** Vorlage, zu der die Systemwerte gehören (z. B. `builtin-dnd5e`). */
        templateId: z.string().max(64).optional(),
        locale: z.string().max(10).optional(),
        version: z.number().int().optional(),
        license: z.string().max(2000).optional(),
    }).loose(),
    categories: z.array(z.object({ key: packageKey, name: z.string().trim().min(1).max(255) }).loose()).max(200).default([]),
    rarities: z.array(z.object({ key: packageKey, name: z.string().trim().min(1).max(255), color: z.string().max(255).nullish() }).loose()).max(50).default([]),
    items: z.array(itemPackageItemSchema).min(1).max(2000),
}).loose().superRefine((pkg, ctx) => {
    const categories = new Set(pkg.categories.map(c => c.key));
    const rarities = new Set(pkg.rarities.map(r => r.key));
    const seen = new Set<string>();
    pkg.items.forEach((item, index) => {
        if (seen.has(item.key)) ctx.addIssue({ code: 'custom', path: ['items', index, 'key'], message: `Duplicate item key "${item.key}".` });
        seen.add(item.key);
        for (const category of item.categories) {
            if (!categories.has(category)) ctx.addIssue({ code: 'custom', path: ['items', index, 'categories'], message: `Unknown category "${category}".` });
        }
        if (item.rarity && !rarities.has(item.rarity)) ctx.addIssue({ code: 'custom', path: ['items', index, 'rarity'], message: `Unknown rarity "${item.rarity}".` });
        if (item.systemValues && !pkg.meta.templateId) ctx.addIssue({ code: 'custom', path: ['meta', 'templateId'], message: 'System values need meta.templateId.' });
    });
});

/** GET /item-packages – mitgelieferte Pakete (Kopfdaten und Zählungen). */
export const itemPackageSummarySchema = z.object({
    key: z.string(),
    name: label,
    description: label.optional(),
    system: z.string().optional(),
    templateId: z.string().optional(),
    version: z.number().optional(),
    itemCount: z.number(),
});

/** POST /grimoires/:id/item-packages/import – mitgeliefertes (`packageKey`) oder hochgeladenes Paket (`package`). */
export const importItemPackageSchema = z.object({
    packageKey: z.string().max(60).optional(),
    package: z.unknown().optional(),
    /** Seltenheit des Pakets → vorhandene Seltenheit (ID) des Grimoires; fehlt/null = neu anlegen. */
    rarityMap: z.record(z.string(), z.string().max(255).nullable()).default({}),
    /** Kategorie des Pakets → vorhandene Kategorie (ID) des Grimoires; null = neu anlegen; fehlt = über den Namen zuordnen, sonst anlegen. */
    categoryMap: z.record(z.string(), z.string().max(255).nullable()).default({}),
    /** Nur diese Items (`items[].key`) importieren; fehlt = alle. */
    itemKeys: z.array(z.string().max(60)).max(2000).optional(),
}).refine(v => !!v.packageKey !== (v.package !== undefined), { message: 'Send either packageKey or package.' });

export const itemPackageImportResultSchema = z.object({
    created: z.number(),
    /** Schon vorhanden (gleiche Rezept-ID), nicht verändert. */
    skipped: z.number(),
    /** Per `itemKeys` abgewählt, nicht importiert. */
    excluded: z.number().optional(),
    categoriesCreated: z.number(),
    raritiesCreated: z.number(),
    systemValues: z.number(),
});

export type ItemPackage = z.output<typeof itemPackageSchema>;
export type ItemPackageItem = z.output<typeof itemPackageItemSchema>;
export type ItemPackageSummary = z.output<typeof itemPackageSummarySchema>;
export type ItemPackageImportResult = z.output<typeof itemPackageImportResultSchema>;
