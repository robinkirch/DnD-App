import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
    actionAvailable, affectedTargets, computeSheet, defaultCharacterData, isModified, turnGroups,
    type EquippedItem, type GameTemplate,
} from '@tavern/shared';

// Wirkung ausgerüsteter Items im Bogen: Abhängigkeiten, Hervorheben, Varianten, freie Hand für vielseitige Waffen
const dnd = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8')) as GameTemplate;
const pkg = (key: string) => JSON.parse(fs.readFileSync(path.join(__dirname, `../item-packages/${key}.json`), 'utf8'));
const weapons = pkg('waffen-dnd5e').items as { key: string; name: string; systemValues: any }[];
const armor = pkg('ruestungen-dnd5e').items as { key: string; name: string; systemValues: any }[];
const equip = (list: typeof weapons, key: string, slot: string, id = key): EquippedItem => {
    const item = list.find(i => i.key === key)!;
    return { id, name: item.name, recipeId: key, slot, data: item.systemValues };
};

describe('Abhängigkeiten im Bogen', () => {
    const data = defaultCharacterData(dnd);
    const chain = equip(armor, 'chain_mail', 'ruestung');
    const sheet = computeSheet(dnd, data, [chain]);

    it('merkt sich, was jeder Wert liest', () => {
        expect(sheet.deps.rk).toEqual(expect.arrayContaining(['rk_basis', 'rk_bonus']));
        expect(sheet.deps['fertigkeiten.heimlichkeit']).toContain('ges');
    });

    it('Kettenhemd setzt die RK-Basis, die RK gilt als verändert', () => {
        expect(sheet.values.rk.value).toBe(16);
        expect(sheet.values.rk.parts).toHaveLength(1);
        expect(isModified(sheet, 'rk')).toBe(true);
        expect(isModified(sheet, 'rk_bonus')).toBe(false);
    });

    it('Nachteil auf Heimlichkeit mit Quelle', () => {
        expect(sheet.variants['fertigkeiten.heimlichkeit']).toBe('nachteil');
        expect(sheet.variantSources['fertigkeiten.heimlichkeit']).toEqual([{ value: 'nachteil', source: chain.name }]);
    });

    it('Hervorheben: RK-Basis, RK, Bewegung und Heimlichkeit, aber nicht Stärke', () => {
        const affected = affectedTargets(sheet, chain.name);
        for (const key of ['rk_basis', 'rk', 'bewegung', 'fertigkeiten.heimlichkeit']) expect(affected.has(key)).toBe(true);
        expect(affected.has('str')).toBe(false);
        expect(affected.has('fertigkeiten.akrobatik')).toBe(false);
    });
});

describe('Vielseitige Waffen', () => {
    const longsword = equip(weapons, 'longsword', 'haupthand');
    const shield = equip(armor, 'shield', 'nebenhand');
    const twoHanded = longsword.data.actions.find((a: any) => a.label.de === 'Zweihändig');

    it('zweihändig braucht die freie Nebenhand', () => {
        expect(twoHanded.requiresFree).toEqual(['nebenhand']);
        expect(actionAvailable(dnd, longsword, twoHanded, [longsword])).toBe(true);
        expect(actionAvailable(dnd, longsword, twoHanded, [longsword, shield])).toBe(false);
        // einhändig geht immer
        expect(actionAvailable(dnd, longsword, longsword.data.actions[0], [longsword, shield])).toBe(true);
    });

    it('„Im Kampf“ zeigt mit Schild den zweihändigen Angriff gesperrt', () => {
        const sheet = computeSheet(dnd, defaultCharacterData(dnd), [longsword, shield]);
        const attacks = turnGroups(dnd, sheet, [longsword, shield], []).flatMap(g => g.attacks).filter(a => a.itemId === 'longsword');
        expect(attacks.map(a => [a.label, !!a.blocked])).toEqual([['Einhändig', false], ['Zweihändig', true]]);
    });

    it('echte Zweihänder brauchen keine Angabe (belegen beide Hände)', () => {
        const greatsword = weapons.find(i => i.key === 'greatsword')!;
        expect(greatsword.systemValues.occupies).toEqual(['haupthand', 'nebenhand']);
        expect(greatsword.systemValues.actions.some((a: any) => a.requiresFree)).toBe(false);
    });

    it('alle vielseitigen Waffen (auch magische) tragen die Angabe', () => {
        const versatile = weapons.filter(i => (i.systemValues?.actions ?? []).some((a: any) => a.label.de.startsWith('Einhändig')));
        expect(versatile.length).toBeGreaterThan(20);
        for (const item of versatile) {
            for (const action of item.systemValues.actions.filter((a: any) => a.label.de.startsWith('Zweihändig'))) expect(action.requiresFree, item.key).toEqual(['nebenhand']);
        }
    });
});
