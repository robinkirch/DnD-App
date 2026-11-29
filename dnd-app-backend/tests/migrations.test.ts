import fs from 'fs';
import path from 'path';
import { describe, expect, it, vi } from 'vitest';
import {
    baselineCoversUpTo, GRIMOIRE_MIGRATIONS, listMigrationFiles, MAIN_MIGRATIONS, runMigrations,
} from '../src/MigrationManager';

/** Fake-Verbindung: merkt sich ausgeführte SQL-Dateien und Einträge in _migrations. */
function fakeConnection(options: { markerTableExists: boolean; executed?: string[] }) {
    const recorded = new Set(options.executed ?? []);
    const statements: string[] = [];
    const query = vi.fn(async (sql: string, params: unknown[] = []) => {
        if (/SELECT DATABASE\(\)/.test(sql)) return [[{ db: 'testdb' }]];
        if (/GET_LOCK/.test(sql)) return [[{ locked: 1 }]];
        if (/RELEASE_LOCK/.test(sql)) return [[{}]];
        if (/information_schema\.TABLES/.test(sql)) return [options.markerTableExists ? [{ 1: 1 }] : []];
        if (/CREATE TABLE IF NOT EXISTS _migrations/.test(sql)) return [[]];
        if (/SELECT name FROM _migrations/.test(sql)) return [[...recorded].map(name => ({ name }))];
        if (/INSERT IGNORE INTO _migrations/.test(sql)) { recorded.add(String(params[0])); return [{}]; }
        statements.push(sql);
        return [[]];
    });
    return { connection: { query } as any, recorded, statements };
}

const read = (set: typeof MAIN_MIGRATIONS, file: string) => fs.readFileSync(path.join(set.dir, file), 'utf8');

describe('Migrationsdateien', () => {
    it('jedes Set hat eine Baseline 000 und fortlaufende Nummern ohne Lücken/Doppelungen', () => {
        for (const set of [MAIN_MIGRATIONS, GRIMOIRE_MIGRATIONS]) {
            const numbers = listMigrationFiles(set).map(f => Number(f.slice(0, 3)));
            expect(numbers[0]).toBe(0);
            expect(numbers).toEqual(numbers.map((_, i) => i));
        }
    });

    it('Grimoire-Baseline deckt die Alt-Migrationen 001–004 ab', () => {
        expect(baselineCoversUpTo(read(GRIMOIRE_MIGRATIONS, '000_baseline.sql'))).toBe(4);
        expect(baselineCoversUpTo(read(MAIN_MIGRATIONS, '000_baseline.sql'))).toBe(0);
    });

    it('Baselines sind auf bestehenden DBs No-Ops (nur CREATE TABLE IF NOT EXISTS / INSERT IGNORE)', () => {
        for (const set of [MAIN_MIGRATIONS, GRIMOIRE_MIGRATIONS]) {
            const sql = read(set, '000_baseline.sql').replace(/--.*$/gm, '');
            const statements = sql.split(';').map(s => s.trim()).filter(Boolean);
            for (const statement of statements) {
                expect(statement).toMatch(/^(CREATE TABLE IF NOT EXISTS|INSERT IGNORE INTO)/);
            }
        }
    });

    it('Main-Migration 001 ist wiederholbar (DROP … IF EXISTS / ADD … IF NOT EXISTS)', () => {
        const sql = read(MAIN_MIGRATIONS, '001_users_fk_on_update_cascade.sql');
        expect((sql.match(/DROP FOREIGN KEY IF EXISTS/g) ?? []).length).toBe(3);
        expect((sql.match(/FOREIGN KEY IF NOT EXISTS/g) ?? []).length).toBe(3);
        expect((sql.match(/ON UPDATE CASCADE/g) ?? []).length).toBe(3);
    });
});

describe('runMigrations', () => {
    it('neue Grimoire-DB: Baseline ausführen, 001–004 nur markieren', async () => {
        const { connection, recorded, statements } = fakeConnection({ markerTableExists: false });
        const applied = await runMigrations(connection, GRIMOIRE_MIGRATIONS, 'test');

        expect(applied).toEqual(['000_baseline.sql', ...listMigrationFiles(GRIMOIRE_MIGRATIONS).filter(f => Number(f.slice(0, 3)) > 4)]);
        expect(statements.some(s => s.includes('ALTER TABLE Campaigns DROP COLUMN creatorUsername'))).toBe(false);
        expect([...recorded]).toEqual(expect.arrayContaining(listMigrationFiles(GRIMOIRE_MIGRATIONS)));
    });

    it('bestehende Grimoire-DB (001–004 erledigt): nur die Baseline (No-Op) läuft', async () => {
        const { connection } = fakeConnection({
            markerTableExists: true,
            executed: ['001_add_campaignId_to_logs.sql', '002_fix_moneyID.sql', '003_add_userTable_and_data.sql', '004_clean_username_migration.sql'],
        });
        expect(await runMigrations(connection, GRIMOIRE_MIGRATIONS, 'test')).toEqual(
            listMigrationFiles(GRIMOIRE_MIGRATIONS).filter(f => f === '000_baseline.sql' || Number(f.slice(0, 3)) > 4),
        );
    });

    it('bestehende Main-DB ohne _migrations: Baseline (No-Op) und alle weiteren Migrationen laufen', async () => {
        const { connection, recorded } = fakeConnection({ markerTableExists: true });
        const applied = await runMigrations(connection, MAIN_MIGRATIONS, 'test');
        expect(applied).toEqual(listMigrationFiles(MAIN_MIGRATIONS));
        expect([...recorded]).toEqual(listMigrationFiles(MAIN_MIGRATIONS));
    });

    it('zweiter Lauf tut nichts', async () => {
        const { connection } = fakeConnection({ markerTableExists: true, executed: listMigrationFiles(MAIN_MIGRATIONS) });
        expect(await runMigrations(connection, MAIN_MIGRATIONS, 'test')).toEqual([]);
    });

    it('ohne Lock wird abgebrochen', async () => {
        const query = vi.fn(async (sql: string) => {
            if (/SELECT DATABASE/.test(sql)) return [[{ db: 'x' }]];
            if (/GET_LOCK/.test(sql)) return [[{ locked: 0 }]];
            return [[]];
        });
        await expect(runMigrations({ query } as any, MAIN_MIGRATIONS, 'test')).rejects.toThrow(/lock/);
    });
});
