import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import { advancementPreview, computeSheet, defaultCharacterData, spellAccessFor, spellAllowed, type CharacterData, type ComputedSheet, type GameTemplate } from '@tavern/shared';

/** Inhalte aus Xanathars Ratgeber und den Spielerhandbüchern: Unterklassen, Talente, Kampfstile. */
const dnd = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8')) as GameTemplate;
const character = (values: Record<string, unknown>, choices: Record<string, string[]> = {}): CharacterData => {
    const data = defaultCharacterData(dnd);
    Object.assign(data.values, { str: 14, ges: 14, kon: 14, int: 14, wei: 16, cha: 14, stufe: 4, tp_basis: 30, bewegung: 9 }, values);
    return { ...data, choices };
};
const sheetOf = (values: Record<string, unknown>, choices?: Record<string, string[]>) => {
    const sheet = computeSheet(dnd, character(values, choices));
    expect(sheet.errors).toEqual([]);
    return sheet;
};
const allowed = (sheet: ComputedSheet, key: string) => {
    const spell = dnd.spells!.entries!.find(s => s.key === key)!;
    return spellAllowed(dnd, 'zauber', spellAccessFor(dnd, sheet, 'zauber'), { key, data: spell as unknown as Record<string, unknown> });
};
const entries = (key: string) => dnd.catalogs!.find(c => c.key === key)!.entries;
const skill = (sheet: ComputedSheet, key: string) => Number(sheet.entries.fertigkeiten.find(e => e.key === key)!.value);
const resistances = (sheet: ComputedSheet) => sheet.chips.resistenzen.map(c => c.key);

describe('Unterklassen aus Xanathar und Spielerhandbuch 2014', () => {
    it('104 Unterklassen; die neuen nennen ihre Quelle', () => {
        expect(entries('unterklasse')).toHaveLength(104);
        const text = (key: string) => entries('unterklasse').find(e => e.key === key)!.description!.de;
        expect(text('samurai')).toContain('Xanathar');
        expect(text('domaene_sturm')).toContain('2014');
    });

    it('Arkaner Bogenschütze: zwei Schüsse ab Stufe 3, sechs ab 18', () => {
        const id = 'unterklasse:arkaner_bogenschuetze:arkaner_schuss';
        const count = (stufe: number) => sheetOf({ klasse: 'kaempfer', unterklasse: 'arkaner_bogenschuetze', stufe }).choices.find(c => c.id === id)!.count;
        expect(count(3)).toBe(2);
        expect(count(7)).toBe(3);
        expect(count(18)).toBe(6);
    });

    it('Sturmbote (Meer): Blitzresistenz und Schwimmen ab Stufe 6', () => {
        const choices = { 'unterklasse:pfad_sturmbote:sturmseele': ['meer'] };
        const values = { klasse: 'barbar', unterklasse: 'pfad_sturmbote' };
        expect(resistances(sheetOf({ ...values, stufe: 5 }, choices))).not.toContain('blitz');
        const six = sheetOf({ ...values, stufe: 6 }, choices);
        expect(resistances(six)).toContain('blitz');
        expect(six.values.schwimmen.value).toBe(9);
    });

    it('Zauberzugang: Domäne des Sturms, Göttliche Seele, Arkaner Bogenschütze', () => {
        expect(allowed(sheetOf({ klasse: 'kleriker', unterklasse: 'domaene_sturm', stufe: 5 }), 'blitze_herbeirufen')).toBe(true);
        const soul = sheetOf({ klasse: 'zauberer', unterklasse: 'goettliche_seele', stufe: 3 });
        expect(allowed(soul, 'wunden_heilen')).toBe(true);
        const archer = { klasse: 'kaempfer', unterklasse: 'arkaner_bogenschuetze', stufe: 3 };
        expect(allowed(sheetOf(archer), 'druidenkunst')).toBe(false);
        expect(allowed(sheetOf(archer, { 'unterklasse:arkaner_bogenschuetze:bogenschuetzen_trick': ['druidenkunst'] }), 'druidenkunst')).toBe(true);
    });

    it('Kriegsmagier und Draufgänger addieren ihr Attribut auf die Initiative, Sturmdomäne fliegt ab 17', () => {
        expect(sheetOf({ klasse: 'magier', unterklasse: 'kriegsmagier', stufe: 3 }).values.ini.value).toBe(4);
        expect(sheetOf({ klasse: 'schurke', unterklasse: 'draufgaenger', stufe: 3 }).values.ini.value).toBe(4);
        expect(sheetOf({ klasse: 'kleriker', unterklasse: 'domaene_sturm', stufe: 17 }).values.flug.value).toBe(9);
    });

    it('Kollegium der Schwerter wählt den Kampfstil', () => {
        const sheet = sheetOf({ klasse: 'barde', unterklasse: 'kollegium_schwerter', stufe: 3 });
        expect(sheet.choices.find(c => c.id === 'unterklasse:kollegium_schwerter:schwerter_kampfstil')?.options.map(o => o.key)).toEqual(['duellieren', 'kampf_zwei_waffen']);
    });
});

describe('Talente und Kampfstile', () => {
    const withFeat = (feat: string, sub: Record<string, string[]> = {}, values: Record<string, unknown> = {}) => sheetOf({ klasse: 'kaempfer', ...values },
        { 'free:talente': [feat], ...Object.fromEntries(Object.entries(sub).map(([f, v]) => [`free:talente#0>${f}`, v])) });

    it('jedes Talent rechnet ohne Fehler', () => {
        for (const e of entries('talente')) expect(computeSheet(dnd, character({ klasse: 'magier', stufe: 19 }, { 'free:talente': [e.key] })).errors, e.key).toEqual([]);
    });

    it('Zäh, Flink, Drachenhaut', () => {
        const base = sheetOf({ klasse: 'kaempfer' });
        expect(Number(withFeat('zaeh').resources.tp.max)).toBe(Number(base.resources.tp.max) + 8);
        expect(Number(withFeat('flink').values.bewegung.value)).toBe(Number(base.values.bewegung.value) + 3);
        expect(withFeat('drachenhaut', {}, { spezies: 'drachenbluetiger' }).values.rk.value).toBe(15);
    });

    it('Widerstandsfähig: Attribut und Übung im Rettungswurf; Aufmerksam: Expertise', () => {
        const wis = (s: ComputedSheet) => Number(s.entries.rettungswuerfe.find(e => e.key === 'wei')!.value);
        const base = sheetOf({ klasse: 'kaempfer', wei: 15 });
        expect(wis(withFeat('widerstandsfaehig', { widerstand: ['wei'] }, { wei: 15 }))).toBe(wis(base) + 1 + 2);
        expect(skill(withFeat('aufmerksam', { scharfer_blick: ['wahrnehmung_expertise'] }), 'wahrnehmung')).toBe(3 + 4);
    });

    it('Ritualzauberer darf nur Ritualzauber 1. Grades wählen', () => {
        const sheet = withFeat('ritualzauberer');
        expect(allowed(sheet, 'alarm')).toBe(true);
        expect(allowed(sheet, 'magisches_geschoss')).toBe(false);
    });

    it('Voraussetzungen: Stufe, Attribut, Spezies, Abstammung', () => {
        // Aufstieg 3 → 4: Die Vorschau zeigt, welche Talente offen stehen
        const available = (values: Record<string, unknown>, key: string) =>
            advancementPreview(dnd, character({ klasse: 'kaempfer', stufe: 3, ep: 2700, ...values }), 'stufe_ep').feats[0].options.find(o => o.key === key)?.available;
        expect(available({}, 'scharfschuetze')).toBe(true);
        expect(available({ ges: 10 }, 'scharfschuetze')).toBe(false);
        expect(available({ spezies: 'elf' }, 'elfische_genauigkeit')).toBe(true);
        expect(available({ spezies: 'mensch' }, 'elfische_genauigkeit')).toBe(false);
        expect(available({ spezies: 'elf', abstammung: 'waldelf' }, 'waldelfenmagie')).toBe(true);
        expect(available({ spezies: 'elf', abstammung: 'drow' }, 'waldelfenmagie')).toBe(false);
    });

    it('neue Kampfstile stehen dem Kämpfer und über Kampfstil-Eingeweihter offen', () => {
        const styles = (sheet: ComputedSheet, id: string) => Object.fromEntries(sheet.choices.find(c => c.id === id)!.options.map(o => [o.key, o.available]));
        const fighter = styles(sheetOf({ klasse: 'kaempfer', stufe: 1 }), 'klasse:kaempfer:kampfstil');
        expect(fighter).toMatchObject({ duellieren: true, blindkampf: true, abfangen: true, beschuetzen: true, kampf_mit_wurfwaffen: true, waffenloser_kampf: true, ueberlegene_technik: true });
        expect(styles(sheetOf({ klasse: 'paladin', stufe: 2 }), 'klasse:paladin:kampfstil')).toMatchObject({ duellieren: true, ueberlegene_technik: false });
        expect(styles(withFeat('kampfstil_eingeweihter', {}, { klasse: 'magier' }), 'free:talente#0>kampfstil')).toMatchObject({ duellieren: true, ueberlegene_technik: true });
    });
});
