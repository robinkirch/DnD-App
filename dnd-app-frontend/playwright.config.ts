import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';

/**
 * E2E-Tests gegen Backend + Frontend mit der Test-Datenbank.
 *
 * Start: `npm run test:e2e` → e2e/scripts/run-all.mjs: Frontend bauen, Test-DBs leeren, Seed, Tests in Chromium.
 * Alle Browser nacheinander: `npm run test:e2e -- all`.
 * - Backend: `../dnd-app-backend` mit `.env.test` auf Port 5101, Logs in `logs-test/`.
 * - Frontend: fertiger Build aus `.next-e2e` über server.js auf Port 9102 (mit `--dev`: `next dev`).
 * - Projekt „setup“ befüllt die DB über die API (e2e/seed.setup.ts), danach laufen die Tests seriell.
 * - Nach dem Lauf wertet e2e/global-teardown.ts die Backend-Logs aus.
 */

import { API_PORT, API_URL, BACKEND_DIR, WEB_PORT, WEB_URL } from './e2e/env';

// Zugangsdaten der Test-DB (für den Connection-String des Test-Grimoires). Werden nirgends ausgegeben.
process.loadEnvFile(path.join(BACKEND_DIR, '.env.test'));
process.env.E2E_RUN_STARTED_AT ??= new Date().toISOString();

/** Aktueller Browser (setzt run-all.mjs); bestimmt Bericht- und Ergebnisordner. */
const BROWSER = process.env.E2E_BROWSER ?? 'chromium';

export default defineConfig({
    testDir: './e2e',
    outputDir: `./e2e/test-results/${BROWSER}`,
    fullyParallel: false,
    workers: 1, // gemeinsame Test-DB → seriell
    retries: 0,
    timeout: 60_000,
    expect: { timeout: 10_000 },
    reporter: [['list'], ['html', { outputFolder: `e2e/report/${BROWSER}`, open: 'never' }]],
    globalTeardown: './e2e/global-teardown.ts',
    use: {
        baseURL: WEB_URL,
        locale: 'de-DE',
        trace: 'retain-on-failure',
        screenshot: 'only-on-failure',
        video: 'off',
    },
    projects: [
        { name: 'setup', testMatch: /seed\.setup\.ts/ },
        // Je Browser ein Projekt. Sie teilen sich die Test-DB und laufen daher nie gemeinsam,
        // sondern nacheinander mit frischem Seed (run-all.mjs).
        { name: 'chromium', testMatch: /.*\.spec\.ts/, use: { ...devices['Desktop Chrome'] }, dependencies: ['setup'] },
        { name: 'firefox', testMatch: /.*\.spec\.ts/, use: { ...devices['Desktop Firefox'] }, dependencies: ['setup'] },
        { name: 'webkit', testMatch: /.*\.spec\.ts/, use: { ...devices['Desktop Safari'] }, dependencies: ['setup'] },
    ],
    webServer: [
        {
            // Backend frisch bauen und mit .env.test starten. Prozess-Variablen haben Vorrang vor der Datei.
            command: 'npm run build && node --env-file=.env.test dist/index.js',
            cwd: BACKEND_DIR,
            url: `${API_URL}/health`,
            reuseExistingServer: false,
            timeout: 240_000,
            stdout: 'ignore',
            stderr: 'pipe',
            env: {
                PORT: String(API_PORT),
                NODE_ENV: 'test',
                CORS_ORIGINS: WEB_URL,
                LOG_DIR: 'logs-test',
                UPLOAD_DIR: 'uploads-test',
                LOG_LEVEL: 'info',
                DB_MIGRATE_ON_START: 'true',
                AUTH_RATE_LIMIT: '10000',
                LOGIN_RATE_LIMIT_PER_ACCOUNT: '10000',
                LOGIN_RATE_LIMIT_PER_IP: '10000',
                RECOVERY_RATE_LIMIT_PER_HOUR: '10000',
                // Mails als JSON-Dateien statt Versand (e2e/fixtures/mail.ts liest sie)
                MAIL_TRANSPORT: 'outbox',
                MAIL_OUTBOX_DIR: 'mail-outbox-test',
                FRONTEND_URL: WEB_URL,
                API_DOCS: 'false',
                PUBLIC_URL: `http://localhost:${API_PORT}`,
            },
        },
        {
            command: process.env.E2E_DEV ? `npx next dev -p ${WEB_PORT}` : 'node server.js',
            url: `${WEB_URL}/login`,
            reuseExistingServer: false,
            timeout: 240_000,
            stdout: 'ignore',
            stderr: 'pipe',
            env: {
                NODE_ENV: process.env.E2E_DEV ? 'development' : 'production',
                PORT: String(WEB_PORT),
                NEXT_DIST_DIR: process.env.E2E_DEV ? '.next' : '.next-e2e',
                NEXT_PUBLIC_API_URL: API_URL,
                NEXT_PUBLIC_LOG_LEVEL: 'warn',
                NEXT_PUBLIC_LIVE_FALLBACK: 'off',
            },
        },
    ],
});
