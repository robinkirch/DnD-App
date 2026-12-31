import type { CreatureValues } from './creatures';

/**
 * Bestiariumseintrag aus einem Monster der Sammlung („Den Spielern bekannt machen“).
 * Das Bestiarium kennt Resistenzen, Immunitäten und Verwundbarkeiten nur als Schadensarten (`DamageTypes`, englische Namen);
 * sie werden aus den Kopfwerten des Wertekastens gelesen. Alles andere landet als Markdown in der Beschreibung.
 * Die Notizen des DM bleiben draußen.
 */

/** Schadensarten des Bestiariums (Namen wie in `DamageTypes`) mit den Wörtern, die in Wertekästen dafür stehen (DE/EN). */
const DAMAGE_WORDS: [string, RegExp][] = [
    ['Acid', /(?<!\p{L})(säure|acid)/iu],
    ['Cold', /(?<!\p{L})(kälte|cold)/iu],
    ['Fire', /(?<!\p{L})(feuer|fire)/iu],
    ['Force', /(?<!\p{L})(energie|kraft|force)/iu],
    ['Lightning', /(?<!\p{L})(blitz|lightning)/iu],
    ['Necrotic', /(?<!\p{L})(nekrotisch|necrotic)/iu],
    // „Vergiftet“/„Poisoned“ sind Zustände, keine Schadensart.
    ['Poison', /(?<!\p{L})(gift(?!et)|poison(?!ed))/iu],
    ['Psychic', /(?<!\p{L})(psychisch|psychic)/iu],
    ['Radiant', /(?<!\p{L})(gleißend|strahlend|radiant)/iu],
    ['Thunder', /(?<!\p{L})(schall|donner|thunder)/iu],
    ['Bludgeoning', /(?<!\p{L})(wucht|bludgeoning)/iu],
    ['Piercing', /(?<!\p{L})(stich|piercing)/iu],
    ['Slashing', /(?<!\p{L})(hieb|slashing)/iu],
];

export type DamageGroup = 'resistances' | 'immunities' | 'vulnerabilities';

/** Zu welcher Gruppe eine Kopfzeile gehört; Zustandsimmunitäten zählen nicht (keine Schadensart). */
export function damageGroupOf(label: string): DamageGroup | null {
    const text = label.trim().toLowerCase();
    if (/zustand|condition/.test(text)) return null;
    if (/resist/.test(text)) return 'resistances';
    if (/immun/.test(text)) return 'immunities';
    if (/verwundbar|anfällig|vulnerab/.test(text)) return 'vulnerabilities';
    return null;
}

/** Schadensarten (englische Namen) in einem Wert wie „Feuer, Gift; Vergiftet“. Hinter „;“ stehen Zustände (Fassung 2024). */
export function damageTypesIn(value: string): string[] {
    const damage = value.split(';')[0] ?? '';
    return DAMAGE_WORDS.filter(([, pattern]) => pattern.test(damage)).map(([name]) => name);
}

export interface RevealedMonster {
    hitPoints: number | null;
    description: string;
    /** Namen der Schadensarten (englisch, wie in `DamageTypes`). */
    resistances: string[];
    immunities: string[];
    vulnerabilities: string[];
}

const signed = (value: number) => (value < 0 ? `−${Math.abs(value)}` : `+${value}`);
const MAX_DESCRIPTION = 30_000;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * `shownName`: Name, unter dem die Spieler das Monster sehen (z. B. der Deckname). Weicht er vom echten Namen ab,
 * wird der echte Name in der Beschreibung durch ihn ersetzt, damit er nicht über die Texte der Merkmale durchsickert.
 */
export function revealedMonster(creature: CreatureValues, shownName = creature.name): RevealedMonster {
    const groups: Record<DamageGroup, Set<string>> = { resistances: new Set(), immunities: new Set(), vulnerabilities: new Set() };
    for (const fact of creature.facts) {
        const group = damageGroupOf(fact.label);
        if (group) for (const name of damageTypesIn(fact.value)) groups[group].add(name);
    }

    const blocks: string[] = [];
    if (creature.kind) blocks.push(`*${creature.kind}*`);
    const head: string[] = [];
    const hp = creature.hitPoints ? `${creature.hitPoints}${creature.hitDice ? ` (${creature.hitDice.replace(/d/g, 'W')})` : ''}` : creature.hitDice?.replace(/d/g, 'W');
    if (hp) head.push(`**TP:** ${hp}`);
    if (creature.initiativeBonus !== null) head.push(`**Initiative:** ${signed(creature.initiativeBonus)}`);
    for (const fact of creature.facts) head.push(`**${fact.label}:** ${fact.value}`);
    if (head.length) blocks.push(head.map(line => `- ${line}`).join('\n'));
    const abilities = creature.abilities.filter(a => a.score !== null || a.mod !== null);
    if (abilities.length) {
        blocks.push(abilities.map(a => {
            const parts = [a.score !== null ? String(a.score) : null, a.mod !== null ? `(${signed(a.mod)})` : null].filter(Boolean).join(' ');
            const save = a.save !== null && a.save !== a.mod ? `, RW ${signed(a.save)}` : '';
            return `**${a.label}** ${parts}${save}`;
        }).join(' · '));
    }
    for (const section of creature.sections) {
        if (!section.entries.length) continue;
        const entries = section.entries.map(entry => (entry.name ? `***${entry.name}.*** ${entry.text}` : entry.text).trim()).filter(Boolean);
        blocks.push([section.title ? `### ${section.title}` : null, ...entries].filter(Boolean).join('\n\n'));
    }
    let description = blocks.join('\n\n');
    const realName = creature.name.trim();
    if (realName && shownName.trim() && shownName.trim() !== realName) {
        description = description.replace(new RegExp(`(?<!\\p{L})${escapeRegExp(realName)}(?!\\p{L})`, 'giu'), shownName.trim());
    }
    if (description.length > MAX_DESCRIPTION) description = `${description.slice(0, MAX_DESCRIPTION - 1)}…`;

    return {
        hitPoints: creature.hitPoints ?? null,
        description,
        resistances: [...groups.resistances],
        immunities: [...groups.immunities],
        vulnerabilities: [...groups.vulnerabilities],
    };
}
