import {
    computeSheet, defaultCharacterData, labelText, moneyItemId, MONEY_ITEM_PREFIX, sanitizeCharacterData,
    type CatalogEntry, type CharacterBonus, type CharacterData, type ComputedSheet, type EquippedItem, type GameTemplate, type ItemTemplateData,
    type TemplateCatalog, type TemplateLabel,
} from '@tavern/shared';
import { IMPORT_CHECK_KEYS, type characterImportPreviewSchema, type z } from '@tavern/shared/schemas';
import type { PoolConnection } from 'mysql2/promise';
import type { Queryable } from '../db';
import { badRequest } from '../httpError';
import { generateId } from '../util';
import { saveItem } from './inventory';
import { labelsOf, norm, planSpellMerge, spellDraftFromDdb, spellVariants, storeSpells, type DdbSpell, type PreparedSpell, type StoredSpell } from './spells';
import { effectiveItemData, equipSlotsByRecipe, listSpells, loadCharacterRow, saveCharacterData, slotsOccupiedBy } from './templates';

export { norm, spellVariants };

/**
 * Charakter-Import aus dem PDF-Export von D&D Beyond (Formularfelder des offiziellen Bogens).
 * Ziel ist eine Vorlage mit den Werten der mitgelieferten D&D-5e-Vorlage (Klasse, Stufe, Attribute, Fertigkeiten …);
 * fehlende Werte werden übersprungen und gemeldet. Rechnen nur mit der Engine: Attribute werden so gesetzt, dass das
 * Ergebnis dem Bogen von D&D Beyond entspricht; verbleibende Abweichungen (Fertigkeiten, RK …) werden sichtbare Boni.
 */

export type ImportPreview = z.output<typeof characterImportPreviewSchema>;
type Notice = ImportPreview['notices'][number];
type Check = ImportPreview['checks'][number];

/** Schlüssel der D&D-5e-Vorlage, die der Import kennt (Quelle → Vorlage). */
const ABILITIES: [string, string][] = [['STR', 'str'], ['DEX', 'ges'], ['CON', 'kon'], ['INT', 'int'], ['WIS', 'wei'], ['CHA', 'cha']];
const SAVES: [string, string, string][] = [
    ['StrProf', 'ST Strength', 'str'], ['DexProf', 'ST Dexterity', 'ges'], ['ConProf', 'ST Constitution', 'kon'],
    ['IntProf', 'ST Intelligence', 'int'], ['WisProf', 'ST Wisdom', 'wei'], ['ChaProf', 'ST Charisma', 'cha'],
];
/** Fertigkeit: Präfix des Übungsfelds, Feld mit dem Gesamtwert, englischer Name (= Name in der Vorlage). */
const SKILLS: [string, string, string][] = [
    ['Acrobatics', 'Acrobatics', 'Acrobatics'], ['AnimalHandling', 'Animal', 'Animal Handling'], ['Arcana', 'Arcana', 'Arcana'],
    ['Athletics', 'Athletics', 'Athletics'], ['Deception', 'Deception', 'Deception'], ['History', 'History', 'History'],
    ['Insight', 'Insight', 'Insight'], ['Intimidation', 'Intimidation', 'Intimidation'], ['Investigation', 'Investigation', 'Investigation'],
    ['Medicine', 'Medicine', 'Medicine'], ['Nature', 'Nature', 'Nature'], ['Perception', 'Perception', 'Perception'],
    ['Performance', 'Performance', 'Performance'], ['Persuasion', 'Persuasion', 'Persuasion'], ['Religion', 'Religion', 'Religion'],
    ['SleightOfHand', 'SleightofHand', 'Sleight of Hand'], ['Stealth', 'Stealth', 'Stealth'], ['Survival', 'Survival', 'Survival'],
];
const SIZES: Record<string, string> = { tiny: 'tiny', small: 'small', medium: 'medium', large: 'large', huge: 'huge', gargantuan: 'gargantuan' };
export const IMPORT_BONUS_REASON = 'D&D Beyond';

// ============================================================================= Lesen

export interface DdbCharacter {
    name: string;
    classes: { name: string; level: number }[];
    race: string;
    background: string;
    xp: number | null;
    /** Fehlt ein Wert im Export: null. */
    abilities: Record<string, number | null>;
    saves: Record<string, { proficient: boolean; total: number | null }>;
    skills: Record<string, { prof: 0 | 1 | 2; total: number | null }>;
    ac: number | null;
    initiative: number | null;
    /** Gehen-Bewegung als Zahl in der Einheit des Exports (Fuß oder Meter, siehe `speedUnit`). */
    speed: number | null;
    /** Schnellste Bewegungsart (Gehen, Klettern, Fliegen …), für die Erkennung der Einheit. */
    speedMax: number | null;
    /** Fliegen/Schwimmen, falls im Export genannt (gleiche Einheit wie `speed`). */
    speedFly: number | null;
    speedSwim: number | null;
    /** Einheit laut Text: `m`, `ft` oder unbekannt. */
    speedUnit: 'ft' | 'm' | null;
    speedText: string;
    maxHp: number | null;
    currentHp: number | null;
    tempHp: number | null;
    money: { cp: number; sp: number; ep: number; gp: number; pp: number };
    equipment: { name: string; quantity: number; weight: string }[];
    /** Doppelt ausgegebene Einträge, die weggelassen wurden (siehe `dropRepeatedTail`). */
    repeatedItems: number;
    weapons: string[];
    features: string;
    actions: string;
    proficiencies: Record<string, string[]>;
    defenses: string;
    alignment: string;
    size: string;
    texts: Record<string, string>;
    spells: { name: string; prepared: boolean }[];
    /** Nicht vorbereitete Zauber der Klassenliste, die der Export mitliefert (Kleriker, Druide, Paladin). */
    unpreparedSpells: number;
    /** Jeder Zauber des Exports mit seinen Werten, auch die nicht vorbereiteten der Klassenliste. */
    allSpells: DdbSpell[];
}

const num = (raw: string | undefined): number | null => {
    if (raw === undefined) return null;
    const m = raw.replace(/[\s.,](?=\d{3}\b)/g, '').match(/[+-]?\d+/);
    return m ? Number(m[0]) : null;
};
const text = (fields: Record<string, string>, ...keys: string[]) => keys.map(k => fields[k] ?? '').map(v => v.trim()).filter(Boolean).join('\n');

/** Abschnitte `=== NAME ===` eines Textfelds (z. B. Übungen & Sprachen). */
/**
 * Schreibweisen einer Übung aus D&D Beyond: Mehrzahl („Longbows“ → „Longbow“), Rüstungsarten ohne „Armor“
 * („Light“), und Kriegswaffen mit Eigenschaft („Martial Weapons that have the Finesse or Light Property“).
 */
export function proficiencyVariants(name: string): string[] {
    const lower = name.toLowerCase();
    if (/martial/.test(lower) && /(finesse|light)/.test(lower)) {
        return [/finesse/.test(lower) ? 'Martial Weapons with Finesse' : '', /\blight\b/.test(lower) ? 'Martial Weapons with Light' : ''].filter(Boolean);
    }
    const qualified = name.match(/^(.+?),\s*(light|heavy|hand)$/i);
    if (qualified) return [`${qualified[2]} ${qualified[1]}`, name];
    const singular = name.replace(/ies$/i, 'y').replace(/(?<!s)s$/i, '');
    const armor = /^(light|medium|heavy)$/i.test(name.trim()) ? [`${name.trim()} Armor`] : [];
    return [...new Set([name, singular, ...armor])];
}

function sections(raw: string): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    let current = '';
    for (const line of raw.split('\n')) {
        const head = line.match(/^\s*===\s*(.+?)\s*===\s*$/);
        if (head) { current = head[1].toUpperCase(); out[current] ??= []; continue; }
        if (current && line.trim()) out[current].push(...joinQualified(line.split(',').map(s => s.trim()).filter(Boolean)));
    }
    return out;
}

/** D&D Beyond schreibt Armbrüste mit Komma („Crossbow, Light“); das Komma trennt dort keine zwei Einträge. */
function joinQualified(parts: string[]): string[] {
    const out: string[] = [];
    for (const part of parts) {
        const prev = out[out.length - 1];
        if (prev && /crossbow$/i.test(prev) && /^(light|heavy|hand)$/i.test(part)) out[out.length - 1] = `${prev}, ${part}`;
        else out.push(part);
    }
    return out;
}

/** Rüstungen je Gruppe (englische Namen wie bei D&D Beyond). */
const ARMOR_GROUPS: [string, string[]][] = [
    ['Light Armor', ['Padded', 'Leather', 'Studded Leather']],
    ['Medium Armor', ['Hide', 'Chain Shirt', 'Scale Mail', 'Breastplate', 'Half Plate']],
    ['Heavy Armor', ['Ring Mail', 'Chain Mail', 'Splint', 'Plate']],
];

/**
 * Einzelne Rüstungen statt einer Gruppe: Stehen alle Rüstungen einer Gruppe da, gilt die Gruppe (z. B. „Padded, Leather,
 * Studded Leather“ = leichte Rüstung). Einzelne übrige bleiben, wie sie sind.
 */
export function groupArmor(names: string[]): string[] {
    const has = new Set(names.map(n => norm(n.replace(/\s+armor$/i, ''))));
    let out = [...names];
    for (const [group, members] of ARMOR_GROUPS) {
        if (!members.every(m => has.has(norm(m)))) continue;
        const drop = new Set(members.map(norm));
        out = out.filter(n => !drop.has(norm(n.replace(/\s+armor$/i, ''))));
        out.push(group);
    }
    return out;
}

/**
 * D&D Beyond gibt selbst angelegte Gegenstände doppelt aus: einmal an ihrer Stelle und noch einmal am Ende der Liste.
 * Entfernt wird nur ein Ende aus mindestens zwei Einträgen, das genau so (Name, Menge, Gewicht, Reihenfolge) schon vorkam.
 */
export function dropRepeatedTail<T extends { name: string; quantity: number; weight: string }>(items: T[]): T[] {
    const same = (a: T, b: T) => a.name === b.name && a.quantity === b.quantity && a.weight === b.weight;
    for (let length = Math.floor(items.length / 2); length >= 2; length--) {
        const tail = items.length - length;
        for (let start = 0; start + length <= tail; start++) {
            if (items.slice(tail).every((item, i) => same(item, items[start + i]))) return items.slice(0, tail);
        }
    }
    return items;
}

interface RawSpell { name: string; mark: string; details: DdbSpell }

/** Klassen, für die der Export die ganze Zauberliste ausgibt, nicht nur die gewählten Zauber. */
const FULL_LIST_CLASSES = /^(cleric|druid|paladin)$/i;

/**
 * Welche Zauber eines Grads sind vorbereitet? Der Export markiert nur „immer vorbereitet“ (`P`), alle anderen tragen `O`.
 * Die Reihenfolge verrät es: zuerst die vorbereiteten, dann `P`, dann der Rest alphabetisch.
 * Liefert die Anzahl der Zauber am Anfang, die vorbereitet sind.
 */
function preparedCount(spells: RawSpell[], fullList: boolean): number {
    const always = spells.findIndex(s => s.mark === 'P');
    if (always >= 0) return always;
    const starts = spells.map((s, i) => (i === 0 || s.name.localeCompare(spells[i - 1].name, 'en') < 0 ? i : -1)).filter(i => i >= 0);
    // Zauberbuch: der Rest ist die letzte alphabetische Folge; Klassenliste: die erste lange Folge (danach folgen weitere Quellen)
    if (!fullList) return starts[starts.length - 1] ?? 0;
    const rest = starts.find((start, i) => (starts[i + 1] ?? spells.length) - start >= 6);
    return rest ?? starts[starts.length - 1] ?? 0;
}

/** Zauber aus dem Export: ohne Wiederholungen, mit Vorbereitung; von Klassenlisten nur Zaubertricks und Vorbereitetes. */
function readSpells(fields: Record<string, string>, mainClass: string): { spells: DdbCharacter['spells']; unprepared: number; details: DdbSpell[] } {
    const field = (key: string, i: number) => (fields[`spell${key}${i}`] ?? fields[key === 'Name' ? `SpellName${i}` : `${key}${i}`] ?? '').trim();
    // Überschriften liegen in eigenen Feldern (`spellHeader<n>`) vor den Zaubern ihres Grads, die Reihenfolge der Felder bleibt erhalten
    const levels: { cantrips: boolean; level: number | null; spells: RawSpell[] }[] = [];
    const open = (head: string) => {
        const cantrips = /cantrip/i.test(head);
        const grade = head.match(/\d/);
        levels.push({ cantrips, level: cantrips ? 0 : grade ? Number(grade[0]) : null, spells: [] });
    };
    for (const key of Object.keys(fields)) {
        const head = /^spellHeader\d+$/i.test(key) ? fields[key].trim() : '';
        if (head) { open(head); continue; }
        const index = key.match(/^spellName(\d+)$/i)?.[1];
        const name = index === undefined ? '' : field('Name', Number(index));
        if (!name) continue;
        if (name.startsWith('=')) { open(name); continue; }
        if (!levels.length) open('');
        const at = (column: string) => field(column, Number(index));
        const current = levels[levels.length - 1];
        // „Druid (Always Prepared)“ → Druid
        const source = at('Source').replace(/\s*\([^)]*\)\s*$/, '');
        const details: DdbSpell = {
            name, level: current.level, sources: source && source !== '--' ? [source] : [], save: at('SaveHit'), time: at('CastingTime'),
            range: at('Range'), components: at('Components'), duration: at('Duration'), page: at('Page'),
        };
        current.spells.push({ name, mark: at('Prepared').toUpperCase(), details });
    }
    const fullList = FULL_LIST_CLASSES.test(mainClass);
    const choosesDaily = fullList || /^wizard$/i.test(mainClass);
    const seen = new Map<string, DdbCharacter['spells'][number]>();
    const details = new Map<string, DdbSpell>();
    for (const level of levels) {
        // Ohne erkennbare Grade (andere Exportfassung) zählt nur die Markierung
        const count = !choosesDaily || level.cantrips ? level.spells.length : preparedCount(level.spells, fullList);
        level.spells.forEach((spell, i) => {
            const prepared = !!spell.mark && (spell.mark !== 'O' || i < count);
            const same = details.get(norm(spell.name));
            if (same) same.sources = [...new Set([...same.sources, ...spell.details.sources])];
            else details.set(norm(spell.name), spell.details);
            const known = seen.get(norm(spell.name));
            if (known) known.prepared ||= prepared;
            else seen.set(norm(spell.name), { name: spell.name, prepared });
        });
    }
    const all = [...seen.values()];
    const spells = fullList ? all.filter(s => s.prepared) : all;
    return { spells, unprepared: all.length - spells.length, details: [...details.values()] };
}

/** Formularfelder des Bogens von D&D Beyond → Rohdaten. */
export function parseDndBeyond(fields: Record<string, string>): DdbCharacter {
    if (!fields.CharacterName && !fields['CLASS LEVEL']) throw badRequest('This file is not a D&D Beyond character sheet.');
    const classes = (fields['CLASS LEVEL'] ?? '').split('/').map(part => {
        const m = part.trim().match(/^(.*?)\s+(\d+)$/);
        return m ? { name: m[1].trim(), level: Number(m[2]) } : null;
    }).filter((c): c is { name: string; level: number } => !!c && !!c.name);
    const equipment: DdbCharacter['equipment'] = [];
    for (let i = 0; i < 100; i++) {
        const name = fields[`Eq Name${i}`]?.trim();
        if (!name) { if (i > 30) break; continue; }
        equipment.push({ name, quantity: num(fields[`Eq Qty${i}`]) ?? 1, weight: fields[`Eq Weight${i}`] ?? '' });
    }
    const unique = dropRepeatedTail(equipment);
    const weapons = ['Wpn Name', ...[2, 3, 4, 5, 6].map(i => `Wpn Name ${i}`)].map(k => fields[k]?.trim()).filter((w): w is string => !!w);
    const { spells, unprepared, details } = readSpells(fields, [...classes].sort((a, b) => b.level - a.level)[0]?.name ?? '');
    const speedText = fields.Speed ?? '';
    const speeds = [...speedText.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:ft|m)\b\.?\s*(?:\((\w+)\))?/gi)].map(m => ({ value: Number(m[1].replace(',', '.')), kind: (m[2] ?? '').toLowerCase() }));
    const walking = speedText.match(/(\d+(?:[.,]\d+)?)\s*(ft|m)\.?\s*\(Walking\)/i) ?? speedText.match(/(\d+(?:[.,]\d+)?)\s*(ft|m)\b/i);
    return {
        name: (fields.CharacterName ?? '').trim(),
        classes,
        race: (fields.RACE ?? '').trim(),
        background: (fields.BACKGROUND ?? '').trim(),
        xp: num(fields['EXPERIENCE POINTS']),
        abilities: Object.fromEntries(ABILITIES.map(([src]) => [src, num(fields[src])])),
        saves: Object.fromEntries(SAVES.map(([prof, total, key]) => [key, { proficient: !!fields[prof]?.trim(), total: num(fields[total]) }])),
        skills: Object.fromEntries(SKILLS.map(([prof, total, en]) => {
            const mark = (fields[`${prof}Prof`] ?? '').trim().toUpperCase();
            // `H` = halber Übungsbonus (Hansdampf in allen Gassen): nicht geübt, der Aufschlag kommt als Bonus dazu
            return [en, { prof: mark === 'E' ? 2 : mark && mark !== 'H' ? 1 : 0, total: num(fields[total]) }];
        })),
        ac: num(fields.AC),
        initiative: num(fields.Init),
        speed: walking ? Number(walking[1].replace(',', '.')) : null,
        speedUnit: walking ? (walking[2].toLowerCase() === 'm' ? 'm' : 'ft') : null,
        speedMax: speeds.length ? Math.max(...speeds.map(s => s.value)) : null,
        speedFly: speeds.find(s => s.kind === 'flying')?.value ?? null,
        speedSwim: speeds.find(s => s.kind === 'swimming')?.value ?? null,
        speedText,
        maxHp: num(fields.MaxHP),
        currentHp: num(fields.CurrentHP),
        tempHp: num(fields.TempHP),
        money: { cp: num(fields.CP) ?? 0, sp: num(fields.SP) ?? 0, ep: num(fields.EP) ?? 0, gp: num(fields.GP) ?? 0, pp: num(fields.PP) ?? 0 },
        // Menge 0 = aufgebraucht, steht bei D&D Beyond aber noch in der Liste
        equipment: unique.filter(item => item.quantity > 0),
        repeatedItems: equipment.length - unique.length,
        weapons,
        features: text(fields, 'FeaturesTraits1', 'FeaturesTraits2', 'FeaturesTraits3'),
        actions: text(fields, 'Actions1', 'Actions2', 'Actions3'),
        proficiencies: sections(fields.ProficienciesLang ?? ''),
        defenses: (fields.Defenses ?? '').trim(),
        alignment: (fields.ALIGNMENT ?? '').trim(),
        size: (fields.SIZE ?? '').trim(),
        texts: {
            personality: text(fields, 'PersonalityTraits'), ideals: text(fields, 'Ideals'), bonds: text(fields, 'Bonds'), flaws: text(fields, 'Flaws'),
            backstory: text(fields, 'Backstory'), appearance: text(fields, 'Appearance'), allies: text(fields, 'AlliesOrganizations'),
            notes: text(fields, 'AdditionalNotes1', 'AdditionalNotes2'),
            details: ['GENDER', 'AGE', 'HEIGHT', 'WEIGHT', 'EYES', 'SKIN', 'HAIR', 'FAITH'].map(k => (fields[k]?.trim() ? `${k[0]}${k.slice(1).toLowerCase()}: ${fields[k].trim()}` : '')).filter(Boolean).join(' · '),
        },
        spells,
        unpreparedSpells: unprepared,
        allSpells: details,
    };
}

// ============================================================================= Zuordnen

/** Endungen der Mehrzahl (deutsch/englisch). */
const PLURAL = /^(e|en|n|er|s)$/;

/** Eintrag eines Katalogs per Name (alle Sprachen), sonst Enthalten-Treffer (`approx`). */
function findEntry(catalog: TemplateCatalog | undefined, name: string, filter: (e: CatalogEntry) => boolean = () => true): { entry: CatalogEntry; approx: boolean } | null {
    if (!catalog || !name.trim()) return null;
    const wanted = norm(name);
    const entries = catalog.entries.filter(filter);
    // Auch Teile wie „Criminal / Spy“ und Mehrzahl („Waldelfen“ → Waldelf) zählen als derselbe Name
    const same = (label: string, other: string) => label === other || (label.length >= 3 && (PLURAL.test(other.slice(label.length)) && other.startsWith(label) || PLURAL.test(label.slice(other.length)) && other.length >= 3 && label.startsWith(other)));
    const parts = [wanted, ...name.split('/').map(norm)].filter(Boolean);
    const exact = entries.find(e => e.key === wanted || labelsOf(e.label).some(l => norm(l) === wanted))
        ?? entries.find(e => labelsOf(e.label).some(l => parts.some(p => same(norm(l), p))));
    if (exact) return { entry: exact, approx: false };
    // „Hill Dwarf“ → Zwerg/Dwarf, „Bergzwerge“ → Zwerg: längster enthaltener Name
    let best: { entry: CatalogEntry; length: number } | null = null;
    for (const e of entries) {
        for (const l of labelsOf(e.label).map(norm)) {
            if (l.length >= 3 && (wanted.includes(l) || l.includes(wanted)) && (!best || l.length > best.length)) best = { entry: e, length: l.length };
        }
    }
    return best ? { entry: best.entry, approx: true } : null;
}

/** Namen von Merkmalen im Text (`* Name • PHB`, `| Name`), auch ohne Quellenangabe. */
export function featureNames(raw: string): Set<string> {
    const names = new Set<string>();
    for (const line of raw.split('\n')) {
        const m = line.match(/^\s*[*|]\s*(.+?)\s*$/);
        if (!m) continue;
        const name = m[1].split(/\s+[•–-]\s+|\s+•\s*$|:\s/)[0].trim();
        if (name) names.add(norm(name));
        // „Fighting Style: Defense“ → auch „Defense“
        const after = m[1].match(/^[^:]+:\s*(.+)$/);
        if (after) names.add(norm(after[1].split(/\s+[•–-]\s+/)[0]));
    }
    return names;
}

/** Abschnitt mit Talenten (`=== FEATS ===`) → Namen. */
function featNames(raw: string): string[] {
    const out: string[] = [];
    let inFeats = false;
    for (const line of raw.split('\n')) {
        const head = line.match(/^\s*===\s*(.+?)\s*===\s*$/);
        if (head) { inFeats = /^FEATS?$/i.test(head[1].trim()); continue; }
        const m = inFeats ? line.match(/^\s*\*\s*(.+?)\s*$/) : null;
        if (m) out.push(m[1].split(/\s+[•–-]\s+|\s+•\s*$/)[0].trim());
    }
    return out;
}

export interface RecipeRow { id: string; name: string; value: unknown; aliases: string | null }

/** Namensvarianten eines Items: „Hide“ ↔ „Hide Armor“, „Potion of Healing (Greater)“ ↔ „Potion of Greater Healing“. */
function itemVariants(name: string): string[] {
    const base = norm(name);
    const out = new Set([base, base.replace(/\s+armor$/, '')]);
    const m = name.match(/^(.*)\s+of\s+(.*?)\s*\((.*)\)$/i);
    if (m) out.add(norm(`${m[1]} of ${m[3]} ${m[2]}`));
    return [...out].filter(Boolean);
}

/** Name ohne Zusatz in Klammern: „Rations (1 day)“ → „Rations“; bei „Potion of Healing (Greater)“ ist der Zusatz wichtig. */
const withoutNote = (name: string) => (/\sof\s.*\(/i.test(name) ? name : name.replace(/\s*\([^)]*\)\s*$/, ''));

/**
 * Grundform besonderer Gegenstände: „Longsword, +1“ → Longsword, „Armor of Gleaming, Hide“ → Hide, „Adamantine Breastplate“ →
 * Breastplate, „Ring of Lightning Resistance“ → Ring of Resistance. Der Name aus D&D Beyond bleibt dabei erhalten.
 */
export function baseItemNames(name: string): string[] {
    const out: string[] = [];
    const plus = name.match(/^(.+?),?\s*\+\d$/);
    if (plus) out.push(plus[1]);
    const comma = name.match(/^(.+?),\s*([^,+\d][^,]*)$/);
    if (comma && /^(armor|weapon|.+\sof\s.+)/i.test(comma[1])) out.push(comma[2]);
    const material = name.match(/^(?:adamantine|mithral|silvered)\s+(.+)$/i);
    if (material) out.push(material[1]);
    const resistance = name.match(/^(.+\sof)\s+\w+\s+(resistance)$/i);
    if (resistance) out.push(`${resistance[1]} ${resistance[2]}`);
    // „Flame Tongue Shortsword“, „Red Dragon Scale Mail“ → Shortsword, Scale Mail (hinten steht die Grundform)
    if (!/,|\sof\s/i.test(name)) {
        const words = name.trim().split(/\s+/);
        if (words.length >= 3) out.push(words.slice(-2).join(' '));
        if (words.length >= 2) out.push(words[words.length - 1]);
    }
    // „Chain Mail of Fire Resistance“ → Chain Mail
    const prefix = name.match(/^(\S+\s+\S+.*?)\s+of\s+/i);
    if (prefix) out.push(prefix[1]);
    return [...new Set(out)];
}

/** Rezept zu einem Item; `base` = nur die Grundform passt (Name des Exports behalten). */
export function matchRecipe(recipes: RecipeRow[], name: string): { recipe: RecipeRow; base: boolean } | null {
    const find = (wanted: string[]) => recipes.find(recipe => [recipe.name, withoutNote(recipe.name), ...String(recipe.aliases ?? '').split(/[;\n]|,\s*(?=[^\s+])/), String(recipe.aliases ?? '')]
        .map(s => s.trim()).filter(Boolean).flatMap(itemVariants).some(n => wanted.includes(n)));
    const plain = withoutNote(name);
    // „Crossbow, Light“ ↔ „Light Crossbow“, „Rope, Hempen“ → Rope
    const comma = plain.match(/^([^,]+),\s*([^,+\d][^,]*)$/);
    const steps: { names: string[]; base: boolean }[] = [
        { names: [name], base: false },
        { names: [plain], base: false },
        ...(comma ? [{ names: [`${comma[2]} ${comma[1]}`], base: false }] : []),
        { names: baseItemNames(plain), base: true },
        ...(comma ? [{ names: [comma[1]], base: true }] : []),
    ];
    for (const step of steps) {
        const recipe = step.names.length ? find(step.names.flatMap(itemVariants)) : undefined;
        if (recipe) return { recipe, base: step.base };
    }
    return null;
}

export interface PlannedItem { name: string; /** Name des zugeordneten Rezepts (kann vom Item-Namen abweichen). */ recipeName: string | null; recipeId: string | null; quantity: number; value: unknown; equipSlot: string | null }

export interface ImportPlan {
    preview: ImportPreview;
    data: CharacterData;
    characterName: string;
    items: PlannedItem[];
    /** Geld als `Gold,Silber,Kupfer` (Elektrum/Platin umgerechnet). */
    money: string;
    /** Hauptinventar ersetzen? */
    withInventory: boolean;
    templateId: string;
    /** Zauber, die es noch nicht gibt: werden als eigene Zauber ohne Beschreibung angelegt. */
    newSpells: PreparedSpell[];
}

const hasValue = (template: GameTemplate, key: string) => (template.values ?? []).some(v => v.key === key);
const listOf = (template: GameTemplate, key: string) => (template.lists ?? []).find(l => l.key === key);
const entryByEn = (template: GameTemplate, listKey: string, en: string) =>
    (listOf(template, listKey)?.entries ?? []).find(e => labelsOf(e.label).some(l => norm(l) === norm(en)));
const numberOf = (sheet: ComputedSheet, key: string) => Number(sheet.values[key]?.value ?? 0) || 0;

export type ImportUnits = 'auto' | 'ft' | 'm';

/**
 * Längeneinheit des Exports. D&D Beyond schreibt bei metrischer Einstellung Meter, beschriftet sie aber teils weiter mit „ft.“.
 * `auto`: „m“ im Text = Meter; sonst gilt als Meter, wenn keine Bewegungsart 20 erreicht (in Fuß ist Gehen fast immer 25 oder mehr).
 */
export function resolveUnits(ddb: Pick<DdbCharacter, 'speed' | 'speedUnit' | 'speedMax'>, units: ImportUnits): 'ft' | 'm' {
    if (units !== 'auto') return units;
    if (ddb.speedUnit === 'm') return 'm';
    const fastest = Math.max(ddb.speed ?? 0, ddb.speedMax ?? 0);
    return fastest > 0 && fastest < 20 ? 'm' : 'ft';
}

/**
 * Import planen (keine Schreibzugriffe): Charakterdaten, Items mit Ausrüstung, Geld und die Vorschau.
 * `recipes` = Rezepte des Grimoires (Abgleich per Name/Alias), Systemwerte der Treffer über `effectiveItemData`.
 */
export async function planDndBeyondImport(
    db: Queryable, campaignId: string, templateId: string, template: GameTemplate, ddb: DdbCharacter,
    options: { units?: ImportUnits; inventory?: boolean } = {},
): Promise<ImportPlan> {
    const withInventory = options.inventory !== false;
    if (!hasValue(template, 'klasse') || !hasValue(template, 'stufe') || !ABILITIES.every(([, key]) => hasValue(template, key))) {
        throw badRequest('The game template of this campaign does not fit a D&D Beyond import (D&D 5e needed).');
    }
    const language = template.meta.locale ?? 'de';
    const notices: Notice[] = [];
    const checks = new Map<Check['key'], Check>();
    /** Ergebnis des Abgleichs merken; ohne `result` = vollständig zugeordnet. */
    const check = (key: Check['key'], name: string, result?: Check['issues'][number]['result'], match?: string) => {
        const entry = checks.get(key) ?? { key, total: 0, ok: 0, issues: [] };
        entry.total++;
        if (result) entry.issues.push({ name, result, ...(match ? { match } : {}) });
        else entry.ok++;
        checks.set(key, entry);
    };
    const fields: ImportPreview['fields'] = [];
    const catalogs = new Map((template.catalogs ?? []).map(c => [c.key, c]));
    const valueLabel = (key: string) => labelText((template.values ?? []).find(v => v.key === key)?.label, language) || key;
    const data = defaultCharacterData(template);
    data.values ??= {};
    data.lists ??= {};
    data.notes ??= {};
    data.choices = {};
    data.bonuses = [];

    // ------------------------------------------------ Klasse, Stufe, Unterklasse
    const classes = [...ddb.classes].sort((a, b) => b.level - a.level);
    const main = classes[0];
    const level = classes.reduce((sum, c) => sum + c.level, 0) || 1;
    if (classes.length > 1) notices.push({ code: 'multiclass', params: { classes: ddb.classes.map(c => `${c.name} ${c.level}`).join(' / '), main: main.name } });
    const klass = main ? findEntry(catalogs.get('klasse'), main.name) : null;
    for (const other of classes.slice(1)) check('class', `${other.name} ${other.level}`, 'missing');
    if (klass) {
        data.values.klasse = klass.entry.key;
        fields.push({ key: 'klasse', label: valueLabel('klasse'), value: labelText(klass.entry.label, language), original: main.name, status: klass.approx ? 'approx' : 'ok' });
        check('class', main.name, klass.approx ? 'approx' : undefined, klass.approx ? labelText(klass.entry.label, language) : undefined);
    } else {
        fields.push({ key: 'klasse', label: valueLabel('klasse'), value: '', original: main?.name ?? '', status: 'missing' });
        check('class', main?.name || valueLabel('klasse'), main ? 'missing' : 'notInExport');
    }
    data.values.stufe = level;
    fields.push({ key: 'stufe', label: valueLabel('stufe'), value: String(level), status: 'ok' });
    if (hasValue(template, 'ep') && ddb.xp !== null) {
        data.values.ep = ddb.xp;
        fields.push({ key: 'ep', label: valueLabel('ep'), value: String(ddb.xp), status: 'ok' });
    }
    const featureText = `${ddb.features}\n${ddb.actions}`;
    const names = featureNames(featureText);
    const sub = catalogs.get('unterklasse');
    if (sub && klass) {
        const own = sub.entries.filter(e => !e.parent || e.parent === klass.entry.key);
        const byLabel = sub.entries
            .filter(e => !e.parent || e.parent === klass.entry.key)
            .map(e => ({ e, hit: labelsOf(e.label).map(norm).filter(l => l.length >= 4 && (names.has(l) || new RegExp(`(^|\\s)${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(norm(featureText)))) }))
            .filter(x => x.hit.length)
            .sort((a, b) => Math.max(...b.hit.map(h => h.length)) - Math.max(...a.hit.map(h => h.length)))[0];
        // Nennt der Export nur den alten Namen („School of Divination“), verraten die Merkmale die Unterklasse
        const byFeatures = own
            .map(e => ({ e, hits: (e.features ?? []).filter(f => labelsOf(f.label).some(l => names.has(norm(l)))).length }))
            .sort((a, b) => b.hits - a.hits);
        const found = byLabel ?? (byFeatures[0]?.hits && byFeatures[0].hits > (byFeatures[1]?.hits ?? 0) ? byFeatures[0] : undefined);
        if (found) {
            data.values.unterklasse = found.e.key;
            fields.push({ key: 'unterklasse', label: valueLabel('unterklasse'), value: labelText(found.e.label, language), status: 'ok' });
            check('class', labelText(found.e.label, language));
        } else if (level >= 3 && sub.entries.some(e => !e.parent || e.parent === klass.entry.key)) {
            // Ab Stufe 3 hat jede Klasse eine Unterklasse; der Export nennt sie nur über ihre Merkmale
            check('class', valueLabel('unterklasse'), 'notInExport');
        }
    }

    // ------------------------------------------------ Spezies/Abstammung, Hintergrund, Gesinnung
    const lineage = findEntry(catalogs.get('abstammung'), ddb.race);
    const species = lineage && !lineage.approx ? null : findEntry(catalogs.get('spezies'), ddb.race);
    if (lineage && !lineage.approx) {
        data.values.abstammung = lineage.entry.key;
        if (lineage.entry.parent) data.values.spezies = lineage.entry.parent;
        fields.push({ key: 'abstammung', label: valueLabel('abstammung'), value: labelText(lineage.entry.label, language), original: ddb.race, status: 'ok' });
        check('species', ddb.race);
    } else if (species) {
        data.values.spezies = species.entry.key;
        fields.push({ key: 'spezies', label: valueLabel('spezies'), value: labelText(species.entry.label, language), original: ddb.race, status: species.approx ? 'approx' : 'ok' });
        check('species', ddb.race, species.approx ? 'approx' : undefined, species.approx ? labelText(species.entry.label, language) : undefined);
    } else if (ddb.race && hasValue(template, 'spezies')) {
        const allowCustom = catalogs.get('spezies')?.allowCustom;
        if (allowCustom) data.values.spezies = ddb.race;
        fields.push({ key: 'spezies', label: valueLabel('spezies'), value: allowCustom ? ddb.race : '', original: ddb.race, status: allowCustom ? 'custom' : 'missing' });
        check('species', ddb.race, allowCustom ? 'text' : 'missing');
    } else if (hasValue(template, 'spezies')) {
        check('species', valueLabel('spezies'), 'notInExport');
    }
    if (hasValue(template, 'hintergrund') && ddb.background) {
        const bg = findEntry(catalogs.get('hintergrund'), ddb.background);
        const allowCustom = catalogs.get('hintergrund')?.allowCustom;
        if (bg) data.values.hintergrund = bg.entry.key;
        else if (allowCustom) data.values.hintergrund = ddb.background;
        fields.push({
            key: 'hintergrund', label: valueLabel('hintergrund'), value: bg ? labelText(bg.entry.label, language) : allowCustom ? ddb.background : '',
            original: ddb.background, status: bg ? (bg.approx ? 'approx' : 'ok') : allowCustom ? 'custom' : 'missing',
        });
        check('background', ddb.background, bg ? (bg.approx ? 'approx' : undefined) : allowCustom ? 'text' : 'missing', bg?.approx ? labelText(bg.entry.label, language) : undefined);
    } else if (hasValue(template, 'hintergrund')) {
        check('background', valueLabel('hintergrund'), 'notInExport');
    }
    if (hasValue(template, 'gesinnung') && ddb.alignment) data.values.gesinnung = ddb.alignment;

    // ------------------------------------------------ Attribute (vorläufig), Rettungswürfe, Fertigkeiten
    for (const [src, key] of ABILITIES) {
        const score = ddb.abilities[src];
        if (score !== null) data.values[key] = score;
        check('abilities', valueLabel(key), score === null ? 'notInExport' : undefined);
    }
    const saves = listOf(template, 'rettungswuerfe');
    if (saves) {
        const field = (saves.fields ?? []).find(f => f.type === 'choice')?.key ?? 'geuebt';
        data.lists.rettungswuerfe = Object.fromEntries((saves.entries ?? []).filter(e => ddb.saves[e.key]?.proficient).map(e => [e.key, { [field]: 1 }]));
    }
    const skills = listOf(template, 'fertigkeiten');
    if (skills) {
        const field = (skills.fields ?? []).find(f => f.type === 'choice')?.key ?? 'uebung';
        const own: Record<string, Record<string, unknown>> = {};
        const known = new Set<string>();
        for (const [, , en] of SKILLS) {
            const entry = entryByEn(template, 'fertigkeiten', en);
            if (entry && ddb.skills[en]?.prof) own[entry.key] = { [field]: ddb.skills[en].prof };
            if (entry) known.add(entry.key);
            const inExport = ddb.skills[en]?.prof || ddb.skills[en]?.total !== null;
            // Nur melden, was im Export steht: eine Fertigkeit ohne Angabe, die auch die Vorlage nicht kennt, fehlt niemandem
            if (entry || inExport) check('skills', labelText(entry?.label, language) || en, !entry ? 'missing' : inExport ? undefined : 'notInExport');
        }
        // Eigene Fertigkeiten der Vorlage, die D&D Beyond nicht kennt
        for (const entry of skills.entries ?? []) if (!known.has(entry.key)) check('skills', labelText(entry.label, language) || entry.key, 'notInExport');
        data.lists.fertigkeiten = own;
    }

    // ------------------------------------------------ Sprachen, Resistenzen
    // `variants`: weitere Schreibweisen eines Namens (z. B. Mehrzahl); alle passenden Einträge zählen
    const chipsFrom = (listKey: string, raw: string[], checkKey: Check['key'], variants: (name: string) => string[] = name => [name]) => {
        const list = listOf(template, listKey);
        if (!list || !raw.length) return;
        const out: string[] = [];
        for (const name of raw) {
            const found = variants(name).map(v => (list.entries ?? []).find(e => labelsOf(e.label).some(l => norm(l) === norm(v)) || e.key === norm(v)));
            const entries = [...new Set(found.filter((e): e is NonNullable<typeof e> => !!e))];
            if (entries.length) out.push(...entries.map(e => e.key));
            else if (list.allowCustom) out.push(name);
            check(checkKey, name, entries.length ? undefined : list.allowCustom ? 'text' : 'missing');
        }
        data.lists[listKey] = [...new Set(out)];
    };
    chipsFrom('sprachen', ddb.proficiencies.LANGUAGES ?? [], 'languages');
    chipsFrom('waffenuebung', ddb.proficiencies.WEAPONS ?? [], 'weapons', proficiencyVariants);
    chipsFrom('ruestungsuebung', groupArmor(ddb.proficiencies.ARMOR ?? []), 'armor', proficiencyVariants);
    const resist = ddb.defenses.match(/Resistances?\s*[-–:]\s*([^\n;]+)/i)?.[1];
    chipsFrom('resistenzen', resist ? resist.split(',').map(s => s.trim()) : [], 'resistances');

    // ------------------------------------------------ Items + Ausrüstung
    const [recipeRows]: any = await db.execute('SELECT id, name, value, aliases FROM Recipes');
    const recipes = recipeRows as RecipeRow[];
    const planned: PlannedItem[] = ddb.equipment.map(item => {
        const match = matchRecipe(recipes, item.name);
        const recipe = match?.recipe;
        return { name: recipe && !match.base ? recipe.name : item.name, recipeName: recipe?.name ?? null, recipeId: recipe?.id ?? null, quantity: item.quantity, value: recipe?.value ?? 0, equipSlot: null };
    });
    const plannedIds = [...new Set(planned.map(p => p.recipeId).filter((id): id is string => !!id))];
    const itemData = await effectiveItemData(db, campaignId, plannedIds);
    const allowedSlots = await equipSlotsByRecipe(db, campaignId, template, plannedIds);
    const capacity = new Map((template.slots ?? []).map(s => [s.key, s.count ?? 1]));
    const used = new Map<string, number>();
    const weaponNames = new Set(ddb.weapons.flatMap(itemVariants));
    const equipped: EquippedItem[] = [];
    const originalName = (p: PlannedItem) => ddb.equipment[planned.indexOf(p)]?.name ?? p.name;
    const listedWeapon = (p: PlannedItem) => [...itemVariants(originalName(p)), ...itemVariants(p.name)].some(v => weaponNames.has(v));
    // Rüstung zuerst, dann Waffen aus der Angriffsliste, dann der Rest (Schild, Ringe …)
    const rank = (p: PlannedItem) => {
        const allowed = p.recipeId ? allowedSlots.get(p.recipeId) ?? [] : [];
        return allowed.includes('ruestung') ? 0 : listedWeapon(p) ? 1 : 2;
    };
    for (const p of [...planned].sort((a, b) => rank(a) - rank(b))) {
        if (!p.recipeId) continue;
        const d: ItemTemplateData = itemData.get(p.recipeId) ?? {};
        const allowed = allowedSlots.get(p.recipeId) ?? [];
        if (!allowed.length) continue;
        // Waffen nur, wenn D&D Beyond sie als Angriff führt (sonst liegen sie nur im Gepäck)
        if (d.actions?.length && !listedWeapon(p)) continue;
        // erster erlaubter Platz, auf dem noch Raum ist (z. B. zweite Waffe → Nebenhand)
        const slot = allowed.find(key => slotsOccupiedBy(key, d).every(s => !capacity.has(s) || (used.get(s) ?? 0) < (capacity.get(s) ?? 0)));
        if (!slot) continue;
        slotsOccupiedBy(slot, d).forEach(s => used.set(s, (used.get(s) ?? 0) + 1));
        p.equipSlot = slot;
        equipped.push({ id: `plan-${equipped.length}`, name: p.name, recipeId: p.recipeId, slot, data: d });
    }

    // ------------------------------------------------ Auswahlen (Kampfstil, Talente …) aus den Merkmalsnamen
    const choices: ImportPreview['choices'] = [];
    const featList = featNames(ddb.features);
    const pickedLabels: string[] = [];
    const experts = new Set(SKILLS.filter(([, , en]) => ddb.skills[en]?.prof === 2).map(([, , en]) => entryByEn(template, 'fertigkeiten', en)?.key).filter((k): k is string => !!k));
    for (let round = 0; round < 5; round++) {
        const sheetEn = computeSheet(template, data, equipped, 'en');
        const sheetDe = computeSheet(template, data, equipped, language);
        let changed = false;
        for (const choice of sheetEn.choices) {
            if (!choice.active || choice.missing <= 0 || choice.id.startsWith('adv:') || choice.id.startsWith('free:')) continue;
            const de = sheetDe.choices.find(c => c.id === choice.id);
            // Expertise steht im Export an den Fertigkeiten; wiederholbare Einträge nur einmal nehmen (der Name steht auch nur einmal da)
            const expertise = choice.id.endsWith(':expertise');
            const already = new Set(Object.values(data.choices ?? {}).flat());
            const picks = choice.options.filter(o => (expertise ? experts.has(o.key) && !(data.choices![choice.id] ?? []).includes(o.key) : !already.has(o.key) && o.available && [o.label, de?.options.find(x => x.key === o.key)?.label ?? '']
                .flatMap(l => [norm(l), norm(l.replace(/^[^:]+:\s*/, ''))]).some(l => l && (names.has(l) || featList.some(f => norm(f) === l)))))
                .slice(0, choice.missing);
            if (!picks.length) continue;
            data.choices![choice.id] = [...(data.choices![choice.id] ?? []), ...picks.map(p => p.key)];
            pickedLabels.push(...picks.map(p => p.label));
            for (const p of picks) choices.push({ label: `${de?.label ?? choice.label} (${de?.source ?? choice.source})`, value: de?.options.find(x => x.key === p.key)?.label ?? p.label });
            changed = true;
        }
        if (!changed) break;
    }
    // Talente aus dem Abschnitt FEATS, die keiner Auswahl zugeordnet sind → frei vergeben (DM)
    const pool = (template.catalogs ?? []).find(c => c.pool && c.key === 'talente');
    if (pool) {
        const sheet = computeSheet(template, data, equipped, language);
        const taken = new Set(sheet.picks.map(p => p.key));
        const pickedNames = new Set(pickedLabels.flatMap(l => [norm(l), norm(l.replace(/^[^:]+:\s*/, ''))]));
        const free: string[] = [];
        for (const name of featList) {
            const entry = findEntry(pool, name);
            const exact = entry && !entry.approx ? entry.entry.key : null;
            if (exact && !taken.has(exact)) { free.push(exact); taken.add(exact); }
            // Ähnliche Namen werden nicht übernommen; als Auswahl (z. B. Kampfstil) kann das Talent trotzdem schon gesetzt sein
            check('feats', name, exact || pickedNames.has(norm(name)) ? undefined : 'missing');
        }
        if (free.length) {
            data.choices![`free:${pool.key}`] = free;
            for (const key of free) choices.push({ label: labelText(pool.label, language), value: labelText(pool.entries.find(e => e.key === key)?.label, language) || key });
        }
    }

    // ------------------------------------------------ Attribute so setzen, dass das Ergebnis passt (Talente/Spezies rechnen mit)
    for (let round = 0; round < 2; round++) {
        const sheet = computeSheet(template, data, equipped, language);
        for (const [src, key] of ABILITIES) {
            const score = ddb.abilities[src];
            const diff = score === null ? 0 : score - numberOf(sheet, key);
            if (diff) data.values[key] = Number(data.values[key] ?? 10) + diff;
        }
    }
    for (const [src, key] of ABILITIES) fields.push({ key, label: valueLabel(key), value: String(ddb.abilities[src] ?? ''), status: ddb.abilities[src] === null ? 'missing' : 'ok' });

    // ------------------------------------------------ Trefferpunkte, Bewegung, Größe
    const hpResource = (template.resources ?? []).find(r => r.key === 'tp');
    if (hpResource && hasValue(template, 'tp_basis') && ddb.maxHp !== null) {
        data.values.tp_basis = 0;
        const zero = computeSheet(template, data, equipped, language).resources.tp?.max ?? 0;
        data.values.tp_basis = ddb.maxHp - zero;
        data.resources = { ...(data.resources ?? {}), tp: { current: ddb.currentHp ?? ddb.maxHp, ...(ddb.tempHp ? { temp: ddb.tempHp } : {}) } };
        fields.push({ key: 'tp', label: labelText(hpResource.label, language) || 'TP', value: `${ddb.currentHp ?? ddb.maxHp} / ${ddb.maxHp}`, status: 'ok' });
    }
    const units = resolveUnits(ddb, options.units ?? 'auto');
    if (hasValue(template, 'bewegung') && ddb.speed !== null) {
        const target = Math.round((units === 'm' ? ddb.speed : ddb.speed * 0.3) * 10) / 10;
        if (target > 0) {
            const sheet = computeSheet(template, data, equipped, language);
            const diff = target - numberOf(sheet, 'bewegung');
            if (Math.abs(diff) > 0.01) data.values.bewegung = Math.round((Number(data.values.bewegung ?? numberOf(sheet, 'bewegung')) + diff) * 10) / 10;
            fields.push({ key: 'bewegung', label: valueLabel('bewegung'), value: `${String(target).replace('.', language === 'de' ? ',' : '.')} m`, original: ddb.speedText, status: 'ok' });
        } else {
            notices.push({ code: 'speedSkipped', params: { speed: ddb.speedText } });
        }
    }
    // Fliegen/Schwimmen: in den Wert der Vorlage, den sie dafür vorsieht
    for (const [mode, raw] of [['fly', ddb.speedFly], ['swim', ddb.speedSwim]] as const) {
        const key = (template.body?.movement ?? []).find(m => m.mode === mode)?.value;
        if (!key || raw === null || !hasValue(template, key)) continue;
        const target = Math.round((units === 'm' ? raw : raw * 0.3) * 10) / 10;
        const diff = target - numberOf(computeSheet(template, data, equipped, language), key);
        if (Math.abs(diff) > 0.01) data.values[key] = Math.round((Number(data.values[key] ?? 0) + diff) * 10) / 10;
        fields.push({ key, label: valueLabel(key), value: `${String(target).replace('.', language === 'de' ? ',' : '.')} m`, original: ddb.speedText, status: 'ok' });
    }
    // „Medium or Small“: die erste Angabe gilt
    const size = SIZES[norm(ddb.size).split(' ')[0]];
    if (size) {
        const sheet = computeSheet(template, data, equipped, language);
        if (sheet.size.options.includes(size as never)) data.size = size as never;
        else if (sheet.size.size !== size) notices.push({ code: 'sizeMismatch', params: { size: ddb.size, current: sheet.size.size } });
    }

    // ------------------------------------------------ Zauber
    const spellList = (template.lists ?? []).find(l => (l.fields ?? []).some(f => f.type === 'spellRef'));
    const spellPreview: ImportPreview['spells'] = [];
    const newSpells: PreparedSpell[] = [];
    if (spellList && ddb.spells.length) {
        const refField = (spellList.fields ?? []).find(f => f.type === 'spellRef')!.key;
        const flagField = (spellList.fields ?? []).find(f => f.type === 'flag')?.key;
        const entries: Record<string, Record<string, unknown>> = {};
        const custom: StoredSpell[] = (await listSpells(db, templateId)).filter((s: StoredSpell) => s.source === 'custom');
        const known: { key: string; label: unknown }[] = [
            ...(template.spells?.entries ?? []).map(s => ({ key: String(s.key), label: s.label })),
            ...custom.map(s => ({ key: s.key, label: s.data.label ?? s.label })),
        ];
        if (template.spells?.fields?.length) {
            // Was es noch nicht gibt, wird beim Übernehmen als eigener Zauber mit den Werten des Exports angelegt
            const isKnown = (name: string) => known.some(s => labelsOf(s.label).some(l => spellVariants(name).includes(norm(l))));
            const wanted = new Set(ddb.spells.map(s => norm(s.name)));
            const drafts = ddb.allSpells.filter(s => wanted.has(norm(s.name)) && !isKnown(s.name))
                .map(s => spellDraftFromDdb(template, s, main?.name ?? ''));
            const taken: StoredSpell[] = (template.spells.entries ?? []).map(s => ({ key: String(s.key), label: labelText(s.label, language), source: 'template', removedFromTemplate: false, data: { label: s.label } }));
            newSpells.push(...planSpellMerge(template, [...taken, ...custom], drafts).created);
            known.push(...newSpells.map(s => ({ key: s.key, label: s.data.label })));
        }
        const createdKeys = new Set(newSpells.map(s => s.key));
        ddb.spells.forEach((spell, i) => {
            const wanted = spellVariants(spell.name);
            const match = known.find(s => labelsOf(s.label).some(l => wanted.includes(norm(l))));
            check('spells', spell.name, !match ? 'missing' : createdKeys.has(match.key) ? 'created' : undefined);
            spellPreview.push({ name: spell.name, matched: match ? labelText(match.label as TemplateLabel, language) || match.key : null, prepared: spell.prepared });
            if (match && !Object.values(entries).some(e => e[refField] === match.key)) {
                entries[`import_${i}`] = { [refField]: match.key, ...(flagField && spell.prepared ? { [flagField]: true } : {}) };
            }
        });
        data.lists[spellList.key] = entries;
    }

    // ------------------------------------------------ Abweichungen als Boni (Fertigkeiten, Rettungswürfe, RK, Initiative)
    const bonuses: ImportPreview['bonuses'] = [];
    const sheet = computeSheet(template, data, equipped, language);
    const addBonus = (target: string, label: string, diff: number) => {
        if (!diff) return;
        data.bonuses!.push({ id: `import-${target}`, target, op: 'add', value: String(diff), reason: IMPORT_BONUS_REASON, by: 'dm', until: null } satisfies CharacterBonus);
        bonuses.push({ label, value: diff });
    };
    for (const [, , en] of SKILLS) {
        const entry = entryByEn(template, 'fertigkeiten', en);
        const computed = sheet.entries.fertigkeiten?.find(e => e.key === entry?.key);
        const total = ddb.skills[en]?.total;
        if (entry && computed && total !== null && total !== undefined) addBonus(`fertigkeiten.${entry.key}`, computed.label, total - (Number(computed.value) || 0));
    }
    for (const [, , key] of SAVES) {
        const computed = sheet.entries.rettungswuerfe?.find(e => e.key === key);
        const total = ddb.saves[key]?.total;
        if (computed && total !== null && total !== undefined) addBonus(`rettungswuerfe.${key}`, computed.label, total - (Number(computed.value) || 0));
    }
    // Ohne Inventar fehlt die Rüstung von D&D Beyond: als Bonus würde sie doppelt zählen, sobald im Spiel eine angelegt ist
    if (hasValue(template, 'rk') && ddb.ac !== null) {
        if (withInventory) addBonus('rk', valueLabel('rk'), ddb.ac - numberOf(sheet, 'rk'));
        else notices.push({ code: 'acFromGear', params: { ac: String(ddb.ac) } });
    }
    if (hasValue(template, 'ini') && ddb.initiative !== null) addBonus('ini', valueLabel('ini'), ddb.initiative - numberOf(sheet, 'ini'));

    // ------------------------------------------------ Notizen
    const prof = ddb.proficiencies;
    const lostSpells = spellPreview.filter(s => !s.matched).map(s => s.name);
    const noteParts = [
        `# D&D Beyond`,
        ddb.texts.details,
        ...([['Personality', ddb.texts.personality], ['Ideals', ddb.texts.ideals], ['Bonds', ddb.texts.bonds], ['Flaws', ddb.texts.flaws],
            ['Appearance', ddb.texts.appearance], ['Backstory', ddb.texts.backstory], ['Allies & Organizations', ddb.texts.allies],
            ['Armor', (prof.ARMOR ?? []).join(', ')], ['Weapons', (prof.WEAPONS ?? []).join(', ')], ['Tools', (prof.TOOLS ?? []).join(', ')],
            ['Spells not found', lostSpells.join(', ')], ['Defenses', ddb.defenses], ['Speed', ddb.speedText], ['Features & Traits', ddb.features], ['Actions', ddb.actions], ['Notes', ddb.texts.notes]] as [string, string][])
            .filter(([, value]) => value?.trim()).map(([title, value]) => `## ${title}\n${value.trim()}`),
    ].filter(Boolean);
    data.notes.notes = noteParts.join('\n\n').slice(0, 60_000);

    // ------------------------------------------------ Geld
    const gold = ddb.money.gp + ddb.money.pp * 10;
    const silver = ddb.money.sp + ddb.money.ep * 5;
    const money = `${gold},${silver},${ddb.money.cp}`;
    if (withInventory && (ddb.money.pp || ddb.money.ep)) notices.push({ code: 'moneyConverted', params: { pp: String(ddb.money.pp), ep: String(ddb.money.ep) } });

    if (ddb.unpreparedSpells) notices.push({ code: 'unpreparedSpells', params: { n: String(ddb.unpreparedSpells) } });
    if (withInventory && ddb.repeatedItems) notices.push({ code: 'repeatedItems', params: { n: String(ddb.repeatedItems) } });
    const freeItems = planned.filter(p => !p.recipeId).length;
    if (withInventory && freeItems) notices.push({ code: 'freeItems', params: { n: String(freeItems) } });

    const clean = sanitizeCharacterData(template, data, data, { isDm: true });
    const openChoices = computeSheet(template, clean, equipped, language).choices
        .filter(c => c.active && c.missing > 0 && !c.id.startsWith('adv:') && !c.id.startsWith('free:'))
        .map(c => ({ label: c.label, source: c.source, missing: c.missing }));
    return {
        data: clean,
        characterName: ddb.name,
        items: planned,
        money,
        withInventory,
        templateId,
        newSpells,
        preview: {
            source: 'dndbeyond-pdf',
            units,
            inventory: withInventory,
            characterName: ddb.name,
            checks: IMPORT_CHECK_KEYS.map(key => checks.get(key)).filter((c): c is Check => !!c),
            openChoices,
            fields,
            items: planned.map(p => ({ name: ddb.equipment[planned.indexOf(p)]?.name ?? p.name, quantity: p.quantity, recipeName: p.recipeName, equipped: p.equipSlot })),
            money: `${gold} G, ${silver} S, ${ddb.money.cp} C`,
            spells: spellPreview,
            choices,
            bonuses,
            notices,
        },
    };
}

// ============================================================================= Anwenden

/**
 * Import anwenden (in einer Transaktion aufrufen): ersetzt Charakterdaten und Aufstiegs-Historie, mit `withInventory` auch das
 * Hauptinventar (inkl. Geld, Köcher, Ausrüstung) des Spielers. Gruppeninventare bleiben unberührt.
 */
export async function applyCharacterImport(
    conn: PoolConnection, campaignId: string, user: { id: string; name: string }, templateVersion: number, plan: ImportPlan,
    settings: Parameters<typeof saveItem>[4],
): Promise<void> {
    await conn.execute('SELECT userId FROM Characters WHERE userId = ? FOR UPDATE', [user.id]);
    await conn.execute('DELETE FROM CharacterAdvancements WHERE userId = ?', [user.id]);
    await storeSpells(conn, plan.templateId, plan.newSpells);
    // Bleibt das Inventar, bleibt auch vermerkt, welche Startausrüstung schon darin liegt
    const startItems = plan.withInventory ? [] : (await loadCharacterRow(conn, user.id))?.data.startItems ?? [];
    await saveCharacterData(conn, campaignId, user.id, templateVersion, startItems.length ? { ...plan.data, startItems } : plan.data);
    // Name aus dem Export nur, wenn der Spieler noch keinen Charakternamen hat (Wunsch des Users: nie überschreiben)
    if (plan.characterName) {
        await conn.execute("UPDATE Users SET characterName = ? WHERE id = ? AND (characterName IS NULL OR characterName = '')", [plan.characterName.slice(0, 100), user.id]);
    }
    if (!plan.withInventory) return;
    await conn.execute('DELETE FROM InventoryItems WHERE campaignId = ? AND userId = ? AND inventoryName IS NULL', [campaignId, user.id]);
    for (const item of plan.items) {
        const id = await generateId();
        await saveItem(conn, campaignId, user.id, { id, name: item.name, recipeId: item.recipeId, quantity: Math.min(9999, item.quantity), value: item.value ?? 0 }, settings);
        if (item.equipSlot) await conn.execute('UPDATE InventoryItems SET equipSlot = ? WHERE id = ?', [item.equipSlot, id]);
    }
    await conn.execute(
        `INSERT INTO InventoryItems (id, campaignId, userId, recipeId, name, description, quantity, value, isCustom,
            inventoryName, slotNumber, isLocked, isTemporary, isCurrentBackpack, customMetadata)
         VALUES (?, ?, ?, NULL, 'Money', '', 1, ?, 1, NULL, ?, 1, 0, 0, NULL)`,
        [moneyItemId(user.name, campaignId), campaignId, user.id, plan.money, Number(MONEY_ITEM_PREFIX)],
    );
}
