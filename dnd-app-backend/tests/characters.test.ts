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
let campaignInventory: Record<string, unknown> = {};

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
        [/SELECT updatedAt FROM Characters WHERE userId = \? FOR UPDATE/, (p: unknown[]) => (stored[String(p[0])] ? [{ updatedAt: 5 }] : [])],
        [/INSERT INTO Characters/, (p: unknown[]) => { stored[String(p[0])] = String(p[2]); return { affectedRows: 1 }; }],
        [/SELECT characterName FROM Users WHERE id = \?/, [{ characterName: 'Held' }]],
        [/FROM Rolls r JOIN Users u/, [{ id: 'r1', username: 'player', characterName: 'Held', label: 'Geschicklichkeit', dice: '1d20', total: 12, outcome: null, tone: null, detail: '{}', hidden: 0, createdAt: 1 }]],
        [/SELECT \* FROM InventoryItems WHERE id = \? AND campaignId = \?/, (p: unknown[]) => [{ id: p[0], campaignId: 'c1', userId: 'u-player', recipeId: 'rec-shield', name: 'Schild', inventoryName: null, slotNumber: 2 }]],
        [/SELECT id, name, value FROM Recipes WHERE LOWER\(name\) IN/, [{ id: 'rec-chain', name: 'Kettenpanzer', value: 75 }]],
        [/FROM RecipeItemData/, [{ recipeId: 'rec-shield', data: JSON.stringify({ modifiers: [{ target: 'rk_bonus', op: 'add', value: '2' }] }) }]],
        [/FROM RecipeCategories rc JOIN Categories c/, [{ recipeId: 'rec-shield', id: 'c-shields', name: 'schilde' }]],
        [/SELECT inventorySettings FROM Campaigns WHERE id = \?/, () => [{ inventorySettings: JSON.stringify(campaignInventory) }]],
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

    it('Konflikt: anderer Stand seit dem Laden → 409 mit aktuellem Charakter, nichts gespeichert', async () => {
        const stale = await request(app).put('/api/campaigns/c1/characters/player').set('Authorization', tokenFor('player'))
            .send({ data: { values: { ges: 18 } }, baseUpdatedAt: 4 });
        expect(stale.status).toBe(409);
        expect(stale.body).toMatchObject({ conflict: true, current: { username: 'player', updatedAt: 5, data: { values: { ges: 14 } } } });
        expect(grimoire.callsMatching(/INSERT INTO Characters/)).toHaveLength(0);

        const fresh = await request(app).put('/api/campaigns/c1/characters/player').set('Authorization', tokenFor('player'))
            .send({ data: { values: { ges: 18 } }, baseUpdatedAt: 5 });
        expect(fresh.status).toBe(200);
        // noch kein Charakter gespeichert: Stand null
        expect((await request(app).put('/api/campaigns/c1/characters/other').set('Authorization', tokenFor('other'))
            .send({ data: { values: { ges: 12 } }, baseUpdatedAt: null })).status).toBe(200);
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

describe('Startausrüstung', () => {
    it('legt Items der Klasse einmal an (Grimoire-Item per Name, sonst frei), danach 400', async () => {
        const res = await request(app).post('/api/campaigns/c1/characters/player/start-items').set('Authorization', tokenFor('player')).send({ id: 'klasse:kaempfer' });
        expect(res.status).toBe(200);
        const inserts = grimoire.callsMatching(/INSERT INTO InventoryItems/);
        expect(inserts.length).toBeGreaterThanOrEqual(5);
        expect(inserts.some(c => c.params.includes('rec-chain'))).toBe(true);
        expect(JSON.parse(stored['u-player']).startItems).toEqual(['klasse:kaempfer']);
        expect(grimoire.callsMatching(/INSERT INTO Logs/).length).toBe(1);
        const again = await request(app).post('/api/campaigns/c1/characters/player/start-items').set('Authorization', tokenFor('player')).send({ id: 'klasse:kaempfer' });
        expect(again.status).toBe(400);
    });

    it('nicht gewählter Eintrag 400, fremder Charakter nur DM, falsches Format 400', async () => {
        const send = (who: string, id: string, role: 'dm' | 'player' = 'player') =>
            request(app).post('/api/campaigns/c1/characters/player/start-items').set('Authorization', tokenFor(who, role)).send({ id });
        expect((await send('player', 'klasse:magier')).status).toBe(400);
        expect((await send('other', 'klasse:kaempfer')).status).toBe(403);
        expect((await send('player', 'kein format')).status).toBe(400);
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

    it('verdeckt für DM und Spieler ohne Protokolleintrag, fremde Charaktere nur DM, unbekannte Quelle 400', async () => {
        expect((await request(app).post('/api/campaigns/c1/rolls').set('Authorization', tokenFor('player'))
            .send({ source: { type: 'dice', dice: '1d6' }, username: 'other' })).status).toBe(403);
        expect((await request(app).post('/api/campaigns/c1/rolls').set('Authorization', tokenFor('player'))
            .send({ source: { type: 'value', key: 'gibtsnicht' } })).status).toBe(400);
        for (const token of [tokenFor('dm', 'dm'), tokenFor('player')]) {
            expect((await request(app).post('/api/campaigns/c1/rolls').set('Authorization', token).send({ source: { type: 'dice', dice: '1d6' }, hidden: true })).status).toBe(201);
        }
        expect(grimoire.callsMatching(/INSERT INTO Rolls/).map(c => c.params![10])).toEqual([1, 1]);
        expect(grimoire.callsMatching(/INSERT INTO Logs/).length).toBe(0);
    });

    it('„?“-Wurf eines Spielers: eigene Kennung, kein Protokolleintrag, nicht zugleich verdeckt', async () => {
        const post = (user: string, body: object, role?: 'dm') => request(app).post('/api/campaigns/c1/rolls').set('Authorization', tokenFor(user, role)).send({ source: { type: 'dice', dice: '1d6' }, ...body });
        expect((await post('player', { secret: true })).status).toBe(201);
        expect(grimoire.callsMatching(/INSERT INTO Rolls/)[0].params[10]).toBe(2);
        expect(grimoire.callsMatching(/INSERT INTO Logs/).length).toBe(0);
        expect((await post('dm', { secret: true, hidden: true }, 'dm')).status).toBe(400);
    });

    it('Wurf speichert einen Startwert für die Animation und liefert die Einzelwürfel', async () => {
        await request(app).post('/api/campaigns/c1/rolls').set('Authorization', tokenFor('player')).send({ source: { type: 'dice', dice: '2d6+1' } });
        const insert = grimoire.callsMatching(/INSERT INTO Rolls/)[0];
        expect(Number.isInteger(insert.params[12])).toBe(true);
        expect(insert.params[12]).toBeGreaterThanOrEqual(0);
    });
});

describe('Würfel-Warteschlange (Feed)', () => {
    const detail = JSON.stringify({ roll: { terms: [
        { notation: '2d20kh1', sign: 1, rolls: [7, 15], kept: [15], subtotal: 15 },
        { notation: '3', sign: 1, rolls: [], kept: [], subtotal: 3 },
    ] } });
    const withRolls = (...rules: [RegExp, unknown][]) => {
        grimoire = fakeDb([...rules as any, [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]]]);
        state.grimoire = grimoire;
    };
    const row = (seq: number, extra: Record<string, unknown> = {}) => ({
        id: `r${seq}`, seq, seed: 42, userId: 'u-player', characterUserId: 'u-player', username: 'player', characterName: 'Held', label: 'Angriff',
        dice: '2d20kh1+3', total: 18, outcome: null, tone: null, detail, hidden: 0, createdAt: seq, ...extra,
    });

    it('ohne after: nur der aktuelle Stand, keine alten Würfe', async () => {
        withRolls([/SELECT COALESCE\(MAX\(seq\), 0\) AS seq FROM Rolls/, [{ seq: 7 }]]);
        const res = await request(app).get('/api/campaigns/c1/rolls/feed').set('Authorization', tokenFor('other'));
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ cursor: 7, rolls: [], now: expect.any(Number) });
        expect(Math.abs(res.body.now - Date.now())).toBeLessThan(5000);
    });

    it('Design: jeder setzt nur sein eigenes, unbekannte Werte und Fremde abgelehnt', async () => {
        withRolls();
        const put = (user: string, design: string) => request(app).put('/api/campaigns/c1/design').set('Authorization', tokenFor(user)).send({ design, username: 'other' });
        expect((await put('player', 'pirat')).status).toBe(400);
        expect((await put('stranger', 'ranger')).status).toBe(404);
        expect((await put('player', 'ranger')).status).toBe(204);
        expect(grimoire.callsMatching(/UPDATE Users SET design/).map(c => c.params)).toEqual([['ranger', 'u-player']]);
    });

    it('Würfelfarbe: jeder setzt nur seine eigene, nur #rrggbb, null = automatisch', async () => {
        withRolls();
        const put = (user: string, diceColor: unknown) => request(app).put('/api/campaigns/c1/dice-color').set('Authorization', tokenFor(user)).send({ diceColor, username: 'other' });
        expect((await put('player', 'red')).status).toBe(400);
        expect((await put('player', '#12345')).status).toBe(400);
        expect((await put('stranger', '#123456')).status).toBe(404);
        expect((await put('player', '#A1B2C3')).status).toBe(204);
        expect((await put('player', null)).status).toBe(204);
        expect(grimoire.callsMatching(/UPDATE Users SET diceColor/).map(c => c.params)).toEqual([['#a1b2c3', 'u-player'], [null, 'u-player']]);
    });

    it('mit after: neuere Würfe in Reihenfolge, nur bis zum Höchststand, mit Einzelwürfeln; verdeckte gefiltert', async () => {
        withRolls(
            [/SELECT COALESCE\(MAX\(seq\), 0\) AS seq FROM Rolls/, [{ seq: 9 }]],
            [/FROM Rolls r JOIN Users u.*r\.seq > \?/s, [row(8), row(9)]],
        );
        const res = await request(app).get('/api/campaigns/c1/rolls/feed?after=7').set('Authorization', tokenFor('other'));
        expect(res.status).toBe(200);
        expect(res.body.cursor).toBe(9);
        expect(res.body.rolls.map((r: any) => r.seq)).toEqual([8, 9]);
        expect(res.body.rolls[0].faces).toEqual([{ sides: 20, value: 7, dropped: true }, { sides: 20, value: 15, dropped: false }]);
        expect(res.body.rolls[0].seed).toBe(42);
        const query = grimoire.callsMatching(/FROM Rolls r JOIN Users u.*r\.seq > \?/s)[0];
        expect(query.sql).toMatch(/r\.seq <= \?/);
        expect(query.sql).toMatch(/ORDER BY r\.seq ASC/);
        expect(query.sql).toMatch(/r\.hidden <> 1 OR r\.userId = \?/);
        expect(query.params).toEqual(['c1', 7, 9, 'u-other']);
    });

    it('„?“-Wurf: Spieler (auch der Würfelnde) bekommen kein Ergebnis, der DM schon', async () => {
        const exploded = JSON.stringify({ roll: { terms: [{ notation: '1d6!', sign: 1, rolls: [6, 6, 2], kept: [6, 6, 2], subtotal: 14 }] } });
        withRolls(
            [/SELECT COALESCE\(MAX\(seq\), 0\) AS seq FROM Rolls/, [{ seq: 8 }]],
            [/FROM Rolls r JOIN Users u.*r\.seq > \?/s, [row(8, { hidden: 2, detail: exploded, total: 14, outcome: 'Erfolg', tone: 'good' })]],
        );
        const feed = async (user: string, role?: 'dm') => (await request(app).get('/api/campaigns/c1/rolls/feed?after=7').set('Authorization', tokenFor(user, role))).body.rolls[0];
        expect(await feed('player')).toMatchObject({ secret: true, hidden: false, total: null, outcome: null, detail: null, faces: [{ sides: 6, value: 0, dropped: false }] });
        expect(await feed('dm', 'dm')).toMatchObject({ secret: true, total: 14, outcome: { label: 'Erfolg' } });
    });

    it('Cursor wandert auch über verdeckte Würfe (leere Liste, Höchststand)', async () => {
        withRolls(
            [/SELECT COALESCE\(MAX\(seq\), 0\) AS seq FROM Rolls/, [{ seq: 12 }]],
            [/FROM Rolls r JOIN Users u.*r\.seq > \?/s, []],
        );
        const res = await request(app).get('/api/campaigns/c1/rolls/feed?after=10').set('Authorization', tokenFor('other'));
        expect(res.body).toEqual({ cursor: 12, rolls: [], now: expect.any(Number) });
    });
});

describe('Würfel-Animation', () => {
    const use = (row: Record<string, unknown> | null, animation: string | null = null) => {
        grimoire = fakeDb([
            [/SELECT id, userId, hidden, animation IS NOT NULL AS hasAnimation FROM Rolls/, row ? [row] : []],
            [/SELECT animation FROM Rolls/, [{ animation }]],
            [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        ]);
        state.grimoire = grimoire;
    };

    it('nur der Würfelnde lädt hoch, einmalig', async () => {
        use({ id: 'r1', userId: 'u-player', hidden: 0, hasAnimation: 0 });
        const ok = await request(app).put('/api/campaigns/c1/rolls/r1/animation').set('Authorization', tokenFor('player')).send({ recording: '{"x":1}' });
        expect(ok.status).toBe(204);
        expect(grimoire.callsMatching(/UPDATE Rolls SET animation = \?/)[0].params).toEqual(['{"x":1}', 'r1', 'c1']);
        const other = await request(app).put('/api/campaigns/c1/rolls/r1/animation').set('Authorization', tokenFor('other')).send({ recording: '{"x":1}' });
        expect(other.status).toBe(403);
        use({ id: 'r1', userId: 'u-player', hidden: 0, hasAnimation: 1 });
        const again = await request(app).put('/api/campaigns/c1/rolls/r1/animation').set('Authorization', tokenFor('player')).send({ recording: '{"x":1}' });
        expect(again.status).toBe(409);
    });

    it('abrufen: null solange keine da ist; verdeckte Würfe nur DM und Würfelnder', async () => {
        use({ id: 'r1', userId: 'u-player', hidden: 0, hasAnimation: 0 });
        expect((await request(app).get('/api/campaigns/c1/rolls/r1/animation').set('Authorization', tokenFor('other'))).body).toEqual({ recording: null });
        use({ id: 'r1', userId: 'u-player', hidden: 0, hasAnimation: 1 }, '{"rec":true}');
        const res = await request(app).get('/api/campaigns/c1/rolls/r1/animation').set('Authorization', tokenFor('other'));
        expect(res.body).toEqual({ recording: '{"rec":true}' });
        use({ id: 'r2', userId: 'u-dm', hidden: 1, hasAnimation: 1 }, '{"rec":true}');
        expect((await request(app).get('/api/campaigns/c1/rolls/r2/animation').set('Authorization', tokenFor('other'))).status).toBe(404);
        expect((await request(app).get('/api/campaigns/c1/rolls/r2/animation').set('Authorization', tokenFor('dm', 'dm'))).status).toBe(200);
    });
});

describe('Ausrüsten', () => {
    it('Platz kommt aus der Zuordnung Kategorie → Platz (Vorlage, Kampagne ersetzt je Platz)', async () => {
        campaignInventory = { equipSlots: { nebenhand: { categories: [], items: [] }, kopf: { categories: ['c-shields'], items: [] } } };
        const blocked = await request(app).post('/api/campaigns/c1/inventory/items/i1/equip').set('Authorization', tokenFor('player')).send({ slot: 'nebenhand' });
        expect(blocked.status).toBe(400);
        const own = await request(app).post('/api/campaigns/c1/inventory/items/i1/equip').set('Authorization', tokenFor('player')).send({ slot: 'kopf' });
        expect(own.status).toBe(200);
        campaignInventory = {};
    });

    it('Platz muss zur Kategorie passen (Schilde → Nebenhand laut Vorlage)', async () => {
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
