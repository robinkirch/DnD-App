import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { TILE_CLOSED, TILE_OPEN, fogTileState, isTile, tileGrid, tileLevelFor, tileRect, type MapTileSet } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

/** Karten in Originalgröße: hochladen, schneiden, ausliefern. Kampagne c1 (Grimoire g1), DM "dm", Spieler "player". */
const state = vi.hoisted(() => ({ main: null as any, grimoire: null as any }));
vi.mock('../src/grimoirePoolManager', () => ({
    get mainPool() { return state.main; },
    getGrimoirePoolUnchecked: vi.fn(async () => state.grimoire),
    invalidateGrimoirePool: vi.fn(async () => undefined),
    closeAllPools: vi.fn(async () => undefined),
}));

const { app } = await import('../src/app');
const { config } = await import('../src/config');
const { signToken } = await import('../src/middleware/auth');
const { buildTiles, fogTile, parseTiles, queueTiles } = await import('../src/services/mapTiles');
const { mapFilePath } = await import('../src/services/storage');
const { storage } = await import('../src/services/images');

const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const dm = tokenFor('dm', 'dm');
const player = tokenFor('player');
const SET: MapTileSet = { width: 1300, height: 700, size: 512, levels: 3 };

describe('Kachel-Rechnung', () => {
    it('Stufen, Gitter und Ausschnitte', () => {
        expect(tileGrid(SET, 2)).toEqual({ cols: 3, rows: 2 });
        expect(tileGrid(SET, 1)).toEqual({ cols: 2, rows: 1 });
        expect(tileGrid(SET, 0)).toEqual({ cols: 1, rows: 1 });
        expect(tileRect(SET, 2, 2, 1)).toEqual({ left: 1024 / 1300, top: 512 / 700, right: 1, bottom: 1 });
        expect([isTile(SET, 2, 2, 1), isTile(SET, 2, 3, 0), isTile(SET, 3, 0, 0), isTile(SET, 0, 0.5, 0)]).toEqual([true, false, false, false]);
        // So grob wie möglich, aber scharf; nie über das Original hinaus
        expect([tileLevelFor(SET, 300), tileLevelFor(SET, 650), tileLevelFor(SET, 1200), tileLevelFor(SET, 9000)]).toEqual([0, 1, 2, 2]);
    });

    it('Zustand des Nebels ändert sich nur, wo sich der Nebel ändert', () => {
        const data = new Uint8Array(130 * 70).fill(255);
        const mask = { width: 130, height: 70, data };
        expect(fogTileState(mask, SET, 2, 0, 0)).toBe(TILE_CLOSED);
        for (let y = 0; y < 70; y++) for (let x = 0; x < 60; x++) data[y * 130 + x] = 0;
        expect(fogTileState(mask, SET, 2, 0, 0)).toBe(TILE_OPEN);
        const edge = fogTileState(mask, SET, 2, 1, 0);
        expect([TILE_OPEN, TILE_CLOSED]).not.toContain(edge);
        expect(fogTileState(mask, SET, 2, 2, 0)).toBe(TILE_CLOSED);
        data[5 * 130 + 70] = 0; // nur in Kachel 1_0
        expect(fogTileState(mask, SET, 2, 1, 0)).not.toBe(edge);
        expect(fogTileState(mask, SET, 2, 0, 0)).toBe(TILE_OPEN);
    });

    it('eingerechneter Nebel passt an Kachelgrenzen zusammen und deckt ganz', async () => {
        const red = await sharp({ create: { width: 512, height: 512, channels: 3, background: { r: 220, g: 20, b: 20 } } }).webp().toBuffer();
        // Verlauf über die Grenze zwischen Kachel 0 und 1
        const data = new Uint8Array(130 * 70);
        for (let y = 0; y < 70; y++) for (let x = 0; x < 130; x++) data[y * 130 + x] = Math.min(255, Math.max(0, (x - 40) * 12));
        const mask = { width: 130, height: 70, data };
        const column = async (tile: number, x: number) => {
            const { data: raw, info } = await sharp(await fogTile(red, mask, SET, 2, tile, 0)).raw().toBuffer({ resolveWithObject: true });
            return raw[(200 * info.width + x) * info.channels];
        };
        expect(Math.abs(await column(0, 511) - await column(1, 0))).toBeLessThan(8);
        expect(await column(0, 5)).toBeGreaterThan(200); // frei: Karte
        expect(Math.abs(await column(1, 400) - 107)).toBeLessThan(8); // verdeckt: nur Grau
    });
});

describe('Hochladen und Ausliefern', () => {
    const CAMPAIGN = { id: 'c1', name: 'K', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };
    let grimoire: FakeDb;
    let map: Record<string, any>;
    let fog: Record<string, any> | null;
    let original: Buffer;

    beforeAll(async () => {
        original = await sharp({ create: { width: 1300, height: 700, channels: 3, background: { r: 220, g: 20, b: 20 } } }).png().toBuffer();
    });
    afterAll(() => fs.rm(path.join(config.uploadDir, 'grimoires', 'g1', 'maps'), { recursive: true, force: true }));
    beforeEach(() => {
        map = {};
        fog = null;
        state.main = fakeDb([
            [/FROM Campaigns c\s+(LEFT )?JOIN CampaignPlayers|FROM Campaigns WHERE id|FROM Campaigns c/, [CAMPAIGN]],
            [/CampaignPlayers/, [{ username: 'player' }, { username: 'dm' }]],
        ]);
        grimoire = state.grimoire = fakeDb([
            [/SELECT tiles FROM Maps WHERE id = \? AND imageKey = \?/, (p: unknown[]) => (map.id === p[0] && map.imageKey === p[1] ? [{ tiles: map.tiles }] : [])],
            [/COALESCE\(MAX\(sortOrder\)/, [{ maxOrder: -1 }]],
            [/INSERT INTO Maps/, (p: unknown[]) => { map = { id: p[0], campaignId: p[1], name: p[2], imageKey: p[3], hidden: 0, sortOrder: 0, stampSize: null, fog: 0, tiles: null, vision: null }; return { affectedRows: 1 }; }],
            [/UPDATE Maps SET tiles = \?/, (p: unknown[]) => { map.tiles = p[0]; return { affectedRows: 1 }; }],
            [/FROM Maps m LEFT JOIN MapFog/, () => (map.id ? [{ ...map, fogVersion: fog?.version ?? null, markerCount: 0 }] : [])],
            [/FROM MapFog WHERE mapId = \?/, () => (fog ? [fog] : [])],
            [/SELECT .* FROM Users WHERE username = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: 'c1', isDM: p[0] === 'dm' ? 1 : 0 }]],
        ]);
    });

    const upload = (auth: string, body: Buffer = original) => request(app).post('/api/campaigns/c1/maps/upload').set('Authorization', auth).set('Content-Type', 'image/png').send(body);
    const listed = async (auth: string) => (await request(app).get('/api/campaigns/c1/maps').set('Authorization', auth)).body.maps[0];
    const tileUrl = (template: string, z: number, x: number, y: number, v: string) =>
        template.replace('http://api.test', '').replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)).replace('{v}', v);

    it('nur der DM lädt hoch, nur Bilder, nur einmal verwendbar', async () => {
        expect((await upload(player)).status).toBe(403);
        expect((await upload(dm, Buffer.from('kein Bild'))).status).toBe(400);
        expect((await request(app).post('/api/campaigns/c1/maps').set('Authorization', dm).send({ name: 'Ohne Bild' })).status).toBe(400);
        const unknown = await request(app).post('/api/campaigns/c1/maps').set('Authorization', dm).send({ name: 'X', uploadId: '00000000-0000-4000-8000-000000000000' });
        expect(unknown.status).toBe(400);

        const sent = await upload(dm);
        expect(sent.body).toMatchObject({ width: 1300, height: 700, bytes: original.length });
        const create = () => request(app).post('/api/campaigns/c1/maps').set('Authorization', dm).send({ name: 'Groß', uploadId: sent.body.uploadId });
        expect((await create()).status).toBe(201);
        expect((await create()).status).toBe(400);
    });

    it('Original bleibt unverändert, Kacheln entstehen im Hintergrund; DM bekommt alle', async () => {
        const { uploadId } = (await upload(dm)).body;
        const created = await request(app).post('/api/campaigns/c1/maps').set('Authorization', dm).send({ name: 'Groß', uploadId });
        expect(created.body.tiles).toBeNull();
        expect(created.body.image).toContain('/api/images/f/');
        await queueTiles(grimoire as any, { id: map.id, imageKey: map.imageKey }, 'c1', false); // wartet auf die laufende Arbeit
        expect(parseTiles(map.tiles)).toMatchObject({ width: 1300, height: 700, size: 512, levels: 3, originalBytes: original.length });
        expect((await fs.readFile(mapFilePath(map.imageKey, 'orig'))).equals(original)).toBe(true);

        const { tiles } = await listed(dm);
        expect(tiles).toMatchObject({ width: 1300, levels: 3, fogged: false });
        const tile = await request(app).get(tileUrl(tiles.url, 2, 2, 1, 'o')).buffer(true);
        expect(tile.status).toBe(200);
        expect(await sharp(tile.body).metadata()).toMatchObject({ format: 'webp', width: 1300 - 1024, height: 700 - 512 });
        expect(tile.headers['cache-control']).toContain('immutable');
        expect((await request(app).get(tileUrl(tiles.url, 2, 3, 0, 'o'))).status).toBe(404);
        // Weder fremde Karte noch andere Rechte mit derselben Signatur
        expect((await request(app).get(tileUrl(tiles.url, 2, 0, 0, 'o').replace('sig=', 'sig=x'))).status).toBe(403);
        expect((await request(app).get(tileUrl(tiles.url, 2, 0, 0, 'o').replace('/t/a/', '/t/f/'))).status).toBe(403);

        // Löschen entfernt auch Original und Kacheln
        await storage.remove(map.imageKey);
        await expect(fs.stat(mapFilePath(map.imageKey, 'orig'))).rejects.toThrow();
        await expect(fs.stat(mapFilePath(map.imageKey, 'tiles'))).rejects.toThrow();
    });

    it('Spieler mit Nebel: Verdecktes gibt es nicht, am Rand ist es grau, Freies ist das Original', async () => {
        const key = 'grimoires/g1/maps/nebel-abc';
        await storage.put(key, { full: await sharp(original).webp().toBuffer(), thumb: await sharp(original).resize(200).webp().toBuffer() });
        const tiles = await buildTiles(key); // ohne Original (ältere Karte) aus der Übersicht
        expect(tiles).toMatchObject({ width: 1300, height: 700, levels: 3, originalBytes: 0 });
        map = { id: 'nebel', campaignId: 'c1', name: 'Nebel', imageKey: key, hidden: 0, sortOrder: 0, stampSize: null, fog: 1, tiles: JSON.stringify(tiles), vision: null };
        // Links 800 von 1300 px aufgedeckt: Kachel 0 frei, 1 am Rand, 2 verdeckt
        const raw = Buffer.alloc(130 * 70 * 4);
        for (let i = 0; i < 130 * 70; i++) raw.set([107, 110, 116, i % 130 < 80 ? 0 : 255], i * 4);
        fog = { version: 7, mask: (await sharp(raw, { raw: { width: 130, height: 70, channels: 4 } }).png().toBuffer()).toString('base64'), explored: null, locked: null, renderedKey: null, renderedFor: null };

        const info = (await listed(player)).tiles;
        expect(info.fogged).toBe(true);
        expect((await listed(dm)).tiles.fogged).toBe(false);
        const get = (x: number, v: string) => request(app).get(tileUrl(info.url, 2, x, 0, v)).buffer(true);
        const alpha = new Uint8Array(130 * 70).map((_, i) => (i % 130 < 80 ? 0 : 255));
        const stateOf = (x: number) => fogTileState({ width: 130, height: 70, data: alpha }, SET, 2, x, 0);

        const open = await get(0, TILE_OPEN);
        expect(open.status).toBe(200);
        expect(open.body.equals(await fs.readFile(path.join(mapFilePath(key, 'tiles'), '2', '0_0.webp')))).toBe(true);
        expect((await get(2, TILE_CLOSED)).status).toBe(404);
        // Behauptet der Browser „frei“, entscheidet trotzdem der Server – und lässt nichts Falsches zwischenspeichern
        expect((await get(2, TILE_OPEN)).status).toBe(404);
        const lied = await get(1, TILE_OPEN);
        expect(lied.headers['cache-control']).toBe('no-store');
        const edge = await get(1, stateOf(1));
        expect(edge.headers['cache-control']).toContain('immutable');
        for (const tile of [lied, edge]) {
            const { data, info: size } = await sharp(tile.body).raw().toBuffer({ resolveWithObject: true });
            const red = (x: number) => data[(100 * size.width + x) * size.channels];
            expect(red(50)).toBeGreaterThan(200);
            for (const x of [330, 400, 511]) expect(Math.abs(red(x) - 107)).toBeLessThan(12);
        }
        // Ohne Nebelstand gilt alles als verdeckt
        map.id = 'ohne';
        map.imageKey = key;
        fog = null;
        const blind = (await listed(player))?.tiles;
        if (blind) expect((await request(app).get(tileUrl(blind.url, 2, 0, 0, TILE_OPEN))).status).toBe(404);
    });
});
