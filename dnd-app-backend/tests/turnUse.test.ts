import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import {
    changeExtraAction, computeSheet, defaultCharacterData, freeTurnAction, resolveRollSource, scaleDice, spellCast, spellSlotsOf, spendTurnAction, spendTurnAttack, turnUse,
    type CharacterData, type GameTemplate,
} from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

/** Verbrauch im Zug und Zauber wirken: Regeln (Shared) und API ohne echte DB. */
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
const spells = new Map(DND.spells!.entries.map(({ key, label, ...data }) => [key, { key, label: (label as { de: string }).de, data: data as Record<string, unknown> }]));
const character = (values: Record<string, unknown>, known: string[] = []): CharacterData => {
    const data = defaultCharacterData(DND);
    return { ...data, values: { ...data.values, ...values }, lists: { ...data.lists, zauber: Object.fromEntries(known.map((s, i) => [`e${i}`, { spell: s }])) } } as CharacterData;
};
const castOf = (values: Record<string, unknown>, key: string, level?: number) => spellCast(DND, computeSheet(DND, character(values), []), spells.get(key)!, level);

describe('Verbrauch im Zug', () => {
    it('mehrere Angriffe verbrauchen die Aktion nur einmal, danach die nächste', () => {
        let spent = spendTurnAttack([], 'aktion', 2);
        expect(turnUse(spent, 'aktion', 2)).toMatchObject({ used: 1, max: 1, attacks: 1, attacksMax: 2 });
        spent = spendTurnAttack(spent, 'aktion', 2);
        expect(turnUse(spent, 'aktion', 2)).toMatchObject({ used: 1, attacks: 2 });
        spent = spendTurnAttack(changeExtraAction(spent, 'aktion', 1), 'aktion', 2);
        expect(turnUse(spent, 'aktion', 2)).toMatchObject({ used: 2, max: 2, attacks: 1 });
        expect(turnUse(freeTurnAction(spent, 'aktion'), 'aktion', 2)).toMatchObject({ used: 0, max: 2, attacks: 0 });
    });

    it('zusätzliche Aktionen: geben, nehmen, höchstens drei; nie mehr verbraucht als vorhanden', () => {
        let spent: string[] = [];
        for (let i = 0; i < 5; i++) spent = changeExtraAction(spent, 'aktion', 1);
        expect(turnUse(spent, 'aktion').max).toBe(4);
        for (let i = 0; i < 6; i++) spent = spendTurnAction(spent, 'aktion');
        expect(turnUse(spent, 'aktion').used).toBe(4);
        spent = changeExtraAction(spent, 'aktion', -1);
        expect(turnUse(spent, 'aktion')).toMatchObject({ used: 3, max: 3 });
        expect(turnUse(spent, 'bonusaktion')).toMatchObject({ used: 0, max: 1 });
    });
});

describe('Zauberwerte', () => {
    it('Würfel zusammenfassen', () => {
        expect(scaleDice('8d6', '1d6', 2)).toBe('10d6');
        expect(scaleDice('2d4+3', '2d4', 1)).toBe('4d4+3');
        expect(scaleDice('1d8', '', 3)).toBe('1d8');
        expect(scaleDice('1d8 oder 1d6', '1d8', 1)).toBe('1d8 oder 1d6');
    });

    it('Rettungswurf und höherer Grad, nie unter dem eigenen', () => {
        const mage = { klasse: 'magier', stufe: 5, int: 16 };
        expect(castOf(mage, 'feuerball')).toMatchObject({ level: 3, attack: null, save: { label: 'GES', dc: 14 }, effect: { dice: '8d6', type: 'Feuer', scales: true } });
        expect(castOf(mage, 'feuerball', 5).effect!.dice).toBe('10d6');
        expect(castOf(mage, 'feuerball', 1)).toMatchObject({ level: 3, effect: { dice: '8d6' } });
    });

    it('Zaubertrick wächst mit der Stufe, Heilung rechnet den Modifikator ein', () => {
        expect(castOf({ klasse: 'magier', stufe: 4, int: 16 }, 'feuerpfeil')).toMatchObject({ level: 0, attack: { bonus: 5, check: 'angriff' }, effect: { dice: '1d10' } });
        expect(castOf({ klasse: 'magier', stufe: 5, int: 16 }, 'feuerpfeil').effect!.dice).toBe('2d10');
        expect(castOf({ klasse: 'magier', stufe: 17, int: 16 }, 'feuerpfeil').effect!.dice).toBe('4d10');
        expect(castOf({ klasse: 'kleriker', stufe: 3, wei: 16 }, 'heilendes_wort', 2).effect!.dice).toBe('4d4+3');
    });

    it('Zauberplätze mit Grad, auch Paktmagie; Wurfquelle `spell`', () => {
        const sheet = computeSheet(DND, character({ klasse: 'magier', stufe: 5, int: 16 }), []);
        expect(spellSlotsOf(DND, sheet).map(s => [s.resource, s.level, s.max])).toEqual([['zauber_1', 1, 4], ['zauber_2', 2, 3], ['zauber_3', 3, 2]]);
        expect(spellSlotsOf(DND, computeSheet(DND, character({ klasse: 'hexenmeister', stufe: 5 }), []))).toEqual([expect.objectContaining({ resource: 'paktmagie', level: 3, max: 2 })]);
        expect(resolveRollSource(DND, sheet, { type: 'spell', spell: 'feuerball', part: 'effect', level: 4 }, [], 'de', spells.get('feuerball'))).toEqual({ label: 'Feuerball (Feuer)', dice: '9d6' });
        expect(() => resolveRollSource(DND, sheet, { type: 'spell', spell: 'feuerball', part: 'attack' }, [], 'de', spells.get('feuerball'))).toThrow();
        expect(() => resolveRollSource(DND, sheet, { type: 'spell', spell: 'x', part: 'effect' }, [], 'de', null)).toThrow();
    });
});

describe('API: wirken und würfeln im Kampf', () => {
    const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };
    const auth = (u: string) => `Bearer ${signToken({ username: u, role: u === 'dm' ? 'dm' : 'player' })}`;
    let main: FakeDb;
    let grimoire: FakeDb;
    let stored: Record<string, string>;
    let currentId: string;
    let participants: any[];

    beforeEach(() => {
        currentId = 'p-player';
        stored = { 'u-player': JSON.stringify(character({ klasse: 'magier', stufe: 5, int: 16 }, ['feuerball', 'feuerpfeil', 'schild', 'nebelschritt', 'licht'])) };
        const row = (id: string, userId: string | null, sortOrder: number) => ({ id, markerId: `k-${id}`, userId, name: null, number: null, side: userId ? 'party' : 'foe', initiative: 20 - sortOrder, bonus: 0, rolled: 1, hp: 7, hpMax: 7, conditions: '[]', defeated: 0, sortOrder, moved: 0, spent: '[]' });
        participants = [row('p-player', 'u-player', 0), row('p-gob', null, 1)];
        main = fakeDb([
            [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player', 'other'].includes(String(p[1])) ? [CAMPAIGN] : [])],
            [/SELECT json FROM TemplateVersions/, [{ json: DND_JSON }]],
        ]);
        grimoire = fakeDb([
            [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
            [/FROM Users WHERE id IN/, (p: unknown[]) => p.map(id => ({ id, username: String(id).slice(2), characterName: 'Held', campaignId: 'c1' }))],
            [/SELECT templateId, templateVersion, templateSettings FROM Campaigns/, [{ templateId: 'builtin-dnd5e', templateVersion: 1, templateSettings: '{}' }]],
            [/SELECT data, templateVersion, updatedAt FROM Characters/, (p: unknown[]) => (stored[String(p[0])] ? [{ data: stored[String(p[0])], templateVersion: 1, updatedAt: 5 }] : [])],
            [/INSERT INTO Characters/, (p: unknown[]) => { stored[String(p[0])] = String(p[2]); return { affectedRows: 1 }; }],
            [/FROM Spells WHERE templateId = \? AND spellKey = \?/, (p: unknown[]) => { const s = spells.get(String(p[1])); return s ? [{ spellKey: s.key, label: s.label, data: JSON.stringify(s.data) }] : []; }],
            [/FROM Combats WHERE campaignId = \?/, () => [{ id: 'cb', mapId: 'm1', phase: 'running', round: 1, currentId, dice: '1d20', startedAt: 1 }]],
            [/FROM CombatParticipants WHERE combatId = \?/, () => participants],
            [/SELECT spent FROM CombatParticipants WHERE id = \?/, (p: unknown[]) => participants.filter(x => x.id === p[0])],
            [/UPDATE CombatParticipants SET spent = \?/, (p: unknown[]) => { participants.find(x => x.id === p[1]).spent = p[0]; return { affectedRows: 1 }; }],
            [/FROM InventoryItems i LEFT JOIN Recipes r/, [{ id: 'sword', recipeId: 'rec', name: 'Schwert', equipSlot: 'haupthand' }]],
            [/FROM RecipeItemData/, [{ recipeId: 'rec', data: JSON.stringify({ slot: 'haupthand', actions: [{ label: 'Angriff', check: 'angriff', bonus: '5', damage: '1d8' }] }) }]],
        ]);
        state.main = main;
        state.grimoire = grimoire;
    });
    const spent = () => JSON.parse(participants[0].spent);
    const current = (resource: string) => JSON.parse(stored['u-player']).resources?.[resource]?.current;
    const cast = (body: object, as = 'player') => request(app).post('/api/campaigns/c1/characters/player/cast').set('Authorization', auth(as)).send(body);
    const roll = (source: object) => request(app).post('/api/campaigns/c1/rolls').set('Authorization', auth('player')).send({ source });

    it('Zauber verbraucht den gewählten Platz und hakt die Aktion ab', async () => {
        const res = await cast({ spell: 'feuerball', slot: 'zauber_3' });
        expect(res.status).toBe(200);
        expect(current('zauber_3')).toBe(1);
        expect(spent()).toEqual(['aktion']);
        expect((await cast({ spell: 'nebelschritt', slot: 'zauber_2' })).status).toBe(200);
        expect(spent()).toEqual(['aktion', 'bonusaktion']);
    });

    it('zu niedriger Grad, kein Platz mehr, unbekannter Zauber, fremder Charakter', async () => {
        expect((await cast({ spell: 'feuerball', slot: 'zauber_1' })).status).toBe(400);
        expect((await cast({ spell: 'feuerball', slot: 'quatsch' })).status).toBe(400);
        expect((await cast({ spell: 'wunsch', slot: 'zauber_3' })).status).toBe(400); // nicht auf der Liste
        expect((await cast({ spell: 'gibt_es_nicht' })).status).toBe(404);
        expect((await cast({ spell: 'feuerball', slot: 'zauber_3' }, 'other')).status).toBe(403);
        expect(spent()).toEqual([]);
        await cast({ spell: 'feuerball', slot: 'zauber_3' });
        await cast({ spell: 'feuerball', slot: 'zauber_3' });
        expect((await cast({ spell: 'feuerball', slot: 'zauber_3' })).status).toBe(409);
        // ohne Platz (z. B. Gegenstand) geht es weiter
        expect((await cast({ spell: 'feuerball' })).status).toBe(200);
    });

    it('Zaubertrick: der Angriffswurf hakt ab, Schaden und Zauber mit Grad nicht', async () => {
        expect((await roll({ type: 'spell', spell: 'feuerball', part: 'effect', level: 4 })).status).toBe(201);
        expect((await roll({ type: 'spell', spell: 'feuerpfeil', part: 'effect' })).status).toBe(201);
        // Wurf nach `/cast`: die Aktion ist schon abgehakt
        expect((await roll({ type: 'spell', spell: 'feuerpfeil', part: 'attack', cast: true })).status).toBe(201);
        expect(spent()).toEqual([]);
        expect((await roll({ type: 'spell', spell: 'feuerpfeil', part: 'attack' })).status).toBe(201);
        expect(spent()).toEqual(['aktion']);
    });

    it('Waffenangriffe: zwei je Aktion, außerhalb des Zugs die Reaktion; Schaden nie', async () => {
        stored['u-player'] = JSON.stringify(character({ klasse: 'kaempfer', stufe: 5, str: 16 }));
        const attack = { type: 'action', itemId: 'sword', index: 0, part: 'attack' };
        await roll(attack);
        await roll({ ...attack, part: 'damage' });
        expect(spent()).toEqual(['aktion', '~aktion']);
        await roll(attack);
        expect(turnUse(spent(), 'aktion', 2)).toMatchObject({ used: 1, attacks: 2 });
        currentId = 'p-gob';
        await roll(attack);
        expect(turnUse(spent(), 'reaktion').used).toBe(1);
    });

    it('Waffenloser Schlag („Kann jeder“) zählt wie ein Waffenangriff', async () => {
        stored['u-player'] = JSON.stringify(character({ klasse: 'kaempfer', stufe: 5, str: 16 }));
        const strike = { type: 'option', action: 'aktion', option: 'angriff', part: 'attack' };
        expect((await roll(strike)).status).toBe(201);
        expect((await roll({ ...strike, part: 'damage' })).status).toBe(201);
        expect(spent()).toEqual(['aktion', '~aktion']);
        await roll(strike);
        expect(turnUse(spent(), 'aktion', 2)).toMatchObject({ used: 1, attacks: 2 });
        expect((await roll({ ...strike, option: 'spurt' })).status).toBe(400);
    });

    it('Reaktionszauber im fremden Zug zählt, ein Aktionszauber dort nicht', async () => {
        currentId = 'p-gob';
        await cast({ spell: 'schild', slot: 'zauber_1' });
        await cast({ spell: 'licht' });
        expect(spent()).toEqual(['reaktion']);
    });

    describe('Zauber eines Items', () => {
        let used: number;
        const useItem = (spell: Record<string, unknown>) => {
            used = 0;
            const data = JSON.stringify({ charges: { max: '7', recharge: [{ event: 'lange_rast', amount: '1d6+1' }] }, spells: [{ spell: 'feuerball', ...spell }] });
            grimoire.on(/FROM InventoryItems i LEFT JOIN Recipes r/, () => [{ id: 'wand', recipeId: 'rw', name: 'Zauberstab', equipSlot: 'haupthand', chargesUsed: used }]);
            grimoire.on(/FROM RecipeItemData/, [{ recipeId: 'rw', data }]);
            grimoire.on(/SELECT chargesUsed FROM InventoryItems/, () => [{ chargesUsed: used }]);
            grimoire.on(/UPDATE InventoryItems SET chargesUsed = \?/, (p: unknown[]) => { used = Number(p[0]); return { affectedRows: 1 }; });
        };
        const nonCaster = () => { stored['u-player'] = JSON.stringify(character({ klasse: 'kaempfer', stufe: 5 })); };

        it('mit Ladungen: auch ohne Zauberliste, höherer Grad kostet mehr, zu wenige = 409', async () => {
            nonCaster();
            useItem({ use: 'charges', cost: 1, upcast: true });
            expect((await cast({ spell: 'feuerball' })).status).toBe(400); // ohne Item: nicht auf der Liste
            expect((await cast({ spell: 'feuerball', itemId: 'wand' })).status).toBe(200);
            expect(used).toBe(1);
            expect((await cast({ spell: 'feuerball', itemId: 'wand', level: 5 })).status).toBe(200);
            expect(used).toBe(4);
            expect((await cast({ spell: 'feuerball', itemId: 'wand', level: 6 })).status).toBe(409);
            expect(used).toBe(4);
            expect(spent()).toEqual(['aktion']);
        });

        it('frei kostet nichts, Zauberplatz nutzt den Vorrat des Charakters', async () => {
            useItem({ use: 'free' });
            expect((await cast({ spell: 'feuerball', itemId: 'wand' })).status).toBe(200);
            expect(used).toBe(0);
            useItem({ use: 'slot' });
            expect((await cast({ spell: 'feuerball', itemId: 'wand', slot: 'zauber_3' })).status).toBe(200);
            expect(current('zauber_3')).toBe(1);
        });

        it('fremdes Item, Ladungen von Hand, Rast lädt auf', async () => {
            useItem({ use: 'charges' });
            expect((await cast({ spell: 'feuerball', itemId: 'quatsch' })).status).toBe(400);
            const set = (current: number) => request(app).put('/api/campaigns/c1/characters/player/items/wand/charges').set('Authorization', auth('player')).send({ current });
            expect((await set(2)).status).toBe(200);
            expect(used).toBe(5);
            expect((await set(99)).status).toBe(200);
            expect(used).toBe(0);
            await set(0);
            const rest = await request(app).post('/api/campaigns/c1/characters/player/events').set('Authorization', auth('player')).send({ event: 'lange_rast' });
            expect(rest.status).toBe(200);
            // 1W6+1: zwischen 2 und 7 zurück
            expect(used).toBeGreaterThanOrEqual(0);
            expect(used).toBeLessThanOrEqual(5);
            expect((await request(app).put('/api/campaigns/c1/characters/player/items/sword/charges').set('Authorization', auth('player')).send({ current: 1 })).status).toBe(404);
        });
    });
});
