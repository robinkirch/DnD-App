import { z } from 'zod';
import { COMBAT_CONDITION_MAX, COMBAT_HEALTH, COMBAT_NAME_MAX, COMBAT_PHASES, COMBAT_SIDES, MAX_COMBAT_CONDITIONS, MAX_COMBAT_PARTICIPANTS } from './combat';
import { MAP_MARKER_TYPES } from './maps';
import { isDiceNotation } from './templates/dice';

/** Kampf: Requests und Antworten (Regeln: `combat.ts`). */

const id = z.string().min(1).max(255);
const hpValue = z.number().int().min(0).max(100_000);
const bonus = z.number().min(-1000).max(1000);
const initiative = z.number().min(-10_000).max(10_000);

export const combatParticipantInputSchema = z.object({
    markerId: id,
    side: z.enum(COMBAT_SIDES),
    /** Bonus auf die Initiative; ohne Angabe aus der Monstersammlung (ohne Wirkung bei Spielerfiguren: dort zählt der Bogen). */
    bonus: bonus.nullish(),
    /** Trefferpunkte; ohne Angabe von der Figur, aus der Monstersammlung oder dem Bestiarium (ohne Wirkung bei Spielerfiguren). */
    hpMax: hpValue.nullish(),
});

/** POST /campaigns/:id/combat */
export const combatStartSchema = z.object({
    mapId: id,
    participants: z.array(combatParticipantInputSchema).min(1).max(MAX_COMBAT_PARTICIPANTS),
    /** Würfel für Figuren ohne Bogen; ohne Angabe aus der Vorlage, sonst 1d20. */
    dice: z.string().trim().min(1).max(40).refine(isDiceNotation, 'Invalid dice notation.').nullish(),
    /** Spieler würfeln selbst (Standard); false = der Server würfelt sofort für sie. */
    playersRoll: z.boolean().default(true),
    /** Der Server würfelt sofort für alle ohne Spieler (Standard). */
    rollFoes: z.boolean().default(true),
    /** Gleichnamige auf derselben Seite teilen sich einen Wurf. */
    groupFoes: z.boolean().default(false),
    /** Trefferpunkte aus der Monstersammlung würfeln statt den festen Wert zu nehmen (nur mit Trefferwürfeln). */
    rollHitPoints: z.boolean().default(false),
});

/** POST /campaigns/:id/combat/participants */
export const combatAddSchema = z.object({
    participants: z.array(combatParticipantInputSchema).min(1).max(MAX_COMBAT_PARTICIPANTS),
    rollHitPoints: z.boolean().default(false),
});

/** PATCH /campaigns/:id/combat/participants/:participantId */
export const combatParticipantUpdateSchema = z.object({
    name: z.string().trim().min(1).max(COMBAT_NAME_MAX).optional(),
    side: z.enum(COMBAT_SIDES).optional(),
    initiative: initiative.nullable().optional(),
    bonus: bonus.nullable().optional(),
    /** Schaden (negativ) oder Heilung (positiv). */
    hpDelta: z.number().int().min(-100_000).max(100_000).optional(),
    /** Höchstwert ändern (nur ohne Bogen); null = keine Trefferpunkte. */
    hpMax: hpValue.nullable().optional(),
    conditions: z.array(z.string().trim().min(1).max(COMBAT_CONDITION_MAX)).max(MAX_COMBAT_CONDITIONS).optional(),
    defeated: z.boolean().optional(),
}).refine(input => Object.values(input).some(v => v !== undefined), 'Nothing to change.');

/** PATCH /campaigns/:id/combat/participants/:participantId/turn – `action` (abhaken oder `extra`) oder `resetMovement`. */
export const combatSpendSchema = z.object({
    /** Schlüssel aus `combat.actions`, ohne Maßstab auch `move`. */
    action: z.string().min(1).max(64).optional(),
    /** true = einmal nutzen, false = ganz frei (ohne Wirkung mit `extra`). */
    used: z.boolean().default(true),
    /** Zusätzliche Aktion in diesem Zug geben (1) oder nehmen (-1). */
    extra: z.union([z.literal(1), z.literal(-1)]).optional(),
    resetMovement: z.literal(true).optional(),
}).refine(input => (input.action === undefined) !== (input.resetMovement === undefined), 'Send either action or resetMovement.');

/** POST /campaigns/:id/combat/turn – `currentId`/`round` = Stand des Absenders (schützt vor doppeltem Weiterschalten). */
export const combatTurnSchema = z.object({
    direction: z.enum(['next', 'back']).default('next'),
    currentId: id.nullish(),
    round: z.number().int().min(1).optional(),
});

export const combatParticipantSchema = z.object({
    id: z.string(),
    /** Markierung auf der Karte; null, wenn der Betrachter sie nicht sieht. */
    markerId: z.string().nullable(),
    /** false = „Unbekannt“: Gegner, den der Spieler gerade nicht sieht. Name, Bild und Werte fehlen dann. */
    known: z.boolean(),
    name: z.string(),
    side: z.enum(COMBAT_SIDES),
    username: z.string().nullable(),
    mine: z.boolean(),
    image: z.string().nullable(),
    markerType: z.enum(MAP_MARKER_TYPES).nullable(),
    color: z.string().nullable(),
    icon: z.string().nullable(),
    /** Für Spieler bei Gegnern erst nach Kampfbeginn. */
    initiative: z.number().nullable(),
    /** Hat schon eine Initiative (auch, wenn der Wert verborgen ist). */
    ready: z.boolean(),
    /** Nur DM und eigene Figur. */
    bonus: z.number().nullable(),
    /** Nur DM: gewürfelt (sonst von Hand eingetragen). */
    rolled: z.boolean(),
    /** Nur DM und eigene Figur. */
    hp: z.object({ current: z.number(), max: z.number(), temp: z.number() }).nullable(),
    /** Nur DM: Eintrag der Monstersammlung (echter Name, Wertekasten über `GET /creatures/:id`). */
    creature: z.object({ id: z.string(), name: z.string() }).nullable(),
    health: z.enum(COMBAT_HEALTH).nullable(),
    defeated: z.boolean(),
    conditions: z.array(z.string()),
    /**
     * Was seit Beginn des eigenen Zugs verbraucht ist; null = nicht für den Betrachter (Gegner) oder noch nicht begonnen.
     * `moved`: gezogener Weg in `unit` (null = Karte ohne Maßstab, dann steht `move` in `used`), `speed`: Strecke je Zug (null = unbekannt).
     * `used`: ganz verbrauchte Aktionen, `uses`: Stand je Aktion (`max` > 1 mit zusätzlichen Aktionen, `attacks` von `attacksMax` der laufenden Angriffsaktion).
     */
    budget: z.object({
        moved: z.number().nullable(), speed: z.number().nullable(), unit: z.enum(['m', 'ft']), used: z.array(z.string()),
        uses: z.array(z.object({ key: z.string(), used: z.number(), max: z.number(), attacks: z.number(), attacksMax: z.number() })),
    }).nullable(),
    /** Stand in der laufenden Runde. */
    turn: z.enum(['done', 'current', 'waiting']),
    /** Nur DM: für Spieler verborgen („nur DM“-Markierung), fehlt bei ihnen ganz. */
    hidden: z.boolean(),
});

export const combatSchema = z.object({
    id: z.string(),
    mapId: z.string(),
    mapName: z.string(),
    phase: z.enum(COMBAT_PHASES),
    round: z.number(),
    /** Wer dran ist (null in der Initiative-Phase oder wenn der Spieler ihn nicht sehen darf). */
    currentId: z.string().nullable(),
    /** Würfel für Figuren ohne Bogen. */
    dice: z.string(),
    startedAt: z.number(),
    /** Was man je Zug einmal tun kann (aus der Spielvorlage). `anytime`: auch, wenn andere dran sind. */
    actions: z.array(z.object({ key: z.string(), label: z.union([z.string(), z.record(z.string(), z.string())]), icon: z.string().nullable(), anytime: z.boolean() })),
    /** In Zugreihenfolge. */
    participants: z.array(combatParticipantSchema),
});

/** GET /campaigns/:id/combat – `combat: null` = kein Kampf (oder auf einer Karte, die der Spieler nicht sehen darf). */
export const combatStateSchema = z.object({ combat: combatSchema.nullable() });

export type CombatParticipantInput = z.input<typeof combatParticipantInputSchema>;
export type CombatStartInput = z.input<typeof combatStartSchema>;
export type CombatParticipantUpdate = z.input<typeof combatParticipantUpdateSchema>;
export type CombatTurnInput = z.input<typeof combatTurnSchema>;
export type CombatSpendInput = z.input<typeof combatSpendSchema>;
export type CombatParticipant = z.output<typeof combatParticipantSchema>;
export type Combat = z.output<typeof combatSchema>;
export type CombatState = z.output<typeof combatStateSchema>;
