import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { equipSlotsFor, sanitizeEquipSlots, type GameTemplate } from '@tavern/shared';

const dnd = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8')) as GameTemplate;
const pkg = (key: string) => JSON.parse(fs.readFileSync(path.join(__dirname, `../item-packages/${key}.json`), 'utf8'));

/** Plätze eines Paket-Items mit der D&D-Vorlage (Kategorien als Namen wie nach dem Import). */
function slotsOf(key: string) {
    const p = pkg(key);
    const names = new Map<string, string>(p.categories.map((c: any) => [c.key, c.name]));
    return new Map<string, string[]>(p.items.map((i: any) => [i.key, equipSlotsFor(dnd, undefined, {
        recipeId: `${key}--${i.key}`, categories: i.categories.map((c: string) => ({ id: `id-${c}`, name: names.get(c) ?? c })),
    })]));
}

describe('Zuordnung Kategorie → Platz (D&D 5e)', () => {
    it('Waffen in beide Hände, Munition nirgends', () => {
        const slots = slotsOf('waffen-dnd5e');
        expect(slots.get('longsword')).toEqual(['haupthand', 'nebenhand']);
        expect(slots.get('longsword_1')).toEqual(['haupthand', 'nebenhand']);
        expect(slots.get('arrow_1')).toEqual([]);
        const p = pkg('waffen-dnd5e');
        const ammo = new Set(p.items.filter((i: any) => i.categories.includes('munition')).map((i: any) => i.key));
        for (const [key, s] of slots) expect(s.length > 0, key).toBe(!ammo.has(key));
    });

    it('Rüstungen auf den Rüstungsplatz, Schilde in die Nebenhand', () => {
        const slots = slotsOf('ruestungen-dnd5e');
        expect(slots.get('chain_mail')).toEqual(['ruestung']);
        expect(slots.get('shield')).toEqual(['nebenhand']);
        for (const [key, s] of slots) expect(s.length, key).toBe(1);
    });

    it('magische Gegenstände mit feineren Kategorien', () => {
        const slots = slotsOf('magische-gegenstaende-dnd5e');
        const count = (slot: string) => [...slots.values()].filter(s => s.includes(slot)).length;
        expect({ kopf: count('kopf'), hals: count('hals'), umhang: count('umhang'), guertel: count('guertel'), haende: count('haende'), fuesse: count('fuesse'), ring: count('ring'), haupthand: count('haupthand') })
            .toEqual({ kopf: 12, hals: 15, umhang: 15, guertel: 6, haende: 6, fuesse: 7, ring: 22, haupthand: 34 });
    });

    it('Kampagne ersetzt je Platz den Standard, einzelne Items erlaubt', () => {
        const item = { recipeId: 'r1', categories: [{ id: 'c1', name: 'Schilde' }] };
        expect(equipSlotsFor(dnd, { nebenhand: { categories: [], items: [] } }, item)).toEqual([]);
        expect(equipSlotsFor(dnd, { kopf: { categories: [], items: ['r1'] } }, item)).toEqual(['kopf', 'nebenhand']);
        expect(equipSlotsFor(dnd, undefined, { recipeId: null, categories: item.categories })).toEqual([]);
        expect(sanitizeEquipSlots({ kopf: { categories: ['a', 'a', 3], items: 'x' }, '': {} })).toEqual({ kopf: { categories: ['a'], items: [] } });
        expect(sanitizeEquipSlots({})).toBeUndefined();
    });
});
