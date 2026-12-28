import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { overweightItems, playerUsesWeight, playerWeightLimit } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

/**
 * Gewichtsmodus (Vorlage D&D 5e: `inventory.mode = 'weight'`, Feld `gewicht`): Tragegewicht aus den Kampagnen-Einstellungen,
 * Items über dem Limit sind beim Lesen temporär, die Kapazität meldet das Gewicht.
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
const { sanitizeInventorySettings } = await import('../src/services/inventory');

const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const DND_JSON = fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8');
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };

let settings: Record<string, unknown>;
let main: FakeDb;
let grimoire: FakeDb;

// Slot 0: Seil 5 kg × 1, Slot 1: Plattenpanzer 29,5 kg × 1, Slot 2: freies Item (ohne Gewicht), Slot 3: Pfeile 0,5 kg × 4
const ITEMS = [
    { id: 'i-rope', recipeId: 'rope', name: 'Seil', slotNumber: 0, quantity: 1 },
    { id: 'i-plate', recipeId: 'plate', name: 'Plattenpanzer', slotNumber: 1, quantity: 1 },
    { id: 'i-free', recipeId: null, name: 'Brief', slotNumber: 2, quantity: 1 },
    { id: 'i-arrows', recipeId: 'arrows', name: 'Pfeile', slotNumber: 3, quantity: 4 },
];
const WEIGHTS: Record<string, number> = { rope: 5, plate: 29.5, arrows: 0.5 };

beforeEach(() => {
    settings = { type: 'limited', defaultSize: 2, weightDefault: 30 };
    main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player'].includes(String(p[1])) ? [CAMPAIGN] : [])],
        [/FROM Templates WHERE id = \?/, [{ id: 'builtin-dnd5e', creatorUsername: null, name: 'D&D 5e', builtin: 1, system: 'D&D 5e', draft: null, createdAt: 1, updatedAt: 1 }]],
        [/SELECT MAX\(version\) AS version FROM TemplateVersions/, [{ version: 1 }]],
        [/SELECT json FROM TemplateVersions WHERE templateId = \? AND version = \?/, [{ json: DND_JSON }]],
    ]);
    grimoire = fakeDb(rules());
    state.main = main;
    state.grimoire = grimoire;
});

function rules(): any {
    return [
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/SELECT username(, bagNames)? FROM Users WHERE id = \?/, (p: unknown[]) => [{ username: String(p[0]).replace(/^u-/, '') }]],
        [/SELECT templateId, templateVersion, templateSettings FROM Campaigns/, [{ templateId: 'builtin-dnd5e', templateVersion: 1, templateSettings: '{}' }]],
        [/SELECT inventorySettings/, () => [{ inventorySettings: JSON.stringify(settings) }]],
        [/SELECT id, recipeId, slotNumber, quantity FROM InventoryItems/, ITEMS],
        [/FROM InventoryItems i\s+LEFT JOIN Recipes/, ITEMS.map(i => ({ ...i, campaignId: 'c1', userId: 'u-player', inventoryName: null, isTemporary: 0, isCurrentBackpack: 0, value: '', description: '' }))],
        [/FROM RecipeTemplateData WHERE templateId = \?/, Object.entries(WEIGHTS).map(([recipeId, gewicht]) => ({ recipeId, data: JSON.stringify({ fields: { gewicht } }) }))],
        [/SELECT slotNumber FROM InventoryItems/, ITEMS.map(i => ({ slotNumber: i.slotNumber }))],
    ];
}

describe('Gewichtsmodus', () => {
    it('Items über dem Tragegewicht sind beim Lesen temporär (Reihenfolge nach Platz, was danach noch passt, bleibt; freie Items wiegen nichts)', async () => {
        const res = await request(app).get('/api/campaigns/c1/inventory').set('Authorization', tokenFor('player'));
        expect(res.status).toBe(200);
        const temporary = Object.fromEntries(res.body.map((i: any) => [i.id, i.isTemporary]));
        // 5 → 34,5 (> 30: Plattenpanzer zu viel) → Brief 0 → Pfeile 2 passen noch (7 kg)
        expect(temporary).toEqual({ 'i-rope': false, 'i-plate': true, 'i-free': false, 'i-arrows': false });
    });

    it('eigener Wert je Spieler überschreibt den Standard; Kapazität meldet Gewicht statt Plätzen', async () => {
        settings = { ...settings, playerWeights: { player: 40 } };
        const res = await request(app).get('/api/campaigns/c1/inventory/players/player/capacity').set('Authorization', tokenFor('dm', 'dm'));
        expect(res.status).toBe(200);
        expect(res.body).toMatchObject({ capacity: null, mode: 'weight', weight: { total: 36.5, limit: 40, unit: 'kg', overweight: 0 } });
    });

    it('getragener Rucksack erhöht das Tragegewicht um `carryWeight`', async () => {
        state.grimoire = grimoire = fakeDb([[/isCurrentBackpack = 1/, [{ metadata: '{"slots": 4, "carryWeight": 7.5}' }]], ...rules()]);
        const res = await request(app).get('/api/campaigns/c1/inventory/players/player/capacity').set('Authorization', tokenFor('player'));
        expect(res.body).toMatchObject({ backpackSlots: 4, backpackWeight: 7.5, weight: { limit: 37.5, overweight: 0 } });
    });

    it('Rucksäcke abgeschaltet: anlegen 403, beim Speichern bleibt nur `false`', async () => {
        settings = { ...settings, backpack: false };
        const res = await request(app).put('/api/campaigns/c1/inventory/players/player/backpack').set('Authorization', tokenFor('player')).send({ itemId: 'i-rope' });
        expect(res.status).toBe(403);
        expect(sanitizeInventorySettings({ backpack: false })).toEqual({ backpack: false });
        expect(sanitizeInventorySettings({ backpack: true })).toEqual({});
    });

    it('kein Tragegewicht, aber Plätze begrenzt: es gelten die Plätze, ein eigener Wert je Spieler bleibt Gewicht', async () => {
        const capacity = async () => (await request(app).get('/api/campaigns/c1/inventory/players/player/capacity').set('Authorization', tokenFor('player'))).body;
        settings = { type: 'limited', defaultSize: 10 };
        const slots = await capacity();
        expect(slots).toMatchObject({ capacity: 10, usedSlots: 4, mode: 'slots' });
        expect(slots.weight).toBeUndefined();
        settings = { ...settings, playerWeights: { player: 40 } };
        expect(await capacity()).toMatchObject({ capacity: null, mode: 'weight', weight: { limit: 40 } });
        settings = { type: 'free' };
        expect(await capacity()).toMatchObject({ capacity: null, mode: 'weight', weight: { limit: null } });
    });

    it('ohne Standard, Spielerwert und Plätze: unbegrenzt', async () => {
        settings = { type: 'limited' };
        const res = await request(app).get('/api/campaigns/c1/inventory').set('Authorization', tokenFor('player'));
        expect(res.body.every((i: any) => i.isTemporary === false)).toBe(true);
    });
});

describe('Gewicht: Hilfsfunktionen', () => {
    it('playerWeightLimit: Spielerwert vor Standard, leer = unbegrenzt', () => {
        expect(playerWeightLimit({ weightDefault: 30, playerWeights: { a: 45 } }, 'a')).toBe(45);
        expect(playerWeightLimit({ weightDefault: 30, playerWeights: { a: 45 } }, 'b')).toBe(30);
        expect(playerWeightLimit({}, 'a')).toBeNull();
    });

    it('playerUsesWeight: Plätze je Spieler reichen aus, Vorlage mit Plätzen nie Gewicht', () => {
        expect(playerUsesWeight('weight', { type: 'limited', playerSizes: { a: 5 } }, 'a')).toBe(false);
        expect(playerUsesWeight('weight', { type: 'limited', playerSizes: { a: 5 } }, 'b')).toBe(true);
        expect(playerUsesWeight('slots', { type: 'limited', weightDefault: 30 }, 'a')).toBe(false);
    });

    it('overweightItems zählt Menge mit und rundet die Summe', () => {
        const { ids, total } = overweightItems([{ id: 'x', slotNumber: 0, quantity: 3 }], () => 0.1, 0.25);
        expect(total).toBe(0.3);
        expect([...ids]).toEqual(['x']);
    });

    it('sanitizeInventorySettings: Gewichte > 0, leer entfällt', () => {
        const s = sanitizeInventorySettings({ weightDefault: '12,5', playerWeights: { a: '20.25', b: '', c: 0 } });
        expect(s.weightDefault).toBeUndefined(); // "12,5" ist keine Zahl (Frontend schickt Zahlen)
        expect(s.playerWeights).toEqual({ a: 20.25 });
        expect(sanitizeInventorySettings({ weightDefault: 75 }).weightDefault).toBe(75);
    });
});
