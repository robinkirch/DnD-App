import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { attacksPerAction, computeSheet, layoutBlocks, defaultCharacterData, turnGroups, turnOfCastingTime, validateTemplate, type CharacterData, type EquippedItem, type GameTemplate } from '@tavern/shared';

/** Bereich „Im Kampf“: Angriffe, Merkmale und Zauber nach Aktion, Bonusaktion und Reaktion. */
const dnd = JSON.parse(readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8')) as GameTemplate;
const spells = dnd.spells!.entries.map(({ key, label, ...data }) => ({ key, label: (label as { de: string }).de, data }));

const character = (values: Record<string, unknown>, extra: Partial<CharacterData> = {}): CharacterData => {
    const data = defaultCharacterData(dnd);
    return { ...data, values: { ...data.values, ...values }, ...extra } as CharacterData;
};
const groupsOf = (data: CharacterData, equipped: EquippedItem[] = [], template = dnd) => {
    const groups = turnGroups(template, computeSheet(template, data, equipped), equipped, spells);
    return Object.fromEntries(groups.map(g => [g.key, g]));
};
const keys = (list: { key: string }[]) => list.map(x => x.key);

describe('Im Kampf (turnGroups)', () => {
    it('Vorlage: gültig, nur bekannte Aktionen, Bereich im Bogen', () => {
        expect(validateTemplate(dnd).filter(i => i.level === 'error' || /turn/i.test(i.message))).toEqual([]);
        expect(layoutBlocks(dnd.layout).filter(({ block: b }) => b.block === 'actions')).toHaveLength(1);
    });

    it('Merkmale erst ab ihrer Stufe, unter der richtigen Aktion', () => {
        const low = groupsOf(character({ klasse: 'barbar', stufe: 1 }));
        expect(keys(low.bonusaktion.features)).toContain('kampfrausch');
        const high = groupsOf(character({ klasse: 'barbar', stufe: 14, unterklasse: 'pfad_berserker' }));
        // steckt im Wert „Angriffe je Aktion“, keine eigene Aktion
        expect(keys(high.aktion.features)).not.toContain('zusaetzlicher_angriff');
        expect(high.reaktion.features).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'vergeltung', source: expect.stringContaining('Berserker') })]));
        expect(keys(high.reaktion.options)).toContain('gelegenheitsangriff');
        expect(keys(high.reaktion.features)).not.toContain('gefahrengespuer');
    });

    it('Angriffe je Aktion nach Klasse und Stufe, Tatendrang gibt eine Aktion dazu', () => {
        const attacks = (klasse: string, stufe: number) => { const data = character({ klasse, stufe }); return attacksPerAction(dnd, computeSheet(dnd, data, []).values); };
        expect([attacks('kaempfer', 4), attacks('kaempfer', 5), attacks('kaempfer', 11), attacks('kaempfer', 20), attacks('magier', 20)]).toEqual([1, 2, 3, 4, 1]);
        const action = Object.values(groupsOf(character({ klasse: 'kaempfer', stufe: 2 }))).flatMap(g => g.features).find(f => f.key === 'tatendrang');
        expect(action?.extraTurn).toEqual(['aktion']);
    });

    it('ausgerüstete Waffen mit Bonus und Schaden, `turn` am Angriff', () => {
        const weapon = (id: string, turn?: string): EquippedItem => ({
            id, name: 'Dolch', slot: 'haupthand', data: { slot: 'haupthand', actions: [{ label: 'Angriff', check: 'angriff', bonus: 'ueb + mod(ges)', damage: '1d4+{mod(ges)}', damageType: 'Stich', ...(turn ? { turn } : {}) }] },
        });
        const groups = groupsOf(character({ ges: 16, stufe: 1 }), [weapon('a'), weapon('b', 'bonusaktion'), weapon('c', 'gibt_es_nicht')]);
        expect(groups.aktion.attacks).toEqual([expect.objectContaining({ itemId: 'a', index: 0, bonus: 5, damage: '1d4+3', damageType: 'Stich' }), expect.objectContaining({ itemId: 'c' })]);
        expect(groups.bonusaktion.attacks.map(a => a.itemId)).toEqual(['b']);
    });

    it('Zauber nach Zeitaufwand; bereit = vorbereitet oder Zaubertrick', () => {
        const list = (prepared: string[]) => Object.fromEntries(['feuerball', 'nebelschritt', 'schild', 'feuerpfeil', 'alarm'].map((s, i) => [`e${i}`, { spell: s, vorbereitet: prepared.includes(s) }]));
        const at = (prepared: string[]) => { const d = character({ klasse: 'magier', stufe: 5 }); d.lists = { ...d.lists, zauber: list(prepared) } as CharacterData['lists']; return groupsOf(d); };
        const some = at(['feuerball']);
        const spellKeys = Object.values(some).flatMap(g => keys(g.spells));
        expect(spellKeys).not.toContain('alarm'); // 1 Minute
        expect(keys(some.bonusaktion.spells)).toEqual(['nebelschritt']);
        expect(keys(some.reaktion.spells)).toEqual(['schild']);
        expect(some.aktion.spells).toEqual([expect.objectContaining({ key: 'feuerpfeil', level: 0, ready: true }), expect.objectContaining({ key: 'feuerball', level: 3, ready: true })]);
        expect(some.reaktion.spells[0].ready).toBe(false);
        // niemand vorbereitet → Klasse bereitet nicht vor, alles bereit
        expect(at([]).reaktion.spells[0].ready).toBe(true);
    });

    it('Zeitaufwand: Name der Aktion am Anfang, längster gewinnt', () => {
        const actions = dnd.combat!.actions!;
        expect(turnOfCastingTime(actions, 'Bonusaktion, unmittelbar nachdem …')).toBe('bonusaktion');
        expect(turnOfCastingTime(actions, '1 Aktion')).toBe('aktion');
        expect(turnOfCastingTime(actions, 'Action or Ritual')).toBe('aktion');
        expect(turnOfCastingTime(actions, '1 Bonus Action')).toBe('bonusaktion');
        expect(turnOfCastingTime(actions, '10 Minuten')).toBeNull();
        expect(turnOfCastingTime(actions, 'Aktionen')).toBeNull();
    });

    it('gewählte Einträge (Talente, Anrufungen) zählen mit', () => {
        const data = character({ klasse: 'hexenmeister', stufe: 5 }, { choices: { 'free:anrufungen': ['pakt_der_klinge'], 'free:talente': ['telekinetiker'] } });
        const groups = groupsOf(data);
        expect(keys(groups.bonusaktion.features)).toEqual(expect.arrayContaining(['pakt_der_klinge', 'gedankenstoss']));
    });

    it('Vorlage ohne combat: Standardaktionen, keine Zauber, kein Absturz', () => {
        const groups = groupsOf(character({ klasse: 'barbar', stufe: 1 }), [], { ...dnd, combat: undefined });
        expect(Object.keys(groups)).toEqual(['aktion', 'bonusaktion', 'reaktion']);
        expect(groups.aktion.options).toEqual([]);
    });
});
