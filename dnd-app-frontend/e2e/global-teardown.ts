import fs from 'node:fs';
import path from 'node:path';
import { BACKEND_LOG_DIR } from './env';

/**
 * Wertet nach dem Lauf die Backend-Logs (JSON-Zeilen von Winston in `logs-test/`) und die
 * mitgeschnittene Browser-Konsole aus. Ergebnis: Zusammenfassung in der Konsole und
 * `e2e/logs/log-summary-<browser>.md` (nicht in `e2e/report/`, den leert der HTML-Reporter).
 */

interface LogLine {
    level: string;
    message: string;
    timestamp: string;
    requestId?: string;
    path?: string;
    status?: number;
    durationMs?: number;
    error?: { message?: string; stack?: string } | string;
    [key: string]: unknown;
}

/** Winston schreibt lokale Zeit „YYYY-MM-DD HH:mm:ss“. */
const parseTimestamp = (ts: string) => new Date(ts.replace(' ', 'T'));

function readBackendLogs(since: Date): LogLine[] {
    if (!fs.existsSync(BACKEND_LOG_DIR)) return [];
    const files = fs.readdirSync(BACKEND_LOG_DIR).filter(f => /^app-.*\.log$/.test(f));
    const lines: LogLine[] = [];
    for (const file of files) {
        for (const raw of fs.readFileSync(path.join(BACKEND_LOG_DIR, file), 'utf8').split('\n')) {
            if (!raw.trim()) continue;
            try {
                const line = JSON.parse(raw) as LogLine;
                // 1 s Puffer (Sekundengenauigkeit der Log-Zeitstempel)
                if (parseTimestamp(line.timestamp).getTime() >= since.getTime() - 1000) lines.push(line);
            } catch { /* keine JSON-Zeile */ }
        }
    }
    return lines.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

const errorText = (e: LogLine['error']) => (typeof e === 'string' ? e : e?.message ?? '');

export default async function globalTeardown() {
    const since = new Date(process.env.E2E_RUN_STARTED_AT ?? Date.now());
    const logs = readBackendLogs(since);

    const requests = logs.filter(l => typeof l.status === 'number');
    const serverErrors = logs.filter(l => l.level === 'error');
    const warnings = logs.filter(l => l.level === 'warn');
    const slow = requests.filter(l => (l.durationMs ?? 0) > 1500);

    const browserName = process.env.E2E_BROWSER ?? 'chromium';
    const consoleFile = path.join(__dirname, '.state', `browser-console-${browserName}.jsonl`);
    const browser = fs.existsSync(consoleFile)
        ? fs.readFileSync(consoleFile, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l) as { test: string; type: string; text: string })
        : [];

    const out: string[] = [];
    out.push(`# Log-Auswertung E2E-Lauf ${browserName} (${since.toLocaleString('de-DE')})`, '');
    out.push(`- Backend-Logzeilen: ${logs.length}, Requests: ${requests.length}`);
    out.push(`- Fehler (error): ${serverErrors.length}, Warnungen (warn): ${warnings.length}, langsame Requests (>1,5 s): ${slow.length}`);
    out.push(`- Browser-Konsole: ${browser.length} Meldungen (${browser.filter(b => b.type === 'pageerror').length} unbehandelte Fehler)`, '');

    const section = (title: string, rows: LogLine[]) => {
        if (rows.length === 0) return;
        out.push(`## ${title}`, '');
        for (const l of rows.slice(0, 80)) {
            const err = errorText(l.error);
            out.push(`- \`${l.timestamp}\` ${l.message}${l.status ? ` (${l.status})` : ''}${err ? ` – ${err}` : ''}${l.requestId ? ` · requestId ${l.requestId}` : ''}`);
        }
        if (rows.length > 80) out.push(`- … ${rows.length - 80} weitere`);
        out.push('');
    };
    section('Backend: Fehler', serverErrors);
    section('Backend: Warnungen (inkl. 4xx)', warnings);
    section('Backend: langsame Requests', slow);

    if (browser.length > 0) {
        out.push('## Browser-Konsole', '');
        for (const b of browser.slice(0, 80)) out.push(`- [${b.type}] ${b.test}: ${b.text.slice(0, 300)}`);
        out.push('');
    }

    const report = out.join('\n');
    const reportDir = path.join(__dirname, 'logs');
    fs.mkdirSync(reportDir, { recursive: true });
    fs.writeFileSync(path.join(reportDir, `log-summary-${browserName}.md`), report);
    console.log(`\n${report}\n→ e2e/logs/log-summary-${browserName}.md`);
}
