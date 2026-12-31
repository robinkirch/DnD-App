import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { normalizeMapSettings } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';
import { tokenSight } from '../src/services/mapVision';

/**
 * Karten-API ohne echte DB. Kampagne c1 (Grimoire g1), DM = "dm", Spieler = "player" und "other".
 * Karten: m1 (sichtbar), m2 (verborgen). Markierungen auf m1: k1 (DM, alle), k2 (DM, nur DM), k3 (von "other").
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
const { applyFogStroke, coveredAt, ensureFog, fillFog, renderFogged } = await import('../src/services/mapFog');
const { storage } = await import('../src/services/images');
const { openConnection, resetLiveBus, setPresence } = await import('../src/services/liveBus');

const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };
const MAPS: any[] = [
    { id: 'm1', name: 'Nebelküste', imageKey: 'grimoires/g1/maps/m1-abc', hidden: 0, sortOrder: 0, markerCount: 2 },
    { id: 'm2', name: 'Geheimes Versteck', imageKey: 'grimoires/g1/maps/m2-abc', hidden: 1, sortOrder: 1, markerCount: 0 },
];
const MARKERS = [
    { id: 'k1', mapId: 'm1', type: 'city', x: 0.2, y: 0.6, label: 'Velmar', color: '#8a1c2b', refType: 'questboard', refId: 'qb1', visibility: 'all', creatorId: 'u-dm', updatedAt: 1 },
    { id: 'k2', mapId: 'm1', type: 'battle', x: 0.4, y: 0.7, label: 'Kultisten', color: null, refType: null, refId: null, visibility: 'dm', creatorId: 'u-dm', updatedAt: 2 },
    { id: 'k3', mapId: 'm1', type: 'question', x: 0.8, y: 0.4, label: 'Turm?', color: null, refType: 'note', refId: 'n1', visibility: 'all', creatorId: 'u-other', updatedAt: 3 },
];

const BOARDS = [{ id: 'qb1', cityName: 'Velmar' }, { id: 'qb2', cityName: 'Hafen' }];

type StrokeRow = { id: string; mapId: string; color: string; width: string; points: string; creatorId: string; createdAt: number };
let STROKES: StrokeRow[] = [];
let strokeCount = 0;

let main: FakeDb;
let grimoire: FakeDb;
let settings: string | null;
let fog: { mask: string; version: number; renderedKey?: string; renderedFor?: string } | null;
let dataUri = '';

beforeAll(async () => {
    const png = await sharp({ create: { width: 300, height: 200, channels: 3, background: { r: 30, g: 90, b: 70 } } }).png().toBuffer();
    dataUri = `data:image/png;base64,${png.toString('base64')}`;
});

beforeEach(() => {
    fog = null;
    settings = JSON.stringify({ playerStamps: ['flag', 'question'] });
    STROKES = [
        { id: 's1', mapId: 'm1', color: '#8a1c2b', width: 'medium', points: '[0.1,0.1,0.2,0.2]', creatorId: 'u-dm', createdAt: 1 },
        { id: 's2', mapId: 'm1', color: '#2f6fb8', width: 'thin', points: '[0.5,0.5,0.6,0.55,0.7]', creatorId: 'u-other', createdAt: 2 },
    ];
    strokeCount = 2;
    main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player', 'other'].includes(String(p[1])) ? [CAMPAIGN] : [])],
    ]);
    grimoire = fakeDb([
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/SELECT id, username, characterName, characterImageKey FROM Users WHERE id IN/, (p: unknown[]) => (p as string[]).map(id => ({ id, username: id.slice(2), characterName: id === 'u-other' ? 'Kael' : null, characterImageKey: null }))],
        [/SELECT mapSettings FROM Campaigns/, () => [{ mapSettings: settings }]],
        [/UPDATE Campaigns SET mapSettings/, (p: unknown[]) => { settings = String(p[0]); return { affectedRows: 1 }; }],
        [/FROM Maps m LEFT JOIN MapFog f ON f\.mapId = m\.id WHERE m\.campaignId = \?/, () => MAPS.map(m => ({ ...m, fog: fog && m.id === 'm1' ? 1 : 0, fogVersion: fog?.version ?? null }))],
        [/FROM Maps m LEFT JOIN MapFog f ON f\.mapId = m\.id WHERE m\.id = \?/, (p: unknown[]) => MAPS.filter(m => m.id === p[0]).map(m => ({ ...m, fog: fog && m.id === 'm1' ? 1 : 0, fogVersion: fog?.version ?? null }))],
        [/SELECT mapId, type, x, y, refType, refId, creatorId, size FROM MapMarkers/, () => MARKERS.filter(k => k.mapId === 'm1' && k.visibility === 'all')],
        [/FROM MapFog WHERE mapId = \?/, () => (fog ? [fog] : [])],
        [/UPDATE MapFog SET mask = \?, version = \?/, (p: unknown[]) => { fog = { ...fog!, mask: String(p[0]), version: Number(p[1]), explored: p[2] as string | null, locked: p[3] as string | null }; return { affectedRows: 1 }; }],
        [/UPDATE MapFog SET renderedKey = \?/, (p: unknown[]) => { fog = { ...fog!, renderedKey: String(p[0]), renderedFor: String(p[1]) }; return { affectedRows: 1 }; }],
        [/INSERT IGNORE INTO MapFog/, (p: unknown[]) => { fog = { mask: String(p[1]), version: 1 }; return { affectedRows: 1 }; }],
        [/SELECT COALESCE\(MAX\(sortOrder\), -1\) AS maxOrder FROM Maps/, [{ maxOrder: 59 }]],
        [/FROM MapMarkers WHERE mapId = \? AND campaignId = \? AND id IN/, (p: unknown[]) => MARKERS.filter(k => k.mapId === p[0] && p.slice(2).includes(k.id))],
        [/FROM MapMarkers WHERE mapId = \? AND campaignId = \?/, (p: unknown[]) => MARKERS.filter(k => k.mapId === p[0] && (p[2] === undefined || k.id === p[2]))],
        [/SELECT id, type, x, y, label, color, icon, refType, refId, visibility, creatorId, playersMove, facing, sightX, sightY, sightFacing, sightOff, size, peekWall FROM MapMarkers WHERE id = \?/, (p: unknown[]) => MARKERS.filter(k => k.id === p[0])],
        [/SELECT name, hidden FROM Maps WHERE id = \?/, (p: unknown[]) => MAPS.filter(m => m.id === p[0])],
        [/SELECT COUNT\(\*\) AS n FROM MapMarkers/, [{ n: 3 }]],
        [/SELECT id, cityName FROM QuestBoards WHERE campaignId = \? AND id IN/, (p: unknown[]) => BOARDS.filter(b => p.slice(1).includes(b.id))],
        [/SELECT cityName FROM QuestBoards WHERE id = \?/, (p: unknown[]) => BOARDS.filter(b => b.id === p[0])],
        [/SELECT questBoardId FROM MapQuestBoards WHERE mapId = \?/, (p: unknown[]) => (p[0] === 'm1' ? [{ questBoardId: 'qb1' }] : [])],
        [/SELECT mapId, questBoardId FROM MapQuestBoards/, [{ mapId: 'm1', questBoardId: 'qb1' }, { mapId: 'm2', questBoardId: 'qb2' }]],
        [/SELECT DISTINCT mapId, refId FROM MapMarkers/, (p: unknown[]) => (p[1] ? [{ mapId: 'm1', refId: 'q1' }, { mapId: 'm1', refId: 'q-geheim' }] : [{ mapId: 'm1', refId: 'q1' }])],
        [/SELECT id, title AS name FROM Notes/, [{ id: 'n1', name: 'Der alte Turm' }]],
        [/SELECT id, mapId, color, width, points, shape, breadth, locked, creatorId, createdAt FROM MapStrokes/, (p: unknown[]) => STROKES.filter(s => s.mapId === p[0] && (p[2] === undefined || s.id === p[2]))],
        [/SELECT COUNT\(\*\) AS n FROM MapStrokes/, () => [{ n: strokeCount }]],
        [/INSERT INTO MapStrokes/, (p: unknown[]) => { STROKES.push({ id: String(p[0]), mapId: String(p[1]), color: String(p[3]), width: String(p[4]), points: String(p[5]), creatorId: String(p[6]), createdAt: Number(p[7]), shape: p[8] ?? null, breadth: p[9] ?? null } as any); return { affectedRows: 1 }; }],
        [/DELETE FROM MapStrokes WHERE mapId = \? AND campaignId = \?$/, () => ({ affectedRows: 2 })],
        [/SELECT creatorId FROM MapStrokes WHERE id = \?/, (p: unknown[]) => STROKES.filter(s => s.id === p[0])],
        [/UPDATE MapStrokes SET/, (p: unknown[]) => {
            const stroke = STROKES.find(s => s.id === p[p.length - 3]) as any;
            const sql = grimoire.calls.at(-1)!.sql;
            let i = 0;
            if (/locked = \?/.test(sql)) stroke.locked = p[i++];
            if (/points = \?/.test(sql)) stroke.points = p[i++];
            return { affectedRows: 1 };
        }],
    ]);
    state.main = main;
    state.grimoire = grimoire;
});

describe('Karten-Einstellungen', () => {
    it('Standard: Spieler dürfen Fahne und Fragezeichen; die frühere Hervorhebung fällt weg', () => {
        expect(normalizeMapSettings({ highlightedMapId: 'm1' })).toEqual({ playerStamps: ['flag', 'question'] });
        expect(normalizeMapSettings({ playerStamps: ['flag', 'gibtsnicht', 'flag'] }).playerStamps).toEqual(['flag']);
    });
});

describe('Monsterfiguren', () => {
    const url = '/api/campaigns/c1/maps/m1/markers';
    const body = { type: 'monster', x: 0.5, y: 0.5, ref: { type: 'monster', id: 'mon1' }, size: 'large' };

    it('nur der DM, nur mit Eintrag aus dem Bestiarium, mit Größe', async () => {
        grimoire.on(/SELECT id FROM Monsters WHERE id = \? AND campaignId = \?/, (p: unknown[]) => (p[0] === 'mon1' ? [{ id: 'mon1' }] : []));
        expect((await request(app).post(url).set('Authorization', tokenFor('player')).send(body)).status).toBe(403);
        expect((await request(app).post(url).set('Authorization', tokenFor('dm', 'dm')).send({ ...body, ref: null })).status).toBe(400);
        expect((await request(app).post(url).set('Authorization', tokenFor('dm', 'dm')).send({ ...body, ref: { type: 'monster', id: 'weg' } })).status).toBe(400);
        await request(app).post(url).set('Authorization', tokenFor('dm', 'dm')).send(body);
        const insert = grimoire.callsMatching(/INSERT INTO MapMarkers/).at(-1)!;
        expect(insert.params).toContain('large');
        expect(insert.sql.match(/\?/g)!.length).toBe(insert.params.length);
    });
});

describe('Karten', () => {
    it('Spieler sehen keine verborgenen Karten, der DM schon', async () => {
        const player = await request(app).get('/api/campaigns/c1/maps').set('Authorization', tokenFor('player'));
        expect(player.status).toBe(200);
        expect(player.body.maps.map((m: any) => m.id)).toEqual(['m1']);
        expect(player.body.maps[0].image).toMatch(/\/api\/images\/f\/grimoires\/g1\/maps\/m1-abc\.webp\?exp=/);
        const dm = await request(app).get('/api/campaigns/c1/maps').set('Authorization', tokenFor('dm', 'dm'));
        expect(dm.body.maps.map((m: any) => m.id)).toEqual(['m1', 'm2']);
    });

    it('anlegen, ändern, löschen und Einstellungen nur für den DM', async () => {
        const auth = tokenFor('player');
        expect((await request(app).post('/api/campaigns/c1/maps').set('Authorization', auth).send({ name: 'X', image: dataUri })).status).toBe(403);
        expect((await request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', auth).send({ name: 'X' })).status).toBe(403);
        expect((await request(app).delete('/api/campaigns/c1/maps/m1').set('Authorization', auth)).status).toBe(403);
        expect((await request(app).patch('/api/campaigns/c1/maps/settings').set('Authorization', auth).send({ playerStamps: [] })).status).toBe(403);
    });

    it('DM legt eine Karte mit Bild an (ohne Bild → 400)', async () => {
        const dm = tokenFor('dm', 'dm');
        expect((await request(app).post('/api/campaigns/c1/maps').set('Authorization', dm).send({ name: 'Ohne Bild', image: 'keins' })).status).toBe(400);
        const res = await request(app).post('/api/campaigns/c1/maps').set('Authorization', dm).send({ name: 'Weltkarte', image: dataUri });
        expect(res.status).toBe(201);
        const insert = grimoire.callsMatching(/INSERT INTO Maps/)[0];
        expect(insert.params[2]).toBe('Weltkarte');
        expect(String(insert.params[3])).toMatch(/^grimoires\/g1\/maps\/[0-9a-f]+-[0-9a-f]{16}$/);
        expect(insert.params[5]).toBe(60); // ans Ende, keine Höchstzahl je Kampagne
        expect(insert.params[7]).toBeNull(); // feste Stempelgröße
    });

    it('Stempelgröße: Anteil der Kartenbreite, null = feste Größe, außerhalb der Grenzen → 400', async () => {
        const dm = tokenFor('dm', 'dm');
        const patch = (stampSize: unknown) => request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', dm).send({ stampSize });
        expect((await patch(0.001)).status).toBe(400);
        expect((await patch(0.9)).status).toBe(400);
        expect((await patch(0.02)).status).toBe(200);
        expect((await patch(null)).status).toBe(200);
        expect(grimoire.callsMatching(/UPDATE Maps SET stampSize = \?/).map(c => c.params[0])).toEqual([0.02, null]);
    });

    it('Spieler-Stempel festlegen', async () => {
        const res = await request(app).patch('/api/campaigns/c1/maps/settings').set('Authorization', tokenFor('dm', 'dm')).send({ playerStamps: ['flag'] });
        expect(res.status).toBe(200);
        expect(JSON.parse(settings!)).toEqual({ playerStamps: ['flag'] });
    });

    it('verborgene Karte gibt es für Spieler nicht (404)', async () => {
        const res = await request(app).get('/api/campaigns/c1/maps/m2/markers').set('Authorization', tokenFor('player'));
        expect(res.status).toBe(404);
    });
});

describe('Karten ↔ Questbretter', () => {
    it('Karten liefern verknüpfte Bretter und markierte Quests (Spieler ohne „nur DM“)', async () => {
        const player = await request(app).get('/api/campaigns/c1/maps').set('Authorization', tokenFor('player'));
        expect(player.body.maps[0]).toMatchObject({ id: 'm1', questBoardIds: ['qb1'], questIds: ['q1'] });
        const dm = await request(app).get('/api/campaigns/c1/maps').set('Authorization', tokenFor('dm', 'dm'));
        expect(dm.body.maps[0].questIds).toEqual(['q1', 'q-geheim']);
        expect(dm.body.maps[1].questBoardIds).toEqual(['qb2']);
    });

    it('DM verknüpft Bretter (ersetzt alle); fremde Bretter → 400, Spieler → 403', async () => {
        const dm = tokenFor('dm', 'dm');
        const res = await request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', dm).send({ questBoardIds: ['qb1', 'qb2', 'qb2'] });
        expect(res.status).toBe(200);
        expect(grimoire.callsMatching(/DELETE FROM MapQuestBoards WHERE mapId/)[0].params).toEqual(['m1']);
        expect(grimoire.callsMatching(/INSERT INTO MapQuestBoards/).map(c => c.params)).toEqual([['m1', 'qb1'], ['m1', 'qb2']]);

        const foreign = await request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', dm).send({ questBoardIds: ['qb-fremd'] });
        expect(foreign.status).toBe(400);
        const player = await request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', tokenFor('player')).send({ questBoardIds: [] });
        expect(player.status).toBe(403);
    });

    it('neue Karte mit Brettern', async () => {
        const res = await request(app).post('/api/campaigns/c1/maps').set('Authorization', tokenFor('dm', 'dm')).send({ name: 'Stadtplan', image: dataUri, questBoardIds: ['qb1'] });
        expect(res.status).toBe(201);
        expect(grimoire.callsMatching(/INSERT INTO MapQuestBoards/).map(c => c.params[1])).toEqual(['qb1']);
    });
});

describe('Markierungen', () => {
    it('Spieler bekommen keine „nur DM“-Markierungen; Verweise werden aufgelöst', async () => {
        const res = await request(app).get('/api/campaigns/c1/maps/m1/markers').set('Authorization', tokenFor('player'));
        expect(res.status).toBe(200);
        expect(grimoire.callsMatching(/FROM MapMarkers WHERE mapId = \?/)[0].sql).toContain("visibility = 'all'");
        const k1 = res.body.find((k: any) => k.id === 'k1');
        expect(k1.ref).toEqual({ type: 'questboard', id: 'qb1', name: 'Velmar', exists: true, access: true });
        expect(k1.editable).toBe(false);
        const k3 = res.body.find((k: any) => k.id === 'k3');
        expect(k3).toMatchObject({ creatorName: 'Kael', mine: false, ref: { type: 'note', name: 'Der alte Turm', exists: true, access: true } });
    });

    it('verborgenes Questbrett: Markierungen mit Verweis darauf fehlen für Spieler, der DM sieht sie', async () => {
        grimoire.on(/SELECT id FROM QuestBoards WHERE campaignId = \? AND hidden = 1/, [{ id: 'qb1' }]);
        const player = await request(app).get('/api/campaigns/c1/maps/m1/markers').set('Authorization', tokenFor('player'));
        expect(player.body.map((k: any) => k.id)).not.toContain('k1');
        const dm = await request(app).get('/api/campaigns/c1/maps/m1/markers').set('Authorization', tokenFor('dm', 'dm'));
        expect(dm.body.map((k: any) => k.id)).toContain('k1');
    });

    it('verborgene Notiz: Markierungen mit Verweis darauf fehlen für Spieler, der DM sieht sie', async () => {
        grimoire.on(/SELECT id FROM Notes WHERE campaignId = \? AND hidden = 1/, [{ id: 'n1' }]);
        const player = await request(app).get('/api/campaigns/c1/maps/m1/markers').set('Authorization', tokenFor('player'));
        expect(player.body.map((k: any) => k.id)).not.toContain('k3');
        const dm = await request(app).get('/api/campaigns/c1/maps/m1/markers').set('Authorization', tokenFor('dm', 'dm'));
        expect(dm.body.map((k: any) => k.id)).toContain('k3');
    });

    it('Spielerfigur: nur der DM, nur mit Verweis auf einen Spieler', async () => {
        const post = (auth: string, body: object) => request(app).post('/api/campaigns/c1/maps/m1/markers').set('Authorization', auth).send({ type: 'player', x: 0.5, y: 0.5, ...body });
        const ref = { type: 'user', id: 'player' };
        expect((await post(tokenFor('player'), { ref })).status).toBe(403);
        const dm = tokenFor('dm', 'dm');
        expect((await post(dm, {})).status).toBe(400);
        expect((await post(dm, { ref: { type: 'note', id: 'n1' } })).status).toBe(400);
        expect((await post(dm, { ref })).status).toBe(201);
        expect(grimoire.callsMatching(/INSERT INTO MapMarkers/)).toHaveLength(1);
        // Ein normaler Stempel wird nicht ohne Spieler zur Figur
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/markers/k1').set('Authorization', dm).send({ type: 'player' })).status).toBe(400);
    });

    it('Verschieben: Spielerfiguren für alle Spieler frei, andere Markierungen nur nach Freigabe durch den DM (nur die Position)', async () => {
        MARKERS.push({ id: 'k4', mapId: 'm1', type: 'player', x: 0.5, y: 0.5, label: null, color: null, refType: 'user', refId: 'player', visibility: 'all', creatorId: 'u-dm', updatedAt: 4 });
        MARKERS.push({ id: 'k5', mapId: 'm1', type: 'flag', x: 0.6, y: 0.5, label: 'Kiste', color: null, refType: null, refId: null, visibility: 'all', creatorId: 'u-dm', updatedAt: 5, playersMove: 1 } as any);
        try {
            const player = tokenFor('player');
            const patch = (auth: string, id: string, body: object) => request(app).patch(`/api/campaigns/c1/maps/m1/markers/${id}`).set('Authorization', auth).send(body);
            const list = await request(app).get('/api/campaigns/c1/maps/m1/markers').set('Authorization', player);
            const byId = Object.fromEntries((list.body as any[]).map(k => [k.id, k]));
            expect(byId.k4).toMatchObject({ editable: false, movable: true, playersMove: true });
            expect(byId.k5).toMatchObject({ editable: false, movable: true, playersMove: true });
            expect(byId.k1).toMatchObject({ editable: false, movable: false, playersMove: false });
            // Fremde Spielerfigur (Verweis auf „player“) verschiebt auch „other“
            expect((await patch(tokenFor('other'), 'k4', { x: 0.3, y: 0.4 })).status).toBe(200);
            expect((await patch(player, 'k5', { x: 0.3 })).status).toBe(200);
            expect(grimoire.callsMatching(/UPDATE MapMarkers SET x = \?/)).toHaveLength(2);
            expect((await patch(player, 'k1', { x: 0.3 })).status).toBe(403);
            expect((await patch(player, 'k4', { x: 0.3, label: 'Ich' })).status).toBe(403);
            expect((await patch(player, 'k5', { playersMove: false })).status).toBe(403);
            expect((await request(app).delete('/api/campaigns/c1/maps/m1/markers/k4').set('Authorization', player)).status).toBe(403);
            const drag = await request(app).post('/api/campaigns/c1/maps/m1/markers/k5/drag').set('Authorization', player).send({ connectionId: 'conn-player', x: 0.2, y: 0.5 });
            expect(drag.status).toBe(204);
            // Freigabe setzt nur der DM
            expect((await patch(tokenFor('dm', 'dm'), 'k1', { playersMove: true })).status).toBe(200);
            expect(grimoire.callsMatching(/UPDATE MapMarkers SET playersMove = \?/).at(-1)?.params[0]).toBe(1);
            await request(app).post('/api/campaigns/c1/maps/m1/markers').set('Authorization', player).send({ type: 'flag', x: 0.5, y: 0.5, playersMove: true });
            expect(grimoire.callsMatching(/INSERT INTO MapMarkers/).at(-1)?.params[14]).toBe(0);
        } finally {
            for (const id of ['k4', 'k5']) MARKERS.splice(MARKERS.findIndex(k => k.id === id), 1);
        }
    });

    it('Spieler setzen nur erlaubte Stempel, Sichtbarkeit immer „alle“', async () => {
        const auth = tokenFor('player');
        const denied = await request(app).post('/api/campaigns/c1/maps/m1/markers').set('Authorization', auth).send({ type: 'battle', x: 0.5, y: 0.5 });
        expect(denied.status).toBe(403);
        const ok = await request(app).post('/api/campaigns/c1/maps/m1/markers').set('Authorization', auth).send({ type: 'flag', x: 0.5, y: 0.5, label: 'Lager', visibility: 'dm' });
        expect(ok.status).toBe(201);
        const insert = grimoire.callsMatching(/INSERT INTO MapMarkers/)[0];
        expect(insert.params[11]).toBe('all');
        expect(insert.params[12]).toBe('u-player');
    });

    it('Eigenes Symbol: nur mit Schlüssel, Spieler nur, wenn der DM es erlaubt', async () => {
        const dm = tokenFor('dm', 'dm');
        const post = (auth: string, body: object) => request(app).post('/api/campaigns/c1/maps/m1/markers').set('Authorization', auth).send({ type: 'icon', x: 0.5, y: 0.5, ...body });
        expect((await post(dm, {})).status).toBe(400);
        expect((await post(dm, { icon: '../etc' })).status).toBe(400);
        expect((await post(dm, { icon: 'dragon-head', color: '#2f6fb8' })).status).toBe(201);
        expect(grimoire.callsMatching(/INSERT INTO MapMarkers/)[0].params[8]).toBe('dragon-head');
        // Anderer Stempel speichert kein Symbol
        await post(dm, { type: 'flag', icon: 'dragon-head' });
        expect(grimoire.callsMatching(/INSERT INTO MapMarkers/)[1].params[8]).toBeNull();
        expect((await post(tokenFor('player'), { icon: 'castle' })).status).toBe(403);
        settings = JSON.stringify({ highlightedMapId: null, playerStamps: ['icon'] });
        expect((await post(tokenFor('player'), { icon: 'castle' })).status).toBe(201);
        // Stempel → Symbol nur mit Schlüssel, Symbol ändern geht
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/markers/k1').set('Authorization', dm).send({ type: 'icon' })).status).toBe(400);
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/markers/k1').set('Authorization', dm).send({ type: 'icon', icon: 'castle' })).status).toBe(200);
        expect(grimoire.callsMatching(/UPDATE MapMarkers SET type = \?, icon = \?/).at(-1)?.params.slice(0, 2)).toEqual(['icon', 'castle']);
    });

    it('Position außerhalb der Karte → 400', async () => {
        const res = await request(app).post('/api/campaigns/c1/maps/m1/markers').set('Authorization', tokenFor('dm', 'dm')).send({ type: 'flag', x: 1.5, y: 0.5 });
        expect(res.status).toBe(400);
    });

    it('fremde Markierungen ändern nur der DM; „nur DM“-Markierung für Spieler 404', async () => {
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/markers/k3').set('Authorization', tokenFor('player')).send({ x: 0.1 })).status).toBe(403);
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/markers/k3').set('Authorization', tokenFor('other')).send({ x: 0.1, y: 0.2 })).status).toBe(200);
        expect((await request(app).delete('/api/campaigns/c1/maps/m1/markers/k2').set('Authorization', tokenFor('player'))).status).toBe(404);
        const dm = await request(app).patch('/api/campaigns/c1/maps/m1/markers/k3').set('Authorization', tokenFor('dm', 'dm')).send({ visibility: 'dm', ref: null });
        expect(dm.status).toBe(200);
        const update = grimoire.callsMatching(/UPDATE MapMarkers SET/).at(-1)!;
        expect(update.sql).toContain('visibility = ?');
        expect(update.sql).toContain('refType = ?');
    });
});

describe('Sichtweite überschreiben', () => {
    it('nur der DM und nur an Spielerfiguren', async () => {
        const body = { sightOverride: { distance: 30, unit: 'm' } };
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/markers/k3').set('Authorization', tokenFor('other')).send(body)).status).toBe(403);
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/markers/k1').set('Authorization', tokenFor('dm', 'dm')).send(body)).status).toBe(400);
    });

    it('Überschreibung vor Bogen vor Standard, in der Einheit der Karte', () => {
        const anna = { sight: { distance: 24, unit: 'm' as const }, flying: false };
        expect(tokenSight(anna, null, 'm')).toMatchObject({ distance: 24, unit: 'm', source: 'template' });
        expect(tokenSight(undefined, null, 'ft')).toMatchObject({ distance: 18, unit: 'm', source: 'default' });
        expect(tokenSight(anna, 10, 'ft')).toMatchObject({ distance: 32.81, unit: 'ft', source: 'override', base: { distance: 24, source: 'template' } });
    });
});

describe('Sicht einfrieren', () => {
    const TOKEN = { id: 'kp', mapId: 'm1', type: 'player', x: 0.3, y: 0.3, label: null, color: null, refType: 'user', refId: 'player', visibility: 'all', creatorId: 'u-dm', updatedAt: 9, facing: 45, sightX: null, sightY: null, sightFacing: null };
    const withVision = async () => {
        const mask = await sharp({ create: { width: 20, height: 20, channels: 4, background: { r: 107, g: 110, b: 116, alpha: 1 } } }).png().toBuffer();
        fog = { mask: mask.toString('base64'), version: 1 };
        grimoire.on(/FROM Maps m LEFT JOIN MapFog f ON f\.mapId = m\.id WHERE m\.id = \?/, () => [{ ...MAPS[0], fog: 1, fogVersion: fog?.version ?? 1, vision: JSON.stringify({ enabled: true }) }]);
        grimoire.on(/FROM MapMarkers WHERE id = \?/, (p: unknown[]) => (p[0] === 'kp' ? [TOKEN] : MARKERS.filter(k => k.id === p[0])));
    };
    const sightParams = () => {
        const call = grimoire.callsMatching(/UPDATE MapMarkers SET/).at(-1)!;
        const columns = call.sql.slice(call.sql.indexOf('SET') + 4, call.sql.indexOf('WHERE')).split(',').map(c => c.trim().split(' ')[0]);
        return Object.fromEntries(columns.map((c, i) => [c, call.params[i]]).filter(([c]) => String(c).startsWith('sight')));
    };

    it('stellt der DM eine Spielerfigur in den Nebel, verliert sie ihre Sicht', async () => {
        await withVision();
        const res = await request(app).patch('/api/campaigns/c1/maps/m1/markers/kp').set('Authorization', tokenFor('dm', 'dm')).send({ x: 0.8, y: 0.8 });
        expect(res.status).toBe(200);
        expect(sightParams()).toEqual({ sightX: null, sightY: null, sightFacing: null, sightOff: 1 });
    });

    it('stellt der DM sie auf Erkundetes oder Sichtbares, sieht sie von dort', async () => {
        await withVision();
        const clear = await sharp({ create: { width: 20, height: 20, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
        fog = { mask: clear.toString('base64'), version: 7 }; // andere Version, sonst greift der Zwischenspeicher der Maske
        const res = await request(app).patch('/api/campaigns/c1/maps/m1/markers/kp').set('Authorization', tokenFor('dm', 'dm')).send({ x: 0.8, y: 0.8 });
        expect(res.status).toBe(200);
        expect(sightParams()).toEqual({ sightX: null, sightY: null, sightFacing: null, sightOff: 0 });
    });

    it('ein Spieler, der normal zieht, löst die Sicht wieder', async () => {
        await withVision();
        const res = await request(app).patch('/api/campaigns/c1/maps/m1/markers/kp').set('Authorization', tokenFor('player')).send({ x: 0.31, y: 0.3 });
        expect(res.status).toBe(200);
        expect(sightParams()).toEqual({ sightX: null, sightY: null, sightFacing: null, sightOff: 0 });
    });
});

describe('Ziehen (flüchtig)', () => {
    const fakeRes = () => { const res = { text: '', write(chunk: string) { res.text += chunk; return true; }, end() {} }; return res; };
    const listen = (username: string, isDm = false) => {
        const res = fakeRes();
        openConnection({ campaignId: 'c1', grimoireId: 'g1', username, isDm, res: res as any, id: `conn-${username}` });
        return () => res.text.split('\n\n').filter(b => b.includes('event: transient')).map(b => JSON.parse(b.split('data: ')[1]));
    };
    afterEach(() => resetLiveBus());

    it('reicht Zwischenstände weiter, ohne zu speichern; nur DM oder Ersteller; „nur DM“ bleibt beim DM', async () => {
        const dmSees = listen('dm', true);
        const playerSees = listen('player');
        const drag = (user: string, marker: string, x: number) => request(app).post(`/api/campaigns/c1/maps/m1/markers/${marker}/drag`)
            .set('Authorization', tokenFor(user, user === 'dm' ? 'dm' : 'player')).send({ connectionId: `conn-${user}`, x, y: 0.5 });

        expect((await drag('other', 'k3', 0.3)).status).toBe(204);
        expect(playerSees()).toEqual([{ kind: 'marker-drag', mapId: 'm1', markerId: 'k3', x: 0.3, y: 0.5, by: 'other' }]);
        expect((await drag('player', 'k3', 0.4)).status).toBe(403);     // fremde Markierung
        expect((await drag('player', 'k2', 0.4)).status).toBe(404);     // „nur DM“ gibt es für Spieler nicht
        expect((await drag('dm', 'k2', 0.6)).status).toBe(204);
        expect(dmSees().map(m => m.markerId)).toEqual(['k3']);           // eigene Nachricht kommt nicht zurück
        expect(playerSees().map(m => m.markerId)).toEqual(['k3']);       // k2 nur für den DM
        expect(grimoire.callsMatching(/UPDATE MapMarkers/)).toHaveLength(0);
    });

    it('Mehrfachauswahl und gemeinsames Ziehen: nur erlaubte Markierungen, „nur DM“ bleibt beim DM', async () => {
        const playerSees = listen('player');
        const select = await request(app).post('/api/campaigns/c1/maps/m1/select').set('Authorization', tokenFor('dm', 'dm'))
            .send({ connectionId: 'conn-dm', markerId: 'k3', markerIds: ['k1', 'k3', 'gibtsnicht'] });
        expect(select.status).toBe(204);
        expect(playerSees()).toEqual([{ kind: 'marker-select', mapId: 'm1', markerId: 'k3', markerIds: ['k1', 'k3'], by: 'dm' }]);
        const drag = (user: string, others: object[]) => request(app).post('/api/campaigns/c1/maps/m1/markers/k3/drag')
            .set('Authorization', tokenFor(user, user === 'dm' ? 'dm' : 'player')).send({ connectionId: `conn-${user}`, x: 0.3, y: 0.5, end: true, others });
        expect((await drag('other', [{ markerId: 'k1', x: 0.1, y: 0.1 }])).status).toBe(403);   // k1 darf „other“ nicht verschieben
        expect((await drag('dm', [{ markerId: 'k1', x: 0.1, y: 0.1 }])).status).toBe(204);
        expect(playerSees().at(-1)).toMatchObject({ markerId: 'k3', others: [{ markerId: 'k1', x: 0.1, y: 0.1 }] });
        await drag('dm', [{ markerId: 'k2', x: 0.1, y: 0.1 }]);
        expect(playerSees()).toHaveLength(2);                                                    // mit „nur DM“-Markierung nur an den DM
    });

    it('Ziehen auf Karten mit Nebel sehen alle live (Wunsch des Users)', async () => {
        fog = { mask: '', version: 1 };
        const playerSees = listen('player');
        await request(app).post('/api/campaigns/c1/maps/m1/markers/k1/drag').set('Authorization', tokenFor('dm', 'dm')).send({ connectionId: 'conn-dm', x: 0.5, y: 0.5 });
        expect(playerSees()).toEqual([expect.objectContaining({ kind: 'marker-drag', markerId: 'k1' })]);
    });

    it('Auswahl einer Markierung geht an alle anderen, auch direkt hintereinander (nicht gedrosselt)', async () => {
        const playerSees = listen('player');
        const dm = tokenFor('dm', 'dm');
        await request(app).post('/api/campaigns/c1/maps/m1/select').set('Authorization', dm).send({ connectionId: 'conn-dm', markerId: 'k1' }).expect(204);
        await request(app).post('/api/campaigns/c1/maps/m1/select').set('Authorization', dm).send({ connectionId: 'conn-dm', markerId: null }).expect(204);
        expect(playerSees()).toEqual([
            { kind: 'marker-select', mapId: 'm1', markerId: 'k1', by: 'dm' },
            { kind: 'marker-select', mapId: 'm1', markerId: null, by: 'dm' },
        ]);
    });
});

describe('Protokoll', () => {
    const logs = () => grimoire.callsMatching(/INSERT INTO Logs/).map(c => String(c.params[6]));

    it('Markierung setzen, ändern, löschen landet im Protokoll; Verschieben nicht', async () => {
        const auth = tokenFor('other');
        await request(app).post('/api/campaigns/c1/maps/m1/markers').set('Authorization', auth)
            .send({ type: 'flag', x: 0.5, y: 0.5, label: 'Lager', ref: { type: 'questboard', id: 'qb1' } });
        await request(app).patch('/api/campaigns/c1/maps/m1/markers/k3').set('Authorization', auth).send({ label: 'Alter Turm', ref: { type: 'quest', id: 'q1' } });
        await request(app).patch('/api/campaigns/c1/maps/m1/markers/k3').set('Authorization', auth).send({ x: 0.1, y: 0.2 }); // Verschieben: kein Eintrag
        await request(app).delete('/api/campaigns/c1/maps/m1/markers/k3').set('Authorization', auth);
        expect(logs()).toEqual([
            'Marker "Lager" (flag) placed on map "Nebelküste" by {{user:u-other}}, linked to questboard "Velmar"',
            'Marker "Alter Turm" (question) on map "Nebelküste" changed by {{user:u-other}}: text "Turm?" → "Alter Turm", linked to {{quest:q1}}',
            'Marker "Turm?" (question) removed from map "Nebelküste" by {{user:u-other}}',
        ]);
    });

    it('„nur DM“-Markierungen bleiben aus dem Protokoll, Aufdecken wird protokolliert', async () => {
        const dm = tokenFor('dm', 'dm');
        await request(app).post('/api/campaigns/c1/maps/m1/markers').set('Authorization', dm).send({ type: 'battle', x: 0.5, y: 0.5, label: 'Hinterhalt', visibility: 'dm' });
        await request(app).patch('/api/campaigns/c1/maps/m1/markers/k2').set('Authorization', dm).send({ label: 'Geheim' });
        await request(app).delete('/api/campaigns/c1/maps/m1/markers/k2').set('Authorization', dm);
        expect(logs()).toEqual([]);
        await request(app).patch('/api/campaigns/c1/maps/m1/markers/k2').set('Authorization', dm).send({ visibility: 'all' });
        await request(app).patch('/api/campaigns/c1/maps/m1/markers/k1').set('Authorization', dm).send({ visibility: 'dm' });
        expect(logs()).toEqual([
            'Marker "Kultisten" (battle) on map "Nebelküste" revealed to players by {{user:u-dm}}',
            'Marker "Velmar" (city) on map "Nebelküste" hidden from players by {{user:u-dm}}',
        ]);
    });

    it('Änderungen an Karten: umbenennen, Bretter, verbergen; verborgene Karten nicht', async () => {
        const dm = tokenFor('dm', 'dm');
        await request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', dm).send({ name: 'Küste', questBoardIds: ['qb2'] });
        await request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', dm).send({ hidden: true });
        await request(app).patch('/api/campaigns/c1/maps/m2').set('Authorization', dm).send({ name: 'Geheim 2' });
        await request(app).patch('/api/campaigns/c1/maps/settings').set('Authorization', dm).send({ playerStamps: ['flag'] });
        expect(logs()).toEqual([
            'Map "Nebelküste" renamed to "Küste" by {{user:u-dm}}',
            'Map "Küste" linked to questboard "Hafen" by {{user:u-dm}}',
            'Map "Küste" unlinked from questboard "Velmar" by {{user:u-dm}}',
            'Map "Nebelküste" hidden from players by {{user:u-dm}}',
            'Stamps for players set to flag by {{user:u-dm}}',
        ]);
    });
});

describe('Zeichnungen', () => {
    it('Spieler lesen Striche (eigene markiert, kaputte Punktliste gekürzt); verborgene Karte 404', async () => {
        const res = await request(app).get('/api/campaigns/c1/maps/m1/strokes').set('Authorization', tokenFor('other'));
        expect(res.status).toBe(200);
        expect(res.body.map((s: any) => [s.id, s.mine, s.creatorName])).toEqual([['s1', false, 'dm'], ['s2', true, 'Kael']]);
        expect(res.body[1].points).toEqual([0.5, 0.5, 0.6, 0.55]);
        const hidden = await request(app).get('/api/campaigns/c1/maps/m2/strokes').set('Authorization', tokenFor('player'));
        expect(hidden.status).toBe(404);
    });

    it('Jedes Mitglied malt: Punkte werden gerundet, nicht protokolliert; Prüfung von Farbe, Stärke, Punkten', async () => {
        const res = await request(app).post('/api/campaigns/c1/maps/m1/strokes').set('Authorization', tokenFor('player'))
            .send({ color: '#3F7D3A', width: 'thick', points: [0.123456, 0.5, 0.2, 0.654321] });
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ color: '#3f7d3a', width: 0.01, points: [0.1235, 0.5, 0.2, 0.6543], mine: true });
        expect(grimoire.callsMatching(/INSERT INTO Logs/)).toHaveLength(0);

        const bad = [
            { color: 'rot', width: 'thin', points: [0, 0, 1, 1] },
            { color: '#000000', width: 'riesig', points: [0, 0, 1, 1] },
            { color: '#000000', width: 'thin', points: [0, 0, 1] },
            { color: '#000000', width: 'thin', points: [0, 0] },
            { color: '#000000', width: 'thin', points: [0, 0, 1.5, 1] },
        ];
        for (const body of bad) {
            const r = await request(app).post('/api/campaigns/c1/maps/m1/strokes').set('Authorization', tokenFor('player')).send(body);
            expect(r.status).toBe(400);
        }
    });

    it('Obergrenze je Karte', async () => {
        strokeCount = 2000;
        const res = await request(app).post('/api/campaigns/c1/maps/m1/strokes').set('Authorization', tokenFor('player'))
            .send({ color: '#000000', width: 'thin', points: [0, 0, 1, 1] });
        expect(res.status).toBe(400);
    });

    it('Radieren: Spieler entfernen auch fremde Striche, nur auf dieser Karte', async () => {
        const res = await request(app).post('/api/campaigns/c1/maps/m1/strokes/erase').set('Authorization', tokenFor('player')).send({ ids: ['s1', 's2', 's1'] });
        expect(res.status).toBe(204);
        const call = grimoire.callsMatching(/DELETE FROM MapStrokes WHERE mapId = \? AND campaignId = \? AND locked = 0 AND id IN/)[0];
        expect(call.params).toEqual(['m1', 'c1', 's1', 's2']);
        expect(grimoire.callsMatching(/INSERT INTO Logs/)).toHaveLength(0);
    });

    it('Flächen verschieben (jedes Mitglied), sperren nur Ersteller oder DM; gesperrt → 409', async () => {
        const player = tokenFor('player');
        const moved = await request(app).patch('/api/campaigns/c1/maps/m1/strokes/s2').set('Authorization', player).send({ points: [0.5, 0.5, 0.6, 0.55] });
        expect(moved.status).toBe(200);
        expect(moved.body.points).toEqual([0.5, 0.5, 0.6, 0.55]);
        // Andere Punktzahl
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/strokes/s2').set('Authorization', player).send({ points: [0, 0, 1, 1, 0.5, 0.5] })).status).toBe(400);
        // s2 gehört „other“: der Spieler darf es nicht sperren, der DM schon
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/strokes/s2').set('Authorization', player).send({ locked: true })).status).toBe(403);
        const locked = await request(app).patch('/api/campaigns/c1/maps/m1/strokes/s2').set('Authorization', tokenFor('dm', 'dm')).send({ locked: true });
        expect(locked.body.locked).toBe(true);
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/strokes/s2').set('Authorization', player).send({ points: [0.1, 0.1, 0.2, 0.2] })).status).toBe(409);
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/strokes/zz').set('Authorization', player).send({ locked: true })).status).toBe(404);
    });

    it('Alles löschen: nur der DM, landet im Protokoll; auf verborgenen Karten nicht', async () => {
        const denied = await request(app).delete('/api/campaigns/c1/maps/m1/strokes').set('Authorization', tokenFor('player'));
        expect(denied.status).toBe(403);
        const ok = await request(app).delete('/api/campaigns/c1/maps/m1/strokes').set('Authorization', tokenFor('dm', 'dm'));
        expect(ok.status).toBe(204);
        await request(app).delete('/api/campaigns/c1/maps/m2/strokes').set('Authorization', tokenFor('dm', 'dm'));
        expect(grimoire.callsMatching(/INSERT INTO Logs/).map(c => String(c.params[6]))).toEqual(['All drawings on map "Nebelküste" cleared by {{user:u-dm}}']);
    });

    it('Karte löschen entfernt auch die Zeichnungen', async () => {
        await request(app).delete('/api/campaigns/c1/maps/m1').set('Authorization', tokenFor('dm', 'dm'));
        expect(grimoire.callsMatching(/DELETE FROM MapStrokes WHERE mapId = \?$/)).toHaveLength(1);
    });
});

describe('Kriegsnebel', () => {
    /** Rote Karte 200×100; Nebel beginnt ganz verdeckt. */
    let image: Buffer;
    const pixel = async (buffer: Buffer, x: number, y: number) => {
        const { data, info } = await sharp(buffer).removeAlpha().raw().toBuffer({ resolveWithObject: true });
        const i = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels;
        return [...data.subarray(i, i + 3)];
    };
    const isRed = ([r, g, b]: number[]) => r > 180 && g < 60 && b < 60;
    beforeEach(async () => {
        image = await sharp({ create: { width: 200, height: 100, channels: 3, background: { r: 220, g: 20, b: 20 } } }).webp().toBuffer();
        vi.spyOn(storage, 'read').mockImplementation(async () => image);
        vi.spyOn(storage, 'put').mockImplementation(async () => undefined);
    });
    afterEach(() => { vi.restoreAllMocks(); });

    it('Maske hat das Seitenverhältnis der Karte; aufdecken, verdecken und alles füllen', async () => {
        await ensureFog(grimoire as any, 'm1', 'grimoires/g1/maps/m1-abc');
        let mask: Buffer = Buffer.from(fog!.mask, 'base64');
        expect(await sharp(mask).metadata()).toMatchObject({ width: 1024, height: 512 });
        const check = async (x: number, y: number) => {
            fog = { mask: mask.toString('base64'), version: (fog?.version ?? 0) + 1 };
            return (await coveredAt(grimoire as any, { id: 'm1', imageKey: 'k', fog: 1, fogVersion: fog.version }))(x, y);
        };
        expect(await check(0.5, 0.5)).toBe(true);
        mask = await applyFogStroke(mask, { mode: 'reveal', width: 0.1, points: [0.5, 0.5] }); // Klick = Punkt
        expect([await check(0.5, 0.5), await check(0.54, 0.5), await check(0.6, 0.5)]).toEqual([false, false, true]);
        mask = await applyFogStroke(mask, { mode: 'cover', width: 0.2, points: [0.4, 0.5, 0.6, 0.5] });
        expect(await check(0.5, 0.5)).toBe(true);
        mask = await fillFog(mask, 'reveal');
        expect(await check(0.1, 0.9)).toBe(false);
    });

    it('Bild für Spieler: Verdecktes ist nur grau, Aufgedecktes zeigt die Karte (groß und Vorschau)', async () => {
        await ensureFog(grimoire as any, 'm1', 'k');
        const mask = await applyFogStroke(Buffer.from(fog!.mask, 'base64'), { mode: 'reveal', width: 0.3, points: [0.2, 0.5] });
        const { full, thumb } = await renderFogged(image, mask);
        for (const variant of [full, thumb]) {
            expect(isRed(await pixel(variant, 0.2, 0.5))).toBe(true);
            const [r, g, b] = await pixel(variant, 0.8, 0.5);
            expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThan(20);
        }
    });

    it('nur der DM malt; Spieler bekommen weder Originalbild noch verdeckte Markierungen des DM', async () => {
        const dm = tokenFor('dm', 'dm');
        const player = tokenFor('player');
        const paint = (auth: string, body: object) => request(app).post('/api/campaigns/c1/maps/m1/fog').set('Authorization', auth).send(body);
        expect((await paint(dm, { mode: 'cover', all: true })).status).toBe(404); // noch kein Nebel
        expect((await request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', dm).send({ fog: true })).status).toBe(200);
        expect((await paint(player, { mode: 'reveal', all: true })).status).toBe(403);
        // Die Form des Nebels dürfen Spieler laden (Animation), verborgene Karten nicht; das Aussehen ändert nur der DM
        expect((await request(app).get('/api/campaigns/c1/maps/m1/fog').set('Authorization', player)).status).toBe(200);
        const style = { hue: 150, saturation: 45, lightness: 35, direction: 90, softness: 0.5 };
        const restyle = (auth: string, fogStyle: object) => request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', auth).send({ fogStyle });
        expect((await restyle(player, style)).status).toBe(403);
        expect((await restyle(dm, { ...style, direction: 17 })).status).toBe(400);
        expect((await restyle(dm, style)).status).toBe(200);
        expect(grimoire.callsMatching(/UPDATE Maps SET fogStyle = \?/)).toHaveLength(1);
        expect((await paint(dm, { mode: 'reveal' })).status).toBe(400);

        const labels = async (auth: string) => (await request(app).get('/api/campaigns/c1/maps/m1/markers').set('Authorization', auth)).body.map((m: any) => m.label);
        // k1 (DM) liegt verdeckt, k3 stammt von einem Mitspieler
        expect(await labels(player)).toEqual(['Turm?']);
        expect(await labels(dm)).toEqual(['Velmar', 'Kultisten', 'Turm?']);
        const seen = (await request(app).get('/api/campaigns/c1/maps').set('Authorization', player)).body.maps[0];
        expect(seen).toMatchObject({ fog: true, fogStyle: { hue: 220, direction: 0 }, markerCount: 1, questIds: [] });
        expect(seen.image).toMatch(/maps\/m1-fog-[0-9a-f]{16}\.webp/);
        expect((await request(app).get('/api/campaigns/c1/maps').set('Authorization', dm)).body.maps[0].image).toMatch(/maps\/m1-abc\.webp/);
        // Zeichnung des DM liegt verdeckt, die des Mitspielers bleibt
        expect((await request(app).get('/api/campaigns/c1/maps/m1/strokes').set('Authorization', player)).body.map((s: any) => s.id)).toEqual(['s2']);

        const revealed = await paint(dm, { mode: 'reveal', width: 0.2, points: [0.2, 0.6] });
        expect(revealed.body).toMatchObject({ version: 2, image: expect.stringMatching(/^data:image\/png;base64,/) });
        expect(await labels(player)).toEqual(['Velmar', 'Turm?']);
    });

    it('Kreis gilt erst als verdeckt, wenn er ganz im Nebel liegt (Spielerfiguren)', async () => {
        await ensureFog(grimoire as any, 'm1', 'k');
        const mask = await applyFogStroke(Buffer.from(fog!.mask, 'base64'), { mode: 'reveal', width: 0.2, points: [0.5, 0.5] });
        fog = { mask: mask.toString('base64'), version: 99 };
        const covered = await coveredAt(grimoire as any, { id: 'm1', imageKey: 'k', fog: 1, fogVersion: 99 });
        expect(covered(0.62, 0.5)).toBe(true);
        expect(covered(0.62, 0.5, 0.04)).toBe(false);
        expect(covered(0.7, 0.5, 0.04)).toBe(true);
    });

    it('lässt sich das Bild nicht erzeugen, bekommen Spieler keins statt des Originals', async () => {
        await ensureFog(grimoire as any, 'm1', 'k');
        vi.spyOn(storage, 'put').mockRejectedValue(new Error('Platte voll'));
        expect((await request(app).get('/api/campaigns/c1/maps').set('Authorization', tokenFor('player'))).body.maps[0].image).toBeNull();
    });
});

describe('Licht und Spähen', () => {
    const dm = tokenFor('dm', 'dm');
    const player = tokenFor('player');
    // Karte 45 m breit; Fenster 0,9 m neben der Figur
    const SCENE = { scale: { unit: 'm', widthUnits: 45, aspect: 1 }, grid: null, lights: [{ id: 'l1', x: 0.5, y: 0.5, bright: 6, dim: 12, on: true }], walls: [
        { id: 'fenster', kind: 'window', a: [0.32, 0.2], b: [0.32, 0.4] }, { id: 'fern', kind: 'window', a: [0.9, 0.2], b: [0.9, 0.4] },
        { id: 'zu', kind: 'low', a: [0.2, 0.28], b: [0.4, 0.28], peek: 'dm' },
    ] };
    let token: any;
    let scene: any;
    beforeEach(async () => {
        token = { id: 'kp', mapId: 'm1', type: 'player', x: 0.3, y: 0.3, label: null, color: null, refType: 'user', refId: 'player', visibility: 'all', creatorId: 'u-dm', updatedAt: 9, facing: 0, sightX: null, sightY: null, sightFacing: null, sightOff: 0, seesDark: 0, peekWall: null };
        scene = structuredClone(SCENE);
        const mask = await sharp({ create: { width: 20, height: 20, channels: 4, background: { r: 107, g: 110, b: 116, alpha: 1 } } }).png().toBuffer();
        fog = { mask: mask.toString('base64'), version: 20 };
        grimoire.on(/FROM Maps m LEFT JOIN MapFog f ON f\.mapId = m\.id WHERE m\.id = \?/, () => [{ ...MAPS[0], fog: 1, fogVersion: fog?.version ?? 1, vision: JSON.stringify({ enabled: true }) }]);
        grimoire.on(/SELECT scene FROM Maps/, () => [{ scene: JSON.stringify(scene) }]);
        grimoire.on(/UPDATE Maps SET scene = \?/, (p: unknown[]) => { scene = JSON.parse(String(p[0])); return { affectedRows: 1 }; });
        grimoire.on(/FROM MapMarkers WHERE (id|mapId) = \?/, (p: unknown[]) => [token, ...MARKERS].filter(k => p.includes(k.id) || !p.some(v => /^k/.test(String(v)))));
        grimoire.on(/UPDATE MapMarkers SET peekWall = \?/, (p: unknown[]) => { token.peekWall = p[0]; return { affectedRows: 1 }; });
    });
    const peek = (wallId: string | null, auth = player, marker = 'kp') => request(app).post(`/api/campaigns/c1/maps/m1/markers/${marker}/peek`).set('Authorization', auth).send({ wallId });
    const patch = (body: object, auth = player, marker = 'kp') => request(app).patch(`/api/campaigns/c1/maps/m1/markers/${marker}`).set('Authorization', auth).send(body);

    it('Spähen: eigene Figur, nur angebotene Stellen; der DM auch, wo es Spielern verwehrt ist', async () => {
        const own = await peek('fenster');
        expect(own.status).toBe(200);
        expect(own.body.peeks.map((p: any) => [p.wallId, p.active])).toEqual([['fenster', true]]);
        expect((await peek('fern')).status).toBe(403);
        expect((await peek('zu')).status).toBe(403);
        expect((await peek('fenster', tokenFor('other'))).status).toBe(403);
        expect((await peek('fenster', dm, 'k1')).status).toBe(400);
        const asDm = await peek('zu', dm);
        expect(asDm.body.peeks.map((p: any) => [p.wallId, p.active]).sort()).toEqual([['fenster', false], ['zu', true]]);
        expect((await peek(null)).body.peeks[0].active).toBe(false);
        // Übersprungenes (Sicht stehen geblieben) lässt sich nicht durch ein Fenster nachholen
        Object.assign(token, { sightX: 0.1, sightY: 0.1 });
        expect((await peek('fenster')).status).toBe(403);
    });

    it('Stellen zum Spähen sehen andere Spieler nicht', async () => {
        const list = await request(app).get('/api/campaigns/c1/maps/m1/markers').set('Authorization', tokenFor('other'));
        expect(list.status).toBe(200);
        expect(list.body.every((m: any) => m.peeks.length === 0 && m.darkvision === null)).toBe(true);
    });

    it('Verschieben beendet das Spähen', async () => {
        await patch({ x: 0.31, y: 0.3 });
        expect(grimoire.callsMatching(/UPDATE MapMarkers SET x/).at(-1)!.sql).toContain('peekWall = ?');
    });

    it('Dunkelsicht und „sieht im Dunkeln normal“ setzt nur der DM an Spielerfiguren', async () => {
        expect((await patch({ darkvisionOverride: { distance: 18, unit: 'm' } })).status).toBe(403);
        expect((await patch({ seesDark: true })).status).toBe(403);
        expect((await patch({ darkvisionOverride: { distance: 18, unit: 'm' } }, dm, 'k1')).status).toBe(400);
        expect((await patch({ seesDark: true }, dm, 'k1')).status).toBe(400);
        expect((await patch({ darkvisionOverride: { distance: 60, unit: 'ft' } }, dm)).status).toBe(200);
        expect(grimoire.callsMatching(/UPDATE MapMarkers SET darkvision/).at(-1)!.params[0]).toBeCloseTo(18.288, 2);
        const on = await patch({ seesDark: true }, dm);
        expect(on.status).toBe(200);
        expect(grimoire.callsMatching(/UPDATE MapMarkers SET seesDark/).at(-1)!.params[0]).toBe(1);
        // Getragenes Licht gibt es nicht mehr
        expect(grimoire.callsMatching(/light/).filter(c => /MapMarkers/.test(c.sql) && /\blight\b/.test(c.sql))).toHaveLength(0);
    });

    it('Lichtquellen setzt, ändert und entfernt nur der DM; der Karteneditor lässt sie stehen', async () => {
        const put = (id: string, body: object, auth = dm) => request(app).put(`/api/campaigns/c1/maps/m1/lights/${id}`).set('Authorization', auth).send(body);
        const lamp = { x: 0.6, y: 0.4, bright: 3, dim: 6, on: true };
        expect((await put('l2', lamp, player)).status).toBe(403);
        expect((await request(app).get('/api/campaigns/c1/maps/m1/lighting').set('Authorization', player)).status).toBe(403);
        expect((await put('l2', { ...lamp, dim: 2 })).status).toBe(400);
        expect((await put('l2', lamp)).body.lights.map((l: any) => l.id)).toEqual(['l1', 'l2']);
        expect((await put('l1', { ...lamp, on: false })).body.lights[0]).toMatchObject({ id: 'l1', x: 0.6, on: false });
        expect((await request(app).delete('/api/campaigns/c1/maps/m1/lights/weg').set('Authorization', dm)).status).toBe(404);
        expect((await request(app).delete('/api/campaigns/c1/maps/m1/lights/l2').set('Authorization', dm)).body.lights).toHaveLength(1);
        expect(scene.walls).toHaveLength(3);
        // Speichern im Karteneditor ersetzt die Wände, nicht die Lichtquellen
        const saved = await request(app).put('/api/campaigns/c1/maps/m1/scene').set('Authorization', dm)
            .send({ scale: SCENE.scale, grid: null, walls: [], lights: [] });
        expect(saved.status).toBe(200);
        expect(scene.walls).toHaveLength(0);
        expect(scene.lights.map((l: any) => l.id)).toEqual(['l1']);
    });

    it('Pinsel „dunkel“ malt nur die Ebene dunkel, der DM bekommt sie mit', async () => {
        grimoire.on(/SELECT mask, explored, locked, dark, version FROM MapFog WHERE mapId = \? FOR UPDATE/, () => [fog]);
        grimoire.on(/UPDATE MapFog SET mask = \?, version = \?, explored = \?, locked = \?, dark = \?/, (p: unknown[]) => {
            fog = { mask: p[0], version: p[1], explored: p[2], locked: p[3], dark: p[4] };
            return { affectedRows: 1 };
        });
        const before = fog.mask;
        const res = await request(app).post('/api/campaigns/c1/maps/m1/fog').set('Authorization', dm).send({ mode: 'dark', all: true });
        expect(res.status).toBe(200);
        expect(res.body.dark).toMatch(/^data:image\/png/);
        expect(fog.mask).toBe(before);
        const read = await request(app).get('/api/campaigns/c1/maps/m1/vision').set('Authorization', dm);
        expect(read.body.seen).toMatch(/^data:image\/webp/);
    });
});

describe('Karteneditor (Szene)', () => {
    const WALLS = [
        { id: 'w1', kind: 'wall', a: [0.1, 0.1], b: [0.5, 0.1] },
        { id: 'w2', kind: 'door', a: [0.5, 0.1], b: [0.6, 0.1] },
        { id: 'w3', kind: 'window', a: [0.6, 0.1], b: [0.7, 0.1], sill: 1, c: [0.65, -0.2] },
        { id: 'w4', kind: 'low', a: [0.123456789, 0.2], b: [0.3, 0.2], height: 1.2, door: { state: 'open', secret: false } },
    ];
    const scene = { scale: { unit: 'm', widthUnits: 45, aspect: 1.5 }, grid: { show: true, size: 1.5, offsetX: 0.2, offsetY: 0, color: '#FF0000', opacity: 0.4 }, walls: WALLS };
    let stored: string | null;
    beforeEach(() => {
        stored = null;
        grimoire.on(/UPDATE Maps SET scene = \?/, (p: unknown[]) => { stored = String(p[0]); return { affectedRows: 1 }; });
        grimoire.on(/SELECT scene FROM Maps/, () => [{ scene: stored }]);
    });

    it('nur der DM liest und speichert; Spieler 403', async () => {
        const player = tokenFor('player');
        expect((await request(app).get('/api/campaigns/c1/maps/m1/scene').set('Authorization', player)).status).toBe(403);
        expect((await request(app).put('/api/campaigns/c1/maps/m1/scene').set('Authorization', player).send(scene)).status).toBe(403);
    });

    it('speichert bereinigt: Farbe klein, gerundet, Tür bekommt Zustand, fremde Felder fallen weg', async () => {
        const dm = tokenFor('dm', 'dm');
        const res = await request(app).put('/api/campaigns/c1/maps/m1/scene').set('Authorization', dm).send(scene);
        expect(res.status).toBe(200);
        expect(res.body.grid.color).toBe('#ff0000');
        expect(res.body.walls[1].door).toEqual({ state: 'closed', secret: false });
        expect(res.body.walls[2]).toMatchObject({ sill: 1, c: [0.65, -0.2] });
        expect(res.body.walls[3]).toEqual({ id: 'w4', kind: 'low', a: [0.12346, 0.2], b: [0.3, 0.2], height: 1.2 });
        const read = await request(app).get('/api/campaigns/c1/maps/m1/scene').set('Authorization', dm);
        expect(read.body).toEqual(res.body);
    });

    it('Raster ohne Maßstab, doppelte IDs, Punkte außerhalb → 400', async () => {
        const dm = tokenFor('dm', 'dm');
        const put = (body: unknown) => request(app).put('/api/campaigns/c1/maps/m1/scene').set('Authorization', dm).send(body);
        expect((await put({ ...scene, scale: null })).status).toBe(400);
        expect((await put({ ...scene, walls: [WALLS[0], WALLS[0]] })).status).toBe(400);
        expect((await put({ ...scene, walls: [{ ...WALLS[0], b: [1.2, 0] }] })).status).toBe(400);
    });

    it('Kartenliste: Maßstab und Raster für alle, Wände zählt nur der DM', async () => {
        const dm = tokenFor('dm', 'dm');
        await request(app).put('/api/campaigns/c1/maps/m1/scene').set('Authorization', dm).send(scene);
        const withScene = MAPS.map(m => (m.id === 'm1' ? { ...m, scene: stored } : m));
        grimoire.on(/FROM Maps m LEFT JOIN MapFog f ON f\.mapId = m\.id WHERE m\.campaignId = \?/, () => withScene.map(m => ({ ...m, fog: 0, fogVersion: null })));
        const player = await request(app).get('/api/campaigns/c1/maps').set('Authorization', tokenFor('player'));
        expect(player.body.maps[0]).toMatchObject({ scale: { widthUnits: 45 }, grid: { size: 1.5 }, wallCount: 0 });
        const dmList = await request(app).get('/api/campaigns/c1/maps').set('Authorization', dm);
        expect(dmList.body.maps[0].wallCount).toBe(4);
        expect(dmList.body.maps[1]).toMatchObject({ scale: null, grid: null, wallCount: 0 });
    });
    it('Türen: DM sieht alle (auch geheime), Spieler nur offene Türen ohne Geheimnis', async () => {
        stored = JSON.stringify({ ...scene, walls: [...WALLS, { id: 'w5', kind: 'door', a: [0.2, 0.5], b: [0.3, 0.5], door: { state: 'closed', secret: true } }] });
        const dm = await request(app).get('/api/campaigns/c1/maps/m1/doors').set('Authorization', tokenFor('dm', 'dm'));
        expect(dm.body.map((d: any) => d.id)).toEqual(['w2', 'w5']);
        expect(dm.body[1]).toMatchObject({ secret: true, state: 'closed', c: null });
        const player = await request(app).get('/api/campaigns/c1/maps/m1/doors').set('Authorization', tokenFor('player'));
        expect(player.body.map((d: any) => d.id)).toEqual(['w2']);
    });

    it('Türen öffnen: Spieler nur mit eigener Figur in Reichweite, nicht verschlossen; DM alles', async () => {
        stored = JSON.stringify({ ...scene, walls: [...WALLS, { id: 'w5', kind: 'door', a: [0.2, 0.5], b: [0.3, 0.5], door: { state: 'locked', secret: false } }] });
        let tokens: { x: number; y: number }[] = [];
        grimoire.on(/SELECT x, y FROM MapMarkers/, () => tokens);
        const player = tokenFor('player');
        const open = (door: string, body: object, auth = player) => request(app).post(`/api/campaigns/c1/maps/m1/doors/${door}`).set('Authorization', auth).send(body);
        expect((await open('w2', { state: 'open' })).status).toBe(403);               // keine Figur
        tokens = [{ x: 0.9, y: 0.9 }];
        expect((await open('w2', { state: 'open' })).status).toBe(403);               // zu weit weg
        tokens = [{ x: 0.55, y: 0.12 }];                                              // ~0,9 m bei 45 m Breite
        const ok = await open('w2', { state: 'open' });
        expect(ok.status).toBe(200);
        expect(ok.body.state).toBe('open');
        expect(JSON.parse(stored!).walls.find((w: any) => w.id === 'w2').door).toEqual({ state: 'open', secret: false });
        expect((await open('w2', { state: 'locked' })).status).toBe(403);             // verschließen nur DM
        tokens = [{ x: 0.25, y: 0.51 }];
        expect((await open('w5', { state: 'open' })).status).toBe(403);               // verschlossen
        expect((await open('w1', { state: 'open' })).status).toBe(404);               // keine Tür
        const dm = await open('w5', { state: 'closed', secret: true }, tokenFor('dm', 'dm'));
        expect(dm.body).toMatchObject({ state: 'closed', secret: true });
    });
});

/** Live-Verbindung ohne HTTP: sammelt den Text und meldet die offene Karte. */
function watch(username: string, mapId: string | null, options: { isDm?: boolean; observer?: boolean } = {}) {
    const res = { text: '', write(chunk: string) { this.text += chunk; return true; }, end() {} };
    openConnection({ campaignId: 'c1', grimoireId: 'g1', username, isDm: !!options.isDm, observer: options.observer, res: res as any });
    const id = /"connectionId":"([^"]+)"/.exec(res.text)![1];
    if (mapId) setPresence('c1', id, username, { mapId });
    const transients = () => res.text.split('\n\n').filter(b => b.startsWith('event: transient')).map(b => JSON.parse(b.slice(b.indexOf('data: ') + 6)));
    const topics = () => res.text.split('\n\n').filter(b => b.includes('event: change')).map(b => JSON.parse(b.slice(b.indexOf('data: ') + 6)).topic);
    return { transients, topics };
}

describe('Spieler mitnehmen', () => {
    const dm = tokenFor('dm', 'dm');
    beforeEach(() => {
        MAPS.push({ id: 'm3', name: 'Mine', imageKey: 'k3', hidden: 0, locked: 0, sortOrder: 2, markerCount: 0 });
        grimoire.on(/SELECT id, username FROM Users WHERE campaignId = \? AND username IN/, (p: unknown[]) => p.slice(1).map(name => ({ id: `u-${name}`, username: name })));
    });
    afterEach(() => { MAPS.pop(); resetLiveBus(); });

    it('nur wer eine andere Karte offen hat, und ohne Rückfrage', async () => {
        const leader = watch('dm', 'm3', { isDm: true });
        const player = watch('player', 'm1');
        const other = watch('other', null); // keine Karte offen
        const view = watch('dm', 'm1', { observer: true });
        const res = await request(app).post('/api/campaigns/c1/maps/m3/bring').set('Authorization', dm);
        expect(res.status).toBe(200);
        expect(res.body.players).toEqual(['player']);
        expect(player.transients()).toEqual([{ kind: 'map-bring', mapId: 'm3', by: 'dm' }]);
        expect(view.transients()).toHaveLength(1);
        expect(leader.transients()).toEqual([]);
        expect(other.transients()).toEqual([]);
        expect(grimoire.callsMatching(/INSERT INTO Logs/).map(c => c.params[6])).toEqual(['{{user:u-player}} taken to map "Mine" by {{user:u-dm}}']);
    });

    it('wer schon dort ist, bleibt; Spieler dürfen nicht, geschlossene Karten gehen nicht', async () => {
        const player = watch('player', 'm3');
        expect((await request(app).post('/api/campaigns/c1/maps/m3/bring').set('Authorization', dm)).body.players).toEqual([]);
        expect(player.transients()).toEqual([]);
        expect((await request(app).post('/api/campaigns/c1/maps/m3/bring').set('Authorization', tokenFor('player'))).status).toBe(403);
        expect((await request(app).post('/api/campaigns/c1/maps/m2/bring').set('Authorization', dm)).status).toBe(400);
        MAPS.at(-1)!.locked = 1;
        expect((await request(app).post('/api/campaigns/c1/maps/m3/bring').set('Authorization', dm)).status).toBe(400);
    });
});

describe('Kartensicht sperren', () => {
    const dm = tokenFor('dm', 'dm');
    beforeEach(() => { MAPS[0].locked = 1; });
    afterEach(() => { delete MAPS[0].locked; resetLiveBus(); });

    it('Spieler sehen nur Name und Questbretter, der DM alles', async () => {
        const [map] = (await request(app).get('/api/campaigns/c1/maps').set('Authorization', tokenFor('player'))).body.maps;
        expect(map).toMatchObject({ id: 'm1', name: 'Nebelküste', locked: true, image: null, tiles: null, markerCount: 0, questIds: [], questBoardIds: ['qb1'], scale: null });
        for (const part of ['markers', 'strokes', 'doors', 'fog']) {
            expect((await request(app).get(`/api/campaigns/c1/maps/m1/${part}`).set('Authorization', tokenFor('player'))).status, part).toBe(404);
        }
        const own = (await request(app).get('/api/campaigns/c1/maps').set('Authorization', dm)).body.maps[0];
        expect(own.locked).toBe(true);
        expect(own.image).toContain('/api/images/');
        expect((await request(app).get('/api/campaigns/c1/maps/m1/markers').set('Authorization', dm)).status).toBe(200);
    });

    it('was der DM darauf ändert, erfahren Spieler weder live noch im Protokoll', async () => {
        const player = watch('player', 'm1');
        const before = player.topics().length;
        expect((await request(app).post('/api/campaigns/c1/maps/m1/markers').set('Authorization', dm).send({ type: 'battle', x: 0.5, y: 0.5, label: 'Falle' })).status).toBe(201);
        expect(player.topics()).toHaveLength(before);
        expect(grimoire.callsMatching(/INSERT INTO Logs/)).toHaveLength(0);
    });

    it('Umschalten lädt beim Spieler auch Kampf, Geräusche und beim Öffnen den Inhalt neu', async () => {
        MAPS[0].locked = 0;
        const player = watch('player', 'm1');
        const take = () => { const all = player.topics(); const fresh = all.slice(seen); seen = all.length; return fresh; };
        let seen = player.topics().length;
        expect((await request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', dm).send({ locked: true })).status).toBe(200);
        expect(take()).toEqual(expect.arrayContaining(['maps', 'combat', 'sounds', 'presence']));
        expect(grimoire.callsMatching(/UPDATE Maps SET locked = \?/)[0].params[0]).toBe(1);
        MAPS[0].locked = 1;
        await request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', dm).send({ locked: false });
        expect(take()).toEqual(expect.arrayContaining(['maps', 'combat', 'sounds', 'mapMarkers', 'mapStrokes', 'mapDoors']));
        expect((await request(app).patch('/api/campaigns/c1/maps/m1').set('Authorization', tokenFor('player')).send({ locked: false })).status).toBe(403);
    });
});

describe('Spielersicht des DMs (X-View-As)', () => {
    const asPlayer = { Authorization: tokenFor('dm', 'dm'), 'X-View-As': 'player' };

    it('liest wie ein Spieler', async () => {
        expect((await request(app).get('/api/campaigns/c1/maps').set(asPlayer)).body.maps.map((m: any) => m.id)).toEqual(['m1']);
        expect((await request(app).get('/api/campaigns/c1/maps/m2/markers').set(asPlayer)).status).toBe(404);
        expect((await request(app).get('/api/campaigns/c1/maps/m1/markers').set(asPlayer)).status).toBe(200);
        // „Nur DM“-Markierungen fragt der Server gar nicht erst ab
        expect(grimoire.callsMatching(/FROM MapMarkers WHERE mapId = \? AND campaignId = \?/).at(-1)!.sql).toContain("visibility = 'all'");
    });

    it('ändert nichts', async () => {
        expect((await request(app).patch('/api/campaigns/c1/maps/m1').set(asPlayer).send({ name: 'X' })).status).toBe(403);
        expect((await request(app).post('/api/campaigns/c1/maps/m1/markers').set(asPlayer).send({ type: 'flag', x: 0.5, y: 0.5 })).status).toBe(403);
        expect((await request(app).delete('/api/campaigns/c1/maps/m1/markers/k1').set(asPlayer)).status).toBe(403);
        expect(grimoire.callsMatching(/^(INSERT|UPDATE|DELETE)/)).toHaveLength(0);
    });

    it('macht einen Spieler nicht zum DM und schränkt ihn nicht ein', async () => {
        const headers = { Authorization: tokenFor('player'), 'X-View-As': 'dm' };
        expect((await request(app).get('/api/campaigns/c1/maps').set(headers)).body.maps.map((m: any) => m.id)).toEqual(['m1']);
    });
});
