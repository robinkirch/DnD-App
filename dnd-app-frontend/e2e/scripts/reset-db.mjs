// Leert die Test-Datenbanken (Main + Grimoire) vor einem E2E-Lauf: alle Tabellen werden gelöscht.
// Die Schemas legen danach die Backend-Migrationen neu an (Main beim Start, Grimoire beim Anlegen).
//
// Zugangsdaten kommen ausschließlich aus `../dnd-app-backend/.env.test` und werden nie ausgegeben.
// Schutz: läuft nur mit dem Argument --confirm (setzt `npm run test:e2e`).

import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, '../../../dnd-app-backend');

if (!process.argv.includes('--confirm')) {
    console.error('[reset-db] Abgebrochen: nur mit --confirm (npm run test:e2e).');
    process.exit(1);
}


process.loadEnvFile(path.join(backendDir, '.env.test'));
const env = process.env;
const require = createRequire(path.join(backendDir, 'package.json'));
const mysql = require('mysql2/promise');

const targets = [
    {
        label: 'main',
        host: env.DB_HOST, port: Number(env.DB_PORT || 3306), user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_DATABASE,
    },
    {
        label: 'grimoire',
        host: (env.GRIMOIRE_DB_HOSTS || env.DB_HOST).split(',')[0].trim(),
        port: Number(env.GRIMOIRE_DB_PORT || env.DB_PORT || 3306),
        user: env.GRIMOIRE_DB_USER || env.DB_USER,
        password: env.GRIMOIRE_DB_PASSWORD || env.DB_PASSWORD,
        database: env.TEST_GRIMOIRE_DATABASE,
    },
];

// Bilddateien des vorigen Laufs (Backend: UPLOAD_DIR=uploads-test, siehe playwright.config.ts)
import fs from 'node:fs';
fs.rmSync(path.join(backendDir, 'uploads-test'), { recursive: true, force: true });
console.log('[reset-db] uploads-test geleert');
// Mails des vorigen Laufs (Backend: MAIL_TRANSPORT=outbox, MAIL_OUTBOX_DIR=mail-outbox-test)
fs.rmSync(path.join(backendDir, 'mail-outbox-test'), { recursive: true, force: true });
console.log('[reset-db] mail-outbox-test geleert');

for (const { label, ...cfg } of targets) {
    if (!cfg.database) throw new Error(`[reset-db] Datenbankname für ${label} fehlt in .env.test`);
    const conn = await mysql.createConnection({ ...cfg, connectTimeout: 15000 });
    const [tables] = await conn.query(
        "SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE'");
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const { t } of tables) await conn.query(`DROP TABLE IF EXISTS \`${t}\``);
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');
    await conn.end();
    console.log(`[reset-db] ${label} (${cfg.database}): ${tables.length} Tabellen gelöscht`);
}
