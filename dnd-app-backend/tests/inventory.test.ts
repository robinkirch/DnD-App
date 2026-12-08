import { describe, expect, it } from 'vitest';
import {
    assertCanModifyItem, assertGroupInventoryExists, assertSelfOrDm, containerWhere, countUsedSlots, findSlot, firstFreeSlot,
    getCapacity, getOccupiedSlots, isSlotFree, normalizeInventoryName, sameContainer, toPositiveInt,
} from '../src/services/inventory';
import type { CampaignContext } from '../src/campaignAccess';
import { fakeDb } from './fakeDb';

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

describe('Essen & Schlüssel (gemeinsamer Slot)', () => {
    it('countUsedSlots zählt einen Beutel-Slot nur einmal', () => {
        // 3 normale Items, 3 Essen auf Slot 4, 2 Schlüssel auf Slot 6
        expect(countUsedSlots([0, 1, 2, 4, 4, 4, 6, 6])).toBe(5);
        expect(countUsedSlots([])).toBe(0);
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
