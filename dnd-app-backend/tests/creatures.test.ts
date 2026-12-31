import fs from 'node:fs';
import path from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { challengeValue, creatureHitPoints, creatureIcon, damageTypesIn, parseStatBlocks, revealedMonster, statTextParts } from '@tavern/shared';
import { creatureSchema } from '@tavern/shared/schemas';
import { fakeDb, type FakeDb } from './fakeDb';

/** Monstersammlung: Wertekästen lesen, API nur für den DM, Figuren und Kampf ohne echte DB (Kampagne c1, DM = "dm", Spieler = "player"). */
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
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };
const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const dm = tokenFor('dm', 'dm');
const player = tokenFor('player');

let creatures: any[];
let markers: any[];
let combat: any;
let participants: any[];
let grimoire: FakeDb;

beforeEach(() => {
    creatures = [{ id: 'gob', name: 'Goblin-Boss', alias: 'Vermummte Gestalt', size: 'small', imageKey: 'grimoires/g1/creatures/gob-abc', updatedAt: 1, data: JSON.stringify({
        hitPoints: 21, hitDice: '6d6', initiativeBonus: 2, speed: { distance: 9, unit: 'm' }, kind: 'Kleiner Humanoide',
        facts: [{ label: 'RK', value: '17' }, { label: 'Resistenzen', value: 'Gift, Feuer' }, { label: 'Immunitäten', value: 'Kälte; Vergiftet' }],
        sections: [{ title: 'Aktionen', entries: [{ name: 'Säbel', text: 'Der Goblin-Boss schlägt zu.' }] }], notes: 'Geheim: flieht bei 5 TP.',
    }) }];
    markers = [{ id: 'k1', mapId: 'm1', type: 'monster', x: 0.5, y: 0.5, label: 'Vermummte Gestalt', color: null, icon: null, size: null, refType: 'creature', refId: 'gob', visibility: 'all', creatorId: 'u-dm', hitPoints: null, updatedAt: 1 }];
    combat = null;
    participants = [];
    state.main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player'].includes(String(p[1])) ? [CAMPAIGN] : [])],
        [/SELECT json FROM TemplateVersions/, [{ json: DND_JSON }]],
    ]);
    grimoire = state.grimoire = fakeDb([
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/SELECT templateId, templateVersion, templateSettings FROM Campaigns/, [{ templateId: 'builtin-dnd5e', templateVersion: 1, templateSettings: '{}' }]],
        [/FROM Creatures ORDER BY name/, () => creatures],
        [/^SELECT .* FROM Creatures WHERE id IN/, (p: unknown[]) => creatures.filter(c => p.includes(c.id))],
        [/SELECT id, name FROM Creatures/, () => creatures],
        [/INSERT IGNORE INTO Creatures/, (p: any[]) => {
            for (let i = 0; i < p.length; i += 7) creatures.push({ id: p[i], name: p[i + 1], alias: p[i + 2], size: p[i + 3], data: p[i + 4], imageKey: p[i + 5], updatedAt: p[i + 6] });
            return { affectedRows: p.length / 7 };
        }],
        [/INSERT INTO Creatures/, ([id, name, alias, size, data, imageKey, updatedAt]: any[]) => { creatures.push({ id, name, alias, size, data, imageKey, updatedAt }); return { affectedRows: 1 }; }],
        [/UPDATE Creatures SET/, ([name, alias, size, data, imageKey, updatedAt, id]: any[]) => { Object.assign(creatures.find(c => c.id === id), { name, alias, size, data, imageKey, updatedAt }); return { affectedRows: 1 }; }],
        [/DELETE FROM Creatures/, (p: unknown[]) => { creatures = creatures.filter(c => c.id !== p[0]); return { affectedRows: 1 }; }],
        [/SELECT id, name FROM DamageTypes/, [{ id: 1, name: 'Cold' }, { id: 2, name: 'Fire' }, { id: 3, name: 'Poison' }]],
        [/SELECT name, hitPoints, description, imageKey FROM Monsters WHERE id = \?/, (p: unknown[]) => (p[0] === 'mon1' ? [{ name: 'Wolf', hitPoints: '11', description: 'Heult.', imageKey: null }] : [])],
        [/FROM Maps m LEFT JOIN MapFog f ON f\.mapId = m\.id WHERE m\.id = \?/, (p: unknown[]) => (p[0] === 'm1' ? [{ id: 'm1', name: 'Mine', hidden: 0, imageKey: 'k', fog: 0, fogVersion: null }] : [])],
        [/SELECT name, hidden, locked, scene FROM Maps WHERE id = \?/, [{ name: 'Mine', hidden: 0, scene: null }]],
        [/SELECT COUNT\(\*\) AS n FROM MapMarkers/, [{ n: 1 }]],
        [/FROM MapMarkers WHERE mapId = \? AND campaignId = \? AND id IN/, (p: unknown[]) => markers.filter(k => p.slice(2).includes(k.id))],
        [/FROM MapMarkers WHERE mapId = \? AND campaignId = \?/, (p: unknown[]) => markers.filter(k => p[2] === undefined || k.id === p[2])],
        [/FROM MapMarkers WHERE id = \? AND mapId = \?/, (p: unknown[]) => markers.filter(k => k.id === p[0])],
        [/INSERT INTO MapMarkers/, (p: any[]) => {
            markers.push({ id: p[0], mapId: p[1], type: p[3], x: p[4], y: p[5], label: p[6], color: p[7], icon: p[8], refType: p[9], refId: p[10], visibility: p[11], creatorId: p[12], updatedAt: p[13], playersMove: p[14], size: p[15], hitPoints: p[16] });
            return { affectedRows: 1 };
        }],
        [/FROM Combats WHERE campaignId = \?/, () => (combat ? [combat] : [])],
        [/INSERT INTO Combats/, (p: unknown[]) => { combat = { id: p[0], mapId: p[2], phase: p[3], round: p[4], currentId: p[5], dice: p[6], startedAt: p[7] }; return { affectedRows: 1 }; }],
        [/FROM CombatParticipants WHERE combatId = \?/, () => participants],
        [/INSERT INTO CombatParticipants/, (p: any[]) => {
            const [id, , markerId, userId, name, number, side, initiative, bonus, rolled, hp, hpMax, conditions, defeated, sortOrder] = p;
            participants.push({ id, markerId, userId, name, number, side, initiative, bonus, rolled, hp, hpMax, conditions, defeated, sortOrder });
            return { affectedRows: 1 };
        }],
    ]);
});

const call = (method: 'get' | 'post' | 'put' | 'patch' | 'delete', url: string, auth: string, body?: object) => {
    const req = request(app)[method](`/api/campaigns/c1${url}`).set('Authorization', auth);
    return body ? req.send(body) : req;
};
const logs = () => grimoire.callsMatching(/INSERT INTO Logs/).map(c => JSON.stringify(c.params)).join('\n');

describe('Wertekasten aus Text', () => {
    const MODERN = [
        'Adult Test Dragon', 'Huge Dragon (Chromatic), Chaotic Evil', 'AC 19', 'Initiative +12 (22)', 'HP 256 (19d12 + 133)', 'Speed 40 ft., Climb 40 ft., Fly 80 ft.',
        'MOD SAVE', 'Str 27 +8 +8 Dex 10 +0 +6 Con 25 +7 +7', 'Int 16 +3 +3 Wis 13 +1 +7 Cha 23 +6 +6', 'Skills Perception +13 Immunities Fire Senses Blindsight 60 ft.;', 'Passive Perception 23 Languages Common CR 17 (XP 18,000; PB +6)',
        'Traits', 'Stubborn (3/Day, or 4/Day in Lair). The dragon stays where', 'it is. It may be moved. Really.',
        'Actions', 'Rend. Melee Attack Roll: +14, reach 10 ft. Hit: 13 (1d10 + 8) Slashing damage.', 'Spellcasting. The dragon casts a spell:', 'At Will: Detect Magic', '1/Day: Fireball',
    ].join('\n');

    it('liest die Form von 2024', () => {
        const [dragon] = parseStatBlocks(MODERN);
        expect(dragon).toMatchObject({ name: 'Adult Test Dragon', size: 'huge', hitPoints: 256, hitDice: '19d12+133', initiativeBonus: 12, speed: { distance: 40, unit: 'ft' } });
        expect(dragon.abilities.map(a => [a.label, a.score, a.mod, a.save])).toEqual([['Str', 27, 8, 8], ['Dex', 10, 0, 6], ['Con', 25, 7, 7], ['Int', 16, 3, 3], ['Wis', 13, 1, 7], ['Cha', 23, 6, 6]]);
        expect(dragon.facts).toContainEqual({ label: 'Senses', value: 'Blindsight 60 ft.; Passive Perception 23' });
        expect(dragon.sections).toEqual([
            { title: 'Traits', entries: [{ name: 'Stubborn (3/Day, or 4/Day in Lair)', text: 'The dragon stays where it is. It may be moved. Really.' }] },
            { title: 'Actions', entries: [
                { name: 'Rend', text: 'Melee Attack Roll: +14, reach 10 ft. Hit: 13 (1d10 + 8) Slashing damage.' },
                { name: 'Spellcasting', text: 'The dragon casts a spell:\nAt Will: Detect Magic\n1/Day: Fireball' },
            ] },
        ]);
        expect(creatureSchema.safeParse(dragon).success).toBe(true);
    });

    it('liest die Form von 2014 (Merkmale ohne Überschrift) und Deutsch, auch mehrere auf einmal', () => {
        const found = parseStatBlocks([
            'Höhlenratte', 'Kleines Monster, gesinnungslos', 'Rüstungsklasse 13 (natürliche Rüstung)', 'Trefferpunkte 7 (2W6)', 'Bewegungsrate 9 m', 'STÄ GES KON INT WEI CHA', '8 (−1) 14 (+2) 10 (+0) 10 (+0) 8 (−1) 8 (−1)',
            'Rettungswürfe Ges +4', 'Herausforderungsgrad 1/4 (50 EP)', 'Scharfe Nase. Die Ratte riecht alles im Umkreis von 9 Metern.', 'Aktionen', 'Biss. Nahkampfwaffenangriff: +4 auf Treffer. Treffer: 5 (1W6 + 2) Stichschaden.',
            MODERN,
        ].join('\n'));
        expect(found.map(c => c.name)).toEqual(['Höhlenratte', 'Adult Test Dragon']);
        expect(found[0]).toMatchObject({ size: 'small', hitPoints: 7, hitDice: '2d6', initiativeBonus: 2, speed: { distance: 9, unit: 'm' } });
        expect(found[0].abilities.find(a => a.label === 'Ges')).toEqual({ label: 'Ges', score: 14, mod: 2, save: 4 });
        expect(found[0].sections.map(s => [s.title, s.entries[0].name])).toEqual([['Merkmale', 'Scharfe Nase'], ['Aktionen', 'Biss']]);
        expect(parseStatBlocks('Nur ein Text\nohne Werte')).toEqual([]);
    });

    it('findet würfelbare Stellen', () => {
        expect(statTextParts('Attack Roll: −1, Treffer 5 (1W6 + 2)').filter(p => 'dice' in p)).toEqual([{ text: '−1', dice: '1d20-1', roll: 'check' }, { text: '1W6 + 2', dice: '1d6+2', roll: 'dice' }]);
        expect(statTextParts('PB +2')).toEqual([{ text: 'PB +2' }]);
        expect(statTextParts('Stealth +6', { checks: true })[1]).toMatchObject({ dice: '1d20+6' });
    });

    it('Bestiariumseintrag: Schadensarten aus den Kopfwerten (DE/EN), Zustände zählen nicht', () => {
        expect(damageTypesIn('Feuer, Gift; Vergiftet')).toEqual(['Fire', 'Poison']);
        expect(damageTypesIn('Vergiftet, Bezaubert')).toEqual([]);
        expect(damageTypesIn('Bludgeoning, Piercing, and Slashing from Nonmagical Attacks')).toEqual(['Bludgeoning', 'Piercing', 'Slashing']);
        expect(damageTypesIn('Wucht-, Stich- und Hiebschaden durch nichtmagische Angriffe')).toEqual(['Bludgeoning', 'Piercing', 'Slashing']);
        const [dragon] = parseStatBlocks(MODERN);
        const entry = revealedMonster(dragon);
        expect(entry.hitPoints).toBe(dragon.hitPoints);
        expect(entry.description).toContain('### ');
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../monster-packages/monster-dnd5e.json'), 'utf8'));
        const lich = revealedMonster(pkg.creatures.find((c: any) => c.key === 'lich' || c.nameEn === 'Lich').creature);
        expect(lich.resistances.length + lich.immunities.length).toBeGreaterThan(0);
        expect(revealedMonster({ ...dragon, facts: [{ label: 'Zustandsimmunitäten', value: 'Vergiftet' }] }).immunities).toEqual([]);
    });

    it('Trefferpunkte: fester Wert vor Durchschnitt', () => {
        expect(creatureHitPoints({ hitPoints: 9, hitDice: '2d6' })).toBe(9);
        expect(creatureHitPoints({ hitPoints: null, hitDice: '3d6' })).toBe(10);
        expect(creatureHitPoints({ hitPoints: null, hitDice: null })).toBeNull();
    });
});

describe('Monstersammlung', () => {
    it('ist nur für den DM', async () => {
        for (const [method, url, body] of [
            ['get', '/creatures'], ['get', '/creatures/gob'], ['post', '/creatures', { name: 'X' }], ['put', '/creatures/gob', { name: 'X' }], ['delete', '/creatures/gob'],
            ['post', '/creatures/from-monster', { monsterId: 'mon1' }], ['post', '/creatures/gob/reveal', {}], ['post', '/creatures/import', { packageKey: 'monster-dnd5e' }],
        ] as const) expect((await call(method, url, player, body)).status, `${method} ${url}`).toBe(403);
        expect(creatures).toHaveLength(1);
    });

    it('anlegen, ändern, löschen', async () => {
        const created = await call('post', '/creatures', dm, { name: 'Ratte', hitDice: '2W6+1', sections: [{ title: 'Aktionen', entries: [{ name: 'Biss', text: '1W4' }] }] });
        expect(created.status).toBe(201);
        expect(created.body).toMatchObject({ name: 'Ratte', hitDice: '2d6+1', hitPoints: null, alias: null, sections: [{ title: 'Aktionen', entries: [{ name: 'Biss', text: '1W4' }] }] });
        expect((await call('post', '/creatures', dm, { name: 'Ratte', hitDice: 'viele' })).status).toBe(400);
        const changed = await call('put', '/creatures/gob', dm, { name: 'Goblin-König' });
        expect(changed.body).toMatchObject({ name: 'Goblin-König', hitPoints: null });
        expect(changed.body.image).toContain('creatures/gob-abc');
        const list = await call('get', '/creatures', dm);
        expect(list.body.map((c: any) => c.name)).toEqual(['Goblin-König', 'Ratte']);
        expect(list.body[0]).not.toHaveProperty('sections');
        expect((await call('delete', '/creatures/gob', dm)).status).toBe(204);
        expect((await call('get', '/creatures/gob', dm)).status).toBe(404);
        expect(logs()).toBe('');
    });

    it('übernimmt aus dem Bestiarium und macht es den Spielern mit Werten bekannt (ohne Notizen, ohne echten Namen)', async () => {
        const copy = await call('post', '/creatures/from-monster', dm, { monsterId: 'mon1' });
        expect(copy.body).toMatchObject({ name: 'Wolf', hitPoints: 11, notes: 'Heult.' });
        expect((await call('post', '/creatures/from-monster', dm, { monsterId: 'weg' })).status).toBe(404);
        // Ohne Auswahl: nur Name und Bild.
        const plain = await call('post', '/creatures/gob/reveal', dm, {});
        expect(plain.status).toBe(201);
        expect(plain.body.name).toBe('Vermummte Gestalt');
        const first = grimoire.callsMatching(/INSERT INTO Monsters/)[0].params;
        expect(first.slice(0, 7)).toEqual(['Vermummte Gestalt', 'neutral', null, '', '[]', '[]', '[]']);
        // Nur Werte, ohne Bild.
        await call('post', '/creatures/gob/reveal', dm, { include: { image: false, damage: true } });
        const second = grimoire.callsMatching(/INSERT INTO Monsters/)[1].params;
        expect(second.slice(2, 7)).toEqual([null, '', '[2,3]', '[1]', '[]']);
        expect(second[9]).toBeNull();
        const revealed = await call('post', '/creatures/gob/reveal', dm, { include: { image: true, hitPoints: true, damage: true, description: true } });
        expect(revealed.status).toBe(201);
        const insert = grimoire.callsMatching(/INSERT INTO Monsters/)[2].params;
        expect(insert.slice(0, 3)).toEqual(['Vermummte Gestalt', 'neutral', 21]);
        expect(insert.slice(4, 7)).toEqual(['[2,3]', '[1]', '[]']);
        expect(insert[3]).toContain('***Säbel.*** Der Vermummte Gestalt schlägt zu.');
        expect(insert[3]).toContain('**RK:** 17');
        expect(insert[3]).not.toContain('Goblin-Boss');
        expect(insert[3]).not.toContain('Geheim');
        expect(logs()).not.toContain('Goblin-Boss');
    });
});

describe('Monsterfiguren aus der Sammlung', () => {
    const body = { type: 'monster', x: 0.1, y: 0.1, label: 'Schatten', ref: { type: 'creature', id: 'gob' } };

    it('setzen: Sammlung oder schnelle Figur, sonst 400', async () => {
        const placed = await call('post', '/maps/m1/markers', dm, body);
        expect(placed.status).toBe(201);
        expect(placed.body.ref).toMatchObject({ type: 'creature', id: 'gob', name: 'Goblin-Boss' });
        const quick = await call('post', '/maps/m1/markers', dm, { type: 'monster', x: 0.2, y: 0.2, label: 'Wache', hitPoints: 12 });
        expect(quick.status).toBe(201);
        expect(quick.body).toMatchObject({ ref: null, hitPoints: 12 });
        expect((await call('post', '/maps/m1/markers', dm, { type: 'monster', x: 0.2, y: 0.2 })).status).toBe(400);
        expect((await call('post', '/maps/m1/markers', dm, { ...body, ref: { type: 'creature', id: 'weg' } })).status).toBe(400);
        expect((await call('post', '/maps/m1/markers', dm, { ...body, type: 'danger' })).status).toBe(400);
        expect((await call('post', '/maps/m1/markers', player, body)).status).toBe(403);
        expect(logs()).not.toContain('Goblin-Boss');
        expect(logs()).not.toContain('"gob"');
    });

    it('Spieler sehen nur Beschriftung und Bild', async () => {
        markers[0].hitPoints = 30;
        const seen = (await call('get', '/maps/m1/markers', player)).body[0];
        expect(seen.ref).toMatchObject({ type: 'creature', id: '', name: 'Vermummte Gestalt', access: false });
        expect(seen.ref.image).toBeTruthy();
        expect(seen.hitPoints).toBeNull();
        expect((await call('get', '/maps/m1/markers', dm)).body[0].hitPoints).toBe(30);
    });

    it('ohne Bild: Symbol aus dem Namen, beim Decknamen verrät es den Spielern nichts', async () => {
        creatures[0].imageKey = null;
        const icon = async (token: string) => (await call('get', '/maps/m1/markers', token)).body[0].icon;
        expect(await icon(dm)).toBe('goblin-head');
        expect(await icon(player)).toBeNull();
        markers[0].label = 'Goblin-Boss 2';
        expect(await icon(player)).toBe('goblin-head');
        const started = await call('post', '/combat', dm, { mapId: 'm1', participants: [{ markerId: 'k1', side: 'foe' }], rollFoes: false });
        expect(started.body.combat.participants[0]).toMatchObject({ image: null, icon: 'goblin-head' });
    });

    it('Kampf: Werte aus der Sammlung, Figur hat Vorrang, echter Name nur für den DM', async () => {
        markers.push({ ...markers[0], id: 'k2', hitPoints: 40 });
        const started = await call('post', '/combat', dm, { mapId: 'm1', participants: [{ markerId: 'k1', side: 'foe' }, { markerId: 'k2', side: 'foe' }], rollFoes: false });
        expect(started.status).toBe(201);
        const [first, second] = started.body.combat.participants;
        expect(first).toMatchObject({ name: 'Vermummte Gestalt 1', bonus: 2, hp: { max: 21 }, creature: { id: 'gob', name: 'Goblin-Boss' } });
        expect(second.hp.max).toBe(40);
        combat.phase = 'running';
        expect((await call('get', '/combat', dm)).body.combat.participants[0].budget.speed).toBe(9);
        const seen = await call('get', '/combat', player);
        expect(seen.body.combat.participants[0]).toMatchObject({ name: 'Vermummte Gestalt', creature: null, hp: null, budget: null });
        expect(seen.text).not.toContain('Goblin-Boss');
    });

    it('Kampf: Trefferpunkte auf Wunsch gewürfelt', async () => {
        const started = await call('post', '/combat', dm, { mapId: 'm1', participants: [{ markerId: 'k1', side: 'foe' }], rollHitPoints: true });
        const hp = started.body.combat.participants[0].hp.max;
        expect(hp).toBeGreaterThanOrEqual(6);
        expect(hp).toBeLessThanOrEqual(36);
    });
});

describe('Monster-Pakete', () => {
    const KEY = 'monster-dnd5e';
    const read = (url: string, auth = dm) => request(app).get(`/api/creature-packages${url}`).set('Authorization', auth);

    const PACKAGE_DIR = path.join(__dirname, '../monster-packages');
    const rawPackage = (key: string) => JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, `${key}.json`), 'utf8'));

    it('liefert alle Pakete: SRD, Volo-NPCs, Alltags-NPCs', async () => {
        const list = await read('');
        expect(list.body).toEqual(expect.arrayContaining([
            expect.objectContaining({ key: KEY, creatureCount: 330, license: expect.stringContaining('creativecommons.org/licenses/by/4.0') }),
            expect.objectContaining({ key: 'npc-volo-dnd5e', creatureCount: 23, license: expect.stringContaining('nicht unter CC BY 4.0') }),
            expect.objectContaining({ key: 'npc-alltag-dnd5e', creatureCount: 33 }),
        ]));
        expect(list.body).toHaveLength(fs.readdirSync(PACKAGE_DIR).filter(f => f.endsWith('.json')).length);
        const { body } = await read(`/${KEY}`);
        expect(body.creatures).toHaveLength(330);
        expect(body.creatures[0]).not.toHaveProperty('sections');
    });

    it.each(fs.readdirSync(PACKAGE_DIR).filter(f => f.endsWith('.json')).map(f => f.replace(/\.json$/, '')))('%s: auf Deutsch in Metern, würfelbar, Namen eindeutig', key => {
        const raw = rawPackage(key);
        expect(new Set(raw.creatures.map((c: any) => c.creature.name)).size).toBe(raw.creatures.length);
        for (const { creature } of raw.creatures) {
            expect(creature.speed?.unit ?? 'm', creature.name).toBe('m');
            expect(creatureHitPoints(creature), creature.name).toBeGreaterThan(0);
            expect(creature.abilities, creature.name).toHaveLength(6);
            for (const entry of creature.sections.flatMap((s: any) => s.entries)) {
                if (/angriffswurf: /.test(entry.text)) expect(statTextParts(entry.text).some(p => 'roll' in p && p.roll === 'check'), `${creature.name}: ${entry.name}`).toBe(true);
                expect(entry.text, creature.name).not.toMatch(/\b(feet|ft\.|the|damage|spell)\b|[#@~]\w?\d?/);
            }
        }
    });

    it('NPC-Pakete: kein Name doppelt mit dem SRD, jeder bekommt ein Symbol', () => {
        const srd = new Set(rawPackage(KEY).creatures.map((c: any) => c.creature.name.toLowerCase()));
        for (const key of ['npc-volo-dnd5e', 'npc-alltag-dnd5e']) {
            for (const { creature } of rawPackage(key).creatures) {
                expect(srd.has(creature.name.toLowerCase()), creature.name).toBe(false);
                expect(creatureIcon(creature.name, creature.kind), creature.name).toBeTruthy();
            }
        }
        const volo = rawPackage('npc-volo-dnd5e').creatures;
        expect(volo.every((c: any) => /Volo/.test(c.creature.notes))).toBe(true);
        expect(creatureIcon('Wirt', null)).toBe('beer-stein');
        expect(creatureIcon('Jagdhund', 'Mittelgroßes Tier')).toBe('wolf-head');
    });

    it('Vorschau eines Monsters, 404 für Unbekanntes', async () => {
        const goblin = await read(`/${KEY}/creatures/goblin-warrior`);
        expect(goblin.status).toBe(200);
        expect(goblin.body).toMatchObject({ size: 'small', hitDice: '3d6' });
        expect((await read(`/${KEY}/creatures/gibtsnicht`)).status).toBe(404);
        expect((await read('/gibtsnicht')).status).toBe(404);
    });

    it('übernimmt ausgewählte und überspringt vorhandene (ID oder Name)', async () => {
        const { body } = await read(`/${KEY}`);
        const wolf = body.creatures.find((c: any) => c.key === 'wolf');
        const first = await call('post', '/creatures/import', dm, { packageKey: KEY, creatureKeys: ['wolf', 'ogre'] });
        expect(first.body).toEqual({ created: 2, skipped: 0 });
        expect(creatures.find(c => c.id === `${KEY}--wolf`)).toMatchObject({ name: wolf.name, imageKey: expect.stringMatching(new RegExp(`/creatures/${KEY}--wolf-[0-9a-f]{16}$`)) });
        creatures.find(c => c.id === `${KEY}--wolf`).name = 'Grauer Wolf';
        creatures.push({ id: 'eigen', name: body.creatures.find((c: any) => c.key === 'lich').name.toUpperCase(), alias: null, size: null, data: '{}', imageKey: null, updatedAt: 1 });
        expect((await call('post', '/creatures/import', dm, { packageKey: KEY })).body).toEqual({ created: 326, skipped: 4 } /* Wolf, Oger, Lich, Goblin-Boss (c1) */);
        expect((await call('post', '/creatures/import', dm, { packageKey: KEY })).body).toEqual({ created: 0, skipped: 330 });
        expect((await call('get', `/creatures/${KEY}--ogre`, dm)).body.sections.length).toBeGreaterThan(0);
    }, 60_000 /* legt die Bilder des Pakets ab */);

    it('lehnt Unbekanntes ab', async () => {
        expect((await call('post', '/creatures/import', dm, { packageKey: KEY, creatureKeys: ['gibtsnicht'] })).status).toBe(400);
        expect((await call('post', '/creatures/import', dm, { packageKey: KEY, creatureKeys: [] })).status).toBe(400);
        expect((await call('post', '/creatures/import', dm, { packageKey: 'gibtsnicht' })).status).toBe(404);
        expect(creatures).toHaveLength(1);
        expect(challengeValue('1/4')).toBe(0.25);
        expect(challengeValue('17')).toBe(17);
    });
});
