import { describe, expect, it } from 'vitest';
import fs from 'fs';
import path from 'path';
import {
    computeSheet, defaultCharacterData, parseSpellAccess, spellAccessFor, spellAllowed, validateTemplate,
    type CharacterData, type GameTemplate,
} from '@tavern/shared';

/** Zauber-Zugang: Zauberliste bietet nur Zauber der eigenen Klasse, Unterklasse, Talente und Spezies an. */
const dnd = JSON.parse(fs.readFileSync(path.join(__dirname, '../templates/dnd5e.json'), 'utf8')) as GameTemplate;
const spells = (dnd.spells?.entries ?? []).map(s => ({ key: String(s.key), data: s as unknown as Record<string, unknown> }));
const byEn = (en: string) => {
    const spell = spells.find(s => (s.data.label as { en?: string })?.en === en);
    if (!spell) throw new Error(`Spell ${en} missing`);
    return spell;
};

const character = (values: Record<string, unknown>): CharacterData => {
    const data = defaultCharacterData(dnd);
    Object.assign(data.values, { str: 10, ges: 14, kon: 12, int: 14, wei: 12, cha: 10, stufe: 1, tp_basis: 10 }, values);
    return data;
};
const allowed = (values: Record<string, unknown>, en: string) => {
    const sheet = computeSheet(dnd, character(values));
    return spellAllowed(dnd, 'zauber', spellAccessFor(dnd, sheet, 'zauber'), byEn(en));
};

describe('Zauber-Zugang (D&D 5e)', () => {
    it('Vorlage gültig, Zugänge lesbar', () => {
        expect(validateTemplate(dnd).filter(e => e.level === 'error')).toEqual([]);
        expect(parseSpellAccess('magier:1')).toEqual({ key: 'magier', maxLevel: 1, source: undefined });
        expect(parseSpellAccess('#feuerball')).toEqual({ spell: 'feuerball', source: undefined });
        expect(parseSpellAccess('  ')).toBeNull();
    });

    it('Kämpfer ohne Zauber-Unterklasse sieht keine Zauber, Magier nur die eigene Liste', () => {
        const fighter = computeSheet(dnd, character({ klasse: 'kaempfer' }));
        expect(spellAccessFor(dnd, fighter, 'zauber')).toEqual([]);
        expect(allowed({ klasse: 'kaempfer' }, 'Fireball')).toBe(false);
        expect(allowed({ klasse: 'magier' }, 'Fireball')).toBe(true);
        expect(allowed({ klasse: 'magier' }, 'Cure Wounds')).toBe(false);
        expect(allowed({ klasse: 'kleriker' }, 'Cure Wounds')).toBe(true);
    });

    it('Talent Magie-Eingeweihter (Magier, über den Hintergrund Weiser): Zaubertricks und Grad 1 der Magierliste', () => {
        const values = { klasse: 'kaempfer', hintergrund: 'weiser' };
        expect(allowed(values, 'Fire Bolt')).toBe(true);
        expect(allowed(values, 'Magic Missile')).toBe(true);
        expect(allowed(values, 'Fireball')).toBe(false);
        expect(allowed(values, 'Cure Wounds')).toBe(false);
    });

    it('Arkaner Ritter bekommt die Magierliste', () => {
        expect(allowed({ klasse: 'kaempfer', stufe: 3, unterklasse: 'arkaner_ritter' }, 'Magic Missile')).toBe(true);
    });

    it('Hochelf: Zaubertricks der Magierliste, Stufen-Zauber erst ab Stufe 3', () => {
        const elf = { klasse: 'kaempfer', spezies: 'elf', abstammung: 'hochelf' };
        expect(allowed(elf, 'Fire Bolt')).toBe(true);
        expect(allowed(elf, 'Detect Magic')).toBe(false);
        expect(allowed({ ...elf, stufe: 3 }, 'Detect Magic')).toBe(true);
    });

    it('Liste ohne spellAccess: alle Zauber', () => {
        expect(spellAllowed(dnd, 'gibts_nicht', null, byEn('Fireball'))).toBe(true);
    });
});
