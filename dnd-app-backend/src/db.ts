import type { Connection, Pool, PoolConnection } from 'mysql2/promise';

/** Werte für Platzhalter in SQL-Abfragen. */
export type SqlParam = string | number | boolean | null | Date;

/** Alles, worauf `execute` aufgerufen werden kann (Pool, Pool-Verbindung, Einzelverbindung). */
export type Queryable = Pick<Connection | Pool, 'execute'>;

/**
 * Führt `fn` in einer Transaktion aus.
 * Bei Erfolg wird committet, bei jedem Fehler (auch HttpError) zurückgerollt.
 * Die Verbindung wird immer freigegeben. Statt `return res.status(4xx)` innerhalb
 * der Transaktion einfach `throw badRequest(...)` usw. verwenden.
 */
export async function withTransaction<T>(pool: Pool, fn: (connection: PoolConnection) => Promise<T>): Promise<T> {
    const connection = await pool.getConnection();
    try {
        await connection.beginTransaction();
        const result = await fn(connection);
        await connection.commit();
        return result;
    } catch (error) {
        await connection.rollback().catch(() => undefined);
        throw error;
    } finally {
        connection.release();
    }
}

/** Platzhalter-Liste für `IN (...)`. */
export const placeholders = (values: readonly unknown[]): string => values.map(() => '?').join(',');
