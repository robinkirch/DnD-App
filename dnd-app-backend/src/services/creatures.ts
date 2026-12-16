import type { CreatureValues } from '@tavern/shared';
import { placeholders, type Queryable } from '../db';
import { parseJson } from '../util';

/** Monstersammlung des Grimoires: Datenbankzugriff (Regeln: `@tavern/shared` → `creatures.ts`, Routen: `routes/campaign/creatures.ts`). */

export interface CreatureRow extends CreatureValues { id: string; imageKey: string | null; updatedAt: number }

const COLUMNS = 'id, name, alias, size, data, imageKey, updatedAt';

/** Werte, die als JSON in `data` liegen (Name, Name für Spieler und Größe haben eigene Spalten). */
export const creatureData = ({ kind, hitPoints, hitDice, initiativeBonus, speed, facts, abilities, sections, notes }: CreatureValues) =>
    JSON.stringify({ kind, hitPoints, hitDice, initiativeBonus, speed, facts, abilities, sections, notes });

function toRow(row: any): CreatureRow {
    const data = parseJson<Partial<CreatureValues>>(row.data, {});
    return {
        id: String(row.id), name: row.name, alias: row.alias ?? null, size: row.size ?? null, imageKey: row.imageKey ?? null, updatedAt: Number(row.updatedAt),
        kind: data.kind ?? null, hitPoints: data.hitPoints ?? null, hitDice: data.hitDice ?? null, initiativeBonus: data.initiativeBonus ?? null, speed: data.speed ?? null,
        facts: data.facts ?? [], abilities: data.abilities ?? [], sections: data.sections ?? [], notes: data.notes ?? null,
    };
}

export async function listCreatures(db: Queryable): Promise<CreatureRow[]> {
    const [rows]: any = await db.execute(`SELECT ${COLUMNS} FROM Creatures ORDER BY name`);
    return (rows as any[]).map(toRow);
}

export async function loadCreatures(db: Queryable, ids: Iterable<string>): Promise<Map<string, CreatureRow>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const [rows]: any = await db.execute(`SELECT ${COLUMNS} FROM Creatures WHERE id IN (${placeholders(unique)})`, unique);
    return new Map((rows as any[]).map(row => [String(row.id), toRow(row)]));
}

export const loadCreature = async (db: Queryable, id: string) => (await loadCreatures(db, [id])).get(id);
