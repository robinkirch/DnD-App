import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
    computeSheet, defaultCharacterData, itemChargeState, itemRechargeUsed, itemSpellCost, itemSpellLevel, itemSpellsOf, resolveRollSource,
    spellCast, turnGroups, type EquippedItem, type GameTemplate, type ItemSpell, type SpellLike,
} from '@tavern/shared';
import { itemTemplateDataSchema } from '@tavern/shared/schemas';

// Zauber und Ladungen an ausgerüsteten Items (Zauberstab, Stab, Ring …)
const dnd = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8')) as GameTemplate;
const spells: SpellLike[] = (dnd.spells?.entries ?? []).map(({ key, label, ...data }) => ({ key, label: typeof label === 'string' ? label : label.de ?? key, data }));
const fireball = spells.find(s => s.key === 'feuerball')!;

const wand = (spell: Partial<ItemSpell> = {}, chargesUsed = 0): EquippedItem => ({
    id: 'wand-1', name: 'Zauberstab der Feuerbälle', recipeId: 'wand', slot: 'haupthand', chargesUsed,
    data: {
        charges: { max: '7', recharge: [{ event: 'lange_rast', amount: '1d6+1' }] },
        spells: [{ spell: 'feuerball', use: 'charges', cost: 1, upcast: true, dc: 15, ...spell }],
    },
});

describe('Ladungen', () => {
    const sheet = computeSheet(dnd, defaultCharacterData(dnd), [wand({}, 3)]);

    it('Stand aus Höchstzahl und verbrauchten Ladungen', () => {
        expect(itemChargeState(dnd, sheet, wand({}, 3))).toEqual({ current: 4, max: 7 });
        expect(itemChargeState(dnd, sheet, wand({}, 99))).toEqual({ current: 0, max: 7 });
        expect(itemChargeState(dnd, sheet, { data: {} })).toBeNull();
    });

    it('lange Rast würfelt 1W6+1 zurück, nie über die Höchstzahl', () => {
        const six = () => 6;
        const one = () => 1;
        expect(itemRechargeUsed(dnd, sheet, wand({}, 3), 'lange_rast', one)).toBe(1); // 4 + 2 = 6 von 7
        expect(itemRechargeUsed(dnd, sheet, wand({}, 3), 'lange_rast', six)).toBe(0);
        expect(itemRechargeUsed(dnd, sheet, wand({}, 3), 'kurze_rast', six)).toBeNull();
    });

    it('„max“ füllt ganz auf', () => {
        const ring: EquippedItem = { ...wand({}, 5), data: { charges: { max: '3', recharge: [{ event: 'kurze_rast', amount: 'max' }] } } };
        expect(itemRechargeUsed(dnd, sheet, ring, 'kurze_rast', () => 1)).toBe(0);
    });

    it('Schema nimmt Ladungen und Zauber an', () => {
        const parsed = itemTemplateDataSchema.parse(wand().data);
        expect(parsed.spells?.[0].use).toBe('charges');
        expect(parsed.charges?.recharge?.[0].amount).toBe('1d6+1');
    });
});

describe('Kosten und Grad', () => {
    it('Standard: Grad des Zaubers, eine Ladung', () => {
        const spell: ItemSpell = { spell: 'feuerball', use: 'charges' };
        expect(itemSpellLevel(spell, 3)).toBe(3);
        expect(itemSpellCost(spell, 3)).toBe(1);
        // ohne „höherer Grad“ bleibt es beim Grundgrad
        expect(itemSpellLevel(spell, 3, 5)).toBe(3);
        expect(itemSpellCost(spell, 3, 5)).toBe(1);
    });

    it('höherer Grad kostet je Grad eine Ladung mehr', () => {
        const spell: ItemSpell = { spell: 'feuerball', use: 'charges', cost: 1, upcast: true };
        expect(itemSpellLevel(spell, 3, 5)).toBe(5);
        expect(itemSpellCost(spell, 3, 5)).toBe(3);
    });

    it('fester Grad am Item, frei kostet nichts', () => {
        expect(itemSpellLevel({ spell: 'x', use: 'free', level: 2 }, 1)).toBe(2);
        expect(itemSpellCost({ spell: 'x', use: 'free' }, 1)).toBe(0);
    });
});

describe('Zauber des Items im Bogen', () => {
    const item = wand();
    const sheet = computeSheet(dnd, defaultCharacterData(dnd), [item]);

    it('steht unter der Aktion laut Zeitaufwand, auch ohne Zauberliste', () => {
        const groups = turnGroups(dnd, sheet, [item], spells);
        const entry = groups.flatMap(g => g.spells.map(s => ({ group: g.key, ...s }))).find(s => s.item?.itemId === 'wand-1');
        expect(entry?.key).toBe('feuerball');
        expect(entry?.group).toBe(groups[0].key);
        expect(entry?.ready).toBe(true);
        expect(itemSpellsOf(dnd, sheet, [item])[0].charges).toEqual({ current: 7, max: 7 });
    });

    it('ohne Ladungen bleibt er bereit, der Stand steht dabei', () => {
        const empty = wand({}, 7);
        const groups = turnGroups(dnd, computeSheet(dnd, defaultCharacterData(dnd), [empty]), [empty], spells);
        const entry = groups.flatMap(g => g.spells).find(s => s.item);
        expect(entry?.ready).toBe(true);
        expect(entry?.item?.charges?.current).toBe(0);
    });

    it('fester SG des Items, Würfel nach dem Grad', () => {
        expect(spellCast(dnd, sheet, fireball, 3, 'de', item.data.spells![0]).save?.dc).toBe(15);
        const roll = resolveRollSource(dnd, sheet, { type: 'spell', spell: 'feuerball', part: 'effect', level: 4, itemId: 'wand-1' }, [item], 'de', fireball);
        expect(roll.dice).toBe('9d6');
    });

    it('ohne festen SG gelten die Werte des Charakters', () => {
        const own = wand({ dc: null });
        const cast = spellCast(dnd, sheet, fireball, 3, 'de', own.data.spells![0]);
        expect(cast.save?.dc).toBe(spellCast(dnd, sheet, fireball, 3, 'de').save?.dc);
    });

    it('Würfe über ein Item ohne diesen Zauber scheitern', () => {
        expect(() => resolveRollSource(dnd, sheet, { type: 'spell', spell: 'feuerball', part: 'effect', itemId: 'fremd' }, [item], 'de', fireball)).toThrow();
    });
});
