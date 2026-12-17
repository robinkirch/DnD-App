import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
    applyAdvancement, computeSheet, defaultCharacterData, spellAccessFor, spellAllowed,
    type CharacterData, type ComputedSheet, type GameTemplate,
} from '@tavern/shared';

/** Inhalte aus Tashas Kessel der Kuriositäten: Magieschmied, Unterklassen, Runen, Infusionen, Talente. */
const dnd = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8')) as GameTemplate;
const character = (values: Record<string, unknown>, rest: Partial<CharacterData> = {}): CharacterData => {
    const data = defaultCharacterData(dnd);
    Object.assign(data.values, { str: 14, ges: 14, kon: 14, int: 16, wei: 14, cha: 14, stufe: 1, tp_basis: 10 }, values);
    return { ...data, ...rest };
};
const choice = (sheet: ComputedSheet, id: string) => {
    const found = sheet.choices.find(c => c.id === id);
    if (!found) throw new Error(`Auswahl ${id} fehlt: ${sheet.choices.map(c => c.id).join(', ')}`);
    return found;
};
const allowed = (sheet: ComputedSheet, key: string) => {
    const spell = dnd.spells!.entries!.find(s => s.key === key)!;
    return spellAllowed(dnd, 'zauber', spellAccessFor(dnd, sheet, 'zauber'), { key, data: spell as unknown as Record<string, unknown> });
};
const entries = (key: string) => dnd.catalogs!.find(c => c.key === key)!.entries;

describe('Tasha: Magieschmied', () => {
    it('halber Zauberwirker mit Intelligenz, Zauberplätze schon ab Stufe 1, eigene Zauberliste', () => {
        const one = computeSheet(dnd, character({ klasse: 'magieschmied' }));
        expect(one.errors).toEqual([]);
        expect(one.values.zauberstufe.value).toBe(1);
        expect(one.values.zauber_mod.value).toBe(3);
        expect(one.resources.zauber_1.max).toBe(2);
        expect(allowed(one, 'wunden_heilen')).toBe(true);
        expect(allowed(one, 'feuerball')).toBe(false);
        const artillerist = computeSheet(dnd, character({ klasse: 'magieschmied', unterklasse: 'artillerist', stufe: 9 }));
        expect(allowed(artillerist, 'feuerball')).toBe(true);
        expect(artillerist.resources.zauber_3.max).toBe(2);
    });

    it('Infusionen: Anzahl nach Stufe, Voraussetzung, Nachbilden mehrfach', () => {
        const id = 'klasse:magieschmied:gegenstand_infundieren';
        const two = choice(computeSheet(dnd, character({ klasse: 'magieschmied', stufe: 2 })), id);
        expect(two.count).toBe(4);
        expect(two.options.find(o => o.key === 'strahlende_waffe')?.available).toBe(false);
        const ten = computeSheet(dnd, character({ klasse: 'magieschmied', stufe: 10 }, { choices: { [id]: ['gegenstand_nachbilden', 'gegenstand_nachbilden', 'strahlende_waffe'] } }));
        expect(ten.errors).toEqual([]);
        expect(choice(ten, id)).toMatchObject({ count: 8 });
        expect(choice(ten, id).options.find(o => o.key === 'arkane_antriebsruestung')?.available).toBe(false);
    });

    it('Rüstungsmodell Späher rechnet Bewegung und Vorteil auf Heimlichkeit', () => {
        const sheet = computeSheet(dnd, character({ klasse: 'magieschmied', unterklasse: 'ruestungsmeister', stufe: 3 }, { choices: { 'unterklasse:ruestungsmeister:ruestungsmodell': ['spaeher'] } }));
        expect(sheet.values.bewegung.value).toBe(10.5);
        expect(sheet.errors).toEqual([]);
    });
});

describe('Tasha: Unterklassen', () => {
    it('jede Unterklasse rechnet auf Stufe 3, 10 und 20 ohne Fehler', () => {
        for (const e of entries('unterklasse')) for (const stufe of [3, 10, 20]) {
            expect(computeSheet(dnd, character({ klasse: e.parent, unterklasse: e.key, stufe })).errors, `${e.key} ${stufe}`).toEqual([]);
        }
    });

    it('Runenritter: Zahl der Runen, späte Runen ab Stufe 7, Hügelrune gibt Giftresistenz', () => {
        const id = 'unterklasse:runenritter:runenritzer';
        const values = { klasse: 'kaempfer', unterklasse: 'runenritter' };
        const three = choice(computeSheet(dnd, character({ ...values, stufe: 3 })), id);
        expect(three.count).toBe(2);
        expect(three.options.find(o => o.key === 'huegelrune')?.available).toBe(false);
        const seven = computeSheet(dnd, character({ ...values, stufe: 7 }, { choices: { [id]: ['huegelrune', 'wolkenrune'] } }));
        expect(choice(seven, id).count).toBe(3);
        expect(seven.chips.resistenzen.map(c => c.key)).toContain('gift');
    });

    it('Dschinn: Art bestimmt Zauber, Elementare Gabe die Resistenz; Tiefe schwimmt', () => {
        const values = { klasse: 'hexenmeister', unterklasse: 'dschinn_patron', stufe: 6 };
        const efreeti = computeSheet(dnd, character(values, { choices: { 'unterklasse:dschinn_patron:dschinn_art': ['efreeti'], 'unterklasse:dschinn_patron:elementare_gabe': ['feuer'] } }));
        expect(allowed(efreeti, 'feuerball')).toBe(true);
        expect(allowed(efreeti, 'kaeltekegel')).toBe(false);
        expect(efreeti.chips.resistenzen.map(c => c.key)).toEqual(['feuer']);
        expect(computeSheet(dnd, character({ klasse: 'hexenmeister', unterklasse: 'tiefenpatron', stufe: 3 })).movement.map(m => m.mode)).toContain('swim');
    });

    it('Wächter: Übungsbonus auf Initiative ab Stufe 7', () => {
        const ini = (stufe: number) => Number(computeSheet(dnd, character({ klasse: 'paladin', unterklasse: 'eid_waechter', stufe })).values.ini.value);
        expect(ini(6)).toBe(2);
        expect(ini(7)).toBe(5);
    });
});

describe('Tasha: Talente', () => {
    const withFeat = (feat: string, more: Record<string, string[]> = {}, values: Record<string, unknown> = {}) =>
        computeSheet(dnd, character({ klasse: 'kleriker', stufe: 4, ...values }, { choices: { 'free:talente': [feat], ...more } }));

    it('Kampfstil-, Anrufungs- und Metamagie-Talente öffnen die Auswahl auch für fremde Klassen', () => {
        const open = (feat: string, feature: string, option: string) => {
            const sheet = withFeat(feat);
            expect(sheet.errors).toEqual([]);
            const c = sheet.choices.find(x => x.id.endsWith(`>${feature}`));
            expect(c, `${feat}: ${sheet.choices.map(x => x.id).join(', ')}`).toBeTruthy();
            return c!.options.find(o => o.key === option)?.available;
        };
        expect(open('kampfstil_eingeweihter', 'kampfstil', 'verteidigung')).toBe(true);
        expect(open('schauerlicher_adept', 'anrufung', 'schauerlicher_geist')).toBe(true);
        expect(open('schauerlicher_adept', 'anrufung', 'teufelssicht')).toBe(false);
        expect(open('metamagie_adept', 'metamagie', 'subtiler_zauber')).toBe(true);
    });

    it('Zauberzugang: Feenberührt, Schattenberührt, Magieschmied-Eingeweihter', () => {
        const fey = withFeat('feenberuehrt', {}, { klasse: 'kaempfer' });
        expect(allowed(fey, 'nebelschritt')).toBe(true);
        expect(allowed(fey, 'schlaf')).toBe(true);
        expect(allowed(fey, 'magisches_geschoss')).toBe(false);
        expect(allowed(withFeat('schattenberuehrt', {}, { klasse: 'kaempfer' }), 'unsichtbarkeit')).toBe(true);
        const initiate = withFeat('magieschmied_eingeweihter', {}, { klasse: 'kaempfer' });
        expect(allowed(initiate, 'feuerpfeil')).toBe(true);
        expect(allowed(initiate, 'hast')).toBe(false);
    });

    it('Aufstieg auf 4 mit Zermalmer erhöht Stärke', () => {
        const fighter = character({ klasse: 'kleriker', stufe: 3, ep: 2700 });
        const step = dnd.advancement!.findIndex(s => s.type === 'points');
        const result = applyAdvancement(dnd, fighter, 'stufe_ep', { [step]: { feat: 'zermalmer' }, 'choice:adv:stufe_ep:4:talente#0>attributswerterhoehung': { entries: ['str'] } } as any, () => 0.5 as any);
        expect(computeSheet(dnd, result.data).values.str.value).toBe(15);
    });
});
