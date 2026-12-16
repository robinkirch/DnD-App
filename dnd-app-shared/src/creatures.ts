import type { BodySize } from './templates/types';
import { parseDice } from './templates/dice';

/**
 * Monstersammlung des Grimoires (nur für den DM): einmal angelegt, in allen Kampagnen des Grimoires nutzbar.
 *
 * - Der Wertekasten ist systemneutral: Kopfwerte, Attribute und Abschnitte mit Einträgen sind Text, gerechnet wird nur mit
 *   Trefferpunkten, Initiative-Bonus und Bewegung. D&D-5e-Wertekästen liest `parseStatBlocks` aus eingefügtem Text.
 * - Auf der Karte steht eine Monsterfigur (`type: monster`) mit Verweis `creature`. Spieler sehen davon nur Beschriftung und Bild,
 *   nie den echten Namen oder Werte.
 */

export const CREATURE_LIMITS = {
    name: 100, kind: 200, facts: 40, factLabel: 60, factValue: 2000, abilities: 20, abilityLabel: 20,
    sections: 12, sectionTitle: 80, entries: 60, entryName: 160, entryText: 8000, notes: 10_000,
} as const;

/** Höchstens so viele Wertekästen je Einfügen. */
export const MAX_PASTED_CREATURES = 50;
export const MAX_CREATURE_HIT_POINTS = 100_000;

export interface CreatureAbility { label: string; score: number | null; mod: number | null; save: number | null }
export interface CreatureEntry { name: string; text: string }
export interface CreatureSection { title: string; entries: CreatureEntry[] }

/** Werte eines Monsters ohne Bild (so liegt es auch im Einfüge-Ergebnis). */
export interface CreatureValues {
    name: string;
    /** Name für die Spieler (Beschriftung neuer Figuren); leer = der echte Name. */
    alias: string | null;
    /** Art, z. B. „Kleines Feenwesen, chaotisch neutral“. */
    kind: string | null;
    size: BodySize | null;
    hitPoints: number | null;
    /** Würfel für die Trefferpunkte (`3d6`). */
    hitDice: string | null;
    initiativeBonus: number | null;
    /** Strecke je Zug. */
    speed: { distance: number; unit: 'm' | 'ft' } | null;
    /** Kopfwerte als Text (Rüstungsklasse, Fertigkeiten, Sinne …). */
    facts: { label: string; value: string }[];
    abilities: CreatureAbility[];
    sections: CreatureSection[];
    notes: string | null;
}

export const emptyCreature = (name = ''): CreatureValues => ({
    name, alias: null, kind: null, size: null, hitPoints: null, hitDice: null, initiativeBonus: null, speed: null, facts: [], abilities: [], sections: [], notes: null,
});

/** „2W6+3“ → „2d6+3“; null = keine gültigen Würfel. */
export function normalizeDice(input: string | null | undefined): string | null {
    const text = String(input ?? '').replace(/[−–]/g, '-').replace(/(\d|^|[+-]\s*)[wW](?=\d)/g, '$1d');
    if (!text.trim()) return null;
    try {
        return parseDice(text).text;
    } catch {
        return null;
    }
}

/** Durchschnitt einer Würfelnotation (abgerundet, ohne Sonderregeln wie kh oder Explosionen). */
export function averageDiceValue(notation: string): number {
    const sum = parseDice(notation).terms.reduce((total, term) => total + term.sign * (term.kind === 'constant' ? term.value : term.count * (term.sides + 1) / 2), 0);
    return Math.max(1, Math.floor(sum));
}

/** Trefferpunkte zum Kampfbeginn ohne Würfeln: fester Wert, sonst Durchschnitt der Würfel. */
export function creatureHitPoints(creature: Pick<CreatureValues, 'hitPoints' | 'hitDice'>): number | null {
    if (creature.hitPoints) return creature.hitPoints;
    const dice = normalizeDice(creature.hitDice);
    return dice ? averageDiceValue(dice) : null;
}

export type StatTextPart = { text: string } | { text: string; dice: string; roll: 'check' | 'dice' };

const ROLLABLE = new RegExp([
    // Angriff: „Attack Roll: +4“, „Angriffswurf: +4“ · 2014: „+4 to hit“, „+4 auf Treffer“
    /(?<=(?:Attack Roll|[Aa]ngriffswurf|[Aa]ngriff|Attack): ?)(?<a>[+−-]\d+)/.source,
    /(?<b>[+−-]\d+)(?= (?:to hit|auf Treffer|zum Treffen))/.source,
    /(?<d>\d+[dwDW]\d+(?: ?[+−-] ?\d+(?![dwDW\d]))?)/.source,
    String.raw`(?<c>(?<=[\p{L})] )[+−-]\d+(?![\d/]))`,
].join('|'), 'gu');

/**
 * Text in Teile zerlegen, würfelbare Stellen mit Notation: Angriffsboni (W20 + Bonus) und Würfel (Schaden).
 * `checks`: auch „Heimlichkeit +6“ (nur für Fertigkeiten und Rettungswürfe sinnvoll).
 */
export function statTextParts(text: string, options: { checks?: boolean } = {}): StatTextPart[] {
    const parts: StatTextPart[] = [];
    let last = 0;
    for (const match of text.matchAll(ROLLABLE)) {
        const { a, b, c, d } = match.groups!;
        if (c && !options.checks) continue;
        const bonus = a ?? b ?? c;
        const dice = bonus ? checkDice(Number(bonus.replace('−', '-'))) : normalizeDice(d);
        if (!dice) continue;
        if (match.index > last) parts.push({ text: text.slice(last, match.index) });
        parts.push({ text: match[0], dice, roll: bonus ? 'check' : 'dice' });
        last = match.index + match[0].length;
    }
    if (last < text.length) parts.push({ text: text.slice(last) });
    return parts;
}

export const checkDice = (bonus: number) => (bonus === 0 ? '1d20' : `1d20${bonus < 0 ? '-' : '+'}${Math.abs(bonus)}`);
