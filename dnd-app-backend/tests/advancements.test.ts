import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { fakeDb, type FakeDb } from './fakeDb';

/**
 * „Letzten Aufstieg rückgängig“ (Schnappschüsse in `CharacterAdvancements`), ohne echte DB.
 * Kampagne c1 mit D&D 5e v1, DM = "dm", Spieler = "player" (Kämpfer 1, 300 EP → Aufstieg auf 2 möglich).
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
const { restoredData } = await import('../src/services/advancements');

const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const DND_JSON = fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8');
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };

type Row = { id: string; userId: string; track: string; fromLevel: number; toLevel: number; dataBefore: string; rolls: string; createdBy: string; createdAt: number; updatedAfter: number; undoneAt: number | null };

let grimoire: FakeDb;
let stored: Record<string, { data: string; updatedAt: number }>;
let rows: Row[];
let clock: number;

const active = (userId: string) => rows.filter(r => r.userId === userId && r.undoneAt === null).sort((a, b) => b.createdAt - a.createdAt);

beforeEach(() => {
    clock = 100;
    rows = [];
    stored = {
        'u-player': {
            data: JSON.stringify({ values: { ep: 300, stufe: 1, klasse: 'kaempfer', kon: 14 }, lists: {}, resources: {}, bonuses: [], notes: {}, progression: {}, startItems: [] }),
            updatedAt: 5,
        },
    };
    state.main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player', 'other'].includes(String(p[1])) ? [CAMPAIGN] : [])],
        [/FROM Templates WHERE id = \?/, [{ id: 'builtin-dnd5e', creatorUsername: null, name: 'D&D 5e', builtin: 1, system: 'D&D 5e', draft: null, createdAt: 1, updatedAt: 1 }]],
        [/SELECT MAX\(version\) AS version FROM TemplateVersions/, [{ version: 1 }]],
        [/SELECT json FROM TemplateVersions WHERE templateId = \? AND version = \?/, [{ json: DND_JSON }]],
        [/SELECT name FROM Templates WHERE id = \?/, [{ name: 'D&D 5e' }]],
    ]);
    grimoire = fakeDb([
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/SELECT templateId, templateVersion, templateSettings FROM Campaigns/, [{ templateId: 'builtin-dnd5e', templateVersion: 1, templateSettings: '{}' }]],
        [/SELECT data, templateVersion, updatedAt FROM Characters WHERE userId = \?/, (p: unknown[]) => {
            const c = stored[String(p[0])];
            return c ? [{ data: c.data, templateVersion: 1, updatedAt: c.updatedAt }] : [];
        }],
        [/INSERT INTO Characters/, (p: unknown[]) => { stored[String(p[0])] = { data: String(p[2]), updatedAt: Number(p[4]) }; return { affectedRows: 1 }; }],
        [/SELECT characterName FROM Users WHERE id = \?/, [{ characterName: 'Held' }]],
        [/INSERT INTO CharacterAdvancements/, (p: unknown[]) => {
            rows.push({
                id: String(p[0]), userId: String(p[1]), track: String(p[3]), fromLevel: Number(p[4]), toLevel: Number(p[5]), dataBefore: String(p[6]),
                rolls: String(p[8]), createdBy: String(p[9]), createdAt: clock++, updatedAfter: Number(p[11]), undoneAt: null,
            });
            return { affectedRows: 1 };
        }],
        [/DELETE FROM CharacterAdvancements WHERE userId = \? AND track = \? AND toLevel = \? AND undoneAt IS NOT NULL/, (p: unknown[]) => {
            rows = rows.filter(r => !(r.userId === p[0] && r.track === p[1] && r.toLevel === p[2] && r.undoneAt !== null));
            return { affectedRows: 1 };
        }],
        [/SELECT id FROM CharacterAdvancements WHERE userId = \? AND undoneAt IS NULL/, (p: unknown[]) => active(String(p[0])).map(r => ({ id: r.id }))],
        [/DELETE FROM CharacterAdvancements WHERE id = \?/, (p: unknown[]) => { rows = rows.filter(r => r.id !== p[0]); return { affectedRows: 1 }; }],
        [/SELECT rolls FROM CharacterAdvancements/, (p: unknown[]) => rows
            .filter(r => r.userId === p[0] && r.track === p[1] && r.toLevel === p[2] && r.undoneAt !== null)
            .sort((a, b) => (b.undoneAt ?? 0) - (a.undoneAt ?? 0)).slice(0, 1)],
        [/SELECT id, track, fromLevel, toLevel, dataBefore/, (p: unknown[]) => active(String(p[0])).slice(0, 1)],
        [/UPDATE CharacterAdvancements SET undoneAt/, (p: unknown[]) => {
            const row = rows.find(r => r.id === p[1]);
            if (row) row.undoneAt = clock++;
            return { affectedRows: 1 };
        }],
    ]);
    state.grimoire = grimoire;
});

const advance = (who = 'player', role: 'dm' | 'player' = 'player') => request(app).post('/api/campaigns/c1/characters/player/advance')
    .set('Authorization', tokenFor(who, role)).send({ track: 'stufe_ep', choices: { 0: { mode: 'roll' } } });
const undo = (id: string, who = 'player', role: 'dm' | 'player' = 'player') => request(app).post('/api/campaigns/c1/characters/player/undo-advance')
    .set('Authorization', tokenFor(who, role)).send({ id });
const tpBasis = () => JSON.parse(stored['u-player'].data).values.tp_basis;

describe('Letzten Aufstieg rückgängig', () => {
    it('Aufstieg legt einen Schnappschuss an, Antwort meldet lastAdvance', async () => {
        const res = await advance();
        expect(res.status).toBe(200);
        expect(res.body.data.values.stufe).toBe(2);
        expect(res.body.lastAdvance).toMatchObject({ track: 'stufe_ep', fromLevel: 1, toLevel: 2, by: 'player', changedSince: false });
        expect(rows).toHaveLength(1);
        expect(JSON.parse(rows[0].rolls)).toEqual([expect.objectContaining({ sides: 10 })]);
    });

    it('Rückgängig stellt Stufe 1 her, EP von danach bleiben, Protokoll', async () => {
        const first = await advance();
        // DM vergibt danach EP
        const data = JSON.parse(stored['u-player'].data);
        data.values.ep = 500;
        stored['u-player'] = { data: JSON.stringify(data), updatedAt: 999 };
        const check = await request(app).get('/api/campaigns/c1/characters/player').set('Authorization', tokenFor('player'));
        expect(check.body.lastAdvance.changedSince).toBe(true);

        const res = await undo(first.body.lastAdvance.id);
        expect(res.status).toBe(200);
        expect(res.body.data.values).toMatchObject({ stufe: 1, ep: 500 });
        expect(res.body.lastAdvance).toBeNull();
        expect(grimoire.callsMatching(/INSERT INTO Logs/).some(c => c.params.some(p => /undid the advancement/.test(String(p))))).toBe(true);
    });

    it('erneuter Aufstieg auf dieselbe Stufe würfelt nicht neu', async () => {
        const first = await advance();
        const rolled = tpBasis();
        expect(rolled).toEqual(expect.any(Number));
        await undo(first.body.lastAdvance.id);
        const again = await advance();
        expect(again.status).toBe(200);
        expect(tpBasis()).toBe(rolled);
        // Würfel verbraucht, nur der neue Schnappschuss bleibt
        expect(rows).toHaveLength(1);
        expect(rows[0].undoneAt).toBeNull();
    });

    it('veraltete ID → 409, nichts da → 404, fremder Spieler 403, DM darf', async () => {
        const first = await advance();
        expect((await undo('nope')).status).toBe(409);
        expect((await undo(first.body.lastAdvance.id, 'other')).status).toBe(403);
        expect((await undo(first.body.lastAdvance.id, 'dm', 'dm')).status).toBe(200);
        expect((await undo(first.body.lastAdvance.id)).status).toBe(404);
    });

    it('restoredData behält Punkte, Meilensteine und Startausrüstung', () => {
        const template = JSON.parse(DND_JSON);
        const before = { values: { stufe: 1, ep: 300 }, progression: { stufe_ep: { applied: 0 } }, startItems: [] } as any;
        const current = { values: { stufe: 2, ep: 900 }, progression: { stufe_ep: { applied: 1, granted: 2 } }, startItems: ['klasse:kaempfer'] } as any;
        expect(restoredData(template, before, current)).toMatchObject({
            values: { stufe: 1, ep: 900 }, progression: { stufe_ep: { applied: 0, granted: 2 } }, startItems: ['klasse:kaempfer'],
        });
    });
});
