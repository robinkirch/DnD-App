import {
    computeSheet, defaultCharacterData, labelText, moneyItemId, MONEY_ITEM_PREFIX, sanitizeCharacterData,
    type CatalogEntry, type CharacterBonus, type CharacterData, type ComputedSheet, type EquippedItem, type GameTemplate, type ItemTemplateData,
    type TemplateCatalog,
} from '@tavern/shared';
import type { characterImportPreviewSchema, z } from '@tavern/shared/schemas';
import type { PoolConnection } from 'mysql2/promise';
import type { Queryable } from '../db';
import { badRequest } from '../httpError';
import { generateId } from '../util';
import { saveItem } from './inventory';
import { effectiveItemData, saveCharacterData, slotsOccupiedBy } from './templates';

/**
 * Charakter-Import aus dem PDF-Export von D&D Beyond (Formularfelder des offiziellen Bogens).
 * Ziel ist eine Vorlage mit den Werten der mitgelieferten D&D-5e-Vorlage (Klasse, Stufe, Attribute, Fertigkeiten …);
 * fehlende Werte werden übersprungen und gemeldet. Rechnen nur mit der Engine: Attribute werden so gesetzt, dass das
 * Ergebnis dem Bogen von D&D Beyond entspricht; verbleibende Abweichungen (Fertigkeiten, RK …) werden sichtbare Boni.
 */

export type ImportPreview = z.output<typeof characterImportPreviewSchema>;
type Notice = ImportPreview['notices'][number];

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
    abilities: Record<string, number>;
    saves: Record<string, { proficient: boolean; total: number | null }>;
    skills: Record<string, { prof: 0 | 1 | 2; total: number | null }>;
    ac: number | null;
    initiative: number | null;
    /** Gehen-Bewegung als Zahl in der Einheit des Exports (Fuß oder Meter, siehe `speedUnit`). */
    speed: number | null;
    /** Einheit laut Text: `m`, `ft` oder unbekannt. */
    speedUnit: 'ft' | 'm' | null;
    speedText: string;
    maxHp: number | null;
    currentHp: number | null;
    tempHp: number | null;
    money: { cp: number; sp: number; ep: number; gp: number; pp: number };
    equipment: { name: string; quantity: number; weight: string }[];
    weapons: string[];
    features: string;
    actions: string;
    proficiencies: Record<string, string[]>;
    defenses: string;
    alignment: string;
    size: string;
    texts: Record<string, string>;
    spells: { name: string; prepared: boolean }[];
}

const num = (raw: string | undefined): number | null => {
    if (raw === undefined) return null;
    const m = raw.replace(/[\s.,](?=\d{3}\b)/g, '').match(/[+-]?\d+/);
    return m ? Number(m[0]) : null;
};
const text = (fields: Record<string, string>, ...keys: string[]) => keys.map(k => fields[k] ?? '').map(v => v.trim()).filter(Boolean).join('\n');

/** Abschnitte `=== NAME ===` eines Textfelds (z. B. Übungen & Sprachen). */
function sections(raw: string): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    let current = '';
    for (const line of raw.split('\n')) {
        const head = line.match(/^\s*===\s*(.+?)\s*===\s*$/);
        if (head) { current = head[1].toUpperCase(); out[current] ??= []; continue; }
        if (current && line.trim()) out[current].push(...line.split(',').map(s => s.trim()).filter(Boolean));
    }
    return out;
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
        equipment.push({ name, quantity: Math.max(1, num(fields[`Eq Qty${i}`]) ?? 1), weight: fields[`Eq Weight${i}`] ?? '' });
    }
    const weapons = ['Wpn Name', ...[2, 3, 4, 5, 6].map(i => `Wpn Name ${i}`)].map(k => fields[k]?.trim()).filter((w): w is string => !!w);
    const spells: DdbCharacter['spells'] = [];
    for (let i = 0; i < 300; i++) {
        const name = fields[`SpellName${i}`]?.trim();
        if (!name) { if (i > 60) break; continue; }
        if (name.startsWith('=')) continue;
        spells.push({ name, prepared: !!fields[`Prepared${i}`]?.trim() });
    }
    const speedText = fields.Speed ?? '';
    const walking = speedText.match(/(\d+(?:[.,]\d+)?)\s*(ft|m)\.?\s*\(Walking\)/i) ?? speedText.match(/(\d+(?:[.,]\d+)?)\s*(ft|m)\b/i);
    return {
        name: (fields.CharacterName ?? '').trim(),
        classes,
        race: (fields.RACE ?? '').trim(),
        background: (fields.BACKGROUND ?? '').trim(),
        xp: num(fields['EXPERIENCE POINTS']),
        abilities: Object.fromEntries(ABILITIES.map(([src]) => [src, num(fields[src]) ?? 10])),
        saves: Object.fromEntries(SAVES.map(([prof, total, key]) => [key, { proficient: !!fields[prof]?.trim(), total: num(fields[total]) }])),
        skills: Object.fromEntries(SKILLS.map(([prof, total, en]) => {
            const mark = (fields[`${prof}Prof`] ?? '').trim().toUpperCase();
            return [en, { prof: mark === 'E' ? 2 : mark ? 1 : 0, total: num(fields[total]) }];
        })),
        ac: num(fields.AC),
        initiative: num(fields.Init),
        speed: walking ? Number(walking[1].replace(',', '.')) : null,
        speedUnit: walking ? (walking[2].toLowerCase() === 'm' ? 'm' : 'ft') : null,
        speedText,
        maxHp: num(fields.MaxHP),
        currentHp: num(fields.CurrentHP),
        tempHp: num(fields.TempHP),
        money: { cp: num(fields.CP) ?? 0, sp: num(fields.SP) ?? 0, ep: num(fields.EP) ?? 0, gp: num(fields.GP) ?? 0, pp: num(fields.PP) ?? 0 },
        equipment,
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
    };
}

// ============================================================================= Zuordnen

/** Vergleichsform: klein, ohne Akzente/Satzzeichen. */
export const norm = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9äöüß]+/g, ' ').trim();

const labelsOf = (label: unknown): string[] => {
    if (!label) return [];
    if (typeof label === 'string') return [label];
    return Object.values(label as Record<string, string>).filter(v => typeof v === 'string' && v.trim());
};

/** Eintrag eines Katalogs per Name (alle Sprachen), sonst Enthalten-Treffer (`approx`). */
function findEntry(catalog: TemplateCatalog | undefined, name: string, filter: (e: CatalogEntry) => boolean = () => true): { entry: CatalogEntry; approx: boolean } | null {
    if (!catalog || !name.trim()) return null;
    const wanted = norm(name);
    const entries = catalog.entries.filter(filter);
    const exact = entries.find(e => e.key === wanted || labelsOf(e.label).some(l => norm(l) === wanted));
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

interface RecipeRow { id: string; name: string; value: unknown; aliases: string | null }

/** Namensvarianten eines Items: „Hide“ ↔ „Hide Armor“, „Potion of Healing (Greater)“ ↔ „Potion of Greater Healing“. */
function itemVariants(name: string): string[] {
    const base = norm(name);
    const out = new Set([base, base.replace(/\s+armor$/, ''), base.replace(/\s+\(.*\)$/, '')]);
    const m = name.match(/^(.*)\s+of\s+(.*?)\s*\((.*)\)$/i);
    if (m) out.add(norm(`${m[1]} of ${m[3]} ${m[2]}`));
    return [...out].filter(Boolean);
}

function matchRecipe(recipes: RecipeRow[], name: string): RecipeRow | null {
    const wanted = itemVariants(name);
    for (const recipe of recipes) {
        const names = [recipe.name, ...String(recipe.aliases ?? '').split(/[,;]/)].map(s => s.trim()).filter(Boolean).flatMap(itemVariants);
        if (names.some(n => wanted.includes(n))) return recipe;
    }
    return null;
}

export interface PlannedItem { name: string; recipeId: string | null; quantity: number; value: unknown; equipSlot: string | null }

export interface ImportPlan {
    preview: ImportPreview;
    data: CharacterData;
    characterName: string;
    items: PlannedItem[];
    /** Geld als `Gold,Silber,Kupfer` (Elektrum/Platin umgerechnet). */
    money: string;
}

const hasValue = (template: GameTemplate, key: string) => (template.values ?? []).some(v => v.key === key);
const listOf = (template: GameTemplate, key: string) => (template.lists ?? []).find(l => l.key === key);
const entryByEn = (template: GameTemplate, listKey: string, en: string) =>
    (listOf(template, listKey)?.entries ?? []).find(e => labelsOf(e.label).some(l => norm(l) === norm(en)));
const numberOf = (sheet: ComputedSheet, key: string) => Number(sheet.values[key]?.value ?? 0) || 0;

export type ImportUnits = 'auto' | 'ft' | 'm';

/**
 * Längeneinheit des Exports. D&D Beyond schreibt bei metrischer Einstellung Meter, beschriftet sie aber teils weiter mit „ft.“.
 * `auto`: „m“ im Text = Meter; sonst gilt eine Gehen-Bewegung unter 10 als Meter (in Fuß sind es mindestens 10–25).
 */
export function resolveUnits(ddb: Pick<DdbCharacter, 'speed' | 'speedUnit'>, units: ImportUnits): 'ft' | 'm' {
    if (units !== 'auto') return units;
    if (ddb.speedUnit === 'm') return 'm';
    return ddb.speed !== null && ddb.speed < 10 ? 'm' : 'ft';
}

/**
 * Import planen (keine Schreibzugriffe): Charakterdaten, Items mit Ausrüstung, Geld und die Vorschau.
 * `recipes` = Rezepte des Grimoires (Abgleich per Name/Alias), Systemwerte der Treffer über `effectiveItemData`.
 */
export async function planDndBeyondImport(
    db: Queryable, campaignId: string, templateId: string, template: GameTemplate, ddb: DdbCharacter,
    options: { units?: ImportUnits } = {},
): Promise<ImportPlan> {
    if (!hasValue(template, 'klasse') || !hasValue(template, 'stufe') || !ABILITIES.every(([, key]) => hasValue(template, key))) {
        throw badRequest('The game template of this campaign does not fit a D&D Beyond import (D&D 5e needed).');
    }
    const language = template.meta.locale ?? 'de';
    const notices: Notice[] = [];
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
    if (klass) {
        data.values.klasse = klass.entry.key;
        fields.push({ key: 'klasse', label: valueLabel('klasse'), value: labelText(klass.entry.label, language), original: main.name, status: klass.approx ? 'approx' : 'ok' });
    } else {
        fields.push({ key: 'klasse', label: valueLabel('klasse'), value: '', original: main?.name ?? '', status: 'missing' });
        notices.push({ code: 'unknownClass', params: { name: main?.name ?? '' } });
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
        const found = sub.entries
            .filter(e => !e.parent || e.parent === klass.entry.key)
            .map(e => ({ e, hit: labelsOf(e.label).map(norm).filter(l => l.length >= 4 && (names.has(l) || new RegExp(`(^|\\s)${l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s|$)`).test(norm(featureText)))) }))
            .filter(x => x.hit.length)
            .sort((a, b) => Math.max(...b.hit.map(h => h.length)) - Math.max(...a.hit.map(h => h.length)))[0];
        if (found) {
            data.values.unterklasse = found.e.key;
            fields.push({ key: 'unterklasse', label: valueLabel('unterklasse'), value: labelText(found.e.label, language), status: 'ok' });
        }
    }

    // ------------------------------------------------ Spezies/Abstammung, Hintergrund, Gesinnung
    const lineage = findEntry(catalogs.get('abstammung'), ddb.race);
    const species = lineage && !lineage.approx ? null : findEntry(catalogs.get('spezies'), ddb.race);
    if (lineage && !lineage.approx) {
        data.values.abstammung = lineage.entry.key;
        if (lineage.entry.parent) data.values.spezies = lineage.entry.parent;
        fields.push({ key: 'abstammung', label: valueLabel('abstammung'), value: labelText(lineage.entry.label, language), original: ddb.race, status: 'ok' });
    } else if (species) {
        data.values.spezies = species.entry.key;
        fields.push({ key: 'spezies', label: valueLabel('spezies'), value: labelText(species.entry.label, language), original: ddb.race, status: species.approx ? 'approx' : 'ok' });
        if (species.approx) notices.push({ code: 'approxSpecies', params: { name: ddb.race, match: labelText(species.entry.label, language) } });
    } else if (ddb.race && hasValue(template, 'spezies')) {
        const allowCustom = catalogs.get('spezies')?.allowCustom;
        if (allowCustom) data.values.spezies = ddb.race;
        fields.push({ key: 'spezies', label: valueLabel('spezies'), value: allowCustom ? ddb.race : '', original: ddb.race, status: allowCustom ? 'custom' : 'missing' });
        notices.push({ code: 'customSpecies', params: { name: ddb.race } });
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
    }
    if (hasValue(template, 'gesinnung') && ddb.alignment) data.values.gesinnung = ddb.alignment;

    // ------------------------------------------------ Attribute (vorläufig), Rettungswürfe, Fertigkeiten
    for (const [src, key] of ABILITIES) data.values[key] = ddb.abilities[src];
    const saves = listOf(template, 'rettungswuerfe');
    if (saves) {
        const field = (saves.fields ?? []).find(f => f.type === 'choice')?.key ?? 'geuebt';
        data.lists.rettungswuerfe = Object.fromEntries((saves.entries ?? []).filter(e => ddb.saves[e.key]?.proficient).map(e => [e.key, { [field]: 1 }]));
    }
    const skills = listOf(template, 'fertigkeiten');
    if (skills) {
        const field = (skills.fields ?? []).find(f => f.type === 'choice')?.key ?? 'uebung';
        const own: Record<string, Record<string, unknown>> = {};
        for (const [, , en] of SKILLS) {
            const entry = entryByEn(template, 'fertigkeiten', en);
            if (entry && ddb.skills[en]?.prof) own[entry.key] = { [field]: ddb.skills[en].prof };
        }
        data.lists.fertigkeiten = own;
    }

    // ------------------------------------------------ Sprachen, Resistenzen
    const chipsFrom = (listKey: string, raw: string[], customNotice: string) => {
        const list = listOf(template, listKey);
        if (!list || !raw.length) return;
        const out: string[] = [];
        for (const name of raw) {
            const entry = (list.entries ?? []).find(e => labelsOf(e.label).some(l => norm(l) === norm(name)) || e.key === norm(name));
            if (entry) out.push(entry.key);
            else if (list.allowCustom) { out.push(name); notices.push({ code: customNotice, params: { name } }); }
        }
        data.lists[listKey] = [...new Set(out)];
    };
    chipsFrom('sprachen', ddb.proficiencies.LANGUAGES ?? [], 'customLanguage');
    const resist = ddb.defenses.match(/Resistances?\s*[-–:]\s*([^\n;]+)/i)?.[1];
    chipsFrom('resistenzen', resist ? resist.split(',').map(s => s.trim()) : [], 'customResistance');

    // ------------------------------------------------ Items + Ausrüstung
    const [recipeRows]: any = await db.execute('SELECT id, name, value, aliases FROM Recipes');
    const recipes = recipeRows as RecipeRow[];
    const planned: PlannedItem[] = ddb.equipment.map(item => {
        const recipe = matchRecipe(recipes, item.name);
        return { name: recipe?.name ?? item.name, recipeId: recipe?.id ?? null, quantity: item.quantity, value: recipe?.value ?? 0, equipSlot: null };
    });
    const itemData = await effectiveItemData(db, campaignId, templateId, [...new Set(planned.map(p => p.recipeId).filter((id): id is string => !!id))]);
    const capacity = new Map((template.slots ?? []).map(s => [s.key, s.count ?? 1]));
    const used = new Map<string, number>();
    const weaponNames = new Set(ddb.weapons.flatMap(itemVariants));
    const equipped: EquippedItem[] = [];
    const originalName = (p: PlannedItem) => ddb.equipment[planned.indexOf(p)]?.name ?? p.name;
    const listedWeapon = (p: PlannedItem) => [...itemVariants(originalName(p)), ...itemVariants(p.name)].some(v => weaponNames.has(v));
    // Rüstung zuerst, dann Waffen aus der Angriffsliste, dann der Rest (Schild, Ringe …)
    const rank = (p: PlannedItem) => {
        const d = p.recipeId ? itemData.get(p.recipeId) : undefined;
        return d?.slot === 'ruestung' ? 0 : listedWeapon(p) ? 1 : 2;
    };
    for (const p of [...planned].sort((a, b) => rank(a) - rank(b))) {
        const d: ItemTemplateData | undefined = p.recipeId ? itemData.get(p.recipeId) : undefined;
        if (!d?.slot) continue;
        // Waffen nur, wenn D&D Beyond sie als Angriff führt (sonst liegen sie nur im Gepäck)
        if (d.actions?.length && !listedWeapon(p)) continue;
        const needs = slotsOccupiedBy(d);
        if (needs.some(slot => (used.get(slot) ?? 0) >= (capacity.get(slot) ?? 0))) continue;
        needs.forEach(slot => used.set(slot, (used.get(slot) ?? 0) + 1));
        p.equipSlot = d.slot;
        equipped.push({ id: `plan-${equipped.length}`, name: p.name, recipeId: p.recipeId, slot: d.slot, data: d });
    }

    // ------------------------------------------------ Auswahlen (Kampfstil, Talente …) aus den Merkmalsnamen
    const choices: ImportPreview['choices'] = [];
    const featList = featNames(ddb.features);
    for (let round = 0; round < 5; round++) {
        const sheetEn = computeSheet(template, data, equipped, 'en');
        const sheetDe = computeSheet(template, data, equipped, language);
        let changed = false;
        for (const choice of sheetEn.choices) {
            if (!choice.active || choice.missing <= 0 || choice.id.startsWith('adv:') || choice.id.startsWith('free:')) continue;
            const de = sheetDe.choices.find(c => c.id === choice.id);
            const picks = choice.options.filter(o => o.available && [o.label, de?.options.find(x => x.key === o.key)?.label ?? '']
                .flatMap(l => [norm(l), norm(l.replace(/^[^:]+:\s*/, ''))]).some(l => l && (names.has(l) || featList.some(f => norm(f) === l))))
                .slice(0, choice.missing);
            if (!picks.length) continue;
            data.choices![choice.id] = [...(data.choices![choice.id] ?? []), ...picks.map(p => p.key)];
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
        const free: string[] = [];
        for (const name of featList) {
            const entry = findEntry(pool, name);
            if (entry && !entry.approx && !taken.has(entry.entry.key)) { free.push(entry.entry.key); taken.add(entry.entry.key); }
            else if (!entry) notices.push({ code: 'unknownFeat', params: { name } });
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
            const diff = ddb.abilities[src] - numberOf(sheet, key);
            if (diff) data.values[key] = Number(data.values[key] ?? 10) + diff;
        }
    }
    for (const [src, key] of ABILITIES) fields.push({ key, label: valueLabel(key), value: String(ddb.abilities[src]), status: 'ok' });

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
    const size = SIZES[norm(ddb.size)];
    if (size) {
        const sheet = computeSheet(template, data, equipped, language);
        if (sheet.size.options.includes(size as never)) data.size = size as never;
        else if (sheet.size.size !== size) notices.push({ code: 'sizeMismatch', params: { size: ddb.size, current: sheet.size.size } });
    }

    // ------------------------------------------------ Zauber
    const spellList = (template.lists ?? []).find(l => (l.fields ?? []).some(f => f.type === 'spellRef'));
    const spellPreview: ImportPreview['spells'] = [];
    if (spellList && ddb.spells.length) {
        const refField = (spellList.fields ?? []).find(f => f.type === 'spellRef')!.key;
        const flagField = (spellList.fields ?? []).find(f => f.type === 'flag')?.key;
        const entries: Record<string, Record<string, unknown>> = {};
        ddb.spells.forEach((spell, i) => {
            const match = (template.spells?.entries ?? []).find(s => labelsOf(s.label).some(l => norm(l) === norm(spell.name)));
            spellPreview.push({ name: spell.name, matched: match ? labelText(match.label, language) || String(match.key) : null, prepared: spell.prepared });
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
    if (hasValue(template, 'rk') && ddb.ac !== null) addBonus('rk', valueLabel('rk'), ddb.ac - numberOf(sheet, 'rk'));
    if (hasValue(template, 'ini') && ddb.initiative !== null) addBonus('ini', valueLabel('ini'), ddb.initiative - numberOf(sheet, 'ini'));

    // ------------------------------------------------ Notizen
    const prof = ddb.proficiencies;
    const noteParts = [
        `# D&D Beyond`,
        ddb.texts.details,
        ...([['Personality', ddb.texts.personality], ['Ideals', ddb.texts.ideals], ['Bonds', ddb.texts.bonds], ['Flaws', ddb.texts.flaws],
            ['Appearance', ddb.texts.appearance], ['Backstory', ddb.texts.backstory], ['Allies & Organizations', ddb.texts.allies],
            ['Armor', (prof.ARMOR ?? []).join(', ')], ['Weapons', (prof.WEAPONS ?? []).join(', ')], ['Tools', (prof.TOOLS ?? []).join(', ')],
            ['Defenses', ddb.defenses], ['Speed', ddb.speedText], ['Features & Traits', ddb.features], ['Actions', ddb.actions], ['Notes', ddb.texts.notes]] as [string, string][])
            .filter(([, value]) => value?.trim()).map(([title, value]) => `## ${title}\n${value.trim()}`),
    ].filter(Boolean);
    data.notes.notes = noteParts.join('\n\n').slice(0, 60_000);

    // ------------------------------------------------ Geld
    const gold = ddb.money.gp + ddb.money.pp * 10;
    const silver = ddb.money.sp + ddb.money.ep * 5;
    const money = `${gold},${silver},${ddb.money.cp}`;
    if (ddb.money.pp || ddb.money.ep) notices.push({ code: 'moneyConverted', params: { pp: String(ddb.money.pp), ep: String(ddb.money.ep) } });

    const freeItems = planned.filter(p => !p.recipeId).length;
    if (freeItems) notices.push({ code: 'freeItems', params: { n: String(freeItems) } });
    const unmatchedSpells = spellPreview.filter(s => !s.matched).length;
    if (unmatchedSpells) notices.push({ code: 'unmatchedSpells', params: { n: String(unmatchedSpells) } });

    const clean = sanitizeCharacterData(template, data, data, { isDm: true });
    return {
        data: clean,
        characterName: ddb.name,
        items: planned,
        money,
        preview: {
            source: 'dndbeyond-pdf',
            units,
            characterName: ddb.name,
            fields,
            items: planned.map(p => ({ name: ddb.equipment[planned.indexOf(p)]?.name ?? p.name, quantity: p.quantity, recipeName: p.recipeId ? p.name : null, equipped: p.equipSlot })),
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
 * Import anwenden (in einer Transaktion aufrufen): ersetzt Charakterdaten, Aufstiegs-Historie und das Hauptinventar
 * (inkl. Geld, Köcher, Ausrüstung) des Spielers. Gruppeninventare bleiben unberührt.
 */
export async function applyCharacterImport(
    conn: PoolConnection, campaignId: string, user: { id: string; name: string }, templateVersion: number, plan: ImportPlan,
    settings: Parameters<typeof saveItem>[4],
): Promise<void> {
    await conn.execute('SELECT userId FROM Characters WHERE userId = ? FOR UPDATE', [user.id]);
    await conn.execute('DELETE FROM CharacterAdvancements WHERE userId = ?', [user.id]);
    await conn.execute('DELETE FROM InventoryItems WHERE campaignId = ? AND userId = ? AND inventoryName IS NULL', [campaignId, user.id]);
    await saveCharacterData(conn, campaignId, user.id, templateVersion, plan.data);
    if (plan.characterName) await conn.execute('UPDATE Users SET characterName = ? WHERE id = ?', [plan.characterName.slice(0, 100), user.id]);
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
