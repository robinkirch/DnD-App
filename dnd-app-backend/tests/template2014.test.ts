import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
    computeSheet, defaultCharacterData, itemProficient, spellAccessFor, validateTemplate,
    type CharacterData, type EquippedItem, type GameTemplate,
} from '@tavern/shared';

/** D&D 5e (2014): Klassen nach SRD 5.1, Völker mit Untervölkern, Hintergründe ohne Attributserhöhung. */
const dnd = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/dnd5e-2014.json'), 'utf8')) as GameTemplate;
const weapons = JSON.parse(fs.readFileSync(path.join(__dirname, '../item-packages/waffen-dnd5e.json'), 'utf8')).items as { key: string; name: string; systemValues: any }[];
const entries = (key: string) => dnd.catalogs!.find(c => c.key === key)!.entries;
const character = (values: Record<string, unknown>, rest: Partial<CharacterData> = {}): CharacterData => {
    const data = defaultCharacterData(dnd);
    Object.assign(data.values, { str: 10, ges: 10, kon: 10, int: 10, wei: 10, cha: 10, stufe: 1, tp_basis: 10 }, values);
    return { ...data, ...rest };
};
const weapon = (key: string): EquippedItem => {
    const item = weapons.find(w => w.key === key)!;
    return { id: key, name: item.name, recipeId: key, slot: 'haupthand', data: item.systemValues };
};

describe('D&D 5e (2014)', () => {
    it('ist gültig und rechnet jede Klasse/Unterklasse und jedes Volk ohne Fehler', () => {
        expect(validateTemplate(dnd).filter(i => i.level === 'error')).toEqual([]);
        for (const cls of entries('klasse')) for (const sub of [undefined, ...entries('unterklasse').filter(u => u.parent === cls.key)]) for (const stufe of [1, 3, 20]) {
            expect(computeSheet(dnd, character({ klasse: cls.key, unterklasse: sub?.key ?? '', stufe })).errors, `${cls.key}/${sub?.key}/${stufe}`).toEqual([]);
        }
        for (const sp of entries('spezies')) for (const ab of [undefined, ...entries('abstammung').filter(a => a.parent === sp.key)]) {
            expect(computeSheet(dnd, character({ klasse: 'kaempfer', spezies: sp.key, abstammung: ab?.key ?? '' })).errors, `${sp.key}/${ab?.key}`).toEqual([]);
        }
        expect(dnd.meta.description?.de).toContain('2024');
    });

    it('Unterklasse auf den Stufen von 2014', () => {
        const level = (cls: string) => entries('klasse').find(e => e.key === cls)!.features!.find(f => f.key === 'unterklasse')!.if ?? 'stufe >= 1';
        for (const cls of ['kleriker', 'hexenmeister', 'zauberer']) expect(level(cls)).toBe('stufe >= 1');
        for (const cls of ['druide', 'magier']) expect(level(cls)).toBe('stufe >= 2');
        for (const cls of ['barbar', 'barde', 'kaempfer', 'moench', 'paladin', 'schurke', 'waldlaeufer']) expect(level(cls)).toBe('stufe >= 3');
    });

    it('Attributserhöhung kommt vom Volk, nicht vom Hintergrund', () => {
        const sheet = computeSheet(dnd, character({ klasse: 'kleriker', spezies: 'zwerg', abstammung: 'huegelzwerg', hintergrund: 'akolyth', stufe: 4 }));
        expect(sheet.values.kon.value).toBe(12);
        expect(sheet.values.wei.value).toBe(11);
        expect(sheet.values.bewegung.value).toBe(7.5);
        expect(sheet.values.dunkelsicht.value).toBe(18);
        expect(entries('hintergrund').every(bg => !(bg.modifiers ?? []).some(m => ['str', 'ges', 'kon', 'int', 'wei', 'cha'].includes(m.target)))).toBe(true);
        expect(computeSheet(dnd, character({ klasse: 'kaempfer', spezies: 'mensch', abstammung: 'mensch_standard' })).values.cha.value).toBe(11);
    });

    it('Halbe Zauberwirker erst ab Stufe 2, Magieschmied ab Stufe 1', () => {
        expect(computeSheet(dnd, character({ klasse: 'paladin', stufe: 1 })).values.zauberstufe.value).toBe(0);
        const two = computeSheet(dnd, character({ klasse: 'paladin', stufe: 2 }));
        expect(two.values.zauberstufe.value).toBe(1);
        expect(two.resources.zauber_1.max).toBe(2);
        expect(computeSheet(dnd, character({ klasse: 'waldlaeufer', stufe: 5 })).values.zauberstufe.value).toBe(3);
        expect(computeSheet(dnd, character({ klasse: 'magieschmied', stufe: 1 })).values.zauberstufe.value).toBe(1);
        expect(spellAccessFor(dnd, computeSheet(dnd, character({ klasse: 'magier', spezies: 'elf', abstammung: 'hochelf' })), 'zauber')).toBeTruthy();
    });

    it('Waffenübungen nach SRD 5.1', () => {
        const wizard = computeSheet(dnd, character({ klasse: 'magier' }), [weapon('dagger'), weapon('longsword')]);
        expect(itemProficient(wizard, weapon('dagger'))).toBe(true);
        expect(itemProficient(wizard, weapon('longsword'))).toBe(false);
        const rogue = computeSheet(dnd, character({ klasse: 'schurke' }), [weapon('rapier')]);
        expect(itemProficient(rogue, weapon('rapier'))).toBe(true);
        const elf = computeSheet(dnd, character({ klasse: 'magier', spezies: 'elf', abstammung: 'hochelf' }), [weapon('longsword')]);
        expect(itemProficient(elf, weapon('longsword'))).toBe(true);
    });

    it('Talent statt Attributserhöhung bleibt, ohne Talentarten von 2024', () => {
        const json = JSON.stringify(dnd.advancement);
        expect(json).toContain('"orCatalog":"talente"');
        expect(json).not.toContain('epische');
        expect(entries('talente').every(t => !t.category || !['herkunft', 'epische_gabe'].includes(t.category))).toBe(true);
    });
});

describe('D&D 5e (2014): Unterklassen aus Spielerhandbuch, Xanathar und Tasha', () => {
    const sub = (key: string) => entries('unterklasse').find(e => e.key === key)!;
    const level = (key: string, feature: string) => sub(key).features!.find(f => f.key === feature)!.if ?? 'stufe >= 1';

    it('enthält alle Unterklassen ohne die Fassungen von 2024', () => {
        expect(entries('unterklasse')).toHaveLength(101);
        const count = (cls: string) => entries('unterklasse').filter(e => e.parent === cls).length;
        expect({ kleriker: count('kleriker'), magier: count('magier'), schurke: count('schurke'), kaempfer: count('kaempfer') })
            .toEqual({ kleriker: 12, magier: 11, schurke: 9, kaempfer: 8 });
        const text = JSON.stringify(entries('unterklasse'));
        for (const word of ['Fokuspunkt', 'an die Stufen von 2024', 'Spielerhandbuch (2024)', 'Gesegneten Schläge']) expect(text).not.toContain(word);
        for (const key of ['pfad_weltenbaum', 'kollegium_tanz', 'zirkel_meer']) expect(entries('unterklasse').some(e => e.key === key)).toBe(false);
    });

    it('Stufen von 2014: Kleriker 1/2/8, Magier 2, Zauberer und Hexenmeister 1, Druide 2', () => {
        expect(level('domaene_ordnung', 'stimme_der_autoritaet')).toBe('stufe >= 1');
        expect(level('domaene_ordnung', 'forderung_der_ordnung')).toBe('stufe >= 2');
        expect(level('domaene_ordnung', 'goettlicher_schlag')).toBe('stufe >= 8');
        expect(level('domaene_grab', 'maechtiges_zauberwirken')).toBe('stufe >= 8');
        expect(level('kriegsmagier', 'arkane_ablenkung')).toBe('stufe >= 2');
        expect(level('goettliche_seele', 'goettliche_magie')).toBe('stufe >= 1');
        expect(level('hexklinge', 'fluch_der_hexklinge')).toBe('stufe >= 1');
        expect(level('zirkel_traeume', 'balsam_des_sommerhofs')).toBe('stufe >= 2');
        expect(sub('domaene_schmiede').features!.find(f => f.key === 'schmiedezauber')!.description!.de).toContain('(1)');
        expect(sub('hexklinge').features![0].description!.de).toContain('zur Auswahl');
    });

    it('Übungen, Zugang und Angriffe der Unterklassen wirken', () => {
        const hexblade = computeSheet(dnd, character({ klasse: 'hexenmeister', unterklasse: 'hexklinge' }), [weapon('longsword')]);
        expect(itemProficient(hexblade, weapon('longsword'))).toBe(true);
        const knight = computeSheet(dnd, character({ klasse: 'kaempfer', unterklasse: 'arkaner_ritter', stufe: 3 }));
        expect(knight.chips.zauberzugang.map(c => c.key)).toContain('magier');
        expect(computeSheet(dnd, character({ klasse: 'barde', unterklasse: 'kollegium_tapferkeit', stufe: 6 })).values.angriffe.value).toBe(2);
        const fiend = computeSheet(dnd, character({ klasse: 'hexenmeister', unterklasse: 'unhold' }));
        expect(fiend.chips.zauberzugang.map(c => c.key)).toContain('#feuerball');
        expect(sub('runenritter').features!.find(f => f.key === 'runenritzer')!.choose!.catalog).toBe('runen');
        expect(entries('runen').length).toBeGreaterThan(0);
    });
});

describe('D&D 5e (2014): Talente', () => {
    const feats = entries('talente');
    const human = 'abstammung:mensch_variante:talent';
    const choice = (sheet: ReturnType<typeof computeSheet>, id: string) => sheet.choices.find(c => c.id === id)!;
    const option = (sheet: ReturnType<typeof computeSheet>, id: string, key: string) => choice(sheet, id).options.find(o => o.key === key)!;
    const humanFeat = (feat: string, values: Record<string, unknown> = {}, more: Record<string, string[]> = {}, equipped: EquippedItem[] = []) =>
        computeSheet(dnd, character({ klasse: 'kaempfer', spezies: 'mensch', abstammung: 'mensch_variante', ...values }, { choices: { [human]: [feat], ...more } }), equipped);

    it('enthält Spielerhandbuch 2014, Volkstalente aus Xanathar und Tasha, ohne Stufenvoraussetzung', () => {
        expect(feats).toHaveLength(72);
        expect(feats.filter(f => f.category === 'volk')).toHaveLength(15);
        expect(feats.filter(f => f.description?.de?.includes('Spielerhandbuch 2014'))).toHaveLength(42);
        expect(feats.filter(f => f.description?.de?.includes('Tasha'))).toHaveLength(15);
        for (const f of feats) {
            expect(f.requires ?? '', f.key).not.toMatch(/(^|[^a-z])stufe/);
            expect(f.description?.de, f.key).not.toMatch(/ab Stufe 4|Ork\b|Spezies/);
        }
    });

    it('Variante-Mensch wählt ein Talent auf Stufe 1, Volkstalente nur für das passende Volk', () => {
        const sheet = humanFeat('wachsam');
        expect(sheet.values.ini.value).toBe(5);
        expect(option(sheet, human, 'wunderkind').available).toBe(true);
        expect(option(sheet, human, 'orkische_wut')).toMatchObject({ available: false, reason: 'requires' });
        expect(option(sheet, human, 'ringer')).toMatchObject({ available: false, reason: 'requires' });
        expect(option(humanFeat('wachsam', { str: 13 }), human, 'ringer').available).toBe(true);
        expect(option(sheet, human, 'elementaradept')).toMatchObject({ available: false, reason: 'requires' });
    });

    it('Rüstungsvoraussetzungen über die Rüstungsübungen', () => {
        expect(option(humanFeat('wachsam'), human, 'schwer_geruestet').available).toBe(true);
        const wizard = computeSheet(dnd, character({ klasse: 'magier', spezies: 'mensch', abstammung: 'mensch_variante' }, { choices: { [human]: ['wachsam'] } }));
        expect(option(wizard, human, 'leicht_geruestet').available).toBe(true);
        expect(option(wizard, human, 'mittelschwer_geruestet')).toMatchObject({ available: false, reason: 'requires' });
        expect(option(wizard, human, 'elementaradept').available).toBe(true);
    });

    it('Werte der Talente wirken', () => {
        expect(humanFeat('zaeh', { stufe: 5 }).resources.tp.max).toBe(humanFeat('wachsam', { stufe: 5 }).resources.tp.max + 10);
        expect(humanFeat('flink').values.bewegung.value).toBe(humanFeat('wachsam').values.bewegung.value + 3);
        expect(humanFeat('aufmerksam').values.pw.value).toBe(humanFeat('wachsam').values.pw.value + 5);
        const wizard = (feat: string, more: Record<string, string[]>) =>
            computeSheet(dnd, character({ klasse: 'magier', spezies: 'mensch', abstammung: 'mensch_variante' }, { choices: { [human]: [feat], ...more } }), [weapon('longsword')]);
        expect(itemProficient(wizard('waffenmeister', { [`${human}#0>waffen`]: ['langschwert', 'rapier', 'kurzschwert', 'dreizack'] }), weapon('longsword'))).toBe(true);
        expect(itemProficient(wizard('wachsam', {}), weapon('longsword'))).toBe(false);
        const initiate = wizard('magie_eingeweihter', { [`${human}#0>zauberliste`]: ['kleriker'] });
        expect(spellAccessFor(dnd, initiate, 'zauber')).toBeTruthy();
    });

    it('Kampfstil-Eingeweihter wählt aus den Kampfstilen von 2014', () => {
        const fi = feats.find(f => f.key === 'kampfstil_eingeweihter')!;
        expect(fi.features![0].choose).toMatchObject({ catalog: 'kampfstile' });
        const wizard = computeSheet(dnd, character({ klasse: 'magier', spezies: 'mensch', abstammung: 'mensch_variante' }, { choices: { [human]: ['kampfstil_eingeweihter'] } }));
        const styles = choice(wizard, `${human}#0>kampfstil`);
        expect(styles.options.find(o => o.key === 'verteidigung')?.available).toBe(true);
    });
});
