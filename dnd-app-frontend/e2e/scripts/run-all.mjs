// Führt die E2E-Tests je Browser nacheinander aus: Test-DBs leeren → Playwright (Seed + Specs) → nächster Browser.
// Die Browser teilen sich die Test-DB, ein gemeinsamer Lauf würde sich gegenseitig die Daten verändern.
//
//   npm run test:e2e                       alle Browser (chromium, firefox, webkit)
//   npm run test:e2e -- chromium           nur Chromium
//   npm run test:e2e -- firefox --grep Inventar   weitere Argumente gehen an Playwright

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const ALL = ['chromium', 'firefox', 'webkit'];

const args = process.argv.slice(2);
const browsers = args.filter(a => ALL.includes(a));
const passThrough = args.filter(a => !ALL.includes(a));
const selected = browsers.length > 0 ? browsers : ALL;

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
        env: { ...process.env, E2E_BROWSER: browser, E2E_RUN_STARTED_AT: new Date().toISOString() },
    });
    results.push({ browser, status: run.status === 0 ? 'bestanden' : `fehlgeschlagen (Exit ${run.status})` });
}

console.log('\n=== Zusammenfassung ===');
for (const r of results) console.log(`${r.browser.padEnd(10)} ${r.status}   Bericht: e2e/report/${r.browser}  Logs: e2e/logs/log-summary-${r.browser}.md`);
process.exit(results.every(r => r.status === 'bestanden') ? 0 : 1);
