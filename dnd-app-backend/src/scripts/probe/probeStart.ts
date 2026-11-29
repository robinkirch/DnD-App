/**
 * Probelauf Schritt 4: Backend (Port 5201) und Frontend (Port 9202) gegen die migrierte Kopie starten.
 *
 * Aufruf: npm run probe:start   → danach http://localhost:9202 öffnen. Beenden mit Strg+C.
 *
 * Mails landen als Dateien in mail-outbox-probe/, Bilder in uploads-probe/, Logs in logs-probe/.
 */
import { BACKEND_DIR, PROBE_PORTS } from './probeEnv';
import { assertGrimoiresPointToTestDb } from './probeGuard';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';

const FRONTEND_DIR = path.resolve(BACKEND_DIR, '../dnd-app-frontend');

function run(label: string, command: string, cwd: string, env: NodeJS.ProcessEnv): ChildProcess {
    const child = spawn(command, { cwd, env, shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const prefix = (chunk: Buffer) => chunk.toString().split(/\r?\n/).filter(Boolean).forEach(l => console.log(`[${label}] ${l}`));
    child.stdout?.on('data', prefix);
    child.stderr?.on('data', prefix);
    child.on('exit', code => console.log(`[${label}] beendet (Code ${code})`));
    return child;
}

async function main() {
    await assertGrimoiresPointToTestDb();

    const backend = run('backend', 'npx tsx src/index.ts', BACKEND_DIR, process.env);
    const frontend = run('frontend', `npx next dev -p ${PROBE_PORTS.frontend}`, FRONTEND_DIR, {
        ...process.env,
        // Prozess-Variablen haben in Next.js Vorrang vor der .env des Frontends
        NEXT_PUBLIC_API_URL: `http://localhost:${PROBE_PORTS.backend}/api`,
        NODE_ENV: 'development',
        PORT: String(PROBE_PORTS.frontend),
    });

    console.log(`[probe] Frontend: http://localhost:${PROBE_PORTS.frontend}   API-Doku: http://localhost:${PROBE_PORTS.backend}/api/docs`);
    console.log('[probe] Beenden mit Strg+C');

    const stop = () => {
        for (const child of [backend, frontend]) {
            if (child.pid && !child.killed) {
                // Unter Windows den ganzen Prozessbaum beenden (npx → node)
                if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
                else child.kill('SIGTERM');
            }
        }
        setTimeout(() => process.exit(0), 1500);
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
}

main().catch(error => {
    console.error(`[probe] FEHLER: ${(error as Error).message}`);
    process.exit(1);
});
