import type { Connection, Pool } from 'mysql2/promise';
import type { DbLogLevel } from '@tavern/shared';
import logger from './logger';
import { generateId, type User } from './util';
import type { Queryable } from './db';
import { imageUrlFactory } from './services/images';
import { loadAvatars } from './services/characters';
import { logRef, refKey, splitLogMessage, type LogPart, type RefTarget, type RefType } from '@tavern/shared';
import { publish } from './services/liveBus';
import { resolveRefs, type RefViewer } from './services/refs';

type Level = 'info' | 'warn' | 'error' | 'crit' | 'debug';

interface LogOptions {
    level: Level;
    message: string;
    sessionId?: string;
    campaignId: string;
    user: User;
    pool?: Pool | Connection;
    meta?: Record<string, unknown>;
}

const dbLevel: Record<Level, DbLogLevel> = {
    info: 'Information',
    warn: 'Warning',
    error: 'Error',
    crit: 'Critical',
    debug: 'None',
};

/**
 * Schreibt eine Kampagnen-Aktion ins Anwendungslog und – falls ein Pool übergeben wird –
 * in die Tabelle `Logs` der Grimoire-DB (Grundlage für das Session-Protokoll).
 */
export const customLogger = async (options: LogOptions): Promise<void> => {
    const { level, message, sessionId, campaignId, user, pool, meta } = options;

    logger.log(level === 'crit' ? 'error' : level, message, { campaignId, sessionId, username: user.name, ...meta });

    if (!pool) return;
    try {
        const id = await generateId();
        await pool.execute(
            `INSERT INTO Logs (id, sessionId, campaignId, creatorId, time, logLevel, message)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [id, sessionId?.trim() ? sessionId : null, campaignId, user.id, new Date(), dbLevel[level], message],
        );
        if (campaignId) publish(campaignId, { topic: 'log' });
    } catch (dbError) {
        logger.error('Could not write campaign log to database', { originalMessage: message, error: dbError });
    }
};

// ============================================================================= Namen in Aktions-Logs

/**
 * Platzhalter für einen Spieler im Log-Text (Grimoire-`Users.id`). Beim Abruf ersetzt `withDisplayNames()`
 * ihn durch den Charakternamen in dieser Kampagne, ohne Charakternamen durch den Username.
 * So erscheinen Charakternamen, und spätere Namensänderungen gelten auch für alte Einträge.
 * Ältere Einträge (vor 2.4.0) enthalten den Username als festen Text und bleiben unverändert.
 */
export const userRef = (userId: string) => `{{user:${userId}}}`;

/**
 * Verweis im Protokoll (Rezept, Monster, Notiz, Quest) – im Frontend ein Link, für Betrachter ohne Recht roter Text.
 * Der Name wird mitgespeichert, damit gelöschte Einträge lesbar bleiben.
 */
export const entityRef = (type: Exclude<RefType, 'user'>, id: string, name: string) => logRef(type, id, name);

/** Item im Protokoll: Grimoire-Item als Verweis aufs Rezept, freies Item (ohne `recipeId`) nur als Text. */
export const itemRef = (item: { name: string; recipeId?: string | null }) =>
    item.recipeId ? logRef('recipe', item.recipeId, item.name) : item.name;

const USER_REF = /\{\{user:([^}]+)\}\}/g;

/** Platzhalter im Text ersetzen (unbekannte Spieler → "Unknown"). */
export function resolveUserRefs(message: string, names: Map<string, string>): string {
    return message.replace(USER_REF, (_match, id: string) => names.get(id) ?? 'Unknown');
}

/** Anzeigename je Spieler-ID: Charaktername, sonst Username. */
export async function displayNames(db: Queryable, ids: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const [rows]: any = await db.execute(
        `SELECT id, username, characterName FROM Users WHERE id IN (${unique.map(() => '?').join(',')})`,
        unique,
    );
    return new Map(rows.map((row: any) => [row.id, (row.characterName ?? '').trim() || row.username]));
}

/** Logs für die Ausgabe aufbereiten: Spieler-Platzhalter durch Anzeigenamen ersetzen. */
export async function withDisplayNames<T extends { message?: string | null }>(db: Queryable, logs: T[]): Promise<T[]> {
    const ids = logs.flatMap(log => [...(log.message ?? '').matchAll(USER_REF)].map(match => match[1]));
    if (ids.length === 0) return logs;
    const names = await displayNames(db, ids);
    return logs.map(log => (log.message ? { ...log, message: resolveUserRefs(log.message, names) } : log));
}

/**
 * Logs für die Ausgabe: Platzhalter auflösen und je Eintrag `creator` ({ name, image }) anhängen –
 * Charaktername/-bild der Kampagne, sonst Username/Benutzerbild.
 */
export type Person = { username: string; name: string; image: string | null };

/** Grimoire-User (Users.id) → Anzeigename (Charakter, sonst Username) und Bild (Charakter, sonst Benutzerbild). */
export async function loadPeople(db: Queryable, ids: string[], baseUrl: string): Promise<Map<string, Person>> {
    const unique = [...new Set(ids.filter(Boolean))];
    if (unique.length === 0) return new Map();
    const [rows]: any = await db.execute(
        `SELECT id, username, characterName, characterImageKey FROM Users WHERE id IN (${unique.map(() => '?').join(',')})`,
        unique,
    );
    const url = imageUrlFactory(baseUrl);
    const avatars = await loadAvatars(rows.filter((row: any) => !row.characterImageKey).map((row: any) => row.username), baseUrl);
    return new Map(rows.map((row: any) => [row.id, {
        username: row.username,
        name: (row.characterName ?? '').trim() || row.username,
        image: url(row.characterImageKey) ?? avatars.get(row.username) ?? null,
    }]));
}

export async function withCreators<T extends { message?: string | null; creatorId?: string | null }>(
    db: Queryable, logs: T[], viewer: Omit<RefViewer, 'pool'>,
): Promise<(T & { creator: { name: string; image: string | null } | null; parts: LogPart[] })[]> {
    const split = logs.map(log => splitLogMessage(log.message));
    const targets: RefTarget[] = [
        ...logs.flatMap(log => (log.creatorId ? [{ type: 'user' as const, id: log.creatorId }] : [])),
        ...split.flatMap(parts => parts.flatMap(part => (part.kind === 'ref' ? [{ type: part.type, id: part.id }] : []))),
    ];
    const resolved = await resolveRefs({ ...viewer, pool: db }, targets, 'id');

    return logs.map((log, index) => {
        const parts: LogPart[] = split[index].map(part => {
            if (part.kind === 'text') return part;
            const ref = resolved.get(refKey(part)) ?? { type: part.type, id: part.id, name: '', exists: false, access: false };
            // Gelöscht/unbekannt: gespeicherter Name, Spieler ohne Namen → "Unknown"
            const name = ref.exists ? ref.name : (part.name ?? (part.type === 'user' ? 'Unknown' : part.id));
            return { kind: 'ref', ref: { ...ref, name } };
        });
        const creator = log.creatorId ? resolved.get(refKey({ type: 'user', id: log.creatorId })) : undefined;
        return {
            ...log,
            message: log.message ? parts.map(part => (part.kind === 'text' ? part.text : part.ref.name)).join('') : log.message,
            creator: creator?.exists ? { name: creator.name, image: creator.image ?? null } : null,
            parts,
        };
    });
}
