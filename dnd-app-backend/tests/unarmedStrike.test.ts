import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
    actionBlockers, computeSheet, defaultCharacterData, resolveRollSource, turnGroups, validateTemplate,
    type CharacterData, type EquippedItem, type GameTemplate,
} from '@tavern/shared';

/** Waffenloser Schlag unter „Kann jeder → Angriff“ und gesperrte Angriffe (zweihändig mit belegter Nebenhand). */
const load = (name: string) => JSON.parse(readFileSync(path.join(__dirname, `../templates/${name}.json`), 'utf8')) as GameTemplate;
const dnd = load('dnd5e');
const dnd2014 = load('dnd5e-2014');

const character = (template: GameTemplate, values: Record<string, unknown>, extra: Partial<CharacterData> = {}): CharacterData => {
    const data = defaultCharacterData(template);
    return { ...data, values: { ...data.values, str: 16, ges: 12, ...values }, ...extra } as CharacterData;
};
const strikeOf = (template: GameTemplate, data: CharacterData, equipped: EquippedItem[] = []) =>
    turnGroups(template, computeSheet(template, data, equipped), equipped, []).find(g => g.key === 'aktion')!.options.find(o => o.key === 'angriff')!.strike;
const roll = (template: GameTemplate, data: CharacterData, part: 'attack' | 'damage', equipped: EquippedItem[] = []) =>
    resolveRollSource(template, computeSheet(template, data, equipped), { type: 'option', action: 'aktion', option: 'angriff', part }, 'de');

describe('Waffenloser Schlag', () => {
    it('beide Vorlagen bleiben gültig', () => {
        for (const t of [dnd, dnd2014]) expect(validateTemplate(t).filter(i => i.level === 'error')).toEqual([]);
    });

    it('alle ohne Besonderes: Übung + STR, Schaden 1 + STR', () => {
        for (const t of [dnd, dnd2014]) {
            const data = character(t, { klasse: 'kaempfer', stufe: 1 });
            const strike = strikeOf(t, data)!;
            expect(strike.label).toBe('Waffenloser Schlag');
            expect(strike.bonus).toBe(5);
            expect(strike.damage).toBe('4');
            expect(roll(t, data, 'attack')).toMatchObject({ check: 'angriff', bonus: 5 });
            expect(roll(t, data, 'damage').dice).toBe('4');
        }
    });

    it('Mönch: Kampfkunst-Würfel nach Stufe und bessere von STR/GES', () => {
        const low = character(dnd, { klasse: 'moench', stufe: 1, str: 10, ges: 16 });
        expect(strikeOf(dnd, low)).toMatchObject({ bonus: 5, damage: '1d6+3' });
        expect(strikeOf(dnd, character(dnd, { klasse: 'moench', stufe: 11, str: 10, ges: 16 }))?.damage).toBe('1d10+3');
        expect(strikeOf(dnd2014, character(dnd2014, { klasse: 'moench', stufe: 1, str: 10, ges: 16 }))?.damage).toBe('1d4+3');
        expect(strikeOf(dnd2014, character(dnd2014, { klasse: 'moench', stufe: 17, str: 10, ges: 16 }))?.damage).toBe('1d10+3');
    });

    it('Kneipenschläger: 1W4 + STR', () => {
        for (const t of [dnd, dnd2014]) {
            const data = character(t, { klasse: 'kaempfer', stufe: 4 }, { choices: { 'free:talente': ['kneipenschlaeger'] } });
            expect(strikeOf(t, data)?.damage).toBe('1d4+3');
        }
    });
});

describe('Gesperrte Angriffe', () => {
    const hammer: EquippedItem = {
        id: 'hammer', name: 'Kriegshammer', slot: 'haupthand',
        data: { actions: [
            { label: 'Einhändig', check: 'angriff', bonus: 'ueb + mod(str)', damage: '1d8+{mod(str)}', damageType: 'Wucht' },
            { label: 'Zweihändig', check: 'angriff', bonus: 'ueb + mod(str)', damage: '1d10+{mod(str)}', damageType: 'Wucht', requiresFree: ['nebenhand'] },
        ] },
    };
    const shield: EquippedItem = { id: 'schild', name: 'Schild', slot: 'nebenhand', data: {} };

    it('stehen mit Grund in der Liste statt zu fehlen', () => {
        const data = character(dnd, { klasse: 'kaempfer', stufe: 1 });
        const attacks = turnGroups(dnd, computeSheet(dnd, data, [hammer, shield]), [hammer, shield], []).find(g => g.key === 'aktion')!.attacks;
        expect(attacks.map(a => [a.label, a.blocked?.items ?? null])).toEqual([['Einhändig', null], ['Zweihändig', ['Schild']]]);
        expect(attacks[1].blocked?.slots).toEqual(['Nebenhand']);
        expect(actionBlockers(dnd, hammer, hammer.data.actions![1], [hammer])).toBeNull();
    });
});
