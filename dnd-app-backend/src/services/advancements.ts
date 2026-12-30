import { labelText, trackValueKey, type CharacterData, type GameTemplate } from '@tavern/shared';
import type { Queryable } from '../db';
import { HttpError, notFound } from '../httpError';
import { generateId, parseJson } from '../util';
import { loadCharacterRow, saveCharacterData } from './templates';

/**
 * Schnappschüsse vor jedem Aufstieg (Grimoire-Tabelle `CharacterAdvancements`, Migration 025) für
 * „Letzten Aufstieg rückgängig“. Rückgängig = Daten von vorher, aber Punkte (EP) und übernommene Startausrüstung bleiben.
 * Gezogene Würfel bleiben in der rückgängig gemachten Zeile, bis die Stufe erneut erreicht ist (kein Neu-Würfeln per Rückgängig).
 */

/** Gespeicherte aktive Schnappschüsse je Charakter (ältere werden gelöscht). */
export const MAX_ADVANCE_SNAPSHOTS = 20;

export type DrawnRoll = { sides: number; value: number };

export interface LastAdvance {
    id: string;
    track: string;
    trackLabel: string;
    fromLevel: number;
    toLevel: number;
    at: number;
    by: string | null;
    changedSince: boolean;
}

const now = () => Date.now();

function parseRolls(raw: unknown): DrawnRoll[] {
    const list = parseJson<unknown>(raw as string, []);
    return Array.isArray(list)
        ? list.filter((r): r is DrawnRoll => !!r && Number.isInteger((r as DrawnRoll).sides) && Number.isInteger((r as DrawnRoll).value))
        : [];
}

/** Schnappschuss nach einem Aufstieg speichern (in derselben Transaktion wie die neuen Daten). */
export async function recordAdvance(db: Queryable, input: {
    userId: string; campaignId: string; track: string; fromLevel: number; toLevel: number; dataBefore: CharacterData;
    templateVersion: number; rolls: DrawnRoll[]; createdBy: string; updatedAfter: number;
}): Promise<string> {
    const id = await generateId();
    await db.execute(
        `INSERT INTO CharacterAdvancements (id, userId, campaignId, track, fromLevel, toLevel, dataBefore, templateVersion, rolls, createdBy, createdAt, updatedAfter)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.userId, input.campaignId, input.track, input.fromLevel, input.toLevel, JSON.stringify(input.dataBefore),
            input.templateVersion, JSON.stringify(input.rolls), input.createdBy, now(), input.updatedAfter],
    );
    // Würfel rückgängig gemachter Aufstiege auf diese Stufe sind verbraucht
    await db.execute('DELETE FROM CharacterAdvancements WHERE userId = ? AND track = ? AND toLevel = ? AND undoneAt IS NOT NULL', [input.userId, input.track, input.toLevel]);
    // nur die letzten MAX_ADVANCE_SNAPSHOTS aktiven behalten
    const [rows]: any = await db.execute(
        'SELECT id FROM CharacterAdvancements WHERE userId = ? AND undoneAt IS NULL ORDER BY createdAt DESC, id DESC',
        [input.userId],
    );
    const old = (rows as { id: string }[]).slice(MAX_ADVANCE_SNAPSHOTS).map(r => r.id);
    for (const oldId of old) await db.execute('DELETE FROM CharacterAdvancements WHERE id = ?', [oldId]);
    return id;
}

/** Würfel des rückgängig gemachten Aufstiegs dieser Spur auf `toLevel` (für den erneuten Aufstieg auf dieselbe Stufe). */
export async function replayRollsFor(db: Queryable, userId: string, track: string, toLevel: number): Promise<DrawnRoll[] | null> {
    const [rows]: any = await db.execute(
        'SELECT rolls FROM CharacterAdvancements WHERE userId = ? AND track = ? AND toLevel = ? AND undoneAt IS NOT NULL ORDER BY undoneAt DESC LIMIT 1',
        [userId, track, toLevel],
    );
    return rows[0] ? parseRolls(rows[0].rolls) : null;
}

async function latestRow(db: Queryable, userId: string, lock = false) {
    const [rows]: any = await db.execute(
        `SELECT id, track, fromLevel, toLevel, dataBefore, createdBy, createdAt, updatedAfter FROM CharacterAdvancements
         WHERE userId = ? AND undoneAt IS NULL ORDER BY createdAt DESC, id DESC LIMIT 1${lock ? ' FOR UPDATE' : ''}`,
        [userId],
    );
    return rows[0] ?? null;
}

/** Letzter Aufstieg, der sich rückgängig machen lässt (für die Antwort von `GET /characters/:username`). */
export async function lastAdvanceOf(db: Queryable, userId: string, template: GameTemplate, updatedAt: number | null, language: string): Promise<LastAdvance | null> {
    const row = await latestRow(db, userId);
    if (!row) return null;
    const track = (template.progression ?? []).find(p => p.key === row.track);
    return {
        id: row.id,
        track: row.track,
        trackLabel: labelText(track?.label, language) || row.track,
        fromLevel: Number(row.fromLevel),
        toLevel: Number(row.toLevel),
        at: Number(row.createdAt),
        by: row.createdBy ?? null,
        changedSince: updatedAt !== null && Number(row.updatedAfter) !== updatedAt,
    };
}

/**
 * Daten nach dem Rückgängigmachen: Stand von vorher, aber aktuelle Punkte je Spur (Wert `track.value`, z. B. EP, die seitdem
 * vergeben wurden), gewährte Meilensteine und die Liste der übernommenen Startausrüstung (die Items liegen schon im Inventar).
 */
export function restoredData(template: GameTemplate, before: CharacterData, current: CharacterData): CharacterData {
    const values = { ...(before.values ?? {}) };
    const progression: NonNullable<CharacterData['progression']> = { ...(before.progression ?? {}) };
    for (const track of template.progression ?? []) {
        const value = trackValueKey(track);
        if (value && current.values && value in current.values) values[value] = current.values[value];
        const granted = current.progression?.[track.key]?.granted;
        if (granted !== undefined) progression[track.key] = { ...(progression[track.key] ?? {}), granted };
    }
    return { ...before, values, progression, startItems: current.startItems ?? before.startItems };
}

/** Letzten Aufstieg rückgängig machen (in einer Transaktion aufrufen). `id` muss der letzte aktive Schnappschuss sein. */
export async function undoLastAdvance(db: Queryable, campaignId: string, userId: string, id: string, template: GameTemplate, templateVersion: number) {
    await db.execute('SELECT userId FROM Characters WHERE userId = ? FOR UPDATE', [userId]);
    const row = await latestRow(db, userId, true);
    if (!row) throw notFound('There is no advancement to undo.');
    if (row.id !== id) throw new HttpError(409, 'This is no longer the last advancement.');
    const current = await loadCharacterRow(db, userId);
    const before = parseJson<CharacterData>(row.dataBefore, {} as CharacterData);
    await saveCharacterData(db, campaignId, userId, templateVersion, restoredData(template, before, current?.data ?? before));
    await db.execute('UPDATE CharacterAdvancements SET undoneAt = ? WHERE id = ?', [now(), id]);
    return { track: String(row.track), fromLevel: Number(row.fromLevel), toLevel: Number(row.toLevel) };
}
