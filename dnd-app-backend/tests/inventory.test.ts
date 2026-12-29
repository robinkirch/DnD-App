import { describe, expect, it } from 'vitest';
import {
    assertCanModifyItem, assertGroupInventoryExists, assertSelfOrDm, containerWhere, findSlot, firstFreeSlot,
    getCapacity, getOccupiedSlots, isSlotFree, normalizeInventoryName, sameContainer, toPositiveInt,
} from '../src/services/inventory';
import type { CampaignContext } from '../src/campaignAccess';
import { fakeDb } from './fakeDb';
import { bagsFor, bagSlotLimit, defaultBags, layoutBags, pickBag, freeBagSlot, sanitizeBagList, sanitizePlayerBags, type BagItem } from '@tavern/shared';
import { sanitizeInventorySettings } from '../src/services/inventory';

const ctx = (overrides: Partial<CampaignContext> = {}): CampaignContext => ({
    campaign: { id: 'c1', name: 'K', description: '', creatorUsername: 'dm', image: null, grimoireId: 'g1' },
    campaignId: 'c1',
    grimoireId: 'g1',
    pool: {} as any,
    user: { id: 'u-player', name: 'player', campaign: 'c1' },
    username: 'player',
    isDm: false,
    ...overrides,
});

describe('Hilfsfunktionen', () => {
    it('firstFreeSlot findet Lücken und erkennt volle Container', () => {
        expect(firstFreeSlot([0, 1, 3], 5)).toBe(2);
        expect(firstFreeSlot([0, 1, 2], 3)).toBeUndefined();
        expect(firstFreeSlot([0, 1, 2], Number.POSITIVE_INFINITY)).toBe(3);
        expect(firstFreeSlot([], 0)).toBeUndefined();
    });

    it('normalizeInventoryName: Hauptinventar-Aliase werden null', () => {
        expect(['default', 'none', 'null', '', null, undefined, 'Truhe'].map(normalizeInventoryName))
            .toEqual([null, null, null, null, null, null, 'Truhe']);
    });

    it('Gruppeninventare sind gemeinsam (userId spielt keine Rolle)', () => {
        expect(containerWhere({ kind: 'group', name: 'Truhe' }, 'i')).toEqual({ sql: 'i.inventoryName = ?', params: ['Truhe'] });
        expect(sameContainer({ userId: 'anderer', inventoryName: 'Truhe' }, { kind: 'group', name: 'Truhe' })).toBe(true);
        expect(sameContainer({ userId: 'a', inventoryName: null }, { kind: 'player', userId: 'b' })).toBe(false);
    });

    it('Zahlen werden geprüft', () => {
        expect(toPositiveInt('3', 'x')).toBe(3);
        expect(() => toPositiveInt(0, 'x')).toThrow();
        expect(() => toPositiveInt(1.5, 'x')).toThrow();
    });

    it('Gruppeninventar muss in den Einstellungen existieren', () => {
        expect(() => assertGroupInventoryExists({ additionalInventories: [{ name: 'Truhe' }] }, 'Truhe')).not.toThrow();
        expect(() => assertGroupInventoryExists({ additionalInventories: [{ name: 'Truhe' }] }, 'alice')).toThrow(/Unknown inventory/);
    });
});

const bagItem = (over: Partial<BagItem>): BagItem => ({ id: 'x', bagId: 'general', slot: 0, recipeId: 'r', categoryIds: [], food: false, key: false, weight: 0, ...over });

describe('Beutel', () => {
    it('Standard: Nahrung und Schlüssel zählen pauschal je 1 Platz (wie früher der gemeinsame Platz)', () => {
        const bags = bagsFor({}, 'a');
        const items = [
            bagItem({ id: 'g1', slot: 0 }), bagItem({ id: 'g2', slot: 1 }),
            bagItem({ id: 'f1', bagId: 'food', slot: 0, food: true }), bagItem({ id: 'f2', bagId: 'food', slot: 1, food: true }),
            bagItem({ id: 'k1', bagId: 'keys', slot: 0, key: true }),
        ];
        const layout = layoutBags(bags, items, { total: 5 });
        expect(layout.used).toBe(4);
        expect(layout.over.size).toBe(0);
        expect(layoutBags(bags, items, { total: 3 }).over).toEqual(new Map([['k1', 'total']]));
    });

    it('Gewicht: Standard-Beutel zählen ihr Gewicht', () => {
        expect(defaultBags(true).every(b => b.count === 'yes')).toBe(true);
        const layout = layoutBags(bagsFor({}, 'a', true), [bagItem({ id: 'f', bagId: 'food', food: true, weight: 4 }), bagItem({ id: 'g', weight: 3 })], { total: 5, weight: true });
        expect(layout.over).toEqual(new Map([['f', 'total']]));
    });

    it('Abweichung je Spieler: Nahrung unbegrenzt zählt nicht zur Grenze, eigener Beutel nur für ihn', () => {
        const settings = { playerBags: { a: { rules: { food: { size: null, count: 'no' } }, extra: [{ id: 'kraeuter', name: 'Kräuter', accepts: 'categories', categoryIds: ['k'], size: 3, count: 'no' }] } } };
        const a = bagsFor(settings, 'a');
        expect(a.map(b => [b.id, b.count, !!b.overridden, !!b.own])).toEqual([['general', 'yes', false, false], ['food', 'no', true, false], ['keys', 'flat', false, false], ['kraeuter', 'no', false, true]]);
        expect(bagsFor(settings, 'b').map(b => b.id)).toEqual(['general', 'food', 'keys']);
        const layout = layoutBags(a, [bagItem({ id: 'f', bagId: 'food', food: true }), bagItem({ id: 'g' })], { total: 1 });
        expect(layout.over.size).toBe(0);
    });

    it('nur Passendes: Grimoire-Items außerhalb der Kategorie sind zu viel, freie Items passen überall', () => {
        const bags = sanitizeBagList([{ id: 'pf', accepts: 'categories', categoryIds: ['pfeil'], size: 2 }])!;
        const layout = layoutBags(bags, [
            bagItem({ id: 'seil', bagId: 'pf', categoryIds: ['seil'] }),
            bagItem({ id: 'brief', bagId: 'pf', slot: 1, recipeId: null }),
            bagItem({ id: 'pfeil', bagId: 'pf', slot: 2, categoryIds: ['pfeil'] }),
        ], { total: null });
        expect(layout.over).toEqual(new Map([['seil', 'fit'], ['pfeil', 'bag']]));
    });

    it('Ausgerüstetes zählt nicht: weder Plätze noch Gewicht, nie zu viel, der Beutel bekommt einen Platz mehr', () => {
        const bags = sanitizeBagList([{ id: 'general', accepts: 'all', size: 2 }])!;
        const items = [
            bagItem({ id: 'ruestung', slot: 0, equipped: true }),
            bagItem({ id: 'a', slot: 1 }), bagItem({ id: 'b', slot: 2 }),
        ];
        const layout = layoutBags(bags, items, { total: 2 });
        expect(layout.over.size).toBe(0);
        expect(layout.used).toBe(2);
        expect(layout.bags[0]).toMatchObject({ used: 2, equipped: 1, free: 0 });
        // ohne Ausrüstung ist „b“ zu viel
        expect(layoutBags(bags, items.map(i => ({ ...i, equipped: false })), { total: 2 }).over.has('b')).toBe(true);
        expect(freeBagSlot({ size: 2 }, [0, 1], false, 1)).toBe(2);
        expect(bagSlotLimit({ size: 2 }, 1)).toBe(3);

        const heavy = layoutBags(bagsFor({}, 'a', true), [bagItem({ id: 'platte', weight: 30, equipped: true }), bagItem({ id: 'seil', slot: 1, weight: 5 })], { total: 10, weight: true });
        expect(heavy.over.size).toBe(0);
        expect(heavy.used).toBe(5);
    });

    it('neues Item: passendster Beutel mit Platz, dann der für alles', () => {
        const bags = sanitizeBagList([
            { id: 'general', accepts: 'all' },
            { id: 'food', accepts: 'food', size: 1, count: 'no' },
        ])!;
        const empty = layoutBags(bags, [], { total: 10 });
        expect(pickBag(bags, empty, bagItem({ food: true }))?.id).toBe('food');
        const full = layoutBags(bags, [bagItem({ id: 'f', bagId: 'food', food: true })], { total: 10 });
        expect(pickBag(bags, full, bagItem({ food: true }))?.id).toBe('general');
        expect(pickBag(bags, full, bagItem({ recipeId: null }))?.id).toBe('general');
        expect(freeBagSlot({ size: 3 }, [0, 2])).toBe(1);
        expect(freeBagSlot({ size: 2 }, [0, 1])).toBe(2);
    });

    it('Einstellungen bereinigen: ungültige Beutel fallen weg, Abweichungen gleich dem Standard entfallen', () => {
        expect(sanitizeBagList([{ id: 'bad id!' }, { id: 'a', accepts: 'quatsch', size: -1 }, { id: 'a' }])).toEqual([
            { id: 'a', name: '', accepts: 'all', categoryIds: [], size: null, count: 'yes', flat: 1 },
        ]);
        const base = defaultBags();
        expect(sanitizePlayerBags({ a: { rules: { food: { size: null, count: 'flat', flat: 1 } } } }, base)).toBeUndefined();
        expect(sanitizeInventorySettings({ bags: [], playerBags: { a: { rules: { food: { count: 'flat', flat: 1 } } } } }))
            .toEqual({ playerBags: { a: { rules: { food: { size: null, count: 'flat', flat: 1 } } } } });
    });
});

describe('Wunschplatz', () => {
    it('ohne Platzgrenze höchstens Platz 999 (sonst zeichnet der Browser zu viele Felder)', async () => {
        const container = { kind: 'player', userId: 'u1' } as const;
        expect(await isSlotFree(fakeDb() as any, 'c1', container, 99_999, { type: 'free' })).toBe(false);
        expect(await isSlotFree(fakeDb() as any, 'c1', container, 40, { type: 'free' })).toBe(true);
    });
});

describe('Kapazität', () => {
    it('Modus free: Spielerinventar unbegrenzt', async () => {
        const db = fakeDb();
        expect(await getCapacity(db, 'c1', { kind: 'player', userId: 'u1' }, { type: 'free' })).toBe(Number.POSITIVE_INFINITY);
    });

    it('Modus limited: Grundgröße + Rucksack-Slots', async () => {
        const db = fakeDb([[/isCurrentBackpack = 1/, [{ metadata: '{"slots": 4}' }]]]);
        expect(await getCapacity(db, 'c1', { kind: 'player', userId: 'u1' }, { type: 'limited', defaultSize: 10 })).toBe(14);
    });

    it('Gruppeninventar: Größe aus den Einstellungen', async () => {
        const db = fakeDb();
        const settings = { type: 'limited', defaultSize: 10, additionalInventories: [{ name: 'Truhe', size: 6 }] };
        expect(await getCapacity(db, 'c1', { kind: 'group', name: 'Truhe' }, settings)).toBe(6);
    });

    it('Rucksack (-1) und Geld (-9998) zählen nicht als belegter Slot', async () => {
        const db = fakeDb([[/SELECT slotNumber/, [{ slotNumber: 0 }, { slotNumber: -9998 }, { slotNumber: 2 }]]]);
        expect(await getOccupiedSlots(db, 'c1', { kind: 'player', userId: 'u1' })).toEqual([0, 2]);
    });

    it('findSlot: voller Container → temporärer Slot dahinter', async () => {
        const db = fakeDb([[/SELECT slotNumber/, [{ slotNumber: 0 }, { slotNumber: 1 }]]]);
        const settings = { type: 'limited', defaultSize: 0, additionalInventories: [{ name: 'Truhe', size: 2 }] };
        expect(await findSlot(db, 'c1', { kind: 'group', name: 'Truhe' }, settings)).toEqual({ slot: 2, isTemporary: true });
    });
});

describe('Item-Rechte', () => {
    it('eigene Items und Gruppeninventare darf jedes Mitglied ändern', () => {
        expect(() => assertCanModifyItem(ctx(), { userId: 'u-player', inventoryName: null })).not.toThrow();
        expect(() => assertCanModifyItem(ctx(), { userId: 'u-other', inventoryName: 'Truhe' })).not.toThrow();
    });

    it('fremde Items nur der DM', () => {
        expect(() => assertCanModifyItem(ctx(), { userId: 'u-other', inventoryName: null })).toThrow(/own items/);
        expect(() => assertCanModifyItem(ctx({ isDm: true }), { userId: 'u-other', inventoryName: null })).not.toThrow();
    });

    it('fremdes Inventar ansehen/Rucksack wechseln: nur selbst oder DM', () => {
        expect(() => assertSelfOrDm(ctx(), 'player')).not.toThrow();
        expect(() => assertSelfOrDm(ctx(), 'other')).toThrow();
        expect(() => assertSelfOrDm(ctx({ isDm: true }), 'other')).not.toThrow();
    });
});
