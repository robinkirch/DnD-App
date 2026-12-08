import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { moneyItemId } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

/** Konto löschen: Spieler "anna" ist in c1 (g1) und war früher in c9 (g2). */
const state = vi.hoisted(() => ({ main: null as any, pools: {} as Record<string, any> }));

vi.mock('../src/grimoirePoolManager', () => ({
    get mainPool() { return state.main; },
    getGrimoirePoolUnchecked: vi.fn(async (id: string) => { if (!state.pools[id]) throw new Error('down'); return state.pools[id]; }),
    invalidateGrimoirePool: vi.fn(async () => undefined),
    closeAllPools: vi.fn(async () => undefined),
}));

const { app } = await import('../src/app');
const { signToken } = await import('../src/middleware/auth');
const hash = bcrypt.hashSync('richtig-1', 4);
const remove = (currentPassword: string, username = 'anna') =>
    request(app).post('/api/me/delete').set('Authorization', `Bearer ${signToken({ username, role: 'player' })}`).send({ currentPassword });

let main: FakeDb;
let owned: { name: string }[];
beforeEach(() => {
    owned = [];
    main = fakeDb([
        [/SELECT username, password_hash FROM Users/, (p: unknown[]) => [{ username: p[0], password_hash: hash }]],
        [/SELECT name FROM Campaigns WHERE creatorUsername/, () => owned],
        [/SELECT id FROM Grimoires/, [{ id: 'g1' }, { id: 'g2' }]],
        [/FROM CampaignPlayers cp JOIN Campaigns c/, [{ id: 'c1', grimoireId: 'g1' }]],
    ]);
    state.main = main;
    state.pools = {
        g1: fakeDb([[/SELECT id, campaignId, characterImageKey FROM Users/, [{ id: 'u1', campaignId: 'c1', characterImageKey: null }]]]),
        g2: fakeDb([[/SELECT id, campaignId, characterImageKey FROM Users/, [{ id: 'u9', campaignId: 'c9', characterImageKey: null }]]]),
    };
});

describe('POST /me/delete', () => {
    it('falsches Passwort → 403, nichts gelöscht', async () => {
        expect((await remove('falsch')).status).toBe(403);
        expect(main.callsMatching(/DELETE/)).toHaveLength(0);
    });

    it('eigene Kampagnen → 409 mit Namen', async () => {
        owned = [{ name: 'Die verlorene Mine' }];
        const res = await remove('richtig-1', 'dm');
        expect(res.status).toBe(409);
        expect(res.body.error).toContain('Die verlorene Mine');
        expect(main.callsMatching(/DELETE/)).toHaveLength(0);
    });

    it('löscht das Konto und ersetzt den Namen überall, auch in früheren Kampagnen', async () => {
        expect((await remove('richtig-1')).status).toBe(204);
        expect(main.callsMatching(/DELETE FROM Users/)[0].params).toEqual(['anna']);
        for (const [grimoire, campaign] of [['g1', 'c1'], ['g2', 'c9']]) {
            const [alias, old, id] = state.pools[grimoire].callsMatching(/UPDATE Users SET username/)[0].params;
            expect(alias).toMatch(/^deleted-[0-9a-f]{10}$/);
            expect([old, id]).toEqual(['anna', campaign]);
            expect(state.pools[grimoire].callsMatching(/UPDATE InventoryItems SET id/)[0].params[0]).toBe(moneyItemId(alias, campaign));
        }
        // Protokoll nur in der aktuellen Kampagne
        expect(state.pools.g1.callsMatching(/INSERT INTO Logs/)).toHaveLength(1);
        expect(state.pools.g2.callsMatching(/INSERT INTO Logs/)).toHaveLength(0);
    });

    it('Datenbank einer aktuellen Kampagne nicht erreichbar → 503, nichts geändert; bei früheren egal', async () => {
        delete state.pools.g1;
        expect((await remove('richtig-1', 'ben')).status).toBe(503);
        expect(main.callsMatching(/DELETE FROM Users/)).toHaveLength(0);
        expect(state.pools.g2.callsMatching(/UPDATE/)).toHaveLength(0);
        state.pools = { g1: fakeDb() };
        expect((await remove('richtig-1', 'ben')).status).toBe(204);
    });
});
