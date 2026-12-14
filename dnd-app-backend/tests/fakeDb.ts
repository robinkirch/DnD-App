import { vi } from 'vitest';

/**
 * Minimaler Ersatz für einen mysql2-Pool: `execute(sql, params)` wird über Regex-Regeln beantwortet.
 * Regeln werden in Reihenfolge geprüft; ohne Treffer kommt `[[]]` (leeres Ergebnis) zurück.
 * Ausnahme: die Sitzungsprüfung (`SELECT passwordChangedAt …`) liefert ohne eigene Regel einen gültigen User.
 */
export type Rule = [RegExp, unknown[] | Record<string, unknown> | ((params: unknown[]) => unknown)];

export function fakeDb(rules: Rule[] = []) {
    const calls: { sql: string; params: unknown[] }[] = [];
    const execute = vi.fn(async (sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        for (const [pattern, result] of rules) {
            if (pattern.test(sql)) {
                const value = typeof result === 'function' ? (result as (p: unknown[]) => unknown)(params) : result;
                return [value, []];
            }
        }
        // Sitzungsprüfung in authenticateToken: User existiert, Passwort nie geändert
        if (/^SELECT passwordChangedAt FROM Users WHERE username = \?/.test(sql)) return [[{ passwordChangedAt: null }], []];
        return [/^\s*(INSERT|UPDATE|DELETE)/i.test(sql) ? { affectedRows: 1 } : [], []];
    });
    const connection = {
        execute,
        query: execute,
        beginTransaction: vi.fn(async () => undefined),
        commit: vi.fn(async () => undefined),
        rollback: vi.fn(async () => undefined),
        release: vi.fn(() => undefined),
    };
    return {
        execute,
        query: execute,
        getConnection: vi.fn(async () => connection),
        end: vi.fn(async () => undefined),
        connection,
        calls,
        /** Regel nachträglich hinzufügen; sie hat Vorrang vor allen bisherigen. */
        on: (pattern: RegExp, result: Rule[1]) => { rules.unshift([pattern, result]); },
        /** Alle ausgeführten SQL-Statements, die auf das Muster passen. */
        callsMatching: (pattern: RegExp) => calls.filter(c => pattern.test(c.sql)),
    };
}

export type FakeDb = ReturnType<typeof fakeDb>;
