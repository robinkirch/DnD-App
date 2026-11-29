/**
 * Probelauf Schritt 2: Migrationen und Daten-Umzüge auf der Kopie ausführen und das Ergebnis prüfen.
 *
 * Aufruf: npm run probe:migrate
 *
 * Macht genau das, was das Backend in Produktion tut:
 *  - beim Start: Main-Migrationen + Umzug der Benutzer-/Kampagnenbilder,
 *  - beim ersten Zugriff je Grimoire: Grimoire-Migrationen + Bild-Umzug + Umzug der alten JSON-Rechte.
 * Danach ein Bericht: ausgeführte Migrationen, verbliebene Base64-Bilder, Rechte, DM-Konten ohne E-Mail,
 * Warnungen/Fehler aus dem Probe-Log.
 */
import { PROBE_DIRS, probeGrimoireDb, probeMainDb } from './probeEnv';
import { assertGrimoiresPointToTestDb } from './probeGuard';
import fs from 'fs';
import path from 'path';
import mysql from 'mysql2/promise';

async function main() {
    await assertGrimoiresPointToTestDb();

    // Erst jetzt die Backend-Module laden (config liest die oben gesetzte Umgebung)
    const { mainDbConfig } = await import('../../config.js');
    const { MAIN_MIGRATIONS, migrateDatabase } = await import('../../MigrationManager.js');
    const { migrateMainImages } = await import('../../services/imageMigration.js');
    const { mainPool, getGrimoirePoolUnchecked, closeAllPools } = await import('../../grimoirePoolManager.js');

    const started = Date.now();
    let failed = false;
    try {
        console.log('[probe] Main-DB: Migrationen …');
        const applied = await migrateDatabase(mainDbConfig, MAIN_MIGRATIONS, 'main');
        console.log(`[probe] Main-DB: ${applied.length ? applied.join(', ') : 'bereits aktuell'}`);
        console.log('[probe] Main-DB: Bild-Umzug …');
        await migrateMainImages(mainPool);

        const [grimoires]: any = await mainPool.query('SELECT id, name FROM Grimoires');
        for (const g of grimoires) {
            process.stdout.write(`[probe] Grimoire "${g.name}": Migrationen, Bilder, Rechte … `);
            try {
                await getGrimoirePoolUnchecked(g.id);
                console.log('ok');
            } catch (error) {
                failed = true;
                console.log(`FEHLER: ${(error as Error).message}`);
            }
        }
    } finally {
        await closeAllPools().catch(() => undefined);
    }

    await report();
    console.log(`\n[probe] Dauer: ${Math.round((Date.now() - started) / 1000)} s`);
    if (failed) {
        console.log('[probe] Mindestens ein Grimoire ist fehlgeschlagen – Details in logs-probe/.');
        process.exit(1);
    }
    console.log('[probe] Weiter mit: npm run probe:login -- <username> [--email]   und danach   npm run probe:start');
}

async function scalar(conn: mysql.Connection, sql: string): Promise<string> {
    try {
        const [[row]]: any = await conn.query(sql);
        return String(Object.values(row)[0]);
    } catch {
        return '–';
    }
}

async function columnExists(conn: mysql.Connection, table: string, column: string): Promise<boolean> {
    const [rows]: any = await conn.query(
        'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, column]);
    return rows.length > 0;
}

/** Zeilen mit altem Base64-Bild, die noch keinen Datei-Schlüssel haben. */
async function pendingImages(conn: mysql.Connection, table: string, from: string, to: string): Promise<string> {
    if (!(await columnExists(conn, table, from)) || !(await columnExists(conn, table, to))) return '–';
    return scalar(conn, `SELECT COUNT(*) FROM \`${table}\` WHERE \`${to}\` IS NULL AND \`${from}\` IS NOT NULL AND \`${from}\` <> ''`);
}

function countFiles(dir: string): number {
    if (!fs.existsSync(dir)) return 0;
    let n = 0;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        n += entry.isDirectory() ? countFiles(path.join(dir, entry.name)) : 1;
    }
    return n;
}

async function report() {
    const main = await mysql.createConnection({ ...probeMainDb, connectTimeout: 15_000 });
    const grim = await mysql.createConnection({ ...probeGrimoireDb, connectTimeout: 15_000 });
    try {
        console.log('\n================ Bericht ================');
        const [mainMig]: any = await main.query('SELECT name FROM _migrations ORDER BY name');
        const [grimMig]: any = await grim.query('SELECT name FROM _migrations ORDER BY name');
        console.log(`Migrationen Main:     ${mainMig.map((m: any) => m.name).join(', ')}`);
        console.log(`Migrationen Grimoire: ${grimMig.map((m: any) => m.name).join(', ')}`);

        console.log('\nNoch nicht umgezogene Bilder (sollte überall 0 sein):');
        const checks: [mysql.Connection, string, string, string, string][] = [
            [main, 'Main', 'Users', 'avatar', 'avatarKey'],
            [main, 'Main', 'Campaigns', 'image', 'imageKey'], // Kampagnenbilder aus Main und Grimoire landen hier
            [grim, 'Grimoire', 'Recipes', 'image', 'imageKey'],
            [grim, 'Grimoire', 'Monsters', 'image', 'imageKey'],
            [grim, 'Grimoire', 'Notes', 'image', 'imageKey'],
            [grim, 'Grimoire', 'Users', 'characterImage', 'characterImageKey'],
        ];
        for (const [conn, label, table, from, to] of checks) {
            console.log(`  ${label.padEnd(8)} ${`${table}.${from}`.padEnd(26)} ${await pendingImages(conn, table, from, to)}`);
        }
        console.log(`  Bilddateien in uploads-probe: ${countFiles(PROBE_DIRS.uploads)}`);

        console.log('\nSpieler-Rechte:');
        console.log(`  Kampagnen mit altem JSON (bleibt als Rückfallebene erhalten): ${await scalar(grim, "SELECT COUNT(*) FROM Campaigns WHERE userPermissions IS NOT NULL AND userPermissions NOT IN ('', '{}', 'null')")}`);
        console.log(`  PlayerPermissions:         ${await scalar(grim, 'SELECT COUNT(*) FROM PlayerPermissions')}`);
        console.log(`  PlayerCategoryPermissions: ${await scalar(grim, 'SELECT COUNT(*) FROM PlayerCategoryPermissions')}`);
        console.log(`  PlayerRecipePermissions:   ${await scalar(grim, 'SELECT COUNT(*) FROM PlayerRecipePermissions')}`);

        console.log('\nKonten:');
        console.log(`  Accounts gesamt:                   ${await scalar(main, 'SELECT COUNT(*) FROM Users')}`);
        console.log(`  DM-Accounts ohne bestätigte E-Mail: ${await scalar(main, "SELECT COUNT(*) FROM Users WHERE LOWER(role) = 'dm' AND (email IS NULL OR email = '')")}`
            + '  (sehen nach dem Umstieg die Sperrseite, bis sie eine Adresse bestätigen)');

        console.log('\nLog (logs-probe):');
        const entries: { level: string; message: string; table?: string; grimoireId?: string }[] = [];
        if (fs.existsSync(PROBE_DIRS.logs)) {
            for (const file of fs.readdirSync(PROBE_DIRS.logs).filter(f => /^app-.*\.log$/.test(f))) {
                for (const line of fs.readFileSync(path.join(PROBE_DIRS.logs, file), 'utf8').split('\n')) {
                    if (!line.trim()) continue;
                    try { entries.push(JSON.parse(line)); } catch { /* Zeile ohne JSON ignorieren */ }
                }
            }
        }
        for (const level of ['error', 'warn']) {
            const hits = entries.filter(e => e.level === level);
            const grouped = new Map<string, number>();
            for (const e of hits) {
                const key = `${e.message}${e.table ? ` [${e.table}]` : ''}`;
                grouped.set(key, (grouped.get(key) ?? 0) + 1);
            }
            console.log(`  ${level === 'error' ? 'Fehler' : 'Warnungen'}: ${hits.length}`);
            for (const [message, n] of [...grouped].slice(0, 10)) console.log(`   - ${n}× ${message}`);
        }
    } finally {
        await main.end().catch(() => undefined);
        await grim.end().catch(() => undefined);
    }
}

main().then(() => process.exit(0)).catch(error => {
    console.error(`[probe] FEHLER: ${(error as Error).message}`);
    process.exit(1);
});
