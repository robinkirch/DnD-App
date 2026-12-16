import {
    FEET_PER_METER, applyHpDelta, characterSpeed, combatOrder, computeSheet, currentTurn, healthResourceOf, initiativeValueOf, mapDistance, moveTurn, resolveRollSource,
    type CharacterData, type CombatPhase, type CombatSide, type EquippedItem, type GameTemplate, type MapScale, type MapUnit,
} from '@tavern/shared';
import { mapScaleSchema } from '@tavern/shared/schemas';
import type { CampaignContext } from '../campaignAccess';
import { placeholders, withTransaction, type Queryable } from '../db';
import { badRequest } from '../httpError';
import logger from '../logger';
import { parseJson } from '../util';
import { characterDataOf, loadCampaignTemplate, loadEquipped, saveCharacterData } from './templates';

/**
 * Kampf: Datenbankzugriff (Regeln: `@tavern/shared` → `combat.ts`, Rechte und Ausgabe: `routes/campaign/combat.ts`).
 * Trefferpunkte von Spielerfiguren stehen nur im Charakterbogen, `hp`/`hpMax` sind bei ihnen leer.
 */

export interface CombatRow { id: string; mapId: string; phase: CombatPhase; round: number; currentId: string | null; dice: string; startedAt: number }

export interface ParticipantRow {
    id: string; markerId: string; userId: string | null; name: string; number: number | null; side: CombatSide;
    initiative: number | null; bonus: number | null; rolled: boolean; hp: number | null; hpMax: number | null;
    conditions: string[]; defeated: boolean; sortOrder: number;
    /** Weg im laufenden Zug in Metern und genutzte Aktionen (bis zum Beginn des nächsten eigenen Zugs). */
    moved: number; spent: string[];
}

const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));

export async function loadCombat(db: Queryable, campaignId: string): Promise<CombatRow | null> {
    const [rows]: any = await db.execute('SELECT id, mapId, phase, round, currentId, dice, startedAt FROM Combats WHERE campaignId = ?', [campaignId]);
    const row = rows[0];
    return row ? { ...row, round: Number(row.round), startedAt: Number(row.startedAt), currentId: row.currentId ?? null } : null;
}

/** Teilnehmer in Zugreihenfolge. */
export async function loadParticipants(db: Queryable, combatId: string): Promise<ParticipantRow[]> {
    const [rows]: any = await db.execute(
        `SELECT id, markerId, userId, name, number, side, initiative, bonus, rolled, hp, hpMax, conditions, defeated, sortOrder, moved, spent
         FROM CombatParticipants WHERE combatId = ? ORDER BY sortOrder`, [combatId]);
    return combatOrder((rows as any[]).map(row => ({
        id: row.id, markerId: row.markerId, userId: row.userId ?? null, name: row.name, number: num(row.number), side: row.side,
        initiative: num(row.initiative), bonus: num(row.bonus), rolled: !!Number(row.rolled), hp: num(row.hp), hpMax: num(row.hpMax),
        conditions: parseJson<string[]>(row.conditions, []), defeated: !!Number(row.defeated), sortOrder: Number(row.sortOrder),
        moved: Number(row.moved) || 0, spent: parseJson<string[]>(row.spent, []),
    })));
}

/** Zug beginnt: Weg und Aktionen wieder frei. */
export const resetTurn = (db: Queryable, participantId: string) =>
    db.execute('UPDATE CombatParticipants SET moved = ?, spent = ? WHERE id = ?', [0, null, participantId]);

/** Maßstab aus der gespeicherten Szene (ohne die Wände zu prüfen). */
export function sceneScale(raw: unknown): MapScale | null {
    const parsed = mapScaleSchema.safeParse(parseJson<{ scale?: unknown } | null>(raw, null)?.scale);
    return parsed.success ? parsed.data : null;
}

export const convertLength = (value: number, from: MapUnit, to: MapUnit) =>
    (from === to ? value : from === 'm' ? value * FEET_PER_METER : value / FEET_PER_METER);

/**
 * Figur wurde verschoben: Ist sie gerade am Zug, zählt der Weg (gerade Strecke je Loslassen, braucht einen Maßstab).
 * true = gezählt (Signal `combat` ist nicht nötig, der Kampf lädt schon beim Signal der Markierungen neu).
 */
export async function countCombatMove(ctx: CampaignContext, mapId: string, markerId: string, from: [number, number], to: [number, number]): Promise<boolean> {
    const combat = await loadCombat(ctx.pool, ctx.campaignId);
    if (!combat || combat.phase !== 'running' || combat.mapId !== mapId) return false;
    const order = await loadParticipants(ctx.pool, combat.id);
    const current = order.find(p => p.id === currentTurn(order, combat).currentId);
    if (current?.markerId !== markerId) return false;
    const [rows]: any = await ctx.pool.execute('SELECT scene FROM Maps WHERE id = ? AND campaignId = ?', [mapId, ctx.campaignId]);
    const scale = sceneScale(rows[0]?.scene);
    const distance = mapDistance(scale, from, to);
    if (!scale || !distance) return false;
    await ctx.pool.execute('UPDATE CombatParticipants SET moved = moved + ? WHERE id = ?', [convertLength(distance, scale.unit, 'm'), current.id]);
    return true;
}

/** Teilnehmer entfernen (Kampf oder Markierung gelöscht); war einer am Zug, ist der nächste dran. Bleibt keiner übrig, endet der Kampf. */
export async function removeParticipants(db: Queryable, combat: CombatRow, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const gone = new Set(ids);
    const order = await loadParticipants(db, combat.id);
    const rest = order.filter(p => !gone.has(p.id));
    if (rest.length === 0) {
        await db.execute('DELETE FROM Combats WHERE id = ?', [combat.id]);
        return;
    }
    if (combat.phase === 'running' && combat.currentId && gone.has(combat.currentId)) {
        // Entfernte wie Besiegte überspringen
        const turn = moveTurn(order.map(p => (gone.has(p.id) ? { ...p, defeated: true } : p)), combat, 'next');
        const next = gone.has(turn.currentId ?? '') ? currentTurn(rest, { currentId: null, round: combat.round }) : turn;
        await db.execute('UPDATE Combats SET currentId = ?, round = ? WHERE id = ?', [next.currentId, next.round, combat.id]);
        if (next.currentId) await resetTurn(db, next.currentId);
    }
    await db.execute(`DELETE FROM CombatParticipants WHERE combatId = ? AND id IN (${placeholders(ids)})`, [combat.id, ...ids]);
}

/** Vor dem Löschen einer Markierung: aus dem Kampf nehmen. true = sie war dabei (Signal `combat` senden). */
export async function removeMarkerFromCombat(ctx: CampaignContext, markerId: string): Promise<boolean> {
    const combat = await loadCombat(ctx.pool, ctx.campaignId);
    if (!combat) return false;
    const [rows]: any = await ctx.pool.execute('SELECT id FROM CombatParticipants WHERE combatId = ? AND markerId = ?', [combat.id, markerId]);
    if (rows.length === 0) return false;
    await withTransaction(ctx.pool, conn => removeParticipants(conn, combat, rows.map((row: any) => row.id)));
    return true;
}

// ----------------------------------------------------------------------------- Werte aus dem Bogen

export interface SheetCombat {
    hp: { current: number; max: number; temp: number } | null;
    /** Bonus auf die Initiative (null = Vorlage kennt keine). */
    bonus: number | null;
    /** Strecke je Zug (null = Vorlage kennt keine). */
    speed: { distance: number; unit: MapUnit } | null;
}

function sheetCombat(template: GameTemplate, data: CharacterData, equipped: EquippedItem[]): SheetCombat {
    const language = template.meta.locale ?? 'de';
    const sheet = computeSheet(template, data, equipped, language);
    const health = healthResourceOf(template);
    const resource = health ? sheet.resources[health] : undefined;
    const initiative = initiativeValueOf(template);
    let bonus: number | null = null;
    if (initiative) {
        bonus = initiative.check
            ? resolveRollSource(template, sheet, { type: 'value', key: initiative.key }, equipped, language).bonus ?? 0
            : Number(sheet.values[initiative.key]?.value) || 0;
    }
    return { hp: resource && resource.max > 0 ? { current: resource.current, max: resource.max, temp: resource.temp } : null, bonus, speed: characterSpeed(template, data, sheet.values) };
}

/** Trefferpunkte und Initiative-Bonus der Charaktere. Ein kaputter Bogen legt den Kampf nicht lahm (fehlt dann, mit Warnung). */
export async function loadSheetCombat(ctx: CampaignContext, userIds: string[]): Promise<Map<string, SheetCombat>> {
    const result = new Map<string, SheetCombat>();
    if (userIds.length === 0) return result;
    const t = await loadCampaignTemplate(ctx);
    for (const userId of new Set(userIds)) {
        try {
            const { data } = await characterDataOf(ctx.pool, userId, t.template);
            result.set(userId, sheetCombat(t.template, data, await loadEquipped(ctx.pool, ctx.campaignId, userId, t.templateId)));
        } catch (error) {
            logger.warn('Could not read character for combat', { campaignId: ctx.campaignId, userId, error });
        }
    }
    return result;
}

/** Schaden oder Heilung im Charakterbogen eintragen (zuerst temporäre Punkte). */
export async function changeCharacterHp(ctx: CampaignContext, userId: string, delta: number): Promise<void> {
    const t = await loadCampaignTemplate(ctx);
    const key = healthResourceOf(t.template);
    if (!key) throw badRequest('The game template has no hit points.');
    const equipped = await loadEquipped(ctx.pool, ctx.campaignId, userId, t.templateId);
    await withTransaction(ctx.pool, async conn => {
        await conn.execute('SELECT userId FROM Characters WHERE userId = ? FOR UPDATE', [userId]);
        const { data } = await characterDataOf(conn, userId, t.template);
        const { hp } = sheetCombat(t.template, data, equipped);
        if (!hp) throw badRequest('This character has no hit points.');
        const next = applyHpDelta(hp, delta);
        await saveCharacterData(conn, ctx.campaignId, userId, t.version, {
            ...data, resources: { ...data.resources, [key]: { ...data.resources[key], current: next.current, ...(next.temp !== hp.temp ? { temp: next.temp } : {}) } },
        });
    });
}
