import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
    computeSheet, defaultCharacterData, itemProficient, resolveRollSource, turnGroups,
    type CharacterData, type EquippedItem, type GameTemplate,
} from '@tavern/shared';
import { proficiencyVariants } from '../src/services/characterImport';

// Waffen- und Rüstungsübungen: Listen aus Klasse/Unterklasse/Talent, Bedingung am Item, Angriff und Schild
const dnd = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8')) as GameTemplate;
const pkg = (key: string) => JSON.parse(fs.readFileSync(path.join(__dirname, `../item-packages/${key}.json`), 'utf8'));
const weapons = pkg('waffen-dnd5e').items as { key: string; name: string; systemValues: any }[];
const armor = pkg('ruestungen-dnd5e').items as { key: string; name: string; systemValues: any }[];
const equip = (list: typeof weapons, key: string, slot: string): EquippedItem => {
    const item = list.find(i => i.key === key)!;
    return { id: key, name: item.name, recipeId: key, slot, data: item.systemValues };
};
const character = (values: Record<string, unknown>, extra: Partial<CharacterData> = {}): CharacterData => {
    const data = defaultCharacterData(dnd);
    return { ...data, ...extra, values: { ...data.values, stufe: 1, ...values } as CharacterData['values'] };
};
const attackBonus = (data: CharacterData, item: EquippedItem) => {
    const sheet = computeSheet(dnd, data, [item]);
    return resolveRollSource(dnd, sheet, { type: 'action', itemId: item.id, index: 0, part: 'attack' }, [item]).bonus;
};

describe('Waffenübung', () => {
    const longbow = equip(weapons, 'longbow', 'haupthand');

    it('Pakete tragen die Bedingung und rechnen den Übungsbonus nur mit Übung', () => {
        expect(longbow.data.proficient).toBe('has(waffenuebung, "kriegswaffen") or has(waffenuebung, "langbogen")');
        expect(longbow.data.actions[0].bonus).toMatch(/^ueb \* item\.proficient \+ /);
        const rapier = equip(weapons, 'rapier', 'haupthand');
        expect(rapier.data.proficient).toContain('"kriegswaffen_finesse"');
        // magische Variante nutzt die Grundform
        expect(equip(weapons, 'longbow_1', 'haupthand').data.proficient).toBe(longbow.data.proficient);
        // Munition hat keine Bedingung
        expect(weapons.find(w => w.key === 'arrow_1')!.systemValues.proficient).toBeUndefined();
    });

    it('Kämpfer ist geübt, Magier nicht (Übungsbonus +2 fehlt)', () => {
        const fighter = character({ klasse: 'kaempfer', ges: 14 });
        const wizard = character({ klasse: 'magier', ges: 14 });
        expect(computeSheet(dnd, fighter, [longbow]).chips.waffenuebung.map(c => c.key)).toEqual(expect.arrayContaining(['einfache_waffen', 'kriegswaffen']));
        expect(attackBonus(fighter, longbow)).toBe(4);
        expect(attackBonus(wizard, longbow)).toBe(2);
        expect(itemProficient(computeSheet(dnd, wizard, [longbow]), longbow)).toBe(false);
    });

    it('Schurke: Kriegswaffen mit Finesse ja, ohne nein', () => {
        const rogue = character({ klasse: 'schurke', str: 14, ges: 14 });
        expect(attackBonus(rogue, equip(weapons, 'rapier', 'haupthand'))).toBe(4);
        expect(attackBonus(rogue, equip(weapons, 'longsword', 'haupthand'))).toBe(2);
    });

    it('von Hand gesetzte Übung (einzelne Waffe) zählt, Anzeige ohne Doppel', () => {
        const wizard = character({ klasse: 'magier', ges: 14 }, { lists: { waffenuebung: ['langbogen', 'einfache_waffen'] } });
        expect(attackBonus(wizard, longbow)).toBe(4);
        const chips = computeSheet(dnd, wizard, [longbow]).chips.waffenuebung;
        expect(chips.filter(c => c.key === 'einfache_waffen')).toHaveLength(1);
    });

    it('„Im Kampf“ markiert ungeübte Angriffe', () => {
        const wizard = character({ klasse: 'magier', ges: 14 });
        const sheet = computeSheet(dnd, wizard, [longbow]);
        const attack = turnGroups(dnd, sheet, [longbow], []).flatMap(g => g.attacks)[0];
        expect(attack).toMatchObject({ proficient: false, bonus: 2 });
    });

    it('ohne Liste in der Vorlage gilt das Item als geübt', () => {
        const bare = { ...dnd, lists: (dnd.lists ?? []).filter(l => l.key !== 'waffenuebung') } as GameTemplate;
        const sheet = computeSheet(bare, character({ klasse: 'magier' }), [longbow]);
        expect(itemProficient(sheet, longbow)).toBe(true);
    });
});

describe('Rüstungsübung', () => {
    const shield = equip(armor, 'shield', 'nebenhand');
    const plate = equip(armor, 'plate_armor', 'ruestung');

    it('Schild gibt RK nur mit Übung', () => {
        expect(shield.data.modifiers[0]).toMatchObject({ target: 'rk_bonus', proficiency: 'proficient' });
        const fighter = computeSheet(dnd, character({ klasse: 'kaempfer', ges: 10 }), [shield]);
        const wizard = computeSheet(dnd, character({ klasse: 'magier', ges: 10 }), [shield]);
        expect(fighter.values.rk.value).toBe(12);
        expect(wizard.values.rk.value).toBe(10);
    });

    it('Rüstung ohne Übung: Hinweis, RK bleibt', () => {
        const wizard = computeSheet(dnd, character({ klasse: 'magier', str: 15 }), [plate]);
        expect(itemProficient(wizard, plate)).toBe(false);
        expect(wizard.values.rk.value).toBe(18);
        expect(plate.data.unproficientNote).toMatch(/Nachteil/);
    });

    it('Unterklasse ab Stufe 3 und Talent geben Übung', () => {
        const cleric = (stufe: number) => computeSheet(dnd, character({ klasse: 'kleriker', unterklasse: 'domaene_sturm', stufe }), [plate]);
        expect(itemProficient(cleric(2), plate)).toBe(false);
        expect(itemProficient(cleric(3), plate)).toBe(true);
    });
});

describe('Import aus D&D Beyond', () => {
    it('Schreibweisen von Übungen', () => {
        expect(proficiencyVariants('Longbows')).toContain('Longbow');
        expect(proficiencyVariants('Shields')).toContain('Shield');
        expect(proficiencyVariants('Light')).toContain('Light Armor');
        expect(proficiencyVariants('Martial Weapons that have the Finesse or Light Property')).toEqual(['Martial Weapons with Finesse', 'Martial Weapons with Light']);
    });
});
