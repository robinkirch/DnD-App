import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { computeSheet, defaultCharacterData, type GameTemplate } from '@tavern/shared';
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

describe('Import in ein Grimoire', () => {
    const url = '/api/grimoires/g1/item-packages/import';

    it('Liste und Paket sind für angemeldete User lesbar', async () => {
        const list = await request(app).get('/api/item-packages').set('Authorization', tokenFor('player', 'player'));
        expect(list.status).toBe(200);
        expect(list.body.find((p: any) => p.key === 'waffen-dnd5e')).toMatchObject({ itemCount: 38, templateId: 'builtin-dnd5e' });
        const one = await request(app).get('/api/item-packages/waffen-dnd5e').set('Authorization', tokenFor('player', 'player'));
        expect(one.body.items).toHaveLength(38);
        expect((await request(app).get('/api/item-packages/gibtsnicht').set('Authorization', tokenFor('dm'))).status).toBe(404);
    });

    it('nur Grimoire-Editoren dürfen importieren', async () => {
        const res = await request(app).post(url).set('Authorization', tokenFor('player', 'player')).send({ packageKey: 'waffen-dnd5e' });
        expect(res.status).toBe(403);
    });

    it('legt Items mit Systemwerten an, ordnet Kategorien per Namen zu und nutzt die gewählte Seltenheit', async () => {
        const res = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ packageKey: 'waffen-dnd5e', rarityMap: { gewoehnlich: 'r-common' } });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ created: 38, skipped: 0, excluded: 0, categoriesCreated: 4, raritiesCreated: 0, systemValues: 38 });
        const inserts = grimoire.callsMatching(/INSERT INTO Recipes/);
        expect(inserts[0].params[0]).toBe('waffen-dnd5e--club');
        expect(inserts.every(c => c.params[3] === 'r-common')).toBe(true);
        // „Waffen“ gibt es schon (Groß-/Kleinschreibung und Leerzeichen egal)
        expect(grimoire.callsMatching(/INSERT INTO RecipeCategories/).some(c => c.params[1] === 'c-weapons')).toBe(true);
        expect(grimoire.callsMatching(/INSERT INTO Categories/).map(c => c.params[1])).not.toContain('Waffen');
        expect(grimoire.callsMatching(/INSERT INTO RecipeTemplateData/)[0].params[1]).toBe('builtin-dnd5e');
    });

    it('überspringt vorhandene Items und legt fehlende Seltenheit an', async () => {
        existingRecipes = ['ruestungen-dnd5e--shield'];
        const res = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ packageKey: 'ruestungen-dnd5e' });
        expect(res.body).toMatchObject({ created: 12, skipped: 1, raritiesCreated: 1 });
        expect(grimoire.callsMatching(/INSERT INTO Rarities/)[0].params[1]).toBe('Gewöhnlich');
        expect(grimoire.callsMatching(/INSERT INTO Recipes/).map(c => c.params[0])).not.toContain('ruestungen-dnd5e--shield');
    });

    it('hochgeladenes Paket: ungültige Struktur und unbekannter Platz → 400, gültiges wird importiert', async () => {
        const broken = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ package: { format: 'tavern-item-package', formatVersion: 1, meta: { name: 'X' }, items: [] } });
        expect(broken.status).toBe(400);
        const upload = {
            format: 'tavern-item-package', formatVersion: 1, meta: { name: 'Eigene Sachen', templateId: 'builtin-dnd5e' },
            categories: [{ key: 'kram', name: 'Kram' }],
            items: [{ key: 'helm', name: 'Helm', categories: ['kram'], systemValues: { slot: 'kopf' } }],
        };
        const wrongSlot = await request(app).post(url).set('Authorization', tokenFor('dm'))
            .send({ package: { ...upload, items: [{ ...upload.items[0], systemValues: { slot: 'schwanz' } }] } });
        expect(wrongSlot.status).toBe(400);
        expect(wrongSlot.body.error).toMatch(/Helm.*schwanz/);
        const ok = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ package: upload });
        expect(ok.status).toBe(200);
        expect(ok.body).toMatchObject({ created: 1, categoriesCreated: 1, systemValues: 1 });
        expect(grimoire.callsMatching(/INSERT INTO Recipes/)[0].params[0]).toBe('eigene-sachen--helm');
    });

    it('itemKeys: nur gewählte Items, unbekannte Schlüssel oder leere Auswahl → 400', async () => {
        const res = await request(app).post(url).set('Authorization', tokenFor('dm')).send({ packageKey: 'ruestungen-dnd5e', itemKeys: ['shield', 'plate_armor'] });
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ created: 2, skipped: 0, excluded: 11 });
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
