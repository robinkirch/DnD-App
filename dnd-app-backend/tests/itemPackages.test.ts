import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { computeSheet, defaultCharacterData, resolveRollSource, type GameTemplate } from '@tavern/shared';
import { itemPackageSchema } from '@tavern/shared/schemas';
import { fakeDb, type FakeDb } from './fakeDb';

/**
 * Item-Pakete: mitgelieferte Dateien gültig, Systemwerte passen zur Vorlage, Import (neu, überspringen, Kategorien, Seltenheiten).
 * Grimoire g1 gehört "dm"; vorhanden sind die Kategorie „Waffen“ und die Seltenheit „Gewöhnlich“ (r-common).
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

const tokenFor = (username: string, role: 'dm' | 'player' = 'dm') => `Bearer ${signToken({ username, role })}`;
const PACKAGE_DIR = path.join(__dirname, '../item-packages');
const DND_JSON = fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8');
const dnd = JSON.parse(DND_JSON) as GameTemplate;
const load = (file: string) => JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, file), 'utf8'));

let main: FakeDb;
let grimoire: FakeDb;
let existingRecipes: string[];

beforeEach(() => {
    existingRecipes = [];
    main = fakeDb([
        [/SELECT 1 FROM Grimoires WHERE id = \? AND creatorUsername = \?/, (p: unknown[]) => (p[0] === 'g1' && p[1] === 'dm' ? [{ 1: 1 }] : [])],
        [/FROM Templates WHERE id = \?/, (p: unknown[]) => (p[0] === 'builtin-dnd5e'
            ? [{ id: 'builtin-dnd5e', creatorUsername: null, name: 'D&D 5e', builtin: 1, system: 'D&D 5e', draft: null, createdAt: 1, updatedAt: 1 }] : [])],
        [/SELECT MAX\(version\) AS version FROM TemplateVersions/, [{ version: 1 }]],
        [/SELECT json FROM TemplateVersions WHERE templateId = \? AND version = \?/, [{ json: DND_JSON }]],
    ]);
    grimoire = fakeDb([
        [/SELECT id FROM Recipes WHERE id IN/, (p: unknown[]) => (p[0] as string[]).filter(id => existingRecipes.includes(id)).map(id => ({ id }))],
        [/SELECT id, name, `order` FROM Categories/, [{ id: 'c-weapons', name: 'waffen ', order: 3 }]],
        [/SELECT id, `order` FROM Rarities/, [{ id: 'r-common', order: 1 }]],
    ]);
    state.main = main;
    state.grimoire = grimoire;
});

describe('Mitgelieferte Item-Pakete', () => {
    const files = fs.readdirSync(PACKAGE_DIR).filter(f => f.endsWith('.json'));

    it('gibt es für Waffen, Rüstungen, Ausrüstung, Werkzeuge und magische Gegenstände', () => {
        expect(files).toEqual(expect.arrayContaining(['waffen-dnd5e.json', 'ruestungen-dnd5e.json', 'ausruestung-dnd5e.json', 'werkzeuge-dnd5e.json', 'magische-gegenstaende-dnd5e.json']));
    });

    it.each(files.map(f => [f]))('%s ist gültig, Plätze und Prüfungen gibt es in der Vorlage', file => {
        const pkg = load(file);
        expect(itemPackageSchema.safeParse(pkg).success).toBe(true);
        expect(pkg.key).toBe(file.replace(/\.json$/, ''));
        const slots = new Set((dnd.slots ?? []).map(s => s.key));
        const checks = new Set((dnd.checks ?? []).map(c => c.key));
        for (const item of pkg.items) {
            const sv = item.systemValues ?? {};
            for (const slot of [sv.slot, ...(sv.occupies ?? [])].filter(Boolean)) expect(slots.has(slot), `${item.name}: ${slot}`).toBe(true);
            for (const action of sv.actions ?? []) expect(checks.has(action.check)).toBe(true);
        }
    });

    it('Plattenpanzer und Schild ergeben RK 20, schwache Träger werden langsamer, Heimlichkeit mit Nachteil', () => {
        const armor = load('ruestungen-dnd5e.json').items;
        const plate = armor.find((i: any) => i.key === 'plate_armor');
        const shield = armor.find((i: any) => i.key === 'shield');
        const data = defaultCharacterData(dnd);
        data.values.str = 10;
        const sheet = computeSheet(dnd, data, [
            { id: 'a', name: plate.name, slot: 'ruestung', data: plate.systemValues },
            { id: 'b', name: shield.name, slot: 'nebenhand', data: shield.systemValues },
        ]);
        expect(sheet.errors).toEqual([]);
        expect(sheet.values.rk.value).toBe(20);
        expect(sheet.values.bewegung.value).toBe(6);
        expect(sheet.variants['fertigkeiten.heimlichkeit']).toBe('nachteil');
    });
});

describe('Magische Waffen und Rüstungen je Grundform', () => {
    const weapons = load('waffen-dnd5e.json').items as any[];
    const armor = load('ruestungen-dnd5e.json').items as any[];
    const find = (list: any[], key: string) => list.find(i => i.key === key);
    const equip = (...items: any[]) => items.map((i, n) => ({ id: `i${n}`, name: i.name, slot: i.systemValues.slot, data: i.systemValues }));

    it('Langschwert +1 trifft und schadet um 1 besser als das normale Langschwert', () => {
        const data = defaultCharacterData(dnd);
        data.values.str = 16;
        const plain = equip(find(weapons, 'longsword'));
        const magic = equip(find(weapons, 'longsword_1'));
        const bonus = (eq: any[]) => resolveRollSource(dnd, computeSheet(dnd, data, eq), { type: 'action', itemId: 'i0', index: 0 } as any, eq);
        expect((bonus(magic) as any).bonus).toBe((bonus(plain) as any).bonus + 1);
        const dmg = resolveRollSource(dnd, computeSheet(dnd, data, magic), { type: 'action', itemId: 'i0', index: 0, part: 'damage' } as any, magic);
        expect((dmg as any).dice).toBe('1d8+4');
        expect(find(weapons, 'longsword_1')).toMatchObject({ name: 'Langschwert +1', rarity: 'uncommon' });
        expect(find(weapons, 'longsword_1').aliases.split('; ')).toContain('Longsword, +1');
    });

    it('Zusatzschaden ist eingerechnet: immer im Schaden, unter Bedingung als eigener Angriff', () => {
        const data = defaultCharacterData(dnd);
        data.values.str = 14;
        const vicious = equip(find(weapons, 'vicious_longsword'));
        const roll = (eq: any[], index: number) => (resolveRollSource(dnd, computeSheet(dnd, data, eq), { type: 'action', itemId: 'i0', index, part: 'damage' } as any, eq) as any).dice;
        expect(roll(vicious, 0)).toBe('1d8+2+2d6');
        const tongue = find(weapons, 'flame_tongue_longsword');
        expect(tongue.systemValues.actions.map((a: any) => a.label.de)).toEqual(['Einhändig', 'Zweihändig', 'Einhändig, entflammt', 'Zweihändig, entflammt']);
        expect(roll(equip(tongue), 2)).toBe('1d8+2+2d6');
    });

    it('Kettenpanzer der Resistenz (Feuer): RK 16 und Resistenz gegen Feuer', () => {
        const data = defaultCharacterData(dnd);
        data.values.str = 14;
        const sheet = computeSheet(dnd, data, equip(find(armor, 'chain_mail_of_fire_resistance')));
        expect(sheet.errors).toEqual([]);
        expect(sheet.values.rk.value).toBe(16);
        expect(sheet.chips.resistenzen.map(c => c.key)).toContain('feuer');
        const plus = computeSheet(dnd, data, equip(find(armor, 'chain_mail_2')));
        expect(plus.values.rk.value).toBe(18);
    });

    it('jede Waffe mit Angriff rechnet ohne Fehler, generische Einträge gibt es nicht mehr', () => {
        const data = defaultCharacterData(dnd);
        for (const item of [...weapons, ...armor].filter(i => i.systemValues?.slot)) {
            const eq = equip(item);
            const sheet = computeSheet(dnd, data, eq);
            expect(sheet.errors, item.name).toEqual([]);
            (item.systemValues.actions ?? []).forEach((_: unknown, index: number) => {
                expect(() => resolveRollSource(dnd, sheet, { type: 'action', itemId: 'i0', index, part: 'damage' } as any, eq), item.name).not.toThrow();
            });
        }
        const magic = load('magische-gegenstaende-dnd5e.json').items.map((i: any) => i.key);
        for (const key of ['weapon_1', 'armor_1', 'shield_1', 'flame_tongue', 'ammunition_1']) expect(magic).not.toContain(key);
    });
});

describe('Import in ein Grimoire', () => {
    const url = '/api/grimoires/g1/item-packages/import';

    it('Liste und Paket sind für angemeldete User lesbar', async () => {
        const list = await request(app).get('/api/item-packages').set('Authorization', tokenFor('player', 'player'));
        expect(list.status).toBe(200);
        const weapons = load('waffen-dnd5e.json').items.length;
        expect(list.body.find((p: any) => p.key === 'waffen-dnd5e')).toMatchObject({ itemCount: weapons, templateId: 'builtin-dnd5e' });
        const one = await request(app).get('/api/item-packages/waffen-dnd5e').set('Authorization', tokenFor('player', 'player'));
        expect(one.body.items).toHaveLength(weapons);
        expect((await request(app).get('/api/item-packages/gibtsnicht').set('Authorization', tokenFor('dm'))).status).toBe(404);
    });

    it('nur Grimoire-Editoren dürfen importieren', async () => {
        const res = await request(app).post(url).set('Authorization', tokenFor('player', 'player')).send({ packageKey: 'waffen-dnd5e' });
        expect(res.status).toBe(403);
    });

    it('legt Items mit Systemwerten an, ordnet Kategorien per Namen zu und nutzt die gewählte Seltenheit', async () => {
        const res = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ packageKey: 'waffen-dnd5e', rarityMap: { gewoehnlich: 'r-common' } });
        expect(res.status).toBe(200);
        const items = load('waffen-dnd5e.json').items as any[];
        // 4 Waffen-Kategorien + Munition + Magische Waffen neu, Seltenheiten der magischen Waffen neu
        expect(res.body).toEqual({ created: items.length, skipped: 0, excluded: 0, categoriesCreated: 6, raritiesCreated: 4, systemValues: items.filter(i => i.systemValues).length });
        const inserts = grimoire.callsMatching(/INSERT INTO Recipes/);
        expect(inserts[0].params[0]).toBe('waffen-dnd5e--club');
        const common = new Set(items.filter(i => i.rarity === 'gewoehnlich').map(i => `waffen-dnd5e--${i.key}`));
        expect(inserts.filter(c => common.has(c.params[0])).every(c => c.params[3] === 'r-common')).toBe(true);
        // „Waffen“ gibt es schon (Groß-/Kleinschreibung und Leerzeichen egal)
        expect(grimoire.callsMatching(/INSERT INTO RecipeCategories/).some(c => c.params[1] === 'c-weapons')).toBe(true);
        expect(grimoire.callsMatching(/INSERT INTO Categories/).map(c => c.params[1])).not.toContain('Waffen');
        // Systemwerte am Item (für jede Vorlage), ohne Platz
        const values = grimoire.callsMatching(/INSERT INTO RecipeItemData/);
        expect(values).toHaveLength(items.filter(i => i.systemValues).length);
        expect(values.every(c => !('slot' in JSON.parse(String(c.params[1]))))).toBe(true);
    });

    it('überspringt vorhandene Items und legt fehlende Seltenheit an', async () => {
        existingRecipes = ['ruestungen-dnd5e--shield'];
        const res = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ packageKey: 'ruestungen-dnd5e' });
        expect(res.body).toMatchObject({ created: load('ruestungen-dnd5e.json').items.length - 1, skipped: 1, raritiesCreated: 5 });
        expect(grimoire.callsMatching(/INSERT INTO Rarities/)[0].params[1]).toBe('Gewöhnlich');
        expect(grimoire.callsMatching(/INSERT INTO Recipes/).map(c => c.params[0])).not.toContain('ruestungen-dnd5e--shield');
    });

    it('hochgeladenes Paket: ungültige Struktur und kaputte Formel → 400, gültiges wird importiert (Platz egal)', async () => {
        const broken = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ package: { format: 'tavern-item-package', formatVersion: 1, meta: { name: 'X' }, items: [] } });
        expect(broken.status).toBe(400);
        const upload = {
            format: 'tavern-item-package', formatVersion: 1, meta: { name: 'Eigene Sachen', templateId: 'builtin-dnd5e' },
            categories: [{ key: 'kram', name: 'Kram' }],
            items: [{ key: 'helm', name: 'Helm', categories: ['kram'], systemValues: { slot: 'schwanz', modifiers: [{ target: 'rk_bonus', op: 'add', value: '1' }] } }],
        };
        const broken2 = await request(app).post(url).set('Authorization', tokenFor('dm'))
            .send({ package: { ...upload, items: [{ ...upload.items[0], systemValues: { modifiers: [{ target: 'rk_bonus', op: 'add', value: '1 +' }] } }] } });
        expect(broken2.status).toBe(400);
        expect(broken2.body.error).toMatch(/Helm/);
        const ok = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ package: upload });
        expect(ok.status).toBe(200);
        expect(ok.body).toMatchObject({ created: 1, categoriesCreated: 1, systemValues: 1 });
        expect(grimoire.callsMatching(/INSERT INTO Recipes/)[0].params[0]).toBe('eigene-sachen--helm');
    });

    it('itemKeys: nur gewählte Items, unbekannte Schlüssel oder leere Auswahl → 400', async () => {
        const res = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ packageKey: 'ruestungen-dnd5e', itemKeys: ['shield', 'plate_armor'] });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ created: 2, skipped: 0, excluded: load('ruestungen-dnd5e.json').items.length - 2 });
        expect(grimoire.callsMatching(/INSERT INTO Recipes/).map(c => c.params[0]).sort()).toEqual(['ruestungen-dnd5e--plate_armor', 'ruestungen-dnd5e--shield']);
        const unknown = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ packageKey: 'ruestungen-dnd5e', itemKeys: ['gibtsnicht'] });
        expect(unknown.status).toBe(400);
        const empty = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ packageKey: 'ruestungen-dnd5e', itemKeys: [] });
        expect(empty.status).toBe(400);
    });

    it('Kategorien zuordnen: vorhandene wählen, null = neu anlegen, unbekannte ID → 400', async () => {
        const res = await request(app).post(url).set('Authorization', tokenFor('dm'))
            .send({ packageKey: 'ausruestung-dnd5e', categoryMap: { munition: 'c-weapons', ausruestung: null } });
        expect(res.status).toBe(200);
        // „Munition“ → vorhandene Kategorie, „Ausrüstung“ neu, die übrigen (fehlen in der Map) über den Namen bzw. neu
        const links = grimoire.callsMatching(/INSERT INTO RecipeCategories/);
        expect(links.filter(c => c.params[0] === 'ausruestung-dnd5e--arrows').map(c => c.params[1])).toContain('c-weapons');
        expect(grimoire.callsMatching(/INSERT INTO Categories/).map(c => c.params[1])).toContain('Ausrüstung');
        expect(grimoire.callsMatching(/INSERT INTO Categories/).map(c => c.params[1])).not.toContain('Munition');
        const bad = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ packageKey: 'werkzeuge-dnd5e', categoryMap: { werkzeuge: 'gibtsnicht' } });
        expect(bad.status).toBe(400);
    });

    it('nicht vorhandene Seltenheits-ID → 400', async () => {
        const res = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ packageKey: 'werkzeuge-dnd5e', rarityMap: { gewoehnlich: 'gibtsnicht' } });
        expect(res.status).toBe(400);
    });
});
