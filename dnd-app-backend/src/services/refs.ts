import { findMarkdownRefs, refKey, type RefTarget, type RefType, type ResolvedRef } from '@tavern/shared';
import { placeholders, type Queryable } from '../db';
import { loadPeople } from '../logService';
import { getRecipeAccess, permissionFor } from './recipes';

/**
 * Verweise (`@tavern/shared` → `refs.ts`) für einen Betrachter auflösen: aktueller Name, ob der Eintrag
 * noch existiert und ob der Betrachter ihn sehen darf.
 *
 * Rechte: Monster, Notizen und Quests darf jedes Kampagnenmitglied lesen. Rezepte nach den Kampagnen-Rechten
 * (`none` → kein Zugriff, der Name wird trotzdem angezeigt – rot hinterlegt im Frontend). Spieler: immer sichtbar.
 */
export interface RefViewer {
    pool: Queryable;
    grimoireId: string;
    campaignId: string;
    /** Username des Betrachters (für die Rezept-Rechte). */
    username: string;
    baseUrl: string;
    /** DM der Kampagne: sieht auch verborgene Aufträge (Spieler: wie gelöscht). */
    isDm: boolean;
}

/**
 * Spieler-Verweise: im Protokoll per Grimoire-`Users.id`, in Session-Notizen per Username.
 */
export type UserKey = 'id' | 'username';

const idsOf = (targets: RefTarget[], type: RefType) => [...new Set(targets.filter(t => t.type === type).map(t => t.id))];

async function namesById(db: Queryable, sql: string, params: string[]): Promise<Map<string, string>> {
    const [rows]: any = await db.execute(sql, params);
    return new Map((rows as any[]).map(row => [String(row.id), String(row.name ?? '')]));
}

export async function resolveRefs(viewer: RefViewer, targets: RefTarget[], userKey: UserKey): Promise<Map<string, ResolvedRef>> {
    const result = new Map<string, ResolvedRef>();
    if (targets.length === 0) return result;
    const { pool, campaignId } = viewer;
    const missing = (type: RefType, id: string): ResolvedRef => ({ type, id, name: '', exists: false, access: false });

    // Spieler
    const users = idsOf(targets, 'user');
    if (users.length > 0) {
        let idFor = new Map(users.map(u => [u, u]));
        if (userKey === 'username') {
            const [rows]: any = await pool.execute(
                `SELECT id, username FROM Users WHERE campaignId = ? AND username IN (${placeholders(users)})`, [campaignId, ...users]);
            idFor = new Map((rows as any[]).map(row => [String(row.username), String(row.id)]));
        }
        const people = await loadPeople(pool, [...idFor.values()], viewer.baseUrl);
        for (const user of users) {
            const person = idFor.has(user) ? people.get(idFor.get(user)!) : undefined;
            result.set(refKey({ type: 'user', id: user }), person
                ? { type: 'user', id: user, name: person.name, exists: true, access: true, image: person.image }
                : missing('user', user));
        }
    }

    // Rezepte (Items aus dem Grimoire)
    const recipes = idsOf(targets, 'recipe');
    if (recipes.length > 0) {
        const names = await namesById(pool, `SELECT id, name FROM Recipes WHERE id IN (${placeholders(recipes)})`, recipes);
        const found = recipes.filter(id => names.has(id));
        const categories = new Map<string, string[]>();
        if (found.length > 0) {
            const [rows]: any = await pool.execute(
                `SELECT recipeId, categoryId FROM RecipeCategories WHERE recipeId IN (${placeholders(found)})`, found);
            for (const row of rows as any[]) categories.set(row.recipeId, [...(categories.get(row.recipeId) ?? []), row.categoryId]);
        }
        const access = found.length > 0 ? await getRecipeAccess(pool, viewer.grimoireId, viewer.username, campaignId) : null;
        for (const id of recipes) {
            if (!names.has(id) || !access) { result.set(refKey({ type: 'recipe', id }), missing('recipe', id)); continue; }
            const level = permissionFor({ id, categoryIds: categories.get(id) ?? [] }, access);
            result.set(refKey({ type: 'recipe', id }), { type: 'recipe', id, name: names.get(id)!, exists: true, access: level !== 'none' });
        }
    }

    // Monster/NPCs, Notizen, Quests (nur dieser Kampagne)
    const simple: [RefType, string][] = [
        ['monster', 'SELECT id, name FROM Monsters WHERE campaignId = ? AND id IN'],
        ['note', `SELECT id, title AS name FROM Notes WHERE campaignId = ?${viewer.isDm ? '' : ' AND hidden = 0'} AND id IN`],
        ['quest', `SELECT q.id, q.name FROM Quests q JOIN QuestBoards qb ON qb.id = q.questBoardId WHERE qb.campaignId = ?${viewer.isDm ? '' : ' AND q.hidden = 0 AND qb.hidden = 0'} AND q.id IN`],
    ];
    for (const [type, sql] of simple) {
        const ids = idsOf(targets, type);
        if (ids.length === 0) continue;
        const names = await namesById(pool, `${sql} (${placeholders(ids)})`, [campaignId, ...ids]);
        for (const id of ids) {
            result.set(refKey({ type, id }), names.has(id)
                ? { type, id, name: names.get(id)!, exists: true, access: true }
                : missing(type, id));
        }
    }
    return result;
}

/** Verweise in Markdown-Texten (Session-Notizen, Bestiarium, Notizen) für den Betrachter auflösen: ergänzt `refs`, Schlüssel `<typ>:<id>`. */
export async function withMarkdownRefs<T extends Record<string, any>>(viewer: RefViewer, rows: T[], field: keyof T) {
    const targets = rows.map(row => findMarkdownRefs(row[field]));
    const resolved = await resolveRefs(viewer, targets.flat(), 'username');
    return rows.map((row, i) => ({
        ...row,
        refs: Object.fromEntries(targets[i].flatMap(target => { const ref = resolved.get(refKey(target)); return ref ? [[refKey(target), ref]] : []; })) as Record<string, ResolvedRef>,
    }));
}
