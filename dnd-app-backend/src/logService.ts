import type { Connection, Pool } from 'mysql2/promise';
import type { DbLogLevel } from '@tavern/shared';
import logger from './logger';
import { generateId, type User } from './util';
import type { Queryable } from './db';
import { imageUrlFactory } from './services/images';
import { loadAvatars } from './services/characters';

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
    db: Queryable, logs: T[], options: { baseUrl: string; grimoireId: string },
): Promise<(T & { creator: { name: string; image: string | null } | null })[]> {
    const ids = [...new Set(logs.flatMap(log => [
        ...(log.creatorId ? [log.creatorId] : []),
        ...[...(log.message ?? '').matchAll(USER_REF)].map(match => match[1]),
    ]))];
    if (ids.length === 0) return logs.map(log => ({ ...log, creator: null }));

    const people = await loadPeople(db, ids, options.baseUrl);
    const names = new Map([...people].map(([id, person]) => [id, person.name]));

    return logs.map(log => ({
        ...log,
        message: log.message ? resolveUserRefs(log.message, names) : log.message,
        creator: (() => { const p = log.creatorId ? people.get(log.creatorId) : undefined; return p ? { name: p.name, image: p.image } : null; })(),
    }));
}
