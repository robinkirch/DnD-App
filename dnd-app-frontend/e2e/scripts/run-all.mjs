// Baut das Frontend einmal (nach .next-e2e) und führt dann die E2E-Tests aus: je Browser Test-DBs leeren → Playwright (Seed + Specs).
// Die Browser teilen sich die Test-DB, ein gemeinsamer Lauf würde sich gegenseitig die Daten verändern.
//
//   npm run test:e2e                       nur Chromium (Alltag)
//   npm run test:e2e -- all                alle Browser (chromium, firefox, webkit), vor einem Deployment
//   npm run test:e2e -- --dev              gegen `next dev` statt Build (meldet auch React-Warnungen wie fehlende Keys)
//   npm run test:e2e -- --no-build         letzten Test-Build weiterverwenden (nur Tests geändert)
//   npm run test:e2e -- firefox --grep Inventar   weitere Argumente gehen an Playwright

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const ALL = ['chromium', 'firefox', 'webkit'];

const args = process.argv.slice(2);
const OWN = ['all', '--dev', '--no-build'];
const browsers = args.filter(a => ALL.includes(a));
const passThrough = args.filter(a => !ALL.includes(a) && !OWN.includes(a));
const selected = args.includes('all') ? ALL : browsers.length > 0 ? browsers : ['chromium'];
const dev = args.includes('--dev');

// Werte werden beim Build fest eingebaut. Port = API_PORT in e2e/env.ts
const webEnv = {
    NEXT_DIST_DIR: '.next-e2e',
    NEXT_PUBLIC_API_URL: 'http://localhost:5101/api',
    NEXT_PUBLIC_LOG_LEVEL: 'warn',
    NEXT_PUBLIC_SHOW_PRICING: 'true',
    // Kein Rückfall-Polling bei stehendem Live-Stream: Tests prüfen, dass die Signale ankommen
    NEXT_PUBLIC_LIVE_FALLBACK: 'off',
};

// Vor dem Leeren der DBs: schlägt der Build fehl, bleiben die Testdaten erhalten
if (!dev && !args.includes('--no-build')) {
    console.log('=== Frontend bauen (.next-e2e) ===');
    const build = spawnSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', shell: true, env: { ...process.env, ...webEnv } });
    if (build.status !== 0) process.exit(build.status ?? 1);
}

const results = [];
for (const browser of selected) {
    console.log(`\n=== ${browser}: Test-DBs leeren ===`);
    const reset = spawnSync(process.execPath, [path.join(here, 'reset-db.mjs'), '--confirm'], { cwd: root, stdio: 'inherit' });
    if (reset.status !== 0) {
        results.push({ browser, status: 'Reset fehlgeschlagen' });
        break;
    }
    fs.rmSync(path.join(root, 'e2e', '.state', `browser-console-${browser}.jsonl`), { force: true });

    console.log(`\n=== ${browser}: Playwright ===`);
    const run = spawnSync('npx', ['playwright', 'test', '--project=setup', `--project=${browser}`, ...passThrough], {
        cwd: root,
        stdio: 'inherit',
        shell: true,
        env: { ...process.env, E2E_BROWSER: browser, E2E_DEV: dev ? 'true' : '', E2E_RUN_STARTED_AT: new Date().toISOString() },
    });
    results.push({ browser, status: run.status === 0 ? 'bestanden' : `fehlgeschlagen (Exit ${run.status})` });
}

console.log('\n=== Zusammenfassung ===');
for (const r of results) console.log(`${r.browser.padEnd(10)} ${r.status}   Bericht: e2e/report/${r.browser}  Logs: e2e/logs/log-summary-${r.browser}.md`);
process.exit(results.every(r => r.status === 'bestanden') ? 0 : 1);
