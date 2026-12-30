/**
 * Engine der Spielvorlagen: Charakterbogen berechnen (inkl. Modifikatoren und Herleitung),
 * Vorlage prüfen, Versionen vergleichen, Eingaben bereinigen, Proben/Fortschritt/Aufstieg.
 * Reine Funktionen (kein I/O); Zufall wird übergeben (`DiceRng`).
 */
import { averageDice, isDiceNotation, rollDice, type DiceRng, type DiceRoll } from './dice';
import {
    BUILTIN_FUNCTIONS, evaluateFormula, FormulaError, formulaNumber, formulaReferences, formulaTruthy, lookupTable, parseFormula,
    type FormulaScope, type FormulaValue,
} from './formula';
import {
    BLOCK_TYPES, BLOCK_VARIANTS, BODY_SIZES, ITEM_PROFICIENT_VAR, layoutBands, splitColumnCount, DEFAULT_BODY_SIZE, isBodySize, isMovementMode, labelText, optionKey, optionLabel, parseIcon, TEMPLATE_ICON_MAX,
    type AdvancementStep, type BodySize, type MovementMode, type CatalogChoice, type CatalogEntry, type FeatureEffect, type CatalogFeature, type CatalogItem, type TemplateCatalog, type CampaignTemplateSettings, type CharacterBonus, type CharacterCustomFeature, type CharacterCustomRoll, type CharacterData, type CharacterScalar, type GameTemplate,
    type ItemAction, type ItemSpell, type ItemTemplateData, type ListEntry, type ListField, type Modifier, type ModifierOp, type ProgressionTrack, type TemplateCheck,
    type TemplateList, type TemplateTurnAction, type TemplateTurnOption, type TurnOptionStrike, MAX_CUSTOM_FEATURES, MAX_CUSTOM_ROLLS, type TemplateValue, type LayoutBlock, type TemplateLayout,
} from './types';

// ============================================================================= Hilfen

export const TEMPLATE_KEY_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
export const RESERVED_NAMES = ['roll', 'natural', 'dice', 'successes', 'value', 'bonus', 'target', 'current', 'max', 'temp', 'level', 'true', 'false', 'null', 'and', 'or', 'not', 'in', 'always'];

const num = (v: unknown, fallback = 0): number => {
    if (typeof v === 'number' && Number.isFinite(v)) return v;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
    return fallback;
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface TemplateIndex {
    values: Map<string, TemplateValue>;
    lists: Map<string, TemplateList>;
    resources: Map<string, NonNullable<GameTemplate['resources']>[number]>;
    tables: Map<string, Record<string, number | string>>;
    functions: Map<string, { params: string[]; formula: string }>;
    checks: Map<string, TemplateCheck>;
    tracks: Map<string, ProgressionTrack>;
    catalogs: Map<string, TemplateCatalog>;
}

const indexCache = new WeakMap<GameTemplate, TemplateIndex>();

/** Schneller Zugriff nach `key` (Cache je Vorlagen-Objekt). */
export function indexTemplate(template: GameTemplate): TemplateIndex {
    const cached = indexCache.get(template);
    if (cached) return cached;
    const index: TemplateIndex = {
        values: new Map((template.values ?? []).map(v => [v.key, v])),
        lists: new Map((template.lists ?? []).map(l => [l.key, l])),
        resources: new Map((template.resources ?? []).map(r => [r.key, r])),
        tables: new Map((template.tables ?? []).map(t => [t.key, t.rows])),
        functions: new Map((template.functions ?? []).map(f => [f.key.toLowerCase(), { params: f.params, formula: f.formula }])),
        checks: new Map((template.checks ?? []).map(c => [c.key, c])),
        tracks: new Map((template.progression ?? []).map(p => [p.key, activeTrack(p)])),
        catalogs: new Map((template.catalogs ?? []).map(c => [c.key, c])),
    };
    indexCache.set(template, index);
    return index;
}

/** Standardwert eines Eingabewerts. Auswahl mit Katalog: erster Eintrag, außer eigener Text ist erlaubt (dann leer). */
export function defaultValueOf(def: TemplateValue, catalog?: TemplateCatalog): CharacterScalar {
    if (def.default !== undefined) return def.default;
    switch (def.type ?? 'number') {
        case 'number': return def.min !== undefined ? Math.max(0, def.min) : 0;
        case 'flag': return false;
        case 'choice':
            if (catalog) return !catalog.allowCustom && !catalog.disabled && catalog.entries.length ? catalog.entries[0].key : '';
            return def.options?.length ? optionKey(def.options[0]) : '';
        default: return '';
    }
}

// ============================================================================= Kataloge

/** Katalog zu einem Auswahlwert (gleicher Schlüssel), falls vorhanden. */
export const catalogOf = (template: GameTemplate, valueKey: string): TemplateCatalog | undefined =>
    (template.catalogs ?? []).find(c => c.key === valueKey);

/** Eintrag zu einem gespeicherten Wert: Schlüssel oder (alte Freitexte) Name in einer Sprache, ohne Groß/klein. */
export function catalogEntryFor(catalog: TemplateCatalog | undefined, value: unknown): CatalogEntry | undefined {
    if (!catalog || value === null || value === undefined || value === '') return undefined;
    const text = String(value);
    const byKey = catalog.entries.find(e => e.key === text);
    if (byKey) return byKey;
    const lower = text.trim().toLowerCase();
    return catalog.entries.find(e => {
        const label = e.label;
        const names = typeof label === 'string' ? [label] : Object.values(label ?? {});
        return names.some(n => typeof n === 'string' && n.trim().toLowerCase() === lower);
    });
}

/** Auswahl-Optionen eines Werts: Einträge des Katalogs (eingeschaltet) oder `options`. */
export function valueOptions(template: GameTemplate, def: TemplateValue): { key: string; label?: TemplateLabelLike; icon?: string; parent?: string }[] {
    const catalog = catalogOf(template, def.key);
    if (catalog) return catalog.entries.map(e => ({ key: e.key, label: e.label, icon: e.icon, parent: e.parent }));
    return (def.options ?? []).map(o => (typeof o === 'object' ? { key: o.key, label: o.label, icon: o.icon } : { key: String(o), label: String(o) }));
}
type TemplateLabelLike = CatalogEntry['label'];

export interface SelectedCatalogEntry {
    catalog: TemplateCatalog;
    /** gespeicherter Wert (Schlüssel oder eigener Text) */
    value: string;
    entry?: CatalogEntry;
    /** Eintrag gehört zu einem anderen Eltern-Eintrag (z. B. Unterklasse einer anderen Klasse) → wirkt nicht. */
    parentMismatch: boolean;
}

/** Gewählte Einträge aller eingeschalteten Kataloge (in Reihenfolge der Vorlage). */
export function selectedCatalogEntries(template: GameTemplate, data: CharacterData): SelectedCatalogEntry[] {
    const result: SelectedCatalogEntry[] = [];
    const idx = indexTemplate(template);
    const stored = (key: string) => {
        const v = data.values?.[key];
        const def = idx.values.get(key);
        return v === undefined || v === null ? String(def?.default ?? '') : String(v);
    };
    for (const catalog of template.catalogs ?? []) {
        if (catalog.disabled || catalog.pool) continue;
        const value = stored(catalog.key);
        const entry = catalogEntryFor(catalog, value);
        let parentMismatch = false;
        if (entry?.parent && catalog.parent) {
            const parentCatalog = idx.catalogs.get(catalog.parent);
            const parentEntry = parentCatalog && !parentCatalog.disabled ? catalogEntryFor(parentCatalog, stored(catalog.parent)) : undefined;
            parentMismatch = parentEntry?.key !== entry.parent;
        }
        result.push({ catalog, value, entry, parentMismatch });
    }
    return result;
}

export interface CharacterSize {
    size: BodySize;
    /** Wählbare Größen; leer = fest vorgegeben. */
    options: BodySize[];
    /** Eintrag, der die Größe vorgibt (Name), null = Standard. */
    source: string | null;
}

/**
 * Körpergröße eines Charakters: Der gewählte Eintrag im Katalog `body.sizeCatalog` gibt sie vor (bei mehreren wählt der
 * Charakter, sonst die erste). Kein Größen-Katalog, eigener Text oder Eintrag ohne Größe → frei wählbar, Standard mittelgroß.
 */
export function characterSize(template: GameTemplate, data: CharacterData, language = 'de'): CharacterSize {
    const catalogKey = template.body?.sizeCatalog;
    const selected = catalogKey ? selectedCatalogEntries(template, data).find(s => s.catalog.key === catalogKey) : undefined;
    const from = selected?.entry && !selected.parentMismatch && selected.entry.sizes?.some(isBodySize) ? selected.entry : undefined;
    const chosen = isBodySize(data.size) ? data.size : undefined;
    if (!from) return { size: chosen ?? DEFAULT_BODY_SIZE, options: [...BODY_SIZES], source: null };
    const sizes = from.sizes!.filter(isBodySize);
    const size = chosen && sizes.includes(chosen) ? chosen : sizes[0];
    return { size, options: sizes.length > 1 ? sizes : [], source: labelText(from.label, language) || from.key };
}

export interface CharacterMovement {
    mode: MovementMode;
    /** Wert der Vorlage (z. B. `flug`). */
    value: string;
    /** Berechnete Geschwindigkeit. */
    speed: number;
    /** Schalter an (nur möglich, solange `speed` > 0). */
    active: boolean;
}

/** Bewegungsarten mit Schalter, die der Charakter gerade kann (Wert > 0). */
export function characterMovement(template: GameTemplate, data: CharacterData, values: Record<string, ComputedValue>): CharacterMovement[] {
    const on = new Set((data.movement ?? []).filter(isMovementMode));
    const result: CharacterMovement[] = [];
    for (const m of template.body?.movement ?? []) {
        if (!isMovementMode(m.mode) || result.some(r => r.mode === m.mode)) continue;
        const speed = num(values[m.value]?.value);
        if (speed > 0) result.push({ mode: m.mode, value: m.value, speed, active: on.has(m.mode) });
    }
    return result;
}

/** Schlüssel für „hat sich bewegt“, wenn die Karte keinen Maßstab hat (sonst misst die App den Weg). */
export const TURN_MOVE = 'move';

const DEFAULT_TURN_ACTIONS: TemplateTurnAction[] = [
    { key: 'aktion', label: { de: 'Aktion', en: 'Action' }, icon: 'lucide:swords' },
    { key: 'bonusaktion', label: { de: 'Bonusaktion', en: 'Bonus action' }, icon: 'lucide:sparkles' },
    { key: 'reaktion', label: { de: 'Reaktion', en: 'Reaction' }, icon: 'lucide:shield', anytime: true },
];
const SPEED_KEYS = ['bewegung', 'geschwindigkeit', 'speed', 'movement'];

/**
 * Zug im Kampf laut Vorlage. Vorlagen ohne `combat` (ältere Versionen, eigene): Standard-Aktionen und als Strecke ein Wert namens
 * `bewegung`/`speed`, aber nur, wenn seine Beschriftung die Einheit nennt („(m)“ oder „(ft)“).
 */
export function turnRulesOf(template: GameTemplate): { speed: { value: string; unit: 'm' | 'ft' } | null; actions: TemplateTurnAction[] } {
    const { combat } = template;
    if (combat) {
        return { speed: combat.speed?.value ? { value: combat.speed.value, unit: combat.speed.unit === 'ft' ? 'ft' : 'm' } : null, actions: combat.actions ?? DEFAULT_TURN_ACTIONS };
    }
    let speed: { value: string; unit: 'm' | 'ft' } | null = null;
    for (const v of template.values) {
        if (!SPEED_KEYS.includes(v.key) || (v.type ?? 'number') !== 'number') continue;
        const unit = /\((m|ft)\)/.exec(typeof v.label === 'string' ? v.label : Object.values(v.label ?? {}).join(' '))?.[1];
        if (unit) { speed = { value: v.key, unit: unit as 'm' | 'ft' }; break; }
    }
    return { speed, actions: DEFAULT_TURN_ACTIONS };
}

/** Strecke je Zug: Wert der Vorlage, mit eingeschaltetem Fliegen/Schwimmen der höhere Wert. null = die Vorlage kennt keine. */
export function characterSpeed(template: GameTemplate, data: CharacterData, values: Record<string, ComputedValue>): { distance: number; unit: 'm' | 'ft' } | null {
    const { speed } = turnRulesOf(template);
    if (!speed || !values[speed.value]) return null;
    const active = characterMovement(template, data, values).filter(m => m.active).map(m => m.speed);
    return { distance: Math.max(0, num(values[speed.value].value), ...active), unit: speed.unit };
}

/** Sichtweite des Charakters laut Vorlage (`body.sight`); null = die Vorlage legt keine fest. */
export function characterSight(template: GameTemplate, values: Record<string, ComputedValue>): { distance: number; unit: 'm' | 'ft' } | null {
    const sight = template.body?.sight;
    if (!sight?.value) return null;
    const distance = num(values[sight.value]?.value);
    return distance > 0 ? { distance, unit: sight.unit === 'ft' ? 'ft' : 'm' } : null;
}

/** Dunkelsicht des Charakters laut Vorlage (`body.darkvision`, 0 = keine); null = die Vorlage kennt keine. */
export function characterDarkvision(template: GameTemplate, values: Record<string, ComputedValue>): { distance: number; unit: 'm' | 'ft' } | null {
    const darkvision = template.body?.darkvision;
    if (!darkvision?.value) return null;
    return { distance: Math.max(0, num(values[darkvision.value]?.value)), unit: darkvision.unit === 'ft' ? 'ft' : 'm' };
}

// ============================================================================= Auswahlen (Talente, Kampfstil, Expertise …)

/** Präfixe der Auswahl-IDs in `CharacterData.choices` (siehe dort). */
export const CHOICE_ADV_PREFIX = 'adv:';
export const CHOICE_FREE_PREFIX = 'free:';
const CHOICE_LEGACY_PREFIX = 'legacy:';
const MAX_CHOICE_DEPTH = 4;
const CHOICE_ID_PATTERN = /^[A-Za-z0-9_:#>.-]{1,400}$/;
const CHOICE_KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

const andIf = (a?: string, b?: string): string | undefined => (a && b ? `(${a}) and (${b})` : a || b || undefined);

/** Wie weit die App ein Merkmal/einen Eintrag rechnet (explizit oder aus den Modifikatoren abgeleitet). */
export function featureEffect(item: { effect?: FeatureEffect; modifiers?: Modifier[]; features?: CatalogFeature[]; choose?: CatalogChoice; grant?: unknown }): FeatureEffect {
    if (item.effect) return item.effect;
    const parts: FeatureEffect[] = [];
    if ((item.modifiers?.length ?? 0) > 0) parts.push('auto');
    for (const f of item.features ?? []) parts.push(featureEffect(f));
    if (item.choose?.options?.length) parts.push(item.choose.options.some(o => featureEffect(o) !== 'manual') ? 'auto' : 'manual');
    else if (item.choose || item.grant) parts.push('auto');
    if (!parts.length) return 'manual';
    if (parts.every(e => e === 'auto')) return 'auto';
    if (parts.every(e => e === 'manual')) return 'manual';
    return 'partial';
}

export interface ChoicePick {
    /** Auswahl bzw. Vergabe, in der der Eintrag steht */
    id: string;
    index: number;
    /** Auswahl-Katalog; leer = feste Option der Auswahl */
    catalog?: string;
    entry: CatalogEntry;
    /** Bedingung (Merkmal ab Stufe …, Aufstieg ab Stufe …) */
    if?: string;
    /** Herkunft für die Anzeige (z. B. „Kämpfer: Kampfstil“) */
    source: string;
    granted: boolean;
    depth: number;
}

export interface ChoiceSite {
    id: string;
    choose: CatalogChoice;
    feature: CatalogFeature;
    if?: string;
    /** Eintrag, zu dem das Merkmal gehört (z. B. „Kämpfer“) */
    source: string;
    depth: number;
}

function choiceOptionsOf(idx: TemplateIndex, choose: CatalogChoice): { catalog?: string; entry: CatalogEntry }[] {
    if (choose.options?.length) return choose.options.map(entry => ({ entry }));
    const catalog = choose.catalog ? idx.catalogs.get(choose.catalog) : undefined;
    if (!catalog || catalog.disabled) return [];
    const categories = choose.categories?.length ? new Set(choose.categories) : null;
    return catalog.entries.filter(e => !categories || (e.category && categories.has(e.category))).map(entry => ({ catalog: catalog.key, entry }));
}

function choiceOptionFor(idx: TemplateIndex, choose: CatalogChoice, key: string): { catalog?: string; entry: CatalogEntry } | undefined {
    if (choose.options?.length) {
        const entry = choose.options.find(o => o.key === key);
        return entry ? { entry } : undefined;
    }
    // Gespeicherte Wahl gilt auch, wenn sich die Kategorie-Filter später ändern
    const catalog = choose.catalog ? idx.catalogs.get(choose.catalog) : undefined;
    const entry = catalog && !catalog.disabled ? catalog.entries.find(e => e.key === key) : undefined;
    return entry ? { catalog: catalog!.key, entry } : undefined;
}

const storedChoice = (data: CharacterData, id: string): string[] => {
    const raw = data.choices?.[id];
    return Array.isArray(raw) ? raw.filter((k): k is string => typeof k === 'string') : [];
};

/**
 * Alle Auswahlen und gewählten/vergebenen Einträge eines Charakters: Merkmale gewählter Katalog-Einträge (rekursiv in
 * gewählten Talenten …), Talente aus Aufstiegen, frei hinzugefügte und alte Chips gleichen Schlüssels (vor 0.52).
 */
export function walkChoices(template: GameTemplate, data: CharacterData, language = 'de'): { picks: ChoicePick[]; sites: ChoiceSite[] } {
    const idx = indexTemplate(template);
    const picks: ChoicePick[] = [];
    const sites: ChoiceSite[] = [];
    const name = (entry: CatalogEntry) => labelText(entry.label, language) || entry.key;
    const visit = (entry: CatalogEntry, prefix: string, cond: string | undefined, source: string, depth: number) => {
        if (depth > MAX_CHOICE_DEPTH) return;
        for (const f of entry.features ?? []) {
            const fif = andIf(cond, f.if || undefined);
            const id = prefix + f.key;
            const fsource = `${source}: ${labelText(f.label, language) || f.key}`;
            if (f.grant) {
                const catalog = idx.catalogs.get(f.grant.catalog);
                if (catalog && !catalog.disabled) {
                    f.grant.entries.forEach((key, i) => {
                        const granted = catalog.entries.find(e => e.key === key);
                        if (!granted) return;
                        picks.push({ id, index: i, catalog: catalog.key, entry: granted, if: fif, source, granted: true, depth });
                        visit(granted, `${id}#${i}>`, fif, name(granted), depth + 1);
                    });
                }
            }
            if (f.choose) {
                sites.push({ id, choose: f.choose, feature: f, if: fif, source, depth });
                storedChoice(data, id).forEach((key, i) => {
                    const found = choiceOptionFor(idx, f.choose!, key);
                    if (!found) return;
                    picks.push({ id, index: i, catalog: found.catalog, entry: found.entry, if: fif, source: fsource, granted: false, depth });
                    visit(found.entry, `${id}#${i}>`, fif, name(found.entry), depth + 1);
                });
            }
        }
    };
    for (const selected of selectedCatalogEntries(template, data)) {
        if (!selected.entry || selected.parentMismatch) continue;
        visit(selected.entry, `${selected.catalog.key}:${selected.entry.key}:`, undefined, name(selected.entry), 0);
    }
    for (const id of Object.keys(data.choices ?? {})) {
        let catalogKey: string | undefined;
        let cond: string | undefined;
        let source: string;
        if (id.startsWith(CHOICE_ADV_PREFIX)) {
            const [, trackKey, level, cat] = id.split(':');
            const track = idx.tracks.get(trackKey);
            catalogKey = cat;
            cond = track?.level && Number.isFinite(Number(level)) ? `${track.level} >= ${Number(level)}` : undefined;
            source = `${labelText(track?.label, language) || trackKey} ${level}`;
        } else if (id.startsWith(CHOICE_FREE_PREFIX)) {
            catalogKey = id.slice(CHOICE_FREE_PREFIX.length);
            source = '';
        } else continue;
        const catalog = catalogKey ? idx.catalogs.get(catalogKey) : undefined;
        if (!catalog?.pool || catalog.disabled) continue;
        storedChoice(data, id).forEach((key, i) => {
            const entry = catalog.entries.find(e => e.key === key);
            if (!entry) return;
            picks.push({ id, index: i, catalog: catalog.key, entry, if: cond, source: source || labelText(catalog.label, language) || catalog.key, granted: false, depth: 0 });
            visit(entry, `${id}#${i}>`, cond, name(entry), 1);
        });
    }
    // Alte Chips (Talent frei in „Merkmale & Talente“ eingetragen) zählen als frei gewählt
    for (const catalog of template.catalogs ?? []) {
        if (!catalog.pool || catalog.disabled || !catalog.featureList) continue;
        const list = idx.lists.get(catalog.featureList);
        if (list?.type !== 'chips') continue;
        const id = `${CHOICE_LEGACY_PREFIX}${list.key}`;
        chipsOf(list, data).forEach((key, i) => {
            const entry = catalog.entries.find(e => e.key === key);
            if (!entry) return;
            picks.push({ id, index: i, catalog: catalog.key, entry, source: labelText(catalog.label, language) || catalog.key, granted: false, depth: 0 });
            visit(entry, `${id}#${i}>`, undefined, name(entry), 1);
        });
    }
    return { picks, sites };
}

export interface ChoiceFeatureInfo {
    key: string;
    label: string;
    description: string;
    effect: FeatureEffect;
}

export interface ChoiceOptionInfo {
    key: string;
    label: string;
    description: string;
    effect: FeatureEffect;
    icon?: string;
    category?: string;
    /** Voraussetzung (Formel) */
    requires?: string;
    features: ChoiceFeatureInfo[];
}

export interface ComputedChoiceOption extends ChoiceOptionInfo {
    available: boolean;
    /** `taken` = schon gewählt (nicht wiederholbar), `requires` = Voraussetzung nicht erfüllt, `max` = Höchstzahl erreicht */
    reason?: 'taken' | 'requires' | 'max';
}

export interface ComputedChoice {
    id: string;
    /** Name der Auswahl (z. B. „Kampfstil“) */
    label: string;
    /** Merkmal mit Beschreibung */
    featureLabel: string;
    featureDescription: string;
    /** Eintrag, zu dem das Merkmal gehört (z. B. „Kämpfer“) */
    source: string;
    active: boolean;
    count: number;
    maxPer: number;
    optional: boolean;
    depth: number;
    picked: (ChoiceOptionInfo & { index: number })[];
    options: ComputedChoiceOption[];
    /** fehlende Wahlen (nur aktive) */
    missing: number;
}

export interface ComputedPick extends ChoiceOptionInfo {
    id: string;
    index: number;
    catalog?: string;
    source: string;
    granted: boolean;
    active: boolean;
}

const optionInfo = (entry: CatalogEntry, language: string): ChoiceOptionInfo => ({
    key: entry.key,
    label: labelText(entry.label, language) || entry.key,
    description: labelText(entry.description, language),
    effect: featureEffect(entry),
    ...(typeof entry.icon === 'string' ? { icon: entry.icon } : {}),
    ...(entry.category ? { category: entry.category } : {}),
    ...(entry.requires ? { requires: entry.requires } : {}),
    features: (entry.features ?? []).map(f => ({
        key: f.key, label: labelText(f.label, language) || f.key, description: labelText(f.description, language), effect: featureEffect(f),
    })),
});

/** Optionen einer Auswahl mit Verfügbarkeit (Voraussetzung, schon gewählt, Höchstzahl). */
function choiceOptions(
    idx: TemplateIndex, choose: CatalogChoice, stored: string[], pickCount: Map<string, number>, holds: (formula: string) => boolean, language: string,
): ComputedChoiceOption[] {
    const maxPer = choose.maxPer ?? 1;
    return choiceOptionsOf(idx, choose).map(({ catalog, entry }) => {
        const here = stored.filter(k => k === entry.key).length;
        const elsewhere = catalog ? (pickCount.get(`${catalog}.${entry.key}`) ?? 0) - here : 0;
        let reason: ComputedChoiceOption['reason'];
        if (catalog && !entry.repeatable && elsewhere > 0) reason = 'taken';
        else if (here >= maxPer && !(entry.repeatable && catalog)) reason = 'max';
        else if (entry.requires && !holds(entry.requires)) reason = 'requires';
        return { ...optionInfo(entry, language), available: !reason, ...(reason ? { reason } : {}) };
    });
}

/** Startausrüstung, die ein Charakter noch übernehmen kann (`<katalog>:<eintrag>` noch nicht in `startItems`). */
export function pendingStartItems(template: GameTemplate, data: CharacterData, language = 'de'): { id: string; source: string; items: CatalogItem[] }[] {
    const done = new Set(data.startItems ?? []);
    return selectedCatalogEntries(template, data)
        .filter(s => s.entry && !s.parentMismatch && (s.entry.items?.length ?? 0) > 0 && !done.has(`${s.catalog.key}:${s.entry.key}`))
        .map(s => ({ id: `${s.catalog.key}:${s.entry!.key}`, source: labelText(s.entry!.label, language) || s.entry!.key, items: s.entry!.items! }));
}

/** Neuer Charakter: Standardwerte aus der Vorlage. */
export function defaultCharacterData(template: GameTemplate): CharacterData {
    const values: Record<string, CharacterScalar> = {};
    for (const def of template.values ?? []) if (def.kind === 'input') values[def.key] = defaultValueOf(def, catalogOf(template, def.key));
    const lists: Record<string, unknown> = {};
    for (const list of template.lists ?? []) {
        if (list.type === 'pairs') {
            lists[list.key] = Object.fromEntries((list.entries ?? []).map(e => [e.key, { left: num(e.default, Math.floor((list.sum ?? 20) / 2)) }]));
        } else if (list.type === 'table' || list.type === 'chips') {
            lists[list.key] = [];
        } else {
            lists[list.key] = {};
        }
    }
    return { values, lists, resources: {}, bonuses: [], notes: {}, progression: {} };
}

// ============================================================================= Bogen berechnen

export interface EquippedItem {
    id: string;
    name: string;
    recipeId?: string | null;
    slot: string;
    data: ItemTemplateData;
    /** Verbrauchte Ladungen (`InventoryItems.chargesUsed`). */
    chargesUsed?: number;
}

export interface DerivationPart {
    op: 'base' | ModifierOp;
    value: CharacterScalar;
    /** Quelle (Item-Name, Bonus-Grund, Chip) – bei `base` die Formel. */
    source?: string;
}

export interface ComputedValue {
    value: CharacterScalar;
    parts: DerivationPart[];
    error?: string;
}

export interface ComputedEntry extends ComputedValue {
    key: string;
    label: string;
    custom: boolean;
    check: boolean;
    fields: Record<string, unknown>;
}

export interface ComputedPair {
    key: string;
    leftLabel: string;
    rightLabel: string;
    left: number;
    right: number;
    check: boolean;
    checkRight: boolean;
    parts: DerivationPart[];
}

export interface ComputedSheet {
    values: Record<string, ComputedValue>;
    entries: Record<string, ComputedEntry[]>;
    pairs: Record<string, ComputedPair[]>;
    tables: Record<string, Record<string, unknown>[]>;
    chips: Record<string, ComputedChip[]>;
    resources: Record<string, { current: number; max: number; temp: number; error?: string }>;
    /** Ziel (Wert/Eintrag) → Variante der Probe aus Modifikatoren (z. B. Nachteil). */
    variants: Record<string, string>;
    /** Ziel → alle wirkenden Varianten mit Quelle (z. B. Nachteil durch „Kettenhemd“); `variants` nimmt davon die letzte. */
    variantSources: Record<string, { value: string; source: string }[]>;
    /**
     * Was jeder berechnete Wert beim Rechnen gelesen hat: Ziel (`<wert>`, `<liste>.<eintrag>`, Ressource) → direkt
     * gelesene Ziele. Grundlage für Herleitung über mehrere Stufen und das Hervorheben betroffener Werte.
     */
    deps: Record<string, string[]>;
    /** Eingeschaltete Kataloge: gewählter Eintrag mit Beschreibung und Merkmalen (Schlüssel = Wert). */
    catalogs: Record<string, ComputedCatalog>;
    /** Körpergröße (siehe `characterSize`). */
    size: CharacterSize;
    movement: CharacterMovement[];
    /** Auswahlen an Merkmalen (Kampfstil, Expertise, Talente …) mit Optionen */
    choices: ComputedChoice[];
    /** Gewählte und vergebene Einträge (Talente, Optionen) */
    picks: ComputedPick[];
    /** Offene Pflicht-Auswahlen (aktive, nicht freiwillige, mit wählbaren Optionen) */
    pendingChoices: number;
    /** `<auswahl-katalog>.<eintrag>` → Anzahl (auch als Formel-Name) */
    pickCounts: Record<string, number>;
    /** Geltende Merkmale und gewählte Einträge, die im Zug etwas kosten (`turn`) */
    turnFeatures: ComputedTurnFeature[];
    /** Eigene Merkmale des Charakters (bereinigt, wie gespeichert), für Würfe `type: 'custom'` */
    customFeatures: CharacterCustomFeature[];
    /** Belegte Ausrüstungsplätze (Formel-Name `slot.<platz>` = 1) */
    slots: string[];
    /** Ausgerüstete Items mit Übungsbedingung → geübt ja/nein (ohne Bedingung fehlt das Item = geübt) */
    itemProficiency?: Record<string, boolean>;
    errors: { path: string; message: string }[];
}

/** Merkmal mit Kosten im Zug: `turn` = Schlüssel der Aktionen (`combat.actions`). */
export interface ComputedTurnFeature {
    turn: string[]; extraTurn?: string[]; key: string; label: string; source: string; description: string; effect: FeatureEffect;
    /** Eigenes Merkmal (`CharacterData.customFeatures`): seine ID */
    custom?: string;
}

export interface ComputedChip {
    key: string;
    label: string;
    source?: string;
    /** Beschreibung (Merkmal, Talent) */
    description?: string;
    effect?: FeatureEffect;
    /** Auswahlen, die zu diesem Chip gehören (für die Details) */
    choiceIds?: string[];
    /** Eigenes Merkmal (`CharacterData.customFeatures`): seine ID */
    custom?: string;
}

export interface ComputedCatalog {
    /** Schlüssel des gewählten Eintrags, `null` = nichts gewählt oder eigener Text */
    key: string | null;
    value: string;
    label: string;
    custom: boolean;
    icon?: string;
    description: string;
    parentMismatch: boolean;
    /** `if` = Bedingung zur Anzeige (z. B. `stufe >= 3`), `choiceId` = Auswahl an diesem Merkmal */
    features: { key: string; label: string; description: string; active: boolean; if?: string; effect: FeatureEffect; choiceId?: string }[];
    items: CatalogItem[];
}

interface ActiveModifier extends Modifier {
    source: string;
    /** Bedingung (Formel), z. B. Merkmal ab Stufe 3 */
    if?: string;
    /** Item-Modifikator, der nur mit (`want`) bzw. ohne Übung im Item wirkt (Formel = `ItemTemplateData.proficient`) */
    needs?: { formula: string; want: boolean };
}

/** Einträge einer `entries`-Liste: Vorlage + eigene Einträge des Charakters. */
function entriesOf(list: TemplateList, data: CharacterData): { key: string; templateEntry?: ListEntry; stored: Record<string, unknown> }[] {
    const stored = isRecord(data.lists?.[list.key]) ? data.lists[list.key] as Record<string, unknown> : {};
    const result: { key: string; templateEntry?: ListEntry; stored: Record<string, unknown> }[] = [];
    const seen = new Set<string>();
    for (const entry of list.entries ?? []) {
        seen.add(entry.key);
        result.push({ key: entry.key, templateEntry: entry, stored: isRecord(stored[entry.key]) ? stored[entry.key] as Record<string, unknown> : {} });
    }
    for (const [key, value] of Object.entries(stored)) {
        if (seen.has(key) || !isRecord(value)) continue;
        result.push({ key, stored: value });
    }
    return result;
}

/** Chips des Charakters (Schlüssel oder freie Texte). */
function chipsOf(list: TemplateList, data: CharacterData): string[] {
    const stored = data.lists?.[list.key];
    return Array.isArray(stored) ? stored.filter((s): s is string => typeof s === 'string') : [];
}

/** Aktive Modifikatoren: ausgerüstete Items, sonstige Boni, gesetzte Chips mit Modifikatoren. */
function activeModifiers(template: GameTemplate, data: CharacterData, equipped: EquippedItem[], picks: ChoicePick[]): ActiveModifier[] {
    const result: ActiveModifier[] = [];
    for (const item of equipped) {
        const formula = item.data?.proficient?.trim();
        for (const mod of item.data?.modifiers ?? []) {
            result.push({ ...mod, source: item.name, ...(formula && mod.proficiency ? { needs: { formula, want: mod.proficiency === 'proficient' } } : {}) });
        }
    }
    for (const bonus of data.bonuses ?? []) {
        result.push({ target: bonus.target, op: bonus.op, value: bonus.value, source: bonus.reason || '—' });
    }
    for (const list of template.lists ?? []) {
        if (list.type !== 'chips') continue;
        const active = new Set(chipsOf(list, data));
        for (const entry of list.entries ?? []) {
            if (!active.has(entry.key)) continue;
            for (const mod of entry.modifiers ?? []) result.push({ ...mod, source: labelText(entry.label) || entry.key });
        }
    }
    // Kataloge: gewählter Eintrag und seine Merkmale (Merkmale nur, solange ihre Bedingung gilt)
    for (const selected of selectedCatalogEntries(template, data)) {
        const entry = selected.entry;
        if (!entry || selected.parentMismatch) continue;
        const source = labelText(entry.label) || entry.key;
        for (const mod of entry.modifiers ?? []) result.push({ ...mod, source });
        for (const feature of entry.features ?? []) {
            for (const mod of feature.modifiers ?? []) result.push({ ...mod, source: `${source}: ${labelText(feature.label) || feature.key}`, if: feature.if || undefined });
        }
    }
    // Gewählte/vergebene Einträge (Talente, Optionen): wirken unter der Bedingung ihres Merkmals
    for (const pick of picks) {
        const source = labelText(pick.entry.label) || pick.entry.key;
        for (const mod of pick.entry.modifiers ?? []) result.push({ ...mod, source, if: pick.if });
        for (const feature of pick.entry.features ?? []) {
            for (const mod of feature.modifiers ?? []) result.push({ ...mod, source: `${source}: ${labelText(feature.label) || feature.key}`, if: andIf(pick.if, feature.if || undefined) });
        }
    }
    return result;
}

/**
 * Berechnet alle Werte des Bogens. Fehler in einzelnen Formeln brechen nicht ab, sie stehen in `errors`
 * und am Wert (`error`). Reihenfolge je Wert: Formel → `set` (höchster) → `add` → `min` → `max`.
 */
export function computeSheet(template: GameTemplate, data: CharacterData, equipped: EquippedItem[] = [], language = 'de'): ComputedSheet {
    const idx = indexTemplate(template);
    const walk = walkChoices(template, data, language);
    const pickCount = new Map<string, number>();
    for (const pick of walk.picks) if (pick.catalog) pickCount.set(`${pick.catalog}.${pick.entry.key}`, (pickCount.get(`${pick.catalog}.${pick.entry.key}`) ?? 0) + 1);
    const slotSet = new Set(equipped.map(i => i.slot).filter(Boolean));
    const mods = activeModifiers(template, data, equipped, walk.picks);
    const modsByTarget = new Map<string, ActiveModifier[]>();
    for (const mod of mods) modsByTarget.set(mod.target, [...(modsByTarget.get(mod.target) ?? []), mod]);

    const errors: { path: string; message: string }[] = [];
    const memo = new Map<string, ComputedValue>();
    const visiting = new Set<string>();
    // Bedingung eines Modifikators (Merkmal ab Stufe …); Fehler → gilt nicht
    const conditionCache = new Map<string, boolean>();
    // Übung mit einem Item (Formel des Items); Fehler (z. B. Liste fehlt in dieser Vorlage) → gilt als geübt
    const proficientCache = new Map<string, boolean>();
    const isProficient = (formula: string): boolean => {
        const cached = proficientCache.get(formula);
        if (cached !== undefined) return cached;
        proficientCache.set(formula, true); // Schutz gegen Zirkel über angehängte Chips
        let ok = true;
        try { ok = formulaTruthy(evaluateFormula(formula, scope)); } catch { ok = true; }
        proficientCache.set(formula, ok);
        return ok;
    };
    const applies = (mod: ActiveModifier): boolean => {
        if (mod.needs && isProficient(mod.needs.formula) !== mod.needs.want) return false;
        if (!mod.if) return true;
        const cached = conditionCache.get(mod.if);
        if (cached !== undefined) return cached;
        let ok = false;
        try { ok = formulaTruthy(evaluateFormula(mod.if, scope)); } catch (error) {
            errors.push({ path: `condition:${mod.source}`, message: (error as Error).message });
        }
        conditionCache.set(mod.if, ok);
        return ok;
    };

    const applyMods = (target: string, base: CharacterScalar, baseSource: string | undefined): ComputedValue => {
        const parts: DerivationPart[] = [{ op: 'base', value: base, source: baseSource }];
        const list = (modsByTarget.get(target) ?? []).filter(m => m.op !== 'append' && m.op !== 'variant' && applies(m));
        if (list.length === 0) return { value: base, parts };
        const evalMod = (mod: ActiveModifier): FormulaValue => {
            try { return evaluateFormula(mod.value, scope); } catch (error) {
                errors.push({ path: `modifier:${target}:${mod.source}`, message: (error as Error).message });
                return null;
            }
        };
        let value: CharacterScalar = base;
        const numeric = typeof base === 'number' || base === null;
        const sets = list.filter(m => m.op === 'set').map(m => ({ m, v: evalMod(m) }));
        if (sets.length > 0) {
            const best = numeric ? sets.reduce((a, b) => (formulaNumber(b.v) > formulaNumber(a.v) ? b : a)) : sets[sets.length - 1];
            value = numeric ? formulaNumber(best.v) : (best.v as CharacterScalar);
            parts.push({ op: 'set', value, source: best.m.source });
        }
        if (numeric) {
            let n = num(value);
            for (const mod of list.filter(m => m.op === 'add')) {
                const v = formulaNumber(evalMod(mod));
                n += v;
                parts.push({ op: 'add', value: v, source: mod.source });
            }
            const mins = list.filter(m => m.op === 'min').map(m => ({ m, v: formulaNumber(evalMod(m)) }));
            if (mins.length) {
                const floor = mins.reduce((a, b) => (b.v > a.v ? b : a));
                if (floor.v > n) { n = floor.v; parts.push({ op: 'min', value: floor.v, source: floor.m.source }); }
            }
            const maxes = list.filter(m => m.op === 'max').map(m => ({ m, v: formulaNumber(evalMod(m)) }));
            if (maxes.length) {
                const ceil = maxes.reduce((a, b) => (b.v < a.v ? b : a));
                if (ceil.v < n) { n = ceil.v; parts.push({ op: 'max', value: ceil.v, source: ceil.m.source }); }
            }
            value = n;
        }
        return { value, parts };
    };

    // Abhängigkeiten: jeder Aufruf merkt sich beim gerade rechnenden Wert, dass er gelesen wurde
    const deps = new Map<string, Set<string>>();
    const readStack: Set<string>[] = [];
    const guarded = (memoKey: string, fn: () => ComputedValue): ComputedValue => {
        const target = memoKey.slice(2);
        readStack[readStack.length - 1]?.add(target);
        const cached = memo.get(memoKey);
        if (cached) return cached;
        if (visiting.has(memoKey)) throw new FormulaError(`Circular reference via "${memoKey}"`);
        visiting.add(memoKey);
        const reads = new Set<string>();
        readStack.push(reads);
        try {
            const result = fn();
            memo.set(memoKey, result);
            reads.delete(target);
            deps.set(target, reads);
            return result;
        } finally {
            readStack.pop();
            visiting.delete(memoKey);
        }
    };

    const valueOf = (key: string): ComputedValue => guarded(`v:${key}`, () => {
        const def = idx.values.get(key)!;
        let base: CharacterScalar;
        let source: string | undefined;
        if (def.kind === 'derived') {
            source = def.formula;
            try {
                const result = evaluateFormula(def.formula ?? '0', scope);
                base = Array.isArray(result) ? null : result;
            } catch (error) {
                if ((error as Error).message.startsWith('Circular')) throw error;
                errors.push({ path: `values.${key}`, message: (error as Error).message });
                return { value: null, parts: [{ op: 'base', value: null, source }], error: (error as Error).message };
            }
        } else {
            const stored = data.values?.[key];
            base = stored === undefined ? defaultValueOf(def, idx.catalogs.get(def.key)) : stored;
            if ((def.type ?? 'number') === 'number') base = num(base);
        }
        return applyMods(key, base, source);
    });

    const entryFieldsOf = (list: TemplateList, e: { key: string; templateEntry?: ListEntry; stored: Record<string, unknown> }) => {
        const fields: Record<string, unknown> = {};
        for (const field of list.fields ?? []) {
            const fromTemplate = e.templateEntry?.[field.key];
            const fromData = e.stored[field.key];
            fields[field.key] = field.fixed && fromTemplate !== undefined ? fromTemplate : (fromData ?? fromTemplate ?? field.default ?? (field.type === 'number' ? (field.min ?? 0) : field.type === 'flag' ? false : field.type === 'choice' && field.options?.length ? (typeof field.options[0] === 'number' ? field.options[0] : optionKey(field.options[0])) : null));
            // Modifikatoren auf ein Feld (`<liste>.<eintrag>.<feld>`, z. B. Übung aus Klasse/Hintergrund): nur Zahlen
            const fieldMods = (modsByTarget.get(`${list.key}.${e.key}.${field.key}`) ?? []).filter(m => m.op !== 'append' && m.op !== 'variant' && applies(m));
            if (fieldMods.length && !field.fixed) {
                const value = (m: ActiveModifier) => { try { return formulaNumber(evaluateFormula(m.value, scope)); } catch { return 0; } };
                let n = num(fields[field.key]);
                const sets = fieldMods.filter(m => m.op === 'set').map(value);
                if (sets.length) n = Math.max(...sets);
                for (const m of fieldMods.filter(m => m.op === 'add')) n += value(m);
                for (const m of fieldMods.filter(m => m.op === 'min')) n = Math.max(n, value(m));
                for (const m of fieldMods.filter(m => m.op === 'max')) n = Math.min(n, value(m));
                if (field.type === 'choice' && field.options?.length) {
                    // auf die erlaubten Stufen begrenzen (z. B. 0/1/2)
                    const numbers = field.options.map(o => (typeof o === 'number' ? o : Number(optionKey(o)))).filter(Number.isFinite);
                    if (numbers.length) n = Math.min(Math.max(...numbers), Math.max(Math.min(...numbers), n));
                }
                fields[field.key] = n;
            }
        }
        return fields;
    };

    const entryOf = (list: TemplateList, entryKey: string): ComputedValue => guarded(`e:${list.key}.${entryKey}`, () => {
        const e = entriesOf(list, data).find(x => x.key === entryKey);
        if (!e) return { value: null, parts: [] };
        const fields = entryFieldsOf(list, e);
        let base: CharacterScalar = null;
        if (list.entryFormula) {
            const refFields = new Set((list.fields ?? []).filter(f => f.type === 'valueRef').map(f => f.key));
            const entryScope: FormulaScope = {
                ...scope,
                resolve: name => {
                    if (!Object.prototype.hasOwnProperty.call(fields, name)) return scope.resolve(name);
                    // Wert-Verweis (z. B. Attribut einer Fertigkeit): Zahlenwert des referenzierten Werts
                    if (refFields.has(name)) return fields[name] ? scope.resolve(String(fields[name])) ?? null : null;
                    return fields[name] as FormulaValue;
                },
            };
            try {
                const r = evaluateFormula(list.entryFormula, entryScope);
                base = Array.isArray(r) ? null : r;
            } catch (error) {
                if ((error as Error).message.startsWith('Circular')) throw error;
                errors.push({ path: `lists.${list.key}.${entryKey}`, message: (error as Error).message });
                return { value: null, parts: [], error: (error as Error).message };
            }
        } else {
            const numberField = (list.fields ?? []).find(f => f.type === 'number');
            base = numberField ? num(fields[numberField.key]) : null;
        }
        return applyMods(`${list.key}.${entryKey}`, base, list.entryFormula);
    });

    const pairOf = (list: TemplateList, pairKey: string): ComputedValue => guarded(`p:${list.key}.${pairKey}`, () => {
        const def = (list.entries ?? []).find(e => e.key === pairKey);
        const stored = isRecord(data.lists?.[list.key]) ? (data.lists[list.key] as Record<string, any>)[pairKey] : undefined;
        const sum = list.sum ?? 20;
        const left = Math.min(sum, Math.max(0, num(stored?.left, num(def?.default, Math.floor(sum / 2)))));
        return applyMods(`${list.key}.${pairKey}`, left, undefined);
    });

    const resourceMax = (key: string): ComputedValue => guarded(`r:${key}`, () => {
        const def = idx.resources.get(key)!;
        try {
            const base = formulaNumber(evaluateFormula(def.max, scope));
            return applyMods(`${key}.max`, base, def.max);
        } catch (error) {
            if ((error as Error).message.startsWith('Circular')) throw error;
            errors.push({ path: `resources.${key}`, message: (error as Error).message });
            return { value: 0, parts: [], error: (error as Error).message };
        }
    });

    const resourceCurrent = (key: string) => {
        const max = num(resourceMax(key).value);
        const stored = data.resources?.[key]?.current;
        return stored === undefined || stored === null ? max : Math.max(0, num(stored));
    };

    // Angehängter Chip (Modifikator "append"): Text oder Formel → Eintrag der Liste (Schlüssel oder Name), sonst der Text
    const appendedChip = (mod: ActiveModifier): { key: string; label: string } => {
        let text: string = mod.value;
        try {
            const parsed = evaluateFormula(mod.value, scope);
            if (typeof parsed === 'string' || typeof parsed === 'number') text = String(parsed);
        } catch { /* reiner Text */ }
        const lower = text.toLowerCase();
        const entry = (idx.lists.get(mod.target)?.entries ?? []).find(e => e.key === text || (labelText(e.label, language) || '').toLowerCase() === lower);
        return { key: entry?.key ?? text, label: entry ? labelText(entry.label, language) || entry.key : text };
    };
    // Chips für Formeln (`has`, `count`): gespeicherte + angehängte, die gerade gelten
    const chipKeyMemo = new Map<string, string[]>();
    const chipKeyBusy = new Set<string>();
    const chipKeys = (list: TemplateList): string[] => {
        const cached = chipKeyMemo.get(list.key);
        if (cached) return cached;
        const raw = chipsOf(list, data);
        if (chipKeyBusy.has(list.key)) return raw;
        chipKeyBusy.add(list.key);
        try {
            const keys = [...raw];
            for (const mod of modsByTarget.get(list.key) ?? []) {
                if (mod.op !== 'append' || !applies(mod)) continue;
                const key = appendedChip(mod).key;
                if (!keys.includes(key)) keys.push(key);
            }
            chipKeyMemo.set(list.key, keys);
            return keys;
        } finally {
            chipKeyBusy.delete(list.key);
        }
    };

    const scope: FormulaScope = {
        resolve(name) {
            if (name === ITEM_PROFICIENT_VAR) return 1;
            if (idx.values.has(name)) return valueOf(name).value;
            if (idx.resources.has(name)) return resourceCurrent(name);
            const dot = name.indexOf('.');
            if (dot > 0) {
                const head = name.slice(0, dot);
                const tail = name.slice(dot + 1);
                const list = idx.lists.get(head);
                if (list) {
                    if (list.type === 'pairs') {
                        const right = tail.endsWith('.right');
                        const pairKey = right ? tail.slice(0, -6) : tail;
                        if (!(list.entries ?? []).some(e => e.key === pairKey)) return undefined;
                        const left = num(pairOf(list, pairKey).value);
                        return right ? (list.sum ?? 20) - left : left;
                    }
                    if (list.type === 'entries') {
                        if (!entriesOf(list, data).some(e => e.key === tail)) return 0; // fehlender eigener Eintrag = 0
                        return entryOf(list, tail).value;
                    }
                }
                const resource = idx.resources.get(head);
                if (resource) {
                    if (tail === 'max') return num(resourceMax(head).value);
                    if (tail === 'current') return resourceCurrent(head);
                    if (tail === 'temp') return num(data.resources?.[head]?.temp);
                }
                // Auswahl-Katalog: wie oft gewählt (z. B. `talente.wachsam`); belegter Ausrüstungsplatz `slot.<platz>`
                if (idx.catalogs.get(head)?.pool) return pickCount.get(name) ?? 0;
                if (head === 'slot') return slotSet.has(tail) ? 1 : 0;
            }
            return undefined;
        },
        func: name => idx.functions.get(name.toLowerCase()),
        table: name => idx.tables.get(name),
        collection: name => {
            const list = idx.lists.get(name);
            if (!list) return undefined;
            if (list.type === 'chips') return chipKeys(list);
            if (list.type === 'table') return Array.isArray(data.lists?.[name]) ? (data.lists[name] as unknown[]).map(() => 1) : [];
            if (list.type === 'entries') return entriesOf(list, data).map(e => e.key);
            return (list.entries ?? []).map(e => e.key);
        },
    };

    const safe = <T>(path: string, fn: () => T, fallback: T): T => {
        try { return fn(); } catch (error) {
            errors.push({ path, message: (error as Error).message });
            return fallback;
        }
    };

    const values: Record<string, ComputedValue> = {};
    for (const def of template.values ?? []) {
        values[def.key] = safe(`values.${def.key}`, () => valueOf(def.key), { value: null, parts: [], error: 'circular' });
    }

    const entries: ComputedSheet['entries'] = {};
    const pairs: ComputedSheet['pairs'] = {};
    const tables: ComputedSheet['tables'] = {};
    const chips: ComputedSheet['chips'] = {};
    for (const list of template.lists ?? []) {
        if (list.type === 'entries') {
            entries[list.key] = entriesOf(list, data).map(e => {
                const computed = safe(`lists.${list.key}.${e.key}`, () => entryOf(list, e.key), { value: null, parts: [] } as ComputedValue);
                return {
                    ...computed,
                    key: e.key,
                    label: labelText(e.templateEntry?.label, language) || String(e.stored.label ?? e.key),
                    custom: !e.templateEntry,
                    check: e.stored.check === true,
                    fields: entryFieldsOf(list, e),
                };
            });
        } else if (list.type === 'pairs') {
            const stored = isRecord(data.lists?.[list.key]) ? data.lists[list.key] as Record<string, any> : {};
            pairs[list.key] = (list.entries ?? []).map(e => {
                const computed = safe(`lists.${list.key}.${e.key}`, () => pairOf(list, e.key), { value: 0, parts: [] } as ComputedValue);
                const left = num(computed.value);
                return {
                    key: e.key,
                    leftLabel: labelText(e.left, language) || e.key,
                    rightLabel: labelText(e.right, language),
                    left,
                    right: (list.sum ?? 20) - left,
                    check: stored[e.key]?.check === true,
                    checkRight: stored[e.key]?.checkRight === true,
                    parts: computed.parts,
                };
            });
        } else if (list.type === 'table') {
            const rows = data.lists?.[list.key];
            tables[list.key] = Array.isArray(rows) ? rows.filter(isRecord) : [];
        } else {
            const labels = new Map((list.entries ?? []).map(e => [e.key, labelText(e.label, language) || e.key]));
            // Alte Chips, die einem Talent eines Auswahl-Katalogs entsprechen, erscheinen unten als Talent
            const poolKeys = new Set((template.catalogs ?? []).filter(c => c.pool && !c.disabled && c.featureList === list.key).flatMap(c => c.entries.map(e => e.key)));
            chips[list.key] = chipsOf(list, data).filter(key => !poolKeys.has(key)).map(key => ({ key, label: labels.get(key) ?? key }));
        }
    }
    // Modifikatoren "append" hängen Chips an (mit Quelle)
    for (const mod of mods.filter(m => m.op === 'append' && applies(m))) {
        if (!chips[mod.target]) continue;
        // Passt der Text zu einem Eintrag der Liste (Schlüssel oder Name), gilt dieser Eintrag
        const { key, label } = appendedChip(mod);
        // schon da (gleiche Quelle oder von Hand gesetzt, z. B. aus einem Import) → nicht doppelt
        if (chips[mod.target].some(c => c.key === key && (c.source === mod.source || !c.source))) continue;
        chips[mod.target].push({ key, label, source: mod.source });
    }

    // Übung mit den ausgerüsteten Items (nur Items mit Bedingung)
    const itemProficiency: Record<string, boolean> = {};
    for (const item of equipped) {
        const formula = item.data?.proficient?.trim();
        if (formula) itemProficiency[item.id] = isProficient(formula);
    }

    const variants: Record<string, string> = {};
    const variantSources: Record<string, { value: string; source: string }[]> = {};
    for (const mod of mods.filter(m => m.op === 'variant' && applies(m))) {
        const value = mod.value.replace(/^["']|["']$/g, '');
        variants[mod.target] = value;
        (variantSources[mod.target] ??= []).push({ value, source: mod.source });
    }

    const resources: ComputedSheet['resources'] = {};
    for (const def of template.resources ?? []) {
        const maxValue = safe(`resources.${def.key}`, () => resourceMax(def.key), { value: 0, parts: [] } as ComputedValue);
        const max = num(maxValue.value);
        const stored = data.resources?.[def.key] ?? {};
        const current = stored.current === undefined || stored.current === null ? max : Math.max(0, num(stored.current));
        resources[def.key] = { current, max, temp: Math.max(0, num(stored.temp)), error: maxValue.error };
    }

    // Auswahlen: Anzahl, Optionen, gewählte Einträge
    const holds = (formula?: string) => !formula || applies({ target: '', op: 'add', value: '0', source: 'choice', if: formula });
    const choices: ComputedChoice[] = walk.sites.map(site => {
        const active = holds(site.if);
        const count = site.choose.count
            ? safe(`choices.${site.id}`, () => Math.max(0, Math.floor(formulaNumber(evaluateFormula(site.choose.count!, scope)))), 0)
            : 1;
        const stored = storedChoice(data, site.id);
        const picked = stored.map((key, index) => {
            const found = choiceOptionFor(idx, site.choose, key);
            return found ? { ...optionInfo(found.entry, language), index } : null;
        }).filter((p): p is ChoiceOptionInfo & { index: number } => !!p);
        const options = choiceOptions(idx, site.choose, stored, pickCount, f => holds(f), language);
        const room = Math.max(0, count - picked.length);
        // fehlend nur, soweit noch wählbare Optionen da sind (sonst blockiert die Auswahl nichts)
        const missing = active ? Math.min(room, options.filter(o => o.available).length > 0 ? room : 0) : 0;
        return {
            id: site.id,
            label: labelText(site.choose.label, language) || labelText(site.feature.label, language) || site.feature.key,
            featureLabel: labelText(site.feature.label, language) || site.feature.key,
            featureDescription: labelText(site.feature.description, language),
            source: site.source,
            active, count, maxPer: site.choose.maxPer ?? 1, optional: !!site.choose.optional, depth: site.depth,
            picked, options, missing,
        };
    });
    const choicesAt = (prefix: string) => choices.filter(c => c.id.startsWith(prefix) && !c.id.slice(prefix.length).includes('>')).map(c => c.id);
    const picks: ComputedPick[] = walk.picks.map(pick => ({
        ...optionInfo(pick.entry, language),
        id: pick.id, index: pick.index, ...(pick.catalog ? { catalog: pick.catalog } : {}),
        source: pick.source, granted: pick.granted, active: holds(pick.if),
    }));
    const pickedLabels = (id: string) => choices.find(c => c.id === id)?.picked.map(p => p.label) ?? [];

    const turnFeatures: ComputedTurnFeature[] = [];
    const addTurn = (item: CatalogFeature | CatalogEntry, source: string) => {
        if (item.turn?.length) turnFeatures.push({ turn: item.turn, ...('extraTurn' in item && Array.isArray(item.extraTurn) && item.extraTurn.length ? { extraTurn: item.extraTurn as string[] } : {}), key: item.key, label: labelText(item.label, language) || item.key, source, description: labelText(item.description, language), effect: featureEffect(item) });
    };

    const catalogs: ComputedSheet['catalogs'] = {};
    for (const selected of selectedCatalogEntries(template, data)) {
        const entry = selected.entry;
        const prefix = entry ? `${selected.catalog.key}:${entry.key}:` : '';
        // aktive Merkmale als Chips (z. B. „Merkmale & Talente“), Quelle = Eintrag; mit Auswahl: „Kampfstil: Verteidigung“
        if (entry && !selected.parentMismatch) {
            const source = labelText(entry.label, language) || entry.key;
            for (const f of entry.features ?? []) if (f.turn?.length && holds(f.if || undefined)) addTurn(f, source);
        }
        const featureChips = selected.catalog.featureList ? chips[selected.catalog.featureList] : undefined;
        if (entry && featureChips && !selected.parentMismatch) {
            const source = labelText(entry.label, language) || entry.key;
            for (const f of entry.features ?? []) {
                if (!applies({ target: '', op: 'add', value: '0', source: f.key, if: f.if || undefined })) continue;
                // Vergabe (Hintergrund → Talent) und fertig gewählte Katalog-Auswahl (Kampfstil → Talent) zeigt der Chip des Talents
                if (f.grant && !f.choose && !f.modifiers?.length) continue;
                const site = f.choose?.catalog ? choices.find(c => c.id === prefix + f.key) : undefined;
                if (site && site.picked.length > 0 && site.missing === 0 && !f.modifiers?.length) continue;
                const name = labelText(f.label, language) || f.key;
                const chosen = f.choose && !f.choose.catalog ? pickedLabels(prefix + f.key) : [];
                const label = chosen.length ? `${name}: ${chosen.join(', ')}` : name;
                featureChips.push({
                    key: name, label, source, description: labelText(f.description, language), effect: featureEffect(f),
                    ...(f.choose ? { choiceIds: [prefix + f.key] } : {}),
                });
            }
        }
        catalogs[selected.catalog.key] = {
            key: entry?.key ?? null,
            value: selected.value,
            label: entry ? labelText(entry.label, language) || entry.key : selected.value,
            custom: !entry && !!selected.value,
            icon: entry?.icon,
            description: entry ? labelText(entry.description, language) : '',
            parentMismatch: selected.parentMismatch,
            features: (entry?.features ?? []).map((f: CatalogFeature) => ({
                key: f.key,
                label: labelText(f.label, language) || f.key,
                description: labelText(f.description, language),
                active: !selected.parentMismatch && applies({ target: '', op: 'add', value: '0', source: f.key, if: f.if || undefined }),
                ...(f.if ? { if: f.if } : {}),
                effect: featureEffect(f),
                ...(f.choose && entry ? { choiceId: prefix + f.key } : {}),
            })),
            items: entry?.items ?? [],
        };
    }
    // Gewählte Talente u. Ä. als Chips in der Liste ihres Auswahl-Katalogs
    for (const pick of picks) {
        const catalog = pick.catalog ? idx.catalogs.get(pick.catalog) : undefined;
        const target = catalog?.pool && catalog.featureList ? chips[catalog.featureList] : undefined;
        if (!target || !pick.active) continue;
        const nested = choicesAt(`${pick.id}#${pick.index}>`);
        target.push({
            key: pick.key, label: pick.label, source: pick.source, description: pick.description, effect: pick.effect,
            ...(nested.length ? { choiceIds: nested } : {}),
        });
    }
    for (const pick of walk.picks) {
        if (!holds(pick.if)) continue;
        addTurn(pick.entry, pick.source);
        for (const f of pick.entry.features ?? []) if (f.turn?.length && holds(f.if || undefined)) addTurn(f, labelText(pick.entry.label, language) || pick.entry.key);
    }
    // Eigene Merkmale des DM: in der Merkmalsliste und mit `turn` unter dieser Aktion
    const customFeatures = data.customFeatures ?? [];
    const customList = customFeatureList(template);
    const customSource = language === 'en' ? 'Custom' : 'Eigen';
    for (const f of customFeatures) {
        if (customList) (chips[customList] ??= []).push({ key: `custom:${f.id}`, label: f.label, source: customSource, description: f.description ?? '', effect: 'manual', custom: f.id });
        if (f.turn) turnFeatures.push({ turn: [f.turn], key: `custom:${f.id}`, label: f.label, source: customSource, description: f.description ?? '', effect: 'manual', custom: f.id });
    }
    const pendingChoices = choices.filter(c => c.active && !c.optional && c.missing > 0).length;

    return {
        values, entries, pairs, tables, chips, resources, variants, variantSources, catalogs,
        deps: Object.fromEntries([...deps].map(([k, v]) => [k, [...v]])),
        size: characterSize(template, data, language), movement: characterMovement(template, data, values),
        choices, picks, pendingChoices, turnFeatures, customFeatures, pickCounts: Object.fromEntries(pickCount), slots: [...slotSet], itemProficiency, errors,
    };
}

/** Formel-Scope aus einem berechneten Bogen (für Proben, Aufstieg, Item-Aktionen). */
export function scopeFromSheet(template: GameTemplate, sheet: ComputedSheet, extra: Record<string, FormulaValue> = {}): FormulaScope {
    const idx = indexTemplate(template);
    return {
        resolve(name) {
            if (Object.prototype.hasOwnProperty.call(extra, name)) return extra[name];
            if (name === ITEM_PROFICIENT_VAR) return 1;
            if (sheet.values[name]) return sheet.values[name].value;
            if (sheet.resources[name]) return sheet.resources[name].current;
            const dot = name.indexOf('.');
            if (dot > 0) {
                const head = name.slice(0, dot);
                const tail = name.slice(dot + 1);
                if (sheet.entries[head]) return sheet.entries[head].find(e => e.key === tail)?.value ?? 0;
                if (sheet.pairs[head]) {
                    const right = tail.endsWith('.right');
                    const pair = sheet.pairs[head].find(p => p.key === (right ? tail.slice(0, -6) : tail));
                    return pair ? (right ? pair.right : pair.left) : undefined;
                }
                const res = sheet.resources[head];
                if (res && (tail === 'max' || tail === 'current' || tail === 'temp')) return res[tail];
                if (idx.catalogs.get(head)?.pool) return sheet.pickCounts?.[name] ?? 0;
                if (head === 'slot') return sheet.slots?.includes(tail) ? 1 : 0;
            }
            return undefined;
        },
        func: name => idx.functions.get(name.toLowerCase()),
        table: name => idx.tables.get(name),
        collection: name => {
            if (sheet.chips[name]) return sheet.chips[name].map(c => c.key);
            if (sheet.entries[name]) return sheet.entries[name].map(e => e.key);
            if (sheet.tables[name]) return sheet.tables[name].map(() => 1);
            if (sheet.pairs[name]) return sheet.pairs[name].map(p => p.key);
            return undefined;
        },
    };
}

// ============================================================================= Würfelausdrücke

/** Ersetzt `{formel}` durch das Ergebnis und liefert gültige Würfelnotation (direkt oder als Formelergebnis). */
export function resolveDiceText(expression: string, scope: FormulaScope): string {
    const replaced = String(expression ?? '').replace(/\{([^{}]+)\}/g, (_m, inner: string) => {
        const value = formulaNumber(evaluateFormula(inner, scope));
        return String(Math.trunc(value));
    }).replace(/\+-/g, '-').replace(/--/g, '+');
    if (isDiceNotation(replaced)) return replaced;
    const result = evaluateFormula(replaced, scope);
    const text = String(result ?? '');
    if (isDiceNotation(text)) return text;
    throw new FormulaError(`"${expression}" is not a dice expression`);
}

// ============================================================================= Proben

export interface CheckContext {
    value: number;
    bonus: number;
    target?: number | null;
}

export interface CheckResult {
    check: string;
    variant: string | null;
    dice: string;
    roll: DiceRoll;
    total: number;
    outcome: { label: string; tone: 'great' | 'good' | 'bad' | 'neutral' } | null;
}

/** Würfelt eine Probe der Vorlage (Server). */
export function rollCheck(template: GameTemplate, checkKey: string, ctx: CheckContext, rng: DiceRng, variant?: string | null, language = 'de', baseScope?: FormulaScope): CheckResult {
    const check = indexTemplate(template).checks.get(checkKey);
    if (!check) throw new FormulaError(`Unknown check "${checkKey}"`);
    const variantDef = variant ? check.variants?.find(v => v.key === variant) : undefined;
    const vars: Record<string, FormulaValue> = { value: ctx.value, bonus: ctx.bonus, target: ctx.target ?? null };
    const scope: FormulaScope = {
        ...(baseScope ?? {}),
        resolve: name => (Object.prototype.hasOwnProperty.call(vars, name) ? vars[name] : baseScope?.resolve(name)),
        func: baseScope?.func ?? (name => indexTemplate(template).functions.get(name)),
        table: baseScope?.table ?? (name => indexTemplate(template).tables.get(name)),
    };
    const dice = resolveDiceText(variantDef?.dice ?? check.dice, scope);
    const roll = rollDice(dice, rng);
    Object.assign(vars, { roll: roll.total, natural: roll.natural, dice: roll.dice, successes: roll.successes ?? 0 });
    const total = formulaNumber(evaluateFormula(check.total || 'roll + bonus', scope));
    vars.total = total;
    let outcome: CheckResult['outcome'] = null;
    for (const candidate of check.outcomes ?? []) {
        if (candidate.if && !formulaTruthy(evaluateFormula(candidate.if, scope))) continue;
        const label = labelText(candidate.label, language);
        outcome = label ? { label, tone: candidate.tone ?? 'neutral' } : null;
        break;
    }
    return { check: checkKey, variant: variantDef?.key ?? null, dice, roll, total, outcome };
}

export type RollSource =
    | { type: 'value'; key: string }
    | { type: 'entry'; list: string; entry: string; side?: 'left' | 'right' }
    | { type: 'action'; itemId: string; index: number; part: 'attack' | 'damage' }
    /** `cast`: gehört zu einem schon gewirkten Zauber und verbraucht keine Aktion. */
    | { type: 'spell'; spell: string; part: 'attack' | 'effect'; level?: number; cast?: boolean; itemId?: string }
    | { type: 'dice'; dice: string; label?: string }
    /** Wurf eines eigenen Merkmals (`CharacterData.customFeatures`), `index` = Nummer des Wurfs */
    | { type: 'custom'; id: string; index: number }
    /** Angriff eines Eintrags „Kann jeder“ (`strikes`), z. B. waffenloser Schlag */
    | { type: 'option'; action: string; option: string; part: 'attack' | 'damage' };

export interface ResolvedRollSource {
    label: string;
    check?: string;
    value?: number;
    bonus?: number;
    dice?: string;
    /** Variante aus Modifikatoren (z. B. Nachteil durch Rüstung). */
    variant?: string;
}

/** Was wird gewürfelt? Aus dem berechneten Bogen (Server rechnet selbst, nichts vom Client übernehmen). */
export function resolveRollSource(template: GameTemplate, sheet: ComputedSheet, source: RollSource, equipped: EquippedItem[], language = 'de', spell?: SpellLike | null): ResolvedRollSource {
    const idx = indexTemplate(template);
    const scope = scopeFromSheet(template, sheet);
    switch (source.type) {
        case 'value': {
            const def = idx.values.get(source.key);
            if (!def) throw new FormulaError(`Unknown value "${source.key}"`);
            if (!def.check) throw new FormulaError(`Value "${source.key}" has no check`);
            const value = num(sheet.values[source.key]?.value);
            const bonus = def.checkBonus ? formulaNumber(evaluateFormula(def.checkBonus, scopeFromSheet(template, sheet, { value }))) : value;
            return { label: labelText(def.label, language), check: def.check, value, bonus, variant: sheet.variants[source.key] };
        }
        case 'entry': {
            const list = idx.lists.get(source.list);
            if (!list?.check) throw new FormulaError(`List "${source.list}" has no check`);
            if (list.type === 'pairs') {
                const pair = sheet.pairs[list.key]?.find(p => p.key === source.entry);
                if (!pair) throw new FormulaError('Unknown entry');
                const value = source.side === 'right' ? pair.right : pair.left;
                return { label: source.side === 'right' ? pair.rightLabel : pair.leftLabel, check: list.check, value, bonus: value, variant: sheet.variants[`${list.key}.${source.entry}`] };
            }
            const entry = sheet.entries[list.key]?.find(e => e.key === source.entry);
            if (!entry) throw new FormulaError('Unknown entry');
            const value = num(entry.value);
            return { label: entry.label, check: list.check, value, bonus: value, variant: sheet.variants[`${list.key}.${source.entry}`] };
        }
        case 'action': {
            const item = equipped.find(i => i.id === source.itemId);
            const action = item?.data?.actions?.[source.index];
            if (!item || !action) throw new FormulaError('Unknown item action');
            if (!actionAvailable(template, item, action, equipped)) throw new FormulaError('This attack needs a free slot');
            const label = `${item.name}: ${labelText(action.label, language)}`;
            const actionScope = itemScope(template, sheet, item);
            if (source.part === 'damage') {
                if (!action.damage) throw new FormulaError('Action has no damage');
                return { label: `${label} (${action.damageType ?? 'damage'})`, dice: resolveDiceText(action.damage, actionScope) };
            }
            const bonus = action.bonus ? formulaNumber(evaluateFormula(action.bonus, actionScope)) : 0;
            return { label, check: action.check, value: bonus, bonus };
        }
        case 'spell': {
            if (!spell) throw new FormulaError('Unknown spell');
            let viaItem: ItemSpell | undefined;
            let level = source.level;
            if (source.itemId) {
                const item = equipped.find(i => i.id === source.itemId);
                viaItem = item?.data?.spells?.find(x => x.spell === spell.key);
                if (!viaItem) throw new FormulaError('This item has no such spell');
                if (viaItem.use !== 'slot') level = itemSpellLevel(viaItem, spellLevel(template, spell), source.level) ?? undefined;
            }
            const cast = spellCast(template, sheet, spell, level, language, viaItem);
            if (source.part === 'attack') {
                if (!cast.attack?.check) throw new FormulaError('This spell has no attack roll');
                return { label: spell.label, check: cast.attack.check, value: cast.attack.bonus, bonus: cast.attack.bonus };
            }
            if (!cast.effect) throw new FormulaError('This spell has no dice');
            return { label: cast.effect.type ? `${spell.label} (${cast.effect.type})` : spell.label, dice: cast.effect.dice };
        }
        case 'option': {
            const option = turnRulesOf(template).actions.find(a => a.key === source.action)?.options?.find(o => o.key === source.option);
            const strike = option ? optionStrike(template, sheet, option) : null;
            if (!option || !strike) throw new FormulaError('This option has no attack');
            const name = labelText(strike.label, language) || labelText(option.label, language) || option.key;
            if (source.part === 'damage') {
                if (!strike.damage) throw new FormulaError('This option has no damage');
                return { label: strike.damageType ? `${name} (${strike.damageType})` : name, dice: resolveDiceText(strike.damage, scope) };
            }
            const bonus = strike.bonus ? formulaNumber(evaluateFormula(strike.bonus, scope)) : 0;
            return { label: name, check: strike.check || template.checks?.[0]?.key, value: bonus, bonus };
        }
        case 'custom': {
            const feature = sheet.customFeatures?.find(f => f.id === source.id);
            const roll = feature?.rolls?.[source.index];
            if (!feature || !roll) throw new FormulaError('Unknown custom roll');
            const name = roll.label ? `${feature.label}: ${roll.label}` : feature.label;
            const ref = roll.ref ? parseRollRef(roll.ref) : null;
            if (ref) return { ...resolveRollSource(template, sheet, ref, equipped, language), label: name };
            if (!roll.dice) throw new FormulaError('Custom roll has no dice');
            return { label: name, dice: resolveDiceText(roll.dice, scope) };
        }
        default:
            return { label: source.label || source.dice, dice: resolveDiceText(source.dice, scope) };
    }
}

// ============================================================================= Verweise auf Würfe, eigene Merkmale

/** Verweis auf einen Wurf des Bogens: `value:<wert>` oder `entry:<liste>:<eintrag>` (nur diese beiden). */
export function parseRollRef(ref: string): Extract<RollSource, { type: 'value' | 'entry' }> | null {
    const parts = ref.trim().split(':');
    if (parts[0] === 'value' && parts.length === 2 && parts[1]) return { type: 'value', key: parts[1] };
    if (parts[0] === 'entry' && parts.length === 3 && parts[1] && parts[2]) return { type: 'entry', list: parts[1], entry: parts[2] };
    return null;
}

export const rollRefOf = (source: Extract<RollSource, { type: 'value' | 'entry' }>): string =>
    source.type === 'value' ? `value:${source.key}` : `entry:${source.list}:${source.entry}`;

/** Alle Würfe des Bogens, auf die man verweisen kann (Werte mit Probe, Einträge von Listen mit Probe), mit Beschriftung. */
export function rollRefOptions(template: GameTemplate, sheet: ComputedSheet, language = 'de'): { ref: string; label: string; group: string }[] {
    const out: { ref: string; label: string; group: string }[] = [];
    for (const def of template.values ?? []) if (def.check) out.push({ ref: `value:${def.key}`, label: labelText(def.label, language) || def.key, group: '' });
    for (const list of template.lists ?? []) {
        if (!list.check || list.type === 'pairs' || list.type === 'table' || list.type === 'chips') continue;
        const group = labelText(list.label, language) || list.key;
        for (const entry of sheet.entries[list.key] ?? []) out.push({ ref: `entry:${list.key}:${entry.key}`, label: entry.label, group });
    }
    return out;
}

/** Ein Wurf als Knopf: Quelle für den Server, Beschriftung und was gewürfelt wird (Bonus oder Würfel). */
export interface RollButton { source: RollSource; label: string; text: string }

function rollButton(template: GameTemplate, sheet: ComputedSheet, source: RollSource, label: string | undefined, language: string): RollButton | null {
    try {
        const resolved = resolveRollSource(template, sheet, source, [], language);
        const text = resolved.dice ?? (resolved.bonus === undefined ? '' : `${resolved.bonus >= 0 ? '+' : ''}${resolved.bonus}`);
        return { source, label: label || resolved.label, text };
    } catch { return null; }
}

/** Würfe eines Eintrags „Kann jeder“ (`rolls` der Vorlage); unbekannte Verweise fallen weg. */
export function turnOptionRolls(template: GameTemplate, sheet: ComputedSheet, option: Pick<TemplateTurnOption, 'rolls'>, language = 'de'): RollButton[] {
    return (option.rolls ?? []).flatMap(ref => {
        const source = parseRollRef(ref);
        const button = source ? rollButton(template, sheet, source, undefined, language) : null;
        return button ? [button] : [];
    });
}

/** Würfe eines eigenen Merkmals; Würfel mit Formeln werden mit dem Bogen aufgelöst. */
export function customFeatureRolls(template: GameTemplate, sheet: ComputedSheet, id: string, language = 'de'): RollButton[] {
    const feature = sheet.customFeatures?.find(f => f.id === id);
    return (feature?.rolls ?? []).flatMap((roll, index) => {
        const button = rollButton(template, sheet, { type: 'custom', id, index }, roll.label || undefined, language);
        if (!button) return [];
        // ohne eigene Beschriftung: Name des Bogenwurfs bzw. „Wurf“ statt des Merkmalnamens
        if (!roll.label) {
            const ref = roll.ref ? parseRollRef(roll.ref) : null;
            const inner = ref ? rollButton(template, sheet, ref, undefined, language) : null;
            button.label = inner?.label ?? '';
        }
        return [button];
    });
}

/** Liste, in der eigene Merkmale stehen: die Merkmalsliste des ersten Katalogs, der eine hat (D&D „Merkmale & Talente“). */
export function customFeatureList(template: GameTemplate): string | null {
    for (const catalog of template.catalogs ?? []) {
        const key = catalog.featureList;
        if (key && (template.lists ?? []).some(l => l.key === key && l.type === 'chips')) return key;
    }
    return null;
}

function optionStrikeInfo(template: GameTemplate, sheet: ComputedSheet, option: TemplateTurnOption, language: string): { strike?: TurnGroupOption['strike'] } {
    const strike = optionStrike(template, sheet, option);
    if (!strike) return {};
    const scope = scopeFromSheet(template, sheet);
    let bonus: number | null = null;
    let damage = '';
    try { bonus = strike.bonus ? formulaNumber(evaluateFormula(strike.bonus, scope)) : 0; } catch { /* ohne Zahl */ }
    try { damage = strike.damage ? resolveDiceText(strike.damage, scope) : ''; } catch { damage = strike.damage ?? ''; }
    return { strike: { label: labelText(strike.label, language) || labelText(option.label, language) || option.key, bonus, damage, damageType: strike.damageType ?? '' } };
}

/** Erste Fassung eines Angriffs „Kann jeder“, deren Bedingung gilt (z. B. Mönch vor Kneipenschläger vor allen). */
export function optionStrike(template: GameTemplate, sheet: ComputedSheet, option: Pick<TemplateTurnOption, 'strikes'>): TurnOptionStrike | null {
    const scope = scopeFromSheet(template, sheet);
    for (const strike of option.strikes ?? []) {
        if (!strike.if) return strike;
        try { if (formulaTruthy(evaluateFormula(strike.if, scope))) return strike; } catch { /* Bedingung passt nicht zur Vorlage: nächste */ }
    }
    return null;
}

/**
 * Warum ein Angriff eines Items gerade nicht geht: Plätze aus `requiresFree`, die andere ausgerüstete Items belegen,
 * und deren Namen (z. B. Zweihändig nur ohne Schild). `null` = geht.
 */
export function actionBlockers(template: Pick<GameTemplate, 'slots'>, item: Pick<EquippedItem, 'id'>, action: ItemAction, equipped: Pick<EquippedItem, 'id' | 'slot' | 'data' | 'name'>[]): { slots: string[]; items: string[] } | null {
    const needed = action.requiresFree ?? [];
    if (!needed.length) return null;
    const known = new Set((template.slots ?? []).map(s => s.key));
    const others = equipped.filter(e => e.id !== item.id);
    const slots = needed.filter(slot => known.has(slot) && others.some(e => itemOccupiedSlots(e).includes(slot)));
    if (!slots.length) return null;
    return { slots, items: [...new Set(others.filter(e => itemOccupiedSlots(e).some(s => slots.includes(s))).map(e => e.name))] };
}

/** Passt ein ausgerüstetes Item zum Hinweis eines Eintrags „Kann jeder“ (`attacks`)? */
export function attackHintMatches(item: Pick<EquippedItem, 'data'>, hint: { match?: string[]; exclude?: string[] }): boolean {
    if (!(item.data?.actions ?? []).length) return false;
    const text = Object.values(item.data?.fields ?? {}).filter(v => typeof v === 'string').join(' ').toLowerCase();
    const has = (word: string) => {
        const w = word.trim().toLowerCase();
        if (!w) return false;
        return new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u').test(text);
    };
    if ((hint.exclude ?? []).some(has)) return false;
    return !(hint.match ?? []).length || (hint.match ?? []).some(has);
}

const CUSTOM_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

/** Eigene Merkmale bereinigen (Länge, bekannte Aktion, gültige Würfe). */
export function sanitizeCustomFeatures(template: GameTemplate, input: unknown): CharacterCustomFeature[] {
    if (!Array.isArray(input)) return [];
    const actions = new Set(turnRulesOf(template).actions.map(a => a.key));
    const seen = new Set<string>();
    const out: CharacterCustomFeature[] = [];
    for (const raw of input) {
        if (!isRecord(raw) || out.length >= MAX_CUSTOM_FEATURES) continue;
        const label = String(raw.label ?? '').trim().slice(0, 100);
        if (!label) continue;
        let id = CUSTOM_ID_PATTERN.test(String(raw.id ?? '')) ? String(raw.id) : `c${Math.random().toString(36).slice(2, 10)}`;
        while (seen.has(id)) id = `c${Math.random().toString(36).slice(2, 10)}`;
        seen.add(id);
        const description = typeof raw.description === 'string' ? raw.description.slice(0, MAX_NOTE) : '';
        const turn = typeof raw.turn === 'string' && actions.has(raw.turn) ? raw.turn : null;
        const rolls: CharacterCustomRoll[] = (Array.isArray(raw.rolls) ? raw.rolls : []).filter(isRecord).flatMap(r => {
            const rollLabel = String(r.label ?? '').trim().slice(0, 60);
            const ref = typeof r.ref === 'string' && parseRollRef(r.ref) ? r.ref.trim() : '';
            const dice = !ref && typeof r.dice === 'string' ? r.dice.trim().slice(0, 200) : '';
            if (!ref && !dice) return [];
            return [{ ...(rollLabel ? { label: rollLabel } : {}), ...(ref ? { ref } : { dice }) }];
        }).slice(0, MAX_CUSTOM_ROLLS);
        out.push({ id, label, ...(description ? { description } : {}), ...(turn ? { turn } : {}), ...(rolls.length ? { rolls } : {}) });
    }
    return out;
}

// ============================================================================= Ausrüstung, Herleitung

/** Ist der Charakter mit dem ausgerüsteten Item geübt? Ohne Bedingung am Item immer. */
export function itemProficient(sheet: Pick<ComputedSheet, 'itemProficiency'>, item: Pick<EquippedItem, 'id'>): boolean {
    return sheet.itemProficiency?.[item.id] !== false;
}

/** Formel-Umgebung für Angriffe eines Items: wie der Bogen, dazu `item.proficient` (1/0). */
export function itemScope(template: GameTemplate, sheet: ComputedSheet, item: Pick<EquippedItem, 'id'>, extra: Record<string, FormulaValue> = {}): FormulaScope {
    return scopeFromSheet(template, sheet, { [ITEM_PROFICIENT_VAR]: itemProficient(sheet, item) ? 1 : 0, ...extra });
}

/** Plätze, die ein ausgerüstetes Item belegt (sein Platz + `occupies`). */
export function itemOccupiedSlots(item: Pick<EquippedItem, 'slot' | 'data'>): string[] {
    return [...new Set([item.slot, ...(item.data?.occupies ?? [])].filter((s): s is string => !!s))];
}

/**
 * Geht der Angriff gerade? Alle Plätze aus `requiresFree`, die die Vorlage kennt, müssen frei von **anderen**
 * ausgerüsteten Items sein (z. B. Langschwert zweihändig nur ohne Schild in der Nebenhand).
 */
export function actionAvailable(template: Pick<GameTemplate, 'slots'>, item: Pick<EquippedItem, 'id'>, action: ItemAction, equipped: Pick<EquippedItem, 'id' | 'slot' | 'data'>[]): boolean {
    const needed = action.requiresFree ?? [];
    if (!needed.length) return true;
    const known = new Set((template.slots ?? []).map(s => s.key));
    const taken = new Set(equipped.filter(e => e.id !== item.id).flatMap(itemOccupiedSlots));
    return needed.every(slot => !known.has(slot) || !taken.has(slot));
}

/** Hat eine Quelle (Item, Bonus, Merkmal) direkt Einfluss auf dieses Ziel? */
function touchedBy(sheet: ComputedSheet, target: string, source: string): boolean {
    const parts = sheet.values[target]?.parts ?? entryParts(sheet, target);
    if (parts?.some(p => p.op !== 'base' && p.source === source)) return true;
    return (sheet.variantSources?.[target] ?? []).some(v => v.source === source);
}

function entryParts(sheet: ComputedSheet, target: string): DerivationPart[] | undefined {
    const dot = target.indexOf('.');
    if (dot < 0) return undefined;
    const list = target.slice(0, dot);
    const key = target.slice(dot + 1);
    return sheet.entries[list]?.find(e => e.key === key)?.parts ?? sheet.pairs[list]?.find(p => p.key === key)?.parts;
}

/**
 * Alle Ziele (Werte `<wert>`, Einträge `<liste>.<eintrag>`, Ressourcen), auf die eine Quelle wirkt – direkt
 * (Modifikator, Variante) oder über Formeln (Kettenhemd → RK-Basis → RK). Für das Hervorheben im Bogen.
 */
export function affectedTargets(sheet: ComputedSheet, source: string): Set<string> {
    const deps = sheet.deps ?? {};
    const all = new Set<string>([...Object.keys(deps), ...Object.keys(sheet.variantSources ?? {})]);
    const affected = new Set([...all].filter(t => touchedBy(sheet, t, source)));
    // rückwärts: wer liest ein betroffenes Ziel?
    const readers = new Map<string, string[]>();
    for (const [target, reads] of Object.entries(deps)) for (const r of reads) readers.set(r, [...(readers.get(r) ?? []), target]);
    const queue = [...affected];
    while (queue.length) {
        const next = queue.pop()!;
        for (const reader of readers.get(next) ?? []) if (!affected.has(reader)) { affected.add(reader); queue.push(reader); }
    }
    return affected;
}

/** Wirkt irgendein Modifikator (auch über gelesene Werte) auf das Ziel? */
export function isModified(sheet: ComputedSheet, target: string, seen = new Set<string>()): boolean {
    if (seen.has(target)) return false;
    seen.add(target);
    const parts = sheet.values[target]?.parts ?? entryParts(sheet, target) ?? [];
    if (parts.some(p => p.op !== 'base') || sheet.variantSources?.[target]?.length) return true;
    return (sheet.deps?.[target] ?? []).some(dep => isModified(sheet, dep, seen));
}

// ============================================================================= Fortschritt

export interface TrackStatus {
    key: string;
    mode: ProgressionTrack['mode'];
    points: number | null;
    level: number | null;
    /** Schwelle der aktuellen Stufe / des letzten erreichten Schritts. */
    prevThreshold: number | null;
    nextThreshold: number | null;
    /** Mögliche Aufstiege (ohne Freigabe-Regel). */
    available: number;
    /** Aufstieg jetzt möglich (mit Freigabe-Regel der Kampagne). */
    canAdvance: boolean;
    /** Wartet auf Freigabe durch den DM. */
    awaitingApproval: boolean;
    applied: number;
}

const sortedThresholds = (rows: Record<string, number | string>): { key: number; at: number }[] =>
    Object.entries(rows).map(([k, v]) => ({ key: Number(k), at: num(v) })).filter(r => Number.isFinite(r.key)).sort((a, b) => a.key - b.key);

export function trackStatus(template: GameTemplate, trackKey: string, data: CharacterData, settings: CampaignTemplateSettings = {}): TrackStatus {
    const idx = indexTemplate(template);
    const track = idx.tracks.get(trackKey);
    if (!track) throw new FormulaError(`Unknown track "${trackKey}"`);
    const state = data.progression?.[trackKey] ?? {};
    const applied = num(state.applied);
    // Nur Werte, die es in der Vorlage gibt (ein gelöschter Wert zeigt sonst „0“)
    const points = track.value && idx.values.has(track.value) ? num(data.values?.[track.value]) : null;
    const level = track.level && idx.values.has(track.level) ? num(data.values?.[track.level], 1) : null;
    const rows = track.table ? idx.tables.get(track.table) ?? {} : {};
    let available = 0;
    let prevThreshold: number | null = null;
    let nextThreshold: number | null = null;

    if (track.mode === 'xp' && points !== null && level !== null) {
        const thresholds = sortedThresholds(rows);
        const reachable = thresholds.filter(t => t.at <= points).reduce((max, t) => Math.max(max, t.key), level);
        available = Math.max(0, reachable - level);
        prevThreshold = thresholds.find(t => t.key === level)?.at ?? null;
        nextThreshold = thresholds.find(t => t.key === level + 1)?.at ?? null;
    } else if (track.mode === 'thresholds' && points !== null) {
        const thresholds = sortedThresholds(rows).map(t => t.at).sort((a, b) => a - b);
        const reached = thresholds.filter(at => at <= points).length;
        available = Math.max(0, reached - applied);
        prevThreshold = reached > 0 ? thresholds[reached - 1] : 0;
        nextThreshold = thresholds[reached] ?? null;
    } else if (track.mode === 'milestone') {
        available = Math.max(0, num(state.granted) - applied);
    }
    const approved = num(state.approved);
    const needsApproval = !!settings.requireApproval && track.mode !== 'milestone';
    const canAdvance = available > 0 && (!needsApproval || approved > 0);
    return {
        key: trackKey, mode: track.mode, points, level, prevThreshold, nextThreshold, available, canAdvance,
        awaitingApproval: available > 0 && needsApproval && approved <= 0, applied,
    };
}

/**
 * Aufstiegsschritte, die für die neue Stufe gelten. `when` kennt `level` (neue Stufe) und – mit `scope` – alle Werte
 * des Bogens (z. B. `klasse == "kaempfer" and level == 6`).
 */
export function advancementStepsFor(
    template: GameTemplate, trackKey: string, newLevel: number, scope?: FormulaScope,
): { index: number; step: AdvancementStep }[] {
    return (template.advancement ?? []).map((step, index) => ({ index, step })).filter(({ step }) => {
        if (step.track !== trackKey) return false;
        const when = (step.when ?? 'always').trim();
        if (!when || when === 'always') return true;
        try {
            return formulaTruthy(evaluateFormula(when, { resolve: name => (name === 'level' ? newLevel : scope?.resolve(name)) }));
        } catch {
            return false;
        }
    });
}

/** Schlüssel einer Katalog-Auswahl im Aufstieg: `choices['catalog:<katalog>'] = { value: '<eintrag>' }`. */
export const ADVANCEMENT_CATALOG_PREFIX = 'catalog:';

export interface AdvancementFeature {
    catalog: string;
    catalogLabel: string;
    /** Name des Eintrags (z. B. „Kämpfer“), aus dem das Merkmal stammt */
    entryLabel: string;
    key: string;
    label: string;
    description: string;
}

export interface AdvancementCatalogChoice {
    catalog: string;
    label: string;
    /** Merkmal, das die Wahl verlangt (z. B. „Pfad des Barbaren“) */
    reason: string;
    reasonDescription: string;
    options: { key: string; label: string; description: string; icon?: string }[];
}

export interface AdvancementFeatChoice {
    /** Index des Punkte-Schritts */
    step: number;
    /** Auswahl-ID (`adv:<spur>:<stufe>:<katalog>`), unter der das Talent gespeichert wird */
    id: string;
    catalog: string;
    options: ComputedChoiceOption[];
}

export interface AdvancementPreview {
    newLevel: number;
    /** Merkmale, die mit der neuen Stufe (und den Auswahlen in `picks`) neu gelten */
    features: AdvancementFeature[];
    /** fällige Auswahlen aus Katalogen (z. B. Unterklasse), noch leer */
    catalogChoices: AdvancementCatalogChoice[];
    /**
     * Offene oder im Dialog getroffene Auswahlen an Merkmalen (nach dem Aufstieg). `required` = so viele müssen jetzt
     * gewählt werden (mit dieser Stufe neu fällig); ältere offene Auswahlen sind freiwillig (`required` 0).
     * `left` = davon noch offen (mit den Wahlen im Dialog); 0 = Aufstieg möglich.
     */
    choices: (ComputedChoice & { required: number; left: number })[];
    /** Talent statt Punkte: Optionen je Punkte-Schritt mit Auswahl-Katalog */
    feats: AdvancementFeatChoice[];
}

/** Auswahl-ID für ein Talent aus einem Aufstieg. */
export const advancementChoiceId = (trackKey: string, level: number, catalog: string) => `${CHOICE_ADV_PREFIX}${trackKey}:${level}:${catalog}`;
/** Schlüssel einer Merkmal-Auswahl im Aufstieg: `choices['choice:<id>'] = { entries: [...] }`. */
export const ADVANCEMENT_CHOICE_PREFIX = 'choice:';

/** Offene Auswahlen je Auswahl-ID (nur geltende, nicht freiwillige). */
function missingById(sheet: ComputedSheet): Map<string, number> {
    return new Map(sheet.choices.filter(c => c.active && !c.optional).map(c => [c.id, c.missing]));
}

const isEmptyValue = (v: unknown) => v === undefined || v === null || String(v).trim() === '';

/** Charakterdaten mit gesetzter neuer Stufe und den Katalog-Auswahlen (ohne Prüfung). */
function dataAtLevel(template: GameTemplate, data: CharacterData, trackKey: string, picks: Record<string, string>, choicePicks: Record<string, string[]> = {}): { data: CharacterData; newLevel: number } {
    const idx = indexTemplate(template);
    const track = idx.tracks.get(trackKey);
    const next: CharacterData = JSON.parse(JSON.stringify(data ?? {}));
    next.values ??= {};
    const state = next.progression?.[trackKey] ?? {};
    const newLevel = track?.level ? num(next.values[track.level], 1) + 1 : num(state.applied) + 1;
    if (track?.level) next.values[track.level] = newLevel;
    for (const [key, value] of Object.entries(picks)) if (value) next.values[key] = value;
    const extra = Object.entries(choicePicks).filter(([, keys]) => Array.isArray(keys));
    if (extra.length) next.choices = { ...(next.choices ?? {}), ...Object.fromEntries(extra) };
    return { data: next, newLevel };
}

/** Katalog-Einträge, die für den Charakter wählbar sind (passender Elterneintrag). */
function catalogOptionsFor(template: GameTemplate, catalog: TemplateCatalog, data: CharacterData): CatalogEntry[] {
    if (!catalog.parent) return catalog.entries;
    const parentCatalog = indexTemplate(template).catalogs.get(catalog.parent);
    const parentEntry = parentCatalog ? catalogEntryFor(parentCatalog, data.values?.[catalog.parent]) : undefined;
    if (!parentEntry) return [];
    return catalog.entries.filter(e => !e.parent || e.parent === parentEntry.key);
}

/**
 * Vorschau für den Aufstiegsdialog: was mit der neuen Stufe neu gilt und welche Katalog-Auswahlen fällig sind.
 * Fällig = ein geltendes Merkmal trägt den Schlüssel eines Katalogs (z. B. `unterklasse`) und dessen Wert ist leer.
 * `picks` (Katalog → Eintrag) zeigt die Merkmale einer schon im Dialog getroffenen Wahl mit an.
 */
export function advancementPreview(
    template: GameTemplate, data: CharacterData, trackKey: string, picks: Record<string, string> = {},
    equipped: EquippedItem[] = [], language = 'de', choicePicks: Record<string, string[]> = {},
): AdvancementPreview {
    const before = computeSheet(template, data, equipped, language);
    const { data: next, newLevel } = dataAtLevel(template, data, trackKey, picks, choicePicks);
    const after = computeSheet(template, next, equipped, language);
    const idx = indexTemplate(template);
    const features: AdvancementFeature[] = [];
    const catalogChoices: AdvancementCatalogChoice[] = [];
    for (const catalog of template.catalogs ?? []) {
        if (catalog.disabled) continue;
        const now = after.catalogs[catalog.key];
        if (!now?.key) continue;
        const was = before.catalogs[catalog.key];
        const wasActive = new Set(was && was.key === now.key ? was.features.filter(f => f.active).map(f => f.key) : []);
        for (const f of now.features) {
            if (!f.active) continue;
            const target = idx.catalogs.get(f.key);
            if (target && !target.disabled && target.key !== catalog.key && isEmptyValue(data.values?.[target.key])) {
                const options = catalogOptionsFor(template, target, next);
                if (options.length && !catalogChoices.some(c => c.catalog === target.key)) {
                    catalogChoices.push({
                        catalog: target.key,
                        label: labelText(target.label, language) || target.key,
                        reason: f.label,
                        reasonDescription: f.description,
                        options: options.map(e => ({
                            key: e.key, label: labelText(e.label, language) || e.key, description: labelText(e.description, language),
                            ...(typeof e.icon === 'string' ? { icon: e.icon } : {}),
                        })),
                    });
                }
            }
            if (wasActive.has(f.key)) continue;
            features.push({
                catalog: catalog.key, catalogLabel: labelText(catalog.label, language) || catalog.key, entryLabel: now.label,
                key: f.key, label: f.label, description: f.description,
            });
        }
    }
    // Auswahlen an Merkmalen: offene (auch ältere, z. B. nach einem Vorlagen-Update) und die im Dialog getroffenen
    // Pflicht ist nur, was mit dieser Stufe neu fällig wird (ältere offene Auswahlen bleiben freiwillig)
    const wasMissing = missingById(before);
    const base = Object.keys(choicePicks).length ? computeSheet(template, dataAtLevel(template, data, trackKey, picks).data, equipped, language) : after;
    const dueNow = missingById(base);
    const choices = after.choices
        .filter(c => c.active && (c.missing > 0 || choicePicks[c.id] !== undefined))
        .map(c => {
            const was = c.optional ? c.missing : (wasMissing.get(c.id) ?? 0);
            return { ...c, required: Math.max(0, (dueNow.get(c.id) ?? 0) - was), left: c.optional ? 0 : Math.max(0, c.missing - was) };
        });
    // Talent statt Punkte: Optionen mit Voraussetzungen auf der neuen Stufe
    const feats: AdvancementFeatChoice[] = [];
    const scope = scopeFromSheet(template, after, { level: newLevel });
    const counts = new Map(Object.entries(after.pickCounts));
    for (const { index, step } of advancementStepsFor(template, trackKey, newLevel, scope)) {
        if (step.type !== 'points' || !step.orCatalog || !idx.catalogs.get(step.orCatalog)?.pool) continue;
        const id = advancementChoiceId(trackKey, newLevel, step.orCatalog);
        const holds = (f: string) => { try { return formulaTruthy(evaluateFormula(f, scope)); } catch { return false; } };
        const options = choiceOptions(idx, { catalog: step.orCatalog, categories: step.orCategories }, storedChoice(next, id), counts, holds, language);
        feats.push({ step: index, id, catalog: step.orCatalog, options });
    }
    return { newLevel, features, catalogChoices, choices, feats };
}

export type AdvancementChoice =
    | { mode: 'roll' | 'average' }
    | { alloc: Record<string, number> }
    | { alloc?: Record<string, number>; feat: string }
    | { value: string }
    | { entries: string[] }
    | { label: string }
    | { text: string }
    | Record<string, never>;

export interface AdvancementResult {
    data: CharacterData;
    /** Protokollzeilen (ohne Spielername). */
    log: string[];
    newLevel: number;
}

/**
 * Führt einen Aufstieg aus (Server, Zufall per `rng`). Prüft Auswahlen gegen die Vorlage.
 * `hpMode` der Kampagne überschreibt die Wahl bei `rollOrAverage`.
 */
export function applyAdvancement(
    template: GameTemplate, data: CharacterData, trackKey: string, choices: Record<string, AdvancementChoice>,
    rng: DiceRng, settings: CampaignTemplateSettings = {}, equipped: EquippedItem[] = [], language = 'de',
): AdvancementResult {
    const idx = indexTemplate(template);
    const track = idx.tracks.get(trackKey);
    if (!track) throw new FormulaError(`Unknown track "${trackKey}"`);
    const status = trackStatus(template, trackKey, data, settings);
    if (!status.canAdvance) throw new FormulaError('No advancement available');

    const next: CharacterData = JSON.parse(JSON.stringify(data));
    next.values ??= {};
    next.lists ??= {};
    next.notes ??= {};
    next.progression ??= {};
    const state = { ...(next.progression[trackKey] ?? {}) };
    const newLevel = track.level ? num(next.values[track.level], 1) + 1 : num(state.applied) + 1;
    const log: string[] = [];

    // Katalog-Auswahlen (z. B. Unterklasse) zuerst: nur fällige, leere Kataloge, Eintrag muss passen
    const catalogPicks = Object.entries(choices).filter(([key]) => key.startsWith(ADVANCEMENT_CATALOG_PREFIX));
    if (catalogPicks.length) {
        const due = new Set(advancementPreview(template, data, trackKey, {}, equipped, language).catalogChoices.map(c => c.catalog));
        for (const [key, raw] of catalogPicks) {
            const catalogKey = key.slice(ADVANCEMENT_CATALOG_PREFIX.length);
            const value = String((raw as { value?: unknown })?.value ?? '').trim();
            if (!value) continue;
            const catalog = idx.catalogs.get(catalogKey);
            if (!catalog || catalog.disabled || !due.has(catalogKey)) throw new FormulaError(`Catalog "${catalogKey}" cannot be chosen now`);
            const entry = catalogOptionsFor(template, catalog, next).find(e => e.key === value);
            if (!entry) throw new FormulaError(`Catalog "${catalogKey}": unknown entry "${value}"`);
            next.values[catalogKey] = entry.key;
            log.push(`${labelText(catalog.label, language) || catalogKey}: ${labelText(entry.label, language) || entry.key}`);
        }
    }

    const sheet = computeSheet(template, next, equipped, language);
    const scope = scopeFromSheet(template, sheet, { level: newLevel });

    for (const { index, step } of advancementStepsFor(template, trackKey, newLevel, scope)) {
        const choice = (choices[String(index)] ?? {}) as any;
        const label = labelText(step.label, language) || step.type;
        switch (step.type) {
            case 'rollOrAverage': {
                const target = step.target && idx.values.get(step.target);
                if (!target || target.kind !== 'input') throw new FormulaError(`Step ${index}: target must be an input value`);
                const dice = resolveDiceText(step.dice ?? '1d6', scope);
                const mode = settings.hpMode === 'average' ? 'average' : settings.hpMode === 'roll' ? 'roll' : (choice.mode === 'roll' ? 'roll' : 'average');
                const base = mode === 'roll' ? rollDice(dice, rng).total : averageDice(dice);
                const add = step.add ? formulaNumber(evaluateFormula(step.add, scope)) : 0;
                const gain = Math.max(step.min ?? 1, base + add);
                next.values[target.key] = num(next.values[target.key]) + gain;
                log.push(`${label}: ${mode === 'roll' ? `${dice} = ${base}` : `Ø ${dice} = ${base}`}${add ? ` ${add >= 0 ? '+' : '−'} ${Math.abs(add)}` : ''} → +${gain}`);
                break;
            }
            case 'points': {
                const feat = typeof choice.feat === 'string' ? choice.feat.trim().slice(0, 100) : '';
                if (feat && step.orCatalog) {
                    // Talent statt Punkte aus dem Auswahl-Katalog: Voraussetzungen auf der neuen Stufe
                    const id = advancementChoiceId(trackKey, newLevel, step.orCatalog);
                    const levelData = dataAtLevel(template, next, trackKey, {}).data;
                    if (track.level) levelData.values[track.level] = newLevel;
                    const levelSheet = computeSheet(template, levelData, equipped, language);
                    const levelScope = scopeFromSheet(template, levelSheet, { level: newLevel });
                    const holds = (f: string) => { try { return formulaTruthy(evaluateFormula(f, levelScope)); } catch { return false; } };
                    const option = choiceOptions(idx, { catalog: step.orCatalog, categories: step.orCategories }, [], new Map(Object.entries(levelSheet.pickCounts)), holds, language)
                        .find(o => o.key === feat || o.label.toLowerCase() === feat.toLowerCase()); // Name geht auch (ältere Clients)
                    if (!option) throw new FormulaError(`Step ${index}: unknown feat "${feat}"`);
                    if (!option.available) throw new FormulaError(`Step ${index}: "${option.label}" cannot be chosen (${option.reason})`);
                    next.choices = { ...(next.choices ?? {}), [id]: [option.key] };
                    log.push(`${label}: ${option.label}`);
                    break;
                }
                if (feat && step.orList) {
                    // Talent statt Punkte: Eintrag in die Liste (Schlüssel, wenn der Name einem Listeneintrag entspricht)
                    const list = idx.lists.get(step.orList);
                    if (!list || list.type !== 'chips') throw new FormulaError(`Step ${index}: orList must be a chips list`);
                    const lower = feat.toLowerCase();
                    const known = (list.entries ?? []).find(e => e.key === feat
                        || (typeof e.label === 'string' ? [e.label] : Object.values(e.label ?? {})).some(n => typeof n === 'string' && n.toLowerCase() === lower));
                    const chips = Array.isArray(next.lists[list.key]) ? [...(next.lists[list.key] as string[])] : [];
                    chips.push(known ? known.key : feat);
                    next.lists[list.key] = chips;
                    log.push(`${label}: ${known ? labelText(known.label, language) || known.key : feat}`);
                    break;
                }
                const alloc = isRecord(choice.alloc) ? choice.alloc as Record<string, number> : {};
                const allowed = new Set(step.targets ?? []);
                const amount = step.amount ?? 0;
                let total = 0;
                const changes: string[] = [];
                for (const [key, raw] of Object.entries(alloc)) {
                    const n = Math.floor(num(raw));
                    if (n <= 0) continue;
                    if (!allowed.has(key)) throw new FormulaError(`Step ${index}: "${key}" is not allowed`);
                    if (step.maxPer && n > step.maxPer) throw new FormulaError(`Step ${index}: at most ${step.maxPer} per value`);
                    const current = num(next.values[key]);
                    if (step.cap !== undefined && current + n > step.cap) throw new FormulaError(`Step ${index}: "${key}" would exceed ${step.cap}`);
                    total += n;
                    next.values[key] = current + n;
                    changes.push(`${labelText(idx.values.get(key)?.label, language) || key} +${n}`);
                }
                if (total > amount) throw new FormulaError(`Step ${index}: at most ${amount} points`);
                if (step.orCatalog) {
                    // Mit Talent-Alternative: entweder alle Punkte verteilen (soweit die Obergrenzen es zulassen) oder ein Talent
                    const room = (step.targets ?? []).reduce((sum, key) => {
                        const before = num(data.values?.[key]);
                        const headroom = step.cap !== undefined ? Math.max(0, step.cap - before) : amount;
                        return sum + Math.min(step.maxPer ?? amount, headroom);
                    }, 0);
                    if (total < Math.min(amount, room)) throw new FormulaError(`Step ${index}: distribute all ${amount} points or choose a feat`);
                }
                log.push(`${label}: ${changes.length ? changes.join(', ') : '—'}`);
                break;
            }
            case 'choose': {
                const list = step.list ? idx.lists.get(step.list) : undefined;
                if (!list || list.type !== 'entries' || !step.field) throw new FormulaError(`Step ${index}: needs an entries list and a field`);
                const picked: string[] = Array.isArray(choice.entries) ? choice.entries.map(String) : [];
                if (picked.length > (step.count ?? 1)) throw new FormulaError(`Step ${index}: at most ${step.count ?? 1} entries`);
                const stored = isRecord(next.lists[list.key]) ? { ...(next.lists[list.key] as Record<string, unknown>) } : {};
                const known = new Set(entriesOf(list, next).map(e => e.key));
                const names: string[] = [];
                for (const key of picked) {
                    if (!known.has(key)) throw new FormulaError(`Step ${index}: unknown entry "${key}"`);
                    stored[key] = { ...(isRecord(stored[key]) ? stored[key] as object : {}), [step.field]: step.value ?? 1 };
                    names.push(labelText((list.entries ?? []).find(e => e.key === key)?.label, language) || key);
                }
                next.lists[list.key] = stored;
                log.push(`${label}: ${names.join(', ') || '—'}`);
                break;
            }
            case 'addEntry': {
                const list = step.list ? idx.lists.get(step.list) : undefined;
                if (!list) throw new FormulaError(`Step ${index}: unknown list`);
                const text = String(choice.label ?? '').trim().slice(0, 200);
                if (!text) { log.push(`${label}: —`); break; }
                if (list.type === 'chips') {
                    const chips = Array.isArray(next.lists[list.key]) ? [...(next.lists[list.key] as string[])] : [];
                    chips.push(text);
                    next.lists[list.key] = chips;
                } else if (list.type === 'entries') {
                    const stored = isRecord(next.lists[list.key]) ? { ...(next.lists[list.key] as Record<string, unknown>) } : {};
                    const key = `custom_${Object.keys(stored).length + 1}_${Math.floor(rng(1_000_000))}`;
                    stored[key] = { label: text, custom: true, ...(step.field ? { [step.field]: step.value ?? 1 } : {}) };
                    next.lists[list.key] = stored;
                }
                log.push(`${label}: ${text}`);
                break;
            }
            case 'set': {
                const target = step.target && idx.values.get(step.target);
                if (!target || target.kind !== 'input') throw new FormulaError(`Step ${index}: target must be an input value`);
                const value = evaluateFormula(step.formula ?? String(step.value ?? 0), scope);
                next.values[target.key] = Array.isArray(value) ? null : value;
                log.push(`${label}: ${labelText(target.label, language)} = ${String(next.values[target.key])}`);
                break;
            }
            case 'note': {
                const text = String(choice.text ?? '').trim().slice(0, 2000);
                if (text) {
                    const noteKey = `advancement_${trackKey}`;
                    next.notes[noteKey] = [next.notes[noteKey], `${newLevel}: ${text}`].filter(Boolean).join('\n');
                }
                log.push(`${label}${text ? `: ${text}` : ''}`);
                break;
            }
            default: break;
        }
    }

    if (track.level) next.values[track.level] = newLevel;

    // Auswahlen an Merkmalen (Kampfstil, Expertise, Unterauswahlen des Talents …) und Pflicht-Prüfung
    const choicePicks = Object.entries(choices).filter(([key]) => key.startsWith(ADVANCEMENT_CHOICE_PREFIX));
    for (const [key, raw] of choicePicks) {
        const id = key.slice(ADVANCEMENT_CHOICE_PREFIX.length);
        if (!CHOICE_ID_PATTERN.test(id)) throw new FormulaError(`Invalid choice "${id}"`);
        const entries = Array.isArray((raw as { entries?: unknown })?.entries) ? ((raw as { entries: unknown[] }).entries).map(String).filter(k => CHOICE_KEY_PATTERN.test(k)) : [];
        next.choices = { ...(next.choices ?? {}), [id]: entries.slice(0, 30) };
    }
    if (next.choices || choicePicks.length || (template.catalogs ?? []).some(c => !c.disabled)) {
        const finalSheet = computeSheet(template, next, equipped, language);
        const before = data.choices ?? {};
        for (const [key] of choicePicks) {
            const id = key.slice(ADVANCEMENT_CHOICE_PREFIX.length);
            const site = finalSheet.choices.find(c => c.id === id);
            if (!site) throw new FormulaError(`Unknown choice "${id}"`);
            const picked = next.choices?.[id] ?? [];
            if (picked.length > site.count) throw new FormulaError(`${site.label}: at most ${site.count}`);
            if (picked.some(k => picked.filter(x => x === k).length > site.maxPer)) throw new FormulaError(`${site.label}: at most ${site.maxPer}× the same option`);
            for (const k of picked) {
                const option = site.options.find(o => o.key === k);
                const keptFromBefore = (before[id] ?? []).includes(k);
                if (!option || (!option.available && option.reason !== 'max' && !keptFromBefore)) throw new FormulaError(`${site.label}: "${k}" cannot be chosen`);
            }
            if (picked.length) log.push(`${site.label}: ${site.picked.map(p => p.label).join(', ')}`);
        }
        // Mit dieser Stufe neu fällige Auswahlen müssen getroffen sein; ältere offene dürfen offen bleiben
        const wasMissing = missingById(computeSheet(template, data, equipped, language));
        const open = finalSheet.choices.filter(c => c.active && !c.optional && c.missing > (wasMissing.get(c.id) ?? 0));
        if (open.length) throw new FormulaError(`Missing choice: ${open.map(c => c.label).join(', ')}`);
    }
    state.applied = num(state.applied) + 1;
    if (settings.requireApproval && track.mode !== 'milestone') state.approved = Math.max(0, num(state.approved) - 1);
    state.requested = false;
    next.progression[trackKey] = state;
    return { data: next, log, newLevel };
}

// ============================================================================= Prüfphase (Erfahrungshäkchen)

export interface PhaseResult {
    list: string;
    entry: string;
    side?: 'left' | 'right';
    label: string;
    from: number;
    roll: number;
    success: boolean;
    to: number;
}

/** Würfelt alle Häkchen eines Charakters für eine Spur `checkmarks` (Server). */
export function rollCheckmarkPhase(template: GameTemplate, trackKey: string, data: CharacterData, rng: DiceRng, language = 'de'): PhaseResult[] {
    const idx = indexTemplate(template);
    const track = idx.tracks.get(trackKey);
    if (!track || track.mode !== 'checkmarks') throw new FormulaError('Track is not a checkmark track');
    const sheet = computeSheet(template, data, [], language);
    const results: PhaseResult[] = [];
    const run = (list: TemplateList, entry: string, side: 'left' | 'right' | undefined, label: string, from: number, max: number) => {
        const roll = rollDice(track.dice || '1d20', rng);
        const vars: Record<string, FormulaValue> = { natural: roll.natural, roll: roll.total, value: from };
        const scope = scopeFromSheet(template, sheet, vars);
        const success = formulaTruthy(evaluateFormula(track.success || 'roll > value', scope));
        // Zuwachs: Formel oder Würfelausdruck (z. B. `1d6`)
        const gainText = (track.gain || '1').trim();
        const gain = !success ? 0 : isDiceNotation(gainText) ? rollDice(gainText, rng).total : formulaNumber(evaluateFormula(gainText, scope));
        results.push({ list: list.key, entry, side, label, from, roll: roll.total, success, to: Math.min(max, from + gain) });
    };
    for (const listKey of track.lists ?? []) {
        const list = idx.lists.get(listKey);
        if (!list?.checkmarks) continue;
        if (list.type === 'pairs') {
            for (const pair of sheet.pairs[list.key] ?? []) {
                const sum = list.sum ?? 20;
                if (pair.check) run(list, pair.key, 'left', pair.leftLabel, pair.left, sum);
                if (pair.checkRight) run(list, pair.key, 'right', pair.rightLabel, pair.right, sum);
            }
        } else if (list.type === 'entries') {
            const field = track.field ?? (list.fields ?? []).find(f => f.type === 'number')?.key;
            const max = (list.fields ?? []).find(f => f.key === field)?.max ?? 1000;
            for (const entry of sheet.entries[list.key] ?? []) {
                if (!entry.check || !field) continue;
                run(list, entry.key, undefined, entry.label, num(entry.fields[field]), max);
            }
        }
    }
    return results;
}

/** Übernimmt bestätigte Ergebnisse der Prüfphase und löscht alle Häkchen der Spur. */
export function applyPhaseResults(template: GameTemplate, trackKey: string, data: CharacterData, results: PhaseResult[]): CharacterData {
    const idx = indexTemplate(template);
    const track = idx.tracks.get(trackKey);
    if (!track) return data;
    const next: CharacterData = JSON.parse(JSON.stringify(data));
    next.lists ??= {};
    for (const result of results) {
        const list = idx.lists.get(result.list);
        if (!list) continue;
        const stored = isRecord(next.lists[list.key]) ? next.lists[list.key] as Record<string, any> : {};
        if (list.type === 'pairs') {
            const sum = list.sum ?? 20;
            const entry = { ...(stored[result.entry] ?? {}) };
            entry.left = result.side === 'right' ? sum - result.to : result.to;
            stored[result.entry] = entry;
        } else if (list.type === 'entries') {
            const field = track.field ?? (list.fields ?? []).find(f => f.type === 'number')?.key;
            if (field) stored[result.entry] = { ...(stored[result.entry] ?? {}), [field]: result.to };
        }
        next.lists[list.key] = stored;
    }
    for (const listKey of track.lists ?? []) {
        const stored = next.lists[listKey];
        if (!isRecord(stored)) continue;
        for (const value of Object.values(stored)) {
            if (isRecord(value)) { delete value.check; delete value.checkRight; }
        }
    }
    return next;
}

// ============================================================================= Eingaben bereinigen

const MAX_TEXT = 2000;
const MAX_NOTE = 20000;

function coerceField(field: ListField, value: unknown): unknown {
    switch (field.type) {
        case 'number': {
            if (value === null || value === undefined || value === '') return field.default ?? null;
            let n = num(value, NaN);
            if (!Number.isFinite(n)) return field.default ?? null;
            if (field.min !== undefined) n = Math.max(field.min, n);
            if (field.max !== undefined) n = Math.min(field.max, n);
            return n;
        }
        case 'flag': return value === true;
        case 'choice': {
            const options = (field.options ?? []).map(o => (typeof o === 'number' ? o : optionKey(o)));
            const match = options.find(o => String(o) === String(value));
            return match ?? field.default ?? options[0] ?? null;
        }
        case 'longText': return typeof value === 'string' ? value.slice(0, MAX_NOTE) : null;
        default: return typeof value === 'string' || typeof value === 'number' ? String(value).slice(0, MAX_TEXT) : null;
    }
}

/**
 * Punkte- und Stufenwert einer Spur nur, wenn die Art sie nutzt: Punkte bei `xp`/`thresholds`, Stufe bei `xp`/`milestone`.
 * Beim Umstellen im Builder bleiben die alten Felder sonst unsichtbar stehen (z. B. EP bei Meilensteinen).
 */
export function trackValueKey(track: ProgressionTrack): string | undefined {
    return track.mode === 'xp' || track.mode === 'thresholds' ? track.value || undefined : undefined;
}
export function trackLevelKey(track: ProgressionTrack): string | undefined {
    return track.mode === 'xp' || track.mode === 'milestone' ? track.level || undefined : undefined;
}
/** Spur ohne Felder, die ihre Art nicht nutzt. */
export function activeTrack(track: ProgressionTrack): ProgressionTrack {
    const { value: _value, level: _level, ...rest } = track;
    const value = trackValueKey(track);
    const level = trackLevelKey(track);
    return { ...rest, ...(value ? { value } : {}), ...(level ? { level } : {}) } as ProgressionTrack;
}

/** Werte, die nur über Fortschritt/Aufstieg geändert werden (Spieler dürfen sie nicht direkt setzen). */
export function progressionControlledValues(template: GameTemplate): Set<string> {
    const keys = new Set<string>();
    for (const track of template.progression ?? []) {
        const value = trackValueKey(track);
        const level = trackLevelKey(track);
        if (value) keys.add(value);
        if (level) keys.add(level);
    }
    return keys;
}

/**
 * Bereinigt Charakterdaten gegen die Vorlage (Server, vor jedem Speichern).
 * Nicht-DMs können DM-Werte, DM-Boni, Fortschritts-Werte und Fortschrittsstatus nicht ändern.
 */
export function sanitizeCharacterData(template: GameTemplate, input: unknown, previous: CharacterData, options: { isDm: boolean }): CharacterData {
    const raw = isRecord(input) ? input : {};
    const idx = indexTemplate(template);
    const controlled = progressionControlledValues(template);
    const result: CharacterData = { values: {}, lists: {}, resources: {}, bonuses: [], notes: {}, progression: previous.progression ?? {} };

    const rawValues = isRecord(raw.values) ? raw.values : {};
    for (const def of template.values ?? []) {
        if (def.kind !== 'input') continue;
        const locked = (def.editableBy === 'dm' && !options.isDm) || (controlled.has(def.key) && !options.isDm);
        const incoming = locked ? previous.values?.[def.key] : rawValues[def.key];
        const fallback = previous.values?.[def.key] ?? defaultValueOf(def, idx.catalogs.get(def.key));
        if (incoming === undefined) { result.values[def.key] = fallback; continue; }
        switch (def.type ?? 'number') {
            case 'number': {
                let n = num(incoming, NaN);
                if (!Number.isFinite(n)) { result.values[def.key] = fallback; break; }
                if (def.min !== undefined) n = Math.max(def.min, n);
                if (def.max !== undefined) n = Math.min(def.max, n);
                result.values[def.key] = n;
                break;
            }
            case 'flag': result.values[def.key] = incoming === true; break;
            case 'choice': {
                const catalog = idx.catalogs.get(def.key);
                if (catalog) {
                    // Katalog: Schlüssel eines Eintrags, leer, alter Name → Schlüssel, sonst eigener Text (wenn erlaubt)
                    const text = String(incoming ?? '').trim().slice(0, 100);
                    const entry = catalogEntryFor(catalog, text);
                    result.values[def.key] = entry ? entry.key : catalog.allowCustom ? text : fallback;
                    break;
                }
                const keys = (def.options ?? []).map(optionKey);
                result.values[def.key] = keys.includes(String(incoming)) ? String(incoming) : fallback;
                break;
            }
            default: result.values[def.key] = typeof incoming === 'string' || typeof incoming === 'number' ? String(incoming).slice(0, MAX_TEXT) : fallback;
        }
    }

    const rawLists = isRecord(raw.lists) ? raw.lists : {};
    for (const list of template.lists ?? []) {
        const locked = list.editableBy === 'dm' && !options.isDm;
        const incoming = locked ? previous.lists?.[list.key] : (rawLists[list.key] ?? previous.lists?.[list.key]);
        if (list.type === 'pairs') {
            const sum = list.sum ?? 20;
            const src = isRecord(incoming) ? incoming : {};
            const out: Record<string, unknown> = {};
            for (const entry of list.entries ?? []) {
                const e = isRecord(src[entry.key]) ? src[entry.key] as Record<string, unknown> : {};
                out[entry.key] = {
                    left: Math.min(sum, Math.max(0, Math.round(num(e.left, num(entry.default, Math.floor(sum / 2)))))),
                    ...(list.checkmarks && e.check === true ? { check: true } : {}),
                    ...(list.checkmarks && e.checkRight === true ? { checkRight: true } : {}),
                };
            }
            result.lists[list.key] = out;
        } else if (list.type === 'table') {
            const rows = Array.isArray(incoming) ? incoming.filter(isRecord).slice(0, 100) : [];
            result.lists[list.key] = rows.map(row => Object.fromEntries((list.columns ?? []).map(c => [c.key, coerceField(c, row[c.key])])));
        } else if (list.type === 'chips') {
            const chips = Array.isArray(incoming) ? incoming : [];
            result.lists[list.key] = [...new Set(chips.filter((c): c is string => typeof c === 'string').map(c => c.trim().slice(0, 100)).filter(Boolean))].slice(0, 100);
        } else {
            const src = isRecord(incoming) ? incoming : {};
            const out: Record<string, unknown> = {};
            const templateKeys = new Set((list.entries ?? []).map(e => e.key));
            const mayAdd = list.allowCustom || (list.fields ?? []).some(f => f.type === 'spellRef');
            let count = 0;
            for (const [key, value] of Object.entries(src)) {
                if (!isRecord(value) || count >= 500) continue;
                if (!templateKeys.has(key) && (!mayAdd || !TEMPLATE_KEY_PATTERN.test(key.replace(/[^a-z0-9_]/g, '_')))) continue;
                if (!/^[A-Za-z0-9_-]{1,64}$/.test(key)) continue;
                const entry: Record<string, unknown> = {};
                for (const field of list.fields ?? []) {
                    if (field.fixed && templateKeys.has(key)) continue;
                    if (value[field.key] !== undefined) entry[field.key] = coerceField(field, value[field.key]);
                }
                if (list.checkmarks && value.check === true) entry.check = true;
                if (!templateKeys.has(key)) {
                    entry.custom = true;
                    entry.label = typeof value.label === 'string' ? value.label.slice(0, 200) : key;
                }
                out[key] = entry;
                count++;
            }
            result.lists[list.key] = out;
        }
    }

    const rawResources = isRecord(raw.resources) ? raw.resources : {};
    for (const def of template.resources ?? []) {
        const src = isRecord(rawResources[def.key]) ? rawResources[def.key] as Record<string, unknown> : (previous.resources?.[def.key] ?? {});
        const entry: { current?: number; temp?: number } = {};
        if (src.current !== undefined && src.current !== null) entry.current = Math.min(1_000_000, Math.max(0, Math.round(num(src.current))));
        if (def.temp && src.temp !== undefined) entry.temp = Math.min(1_000_000, Math.max(0, Math.round(num(src.temp))));
        result.resources[def.key] = entry;
    }

    const sanitizeBonus = (b: Record<string, unknown>, by: 'dm' | 'player'): CharacterBonus | null => {
        const op = String(b.op ?? 'add') as ModifierOp;
        if (!['add', 'set', 'min', 'max', 'append', 'variant'].includes(op)) return null;
        const target = String(b.target ?? '');
        if (!target || target.length > 130) return null;
        const value = String(b.value ?? '').slice(0, 200);
        if (op !== 'append' && op !== 'variant') {
            try { parseFormula(value); } catch { return null; }
        }
        return {
            id: /^[A-Za-z0-9_-]{1,40}$/.test(String(b.id ?? '')) ? String(b.id) : `b${Math.random().toString(36).slice(2, 10)}`,
            target, op, value,
            reason: String(b.reason ?? '').slice(0, 200),
            by,
            until: b.until ? String(b.until).slice(0, 100) : null,
        };
    };
    const rawBonuses = Array.isArray(raw.bonuses) ? raw.bonuses.filter(isRecord) : [];
    if (options.isDm) {
        result.bonuses = rawBonuses.map(b => sanitizeBonus(b, b.by === 'player' ? 'player' : 'dm')).filter((b): b is CharacterBonus => !!b).slice(0, 50);
    } else {
        const dmBonuses = (previous.bonuses ?? []).filter(b => b.by === 'dm');
        const playerBonuses = rawBonuses.filter(b => b.by !== 'dm').map(b => sanitizeBonus(b, 'player')).filter((b): b is CharacterBonus => !!b);
        result.bonuses = [...dmBonuses, ...playerBonuses].slice(0, 50);
    }

    const rawNotes = isRecord(raw.notes) ? raw.notes : previous.notes ?? {};
    for (const [key, value] of Object.entries(rawNotes).slice(0, 50)) {
        if (typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(key)) result.notes[key] = value.slice(0, MAX_NOTE);
    }
    if (previous.startItems?.length) result.startItems = [...previous.startItems];
    const size = raw.size === undefined ? previous.size : raw.size;
    if (isBodySize(size)) result.size = size;
    // Eigene Merkmale ändert nur der DM
    const custom = sanitizeCustomFeatures(template, options.isDm && raw.customFeatures !== undefined ? raw.customFeatures : previous.customFeatures);
    if (custom.length) result.customFeatures = custom;
    const movement = raw.movement === undefined ? previous.movement : raw.movement;
    if (Array.isArray(movement)) {
        const modes = [...new Set(movement.filter(isMovementMode))];
        if (modes.length) result.movement = modes;
    }
    // Auswahlen: Talente aus Aufstiegen und frei vergebene ändert nur der DM (deren Unterauswahlen auch Spieler);
    // übrig bleibt nur, was als Auswahl der Vorlage existiert und auflösbar ist
    const rawChoices = isRecord(raw.choices) ? raw.choices : undefined;
    const prevChoices = previous.choices ?? {};
    const merged: Record<string, string[]> = {};
    for (const id of new Set([...Object.keys(prevChoices), ...Object.keys(rawChoices ?? {})])) {
        if (!CHOICE_ID_PATTERN.test(id) || Object.keys(merged).length >= 300) continue;
        const locked = !options.isDm && !id.includes('#') && (id.startsWith(CHOICE_ADV_PREFIX) || id.startsWith(CHOICE_FREE_PREFIX));
        const value = locked || !rawChoices ? prevChoices[id] : rawChoices[id];
        const keys = Array.isArray(value) ? value.filter((k): k is string => typeof k === 'string' && CHOICE_KEY_PATTERN.test(k)).slice(0, 30) : [];
        if (keys.length) merged[id] = keys;
    }
    if (Object.keys(merged).length) {
        result.choices = merged;
        const walk = walkChoices(template, result);
        const known = new Set(walk.sites.map(site => site.id));
        const resolved = new Map<string, string[]>();
        for (const pick of walk.picks) if (!pick.granted) resolved.set(pick.id, [...(resolved.get(pick.id) ?? []), pick.entry.key]);
        const kept: Record<string, string[]> = {};
        for (const [id, keys] of Object.entries(merged)) {
            const ok = resolved.get(id) ?? [];
            if ((known.has(id) || id.startsWith(CHOICE_ADV_PREFIX) || id.startsWith(CHOICE_FREE_PREFIX)) && ok.length) kept[id] = keys.filter(k => ok.includes(k));
        }
        if (Object.keys(kept).length) result.choices = kept;
        else delete result.choices;
    }
    void idx;
    return result;
}

// ============================================================================= Vorlage prüfen

export interface TemplateIssue {
    level: 'error' | 'warning';
    path: string;
    message: string;
}

const CHECK_VARS = ['roll', 'natural', 'dice', 'successes', 'value', 'bonus', 'target', 'total'];

/**
 * Prüft eine Vorlage: Schlüssel, Formeln (unbekannte Namen, Syntax), Zirkelbezüge, Verweise, Layout.
 * Fehler (`error`) verhindern das Veröffentlichen, Warnungen nicht.
 */
export function validateTemplate(template: GameTemplate): TemplateIssue[] {
    const issues: TemplateIssue[] = [];
    const error = (path: string, message: string) => issues.push({ level: 'error', path, message });
    const warn = (path: string, message: string) => issues.push({ level: 'warning', path, message });

    const idx = indexTemplate(template);
    const identifiers = new Map<string, string>();
    const claim = (key: string, path: string) => {
        if (!TEMPLATE_KEY_PATTERN.test(key)) { error(path, `Invalid key "${key}" (a–z, 0–9, _; starts with a letter)`); return; }
        if (RESERVED_NAMES.includes(key)) { error(path, `"${key}" is a reserved name`); return; }
        const existing = identifiers.get(key);
        if (existing) error(path, `Key "${key}" is already used in ${existing}`);
        else identifiers.set(key, path);
    };
    (template.values ?? []).forEach((v, i) => claim(v.key, `values[${i}]`));
    (template.lists ?? []).forEach((l, i) => claim(l.key, `lists[${i}]`));
    (template.resources ?? []).forEach((r, i) => claim(r.key, `resources[${i}]`));
    (template.tables ?? []).forEach((t, i) => claim(t.key, `tables[${i}]`));

    const uniqueIn = (items: { key: string }[] | undefined, path: string) => {
        const seen = new Set<string>();
        (items ?? []).forEach((item, i) => {
            if (!TEMPLATE_KEY_PATTERN.test(item.key)) error(`${path}[${i}]`, `Invalid key "${item.key}"`);
            if (seen.has(item.key)) error(`${path}[${i}]`, `Duplicate key "${item.key}"`);
            seen.add(item.key);
        });
    };
    uniqueIn(template.functions, 'functions');
    uniqueIn(template.checks, 'checks');
    uniqueIn(template.slots, 'slots');
    if (template.inventory?.mode === 'weight') {
        const field = (template.itemFields ?? []).find(f => f.key === template.inventory?.weightField);
        if (!template.inventory.weightField) error('inventory.weightField', 'Weight mode needs an item field for the weight');
        else if (!field) error('inventory.weightField', `Unknown item field "${template.inventory.weightField}"`);
        else if (field.type !== 'number') error('inventory.weightField', `Item field "${field.key}" must be a number`);
    }
    uniqueIn(template.events, 'events');
    uniqueIn(template.progression, 'progression');
    (template.functions ?? []).forEach((f, i) => {
        if ((BUILTIN_FUNCTIONS as readonly string[]).includes(f.key.toLowerCase())) error(`functions[${i}]`, `"${f.key}" is a built-in function`);
    });
    for (const list of template.lists ?? []) uniqueIn(list.entries, `lists.${list.key}.entries`);

    const knownVar = (name: string, extra: string[]): boolean => {
        if (extra.includes(name)) return true;
        if (idx.values.has(name) || idx.resources.has(name) || name === ITEM_PROFICIENT_VAR) return true;
        const dot = name.indexOf('.');
        if (dot <= 0) return false;
        const head = name.slice(0, dot);
        const tail = name.slice(dot + 1);
        const list = idx.lists.get(head);
        if (list) {
            if (list.type === 'pairs') {
                const key = tail.endsWith('.right') ? tail.slice(0, -6) : tail;
                return (list.entries ?? []).some(e => e.key === key);
            }
            if (list.type === 'entries') return true; // eigene Einträge sind erst im Charakter bekannt
            return false;
        }
        if (idx.resources.has(head)) return ['max', 'current', 'temp'].includes(tail);
        const pool = idx.catalogs.get(head);
        if (pool?.pool) return pool.entries.some(e => e.key === tail);
        if (head === 'slot') return (template.slots ?? []).some(sl => sl.key === tail);
        return false;
    };

    const checkFormula = (formula: string | undefined, path: string, extra: string[] = []) => {
        if (formula === undefined || formula === null || formula === '') return;
        let node;
        try { node = parseFormula(formula); } catch (e) { error(path, `Syntax: ${(e as Error).message}`); return; }
        const refs = formulaReferences(node);
        for (const v of refs.vars) if (!knownVar(v.name, extra)) error(path, `Unknown name "${v.name}"`);
        for (const call of refs.calls) {
            if (['lookup', 'has', 'count', 'sum'].includes(call.name)) {
                const first = call.args[0];
                const name = first?.type === 'var' ? first.name : first?.type === 'string' ? first.value : null;
                if (call.name === 'lookup') { if (!name || !idx.tables.has(name)) error(path, `lookup(): unknown table "${name ?? '?'}"`); }
                else if (!name || !idx.lists.has(name)) error(path, `${call.name}(): unknown list "${name ?? '?'}"`);
            } else if (!(BUILTIN_FUNCTIONS as readonly string[]).includes(call.name) && !idx.functions.has(call.name)) {
                error(path, `Unknown function "${call.name}"`);
            }
        }
    };

    const checkDice = (expression: string | undefined, path: string, extra: string[] = []) => {
        if (!expression) return;
        const inner = [...expression.matchAll(/\{([^{}]+)\}/g)].map(m => m[1]);
        inner.forEach(f => checkFormula(f, path, extra));
        const stripped = expression.replace(/\{([^{}]+)\}/g, '1');
        if (!isDiceNotation(stripped)) checkFormula(stripped, path, extra);
    };

    (template.functions ?? []).forEach((f, i) => checkFormula(f.formula, `functions[${i}].formula`, f.params));
    (template.values ?? []).forEach((v, i) => {
        if (v.kind === 'derived') {
            if (!v.formula) error(`values[${i}]`, `Derived value "${v.key}" needs a formula`);
            checkFormula(v.formula, `values[${i}].formula`);
        }
        if (v.kind === 'input' && (v.type ?? 'number') === 'choice' && !v.options?.length && !idx.catalogs.has(v.key)) error(`values[${i}]`, `Choice "${v.key}" needs options or a catalog`);
        if (v.check && !idx.checks.has(v.check)) error(`values[${i}].check`, `Unknown check "${v.check}"`);
        checkFormula(v.checkBonus, `values[${i}].checkBonus`, ['value']);
    });
    (template.checks ?? []).forEach((c, i) => {
        checkDice(c.dice, `checks[${i}].dice`, ['value', 'bonus']);
        checkFormula(c.total, `checks[${i}].total`, CHECK_VARS);
        (c.outcomes ?? []).forEach((o, j) => checkFormula(o.if, `checks[${i}].outcomes[${j}]`, CHECK_VARS));
        (c.variants ?? []).forEach((v, j) => checkDice(v.dice, `checks[${i}].variants[${j}]`, ['value', 'bonus']));
    });
    (template.lists ?? []).forEach((l, i) => {
        if (l.check && !idx.checks.has(l.check)) error(`lists[${i}].check`, `Unknown check "${l.check}"`);
        if (l.type === 'entries') {
            const fieldKeys = (l.fields ?? []).map(f => f.key);
            checkFormula(l.entryFormula, `lists[${i}].entryFormula`, fieldKeys);
            (l.fields ?? []).forEach((f, j) => {
                if (f.type === 'choice' && !f.options?.length) error(`lists[${i}].fields[${j}]`, `Choice field "${f.key}" needs options`);
            });
            for (const entry of l.entries ?? []) {
                for (const f of l.fields ?? []) {
                    if (f.type === 'valueRef' && entry[f.key] !== undefined && !idx.values.has(String(entry[f.key]))) {
                        error(`lists.${l.key}.entries.${entry.key}`, `Unknown value "${String(entry[f.key])}" in field "${f.key}"`);
                    }
                }
            }
            if ((l.fields ?? []).some(f => f.type === 'spellRef') && !template.spells) warn(`lists[${i}]`, 'List uses spells, but the template has no spell list');
            if (l.spellAccess) {
                if (idx.lists.get(l.spellAccess.list)?.type !== 'chips') error(`lists[${i}].spellAccess`, `Spell access needs a chips list, "${l.spellAccess.list}" is none`);
                if (!(template.spells?.fields ?? []).some(f => f.key === l.spellAccess!.field)) error(`lists[${i}].spellAccess`, `Unknown spell field "${l.spellAccess.field}"`);
            }
        }
        if (l.type === 'pairs' && !(l.sum && l.sum > 0)) error(`lists[${i}]`, 'Pairs need a positive sum');
        if (l.type === 'table' && !l.columns?.length) error(`lists[${i}]`, 'Table needs columns');
        if (l.type === 'chips') (l.entries ?? []).forEach(e => (e.modifiers ?? []).forEach((m, j) => {
            if (m.op !== 'append' && m.op !== 'variant') checkFormula(m.value, `lists.${l.key}.entries.${e.key}.modifiers[${j}]`);
        }));
    });
    // Kataloge: gehören zu einem Auswahlwert, Unterkatalog verweist auf Elternkatalog und dessen Einträge
    const checkIcon = (icon: unknown, path: string) => {
        if (icon === undefined || icon === null || icon === '') return;
        if (typeof icon === 'string' && icon.length > TEMPLATE_ICON_MAX) error(path, 'Icon image is too large');
        else if (!parseIcon(icon)) warn(path, 'Unknown icon');
    };
    const checkMods = (mods: Modifier[] | undefined, path: string) => (mods ?? []).forEach((m, j) => {
        if (m.op !== 'append' && m.op !== 'variant') checkFormula(m.value, `${path}.modifiers[${j}]`);
    });
    const poolCatalog = (key: string | undefined, path: string) => {
        const catalog = key ? idx.catalogs.get(key) : undefined;
        if (!catalog?.pool) error(path, `"${key ?? ''}" must be a pool catalog`);
        return catalog?.pool ? catalog : undefined;
    };
    const turnKeySet = new Set(turnRulesOf(template).actions.map(a => a.key));
    (template.combat?.actions ?? []).forEach((a, i) => (a.options ?? []).forEach((o, j) => (o.rolls ?? []).forEach(ref => {
        const source = parseRollRef(ref);
        const ok = source?.type === 'value' ? !!idx.values.get(source.key)?.check
            : source?.type === 'entry' ? !!idx.lists.get(source.list)?.check && (idx.lists.get(source.list)?.entries ?? []).some(e => e.key === source.entry)
            : false;
        if (!ok) warn(`combat.actions[${i}].options[${j}].rolls`, `Unknown roll "${ref}"`);
    })));
    (template.combat?.actions ?? []).forEach((a, i) => (a.options ?? []).forEach((o, j) => (o.strikes ?? []).forEach((s, k) => {
        const path = `combat.actions[${i}].options[${j}].strikes[${k}]`;
        if (s.if) checkFormula(s.if, `${path}.if`);
        if (s.bonus) checkFormula(s.bonus, `${path}.bonus`);
    })));
    const checkTurn = (turn: string[] | undefined, path: string) => (turn ?? []).forEach(key => { if (!turnKeySet.has(key)) warn(path, `Unknown turn action "${key}"`); });
    const checkEntryFeatures = (e: CatalogEntry, ep: string, depth: number) => {
        checkTurn(e.turn, `${ep}.turn`);
        (e.features ?? []).forEach((f, k) => checkTurn(f.extraTurn, `${ep}.features[${k}].extraTurn`));
        uniqueIn(e.features, `${ep}.features`);
        (e.features ?? []).forEach((f, k) => {
            const fp = `${ep}.features[${k}]`;
            checkFormula(f.if, `${fp}.if`);
            checkTurn(f.turn, `${fp}.turn`);
            checkMods(f.modifiers, fp);
            if (f.grant) {
                const catalog = poolCatalog(f.grant.catalog, `${fp}.grant`);
                f.grant.entries.forEach(key => { if (catalog && !catalog.entries.some(x => x.key === key)) error(`${fp}.grant`, `Unknown entry "${key}"`); });
            }
            if (f.choose) {
                const c = f.choose;
                checkFormula(c.count, `${fp}.choose.count`);
                if (c.options?.length) {
                    uniqueIn(c.options, `${fp}.choose.options`);
                    c.options.forEach((o, m) => {
                        const op = `${fp}.choose.options[${m}]`;
                        checkIcon(o.icon, `${op}.icon`);
                        checkMods(o.modifiers, op);
                        checkFormula(o.requires, `${op}.requires`);
                        if (depth < 3) checkEntryFeatures(o, op, depth + 1);
                    });
                } else {
                    const catalog = poolCatalog(c.catalog, `${fp}.choose`);
                    const known = new Set((catalog?.categories ?? []).map(x => x.key));
                    for (const cat of c.categories ?? []) if (catalog && !known.has(cat)) error(`${fp}.choose`, `Unknown category "${cat}"`);
                }
            }
        });
    };
    uniqueIn(template.catalogs, 'catalogs');
    (template.catalogs ?? []).forEach((c, i) => {
        const path = `catalogs[${i}]`;
        const def = idx.values.get(c.key);
        if (c.pool) {
            claim(c.key, path);
            if (c.parent) error(path, 'A pool catalog cannot have a parent catalog');
        } else if (!def || def.kind !== 'input' || def.type !== 'choice') error(path, `Catalog "${c.key}" needs an input choice value with the same key`);
        uniqueIn(c.categories, `${path}.categories`);
        const categoryKeys = new Set((c.categories ?? []).map(x => x.key));
        c.entries.forEach((e, j) => {
            if (e.category && !categoryKeys.has(e.category)) error(`${path}.entries[${j}]`, `Unknown category "${e.category}"`);
            checkFormula(e.requires, `${path}.entries[${j}].requires`);
        });
        if (c.parent) {
            const parent = idx.catalogs.get(c.parent);
            if (!parent || c.parent === c.key) error(path, `Unknown parent catalog "${c.parent}"`);
            else c.entries.forEach((e, j) => {
                if (e.parent && !parent.entries.some(p => p.key === e.parent)) error(`${path}.entries[${j}]`, `Unknown parent entry "${e.parent}"`);
            });
        }
        if (c.featureList && idx.lists.get(c.featureList)?.type !== 'chips') error(path, `featureList "${c.featureList}" must be a chips list`);
        uniqueIn(c.entries, `${path}.entries`);
        c.entries.forEach((e, j) => {
            const ep = `${path}.entries[${j}]`;
            checkIcon(e.icon, `${ep}.icon`);
            checkMods(e.modifiers, ep);
            uniqueIn(e.features, `${ep}.features`);
            checkEntryFeatures(e, ep, 0);
        });
    });
    layoutBlocks(template.layout).forEach(({ block, path }) => checkIcon(block.icon, `${path}.icon`));
    if (template.body?.sizeCatalog && !idx.catalogs.has(template.body.sizeCatalog)) error('body.sizeCatalog', `Unknown catalog "${template.body.sizeCatalog}"`);
    const movementModes = new Set<string>();
    (template.body?.movement ?? []).forEach((m, i) => {
        if (!isMovementMode(m.mode)) error(`body.movement[${i}]`, `Unknown movement mode "${m.mode}"`);
        else if (movementModes.has(m.mode)) error(`body.movement[${i}]`, `Duplicate movement mode "${m.mode}"`);
        movementModes.add(m.mode);
        const def = idx.values.get(m.value);
        if (!def || (def.type ?? 'number') !== 'number') error(`body.movement[${i}]`, `"${m.value}" must be a number value`);
    });
    for (const key of ['sight', 'darkvision'] as const) {
        const value = template.body?.[key]?.value;
        const def = value ? idx.values.get(value) : undefined;
        if (value && (!def || (def.type ?? 'number') !== 'number')) error(`body.${key}`, `"${value}" must be a number value`);
    }
    if (template.combat?.speed?.value) {
        const def = idx.values.get(template.combat.speed.value);
        if (!def || (def.type ?? 'number') !== 'number') error('combat.speed', `"${template.combat.speed.value}" must be a number value`);
    }
    uniqueIn(template.combat?.actions, 'combat.actions');
    (template.combat?.actions ?? []).forEach((a, i) => {
        if (a.key === TURN_MOVE) error(`combat.actions[${i}]`, `The key "${TURN_MOVE}" is reserved`);
        checkIcon(a.icon, `combat.actions[${i}].icon`);
        uniqueIn(a.options, `combat.actions[${i}].options`);
    });
    if (template.combat?.attacks) {
        const def = idx.values.get(template.combat.attacks);
        if (!def || (def.type ?? 'number') !== 'number') error('combat.attacks', `"${template.combat.attacks}" must be a number value`);
    }
    if (template.combat?.spells) {
        const { time, level, prepared, attackField, attackValue, attackCheck, saveField, saveValue, effectField, effectTypeField, scaleField, rangeField, noteFields, freeScale, slots } = template.combat.spells;
        for (const key of [attackValue, saveValue]) if (key && !idx.values.has(key)) error('combat.spells', `Unknown value "${key}"`);
        if (attackCheck && !(template.checks ?? []).some(c => c.key === attackCheck)) error('combat.spells', `Unknown check "${attackCheck}"`);
        checkFormula(freeScale, 'combat.spells.freeScale');
        (slots ?? []).forEach((slot, i) => {
            if (!idx.resources.has(slot.resource)) error(`combat.spells.slots[${i}]`, `Unknown resource "${slot.resource}"`);
            checkFormula(slot.level, `combat.spells.slots[${i}].level`);
        });
        for (const key of [time, level, attackField, saveField, effectField, effectTypeField, scaleField, rangeField, ...(noteFields ?? [])]) if (key && !(template.spells?.fields ?? []).some(f => f.key === key)) error('combat.spells', `Unknown spell field "${key}"`);
        if (prepared && !(template.lists ?? []).some(l => (l.fields ?? []).some(f => f.key === prepared && f.type === 'flag'))) error('combat.spells', `Unknown yes/no field "${prepared}"`);
    }

    const eventKeys = new Set((template.events ?? []).map(e => e.key));
    (template.resources ?? []).forEach((r, i) => {
        checkFormula(r.max, `resources[${i}].max`);
        if (r.type === 'pool') checkDice(r.dice, `resources[${i}].dice`);
        (r.markers ?? []).forEach((m, j) => checkFormula(m.at, `resources[${i}].markers[${j}]`));
        for (const [event, formula] of Object.entries(r.on ?? {})) {
            if (!eventKeys.has(event)) error(`resources[${i}].on.${event}`, `Unknown event "${event}"`);
            checkFormula(formula, `resources[${i}].on.${event}`, ['current', 'max']);
        }
    });
    (template.progression ?? []).forEach((p, i) => {
        const inputNumber = (key: string | undefined, what: string) => {
            if (!key) { error(`progression[${i}]`, `${what} is required`); return; }
            const def = idx.values.get(key);
            if (!def || def.kind !== 'input' || (def.type ?? 'number') !== 'number') error(`progression[${i}]`, `${what}: "${key}" must be an input number value`);
        };
        if (p.mode === 'xp') { inputNumber(p.value, 'Points value'); inputNumber(p.level, 'Level value'); }
        if (p.mode === 'thresholds') inputNumber(p.value, 'Points value');
        if (p.mode === 'milestone') inputNumber(p.level, 'Level value');
        if ((p.mode === 'xp' || p.mode === 'thresholds') && (!p.table || !idx.tables.has(p.table))) error(`progression[${i}]`, `Unknown table "${p.table ?? ''}"`);
        if (p.mode === 'checkmarks') {
            if (!p.lists?.length) error(`progression[${i}]`, 'Checkmark track needs lists');
            for (const key of p.lists ?? []) {
                const list = idx.lists.get(key);
                if (!list) error(`progression[${i}]`, `Unknown list "${key}"`);
                else if (!list.checkmarks) warn(`progression[${i}]`, `List "${key}" has no checkmarks`);
            }
            checkDice(p.dice, `progression[${i}].dice`);
            checkFormula(p.success, `progression[${i}].success`, ['roll', 'natural', 'value']);
            checkDice(p.gain, `progression[${i}].gain`, ['roll', 'natural', 'value']);
        }
    });
    (template.advancement ?? []).forEach((s, i) => {
        const path = `advancement[${i}]`;
        if (!idx.tracks.has(s.track)) error(path, `Unknown track "${s.track}"`);
        if (s.when && s.when !== 'always') checkFormula(s.when, `${path}.when`, ['level']);
        if (s.type === 'rollOrAverage' || s.type === 'set') {
            const def = s.target ? idx.values.get(s.target) : undefined;
            if (!def || def.kind !== 'input') error(path, `Target "${s.target ?? ''}" must be an input value`);
        }
        if (s.type === 'rollOrAverage') { checkDice(s.dice, `${path}.dice`, ['level']); checkFormula(s.add, `${path}.add`, ['level']); }
        if (s.type === 'set') checkFormula(s.formula, `${path}.formula`, ['level']);
        if (s.type === 'points') {
            if (!s.targets?.length) error(path, 'Points step needs targets');
            for (const t of s.targets ?? []) if (!idx.values.has(t)) error(path, `Unknown value "${t}"`);
            if (s.orList && idx.lists.get(s.orList)?.type !== 'chips') error(path, `orList "${s.orList}" must be a chips list`);
            if (s.orCatalog && !idx.catalogs.get(s.orCatalog)?.pool) error(path, `orCatalog "${s.orCatalog}" must be a pool catalog`);
        }
        if ((s.type === 'choose' || s.type === 'addEntry') && (!s.list || !idx.lists.has(s.list))) error(path, `Unknown list "${s.list ?? ''}"`);
        if (s.type === 'choose' && !s.field) error(path, 'Choose step needs a field');
    });

    // Zirkelbezüge zwischen abgeleiteten Werten (über eigene Funktionen hinweg)
    const depsOf = (formula: string | undefined, params: string[] = [], seenFns = new Set<string>()): string[] => {
        if (!formula) return [];
        let node;
        try { node = parseFormula(formula); } catch { return []; }
        const refs = formulaReferences(node);
        const deps = refs.vars.map(v => v.name.split('.')[0]).filter(n => !params.includes(n));
        for (const call of refs.calls) {
            const fn = idx.functions.get(call.name);
            if (fn && !seenFns.has(call.name)) {
                seenFns.add(call.name);
                deps.push(...depsOf(fn.formula, fn.params, seenFns));
            }
        }
        return deps;
    };
    const graph = new Map<string, string[]>();
    for (const v of template.values ?? []) if (v.kind === 'derived') graph.set(v.key, depsOf(v.formula));
    for (const r of template.resources ?? []) graph.set(r.key, depsOf(r.max));
    const state = new Map<string, 1 | 2>();
    const visit = (key: string, stack: string[]) => {
        if (state.get(key) === 2) return;
        if (state.get(key) === 1) { error(`values.${key}`, `Circular reference: ${[...stack, key].join(' → ')}`); return; }
        state.set(key, 1);
        for (const dep of graph.get(key) ?? []) if (graph.has(dep)) visit(dep, [...stack, key]);
        state.set(key, 2);
    };
    for (const key of graph.keys()) visit(key, []);

    // Layout
    if (template.layout) {
        const used = new Set<string>();
        for (const band of template.layout.bands ?? []) {
            const columns = splitColumnCount(band.split);
            if (band.columns.length !== columns) error('layout.bands', `Band "${band.split}" needs ${columns} columns`);
        }
        layoutBlocks(template.layout).forEach(({ block, path }) => {
            if (!(BLOCK_TYPES as readonly string[]).includes(block.block)) { error(path, `Unknown block type "${block.block}"`); return; }
            const sources = block.source === undefined ? [] : Array.isArray(block.source) ? block.source : [block.source];
            for (const source of sources) {
                used.add(source);
                const ok = {
                    grid: idx.values.has(source),
                    valueList: idx.values.has(source),
                    list: idx.lists.get(source)?.type === 'entries',
                    pairs: idx.lists.get(source)?.type === 'pairs',
                    table: idx.lists.get(source)?.type === 'table',
                    chips: idx.lists.get(source)?.type === 'chips',
                    counters: idx.resources.has(source),
                    bar: idx.resources.has(source),
                    progress: idx.tracks.has(source) || idx.values.has(source),
                    actions: true,
                    equipment: true,
                    text: true,
                }[block.block];
                if (!ok) error(path, `"${source}" does not fit block type "${block.block}"`);
            }
            for (const event of block.events ?? []) if (!eventKeys.has(event)) error(path, `Unknown event "${event}"`);
            const variants = BLOCK_VARIANTS[block.block] ?? [];
            if (block.variant && !variants.includes(block.variant)) error(path, `Unknown variant "${block.variant}" for block type "${block.block}"`);
        });
        for (const v of template.values ?? []) {
            const isTrackValue = (template.progression ?? []).some(p => trackValueKey(p) === v.key || trackLevelKey(p) === v.key);
            if (!used.has(v.key) && !isTrackValue && !v.hidden) warn(`values.${v.key}`, `"${labelText(v.label) || v.key}" is not shown on the sheet`);
        }
        for (const l of template.lists ?? []) if (!used.has(l.key)) warn(`lists.${l.key}`, `"${labelText(l.label) || l.key}" is not shown on the sheet`);
    }
    return issues;
}

/** Alle Blöcke des Layouts mit Pfad (`layout.bands[i].columns[c][b]` bzw. alt `layout.columns[c][b]`), in Lesereihenfolge. */
export function layoutBlocks(layout: TemplateLayout | null | undefined): { block: LayoutBlock; path: string; band: number; column: number; index: number }[] {
    const legacy = !layout?.bands?.length;
    return layoutBands(layout).flatMap((band, i) => band.columns.flatMap((column, c) => column.map((block, b) => ({
        block, band: i, column: c, index: b,
        path: legacy ? `layout.columns[${c}][${b}]` : `layout.bands[${i}].columns[${c}][${b}]`,
    }))));
}

// ============================================================================= Versionen vergleichen

export interface TemplateDiff { added: string[]; removed: string[]; changed: string[] }

/** Unterschiede zwischen zwei Vorlagenversionen (für den Hinweis vor dem Update). */
export function diffTemplates(before: GameTemplate, after: GameTemplate): TemplateDiff {
    const diff: TemplateDiff = { added: [], removed: [], changed: [] };
    const sections = ['values', 'catalogs', 'functions', 'tables', 'checks', 'lists', 'resources', 'events', 'slots', 'progression'] as const;
    for (const section of sections) {
        const a = new Map(((before[section] ?? []) as { key: string }[]).map(x => [x.key, x]));
        const b = new Map(((after[section] ?? []) as { key: string }[]).map(x => [x.key, x]));
        for (const [key, value] of b) {
            if (!a.has(key)) diff.added.push(`${section}.${key}`);
            else if (JSON.stringify(a.get(key)) !== JSON.stringify(value)) diff.changed.push(`${section}.${key}`);
        }
        for (const key of a.keys()) if (!b.has(key)) diff.removed.push(`${section}.${key}`);
    }
    for (const section of ['advancement', 'layout', 'spells', 'ammo', 'inventory', 'combat', 'meta'] as const) {
        if (JSON.stringify(before[section] ?? null) !== JSON.stringify(after[section] ?? null)) diff.changed.push(section);
    }
    return diff;
}

/** Standard-Layout aus allen Werten, Listen und Ressourcen (Builder-Knopf „Standardbogen erzeugen“). */
export function generateDefaultLayout(template: GameTemplate): NonNullable<GameTemplate['layout']> {
    const inputs = (template.values ?? []).filter(v => v.kind === 'input' && (v.type ?? 'number') === 'number' && !(template.progression ?? []).some(p => trackValueKey(p) === v.key || trackLevelKey(p) === v.key));
    const texts = (template.values ?? []).filter(v => v.kind === 'input' && (v.type ?? 'number') !== 'number');
    const derived = (template.values ?? []).filter(v => v.kind === 'derived');
    const col1: LayoutBlock[] = [];
    const col2: LayoutBlock[] = [];
    const col3: LayoutBlock[] = [];
    if (texts.length) col1.push({ block: 'valueList', title: '', source: texts.map(v => v.key), variant: 'rows' });
    if (inputs.length) col1.push({ block: 'grid', title: '', source: inputs.map(v => v.key) });
    for (const r of template.resources ?? []) (r.type === 'bar' ? col1 : col3).push({ block: r.type === 'bar' ? 'bar' : 'counters', source: r.key, events: r.type === 'bar' ? undefined : (template.events ?? []).map(e => e.key) });
    for (const p of template.progression ?? []) if (p.mode === 'xp' || p.mode === 'thresholds') col1.push({ block: 'progress', source: p.key });
    for (const l of template.lists ?? []) {
        const block = l.type === 'entries' ? 'list' : l.type;
        (l.type === 'table' || l.type === 'chips' ? col3 : col2).push({ block, source: l.key, title: l.label });
    }
    if (derived.length) col3.unshift({ block: 'valueList', source: derived.map(v => v.key), variant: 'tiles' });
    if (template.combat?.actions?.length) col3.push({ block: 'actions', title: { de: 'Im Kampf', en: 'In combat' } });
    if ((template.slots ?? []).length) col3.push({ block: 'equipment' });
    col3.push({ block: 'text', title: { de: 'Notizen', en: 'Notes' }, source: 'notes' });
    return { bands: [{ split: '1-1-1', columns: [col1, col2, col3] }] };
}

// ============================================================================= Im Kampf: was kann der Charakter je Aktion tun?

export interface TurnAttack {
    itemId: string; index: number; name: string; label: string; bonus: number | null; damage: string; damageType: string;
    /** Charakter ist mit dem Item geübt (`ItemTemplateData.proficient`) */
    proficient: boolean;
    /** Was ohne Übung gilt (`ItemTemplateData.unproficientNote`) */
    unproficientNote?: string;
    /** Geht gerade nicht (z. B. zweihändig, aber Nebenhand belegt): belegte Plätze (Namen laut Vorlage) und was dort liegt */
    blocked?: { slots: string[]; items: string[] };
}
export interface SpellLike { key: string; label: string; data: Record<string, unknown> }

/** Würfelwerte eines Zaubers für diesen Charakter (Felder laut `combat.spells`). */
export interface SpellCast {
    level: number | null;
    attack: { label: string; bonus: number; check: string | null } | null;
    save: { label: string; dc: number | null } | null;
    effect: { dice: string; type: string; scales: boolean } | null;
}
/** Zauberplatz-Vorrat: Ressource mit Grad. */
export interface SpellSlot { resource: string; label: string; level: number; current: number; max: number }

export function spellLevel(template: GameTemplate, spell: SpellLike): number | null {
    const field = template.combat?.spells?.level;
    const raw = field ? spell.data[field] : undefined;
    return raw === undefined || raw === null || raw === '' ? null : num(raw);
}

/** Zauberplätze des Charakters (nur solche mit Maximum > 0), niedrigster Grad zuerst. */
export function spellSlotsOf(template: GameTemplate, sheet: ComputedSheet, language = 'de'): SpellSlot[] {
    const idx = indexTemplate(template);
    const scope = scopeFromSheet(template, sheet);
    return (template.combat?.spells?.slots ?? []).flatMap(slot => {
        const def = idx.resources.get(slot.resource);
        const state = sheet.resources[slot.resource];
        if (!def || !state || state.max <= 0) return [];
        let level = 0;
        try { level = formulaNumber(evaluateFormula(slot.level, scope)); } catch { return []; }
        return [{ resource: slot.resource, label: labelText(def.label, language) || slot.resource, level, current: state.current, max: state.max }];
    }).sort((a, b) => a.level - b.level);
}

/** `8d6` + 2 × `1d6` → `10d6`. Gleiche Würfel werden zusammengefasst; was nicht passt, bleibt unverändert. */
export function scaleDice(base: string, extra: string, steps: number): string {
    const parse = (text: string) => {
        const compact = text.replace(/\s+/g, '');
        const terms = [...compact.matchAll(/([+-]?)(?:(\d*)d(\d+)|(\d+))/gi)];
        return terms.length && terms.map(m => m[0]).join('') === compact
            ? terms.map(m => ({ n: (m[1] === '-' ? -1 : 1) * Number(m[3] ? m[2] || 1 : m[4]), sides: m[3] ? Number(m[3]) : 0 })) : null;
    };
    const a = parse(base);
    const b = steps > 0 && extra ? parse(extra) : [];
    if (!a || !b) return base;
    const sums = new Map<number, number>();
    for (const term of [...a, ...b.map(x => ({ ...x, n: x.n * steps }))]) sums.set(term.sides, (sums.get(term.sides) ?? 0) + term.n);
    const flat = sums.get(0) ?? 0;
    const dice = [...sums].filter(([sides, n]) => sides && n).map(([sides, n]) => `${n}d${sides}`).join('+');
    return `${dice}${flat && dice && flat > 0 ? '+' : ''}${flat || ''}` || base;
}

/** Zauberangriff, Rettungswurf und Würfel eines Zaubers, gewirkt mit Grad `castLevel` (Standard und Minimum: eigener Grad). */
export function spellCast(template: GameTemplate, sheet: ComputedSheet, spell: SpellLike, castLevel?: number | null, language = 'de', viaItem?: ItemSpell): SpellCast {
    const rule = template.combat?.spells;
    const own = spellLevel(template, spell);
    const level = own === null || own === 0 ? own : Math.max(own, castLevel ?? own);
    const result: SpellCast = { level, attack: null, save: null, effect: null };
    if (!rule) return result;
    const raw = (key?: string) => (key ? String(spell.data[key] ?? '').trim() : '');
    const text = (key?: string) => {
        const value = raw(key);
        const option = (template.spells?.fields ?? []).find(f => f.key === key)?.options?.find(o => optionKey(o) === value);
        return option !== undefined ? optionLabel(option, language) : value;
    };
    const scope = scopeFromSheet(template, sheet);
    if (raw(rule.attackField) && rule.attackValue && sheet.values[rule.attackValue]) {
        result.attack = { label: text(rule.attackField), bonus: num(sheet.values[rule.attackValue].value), check: rule.attackCheck ?? null };
    }
    if (raw(rule.saveField)) {
        result.save = { label: text(rule.saveField), dc: rule.saveValue && sheet.values[rule.saveValue] ? num(sheet.values[rule.saveValue].value) : null };
    }
    // Item mit festen Werten (z. B. Zauberstab: SG 15)
    if (viaItem?.attack !== undefined && viaItem.attack !== null && raw(rule.attackField)) {
        result.attack = { label: text(rule.attackField), bonus: viaItem.attack, check: rule.attackCheck ?? null };
    }
    if (viaItem?.dc !== undefined && viaItem.dc !== null && result.save) result.save = { ...result.save, dc: viaItem.dc };
    const base = raw(rule.effectField);
    if (base) {
        const scale = raw(rule.scaleField);
        try {
            let steps = 0;
            if (scale && own === 0) steps = rule.freeScale ? Math.max(0, Math.floor(formulaNumber(evaluateFormula(rule.freeScale, scope)))) : 0;
            else if (scale && own !== null && level !== null) steps = level - own;
            const dice = scaleDice(resolveDiceText(base, scope), steps ? /d/i.test(scale) ? resolveDiceText(scale, scope) : scale : '', steps);
            result.effect = { dice, type: text(rule.effectTypeField), scales: !!scale && !!own };
        } catch { /* Würfelangabe passt nicht: ohne Würfel anzeigen */ }
    }
    return result;
}

/** Steht der Zauber auf einer Zauberliste des Charakters? */
export function knowsSpell(template: GameTemplate, sheet: ComputedSheet, key: string): boolean {
    return (template.lists ?? []).some(list => {
        const ref = (list.fields ?? []).find(f => f.type === 'spellRef');
        return !!ref && (sheet.entries[list.key] ?? []).some(entry => String(entry.fields[ref.key] ?? '') === key);
    });
}

/** Angriffe, die eine Aktion enthält (Wert `combat.attacks`, mindestens 1). */
export function attacksPerAction(template: GameTemplate, values: Record<string, ComputedValue>): number {
    const key = template.combat?.attacks;
    return key ? Math.max(1, Math.floor(num(values[key]?.value, 1)) || 1) : 1;
}

// ----------------------------------------------------------------------------- Zauber und Ladungen an Items

export interface ItemChargeState { current: number; max: number }

/** Ladungen eines Items (null = Item hat keine). */
export function itemChargeState(template: GameTemplate, sheet: ComputedSheet, item: Pick<EquippedItem, 'data' | 'chargesUsed'>): ItemChargeState | null {
    const charges = item.data?.charges;
    if (!charges?.max?.trim()) return null;
    let max = 0;
    try { max = Math.max(0, Math.floor(formulaNumber(evaluateFormula(charges.max, scopeFromSheet(template, sheet))))); } catch { /* Formel passt nicht: 0 */ }
    return { max, current: Math.max(0, Math.min(max, max - Math.max(0, item.chargesUsed ?? 0))) };
}

/**
 * Ladungen nach einem Ereignis (z. B. lange Rast): neue verbrauchte Ladungen oder null, wenn das Item dabei nichts zurückbekommt.
 * Menge `max` = alle, Würfel („1d6+1“) würfelt `rng`, sonst Formel (mit `current`/`max`).
 */
export function itemRechargeUsed(template: GameTemplate, sheet: ComputedSheet, item: Pick<EquippedItem, 'data' | 'chargesUsed'>, event: string, rng: DiceRng): number | null {
    const state = itemChargeState(template, sheet, item);
    const rules = (item.data?.charges?.recharge ?? []).filter(r => r.event === event);
    if (!state || !rules.length) return null;
    let current = state.current;
    for (const rule of rules) {
        const amount = rule.amount.trim();
        if (amount.toLowerCase() === 'max') { current = state.max; continue; }
        let gain = 0;
        try {
            const scope = scopeFromSheet(template, sheet, { current, max: state.max });
            gain = isDiceNotation(amount) ? rollDice(amount, rng).total : formulaNumber(evaluateFormula(amount, scope));
        } catch { gain = 0; }
        current = Math.min(state.max, current + Math.max(0, Math.round(gain)));
    }
    return state.max - current;
}

/** Grad, mit dem ein Item-Zauber wirkt: `level` des Items, sonst Grad des Zaubers; höher nur mit `upcast` (Ladungen). */
export function itemSpellLevel(spell: ItemSpell, ownLevel: number | null, castLevel?: number | null): number | null {
    const base = spell.level ?? ownLevel;
    if (base === null || base === 0) return base;
    return spell.use === 'charges' && spell.upcast && castLevel !== undefined && castLevel !== null ? Math.max(base, castLevel) : base;
}

/** Ladungen für ein Wirken: `cost` (Standard 1), mit `upcast` je Grad über dem Grundgrad eine mehr. */
export function itemSpellCost(spell: ItemSpell, ownLevel: number | null, castLevel?: number | null): number {
    if (spell.use !== 'charges') return 0;
    const base = spell.level ?? ownLevel ?? 0;
    const level = itemSpellLevel(spell, ownLevel, castLevel) ?? base;
    return Math.max(0, spell.cost ?? 1) + Math.max(0, level - base);
}

export interface ItemSpellInfo extends ItemSpell {
    itemId: string;
    itemName: string;
    charges: ItemChargeState | null;
}

/** Zauber aller ausgerüsteten Items (nur ausgerüstete wirken). */
export function itemSpellsOf(template: GameTemplate, sheet: ComputedSheet, equipped: EquippedItem[]): ItemSpellInfo[] {
    return equipped.flatMap(item => {
        const spells = item.data?.spells ?? [];
        if (!spells.length) return [];
        const charges = itemChargeState(template, sheet, item);
        return spells.map(spell => ({ ...spell, itemId: item.id, itemName: item.name, charges }));
    });
}

export interface TurnSpell {
    key: string;
    label: string;
    level: number | null;
    /** bereit (vorbereitet, Grad 0 oder Liste ohne Vorbereitung) */
    ready: boolean;
    /** Zauber eines ausgerüsteten Items */
    item?: ItemSpellInfo;
}
export interface TurnGroupOption {
    key: string; label: string; description: string;
    rolls: RollButton[];
    /** Ausgerüstete Items, die laut `attacks` passen (Name zum Hervorheben) */
    attacks: { itemId: string; name: string }[];
    /** Angriff ohne Gegenstand (`strikes`), z. B. waffenloser Schlag */
    strike?: { label: string; bonus: number | null; damage: string; damageType: string };
}

export interface TurnGroup {
    key: string;
    label: string;
    icon?: string;
    anytime: boolean;
    attacks: TurnAttack[];
    features: ComputedTurnFeature[];
    spells: TurnSpell[];
    /** Was jeder tun kann (`combat.actions[].options`), mit Würfen und passenden ausgerüsteten Angriffen (nur Hinweis) */
    options: TurnGroupOption[];
}

/** Aktion, zu der ein Zeitaufwand gehört: Der Text beginnt mit ihrem Namen („Bonusaktion, wenn …“, „1 Aktion“, „Action or Ritual“). */
export function turnOfCastingTime(actions: TemplateTurnAction[], text: string): string | null {
    const lower = text.trim().toLowerCase().replace(/^(1|eine?|an?|one)\s+/, '');
    let best: { key: string; length: number } | null = null;
    for (const a of actions) {
        for (const name of typeof a.label === 'string' ? [a.label] : Object.values(a.label ?? {})) {
            const word = String(name ?? '').trim().toLowerCase();
            if (!word || !lower.startsWith(word) || /[\p{L}\p{N}]/u.test(lower.charAt(word.length))) continue;
            if (!best || word.length > best.length) best = { key: a.key, length: word.length };
        }
    }
    return best?.key ?? null;
}

/**
 * Angriffe, Merkmale und Zauber des Charakters nach Aktionen des Zugs sortiert (Bereich `actions` des Bogens und Kampfleiste).
 * Reine Anzeige: nichts davon wird gespeichert oder abgehakt.
 */
export function turnGroups(
    template: GameTemplate, sheet: ComputedSheet, equipped: EquippedItem[], spells: { key: string; label: string; data: Record<string, unknown> }[], language = 'de',
): TurnGroup[] {
    const { actions } = turnRulesOf(template);
    const groups: TurnGroup[] = actions.map(a => ({
        key: a.key, label: labelText(a.label, language) || a.key, ...(a.icon ? { icon: a.icon } : {}), anytime: !!a.anytime, attacks: [], features: [], spells: [],
        options: (a.options ?? []).map(o => ({
            key: o.key, label: labelText(o.label, language) || o.key, description: labelText(o.description, language),
            rolls: turnOptionRolls(template, sheet, o, language),
            ...optionStrikeInfo(template, sheet, o, language),
            attacks: o.attacks ? equipped.filter(item => attackHintMatches(item, o.attacks!) && (item.data?.actions ?? []).some(action => actionAvailable(template, item, action, equipped))).map(item => ({ itemId: item.id, name: item.name })) : [],
        })),
    }));
    const byKey = new Map(groups.map(g => [g.key, g]));
    for (const item of equipped) {
        const scope = itemScope(template, sheet, item);
        (item.data?.actions ?? []).forEach((action, index) => {
            const group = (action.turn ? byKey.get(action.turn) : undefined) ?? groups[0];
            if (!group) return;
            const blockers = actionBlockers(template, item, action, equipped);
            let bonus: number | null = null;
            let damage = '';
            try { bonus = action.bonus ? formulaNumber(evaluateFormula(action.bonus, scope)) : 0; } catch { /* Formel passt nicht: ohne Zahl */ }
            try { damage = action.damage ? resolveDiceText(action.damage, scope) : ''; } catch { damage = action.damage ?? ''; }
            group.attacks.push({
                itemId: item.id, index, name: item.name, label: labelText(action.label, language), bonus, damage, damageType: action.damageType ?? '', proficient: itemProficient(sheet, item),
                ...(item.data?.unproficientNote ? { unproficientNote: item.data.unproficientNote } : {}),
                ...(blockers ? { blocked: { slots: blockers.slots.map(s => labelText(template.slots?.find(x => x.key === s)?.label, language) || s), items: blockers.items } } : {}),
            });
        });
    }
    for (const feature of sheet.turnFeatures) for (const key of new Set(feature.turn)) byKey.get(key)?.features.push(feature);

    const rule = template.combat?.spells;
    if (rule?.time) {
        const known = new Map(spells.map(s => [s.key, s]));
        for (const list of template.lists ?? []) {
            const ref = (list.fields ?? []).find(f => f.type === 'spellRef');
            if (!ref) continue;
            const rows = (sheet.entries[list.key] ?? []).flatMap(entry => {
                const spell = known.get(String(entry.fields[ref.key] ?? ''));
                if (!spell) return [];
                const raw = rule.level ? spell.data[rule.level] : undefined;
                const level = raw === undefined || raw === null || raw === '' ? null : num(raw);
                return [{ spell, level, prepared: !!rule.prepared && entry.fields[rule.prepared] === true }];
            });
            // Wer nichts als vorbereitet kennzeichnet, bereitet nicht vor (z. B. bekannte Zauber): dann gilt alles als bereit
            const usesPrepared = !!rule.prepared && rows.some(r => r.prepared && r.level !== 0);
            for (const { spell, level, prepared } of rows) {
                const group = byKey.get(turnOfCastingTime(actions, String(spell.data[rule.time] ?? '')) ?? '');
                if (!group || group.spells.some(s => s.key === spell.key)) continue;
                group.spells.push({ key: spell.key, label: spell.label, level, ready: !usesPrepared || prepared || level === 0 });
            }
        }
        for (const info of itemSpellsOf(template, sheet, equipped)) {
            const spell = known.get(info.spell);
            if (!spell) continue;
            const group = byKey.get(turnOfCastingTime(actions, String(spell.data[rule.time] ?? '')) ?? '');
            if (!group) continue;
            const level = itemSpellLevel(info, spellLevel(template, spell));
            // Immer bereit (nicht „nicht vorbereitet“); fehlen Ladungen, sperrt die Anzeige das Wirken
            group.spells.push({ key: spell.key, label: spell.label, level, ready: true, item: info });
        }
        for (const g of groups) g.spells.sort((a, b) => (a.level ?? 0) - (b.level ?? 0) || a.label.localeCompare(b.label, language));
    }
    return groups;
}

/** Tabellenwert (für Anzeige, z. B. nächste EP-Schwelle). */
export { lookupTable };

// ============================================================================= Zauber-Zugang

/** Ein Zugang zu Zaubern: Liste (z. B. Klasse) bis zu einem Grad oder ein bestimmter Zauber. */
export interface SpellAccess { key?: string; maxLevel?: number; spell?: string; source?: string }

/** Zugang aus einem Chip-Schlüssel: `magier`, `magier:1`, `#feuerball`. */
export function parseSpellAccess(raw: string, source?: string): SpellAccess | null {
    const text = raw.trim();
    if (!text) return null;
    if (text.startsWith('#')) return text.length > 1 ? { spell: text.slice(1), source } : null;
    const m = /^(.+?):(\d+)$/.exec(text);
    return m ? { key: m[1].trim().toLowerCase(), maxLevel: Number(m[2]), source } : { key: text.toLowerCase(), source };
}

/**
 * Zugänge einer Zauberliste (`list.spellAccess`) aus dem berechneten Bogen; `null` = Liste ohne Einschränkung (alle Zauber).
 */
export function spellAccessFor(template: GameTemplate, sheet: ComputedSheet, listKey: string): SpellAccess[] | null {
    const list = (template.lists ?? []).find(l => l.key === listKey);
    if (!list?.spellAccess) return null;
    return (sheet.chips[list.spellAccess.list] ?? []).map(c => parseSpellAccess(c.key, c.source)).filter((a): a is SpellAccess => !!a);
}

/** Darf ein Zauber über diese Zugänge gewählt werden? `access` null = ja. Grad = erstes Zahlenfeld der Zauberliste. */
export function spellAllowed(template: GameTemplate, listKey: string, access: SpellAccess[] | null, spell: { key: string; data: Record<string, unknown> }): boolean {
    if (!access) return true;
    const list = (template.lists ?? []).find(l => l.key === listKey);
    const field = list?.spellAccess?.field;
    if (!field) return true;
    const raw = spell.data[field];
    const memberships = (Array.isArray(raw) ? raw.map(String) : String(raw ?? '').split(/[,;]/)).map(x => x.trim().toLowerCase()).filter(Boolean);
    const levelKey = (template.spells?.fields ?? []).find(f => f.type === 'number')?.key;
    const level = levelKey ? Number(spell.data[levelKey] ?? 0) : 0;
    return access.some(a => a.spell
        ? a.spell === spell.key
        : !!a.key && memberships.includes(a.key) && (a.maxLevel === undefined || !Number.isFinite(level) || level <= a.maxLevel));
}
