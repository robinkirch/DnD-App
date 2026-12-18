import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { fakeDb } from './fakeDb';
import { LocalImageStorage } from '../src/services/storage';

/** Statistik: DM "dm" mit c1 (Grimoire g1, eigenes) und c2 (g2, gehört jemand anderem, nicht erreichbar). */
const state = vi.hoisted(() => ({ main: null as any, pools: {} as Record<string, any> }));
const sizes = vi.hoisted(() => ({ cover: 10, 'map-a': 4000, 'map-a-fog': 1000, 'note-a': 200, 'face-a': 50, 'recipe-a': 300, 'creature-a': 70 }) as Record<string, number>);
vi.mock('../src/grimoirePoolManager', () => ({
    get mainPool() { return state.main; },
    getGrimoirePoolUnchecked: vi.fn(async (id: string) => { if (!state.pools[id]) throw new Error('down'); return state.pools[id]; }),
    invalidateGrimoirePool: vi.fn(async () => undefined),
    closeAllPools: vi.fn(async () => undefined),
}));
vi.mock('../src/services/storage', async original => ({ ...(await original<object>()), storage: { size: async (key: string) => sizes[key] ?? 0 } }));

const { app } = await import('../src/app');
const { signToken } = await import('../src/middleware/auth');
const get = (role: 'dm' | 'player') => request(app).get('/api/me/storage').set('Authorization', `Bearer ${signToken({ username: 'dm', role })}`);

beforeEach(() => {
    state.main = fakeDb([
        [/FROM Campaigns c LEFT JOIN Grimoires/, [
            { id: 'c1', name: 'Mine', imageKey: 'cover', grimoireId: 'g1', grimoireName: 'Buch', players: 3 },
            { id: 'c2', name: 'Turm', imageKey: null, grimoireId: 'g2', grimoireName: 'Fremd', players: 1 },
        ]],
        [/SELECT id, name FROM Grimoires WHERE creatorUsername/, [{ id: 'g1', name: 'Buch' }]],
    ]);
    state.pools = {
        g1: fakeDb([
            [/FROM Maps m LEFT JOIN MapFog/, [{ id: 'm1', campaignId: 'c1', name: 'Höhle', imageKey: 'map-a', renderedKey: 'map-a-fog' }]],
            [/FROM CampaignSounds/, [{ id: 's1', campaignId: 'c1', name: 'Regen', sizeBytes: 900 }]],
            [/UNION ALL/, [{ what: 'notes', campaignId: 'c1', n: 5 }, { what: 'sessions', campaignId: 'c1', n: 2 }]],
            [/title AS name/, [{ id: 'n1', campaignId: 'c1', name: 'Brief', imageKey: 'note-a' }]],
            [/characterImageKey AS imageKey/, [{ id: 'u1', campaignId: 'c1', name: 'Kael', imageKey: 'face-a' }]],
            [/FROM Recipes/, [{ id: 'r1', name: 'Trank', imageKey: 'recipe-a' }]],
            [/FROM Creatures/, [{ id: 'k1', name: 'Wolf', imageKey: 'creature-a' }]],
            [/information_schema/, [{ bytes: '123456' }]],
        ]),
    };
});

describe('GET /me/storage', () => {
    it('nur für DMs', async () => {
        expect((await get('player')).status).toBe(403);
    });

    it('zählt Dateien je Kampagne und Grimoire, größte zuerst', async () => {
        const { status, body } = await get('dm');
        expect(status).toBe(200);
        expect(body.bytes).toBe(10 + 5000 + 900 + 200 + 50 + 300 + 70);
        expect(body.databaseBytes).toBe(123456);
        const [c1] = body.campaigns;
        expect(c1).toMatchObject({
            id: 'c1', available: true, bytes: 6160, maps: [{ id: 'm1', name: 'Höhle', bytes: 5000 }],
            counts: { players: 3, maps: 1, sounds: 1, notes: 5, sessions: 2, quests: 0 },
        });
        expect(c1.byKind).toMatchObject({ maps: { bytes: 5000, count: 1 }, sounds: { bytes: 900, count: 1 }, portraits: { bytes: 60, count: 2 } });
        expect(body.grimoires).toEqual([expect.objectContaining({ id: 'g1', bytes: 370, databaseBytes: 123456 })]);
        expect(body.largest.map((f: any) => f.name)).toEqual(['Höhle', 'Regen', 'Trank', 'Brief', 'Wolf', 'Kael', 'Mine']);
        // Nie Dateischlüssel ausliefern
        expect(JSON.stringify(body)).not.toContain('map-a');
    });

    it('nicht erreichbares Grimoire: Kampagne bleibt in der Liste, fremde Grimoires nicht', async () => {
        const { body } = await get('dm');
        expect(body.campaigns[1]).toMatchObject({ id: 'c2', available: false, bytes: 0, counts: { players: 1 } });
        expect(body.grimoires.map((g: any) => g.id)).toEqual(['g1']);
    });
});

describe('LocalImageStorage.size', () => {
    const dir = path.join(os.tmpdir(), `tavern-size-${process.pid}`);
    afterAll(() => fs.rm(dir, { recursive: true, force: true }));

    it('Bild und Vorschau zusammen, fehlende Dateien = 0', async () => {
        const local = new LocalImageStorage(dir);
        await local.put('a/b', { full: Buffer.alloc(30), thumb: Buffer.alloc(5) });
        expect(await local.size('a/b')).toBe(35);
        expect(await local.size('a/fehlt')).toBe(0);
    });
});
