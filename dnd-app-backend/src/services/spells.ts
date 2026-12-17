import { labelText, optionKey, type GameTemplate, type TemplateLabel } from '@tavern/shared';
import type { SpellImportResult } from '@tavern/shared/schemas';
import type { Queryable } from '../db';
import { badRequest, HttpError, notFound } from '../httpError';
import { ensureSpellsImported, listSpells } from './templates';

/**
 * Eigene Zauber einer Vorlage (Tabelle `Spells`, `source = 'custom'`): anlegen, ändern, aus Dateien übernehmen.
 * Sie gelten im ganzen Grimoire für alle Kampagnen mit derselben Vorlage. Zauber der Vorlage selbst sind nicht änderbar.
 * `data.incomplete` kennzeichnet Zauber aus einem Export ohne Beschreibung; nur diese füllt ein späterer Import auf.
 */

export interface SpellDraft { key?: string; label: TemplateLabel; data: Record<string, unknown> }
export interface StoredSpell { key: string; label: string; source: 'template' | 'custom'; removedFromTemplate: boolean; data: Record<string, unknown> }
/** Neuer oder aufgefüllter Zauber, bereit zum Speichern. */
export interface PreparedSpell { key: string; label: string; data: Record<string, unknown> }
export interface TemplateRef { templateId: string; version: number; template: GameTemplate }

/** Höchstzahl eigener Zauber je Vorlage und Grimoire. */
export const MAX_CUSTOM_SPELLS = 5000;

// ============================================================================= Namen

/** Vergleichsform: klein, ohne Akzente, Sonderzeichen als Leerzeichen. */
export const norm = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[’'`]/g, '').replace(/[^a-z0-9äöüß]+/g, ' ').trim();

/** Alle Sprachfassungen eines Namens. */
export const labelsOf = (label: unknown): string[] => {
    if (!label) return [];
    if (typeof label === 'string') return [label];
    return Object.values(label as Record<string, string>).filter(v => typeof v === 'string' && v.trim());
};

/** Zauber, die im SRD ohne den Namen ihres Erfinders stehen, aber anders als nur gekürzt heißen. */
const SPELL_ALIASES: Record<string, string> = {
    'bigbys hand': 'arcane hand', 'mordenkainens sword': 'arcane sword', 'nystuls magic aura': 'arcanists magic aura',
};

/** Name ohne Ritual-Kennzeichen (`Alarm [R]`). */
export const spellName = (name: string) => name.replace(/\s*[[(][A-Z]{1,2}[\])]\s*$/, '').trim();

/** Suchformen eines Zaubernamens: ohne Ritual-Kennzeichen, zusätzlich ohne Namen des Erfinders („Melf's Acid Arrow“ → „acid arrow“). */
export function spellVariants(name: string): string[] {
    const base = norm(spellName(name));
    const srd = SPELL_ALIASES[base] ?? (/^\S+['’]s\s/.test(name) ? base.replace(/^\S+\s+/, '') : base);
    return [...new Set([base, srd])];
}

const slug = (name: string) => name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 50) || 'zauber';

/** Freier Schlüssel: `name`, `name_2`, … */
function freeKey(base: string, taken: { has(key: string): boolean }): string {
    let key = base;
    for (let n = 2; taken.has(key); n++) key = `${base.slice(0, 58)}_${n}`;
    return key;
}

// ============================================================================= Bereinigen

/** Nur Felder der Vorlage, passend zum Typ; Unbekanntes und Leeres fällt weg. */
export function cleanSpellData(template: GameTemplate, raw: Record<string, unknown>): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const field of template.spells?.fields ?? []) {
        const value = raw[field.key];
        if (value === undefined || value === null || value === '') continue;
        if (field.type === 'number') {
            const n = Number(value);
            if (Number.isFinite(n)) out[field.key] = Math.min(field.max ?? n, Math.max(field.min ?? n, n));
        } else if (field.type === 'flag') {
            out[field.key] = value === true || value === 'true' || value === 1;
        } else if (field.type === 'choice') {
            if ((field.options ?? []).some(o => optionKey(o) === String(value))) out[field.key] = String(value);
        } else if (typeof value !== 'object') {
            out[field.key] = String(value).slice(0, field.type === 'longText' ? 20_000 : 500);
        }
    }
    return out;
}

/** Fehlt die Beschreibung (kein Langtext gefüllt)? */
function lacksText(template: GameTemplate, data: Record<string, unknown>): boolean {
    const texts = (template.spells?.fields ?? []).filter(f => f.type === 'longText');
    return texts.length > 0 && !texts.some(f => String(data[f.key] ?? '').trim());
}

function assertSpellList(template: GameTemplate) {
    if (!template.spells?.fields?.length) throw badRequest('The game template of this campaign has no spell list.');
}

// ============================================================================= Zusammenführen

/** Klassen zweier Einträge vereinen (`magier, zauberer`). */
const mergeClasses = (a: unknown, b: unknown) =>
    [...new Set([a, b].flatMap(v => String(v ?? '').split(',')).map(s => s.trim()).filter(Boolean))].join(', ');

/** Feld mit den Klassen eines Zaubers (laut Zugang der Zauberliste im Bogen). */
const classFieldOf = (template: GameTemplate) => {
    const key = (template.lists ?? []).find(l => l.spellAccess)?.spellAccess?.field;
    return (template.spells?.fields ?? []).some(f => f.key === key) ? key : undefined;
};

/**
 * Gleicht neue Zauber mit den vorhandenen ab (Schlüssel oder Name in einer beliebigen Sprache).
 * Vorhandene bleiben unangetastet; nur unvollständige eigene werden aufgefüllt und **behalten ihren Schlüssel** (Charaktere verweisen darauf).
 */
export function planSpellMerge(template: GameTemplate, existing: StoredSpell[], drafts: SpellDraft[]): { created: PreparedSpell[]; updated: PreparedSpell[]; skipped: number } {
    const language = template.meta.locale ?? 'de';
    const classField = classFieldOf(template);
    const byKey = new Map(existing.map(s => [s.key, { ...s }]));
    const byName = new Map<string, StoredSpell>();
    const remember = (spell: StoredSpell) => {
        for (const name of [spell.label, ...labelsOf(spell.data.label)].map(norm)) if (name && !byName.has(name)) byName.set(name, spell);
    };
    byKey.forEach(remember);
    const created = new Map<string, PreparedSpell>();
    const updated = new Map<string, PreparedSpell>();
    let skipped = 0;
    for (const draft of drafts) {
        const label = labelText(draft.label, language).trim().slice(0, 255);
        if (!label) { skipped++; continue; }
        const clean = cleanSpellData(template, draft.data);
        const incomplete = draft.data.incomplete === true || lacksText(template, clean);
        const data: Record<string, unknown> = { ...clean, label: draft.label, ...(incomplete ? { incomplete: true } : {}) };
        const found = (draft.key ? byKey.get(draft.key) : undefined)
            ?? labelsOf(draft.label).flatMap(spellVariants).map(name => byName.get(name)).find(Boolean);
        if (!found) {
            const key = freeKey(draft.key && /^[\w-]{1,64}$/.test(draft.key) ? draft.key : slug(label), byKey);
            const stored: StoredSpell = { key, label, data, source: 'custom', removedFromTemplate: false };
            created.set(key, { key, label, data });
            byKey.set(key, stored);
            remember(stored);
            continue;
        }
        if (found.source !== 'custom' || found.data.incomplete !== true) { skipped++; continue; }
        // Noch ein Export ohne Beschreibung ergänzt nur die Klassen, sonst ersetzt der neue Eintrag den Platzhalter
        const next: Record<string, unknown> = incomplete ? { ...found.data } : { ...data };
        const classes = classField ? mergeClasses(found.data[classField], data[classField]) : '';
        if (classField && classes) next[classField] = classes;
        if (JSON.stringify(next) === JSON.stringify(found.data)) { skipped++; continue; }
        if (!incomplete) found.label = label;
        found.data = next;
        remember(found);
        (created.has(found.key) ? created : updated).set(found.key, { key: found.key, label: found.label, data: next });
    }
    return { created: [...created.values()], updated: [...updated.values()], skipped };
}

/** Speichert eigene Zauber in einem Rutsch; Zauber der Vorlage werden nie überschrieben. */
export async function storeSpells(db: Queryable, templateId: string, spells: PreparedSpell[]): Promise<void> {
    for (let i = 0; i < spells.length; i += 100) {
        const part = spells.slice(i, i + 100);
        await db.execute(
            `INSERT INTO Spells (templateId, spellKey, label, source, removedFromTemplate, data) VALUES ${part.map(() => "(?, ?, ?, 'custom', 0, ?)").join(', ')}
             ON DUPLICATE KEY UPDATE label = IF(source = 'custom', VALUES(label), label), data = IF(source = 'custom', VALUES(data), data)`,
            part.flatMap(s => [templateId, s.key, s.label, JSON.stringify(s.data)]),
        );
    }
}

/** Zauber aus einer Datei übernehmen (in einer Transaktion aufrufen). */
export async function importSpells(db: Queryable, t: TemplateRef, drafts: SpellDraft[]): Promise<SpellImportResult> {
    assertSpellList(t.template);
    await ensureSpellsImported(db, t.templateId, t.version, t.template);
    const existing: StoredSpell[] = await listSpells(db, t.templateId);
    const plan = planSpellMerge(t.template, existing, drafts);
    if (existing.filter(s => s.source === 'custom').length + plan.created.length > MAX_CUSTOM_SPELLS) throw badRequest(`Too many own spells (max. ${MAX_CUSTOM_SPELLS}).`);
    const changed = [...plan.created, ...plan.updated];
    await storeSpells(db, t.templateId, changed);
    return { created: plan.created.length, updated: plan.updated.length, skipped: plan.skipped, incomplete: changed.filter(s => s.data.incomplete === true).length };
}

// ============================================================================= Einzeln bearbeiten

/** Eigenen Zauber anlegen (`key` leer) oder ersetzen. */
export async function saveSpell(db: Queryable, t: TemplateRef, key: string | null, input: { label: TemplateLabel; data: Record<string, unknown> }): Promise<StoredSpell> {
    assertSpellList(t.template);
    await ensureSpellsImported(db, t.templateId, t.version, t.template);
    const existing: StoredSpell[] = await listSpells(db, t.templateId);
    const label = labelText(input.label, t.template.meta.locale ?? 'de').trim().slice(0, 255);
    if (!label) throw badRequest('The spell needs a name.');
    const current = key ? existing.find(s => s.key === key) : undefined;
    if (key && !current) throw notFound('Spell not found.');
    if (current?.source === 'template') throw new HttpError(409, 'Spells of the game template cannot be changed.');
    const names = labelsOf(input.label).map(norm);
    if (existing.some(s => s.key !== key && [s.label, ...labelsOf(s.data.label)].some(l => names.includes(norm(l))))) {
        throw new HttpError(409, 'A spell with this name already exists.');
    }
    if (!key && existing.filter(s => s.source === 'custom').length >= MAX_CUSTOM_SPELLS) throw badRequest(`Too many own spells (max. ${MAX_CUSTOM_SPELLS}).`);
    const clean = cleanSpellData(t.template, input.data);
    const data = { ...clean, label: input.label, ...(input.data.incomplete === true || lacksText(t.template, clean) ? { incomplete: true } : {}) };
    const spell = { key: key ?? freeKey(slug(label), new Set(existing.map(s => s.key))), label, data };
    await storeSpells(db, t.templateId, [spell]);
    return { ...spell, source: 'custom', removedFromTemplate: false };
}

export async function deleteSpell(db: Queryable, templateId: string, key: string): Promise<void> {
    const [rows]: any = await db.execute('SELECT source FROM Spells WHERE templateId = ? AND spellKey = ?', [templateId, key]);
    if (!rows[0]) throw notFound('Spell not found.');
    if (rows[0].source !== 'custom') throw new HttpError(409, 'Spells of the game template cannot be deleted.');
    await db.execute("DELETE FROM Spells WHERE templateId = ? AND spellKey = ? AND source = 'custom'", [templateId, key]);
}

// ============================================================================= Werte aus D&D Beyond

/** Zauber, wie er im PDF-Export steht (englische Werte, keine Beschreibung). */
export interface DdbSpell {
    name: string;
    /** Grad laut Überschrift, 0 = Zaubertrick, `null` = unbekannt. */
    level: number | null;
    sources: string[];
    save: string;
    time: string;
    range: string;
    components: string;
    duration: string;
    page: string;
}

const de = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',');
const scaled = (raw: string, factor: number) => de(Number(raw.replace(/,(?=\d{3}\b)/g, '').replace(',', '.')) * factor);

/** Strecken in Metern wie in der Vorlage (5 ft = 1,5 m, 1 Meile = 1,5 km). Zauber stehen im Export immer in Fuß, auch wenn der Bogen sonst metrisch ist. */
const distances = (raw: string) => raw
    .replace(/(\d+(?:[.,]\d+)?)[\s-]*(?:ft|feet|foot)\b\.?/gi, (_m, n) => `${scaled(n, 0.3)} m`)
    .replace(/(\d+(?:[.,]\d+)?)[\s-]*(?:miles?|mi)\b\.?/gi, (_m, n) => `${scaled(n, 1.5)} km`);

const RANGES: Record<string, string> = { touch: 'Berührung', self: 'Selbst', sight: 'Sicht', unlimited: 'Unbegrenzt', special: 'Speziell', '--': '' };
const AREAS: Record<string, string> = { cube: 'Würfel', sphere: 'Kugel', cone: 'Kegel', line: 'Linie', cylinder: 'Zylinder', emanation: 'Ausstrahlung', square: 'Quadrat', wall: 'Wand' };

/** `120 ft.` → `36 m`, `60 ft./5 ft. Cube` → Reichweite und Wirkungsbereich. */
export function translateRange(raw: string): { range: string; area: string } {
    const [first = '', ...rest] = distances(raw).split('/').map(s => s.trim());
    return {
        range: RANGES[first.toLowerCase()] ?? first,
        area: rest.join(' / ').replace(/\b[a-z]+\b/gi, word => AREAS[word.toLowerCase()] ?? word),
    };
}

/** `1BA` → Bonusaktion; Rituale bekommen „oder Ritual“ (der Export zählt dort teils die 10 Minuten schon dazu: `11m`). */
export function translateTime(raw: string, ritual: boolean): string {
    const m = raw.match(/^(\d+)\s*(BA|A|R|m|h)\b/);
    const count = Number(m?.[1] ?? 1);
    const n = ritual && m?.[2] === 'm' && count > 10 ? count - 10 : count;
    const base = !m ? raw.replace(/^--$/, '') : m[2] === 'A' ? 'Aktion' : m[2] === 'BA' ? 'Bonusaktion' : m[2] === 'R' ? 'Reaktion'
        : m[2] === 'm' ? `${n} ${n === 1 ? 'Minute' : 'Minuten'}` : `${n} ${n === 1 ? 'Stunde' : 'Stunden'}`;
    return base && ritual ? `${base} oder Ritual` : base;
}

const TIME_UNITS: Record<string, [string, string]> = {
    round: ['Runde', 'Runden'], minute: ['Minute', 'Minuten'], hour: ['Stunde', 'Stunden'], day: ['Tag', 'Tage'],
    week: ['Woche', 'Wochen'], month: ['Monat', 'Monate'], year: ['Jahr', 'Jahre'],
};

export function translateDuration(raw: string): { text: string; concentration: boolean } {
    const concentration = /^concentration/i.test(raw);
    const text = raw
        .replace(/^Concentration,?\s*/i, 'Konzentration, ').replace(/^Instantaneous$/i, 'Sofort').replace(/^Special$/i, 'Speziell').replace(/^--$/, '')
        .replace(/until dispelled or triggered/i, 'Bis gebannt oder ausgelöst').replace(/until dispelled/i, 'Bis gebannt')
        .replace(/up to/i, concentration ? 'bis zu' : 'Bis zu')
        .replace(/(\d+)\s+(round|minute|hour|day|week|month|year)s?\b/gi, (_m, n, unit) => `${n} ${TIME_UNITS[String(unit).toLowerCase()][Number(n) === 1 ? 0 : 1]}`)
        .replace(/,\s*$/, '');
    return { text, concentration };
}

const SAVE_KEYS: Record<string, string> = { STR: 'str', DEX: 'ges', CON: 'kon', INT: 'int', WIS: 'wei', CHA: 'cha' };
const SAVE_NAMES: Record<string, string> = { STR: 'Stärke', DEX: 'Geschicklichkeit', CON: 'Konstitution', INT: 'Intelligenz', WIS: 'Weisheit', CHA: 'Charisma' };

/** Zauber aus dem PDF → eigener Zauber mit allen Werten, die der Export nennt. Die Beschreibung fehlt dort immer (`incomplete`). */
export function spellDraftFromDdb(template: GameTemplate, spell: DdbSpell, mainClass: string): SpellDraft {
    const classes = (template.catalogs ?? []).find(c => c.key === 'klasse')?.entries ?? [];
    const keyOf = (name: string) => classes.find(e => labelsOf(e.label).some(l => norm(name) === norm(l)))?.key;
    // Arkaner Ritter und Arkaner Betrüger zaubern mit der Liste des Magiers
    const lists = (spell.sources.length ? spell.sources : [mainClass]).map(keyOf).filter((k): k is string => !!k)
        .map(k => (k === 'kaempfer' || k === 'schurke' ? 'magier' : k));
    const ritual = /\[R\]\s*$/.test(spell.name);
    const name = spellName(spell.name);
    const { range, area } = translateRange(spell.range);
    const { text: duration, concentration } = translateDuration(spell.duration);
    const save = spell.save.match(/^(STR|DEX|CON|INT|WIS|CHA)\b/i)?.[1].toUpperCase();
    const facts = [
        save ? `Rettungswurf: ${SAVE_NAMES[save]}.` : /^[+-]\d/.test(spell.save) ? 'Zauberangriff.' : '',
        area ? `Wirkungsbereich: ${area}.` : '',
        spell.page && spell.page !== '--' ? `Quelle: ${spell.page}.` : '',
    ].filter(Boolean);
    return {
        label: { de: name, en: name },
        data: {
            ...(spell.level === null ? {} : { grad: spell.level }),
            zeitaufwand: translateTime(spell.time, ritual),
            reichweite: range,
            komponenten: (spell.components.toUpperCase().match(/\b[VSM]\b/g) ?? []).map(c => (c === 'S' ? 'G' : c)).join(', '),
            dauer: duration,
            konzentration: concentration,
            ritual,
            ...(save ? { rettung: SAVE_KEYS[save] } : /^[+-]\d/.test(spell.save) ? { angriff: /^touch/i.test(spell.range) ? 'nahkampf' : 'fernkampf' } : {}),
            klassen: [...new Set(lists)].join(', '),
            beschreibung: ['Aus D&D Beyond übernommen, die Beschreibung fehlt noch.', ...facts].join(' '),
            incomplete: true,
        },
    };
}
