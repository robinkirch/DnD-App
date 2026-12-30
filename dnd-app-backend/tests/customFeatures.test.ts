import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import {
    computeSheet, customFeatureList, customFeatureRolls, defaultCharacterData, resolveRollSource, sanitizeCharacterData, turnGroups, validateTemplate,
    type CharacterData, type EquippedItem, type GameTemplate,
} from '@tavern/shared';

/** Eigene Merkmale/Aktionen des DM am Bogen und Würfe zu „Kann jeder“. */
const load = (name: string) => JSON.parse(readFileSync(path.join(__dirname, `../templates/${name}.json`), 'utf8')) as GameTemplate;
const dnd = load('dnd5e');
const dnd2014 = load('dnd5e-2014');

const character = (template: GameTemplate, extra: Partial<CharacterData> = {}): CharacterData => {
    const data = defaultCharacterData(template);
    return { ...data, values: { ...data.values, klasse: 'kaempfer', stufe: 3, str: 16, ges: 14 }, ...extra } as CharacterData;
};
const groupsOf = (template: GameTemplate, data: CharacterData, equipped: EquippedItem[] = []) =>
    Object.fromEntries(turnGroups(template, computeSheet(template, data, equipped), equipped, []).map(g => [g.key, g]));

const weapon = (id: string, name: string, eigenschaften: string): EquippedItem => ({
    id, name, slot: 'haupthand',
    data: { actions: [{ label: 'Angriff', check: 'angriff', bonus: 'ueb + mod(str)', damage: '1d6+{mod(str)}', damageType: 'Hieb' }], fields: { eigenschaften } },
});

describe('Eigene Merkmale (customFeatures)', () => {
    const custom = [
        { id: 'abwehr', label: 'Schildstoß', description: 'Stößt den Gegner zurück.', turn: 'reaktion', rolls: [{ label: 'Stoß', ref: 'entry:fertigkeiten:athletik' }, { label: 'Schaden', dice: '1d4+{mod(str)}' }] },
        { id: 'ruhig', label: 'Ruhige Hand' },
    ];

    it('nur der DM ändert sie, Spieler behalten den alten Stand', () => {
        const previous = character(dnd);
        const asDm = sanitizeCharacterData(dnd, { ...previous, customFeatures: custom }, previous, { isDm: true });
        expect(asDm.customFeatures?.map(f => f.id)).toEqual(['abwehr', 'ruhig']);
        const asPlayer = sanitizeCharacterData(dnd, { ...asDm, customFeatures: [] }, asDm, { isDm: false });
        expect(asPlayer.customFeatures).toEqual(asDm.customFeatures);
        // DM ohne Feld: bleibt
        const { customFeatures: _drop, ...withoutField } = asDm;
        expect(sanitizeCharacterData(dnd, withoutField, asDm, { isDm: true }).customFeatures).toEqual(asDm.customFeatures);
    });

    it('bereinigt: unbekannte Aktion, kaputter Verweis, leerer Name', () => {
        const previous = character(dnd);
        const data = sanitizeCharacterData(dnd, {
            ...previous,
            customFeatures: [
                { id: 'a', label: 'X', turn: 'gibtsnicht', rolls: [{ ref: 'quatsch' }, { dice: '2d6' }] },
                { id: 'b', label: '   ' },
            ],
        }, previous, { isDm: true });
        expect(data.customFeatures).toEqual([{ id: 'a', label: 'X', rolls: [{ dice: '2d6' }] }]);
    });

    it('steht in der Merkmalsliste und mit Aktion unter „Im Kampf“, Würfe lösen auf', () => {
        const data = sanitizeCharacterData(dnd, { ...character(dnd), customFeatures: custom }, character(dnd), { isDm: true });
        const sheet = computeSheet(dnd, data, []);
        const list = customFeatureList(dnd)!;
        expect(list).toBe('merkmale');
        expect(sheet.chips[list].filter(c => c.custom).map(c => c.label)).toEqual(['Schildstoß', 'Ruhige Hand']);
        const groups = groupsOf(dnd, data);
        expect(groups.reaktion.features.map(f => f.custom)).toContain('abwehr');
        expect(groups.aktion.features.some(f => f.custom)).toBe(false);

        const rolls = customFeatureRolls(dnd, sheet, 'abwehr');
        expect(rolls.map(r => r.label)).toEqual(['Stoß', 'Schaden']);
        expect(rolls[1].text).toBe('1d4+3');
        const check = resolveRollSource(dnd, sheet, { type: 'custom', id: 'abwehr', index: 0 }, []);
        expect(check.check).toBe('w20');
        expect(check.label).toBe('Schildstoß: Stoß');
        expect(resolveRollSource(dnd, sheet, { type: 'custom', id: 'abwehr', index: 1 }, []).dice).toBe('1d4+3');
        expect(() => resolveRollSource(dnd, sheet, { type: 'custom', id: 'abwehr', index: 5 }, [])).toThrow();
    });
});

describe('„Kann jeder“: Würfe und passende Waffen', () => {
    it('Vorlagen gültig, Verweise bekannt', () => {
        for (const t of [dnd, dnd2014]) expect(validateTemplate(t).filter(i => /rolls/.test(i.path))).toEqual([]);
    });

    it('2024: Suchen/Studieren/Beeinflussen mit Fertigkeiten, 2014 nach seinen Regeln', () => {
        const option = (t: GameTemplate, key: string) => groupsOf(t, character(t)).aktion.options.find(o => o.key === key)!;
        expect(option(dnd, 'verstecken').rolls.map(r => r.label)).toEqual(['Heimlichkeit']);
        expect(option(dnd, 'suchen').rolls).toHaveLength(4);
        expect(option(dnd, 'studieren').rolls).toHaveLength(5);
        expect(option(dnd, 'beeinflussen').rolls).toHaveLength(5);
        expect(option(dnd, 'ausweichen').rolls).toEqual([]);
        expect(option(dnd2014, 'suchen').rolls.map(r => r.label)).toEqual(['Wahrnehmung', 'Nachforschungen']);
        expect(option(dnd2014, 'helfen').rolls).toEqual([]);
        expect(option(dnd, 'verstecken').rolls[0].source).toEqual({ type: 'entry', list: 'fertigkeiten', entry: 'heimlichkeit' });
    });

    it('Gelegenheitsangriff: Nahkampfwaffen, zweite leichte Waffe: nur leichte', () => {
        const equipped = [
            weapon('dolch', 'Dolch', 'Finesse, Leicht, Wurfwaffe (Reichweite 6/18 m)'),
            { ...weapon('bogen', 'Kurzbogen', 'Geschosse (Reichweite 24/96 m; Pfeil), Zweihändig'), slot: 'nebenhand' },
            weapon('axt', 'Streitaxt', 'Vielseitig (1W10)'),
        ];
        const groups = groupsOf(dnd, character(dnd), equipped);
        expect(groups.reaktion.options.find(o => o.key === 'gelegenheitsangriff')!.attacks.map(a => a.name)).toEqual(['Dolch', 'Streitaxt']);
        expect(groups.bonusaktion.options.find(o => o.key === 'leichte_waffe')!.attacks.map(a => a.name)).toEqual(['Dolch']);
    });
});
