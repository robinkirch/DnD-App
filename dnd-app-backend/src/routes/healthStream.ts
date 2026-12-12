import type { Request, Response } from 'express';
import { z } from 'zod';
import { registry } from '../docs/openapi';

/**
 * Diagnose für Live-Updates (Server-Sent Events) hinter Plesk/nginx/Passenger, ohne Anmeldung und ohne Daten.
 * Sendet je Sekunde ein Ereignis mit Uhrzeit und Prozess-ID, danach optional eine Pause ohne Daten, dann `end`.
 * Prüft: Pufferung (kommen die Zeilen im Sekundentakt?), Leerlauf-Timeouts (bricht die Pause ab?),
 * Anzahl der Node-Prozesse (unterschiedliche `pid` bei parallelen Verbindungen).
 *   curl -N https://<backend>/api/health/stream
 *   curl -N "https://<backend>/api/health/stream?ticks=5&quiet=120"
 */
export const STREAM_LIMITS = { maxOpen: 20, maxTicks: 120, maxQuiet: 300 } as const;

const PROCESS_STARTED = new Date().toISOString();
let open = 0;

const clamp = (value: unknown, fallback: number, max: number) => {
    const n = Number.parseInt(String(value ?? ''), 10);
    return Number.isFinite(n) ? Math.min(Math.max(n, 0), max) : fallback;
};

registry.registerPath({
    method: 'get',
    path: '/health/stream',
    tags: ['System'],
    summary: 'Diagnose-Stream für Live-Updates (SSE): Ticks je Sekunde mit Prozess-ID, dann Pause ohne Daten',
    request: {
        query: z.object({
            ticks: z.string().optional().describe(`Anzahl Ticks im Sekundentakt (0–${STREAM_LIMITS.maxTicks}, Standard 30)`),
            quiet: z.string().optional().describe(`Sekunden ohne Daten nach den Ticks (0–${STREAM_LIMITS.maxQuiet}, Standard 0)`),
        }),
    },
    responses: {
        200: { description: 'text/event-stream: `hello`, `tick` …, `end`' },
        429: { description: `Mehr als ${STREAM_LIMITS.maxOpen} offene Diagnose-Streams` },
    },
});

export function healthStream(req: Request, res: Response) {
    if (open >= STREAM_LIMITS.maxOpen) {
        res.status(429).json({ error: 'Too many open diagnostic streams' });
        return;
    }
    const ticks = clamp(req.query.ticks, 30, STREAM_LIMITS.maxTicks);
    const quiet = clamp(req.query.quiet, 0, STREAM_LIMITS.maxQuiet);
    open++;

    res.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();
    req.socket.setNoDelay(true);

    const started = Date.now();
    const send = (event: string, data: Record<string, unknown>) =>
        res.write(`event: ${event}\ndata: ${JSON.stringify({ ...data, pid: process.pid, at: new Date().toISOString(), sinceStartMs: Date.now() - started })}\n\n`);

    let n = 0;
    let timer: NodeJS.Timeout | undefined;
    let closed = false;
    const finish = () => {
        if (closed) return;
        closed = true;
        open--;
        clearTimeout(timer);
    };
    req.on('close', finish);

    res.write('retry: 5000\n\n');
    send('hello', { ticks, quiet, open, processStarted: PROCESS_STARTED, node: process.version });

    const end = () => {
        if (closed) return;
        send('end', { ticks: n, quietSeconds: quiet });
        res.end();
        finish();
    };
    const tick = () => {
        if (closed) return;
        if (n >= ticks) {
            timer = setTimeout(end, quiet * 1000);
            return;
        }
        n++;
        send('tick', { n, open });
        timer = setTimeout(tick, 1000);
    };
    timer = setTimeout(tick, 1000);
}
