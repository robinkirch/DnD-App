import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { fakeDb, type FakeDb } from './fakeDb';

/**
 * API-Tests Spielvorlagen/Charaktere/Würfe ohne echte DB.
 * Kampagne c1 (Grimoire g1) nutzt die mitgelieferte Vorlage D&D 5e v1, DM = "dm", Spieler = "player" und "other".
 */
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
const DND_JSON = fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8');
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };

let main: FakeDb;
let grimoire: FakeDb;
let stored: Record<string, string>;

beforeEach(() => {
    stored = {
        'u-player': JSON.stringify({ values: { ges: 14, ep: 100, stufe: 1, klasse: 'kaempfer' }, lists: {}, resources: {}, bonuses: [], notes: {}, progression: {} }),
    };
    main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player', 'other'].includes(String(p[1])) ? [CAMPAIGN] : [])],
        [/FROM Templates WHERE id = \?/, (p: unknown[]) => (p[0] === 'builtin-dnd5e'
            ? [{ id: 'builtin-dnd5e', creatorUsername: null, name: 'D&D 5e', builtin: 1, system: 'D&D 5e', draft: null, createdAt: 1, updatedAt: 1 }]
            : p[0] === 'tmine' ? [{ id: 'tmine', creatorUsername: 'dm', name: 'Meine', builtin: 0, system: null, draft: null, createdAt: 1, updatedAt: 1 }] : [])],
        [/SELECT MAX\(version\) AS version FROM TemplateVersions/, [{ version: 1 }]],
        [/SELECT json FROM TemplateVersions WHERE templateId = \? AND version = \?/, [{ json: DND_JSON }]],
        [/SELECT name FROM Templates WHERE id = \?/, [{ name: 'D&D 5e' }]],
    ]);
    grimoire = fakeDb([
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/SELECT templateId, templateVersion, templateSettings FROM Campaigns/, [{ templateId: 'builtin-dnd5e', templateVersion: 1, templateSettings: '{}' }]],
        [/SELECT data, templateVersion, updatedAt FROM Characters WHERE userId = \?/, (p: unknown[]) => (stored[String(p[0])] ? [{ data: stored[String(p[0])], templateVersion: 1, updatedAt: 5 }] : [])],
        [/INSERT INTO Characters/, (p: unknown[]) => { stored[String(p[0])] = String(p[2]); return { affectedRows: 1 }; }],
        [/SELECT characterName FROM Users WHERE id = \?/, [{ characterName: 'Held' }]],
        [/FROM Rolls r JOIN Users u/, [{ id: 'r1', username: 'player', characterName: 'Held', label: 'Geschicklichkeit', dice: '1d20', total: 12, outcome: null, tone: null, detail: '{}', hidden: 0, createdAt: 1 }]],
        [/SELECT \* FROM InventoryItems WHERE id = \? AND campaignId = \?/, (p: unknown[]) => [{ id: p[0], campaignId: 'c1', userId: 'u-player', recipeId: 'rec-shield', name: 'Schild', inventoryName: null, slotNumber: 2 }]],
        [/FROM RecipeTemplateData WHERE templateId = \?/, [{ recipeId: 'rec-shield', data: JSON.stringify({ slot: 'nebenhand', modifiers: [{ target: 'rk_bonus', op: 'add', value: '2' }] }) }]],
    ]);
    state.main = main;
    state.grimoire = grimoire;
});

describe('Spielvorlagen', () => {
    it('Anlegen nur mit globaler Rolle dm', async () => {
        const res = await request(app).post('/api/templates').set('Authorization', tokenFor('player')).send({ name: 'X' });
        expect(res.status).toBe(403);
    });

    it('Prüfung meldet Fehler im Inhalt, 400 bei falscher Struktur', async () => {
        const bad = { format: 'tavern-template', formatVersion: 1, meta: { name: 'T' }, values: [{ key: 'a', label: 'A', kind: 'derived', formula: 'zzz + 1' }] };
        const res = await request(app).post('/api/templates/validate').set('Authorization', tokenFor('dm', 'dm')).send({ template: bad });
        expect(res.status).toBe(200);
        expect(res.body.some((i: any) => /Unknown name "zzz"/.test(i.message))).toBe(true);
        const broken = await request(app).post('/api/templates/validate').set('Authorization', tokenFor('dm', 'dm')).send({ template: { format: 'nope' } });
        expect(broken.status).toBe(400);
    });

    it('Mitgelieferte Vorlagen sind schreibgeschützt', async () => {
        const res = await request(app).put('/api/templates/builtin-dnd5e/draft').set('Authorization', tokenFor('dm', 'dm')).send({ template: JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/empty.json'), 'utf8')) });
        expect(res.status).toBe(403);
    });

    it('Vorlage der Kampagne ändern nur DM', async () => {
        const res = await request(app).patch('/api/campaigns/c1/template').set('Authorization', tokenFor('player')).send({ settings: { requireApproval: true } });
        expect(res.status).toBe(403);
        const ok = await request(app).patch('/api/campaigns/c1/template').set('Authorization', tokenFor('dm', 'dm')).send({ settings: { requireApproval: true } });
        expect(ok.status).toBe(200);
        expect(grimoire.callsMatching(/UPDATE Campaigns SET templateSettings/)[0].params[0]).toContain('requireApproval');
    });
});

describe('Charaktere', () => {
    it('fremder Charakter nur für den DM', async () => {
        expect((await request(app).get('/api/campaigns/c1/characters/other').set('Authorization', tokenFor('player'))).status).toBe(403);
        expect((await request(app).get('/api/campaigns/c1/characters/player').set('Authorization', tokenFor('dm', 'dm'))).status).toBe(200);
    });

    it('Spieler speichert eigene Werte, EP/Stufe bleiben unverändert', async () => {
        const res = await request(app).put('/api/campaigns/c1/characters/player').set('Authorization', tokenFor('player'))
            .send({ data: { values: { ges: 16, ep: 99999, stufe: 9 } } });
        expect(res.status).toBe(200);
        expect(res.body.data.values).toMatchObject({ ges: 16, ep: 100, stufe: 1 });
    });

    it('DM vergibt EP, Ergebnis landet im Protokoll', async () => {
        const res = await request(app).post('/api/campaigns/c1/progression/award').set('Authorization', tokenFor('dm', 'dm'))
            .send({ track: 'stufe_ep', usernames: ['player'], amount: 250, reason: 'Drache' });
        expect(res.status).toBe(200);
        expect(res.body[0].data.values.ep).toBe(350);
        expect(grimoire.callsMatching(/INSERT INTO Logs/).length).toBe(1);
        expect((await request(app).post('/api/campaigns/c1/progression/award').set('Authorization', tokenFor('player'))
            .send({ track: 'stufe_ep', usernames: ['player'], amount: 1 })).status).toBe(403);
    });

    it('Aufstieg ohne erreichte Schwelle → 400', async () => {
        const res = await request(app).post('/api/campaigns/c1/characters/player/advance').set('Authorization', tokenFor('player')).send({ track: 'stufe_ep' });
        expect(res.status).toBe(400);
    });
});

describe('Würfe', () => {
    it('Server berechnet Bonus aus dem Charakter und protokolliert', async () => {
        const res = await request(app).post('/api/campaigns/c1/rolls').set('Authorization', tokenFor('player'))
            .send({ source: { type: 'value', key: 'ges' }, target: 10 });
        expect(res.status).toBe(201);
        const insert = grimoire.callsMatching(/INSERT INTO Rolls/)[0];
        const detail = JSON.parse(String(insert.params[9]));
        expect(detail.bonus).toBe(2);
        expect(insert.params[6]).toBe(detail.roll.total + 2);
        expect(grimoire.callsMatching(/INSERT INTO Logs/).length).toBe(1);
    });

    it('verdeckt nur DM, fremde Charaktere nur DM, unbekannte Quelle 400', async () => {
        expect((await request(app).post('/api/campaigns/c1/rolls').set('Authorization', tokenFor('player'))
            .send({ source: { type: 'dice', dice: '1d6' }, hidden: true })).status).toBe(403);
        expect((await request(app).post('/api/campaigns/c1/rolls').set('Authorization', tokenFor('player'))
            .send({ source: { type: 'dice', dice: '1d6' }, username: 'other' })).status).toBe(403);
        expect((await request(app).post('/api/campaigns/c1/rolls').set('Authorization', tokenFor('player'))
            .send({ source: { type: 'value', key: 'gibtsnicht' } })).status).toBe(400);
        const hidden = await request(app).post('/api/campaigns/c1/rolls').set('Authorization', tokenFor('dm', 'dm'))
            .send({ source: { type: 'dice', dice: '1d6' }, hidden: true });
        expect(hidden.status).toBe(201);
        expect(grimoire.callsMatching(/INSERT INTO Logs/).length).toBe(0);
    });
});

describe('Ausrüsten', () => {
    it('Platz muss zu den Systemwerten passen', async () => {
        const wrong = await request(app).post('/api/campaigns/c1/inventory/items/i1/equip').set('Authorization', tokenFor('player')).send({ slot: 'kopf' });
        expect(wrong.status).toBe(400);
        const ok = await request(app).post('/api/campaigns/c1/inventory/items/i1/equip').set('Authorization', tokenFor('player')).send({ slot: 'nebenhand' });
        expect(ok.status).toBe(200);
        expect(grimoire.callsMatching(/UPDATE InventoryItems SET equipSlot = \?/)[0].params).toEqual(['nebenhand', 'i1']);
    });

    it('fremde Items nur der DM', async () => {
        const res = await request(app).post('/api/campaigns/c1/inventory/items/i1/equip').set('Authorization', tokenFor('other')).send({ slot: 'nebenhand' });
        expect(res.status).toBe(403);
    });
});
