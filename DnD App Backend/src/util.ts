import type { Connection, Pool, PoolOptions } from 'mysql2/promise';
import crypto from 'crypto';
import { HttpError, notFound } from './httpError';

export const generateId = async (): Promise<string> => {
    return crypto.randomBytes(16).toString('hex');
};

/**
 * Wandelt einen Connection-String (`Server=…;Port=…;User Id=…;Password=…;Database=…`)
 * in eine mysql2-Konfiguration um.
 */
export const parseConnectionString = (connectionString: string): PoolOptions => {
    const parts: Record<string, string> = {};
    for (const part of connectionString.split(';')) {
        const index = part.indexOf('=');
        if (index === -1) continue;
        const key = part.slice(0, index).trim().toLowerCase();
        const value = part.slice(index + 1).trim();
        if (key && value) parts[key] = value;
    }

    return {
        host: parts.server ?? parts.host,
        port: parts.port ? parseInt(parts.port, 10) : 3306,
        user: parts['user id'] ?? parts.uid ?? parts.user,
        password: parts.password ?? parts.pwd,
        database: parts.database,
    };
};

export interface User {
    id: string;
    name: string;
    campaign: string;
}

type Queryable = Pick<Connection | Pool, 'execute'>;

export const getUserByName = async (pool: Queryable, username: string, campaignId: string): Promise<User> => {
    const [rows]: any = await pool.execute('SELECT * FROM Users WHERE username = ? AND campaignId = ?', [username, campaignId]);
    const dbUser = rows[0];

    if (!dbUser) {
        throw new HttpError(403, `User ${username} is not part of this campaign.`);
    }

    return { id: dbUser.id, name: dbUser.username, campaign: dbUser.campaignId };
};

export const getUserById = async (pool: Queryable, userId: string): Promise<User> => {
    const [rows]: any = await pool.execute('SELECT * FROM Users WHERE id = ?', [userId]);
    const dbUser = rows[0];

    if (!dbUser) {
        throw notFound(`User ${userId} not found.`);
    }

    return { id: dbUser.id, name: dbUser.username, campaign: dbUser.campaignId };
};

/** Lädt mehrere User auf einmal (vermeidet N+1-Abfragen). */
export const getUsersByIds = async (pool: Queryable, userIds: string[]): Promise<Map<string, User>> => {
    const unique = [...new Set(userIds.filter(Boolean))];
    const result = new Map<string, User>();
    if (unique.length === 0) return result;

    const placeholders = unique.map(() => '?').join(',');
    const [rows]: any = await pool.execute(`SELECT id, username, campaignId FROM Users WHERE id IN (${placeholders})`, unique);
    for (const row of rows) {
        result.set(row.id, { id: row.id, name: row.username, campaign: row.campaignId });
    }
    return result;
};

/** Parst JSON-Spalten robust (mysql2 liefert je nach Server String oder Objekt). */
export const parseJson = <T>(value: unknown, fallback: T): T => {
    if (value === null || value === undefined || value === '') return fallback;
    if (typeof value === 'object') return value as T;
    try {
        return JSON.parse(String(value)) as T;
    } catch {
        return fallback;
    }
};
