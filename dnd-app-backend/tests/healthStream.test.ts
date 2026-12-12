import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../src/app';

/** Liest den SSE-Stream komplett (Test-Parameter kurz halten: jede Sekunde ein Tick). */
const readStream = (path: string) =>
    request(app).get(path).buffer(true).parse((res, done) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => { body += chunk; });
        res.on('end', () => done(null, body));
    });

const events = (body: string) => body.split('\n\n').filter(block => block.startsWith('event: ')).map(block => {
    const [head, data] = block.split('\n');
    return { event: head.slice(7), data: JSON.parse(data.slice(6)) as Record<string, unknown> };
});

describe('GET /api/health/stream', () => {
    it('sendet hello, Ticks mit Prozess-ID und end, ohne Pufferung durch den Proxy', async () => {
        const res = await readStream('/api/health/stream?ticks=2&quiet=0');
        expect(res.status).toBe(200);
        expect(res.headers['content-type']).toContain('text/event-stream');
        expect(res.headers['x-accel-buffering']).toBe('no');
        expect(res.headers['cache-control']).toContain('no-transform');
        const list = events(res.body as string);
        expect(list.map(e => e.event)).toEqual(['hello', 'tick', 'tick', 'end']);
        expect(list[0].data).toMatchObject({ ticks: 2, quiet: 0, pid: process.pid });
        expect(list[2].data).toMatchObject({ n: 2 });
    }, 10_000);

    it('begrenzt unsinnige Werte', async () => {
        const res = await readStream('/api/health/stream?ticks=-5&quiet=abc');
        const hello = events(res.body as string)[0];
        expect(hello.data).toMatchObject({ ticks: 0, quiet: 0 });
    });
});
