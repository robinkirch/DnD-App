import type { BodySize } from './templates/types';
import { CREATURE_LIMITS, MAX_PASTED_CREATURES, emptyCreature, normalizeDice, type CreatureAbility, type CreatureSection, type CreatureValues } from './creatures';

/**
 * D&D-5e-Wertekästen aus eingefügtem Text lesen (Regeln 2014 und 2024, Englisch und Deutsch, aus PDF, SRD oder D&D Beyond).
 * Beschriftungen bleiben in der Sprache des Textes. Was sich nicht zuordnen lässt, landet als Text im passenden Abschnitt – nichts geht verloren.
 */

const SIZES: [BodySize, RegExp][] = [
    ['tiny', /^(tiny|winzig\w*)\b/i], ['small', /^(small|klein\w*)\b/i], ['medium', /^(medium|mittelgro(ß|ss)\w*|mittler\w*)(?![\wß])/i],
    ['gargantuan', /^(gargantuan|gigantisch\w*)\b/i], ['huge', /^(huge|riesig\w*)\b/i], ['large', /^(large|gro(ß|ss)\w*)(?![\wß])/i],
];
const sizeOf = (line: string) => SIZES.find(([, pattern]) => pattern.test(line))?.[0] ?? null;

type FactKey = 'ac' | 'hp' | 'speed' | 'initiative' | 'saves' | 'cr' | 'other';
/** Kopfzeilen (längere zuerst, Groß-/Kleinschreibung zählt, damit Fließtext nicht trifft). */
const LABELS: [string, FactKey][] = [
    ['Armor Class', 'ac'], ['Rüstungsklasse', 'ac'], ['AC', 'ac'], ['RK', 'ac'],
    ['Hit Points', 'hp'], ['Trefferpunkte', 'hp'], ['HP', 'hp'], ['TP', 'hp'],
    ['Bewegungsrate', 'speed'], ['Speed', 'speed'], ['Bewegung', 'speed'],
    ['Initiative', 'initiative'],
    ['Saving Throws', 'saves'], ['Rettungswürfe', 'saves'],
    ['Damage Vulnerabilities', 'other'], ['Damage Resistances', 'other'], ['Damage Immunities', 'other'], ['Condition Immunities', 'other'],
    ['Schadensanfälligkeiten', 'other'], ['Schadensresistenzen', 'other'], ['Schadensimmunitäten', 'other'], ['Zustandsimmunitäten', 'other'],
    ['Vulnerabilities', 'other'], ['Resistances', 'other'], ['Immunities', 'other'], ['Anfälligkeiten', 'other'], ['Verwundbarkeiten', 'other'], ['Resistenzen', 'other'], ['Immunitäten', 'other'],
    ['Skills', 'other'], ['Fertigkeiten', 'other'], ['Gear', 'other'], ['Ausrüstung', 'other'], ['Senses', 'other'], ['Sinne', 'other'],
    ['Languages', 'other'], ['Sprachen', 'other'], ['Proficiency Bonus', 'other'], ['Übungsbonus', 'other'],
    ['Challenge Rating', 'cr'], ['Herausforderungsgrad', 'cr'], ['Challenge', 'cr'], ['CR', 'cr'], ['HG', 'cr'],
];
const LABEL_KEY = new Map(LABELS);
const LABEL_SOURCE = LABELS.map(([label]) => label).join('|');
const LABEL = new RegExp(`(?<![\\p{L}\\d])(${LABEL_SOURCE})(?![\\p{L}\\d])[:.]?\\s*`, 'gu');
const STARTS_WITH_LABEL = new RegExp(`^(${LABEL_SOURCE})(?![\\p{L}\\d])`, 'u');

const SECTION = /^(traits|actions|bonus actions|reactions|legendary actions|mythic actions|lair actions|regional effects|villain actions|merkmale|eigenschaften|aktionen|bonusaktionen|reaktionen|legendäre aktionen|mythische aktionen|hortaktionen|regionale effekte)\s*:?$/i;

const ABILITY = 'STR|DEX|CON|INT|WIS|CHA|STÄ|GES|KON|WEI';
const ABILITY_ORDER = [['Str', 'Stä'], ['Dex', 'Ges'], ['Con', 'Kon'], ['Int'], ['Wis', 'Wei'], ['Cha']];
const FULL_ABILITIES: Record<string, string> = {
    Strength: 'Str', Dexterity: 'Dex', Constitution: 'Con', Intelligence: 'Int', Wisdom: 'Wis', Charisma: 'Cha',
    Stärke: 'Stä', Geschicklichkeit: 'Ges', Konstitution: 'Kon', Intelligenz: 'Int', Weisheit: 'Wei',
};
const signed = (text: string) => Number(text.replace('−', '-').replace('+', '').replace(/\s/g, ''));
const title = (label: string) => label[0].toUpperCase() + label.slice(1).toLowerCase();

/** Kleingeschriebene Wörter, die in Namen von Merkmalen vorkommen dürfen. */
const SMALL_WORDS = new Set('a an and as at by for from in into of on or per the to with within von vom der die das des dem den ein eine einer eines im am zum zur und oder mit für auf aus in'.split(' '));

/** „Nimble Escape. The goblin …“ → Name und Text; Sätze und „Failure: …“ sind keine Namen. */
function entryStart(line: string): { name: string; text: string } | null {
    const match = /^((?:\([^)]*\)|[^.:(])+)\.(?:\s+(.*))?$/u.exec(line);
    if (!match) return null;
    const bare = match[1].replace(/\([^)]*\)/g, ' ').trim();
    const words = bare.split(/\s+/);
    if (!/^[\p{Lu}"“'„]/u.test(bare) || words.length > 9 || /^\d/.test(bare)) return null;
    if (words.some(word => /^\p{Ll}/u.test(word) && !SMALL_WORDS.has(word))) return null;
    return { name: match[1].trim(), text: (match[2] ?? '').trim() };
}

const NOISE = /^((mod|save|mod\.?\s+save|mod\.?\s+rw|score|wert)(\s+(mod|save|rw))*|\d+\s+system reference document.*|system reference document.*|tooltip.*|view (stat block|monster).*)$/i;

/** Zauberliste („At Will: …“, „1/Day Each: …“) beginnt immer eine neue Zeile. */
const LIST_LINE = /^(at will|nach belieben|beliebig oft|\d+\/(day|tag)\b)/i;

function cleanLines(text: string): string[] {
    return text
        .replace(/\r/g, '').replace(/[\u00a0\u2009\u202f\t]/g, ' ').replace(/\u00ad/g, '').replace(/[\u200b-\u200d\ufeff]/g, '')
        .replace(/(\d)\ufffd(\d)/g, '$1–$2').replace(/−/g, '-').replace(/\*{1,3}|_{2,3}/g, '').replace(/^[#>|\s]+/gm, '')
        .split('\n').map(line => line.replace(/ {2,}/g, ' ').trim())
        .filter(line => line && !/^[-–—_=|\s]+$/.test(line) && !NOISE.test(line));
}

/** Zeile mit Größe und Art, auf die bald die Rüstungsklasse folgt. */
const isKindLine = (lines: string[], i: number) =>
    !!sizeOf(lines[i]) && lines[i].length < 160 && lines.slice(i + 1, i + 5).some(line => /(?<!\p{L})(AC|Armor Class|RK|Rüstungsklasse)(?!\p{L})/u.test(line));

/** Alle Wertekästen im Text. Leer = keiner erkannt. */
export function parseStatBlocks(text: string): CreatureValues[] {
    const lines = cleanLines(text);
    const kinds = lines.flatMap((_, i) => (i > 0 && isKindLine(lines, i) ? [i] : []));
    if (kinds.length === 0) return [];
    return kinds.slice(0, MAX_PASTED_CREATURES).map((kindIndex, n) => {
        let end = lines.length;
        if (n + 1 < kinds.length) {
            end = kinds[n + 1] - 1;
            // Überschrift doppelt (Gruppe und Wertekasten heißen gleich)
            while (end - 1 > kindIndex && lines[end - 1].toLowerCase() === lines[end].toLowerCase()) end--;
        }
        return parseBlock(lines[kindIndex - 1], lines[kindIndex], lines.slice(kindIndex + 1, end));
    });
}

function parseBlock(name: string, kind: string, lines: string[]): CreatureValues {
    const creature = { ...emptyCreature(name.slice(0, CREATURE_LIMITS.name)), kind: kind.slice(0, CREATURE_LIMITS.kind), size: sizeOf(kind) };

    // Kopf: bis zur ersten Überschrift bzw. (2014) bis nach dem Herausforderungsgrad die Merkmale ohne Überschrift beginnen
    const head: string[] = [];
    let body = lines.length;
    let sawChallenge = false;
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (SECTION.test(line)) { body = i; break; }
        const open = (head.join(' ').match(/\(/g)?.length ?? 0) > (head.join(' ').match(/\)/g)?.length ?? 0);
        if (!STARTS_WITH_LABEL.test(line) && !open && i > 1) {
            const entry = entryStart(line);
            if ((sawChallenge && entry) || (entry && !/\d/.test(entry.name) && entry.text.length > 20)) { body = i; break; }
        }
        head.push(line);
        if (/(?<!\p{L})(CR|Challenge|HG|Herausforderungsgrad)(?!\p{L})/u.test(line)) sawChallenge = true;
    }

    const abilities: CreatureAbility[] = [];
    const addAbility = (label: string, score: string, mod: string, save?: string) => {
        if (!abilities.some(a => a.label === title(label))) abilities.push({ label: title(label), score: Number(score), mod: signed(mod), save: save === undefined ? null : signed(save) });
        return ' ';
    };
    let text = head.join(' ');
    for (const [full, short] of Object.entries(FULL_ABILITIES)) text = text.replace(new RegExp(`(?<!\\p{L})${full}(?= \\d+ [+(-])`, 'gu'), short);
    text = text.replace(/\bMOD\.? (SAVE|RW)\b/gi, ' ');
    // 2014 als Tabelle: erst die Namen, dann die Werte
    text = text.replace(new RegExp(`((?:(?:${ABILITY})\\s+){6})((?:\\d+ ?\\([+-]?\\d+\\)\\s*){6})`, 'iu'), (_, names: string, values: string) => {
        const list = [...values.matchAll(/(\d+) ?\(([+-]?\d+)\)/g)];
        names.trim().split(/\s+/).forEach((label, i) => addAbility(label, list[i][1], list[i][2]));
        return ' ';
    });
    text = text.replace(new RegExp(`(?<!\\p{L})(${ABILITY})\\.? (\\d+) ?\\(([+-]?\\d+)\\)(?: ([+-]\\d+)(?!\\d))?`, 'giu'), (_, label, score, mod, save) => addAbility(label, score, mod, save));
    // Aus PDFs kommen die Werte einzelner Spalten manchmal erst danach: „Con 8 … Cha 7 -1 -1 -2 -2“
    const lone = [...text.matchAll(new RegExp(`(?<!\\p{L})(${ABILITY}) (\\d+)(?= (?:${ABILITY}) |((?: [+-]\\d+){4,}))`, 'giu'))];
    const run = lone.at(-1)?.[3]?.trim().split(' ') ?? [];
    if (run.length > 0 && run.length === lone.length * 2) {
        lone.forEach((match, i) => addAbility(match[1], match[2], run[i * 2], run[i * 2 + 1]));
        text = text.replace(lone.at(-1)![3], ' ');
        for (const match of lone) text = text.replace(`${match[1]} ${match[2]}`, ' ');
    }
    text = text.replace(new RegExp(`(?<!\\p{L})(${ABILITY})\\.? (\\d+) ([+-]?\\d+) ([+-]?\\d+)`, 'giu'), (_, label, score, mod, save) => addAbility(label, score, mod, save));

    const found = [...text.matchAll(LABEL)];
    const seen = new Set<string>();
    found.forEach((match, i) => {
        const value = text.slice(match.index + match[0].length, found[i + 1]?.index ?? text.length).replace(/\s+/g, ' ').replace(/[;,\s]+$/, '').trim();
        const key = LABEL_KEY.get(match[1])!;
        if (!value) return;
        if (key !== 'other' && seen.has(key)) { creature.facts.push({ label: match[1], value }); return; }
        seen.add(key);
        if (key === 'hp') {
            const hp = /^(\d[\d.,]*)/.exec(value);
            creature.hitPoints = hp ? Number(hp[1].replace(/[.,]/g, '')) || null : null;
            creature.hitDice = normalizeDice(/\(([^)]*\d+\s*[dw]\s*\d+[^)]*)\)/i.exec(value)?.[1]);
            if (!creature.hitPoints && !creature.hitDice) creature.facts.push({ label: match[1], value });
            return;
        }
        if (key === 'initiative') {
            const bonus = /^([+-]?\d+)/.exec(value);
            if (bonus) { creature.initiativeBonus = signed(bonus[1]); return; }
        }
        if (key === 'saves') {
            const rest = value.split(/,\s*/).filter(part => {
                const save = /^(\p{L}+)\.?\s*([+-]\d+)$/u.exec(part);
                const label = save && (FULL_ABILITIES[save[1]] ?? save[1]);
                const ability = label && abilities.find(a => a.label.toLowerCase() === label.toLowerCase());
                if (ability) ability.save = signed(save![2]);
                return !ability;
            });
            if (rest.length === 0) return;
            creature.facts.push({ label: match[1], value: rest.join(', ') });
            return;
        }
        if (key === 'speed') {
            const speed = /(\d+(?:[.,]\d+)?)\s*(ft|feet|Fu(?:ß|ss)|m(?!\p{L})|Meter)/u.exec(value);
            if (speed) creature.speed = { distance: Number(speed[1].replace(',', '.')), unit: speed[2].startsWith('m') || speed[2] === 'Meter' ? 'm' : 'ft' };
        }
        creature.facts.push({ label: match[1], value });
    });
    // Ohne eigenen Rettungswurf gilt der Modifikator (2014 nennt nur die geübten)
    const order = ABILITY_ORDER.map(list => abilities.find(a => list.includes(a.label))).filter(a => a !== undefined);
    creature.abilities = order.map(a => ({ ...a, save: a.save ?? a.mod }));
    creature.initiativeBonus ??= abilities.find(a => a.label === 'Dex' || a.label === 'Ges')?.mod ?? null;

    const german = abilities.some(a => ['Stä', 'Ges', 'Kon', 'Wei'].includes(a.label));
    let section: CreatureSection | null = null;
    let broken = false;
    for (const line of lines.slice(body)) {
        if (SECTION.test(line)) {
            broken = false;
            section = { title: line.replace(/\s*:$/, ''), entries: [] };
            creature.sections.push(section);
            continue;
        }
        if (!section) {
            section = { title: german ? 'Merkmale' : 'Traits', entries: [] };
            creature.sections.push(section);
        }
        const entry = broken ? null : entryStart(line);
        const last = section.entries.at(-1);
        if (entry || !last) section.entries.push(entry ?? { name: '', text: line });
        // PDF bricht mitten im Satz um, sonst ist es ein eigener Absatz
        else last.text += (last.text === '' ? '' : (/[.:!?)]$/.test(last.text) || LIST_LINE.test(line)) ? '\n' : ' ') + line;
        broken = /[,\p{Ll}]$/u.test(line);
    }
    return limited(creature);
}

/** Auf die Grenzen der API kürzen. */
function limited(creature: CreatureValues): CreatureValues {
    const L = CREATURE_LIMITS;
    return {
        ...creature,
        facts: creature.facts.slice(0, L.facts).map(f => ({ label: f.label, value: f.value.slice(0, L.factValue) })),
        sections: creature.sections.slice(0, L.sections).filter(s => s.entries.length > 0)
            .map(s => ({ title: s.title, entries: s.entries.slice(0, L.entries).map(e => ({ name: e.name.slice(0, L.entryName), text: e.text.slice(0, L.entryText) })) })),
    };
}
