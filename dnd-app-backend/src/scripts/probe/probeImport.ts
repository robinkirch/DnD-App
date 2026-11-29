/**
 * Probelauf Schritt 1: Dumps der Produktion in die Test-DBs einspielen.
 *
 * Aufruf: npm run probe:import -- --main <dump-main.sql> --grimoire <dump-grimoire.sql> --confirm
 *
 * Ablauf:
 *  1. Schutz: Die Quell-DB steht im Dump-Kopf (phpMyAdmin "-- Datenbank: `x`", mysqldump "Database: x").
 *     Ist sie gleich der Ziel-DB, wird abgebrochen (ohne erkennbare Quelle nur mit --skip-source-check).
 *  2. Test-Main-DB leeren und den Main-Dump statementweise einspielen. `USE`, `CREATE/DROP DATABASE` werden
 *     übersprungen, `DELIMITER` führt zum Abbruch – nichts soll in einer anderen Datenbank landen.
 *  3. Die Grimoire-DBs aus den Connection-Strings (= Produktion) dürfen nicht die Test-Grimoire-DB sein, sonst Abbruch.
 *     Danach SOFORT alle `Grimoires.connection_string` auf die Test-Grimoire-DB umbiegen
 *     (sonst würde das Backend die Produktions-Grimoires migrieren).
 *  4. Erst jetzt die Test-Grimoire-DB leeren und den Grimoire-Dump einspielen (ebenfalls mit Quell-Prüfung).
 *     (Ausnahme --allow-same-grimoire-db: nur für Dumps aus der Test-Umgebung selbst.)
 *  5. Ordner des vorigen Probelaufs (uploads-probe, logs-probe, mail-outbox-probe) leeren.
 */
import { BACKEND_DIR, PROBE_DIRS, probeGrimoireConnectionString, probeGrimoireDb, probeMainDb } from './probeEnv';
import fs from 'fs';
import path from 'path';
import readline from 'readline';
import mysql from 'mysql2/promise';
import { parseConnectionString } from '../../util';

type Db = typeof probeMainDb;

function arg(name: string): string | undefined {
    const i = process.argv.indexOf(name);
    return i >= 0 ? process.argv[i + 1] : undefined;
}

function resolveDump(value: string | undefined, label: string): string {
    if (!value) {
        console.error(`[probe] Fehlender Parameter --${label} <datei.sql>`);
        process.exit(1);
    }
    const file = path.isAbsolute(value) ? value : path.resolve(process.cwd(), value);
    if (!fs.existsSync(file)) {
        console.error(`[probe] Datei nicht gefunden: ${file}`);
        process.exit(1);
    }
    return file;
}

async function connect(db: Db) {
    return mysql.createConnection({ ...db, connectTimeout: 15_000, multipleStatements: false });
}

async function wipe(conn: mysql.Connection, label: string) {
    const [tables]: any = await conn.query(
        "SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'");
    const [views]: any = await conn.query(
        "SELECT TABLE_NAME AS t FROM information_schema.VIEWS WHERE TABLE_SCHEMA = DATABASE()");
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const { t } of views) await conn.query(`DROP VIEW IF EXISTS \`${t}\``);
    for (const { t } of tables) await conn.query(`DROP TABLE IF EXISTS \`${t}\``);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    console.log(`[probe] ${label}: ${tables.length} Tabellen gelöscht`);
}

/** Quell-Datenbank aus dem Kopf eines phpMyAdmin- oder mysqldump-Exports. */
async function sourceDatabase(file: string): Promise<string | null> {
    const fd = fs.openSync(file, 'r');
    const buffer = Buffer.alloc(64 * 1024);
    let head: string;
    try {
        head = buffer.subarray(0, fs.readSync(fd, buffer, 0, buffer.length, 0)).toString('utf8');
    } finally {
        fs.closeSync(fd);
    }
    for (const line of head.split(/\r?\n/).slice(0, 60)) {
        const m = /^--\s*(?:Datenbank|Database):\s*`?([^`\s]+)`?/i.exec(line) ?? /Database:\s*`?([^`\s]+)`?\s*$/i.exec(line);
        if (m) return m[1];
    }
    return null;
}

async function assertSourceIsNotTarget(file: string, target: string, label: string) {
    const source = await sourceDatabase(file);
    if (!source) {
        if (process.argv.includes('--skip-source-check')) {
            console.warn(`[probe] ${label}: Quell-DB im Dump nicht erkennbar – Prüfung übersprungen (--skip-source-check).`);
            return;
        }
        console.error(`[probe] ABBRUCH: ${label}-Dump nennt keine Quell-Datenbank. Prüfen und ggf. mit --skip-source-check erneut starten.`);
        process.exit(1);
    }
    if (source.toLowerCase() === target.toLowerCase()) {
        console.error(`[probe] ABBRUCH: ${label}-Dump stammt aus derselben Datenbank, die geleert werden soll.`);
        process.exit(1);
    }
    console.log(`[probe] ${label}: Dump aus Quell-DB "${source}"`);
}

const SKIP = /^(USE\s|CREATE\s+(DATABASE|SCHEMA)\b|DROP\s+(DATABASE|SCHEMA)\b)/i;

/** Spielt einen mysqldump-/phpMyAdmin-Export statementweise ein (Statements enden mit ";" am Zeilenende). */
async function importDump(conn: mysql.Connection, file: string, label: string) {
    // Wichtig: alles Asynchrone VOR createInterface erledigen. readline liest sofort los; Zeilen, die vor
    // dem Start der for-await-Schleife anfallen, gehen sonst verloren (bzw. die Schleife hängt).
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    // MariaDB: CHECK-Constraints (z. B. json_valid) beim Einspielen aussetzen, wie die Fremdschlüssel
    await conn.query('SET SESSION check_constraint_checks = 0').catch(() => undefined);
    const rl = readline.createInterface({ input: fs.createReadStream(file, 'utf8'), crlfDelay: Infinity });
    let buffer = '';
    let statements = 0;
    let skipped = 0;
    let lineNo = 0;

    for await (const rawLine of rl) {
        lineNo++;
        const line = lineNo === 1 ? rawLine.replace(/^﻿/, '') : rawLine;
        const trimmed = line.trim();
        if (!buffer) {
            if (trimmed === '' || trimmed.startsWith('--') || trimmed.startsWith('#')) continue;
            if (/^DELIMITER\s/i.test(trimmed)) {
                throw new Error(`${label}: DELIMITER in Zeile ${lineNo} (Trigger/Prozeduren) wird nicht unterstützt.`);
            }
        }
        buffer += (buffer ? '\n' : '') + line;
        if (!trimmed.endsWith(';')) continue;

        const statement = buffer;
        buffer = '';
        const head = statement.replace(/^\/\*!\d+\s*/, '').trimStart();
        if (SKIP.test(head)) {
            skipped++;
            console.log(`[probe] ${label}: übersprungen (Zeile ${lineNo}): ${head.split(/\s+/).slice(0, 2).join(' ')} …`);
            continue;
        }
        if (process.env.PROBE_DEBUG) console.log(`[probe] ${label}: Zeile ${lineNo}: ${head.slice(0, 80).replace(/\s+/g, ' ')}`);
        try {
            await conn.query(statement);
        } catch (error) {
            throw new Error(`${label}: Fehler bei Statement endend in Zeile ${lineNo}: ${(error as Error).message}`);
        }
        statements++;
        if (statements % 200 === 0) process.stdout.write(`\r[probe] ${label}: ${statements} Statements …`);
    }
    if (buffer.trim()) throw new Error(`${label}: Dump endet mitten in einem Statement.`);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    await conn.query('SET SESSION check_constraint_checks = 1').catch(() => undefined);
    process.stdout.write('\n');
    console.log(`[probe] ${label}: ${statements} Statements eingespielt, ${skipped} übersprungen`);
}

async function count(conn: mysql.Connection, table: string): Promise<string> {
    try {
        const [[row]]: any = await conn.query(`SELECT COUNT(*) AS n FROM \`${table}\``);
        return String(row.n);
    } catch {
        return '–';
    }
}

async function main() {
    if (!process.argv.includes('--confirm')) {
        console.error('[probe] Abgebrochen: Die Test-DBs werden komplett geleert. Mit --confirm bestätigen.');
        process.exit(1);
    }
    const mainDump = resolveDump(arg('--main'), 'main');
    const grimoireDump = resolveDump(arg('--grimoire'), 'grimoire');

    const mainConn = await connect(probeMainDb);
    const grimConn = await connect(probeGrimoireDb);
    try {
        await assertSourceIsNotTarget(mainDump, probeMainDb.database, 'Main');
        await assertSourceIsNotTarget(grimoireDump, probeGrimoireDb.database, 'Grimoire');

        await wipe(mainConn, 'Test-Main-DB');
        await importDump(mainConn, mainDump, 'Main');

        // Schritt 3 direkt nach dem Main-Import: Grimoire-Zugänge auf die Test-DB umbiegen
        const [grimoires]: any = await mainConn.query('SELECT id, connection_string FROM Grimoires');
        const liveDatabases = new Set<string>();
        for (const g of grimoires) {
            const db = parseConnectionString(String(g.connection_string ?? '')).database;
            if (db) liveDatabases.add(db);
        }
        const testDb = probeGrimoireDb.database.toLowerCase();
        const liveNames = [...liveDatabases].map(d => d.toLowerCase());
        // --allow-same-grimoire-db: nur für Dumps, die selbst aus der Test-Umgebung stammen
        if (liveNames.includes(testDb) && !process.argv.includes('--allow-same-grimoire-db')) {
            // Test-Grimoire-DB ist eine Produktions-Grimoire-DB → nichts leeren
            await mainConn.execute('UPDATE Grimoires SET connection_string = ?', ['Server=invalid.probe;Database=invalid']);
            console.error('[probe] ABBRUCH: Die Test-Grimoire-DB ist eine der Produktions-Grimoire-DBs aus dem Dump. Grimoire-Zugänge wurden unbrauchbar gemacht.');
            process.exit(1);
        }
        await mainConn.execute('UPDATE Grimoires SET connection_string = ?', [probeGrimoireConnectionString()]);
        console.log(`[probe] ${grimoires.length} Grimoire(s) auf die Test-Grimoire-DB umgestellt`);
        if (liveDatabases.size > 1) {
            console.warn(`[probe] WARNUNG: Die Grimoires nutzen in Produktion ${liveDatabases.size} verschiedene Datenbanken. `
                + 'Alle zeigen jetzt auf dieselbe Test-DB – nur das Grimoire aus dem eingespielten Dump hat passende Daten.');
        }

        await wipe(grimConn, 'Test-Grimoire-DB');
        await importDump(grimConn, grimoireDump, 'Grimoire');

        for (const dir of Object.values(PROBE_DIRS)) fs.rmSync(dir, { recursive: true, force: true });
        console.log('[probe] uploads-probe, logs-probe, mail-outbox-probe geleert');

        console.log('\n[probe] Inhalt nach dem Import:');
        for (const t of ['Users', 'Campaigns', 'CampaignPlayers', 'Grimoires']) console.log(`  Main     ${t.padEnd(16)} ${await count(mainConn, t)}`);
        for (const t of ['Users', 'Campaigns', 'Recipes', 'InventoryItems', 'Monsters', 'Notes', 'Quests', 'Logs']) {
            console.log(`  Grimoire ${t.padEnd(16)} ${await count(grimConn, t)}`);
        }
        console.log(`\n[probe] Fertig. Weiter mit: npm run probe:migrate   (im Ordner ${path.basename(BACKEND_DIR)})`);
    } finally {
        await mainConn.end().catch(() => undefined);
        await grimConn.end().catch(() => undefined);
    }
}

main().then(() => process.exit(0)).catch(error => {
    console.error(`[probe] FEHLER: ${(error as Error).message}`);
    process.exit(1);
});
