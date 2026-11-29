/**
 * Umgebung für den Probelauf (Migration einer Kopie der Produktionsdaten).
 *
 * MUSS als erster Import eines Probe-Skripts stehen: setzt die Variablen, bevor `config.ts` geladen wird.
 *
 * - Datenbanken: aus `.env.test` (Test-Main-DB + Test-Grimoire-DB). Achtung: `npm run test:e2e` im Frontend
 *   leert genau diese Datenbanken, also während eines Probelaufs keine E2E-Tests starten.
 * - `config.ts` lädt danach zusätzlich die normale `.env`, überschreibt aber nichts, was hier gesetzt ist.
 *   Darum werden alle Werte, die nie aus der Produktion kommen dürfen (Mail, Uploads, Logs, URLs), hier explizit gesetzt.
 * - Schutz vor der Produktion: siehe unten und probeImport.ts.
 * Zugangsdaten werden nie ausgegeben.
 */
import fs from 'fs';
import path from 'path';

export const BACKEND_DIR = path.resolve(__dirname, '../../..');
export const PROBE_ENV_FILE = path.join(BACKEND_DIR, process.env.PROBE_ENV_FILE || '.env.test');

export const PROBE_PORTS = { backend: 5201, frontend: 9202 } as const;

export const PROBE_DIRS = {
    uploads: path.join(BACKEND_DIR, 'uploads-probe'),
    logs: path.join(BACKEND_DIR, 'logs-probe'),
    outbox: path.join(BACKEND_DIR, 'mail-outbox-probe'),
} as const;

if (!fs.existsSync(PROBE_ENV_FILE)) {
    console.error(`[probe] ${path.basename(PROBE_ENV_FILE)} fehlt – Test-Datenbanken nicht konfiguriert.`);
    process.exit(1);
}

process.loadEnvFile(PROBE_ENV_FILE);

const overrides: Record<string, string> = {
    NODE_ENV: 'development',
    PORT: String(PROBE_PORTS.backend),
    PUBLIC_URL: `http://localhost:${PROBE_PORTS.backend}`,
    FRONTEND_URL: `http://localhost:${PROBE_PORTS.frontend}`,
    CORS_ORIGINS: `http://localhost:${PROBE_PORTS.frontend}`,
    UPLOAD_DIR: PROBE_DIRS.uploads,
    LOG_DIR: PROBE_DIRS.logs,
    LOG_LEVEL: 'info',
    DB_MIGRATE_ON_START: 'true',
    API_DOCS: 'true',
    // Nie echte Mails verschicken
    MAIL_TRANSPORT: 'outbox',
    MAIL_OUTBOX_DIR: PROBE_DIRS.outbox,
    SMTP_HOST: '',
    SMTP_USER: '',
    SMTP_PASSWORD: '',
};
Object.assign(process.env, overrides);

/** Zugang zur Test-Grimoire-DB (wie im E2E-Reset). */
export const probeGrimoireDb = {
    host: (process.env.GRIMOIRE_DB_HOSTS || process.env.DB_HOST || '').split(',')[0].trim(),
    port: Number(process.env.GRIMOIRE_DB_PORT || process.env.DB_PORT || 3306),
    user: process.env.GRIMOIRE_DB_USER || process.env.DB_USER || '',
    password: process.env.GRIMOIRE_DB_PASSWORD || process.env.DB_PASSWORD || '',
    database: process.env.TEST_GRIMOIRE_DATABASE || '',
};

export const probeMainDb = {
    host: process.env.DB_HOST || '',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || '',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_DATABASE || '',
};

// --- Schutz ---
// Gegen die Produktion schützt probeImport.ts: Es vergleicht die Ziel-DBs mit der Quell-DB aus dem Dump-Kopf
// und mit den Grimoire-DBs aus den Connection-Strings im Dump. Zusätzlich optional:
// PROBE_PROTECTED_DATABASES=<db1>,<db2> in der Test-Konfiguration (diese Namen sind als Ziel immer verboten).
export const protectedDatabases = (process.env.PROBE_PROTECTED_DATABASES || '')
    .split(',').map(v => v.trim().toLowerCase()).filter(Boolean);
if (protectedDatabases.includes(probeMainDb.database.toLowerCase()) || protectedDatabases.includes(probeGrimoireDb.database.toLowerCase())) {
    console.error('[probe] ABBRUCH: Eine Test-DB steht in PROBE_PROTECTED_DATABASES.');
    process.exit(1);
}
if (!probeMainDb.database || !probeGrimoireDb.database) {
    console.error('[probe] ABBRUCH: DB_DATABASE oder TEST_GRIMOIRE_DATABASE fehlt in der Test-Konfiguration.');
    process.exit(1);
}
if (probeMainDb.host.toLowerCase() === probeGrimoireDb.host.toLowerCase()
    && probeMainDb.database.toLowerCase() === probeGrimoireDb.database.toLowerCase()) {
    console.error('[probe] ABBRUCH: Test-Main-DB und Test-Grimoire-DB sind dieselbe Datenbank.');
    process.exit(1);
}

/** Connection-String im Format der Tabelle Grimoires für die Test-Grimoire-DB. */
export function probeGrimoireConnectionString(): string {
    const g = probeGrimoireDb;
    return `Server=${g.host};Port=${g.port};User Id=${g.user};Password=${g.password};Database=${g.database}`;
}
