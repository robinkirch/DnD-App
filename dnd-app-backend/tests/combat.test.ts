import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { applyHpDelta, combatHealth, combatOrder, currentTurn, initiativeDiceOf, initiativeValueOf, moveTurn, turnRulesOf, type GameTemplate } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

/**
 * Kampf: Regeln und API ohne echte DB. Kampagne c1 (Grimoire g1), DM = "dm", Spieler = "player", "other".
 * Karte m1 sichtbar, m2 verborgen. Kampf, Teilnehmer und Charaktere liegen als Objekte im Speicher.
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

const DND_JSON = fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8');
const DND = JSON.parse(DND_JSON) as GameTemplate;
const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const dm = tokenFor('dm', 'dm');
const player = tokenFor('player');
const other = tokenFor('other');
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };
const MAPS = [{ id: 'm1', name: 'Mine', hidden: 0, scene: JSON.stringify({ scale: { widthUnits: 40, unit: 'm', aspect: 2 }, grid: null, walls: [] }) }, { id: 'm2', name: 'Versteck', hidden: 1 }];
const marker = (id: string, type: string, refId: string | null, extra: object = {}) => ({
    id, mapId: 'm1', type, x: 0.5, y: 0.5, label: null, color: null, icon: null, size: null,
    refType: !refId ? null : type === 'player' ? 'user' : 'monster', refId, visibility: 'all', creatorId: 'u-dm', ...extra,
});

let markers: any[];
let combat: any;
let participants: any[];
let characters: Record<string, string>;
let main: FakeDb;
let grimoire: FakeDb;

beforeEach(() => {
    markers = [marker('k-player', 'player', 'player'), marker('k-other', 'player', 'other'), marker('k-gob1', 'monster', 'gob'), marker('k-gob2', 'monster', 'gob'),
        marker('k-spy', 'danger', null, { label: 'Späher', visibility: 'dm' }), marker('k-x', 'danger', null, { mapId: 'm2' })];
    combat = null;
    participants = [];
    characters = {};
    main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player', 'other'].includes(String(p[1])) ? [CAMPAIGN] : [])],
        [/SELECT json FROM TemplateVersions/, [{ json: DND_JSON }]],
    ]);
    grimoire = fakeDb([
        [/SELECT id, username FROM Users WHERE campaignId = \? AND username IN/, (p: unknown[]) => p.slice(1).map(name => ({ id: `u-${name}`, username: name }))],
        [/SELECT id, username, characterName, characterImageKey FROM Users WHERE id IN/, (p: unknown[]) => p.map(id => ({ id, username: String(id).slice(2), characterName: id === 'u-player' ? 'Kael' : 'Lyra', characterImageKey: null }))],
        [/FROM Users WHERE id IN/, (p: unknown[]) => p.map(id => ({ id, username: String(id).slice(2), campaignId: 'c1' }))],
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/SELECT templateId, templateVersion, templateSettings FROM Campaigns/, [{ templateId: 'builtin-dnd5e', templateVersion: 1, templateSettings: '{}' }]],
        [/SELECT data, templateVersion, updatedAt FROM Characters/, (p: unknown[]) => (characters[String(p[0])] ? [{ data: characters[String(p[0])], templateVersion: 1, updatedAt: 5 }] : [])],
        [/INSERT INTO Characters/, (p: unknown[]) => { characters[String(p[0])] = String(p[2]); return { affectedRows: 1 }; }],
        [/FROM Maps m LEFT JOIN MapFog f ON f\.mapId = m\.id WHERE m\.id = \?/, (p: unknown[]) => MAPS.filter(m => m.id === p[0]).map(m => ({ ...m, imageKey: 'k', fog: 0, fogVersion: null }))],
        [/SELECT name, hidden, locked, scene FROM Maps WHERE id = \?/, (p: unknown[]) => MAPS.filter(m => m.id === p[0])],
        [/FROM MapMarkers WHERE mapId = \? AND campaignId = \? AND id IN/, (p: unknown[]) => markers.filter(k => k.mapId === p[0] && p.slice(2).includes(k.id))],
        [/FROM Monsters WHERE campaignId = \? AND id IN/, [{ id: 'gob', name: 'Goblin', hitPoints: 7, imageKey: null }]],
        [/FROM Combats WHERE campaignId = \?/, () => (combat ? [combat] : [])],
        [/INSERT INTO Combats/, (p: unknown[]) => { combat = { id: p[0], mapId: p[2], phase: p[3], round: p[4], currentId: p[5], dice: p[6], startedAt: p[7] }; return { affectedRows: 1 }; }],
        [/UPDATE Combats SET phase = 'running'/, (p: unknown[]) => { Object.assign(combat, { phase: 'running', round: 1, currentId: p[0] }); return { affectedRows: 1 }; }],
        [/UPDATE Combats SET currentId = \?, round = \?/, (p: unknown[]) => { Object.assign(combat, { currentId: p[0], round: p[1] }); return { affectedRows: 1 }; }],
        [/DELETE FROM Combats WHERE id = \?/, () => { combat = null; participants = []; return { affectedRows: 1 }; }],
        [/SELECT scene FROM Maps WHERE id = \?/, (p: unknown[]) => MAPS.filter(m => m.id === p[0])],
        [/FROM MapMarkers WHERE id = \? AND mapId = \?/, (p: unknown[]) => markers.filter(k => k.id === p[0])],
        [/SELECT spent FROM CombatParticipants WHERE id = \?/, (p: unknown[]) => participants.filter(x => x.id === p[0])],
        [/UPDATE CombatParticipants SET moved = moved \+/, (p: unknown[]) => {
            const row = participants.find(x => x.id === p[3]);
            row.moved = (row.moved ?? 0) + Number(p[0]); row.startX ??= p[1]; row.startY ??= p[2];
            return { affectedRows: 1 };
        }],
        [/SELECT startX, startY FROM CombatParticipants WHERE id = \?/, (p: unknown[]) => participants.filter(x => x.id === p[0])],
        [/UPDATE CombatParticipants SET moved = \?, startX = NULL/, (p: unknown[]) => { const row = participants.find(x => x.id === p[1]); Object.assign(row, { moved: p[0], startX: null, startY: null }); return { affectedRows: 1 }; }],
        [/UPDATE MapMarkers SET x = \?, y = \?, updatedAt/, (p: unknown[]) => { const k = markers.find(x => x.id === p[3]); Object.assign(k, { x: p[0], y: p[1] }); return { affectedRows: 1 }; }],
        [/FROM CombatParticipants WHERE combatId = \?/, (p: unknown[]) => {
            if (/^\s*DELETE/.test(grimoire.calls.at(-1)!.sql)) { participants = participants.filter(x => !p.slice(1).includes(x.id)); return { affectedRows: 1 }; }
            return participants;
        }],
        [/INSERT INTO CombatParticipants/, (p: unknown[]) => {
            const [id, , markerId, userId, name, number, side, initiative, bonus, rolled, hp, hpMax, conditions, defeated, sortOrder] = p;
            participants.push({ id, markerId, userId, name, number, side, initiative, bonus, rolled, hp, hpMax, conditions, defeated, sortOrder });
            return { affectedRows: 1 };
        }],
        [/UPDATE CombatParticipants SET/, (p: unknown[]) => {
            const parts = grimoire.calls.at(-1)!.sql.match(/SET (.*) WHERE/)![1].split(', ');
            const row = participants.find(x => x.id === p.at(-1));
            let i = 0;
            for (const part of parts) row[part.split(' ')[0]] = /= NULL$/.test(part) ? null : p[i++];
            return { affectedRows: 1 };
        }],
    ]);
    state.main = main;
    state.grimoire = grimoire;
});

const call = (method: 'get' | 'post' | 'patch' | 'delete', url: string, auth: string, body?: object) => {
    const req = request(app)[method](`/api/campaigns/c1${url}`).set('Authorization', auth);
    return body ? req.send(body) : req;
};
const start = (extra: object = {}, ids = ['k-player', 'k-other', 'k-gob1', 'k-gob2']) => call('post', '/combat', dm, {
    mapId: 'm1', participants: ids.map(id => ({ markerId: id, side: id === 'k-player' || id === 'k-other' ? 'party' : 'foe' })), ...extra,
});
const find = (body: any, markerId: string) => body.combat.participants.find((p: any) => p.markerId === markerId);
/** Feste Initiative setzen, damit die Reihenfolge im Test feststeht. */
const fix = (values: Record<string, number>) => { for (const p of participants) if (p.markerId in values) p.initiative = values[p.markerId]; };

describe('Kampf-Regeln', () => {
    const p = (id: string, initiative: number | null, bonus = 0, sortOrder = 0, defeated = false) => ({ id, initiative, bonus, sortOrder, defeated });

    it('Reihenfolge: Initiative, dann Bonus, dann Reihenfolge des Hinzufügens, ohne Wurf zuletzt', () => {
        expect(combatOrder([p('a', null), p('b', 12, 1), p('c', 12, 3), p('d', 12, 1, -1), p('e', 20)]).map(x => x.id)).toEqual(['e', 'c', 'd', 'b', 'a']);
    });

    it('weiterschalten überspringt Besiegte und zählt die Runde', () => {
        const order = [p('a', 3), p('b', 2, 0, 0, true), p('c', 1)];
        expect(moveTurn(order, { currentId: 'a', round: 1 }, 'next')).toEqual({ currentId: 'c', round: 1 });
        expect(moveTurn(order, { currentId: 'c', round: 1 }, 'next')).toEqual({ currentId: 'a', round: 2 });
        expect(moveTurn(order, { currentId: 'a', round: 2 }, 'back')).toEqual({ currentId: 'c', round: 1 });
        expect(moveTurn(order, { currentId: 'a', round: 1 }, 'back')).toEqual({ currentId: 'a', round: 1 });
        expect(currentTurn(order, { currentId: 'weg', round: 4 })).toEqual({ currentId: 'a', round: 4 });
    });

    it('Trefferpunkte: temporäre zuerst, nie über das Maximum oder unter 0', () => {
        expect(applyHpDelta({ current: 10, max: 12, temp: 3 }, -5)).toEqual({ current: 8, temp: 0 });
        expect(applyHpDelta({ current: 10, max: 12, temp: 3 }, 5)).toEqual({ current: 12, temp: 3 });
        expect(applyHpDelta({ current: 2, max: 12 }, -9).current).toBe(0);
        expect([12, 11, 6, 0].map(current => combatHealth({ current, max: 12 }))).toEqual(['unhurt', 'hurt', 'bad', 'down']);
    });

    it('findet die Initiative in der D&D-Vorlage', () => {
        expect(initiativeValueOf(DND)).toBeTruthy();
        expect(initiativeDiceOf(DND)).toMatch(/d20/);
    });
});

describe('Kampf starten und Initiative', () => {
    it('ohne Kampf null, nur der DM startet, einer je Kampagne', async () => {
        expect((await call('get', '/combat', player)).body).toEqual({ combat: null });
        expect((await call('post', '/combat', player, { mapId: 'm1', participants: [{ markerId: 'k-gob1', side: 'foe' }] })).status).toBe(403);
        const res = await start();
        expect(res.status).toBe(201);
        expect(res.body.combat).toMatchObject({ mapId: 'm1', mapName: 'Mine', phase: 'initiative', currentId: null });
        expect((await start()).status).toBe(409);
    });

    it('Gegner würfelt der Server, Spieler warten; Trefferpunkte aus dem Bestiarium; gleiche Namen nummeriert', async () => {
        const { body } = await start();
        expect(find(body, 'k-gob1')).toMatchObject({ name: 'Goblin 1', hp: { current: 7, max: 7, temp: 0 }, ready: true, rolled: true });
        expect(find(body, 'k-gob2').name).toBe('Goblin 2');
        expect(find(body, 'k-player')).toMatchObject({ name: 'Kael', username: 'player', initiative: null, ready: false });
    });

    it('gleiche Gegner teilen sich auf Wunsch einen Wurf', async () => {
        for (let i = 0; i < 5; i++) {
            const { body } = await start({ groupFoes: true });
            expect(find(body, 'k-gob1').initiative).toBe(find(body, 'k-gob2').initiative);
            await call('delete', '/combat', dm);
        }
    });

    it('unbekannte, doppelte oder fremde Markierungen: 400', async () => {
        expect((await start({}, ['gibtsnicht'])).status).toBe(400);
        expect((await start({}, ['k-x'])).status).toBe(400);
        expect((await start({}, ['k-gob1', 'k-gob1'])).status).toBe(400);
    });

    it('Spieler würfeln einmal und nur für sich, der Wurf ist offen', async () => {
        const { body } = await start();
        const mine = find(body, 'k-player').id;
        expect((await call('post', `/combat/participants/${mine}/roll`, other)).status).toBe(403);
        const res = await call('post', `/combat/participants/${mine}/roll`, player);
        expect(res.status).toBe(200);
        expect(find(res.body, 'k-player')).toMatchObject({ mine: true, ready: true });
        expect(find(res.body, 'k-player').initiative).toBeTypeOf('number');
        expect(grimoire.callsMatching(/INSERT INTO Rolls/)).toHaveLength(1);
        expect((await call('post', `/combat/participants/${mine}/roll`, player)).status).toBe(409);
    });

    it('Beginn würfelt Fehlende aus und der Erste ist dran', async () => {
        await start();
        expect((await call('post', '/combat/begin', player)).status).toBe(403);
        const { body } = await call('post', '/combat/begin', dm);
        expect(body.combat).toMatchObject({ phase: 'running', round: 1 });
        expect(body.combat.participants.every((p: any) => p.ready)).toBe(true);
        expect(body.combat.currentId).toBe(body.combat.participants[0].id);
        const values = body.combat.participants.map((p: any) => p.initiative);
        expect(values).toEqual([...values].sort((a, b) => b - a));
    });
});

describe('Was Spieler sehen', () => {
    it('keine Zahlen der Gegner, keine Nummern, „nur DM“ fehlt ganz', async () => {
        await start({}, ['k-player', 'k-gob1', 'k-gob2', 'k-spy']);
        const before = (await call('get', '/combat', player)).body;
        expect(before.combat.participants).toHaveLength(3);
        expect(find(before, 'k-gob1')).toMatchObject({ name: 'Goblin', initiative: null, ready: true, hp: null, bonus: null, health: 'unhurt', rolled: false });
        expect(JSON.stringify(before)).not.toContain('Späher');
        await call('post', '/combat/begin', dm);
        const running = (await call('get', '/combat', player)).body;
        expect(find(running, 'k-gob1').initiative).toBeTypeOf('number');
        // Der Verborgene ist dran: Spieler erfahren nicht, wer
        combat.currentId = participants.find(p => p.markerId === 'k-spy').id;
        expect((await call('get', '/combat', player)).body.combat.currentId).toBeNull();
    });

    it('Kampf auf verborgener Karte: für Spieler keiner', async () => {
        expect((await call('post', '/combat', dm, { mapId: 'm2', participants: [{ markerId: 'k-x', side: 'foe' }] })).status).toBe(201);
        expect((await call('get', '/combat', player)).body).toEqual({ combat: null });
        expect((await call('post', '/combat/turn', player, {})).status).toBe(404);
        expect(grimoire.callsMatching(/INSERT INTO Logs/)).toHaveLength(0);
    });
});

describe('Laufender Kampf', () => {
    const run = async () => {
        await start({}, ['k-player', 'k-gob1', 'k-gob2']);
        await call('post', '/combat/begin', dm);
        fix({ 'k-gob1': 20, 'k-player': 15, 'k-gob2': 5 });
        combat.currentId = participants.find(p => p.markerId === 'k-gob1').id;
        return (id: string) => participants.find(p => p.markerId === id).id as string;
    };

    it('Spieler beenden nur ihren eigenen Zug, doppelter Klick schaltet einmal', async () => {
        const id = await run();
        expect((await call('post', '/combat/turn', player, {})).status).toBe(403);
        await call('post', '/combat/turn', dm, { currentId: id('k-gob1'), round: 1 });
        const again = await call('post', '/combat/turn', dm, { currentId: id('k-gob1'), round: 1 });
        expect(again.body.combat.currentId).toBe(id('k-player'));
        expect((await call('post', '/combat/turn', player, { direction: 'back' })).status).toBe(403);
        const mine = await call('post', '/combat/turn', player, {});
        expect(mine.body.combat.currentId).toBe(id('k-gob2'));
        expect(find(mine.body, 'k-player').turn).toBe('done');
        expect((await call('post', '/combat/turn', dm, {})).body.combat).toMatchObject({ round: 2, currentId: id('k-gob1') });
    });

    it('Zug: Aktionen abhaken, Weg zählt nur im eigenen Zug, beim nächsten eigenen Zug wieder frei', async () => {
        const id = await run();
        const spend = (auth: string, markerId: string, body: object) => call('patch', `/combat/participants/${id(markerId)}/turn`, auth, body);
        const move = (markerId: string, x: number) => call('patch', `/maps/m1/markers/${markerId}`, dm, { x });
        // Noch ist der Goblin dran: Weg des Spielers zählt nicht, die Reaktion darf er trotzdem abhaken
        await move('k-player', 0.6);
        const reaction = await spend(player, 'k-player', { action: 'reaktion' });
        expect(reaction.status).toBe(200);
        expect(reaction.body.combat.actions.map((a: any) => [a.key, a.anytime])).toEqual([['aktion', false], ['bonusaktion', false], ['reaktion', true]]);
        expect(find(reaction.body, 'k-player').budget).toMatchObject({ moved: 0, speed: 9, unit: 'm', used: ['reaktion'] });
        expect(find(reaction.body, 'k-gob1').budget).toBeNull();
        expect((await spend(player, 'k-gob1', { action: 'aktion' })).status).toBe(403);
        expect((await spend(player, 'k-player', { action: 'quatsch' })).status).toBe(400);
        expect((await spend(player, 'k-player', {})).status).toBe(400);

        await call('post', '/combat/turn', dm, {});
        expect(find((await call('get', '/combat', player)).body, 'k-player').budget.used).toEqual([]);
        const startOfTurn = markers.find(k => k.id === 'k-player')!.x;
        await move('k-player', 0.6); // 0,1 von 40 m
        await spend(player, 'k-player', { action: 'aktion' });
        expect(find((await call('get', '/combat', player)).body, 'k-player').budget).toMatchObject({ moved: 4, used: ['aktion'] });
        expect(find((await spend(player, 'k-player', { action: 'aktion', used: false })).body, 'k-player').budget.used).toEqual([]);
        // Zusätzliche Aktion (z. B. Hast): erst nach zwei Nutzungen verbraucht
        await spend(player, 'k-player', { action: 'aktion', extra: 1 });
        const once = find((await spend(player, 'k-player', { action: 'aktion' })).body, 'k-player').budget;
        expect(once.used).toEqual([]);
        expect(once.uses[0]).toEqual({ key: 'aktion', used: 1, max: 2, attacks: 0, attacksMax: 1 });
        expect(find((await spend(player, 'k-player', { action: 'aktion', extra: -1 })).body, 'k-player').budget.used).toEqual(['aktion']);
        await spend(player, 'k-player', { action: 'aktion', used: false });
        await move('k-player', 0.7);
        markers.find(k => k.id === 'k-player')!.x = 0.7; // die Attrappe speichert das Verschieben nicht
        expect(find((await spend(player, 'k-player', { resetMovement: true })).body, 'k-player').budget.moved).toBe(0);
        // Zurück an die Stelle, an der der Weg in diesem Zug begann (vor dem ersten gezählten Verschieben)
        expect(markers.find(k => k.id === 'k-player')!.x).toBe(startOfTurn);
        // Weiter und zurück: der Stand bleibt stehen
        await spend(player, 'k-player', { action: 'bonusaktion' });
        await call('post', '/combat/turn', dm, {});
        const back = await call('post', '/combat/turn', dm, { direction: 'back' });
        expect(find(back.body, 'k-player').budget.used).toEqual(['bonusaktion']);
    });

    it('Vorlagen ohne Angaben zum Zug: Standard-Aktionen, Strecke nur mit Einheit in der Beschriftung', () => {
        const old = { ...DND, combat: undefined } as GameTemplate;
        expect(turnRulesOf(old)).toMatchObject({ speed: { value: 'bewegung', unit: 'm' }, actions: [{ key: 'aktion' }, { key: 'bonusaktion' }, { key: 'reaktion', anytime: true }] });
        const brp = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/brp.json'), 'utf8')) as GameTemplate;
        expect(turnRulesOf(brp)).toMatchObject({ speed: null, actions: [{ key: 'aktion' }] });
        expect(turnRulesOf({ ...brp, combat: undefined }).speed).toBeNull();
    });

    it('Schaden: Gegner bei 0 besiegt und übersprungen, Heilung holt zurück', async () => {
        const id = await run();
        expect((await call('patch', `/combat/participants/${id('k-gob2')}`, player, { hpDelta: -1 })).status).toBe(403);
        const hit = await call('patch', `/combat/participants/${id('k-gob2')}`, dm, { hpDelta: -9 });
        expect(find(hit.body, 'k-gob2')).toMatchObject({ hp: { current: 0, max: 7 }, defeated: true, health: 'down' });
        combat.currentId = id('k-player');
        expect((await call('post', '/combat/turn', dm, {})).body.combat).toMatchObject({ round: 2, currentId: id('k-gob1') });
        const healed = await call('patch', `/combat/participants/${id('k-gob2')}`, dm, { hpDelta: 3 });
        expect(find(healed.body, 'k-gob2')).toMatchObject({ hp: { current: 3 }, defeated: false });
    });

    it('Schaden an Spielerfiguren steht im Charakterbogen', async () => {
        const id = await run();
        const before = find((await call('get', '/combat', dm)).body, 'k-player').hp;
        expect(before.max).toBeGreaterThan(1);
        const hit = await call('patch', `/combat/participants/${id('k-player')}`, dm, { hpDelta: -1 });
        expect(find(hit.body, 'k-player')).toMatchObject({ hp: { current: before.current - 1 }, defeated: false });
        expect(characters['u-player']).toBeTruthy();
        expect((await call('patch', `/combat/participants/${id('k-player')}`, dm, { hpMax: 5 })).status).toBe(400);
        // Mitspieler sehen nur ein Wort
        expect(find((await call('get', '/combat', other)).body, 'k-player')).toMatchObject({ hp: null, health: expect.any(String) });
    });

    it('Zustände, Seite und Initiative ändern', async () => {
        const id = await run();
        const res = await call('patch', `/combat/participants/${id('k-gob2')}`, dm, { conditions: ['liegend', 'liegend'], side: 'neutral', initiative: 30 });
        expect(res.body.combat.participants[0]).toMatchObject({ markerId: 'k-gob2', conditions: ['liegend'], side: 'neutral', initiative: 30, rolled: false });
    });

    it('wer am Zug ist, entfernt: der Nächste ist dran; mit dem Letzten endet der Kampf', async () => {
        const id = await run();
        const [gob1, gob2, mine] = [id('k-gob1'), id('k-gob2'), id('k-player')];
        expect((await call('delete', `/combat/participants/${gob1}`, dm)).body.combat.currentId).toBe(mine);
        await call('delete', `/combat/participants/${mine}`, dm);
        expect((await call('delete', `/combat/participants/${gob2}`, dm)).body).toEqual({ combat: null });
    });

    it('hinzufügen im Kampf: Gegner mit Wurf und nächster Nummer', async () => {
        await run();
        markers.push(marker('k-gob3', 'monster', 'gob'));
        const res = await call('post', '/combat/participants', dm, { participants: [{ markerId: 'k-gob3', side: 'foe', hpMax: 20 }] });
        expect(res.status).toBe(201);
        expect(find(res.body, 'k-gob3')).toMatchObject({ name: 'Goblin 3', ready: true, hp: { max: 20 } });
        expect((await call('post', '/combat/participants', dm, { participants: [{ markerId: 'k-gob3', side: 'foe' }] })).status).toBe(400);
    });

    it('beenden nur durch den DM, mit Protokoll', async () => {
        await run();
        expect((await call('delete', '/combat', player)).status).toBe(403);
        expect((await call('delete', '/combat', dm)).status).toBe(204);
        expect((await call('get', '/combat', dm)).body).toEqual({ combat: null });
        expect(JSON.stringify(grimoire.callsMatching(/INSERT INTO Logs/).map(c => c.params))).toContain('in round 1');
    });
});
