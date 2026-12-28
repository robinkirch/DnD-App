import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { AMMO_SLOT_BASE, ammoSlotIndex, ammoSlotNumber, ammoSlotsFor, isAmmoRecipe } from '@tavern/shared';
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
const { getCapacity, releaseAmmoOverflow, renamePlayerInventoryKeys, sanitizeInventorySettings } = await import('../src/services/inventory');

const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };

/** Köcher: Kategorie "pfeil", player hat 2 Plätze, other 0. */
const SETTINGS = { type: 'free', ammo: { name: 'Köcher', categoryIds: ['pfeil'], slots: { player: 2 } } };
const item = (over: Record<string, unknown> = {}) => ({
    id: 'i1', campaignId: 'c1', userId: 'u-player', recipeId: 'feuerpfeil', name: 'Feuerpfeil', quantity: 5, value: '',
    isCustom: 0, inventoryName: null, slotNumber: 3, isLocked: 1, isTemporary: 0, isCurrentBackpack: 0, customMetadata: null, ...over,
});

let main: FakeDb;
let grimoire: FakeDb;

/** Grimoire-DB mit dem bewegten Item, den belegten Munitionsplätzen und den Rezept-Kategorien. */
function setup(options: { moving?: Record<string, unknown>; placed?: unknown[]; categories?: Record<string, string[]>; settings?: unknown } = {}) {
    const categories = options.categories ?? { feuerpfeil: ['pfeil'], eispfeil: ['pfeil'], seil: ['gegenstand'] };
    grimoire = fakeDb([
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/SELECT \* FROM InventoryItems WHERE id = \? AND campaignId = \?/, [item(options.moving)]],
        [/SELECT inventorySettings FROM Campaigns/, [{ inventorySettings: JSON.stringify(options.settings ?? SETTINGS) }]],
        [/SELECT categoryId FROM RecipeCategories WHERE recipeId = \?/, (p: unknown[]) => (categories[String(p[0])] ?? []).map(categoryId => ({ categoryId }))],
        [/SELECT id, recipeId, slotNumber, quantity FROM InventoryItems/, options.placed ?? []],
    ]);
    state.grimoire = grimoire;
}

beforeEach(() => {
    main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player', 'other'].includes(String(p[1])) ? [CAMPAIGN] : [])],
        [/^SELECT 1$/, [{ 1: 1 }]],
    ]);
    state.main = main;
    setup();
});

const post = (body: object, user = 'player', role: 'dm' | 'player' = 'player') =>
    request(app).post('/api/campaigns/c1/inventory/items/i1/ammo').set('Authorization', tokenFor(user, role)).send(body);
const updates = () => grimoire.callsMatching(/^UPDATE InventoryItems/).map(c => ({ sql: c.sql, params: c.params }));

describe('Munition: Hilfsfunktionen (@tavern/shared)', () => {
    it('Slot-Nummern -100 … -119, alles andere ist kein Munitionsplatz', () => {
        expect(ammoSlotNumber(0)).toBe(AMMO_SLOT_BASE);
        expect(ammoSlotIndex(-101)).toBe(1);
        expect(ammoSlotIndex(-119)).toBe(19);
        for (const slot of [-120, -9998, -10000, -1, 0, 5]) expect(ammoSlotIndex(slot)).toBeNull();
    });

    it('Plätze je Spieler: ohne Kategorie 0, begrenzt auf 20', () => {
        expect(ammoSlotsFor(SETTINGS.ammo, 'player')).toBe(2);
        expect(ammoSlotsFor(SETTINGS.ammo, 'paladin')).toBe(0);
        expect(ammoSlotsFor({ ...SETTINGS.ammo, slots: { player: 99 } }, 'player')).toBe(20);
        expect(ammoSlotsFor({ ...SETTINGS.ammo, categoryIds: [] }, 'player')).toBe(0);
        expect(isAmmoRecipe({ categoryIds: ['rezept', 'pfeil'] }, SETTINGS.ammo)).toBe(true);
        expect(isAmmoRecipe({ categoryIds: ['gegenstand'] }, SETTINGS.ammo)).toBe(false);
    });

    it('sanitizeInventorySettings: bereinigt Plätze, entfernt Bereich ohne Kategorie', () => {
        expect(sanitizeInventorySettings({ type: 'free', ammo: { name: '  Köcher ', categoryIds: ['pfeil', 'pfeil', 7], slots: { a: 3.7, b: -1, c: 50, d: 'x' } } }))
            .toEqual({ type: 'free', ammo: { name: 'Köcher', categoryIds: ['pfeil'], slots: { a: 3, b: 0, c: 20 } } });
        // Ohne Namen (kommt aus der Vorlage) bleibt das Feld weg; leere Angabe = Standard der Vorlage (Eintrag entfällt)
        expect(sanitizeInventorySettings({ type: 'free', ammo: { categoryIds: ['pfeil'], slots: { a: '', b: null, c: 0 } } }))
            .toEqual({ type: 'free', ammo: { categoryIds: ['pfeil'], slots: { c: 0 } } });
        expect(sanitizeInventorySettings({ type: 'free', ammo: { name: 'Köcher', categoryIds: [], slots: { a: 2 } } })).toEqual({ type: 'free' });
        expect(sanitizeInventorySettings({ type: 'limited', defaultSize: 10 })).toEqual({ type: 'limited', defaultSize: 10 });
    });

    it('ammoSlotsFor: eigene Angabe, sonst Standard der Vorlage, 0 = keine Plätze', () => {
        const ammo = { categoryIds: ['pfeil'], slots: { ranger: 3, paladin: 0 } };
        expect(ammoSlotsFor(ammo, 'ranger', 1)).toBe(3);
        expect(ammoSlotsFor(ammo, 'paladin', 1)).toBe(0);
        expect(ammoSlotsFor(ammo, 'magier', 1)).toBe(1);
        expect(ammoSlotsFor(ammo, 'magier')).toBe(0);
        expect(ammoSlotsFor({ categoryIds: [], slots: {} }, 'magier', 2)).toBe(0);
    });

    it('releaseAmmoOverflow: Munition auf weggefallenen Plätzen zurück ins Inventar', async () => {
        const db = fakeDb([
            [/JOIN Users u/, [
                { id: 'a', userId: 'u1', slotNumber: -100, username: 'ranger' },
                { id: 'b', userId: 'u1', slotNumber: -102, username: 'ranger' },
                { id: 'c', userId: 'u2', slotNumber: -100, username: 'paladin' },
            ]],
            [/SELECT i\.id, i\.bagId/, [{ id: 'x', bagId: 'general', slotNumber: 0, recipeId: null, quantity: 1 }]],
        ]);
        const moved = await releaseAmmoOverflow(db as any, 'c1', { type: 'free', ammo: { name: 'Köcher', categoryIds: ['pfeil'], slots: { ranger: 2 } } });
        expect(moved).toBe(2);
        // In den Beutel für alles auf den ersten freien Platz
        expect(db.callsMatching(/^UPDATE InventoryItems SET bagId/).map(c => c.params)).toEqual([['general', 1, 'b'], ['general', 1, 'c']]);
    });

    it('releaseAmmoOverflow: volles Inventar → zurück als temporäres Item', async () => {
        const db = fakeDb([
            [/JOIN Users u/, [{ id: 'a', userId: 'u1', slotNumber: -100, username: 'ranger' }]],
            [/SELECT i\.id, i\.bagId/, [{ id: 'x', bagId: 'general', slotNumber: 0, quantity: 1 }, { id: 'y', bagId: 'general', slotNumber: 1, quantity: 1 }]],
        ]);
        await releaseAmmoOverflow(db as any, 'c1', { type: 'limited', defaultSize: 2, ammo: { name: 'Köcher', categoryIds: ['pfeil'], slots: {} } });
        // Hinter den letzten Platz; über der Gesamtgrenze → beim Lesen zu viel (temporär)
        expect(db.callsMatching(/^UPDATE InventoryItems SET bagId/)[0].params).toEqual(['general', 2, 'a']);
    });
});

describe('POST /inventory/items/:itemId/ammo', () => {
    it('legt Munition auf den ersten freien Platz', async () => {
        setup({ placed: [{ id: 'x', recipeId: 'eispfeil', slotNumber: -100, quantity: 3 }] });
        const res = await post({});
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ result: 'moved', slot: -101 });
        expect(updates()[0].params).toEqual(['u-player', -101, 'i1']);
    });

    it('stapelt auf den Platz mit derselben Munition', async () => {
        setup({ placed: [{ id: 'x', recipeId: 'feuerpfeil', slotNumber: -101, quantity: 3 }] });
        const res = await post({});
        expect(res.body).toEqual({ result: 'merged' });
        expect(grimoire.callsMatching(/^DELETE FROM InventoryItems/)[0].params).toEqual(['i1']);
        expect(updates()[0].params).toEqual([5, 'x']);
    });

    it('tauscht mit dem Inhalt eines belegten Platzes, wenn das Item aus dem eigenen Inventar kommt', async () => {
        setup({ placed: [{ id: 'x', recipeId: 'eispfeil', slotNumber: -100, quantity: 3 }] });
        const res = await post({ slot: 0 });
        expect(res.body).toEqual({ result: 'swapped', slot: -100 });
        expect(updates().map(u => u.params)).toEqual([[3, null, 'x'], [-100, 'i1']]);
    });

    it('belegter Platz und Item aus einem Gruppeninventar → 409', async () => {
        setup({ moving: { inventoryName: 'Truhe' }, placed: [{ id: 'x', recipeId: 'eispfeil', slotNumber: -100, quantity: 3 }] });
        expect((await post({ slot: 0 })).status).toBe(409);
    });

    it('keine Munition (falsche Kategorie oder freies Item) → 400', async () => {
        setup({ moving: { recipeId: 'seil', name: 'Seil' } });
        expect((await post({})).status).toBe(400);
        setup({ moving: { recipeId: null, name: 'Omas Pfeil', isCustom: 1 } });
        expect((await post({})).status).toBe(400);
    });

    it('Spieler ohne Plätze → 403, Platz außerhalb → 400, alle belegt → 403', async () => {
        expect((await post({}, 'other')).status).toBe(403);
        expect((await post({ slot: 2 })).status).toBe(400);
        setup({ placed: [{ id: 'x', recipeId: 'eispfeil', slotNumber: -100, quantity: 1 }, { id: 'y', recipeId: 'eispfeil', slotNumber: -101, quantity: 1 }] });
        expect((await post({})).status).toBe(403);
        expect(updates()).toHaveLength(0);
    });

    it('fremder Köcher: Spieler 403, DM darf', async () => {
        expect((await post({ username: 'player' }, 'other')).status).toBe(403);
        const asDm = await post({ username: 'player' }, 'dm', 'dm');
        expect(asDm.status).toBe(200);
        expect(updates()[0].params).toEqual(['u-player', -100, 'i1']);
    });

    it('ohne Munitions-Konfiguration → 400', async () => {
        setup({ settings: { type: 'free' } });
        expect((await post({})).status).toBe(400);
    });
});

describe('POST /inventory/items/:itemId/move aus dem Köcher', () => {
    const move = (slot: number) => request(app).post('/api/campaigns/c1/inventory/items/i1/move')
        .set('Authorization', tokenFor('player')).send({ target: { kind: 'player', username: 'player' }, slot });

    it('auf einen freien Slot: wieder normales Inventar', async () => {
        setup({ moving: { slotNumber: -100 } });
        const res = await move(4);
        expect(res.body).toEqual({ result: 'moved', slot: 4, bagId: 'general' });
    });

    it('Tausch mit einem Nicht-Munitions-Item wird verhindert', async () => {
        setup({ moving: { slotNumber: -100 } });
        const rules = grimoire.execute.getMockImplementation()!;
        grimoire.execute.mockImplementation(async (sql: string, params: unknown[] = []) =>
            /SELECT i\.id, i\.bagId/.test(sql)
                ? [[{ id: 'seil1', bagId: 'general', slotNumber: 4, recipeId: 'seil', quantity: 1 }], []]
                : /SELECT \* FROM InventoryItems WHERE id = \?/.test(sql) && params[0] === 'seil1'
                    ? [[item({ id: 'seil1', recipeId: 'seil', name: 'Seil', slotNumber: 4, quantity: 1, bagId: 'general' })], []]
                    : rules(sql, params));
        const res = await move(4);
        expect(res.status).toBe(400);
        expect(updates()).toHaveLength(0);
    });
});

describe('Inventargröße pro Spieler (inventorySettings.playerSizes)', () => {
    const users = () => fakeDb([
        [/SELECT username FROM Users WHERE id = \?/, (p: unknown[]) => [{ username: p[0] === 'u1' ? 'ranger' : 'paladin' }]],
        [/SELECT r.metadata FROM InventoryItems/, []],
    ]);
    const limited = { type: 'limited', defaultSize: 10, playerSizes: { ranger: 25 } };

    it('eigene Größe überschreibt die Standardgröße, sonst Standard', async () => {
        expect(await getCapacity(users() as any, 'c1', { kind: 'player', userId: 'u1' }, limited)).toBe(25);
        expect(await getCapacity(users() as any, 'c1', { kind: 'player', userId: 'u2' }, limited)).toBe(10);
    });

    it('Modus "free": unbegrenzt, ohne Abfrage; ohne playerSizes keine Username-Abfrage', async () => {
        const db = users();
        expect(await getCapacity(db as any, 'c1', { kind: 'player', userId: 'u1' }, { ...limited, type: 'free' })).toBe(Infinity);
        await getCapacity(db as any, 'c1', { kind: 'player', userId: 'u1' }, { type: 'limited', defaultSize: 10 });
        expect(db.callsMatching(/SELECT username FROM Users/)).toHaveLength(0);
    });

    it('sanitizeInventorySettings: nur positive ganze Zahlen, leer entfällt', () => {
        expect(sanitizeInventorySettings({ type: 'limited', defaultSize: 10, playerSizes: { a: '12', b: 0, c: -3, d: 4.9, e: 5000, f: 'x' } }))
            .toEqual({ type: 'limited', defaultSize: 10, playerSizes: { a: 12, d: 4, e: 1000 } });
        expect(sanitizeInventorySettings({ type: 'limited', playerSizes: { a: null } })).toEqual({ type: 'limited' });
    });

    it('Username-Änderung benennt Größe und Munitionsplätze um', async () => {
        const db = fakeDb([[/SELECT inventorySettings FROM Campaigns/, [{ inventorySettings: JSON.stringify({
            type: 'limited', playerSizes: { alt: 20, other: 5 }, ammo: { name: 'Köcher', categoryIds: ['pfeil'], slots: { alt: 2 } },
        }) }]]]);
        await renamePlayerInventoryKeys(db as any, 'c1', 'alt', 'neu');
        const saved = JSON.parse(String(db.callsMatching(/^UPDATE Campaigns SET inventorySettings/)[0].params[0]));
        expect(saved.playerSizes).toEqual({ other: 5, neu: 20 });
        expect(saved.ammo.slots).toEqual({ neu: 2 });
    });
});

describe('POST /inventory/items/:itemId/move zwischen Beuteln', () => {
    const move = (body: object) => request(app).post('/api/campaigns/c1/inventory/items/i1/move')
        .set('Authorization', tokenFor('player')).send({ target: { kind: 'player', username: 'player' }, ...body });
    const withBags = () => grimoire.on(/SELECT i\.id, i\.bagId/, [{ id: 'i1', bagId: 'general', slotNumber: 3, recipeId: 'feuerpfeil', quantity: 5, categoryIds: 'pfeil' }]);

    it('Nahrungsbeutel nimmt keine Pfeile → 400, Beutel für alles schon', async () => {
        withBags();
        const res = await move({ bagId: 'food', slot: 0 });
        expect(res.status).toBe(400);
        expect(res.body.error).toBe('This bag does not take this item.');
        expect(updates()).toHaveLength(0);
        expect((await move({ bagId: 'general', slot: 0 })).body).toEqual({ result: 'moved', slot: 0, bagId: 'general' });
    });

    it('unbekannter Beutel → 400', async () => {
        withBags();
        expect((await move({ bagId: 'gibtsnicht', slot: 0 })).status).toBe(400);
    });

    it('eigener Name eines Beutels: gespeichert je Spieler, fremder Spieler 403', async () => {
        const rename = (bagId: string, name: string | null, user = 'player') => request(app).put(`/api/campaigns/c1/inventory/players/player/bags/${bagId}`)
            .set('Authorization', tokenFor(user)).send({ name });
        expect((await rename('food', 'Proviant')).status).toBe(204);
        expect(grimoire.callsMatching(/UPDATE Users SET bagNames/)[0].params).toEqual(['{"food":"Proviant"}', 'u-player']);
        expect((await rename('gibtsnicht', 'X')).status).toBe(404);
        expect((await rename('food', 'X', 'other')).status).toBe(403);
    });
});
