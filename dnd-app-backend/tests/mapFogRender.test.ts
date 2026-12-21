import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const put = vi.fn(async () => undefined);
let image: Buffer;
vi.mock('../src/services/images', () => ({
    storage: { read: vi.fn(async () => image), put: (...args: unknown[]) => put(...(args as [])) },
    removeImage: vi.fn(async () => undefined),
}));

const { foggedImageKey } = await import('../src/services/mapFog');

/** Grimoire-DB mit einer Nebel-Zeile; `version` lässt sich während der Berechnung erhöhen. */
function fogDb(mask: Buffer) {
    const row = { version: 1, renderedKey: null as string | null, renderedFor: null as string | null };
    const db = {
        row,
        execute: vi.fn(async (sql: string, params: unknown[]) => {
            if (sql.startsWith('SELECT version, renderedKey')) return [[{ ...row }]];
            if (sql.startsWith('SELECT mask, explored, locked, dark, version')) return [[{ mask: mask.toString('base64'), version: row.version }]];
            if (sql.startsWith('UPDATE MapFog SET renderedKey')) { row.renderedKey = String(params[0]); row.renderedFor = String(params[1]); return [{}]; }
            throw new Error(`unerwartet: ${sql}`);
        }),
    };
    return db;
}

describe('Bild mit Nebel für Spieler', () => {
    let mask: Buffer;
    beforeAll(async () => {
        image = await sharp({ create: { width: 64, height: 32, channels: 3, background: '#3a7' } }).png().toBuffer();
        mask = await sharp({ create: { width: 64, height: 32, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } } }).png().toBuffer();
    });

    it('gleicher Stand teilt sich eine Berechnung', async () => {
        const db = fogDb(mask);
        const map = { id: 'm1', imageKey: 'img', fog: 1, fogVersion: 1 };
        const [a, b] = await Promise.all([foggedImageKey(db as any, map, 'p'), foggedImageKey(db as any, map, 'p')]);
        expect(a).toBe(b);
        expect(db.row.renderedFor).toBe('1:img');
    });

    it('neuerer Stand während einer laufenden Berechnung wird danach neu gerechnet (nicht das alte Bild)', async () => {
        const db = fogDb(mask);
        const first = foggedImageKey(db as any, { id: 'm2', imageKey: 'img', fog: 1, fogVersion: 1 }, 'p');
        db.row.version = 2;
        const second = foggedImageKey(db as any, { id: 'm2', imageKey: 'img', fog: 1, fogVersion: 2 }, 'p');
        await first;
        const key = await second;
        expect(db.row.renderedFor).toBe('2:img');
        expect(key).toBe(db.row.renderedKey);
    });
});
