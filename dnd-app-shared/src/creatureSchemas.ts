import { z } from 'zod';
import { CREATURE_LIMITS as L, MAX_CREATURE_HIT_POINTS, normalizeDice } from './creatures';
import { CREATURE_PACKAGE_FORMAT } from './creaturePackages';
import { BODY_SIZES } from './templates/types';

/** Monstersammlung: Requests und Antworten (Regeln: `creatures.ts`). */

const optionalText = (max: number) => z.string().trim().max(max).nullish().transform(v => v || null);
const value = z.number().int().min(-1000).max(1000).nullable();

const creatureFields = {
    name: z.string().trim().min(1).max(L.name),
    /** Name für die Spieler; leer = der echte Name. */
    alias: optionalText(60),
    kind: optionalText(L.kind),
    size: z.enum(BODY_SIZES).nullish().transform(v => v ?? null),
    hitPoints: z.number().int().min(1).max(MAX_CREATURE_HIT_POINTS).nullish().transform(v => v ?? null),
    /** Würfel für die Trefferpunkte; „2W6“ wird zu `2d6`. */
    hitDice: z.string().trim().max(40).nullish().transform(v => v || null)
        .refine(v => v === null || normalizeDice(v) !== null, 'Invalid dice notation.').transform(v => normalizeDice(v)),
    initiativeBonus: z.number().int().min(-1000).max(1000).nullish().transform(v => v ?? null),
    speed: z.object({ distance: z.number().min(0).max(100_000), unit: z.enum(['m', 'ft']) }).nullish().transform(v => v ?? null),
    facts: z.array(z.object({ label: z.string().trim().max(L.factLabel), value: z.string().trim().max(L.factValue) })).max(L.facts).default([]),
    abilities: z.array(z.object({ label: z.string().trim().min(1).max(L.abilityLabel), score: value, mod: value, save: value })).max(L.abilities).default([]),
    sections: z.array(z.object({
        title: z.string().trim().max(L.sectionTitle),
        entries: z.array(z.object({ name: z.string().trim().max(L.entryName), text: z.string().trim().max(L.entryText) })).max(L.entries),
    })).max(L.sections).default([]),
    notes: optionalText(L.notes),
};

/** POST /campaigns/:id/creatures, PUT /campaigns/:id/creatures/:creatureId (ersetzt alles; Bild-URL oder fehlt = Bild bleibt). */
export const creatureSchema = z.object({ ...creatureFields, image: z.string().nullish() });

/** POST /campaigns/:id/creatures/from-monster – Eintrag aus dem Bestiarium der Kampagne übernehmen. */
export const creatureFromMonsterSchema = z.object({ monsterId: z.string().min(1).max(255) });

/** Was beim Bekanntmachen ins Bestiarium übernommen wird; fehlt ein Punkt, gilt der Standard (nur das Bild). */
export const creatureRevealIncludeSchema = z.object({
    image: z.boolean().default(true),
    hitPoints: z.boolean().default(false),
    /** Resistenzen, Immunitäten, Verwundbarkeiten. */
    damage: z.boolean().default(false),
    /** Wertekasten als Text (ohne die Notizen des DM). */
    description: z.boolean().default(false),
});

/** POST /campaigns/:id/creatures/:creatureId/reveal – Name im Bestiarium; ohne Angabe Name für die Spieler, sonst der echte. */
export const creatureRevealSchema = z.object({
    name: z.string().trim().min(1).max(L.name).nullish(),
    include: creatureRevealIncludeSchema.default({ image: true, hitPoints: false, damage: false, description: false }),
});

export const creatureRevealResponseSchema = z.object({ monsterId: z.string(), name: z.string() });

/** Listeneintrag (ohne Wertekasten). */
export const creatureSummarySchema = z.object({
    id: z.string(),
    name: z.string(),
    alias: z.string().nullable(),
    kind: z.string().nullable(),
    size: z.enum(BODY_SIZES).nullable(),
    image: z.string().nullable(),
    hitPoints: z.number().nullable(),
    hitDice: z.string().nullable(),
    initiativeBonus: z.number().nullable(),
});

export const creatureResponseSchema = creatureSummarySchema.extend({
    speed: z.object({ distance: z.number(), unit: z.enum(['m', 'ft']) }).nullable(),
    facts: z.array(z.object({ label: z.string(), value: z.string() })),
    abilities: z.array(z.object({ label: z.string(), score: z.number().nullable(), mod: z.number().nullable(), save: z.number().nullable() })),
    sections: z.array(z.object({ title: z.string(), entries: z.array(z.object({ name: z.string(), text: z.string() })) })),
    notes: z.string().nullable(),
    updatedAt: z.number(),
});

/** Wertekasten ohne Bild und ID (Vorschau aus einem Paket). */
export const creatureValuesSchema = creatureResponseSchema.omit({ id: true, image: true, updatedAt: true });

// ----------------------------------------------------------------------------- Monster-Pakete

const packageKey = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,99}$/);
const packageLabel = z.object({ de: z.string().min(1).max(500), en: z.string().min(1).max(500) });
const challenge = z.string().regex(/^\d{1,2}(\/\d{1,2})?$/);

/** Datei `monster-packages/<key>.json`. */
export const creaturePackageSchema = z.object({
    format: z.literal(CREATURE_PACKAGE_FORMAT),
    formatVersion: z.literal(1),
    key: packageKey,
    meta: z.object({
        name: packageLabel,
        description: packageLabel,
        system: z.string().max(100),
        locale: z.string().max(10),
        version: z.number().int(),
        license: z.string().max(2000),
    }),
    /** Arten (Drache, Tier …) zum Filtern. */
    types: z.record(packageKey, packageLabel),
    creatures: z.array(z.object({
        key: packageKey,
        type: packageKey,
        cr: challenge,
        /** Englischer Name (für die Suche). */
        nameEn: z.string().min(1).max(200),
        creature: z.object(creatureFields),
    })).min(1).max(2000),
}).superRefine((pkg, ctx) => {
    const seen = new Set<string>();
    pkg.creatures.forEach((c, index) => {
        if (seen.has(c.key)) ctx.addIssue({ code: 'custom', path: ['creatures', index, 'key'], message: `Duplicate key "${c.key}".` });
        if (!pkg.types[c.type]) ctx.addIssue({ code: 'custom', path: ['creatures', index, 'type'], message: `Unknown type "${c.type}".` });
        seen.add(c.key);
    });
});

export const creaturePackageSummarySchema = z.object({
    key: z.string(), name: packageLabel, description: packageLabel, system: z.string(), license: z.string(), creatureCount: z.number(),
});

/** Paket mit Liste der Monster, ohne Wertekästen (die kommen einzeln). */
export const creaturePackageContentSchema = creaturePackageSummarySchema.extend({
    types: z.record(z.string(), packageLabel),
    creatures: z.array(z.object({
        key: z.string(), name: z.string(), nameEn: z.string(), type: z.string(), cr: z.string(),
        size: z.enum(BODY_SIZES).nullable(), hitPoints: z.number().nullable(),
    })),
});

/** POST /campaigns/:id/creatures/import – `creatureKeys` fehlt = alle. */
export const creatureImportSchema = z.object({ packageKey, creatureKeys: z.array(packageKey).min(1).max(2000).optional() });

export const creatureImportResultSchema = z.object({ created: z.number(), skipped: z.number() });

export type CreaturePackage = z.output<typeof creaturePackageSchema>;
export type CreaturePackageSummary = z.output<typeof creaturePackageSummarySchema>;
export type CreaturePackageContent = z.output<typeof creaturePackageContentSchema>;
export type CreatureImportResult = z.output<typeof creatureImportResultSchema>;

export type CreatureInput = z.input<typeof creatureSchema>;
export type CreatureRevealInclude = z.output<typeof creatureRevealIncludeSchema>;
export type CreatureSummary = z.output<typeof creatureSummarySchema>;
export type Creature = z.output<typeof creatureResponseSchema>;
