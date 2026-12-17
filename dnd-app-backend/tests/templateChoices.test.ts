import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
    advancementPreview, applyAdvancement, computeSheet, defaultCharacterData, sanitizeCharacterData, validateTemplate,
    type CharacterData, type EquippedItem, type GameTemplate,
} from '@tavern/shared';
import { gameTemplateSchema } from '@tavern/shared/schemas';

/** Merkmale & Talente: Auswahlen an Merkmalen, Auswahl-Kataloge (Talente, Anrufungen …), Wirkung im Bogen. */
const dnd = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8')) as GameTemplate;
const fixed = (...values: number[]) => { let i = 0; return () => values[i++ % values.length]; };

const character = (values: Record<string, unknown>, extra: Partial<CharacterData> = {}): CharacterData => {
    const data = defaultCharacterData(dnd);
    Object.assign(data.values, { str: 10, ges: 14, kon: 12, int: 10, wei: 12, cha: 10, stufe: 1, tp_basis: 10 }, values);
    return { ...data, ...extra };
};
const choice = (sheet: ReturnType<typeof computeSheet>, id: string) => sheet.choices.find(c => c.id === id)!;
const skill = (sheet: ReturnType<typeof computeSheet>, key: string) => sheet.entries.fertigkeiten.find(e => e.key === key)!;

describe('Merkmale & Talente (D&D 5e)', () => {
    it('Vorlage ist gültig und enthält die Auswahl-Kataloge aus dem SRD', () => {
        expect(gameTemplateSchema.safeParse(dnd).success).toBe(true);
        expect(validateTemplate(dnd).filter(e => e.level === 'error')).toEqual([]);
        const pools = Object.fromEntries((dnd.catalogs ?? []).filter(c => c.pool).map(c => [c.key, c.entries.length]));
        expect(pools).toMatchObject({ talente: 95, infusionen: 16, runen: 6, anrufungen: 28, metamagie: 10, waffenmeisterschaften: 38 });
        // Jeder Eintrag hat eine Beschreibung (kein „leerer Tag“)
        for (const c of (dnd.catalogs ?? []).filter(c => c.pool)) for (const e of c.entries) expect(e.description?.de, `${c.key}.${e.key}`).toBeTruthy();
    });

    it('Hintergrund vergibt sein Herkunftstalent: Wachsam rechnet den Übungsbonus auf die Initiative', () => {
        const plain = computeSheet(dnd, character({ klasse: 'kaempfer' }));
        const sheet = computeSheet(dnd, character({ klasse: 'kaempfer', hintergrund: 'krimineller' }));
        expect(sheet.values.ini.value).toBe(Number(plain.values.ini.value) + 2);
        const chip = sheet.chips.merkmale.find(c => c.key === 'wachsam')!;
        expect(chip).toMatchObject({ effect: 'partial' });
        expect(chip.description).toBeTruthy();
        const pick = sheet.picks.find(p => p.key === 'wachsam')!;
        expect(pick).toMatchObject({ granted: true, catalog: 'talente' });
        expect(pick.features.map(f => f.effect)).toEqual(['auto', 'manual']);
        expect(pick.features[0].description).toContain('Initiative');
    });

    it('Mensch „Vielseitig“: Herkunftstalent wählen, darin drei Fertigkeiten (verschachtelt)', () => {
        const id = 'spezies:mensch:vielseitig';
        let sheet = computeSheet(dnd, character({ klasse: 'kaempfer', spezies: 'mensch' }));
        const site = choice(sheet, id);
        expect(site).toMatchObject({ active: true, count: 1, missing: 1 });
        // nur Herkunftstalente
        expect(site.options.map(o => o.key)).toContain('geschickt');
        expect(site.options.map(o => o.key)).not.toContain('ringer');
        sheet = computeSheet(dnd, character({ klasse: 'kaempfer', spezies: 'mensch' }, { choices: { [id]: ['geschickt'], [`${id}#0>uebungen`]: ['heimlichkeit', 'religion', 'athletik'] } }));
        const nested = choice(sheet, `${id}#0>uebungen`);
        expect(nested).toMatchObject({ depth: 1, missing: 0 });
        expect(skill(sheet, 'heimlichkeit').fields.uebung).toBe(1);
        expect(skill(sheet, 'religion').fields.uebung).toBe(1);
        expect(sheet.pendingChoices).toBeGreaterThan(0); // Kampfstil/Waffenmeisterschaft/Fertigkeit des Menschen noch offen
    });

    it('Voraussetzungen und Mehrfachwahl: Ringer erst ab Stufe 4 mit Str/Ges 13, nicht wiederholbar', () => {
        const free = 'free:talente';
        const low = computeSheet(dnd, character({ klasse: 'kaempfer', stufe: 4, str: 12, ges: 12 }, { choices: { [free]: [] } }));
        const ok = computeSheet(dnd, character({ klasse: 'kaempfer', stufe: 4, str: 14 }, { choices: { [free]: ['ringer'] } }));
        const humanId = 'spezies:mensch:vielseitig';
        // Ringer ist kein Herkunftstalent → in der Auswahl des Menschen gar nicht enthalten; Herkunftstalent „Wachsam“ schon vergeben
        const taken = computeSheet(dnd, character({ klasse: 'kaempfer', spezies: 'mensch', hintergrund: 'krimineller' }));
        expect(choice(taken, humanId).options.find(o => o.key === 'wachsam')).toMatchObject({ available: false, reason: 'taken' });
        expect(choice(taken, humanId).options.find(o => o.key === 'geschickt')).toMatchObject({ available: true });
        // Ringer gewählt: +1 auf Str oder Ges als Unterauswahl
        expect(ok.picks.find(p => p.key === 'ringer')).toBeTruthy();
        const sub = choice(ok, `${free}#0>attributswerterhoehung`);
        expect(sub.options.map(o => o.key)).toEqual(['str', 'ges']);
        expect(low.picks).toHaveLength(0);
    });

    it('Kampfstil Verteidigung zählt nur mit Rüstung, Bogenschießen erhöht den Fernkampfbonus', () => {
        const id = 'klasse:kaempfer:kampfstil';
        const armor: EquippedItem[] = [{ id: 'a', name: 'Kettenhemd', slot: 'ruestung', data: { slot: 'ruestung' } }];
        const defense = character({ klasse: 'kaempfer' }, { choices: { [id]: ['verteidigung'] } });
        const without = computeSheet(dnd, defense);
        const withArmor = computeSheet(dnd, defense, armor);
        expect(Number(withArmor.values.rk.value) - Number(without.values.rk.value)).toBe(1);
        const archery = computeSheet(dnd, character({ klasse: 'kaempfer' }, { choices: { [id]: ['bogenschiessen'] } }));
        expect(archery.values.fernkampf_bonus.value).toBe(2);
        // Paladin-Option nur für Paladine
        expect(choice(without, id).options.find(o => o.key === 'gesegneter_krieger')).toMatchObject({ available: false, reason: 'requires' });
    });

    it('Expertise, Thaumaturg, Wilder Instinkt und Drachen-Resistenz wirken im Bogen', () => {
        const rogue = computeSheet(dnd, character({ klasse: 'schurke', stufe: 6 }, { choices: { 'klasse:schurke:expertise': ['heimlichkeit', 'taeuschen', 'akrobatik', 'wahrnehmung'] } }));
        expect(choice(rogue, 'klasse:schurke:expertise')).toMatchObject({ count: 4, missing: 0 });
        expect(skill(rogue, 'heimlichkeit').fields.uebung).toBe(2);
        const base = computeSheet(dnd, character({ klasse: 'kleriker', wei: 16 }));
        const thaum = computeSheet(dnd, character({ klasse: 'kleriker', wei: 16 }, { choices: { 'klasse:kleriker:goettliche_ordnung': ['thaumaturg'] } }));
        expect(Number(skill(thaum, 'religion').value) - Number(skill(base, 'religion').value)).toBe(3);
        const barbarian = computeSheet(dnd, character({ klasse: 'barbar', stufe: 7 }));
        expect(barbarian.variants.ini).toBe('vorteil');
        const sorcerer = computeSheet(dnd, character({ klasse: 'zauberer', unterklasse: 'drachenblut', stufe: 6 }, { choices: { 'unterklasse:drachenblut:elementare_affinitaet': ['feuer'] } }));
        expect(sorcerer.chips.resistenzen.map(c => c.key)).toContain('feuer');
        expect(choice(sorcerer, 'klasse:zauberer:metamagie')).toMatchObject({ count: 2 });
    });

    it('Anrufungen: Voraussetzung Pakt und Stufe, Gabe der Tiefe schaltet Schwimmen frei', () => {
        const id = 'klasse:hexenmeister:schauerliche_anrufungen';
        const lvl5 = computeSheet(dnd, character({ klasse: 'hexenmeister', stufe: 5 }, { choices: { [id]: ['gabe_der_tiefe'] } }));
        expect(choice(lvl5, id).count).toBe(5);
        expect(choice(lvl5, id).options.find(o => o.key === 'durstige_klinge')).toMatchObject({ available: false, reason: 'requires' });
        expect(lvl5.movement.map(m => m.mode)).toContain('swim');
        const blade = computeSheet(dnd, character({ klasse: 'hexenmeister', stufe: 5 }, { choices: { [id]: ['pakt_der_klinge'] } }));
        expect(choice(blade, id).options.find(o => o.key === 'durstige_klinge')).toMatchObject({ available: true });
    });

    it('Aufstieg: neu fällige Auswahl ist Pflicht, ältere offene nicht', () => {
        // Paladin 1 → 2: Kampfstil wird fällig
        const paladin = character({ klasse: 'paladin', stufe: 1, ep: 300 });
        const preview = advancementPreview(dnd, paladin, 'stufe_ep');
        const style = preview.choices.find(c => c.id === 'klasse:paladin:kampfstil')!;
        expect(style.required).toBe(1);
        expect(style.options.find(o => o.key === 'gesegneter_krieger')?.available).toBe(true);
        expect(preview.choices.find(c => c.id === 'klasse:paladin:waffenmeisterschaft')?.required).toBe(0); // schon ab Stufe 1 offen
        expect(() => applyAdvancement(dnd, paladin, 'stufe_ep', {}, fixed(4))).toThrow(/Missing choice/);
        const result = applyAdvancement(dnd, paladin, 'stufe_ep', { 'choice:klasse:paladin:kampfstil': { entries: ['gesegneter_krieger'] } } as any, fixed(4));
        expect(result.data.choices?.['klasse:paladin:kampfstil']).toEqual(['gesegneter_krieger']);
        // Ungültige Option wird abgelehnt
        expect(() => applyAdvancement(dnd, paladin, 'stufe_ep', { 'choice:klasse:paladin:kampfstil': { entries: ['ringer'] } } as any, fixed(4))).toThrow();
    });

    it('Aufstieg: Talent statt Attributspunkte – Voraussetzung auf der neuen Stufe, Unterauswahl des Talents', () => {
        const fighter = character({ klasse: 'kaempfer', stufe: 3, ep: 2700, str: 14 }, { choices: { 'klasse:kaempfer:kampfstil': ['verteidigung'], 'klasse:kaempfer:waffenmeisterschaft': ['longsword', 'longbow', 'dagger'] } });
        const preview = advancementPreview(dnd, fighter, 'stufe_ep');
        const feats = preview.feats[0];
        expect(feats.id).toBe('adv:stufe_ep:4:talente');
        expect(feats.options.find(o => o.key === 'ringer')?.available).toBe(true);
        expect(feats.options.find(o => o.key === 'gabe_kampfkunst')).toMatchObject({ available: false, reason: 'requires' });
        // Ringer verlangt die Wahl Str/Ges (neu fällig) → ohne Auswahl abgelehnt
        const step = dnd.advancement!.findIndex(s => s.type === 'points');
        expect(() => applyAdvancement(dnd, fighter, 'stufe_ep', { [step]: { feat: 'ringer' }, 'choice:klasse:kaempfer:waffenmeisterschaft': { entries: ['longsword', 'longbow', 'dagger', 'maul'] } } as any, fixed(4))).toThrow(/Missing choice/);
        const ok = applyAdvancement(dnd, fighter, 'stufe_ep', {
            [step]: { feat: 'ringer' },
            'choice:adv:stufe_ep:4:talente#0>attributswerterhoehung': { entries: ['str'] },
            'choice:klasse:kaempfer:waffenmeisterschaft': { entries: ['longsword', 'longbow', 'dagger', 'maul'] },
        } as any, fixed(4));
        expect(computeSheet(dnd, ok.data).values.str.value).toBe(15);
    });

    it('Alte Talent-Chips zählen als gewählt; Spieler dürfen keine Aufstiegs-Talente setzen', () => {
        const old = character({ klasse: 'kaempfer' });
        old.lists.merkmale = ['wachsam', 'Eigenes Merkmal'];
        const sheet = computeSheet(dnd, old);
        expect(sheet.values.ini.value).toBe(Number(computeSheet(dnd, character({ klasse: 'kaempfer' })).values.ini.value) + 2);
        expect(sheet.chips.merkmale.filter(c => c.key === 'wachsam')).toHaveLength(1);
        expect(sheet.chips.merkmale.map(c => c.label)).toContain('Eigenes Merkmal');

        const previous = character({ klasse: 'kaempfer' });
        const input = { ...previous, choices: { 'adv:stufe_ep:4:talente': ['ringer'], 'free:talente': ['wachsam'], 'klasse:kaempfer:kampfstil': ['verteidigung'], 'unbekannt:x': ['y'] } };
        const asPlayer = sanitizeCharacterData(dnd, input, previous, { isDm: false });
        expect(asPlayer.choices).toEqual({ 'klasse:kaempfer:kampfstil': ['verteidigung'] });
        const asDm = sanitizeCharacterData(dnd, input, previous, { isDm: true });
        expect(Object.keys(asDm.choices ?? {}).sort()).toEqual(['adv:stufe_ep:4:talente', 'free:talente', 'klasse:kaempfer:kampfstil']);
    });
});
