import fs from 'fs';
import path from 'path';
import mysql, { type Connection, type ConnectionOptions } from 'mysql2/promise';
import logger from './logger';

/**
 * Datenbank-Migrationen für die Main-DB und die Grimoire-DBs.
 *
 * - Dateien: `migrations/<set>/NNN_beschreibung.sql`, Ausführung in Namensreihenfolge,
 *   Protokoll in der Tabelle `_migrations` der jeweiligen DB.
 * - `000_baseline.sql` ist das Basis-Schema (nur `CREATE TABLE IF NOT EXISTS`, `INSERT IGNORE`).
 *   Auf bestehenden DBs ist sie ein No-Op. Auf einer **neuen** DB (Marker-Tabelle fehlt) legt sie
 *   das Schema an, und alle Migrationen bis `@covers-up-to: NNN` werden nur als erledigt markiert.
 * - DDL committet in MariaDB implizit, deshalb laufen Migrationen ohne Transaktion.
 *   **Jede Migration muss wiederholbar sein** (IF EXISTS / IF NOT EXISTS / idempotente Updates).
 * - Ein DB-Lock (`GET_LOCK`) verhindert parallele Ausführung, z. B. bei mehreren Instanzen.
 */

export interface MigrationSet {
    /** Name für Logs und Lock. */
    label: 'main' | 'grimoire';
    dir: string;
    /** Tabelle, deren Fehlen eine neue (leere) DB anzeigt. */
    markerTable: string;
}

const MIGRATIONS_ROOT = path.join(__dirname, '../migrations');

export const MAIN_MIGRATIONS: MigrationSet = { label: 'main', dir: path.join(MIGRATIONS_ROOT, 'main'), markerTable: 'Users' };
export const GRIMOIRE_MIGRATIONS: MigrationSet = { label: 'grimoire', dir: path.join(MIGRATIONS_ROOT, 'grimoire'), markerTable: 'Recipes' };

const CREATE_MIGRATIONS_TABLE = `
    CREATE TABLE IF NOT EXISTS _migrations (
        id INT AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(255) NOT NULL UNIQUE,
        executed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )`;

const BASELINE_PATTERN = /^000_/;

/** Migrationsdateien eines Sets, sortiert. */
export function listMigrationFiles(set: MigrationSet): string[] {
    if (!fs.existsSync(set.dir)) return [];
    return fs.readdirSync(set.dir).filter(f => /^\d{3}_.+\.sql$/.test(f)).sort();
}

const numberOf = (file: string) => Number(file.slice(0, 3));

/** Liest `-- @covers-up-to: NNN` aus der Baseline (Standard: 0). */
export function baselineCoversUpTo(sql: string): number {
    const match = /@covers-up-to:\s*(\d+)/.exec(sql);
    return match ? Number(match[1]) : 0;
}

async function tableExists(connection: Connection, table: string): Promise<boolean> {
    const [rows]: any = await connection.query(
        'SELECT 1 FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1',
        [table],
    );
    return rows.length > 0;
}

/**
 * Führt alle offenen Migrationen eines Sets aus.
 * Erwartet eine Verbindung mit `multipleStatements: true`.
 * @returns Namen der ausgeführten (nicht nur markierten) Migrationen
 */
export async function runMigrations(connection: Connection, set: MigrationSet, dbLabel: string): Promise<string[]> {
    const [dbRows]: any = await connection.query('SELECT DATABASE() AS db');
    const lockName = `tavern_migrations_${set.label}_${dbRows[0]?.db ?? 'unknown'}`.slice(0, 64);
    const [lockRows]: any = await connection.query('SELECT GET_LOCK(?, 60) AS locked', [lockName]);
    if (lockRows[0]?.locked !== 1) throw new Error(`Could not acquire migration lock ${lockName}`);

    try {
        const fresh = !(await tableExists(connection, set.markerTable));
        await connection.query(CREATE_MIGRATIONS_TABLE);

        const [executedRows]: any = await connection.query('SELECT name FROM _migrations');
        const executed = new Set<string>(executedRows.map((r: any) => r.name));

        const files = listMigrationFiles(set);
        const baseline = files.find(f => BASELINE_PATTERN.test(f));
        const coversUpTo = fresh && baseline ? baselineCoversUpTo(fs.readFileSync(path.join(set.dir, baseline), 'utf8')) : -1;

        const applied: string[] = [];
        for (const file of files) {
            if (executed.has(file)) continue;

            if (fresh && file !== baseline && numberOf(file) <= coversUpTo) {
                await connection.query('INSERT IGNORE INTO _migrations (name) VALUES (?)', [file]);
                logger.info(`Migration ${file} marked as applied (covered by baseline)`, { set: set.label, db: dbLabel });
                continue;
            }

            const sql = fs.readFileSync(path.join(set.dir, file), 'utf8');
            try {
                await connection.query(sql);
            } catch (error) {
                logger.error(`Migration ${file} failed`, { set: set.label, db: dbLabel, error });
                throw error;
            }
            await connection.query('INSERT IGNORE INTO _migrations (name) VALUES (?)', [file]);
            applied.push(file);
            logger.info(`Migration ${file} applied`, { set: set.label, db: dbLabel });
        }
        return applied;
    } finally {
        await connection.query('SELECT RELEASE_LOCK(?)', [lockName]).catch(() => undefined);
    }
}

/** Öffnet eine eigene Verbindung (mit multipleStatements) und migriert. */
export async function migrateDatabase(options: ConnectionOptions, set: MigrationSet, dbLabel: string): Promise<string[]> {
    const connection = await mysql.createConnection({ ...options, multipleStatements: true, connectTimeout: 10_000 });
    try {
        return await runMigrations(connection, set, dbLabel);
    } finally {
        await connection.end().catch(() => undefined);
    }
}

/** Grimoire-DB migrieren (beim ersten Pool-Aufbau und beim Anlegen eines Grimoires). */
export const runGrimoireMigrations = (connection: Connection, grimoireId: string) =>
    runMigrations(connection, GRIMOIRE_MIGRATIONS, `grimoire:${grimoireId}`);
