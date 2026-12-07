import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { moneyItemId } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

const state = vi.hoisted(() => ({ main: null as any, grimoire: null as any }));
vi.mock('../src/grimoirePoolManager', () => ({
    get mainPool() { return state.main; },
    getGrimoirePoolUnchecked: vi.fn(async () => state.grimoire),
    invalidateGrimoirePool: vi.fn(async () => undefined),
    closeAllPools: vi.fn(async () => undefined),
}));
const { app } = await import('../src/app');
const { signToken } = await import('../src/middleware/auth');
const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: 'Text', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };

describe('Einladungslinks', () => {
    let main: FakeDb;
    let grimoire: FakeDb;
    let joined: number;
    beforeEach(() => {
        joined = 1;
        state.main = main = fakeDb([
            [/INSERT IGNORE INTO CampaignPlayers/, () => ({ affectedRows: joined })],
            [/FROM CampaignInvites i JOIN Campaigns c/, (p: unknown[]) => (p[0] === 'gut' ? [CAMPAIGN] : [])],
            [/SELECT token, expiresAt FROM CampaignInvites/, [{ token: 'alt', expiresAt: Date.now() - 1000 }]],
            [/SELECT 1 FROM CampaignPlayers/, (p: unknown[]) => (p[1] === 'anna' ? [{ 1: 1 }] : [])],
            [/SELECT username FROM CampaignPlayers/, [{ username: 'dm' }, { username: 'anna' }]],
            [/FROM Campaigns WHERE id = \?/, [CAMPAIGN]],
        ]);
        state.grimoire = grimoire = fakeDb([
            [/SELECT 1 FROM Users/, []],
            [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        ]);
    });

    it('nur der DM erzeugt, sieht und löscht Links und entfernt Spieler (Mitglied 403, Fremde 404)', async () => {
        const anna = tokenFor('anna');
        expect((await request(app).get('/api/campaigns/c1/invite').set('Authorization', anna)).status).toBe(403);
        expect((await request(app).post('/api/campaigns/c1/invite').set('Authorization', anna).send({})).status).toBe(403);
        expect((await request(app).delete('/api/campaigns/c1/invite').set('Authorization', anna)).status).toBe(403);
        expect((await request(app).delete('/api/campaigns/c1/players/anna').set('Authorization', anna)).status).toBe(403);
        expect((await request(app).get('/api/campaigns/c1/invite').set('Authorization', tokenFor('fremd'))).status).toBe(404);
        expect(main.callsMatching(/^(REPLACE|DELETE)/)).toHaveLength(0);
    });

    it('Gültigkeit in Tagen, ungültige Werte 400, abgelaufener Link zählt nicht', async () => {
        const dm = tokenFor('dm', 'dm');
        const before = Date.now();
        const res = await request(app).post('/api/campaigns/c1/invite').set('Authorization', dm).send({ days: 3 });
        expect(res.status).toBe(201);
        expect(res.body.token.length).toBeGreaterThanOrEqual(32);
        expect(Math.round((res.body.expiresAt - before) / 86_400_000)).toBe(3);
        for (const days of [0, 31, 1.5]) {
            expect((await request(app).post('/api/campaigns/c1/invite').set('Authorization', dm).send({ days })).status).toBe(400);
        }
        expect((await request(app).get('/api/campaigns/c1/invite').set('Authorization', dm)).body).toEqual({ invite: null });
    });

    it('Vorschau und Beitritt; ungültiger Link 404, ohne Anmeldung 401', async () => {
        const ben = tokenFor('ben');
        const preview = await request(app).post('/api/invites/lookup').set('Authorization', ben).send({ token: 'gut' });
        expect(preview.body).toEqual({ campaignId: 'c1', name: 'Kampagne', description: 'Text', dmUsername: 'dm', member: false });
        const res = await request(app).post('/api/invites/accept').set('Authorization', ben).send({ token: 'gut' });
        expect(res.body).toEqual({ campaignId: 'c1' });
        expect(grimoire.callsMatching(/INSERT INTO Users/)[0].params.slice(1)).toEqual(['c1', 'ben', 0]);
        expect(grimoire.callsMatching(/INSERT INTO Logs/)).toHaveLength(1);

        expect((await request(app).post('/api/invites/accept').set('Authorization', ben).send({ token: 'falsch' })).status).toBe(404);
        expect((await request(app).post('/api/invites/accept').send({ token: 'gut' })).status).toBe(401);
    });

    it('Link während des Beitritts zurückgezogen → 404; schon Mitglied → ok ohne Protokoll', async () => {
        joined = 0;
        expect((await request(app).post('/api/invites/accept').set('Authorization', tokenFor('ben')).send({ token: 'gut' })).status).toBe(404);
        expect((await request(app).post('/api/invites/accept').set('Authorization', tokenFor('anna')).send({ token: 'gut' })).status).toBe(200);
        expect(grimoire.callsMatching(/INSERT INTO Logs/)).toHaveLength(0);
    });

    it('Spieler entfernen: Link wird ungültig, DM nicht entfernbar, Unbekannte 404', async () => {
        const dm = tokenFor('dm', 'dm');
        expect((await request(app).delete('/api/campaigns/c1/players/dm').set('Authorization', dm)).status).toBe(400);
        expect((await request(app).delete('/api/campaigns/c1/players/niemand').set('Authorization', dm)).status).toBe(404);
        expect(main.callsMatching(/^DELETE/)).toHaveLength(0);
        expect((await request(app).delete('/api/campaigns/c1/players/anna').set('Authorization', dm)).status).toBe(204);
        expect(main.callsMatching(/^DELETE/).map(c => [/FROM (\w+)/.exec(c.sql)![1], c.params])).toEqual([['CampaignInvites', ['c1']], ['CampaignPlayers', ['c1', 'anna']]]);
    });

    it('Entfernte Spieler mit Inventar: nur DM, ohne Mitglieder und ohne leere Inventare', async () => {
        state.grimoire = fakeDb([
            [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
            [/JOIN InventoryItems i/, [
                { username: 'Anna', characterName: null, id: 'i0', value: '' },
                { username: 'ben', characterName: 'Borin', id: 'i1', value: '' },
                { username: 'ben', characterName: 'Borin', id: moneyItemId('ben', 'c1'), value: '3,0,5' },
                { username: 'leer', characterName: null, id: moneyItemId('leer', 'c1'), value: '0,0,0' },
            ]],
        ]);
        state.main = fakeDb([
            [/FROM Campaigns c\s+WHERE c\.id = \?/, [CAMPAIGN]],
            [/SELECT username FROM CampaignPlayers/, [{ username: 'dm' }, { username: 'anna' }]],
        ]);
        const url = '/api/campaigns/c1/inventory/former-players';
        expect((await request(app).get(url).set('Authorization', tokenFor('anna'))).status).toBe(403);
        const res = await request(app).get(url).set('Authorization', tokenFor('dm', 'dm'));
        expect(res.body).toEqual([{ username: 'ben', characterName: 'Borin', items: 1, money: '3,0,5' }]);
    });

    it('PUT /campaigns/:id trägt niemanden mehr per Username ein und wirft niemanden hinaus', async () => {
        const res = await request(app).put('/api/campaigns/c1').set('Authorization', tokenFor('dm', 'dm')).send({ name: 'Kampagne', invitedUsernames: ['fremder'] });
        expect(res.status).toBe(200);
        expect(main.callsMatching(/(INSERT.*|DELETE FROM )CampaignPlayers/)).toHaveLength(0);
        expect(grimoire.callsMatching(/INSERT INTO Users/).map(c => c.params[2])).toEqual(['dm', 'anna']);
    });
});
