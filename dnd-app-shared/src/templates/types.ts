/**
 * Spielvorlagen: Datenmodell (siehe docs/vorlagen-datenmodell.md im Hauptordner).
 * Grundsatz: ein neues System = nur eine neue Vorlage (Daten), keine Code-Änderung.
 * Alles hat einen festen `key` (Verweise) und eine änderbare `label`.
 */

/** Bezeichnung, einsprachig oder je Sprache (`{ de, en }`). */
export type TemplateLabel = string | Record<string, string>;

export const TEMPLATE_FORMAT = 'tavern-template';
export const TEMPLATE_FORMAT_VERSION = 1;

/** Builder-Schritte – für alle Systeme gleich (Grundsatz: nie umbenennen/ausblenden). */
export const TEMPLATE_STEPS = [
    'meta', 'values', 'catalogs', 'derived', 'checks', 'lists', 'resources', 'slots', 'ammo', 'progression', 'advancement', 'layout', 'publish',
] as const;
export type TemplateStep = typeof TEMPLATE_STEPS[number];

/** Mitgelieferte Vorlagen (feste IDs, in Kampagnen gespeichert). */
export const BUILTIN_TEMPLATE_IDS = { dnd5e: 'builtin-dnd5e', pendragon: 'builtin-pendragon', empty: 'builtin-empty' } as const;
/** Standard für neue und bestehende Kampagnen (Migration). */
export const DEFAULT_TEMPLATE_ID = BUILTIN_TEMPLATE_IDS.dnd5e;

export const VALUE_TYPES = ['number', 'text', 'choice', 'flag'] as const;
export type ValueType = typeof VALUE_TYPES[number];

/**
 * Symbole, die eine Vorlage an Auswahl-Optionen hängen kann (`ChoiceOption.icon`), z. B. Klassen-Medaillons.
 * Die Bilder liefert die App (`/classes/<key>.webp` im Frontend); unbekannte Schlüssel werden ignoriert.
 */
export const TEMPLATE_EMBLEMS = ['barbarian', 'bard', 'cleric', 'druid', 'fighter', 'monk', 'paladin', 'ranger', 'sorcerer', 'rogue', 'warlock', 'wizard'] as const;
export type TemplateEmblem = typeof TEMPLATE_EMBLEMS[number];
export const isTemplateEmblem = (value: unknown): value is TemplateEmblem =>
    typeof value === 'string' && (TEMPLATE_EMBLEMS as readonly string[]).includes(value);

/**
 * Symbol in einer Vorlage (Bereiche im Bogen, Auswahl-Optionen, Katalog-Einträge), nur Anzeige:
 * `lucide:<Name>` (Symbol aus Lucide, z. B. `lucide:Shield`), `emblem:<key>` (gemaltes Medaillon der App, `TEMPLATE_EMBLEMS`)
 * oder `data:image/webp|png;base64,…` (eigenes Bild, im Browser verkleinert, liegt in der Vorlage → Export/Import).
 * Ein bloßer Medaillon-Schlüssel (`barbarian`) gilt als `emblem:`.
 */
export type TemplateIcon = string;
/** Höchstlänge eines Symbols (eigene Bilder als Data-URI). */
export const TEMPLATE_ICON_MAX = 60_000;
export type IconRef = { kind: 'lucide'; name: string } | { kind: 'emblem'; key: TemplateEmblem } | { kind: 'image'; src: string };

/** Symbol auflösen; ungültige Angaben → `null`. */
export function parseIcon(icon: unknown): IconRef | null {
    if (typeof icon !== 'string' || !icon || icon.length > TEMPLATE_ICON_MAX) return null;
    if (icon.startsWith('lucide:')) {
        const name = icon.slice(7);
        return /^[A-Za-z][A-Za-z0-9-]{0,63}$/.test(name) ? { kind: 'lucide', name } : null;
    }
    if (icon.startsWith('data:')) return /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(icon) ? { kind: 'image', src: icon } : null;
    const key = icon.startsWith('emblem:') ? icon.slice(7) : icon;
    return isTemplateEmblem(key) ? { kind: 'emblem', key } : null;
}

/** Option eines Auswahlfelds. `icon` = Symbol (`TemplateIcon`, nur Anzeige). */
export interface ChoiceOption { key: string; label?: TemplateLabel; icon?: TemplateIcon }

export interface TemplateMeta {
    name: TemplateLabel;
    description?: TemplateLabel;
    /** System, z. B. "D&D 5e" – nur Anzeige. */
    system?: string;
    locale?: string;
    /** Lizenzhinweis (z. B. SRD 5.2, CC BY 4.0). */
    license?: string;
}

export interface TemplateValue {
    key: string;
    /** Auswahlwerte: Optionen kommen aus dem Katalog mit demselben Schlüssel (`catalogs`), `options` entfällt dann. */
    label: TemplateLabel;
    short?: string;
    group?: string;
    kind: 'input' | 'derived';
    type?: ValueType;
    /** Pflicht bei `derived`. */
    formula?: string;
    min?: number;
    max?: number;
    default?: number | string | boolean | null;
    options?: (string | ChoiceOption)[];
    editableBy?: 'player' | 'dm';
    /** Probe, mit der ein Klick auf den Wert würfelt. */
    check?: string;
    /** Was als `bonus` an die Probe geht (Formel, `value` = dieser Wert). Standard: der Wert selbst. */
    checkBonus?: string;
    /** Hilfswert für Rechnungen (z. B. RK-Basis), muss nicht im Bogen stehen. */
    hidden?: boolean;
}

export interface TemplateFunction { key: string; params: string[]; formula: string }

export interface TemplateTable { key: string; label?: TemplateLabel; rows: Record<string, number | string> }

export interface CheckOutcome { if?: string; label: TemplateLabel; tone?: 'great' | 'good' | 'bad' | 'neutral' }

export interface TemplateCheck {
    key: string;
    label: TemplateLabel;
    /** Würfelnotation, `{value}`/`{bonus}` als Platzhalter erlaubt. */
    dice: string;
    /** Gesamtformel (Variablen: roll, natural, dice, successes, value, bonus, target). Standard `roll + bonus`. */
    total?: string;
    /** Fragt beim Würfeln nach einem Zielwert (SG). */
    target?: boolean;
    outcomes?: CheckOutcome[];
    variants?: { key: string; label: TemplateLabel; dice: string }[];
}

export const LIST_TYPES = ['entries', 'pairs', 'table', 'chips'] as const;
export type ListType = typeof LIST_TYPES[number];

export const LIST_FIELD_TYPES = ['number', 'text', 'longText', 'choice', 'flag', 'valueRef', 'dice', 'spellRef'] as const;
export type ListFieldType = typeof LIST_FIELD_TYPES[number];

export interface ListField {
    key: string;
    label?: TemplateLabel;
    type: ListFieldType;
    min?: number;
    max?: number;
    options?: (string | number | ChoiceOption)[];
    /** Anzeige-Labels zu `options` (gleiche Reihenfolge). */
    labels?: TemplateLabel[];
    /** Feld kommt aus der Vorlage und ist im Bogen nicht änderbar (z. B. Attribut einer Fertigkeit). */
    fixed?: boolean;
    display?: 'dots' | 'default';
    default?: number | string | boolean | null;
}

export interface ListEntry {
    key: string;
    label?: TemplateLabel;
    /** Gegensatzpaare */
    left?: TemplateLabel;
    right?: TemplateLabel;
    default?: number;
    /** Chips: Modifikatoren, solange der Chip gesetzt ist (z. B. Zustand „Vergiftet“). */
    modifiers?: Modifier[];
    [field: string]: unknown;
}

export interface TemplateList {
    key: string;
    label: TemplateLabel;
    type: ListType;
    check?: string;
    fields?: ListField[];
    /** Wert je Eintrag (Variablen: Felder des Eintrags + alle Werte). */
    entryFormula?: string;
    entries?: ListEntry[];
    columns?: ListField[];
    sum?: number;
    checkmarks?: boolean;
    highlightFrom?: number;
    allowCustom?: boolean;
    editableBy?: 'player' | 'dm';
}

export interface ResourceMarker { at: string; label: TemplateLabel }

export interface TemplateResource {
    key: string;
    label: TemplateLabel;
    type: 'bar' | 'counter' | 'pool';
    /** Maximum (Formel). */
    max: string;
    temp?: boolean;
    /** Pool: Würfel (Notation oder Formel, die Notation liefert). */
    dice?: string;
    markers?: ResourceMarker[];
    /** Ereignis → neuer Wert (`max`, `0` oder Formel mit `current`/`max`). */
    on?: Record<string, string>;
}

export interface TemplateEvent { key: string; label: TemplateLabel }

export interface TemplateSlot { key: string; label: TemplateLabel; count?: number }

export interface TemplateAmmo { label: TemplateLabel; defaultSlots?: number }

/** Wie das Hauptinventar eines Charakters begrenzt wird. */
export const INVENTORY_MODES = ['slots', 'weight'] as const;
export type InventoryMode = typeof INVENTORY_MODES[number];

/**
 * Inventar-Regel der Vorlage. `slots` (Standard) = Plätze aus den Kampagnen-Einstellungen;
 * `weight` = Tragegewicht: `weightField` ist ein Item-Feld (Zahl) mit dem Gewicht je Stück, `unit` die Einheit.
 */
export interface TemplateInventory { mode: InventoryMode; weightField?: string; unit?: string }

/** Inventar-Regel einer Vorlage (ohne Angabe: Plätze). */
export function inventoryRuleOf(template: { inventory?: TemplateInventory | null } | null | undefined): TemplateInventory {
    const rule = template?.inventory;
    if (rule?.mode === 'weight' && rule.weightField) return { mode: 'weight', weightField: rule.weightField, unit: rule.unit || 'kg' };
    return { mode: 'slots' };
}

export const PROGRESSION_MODES = ['xp', 'milestone', 'checkmarks', 'thresholds', 'none'] as const;
export type ProgressionMode = typeof PROGRESSION_MODES[number];

export interface ProgressionTrack {
    key: string;
    label: TemplateLabel;
    mode: ProgressionMode;
    /** xp/thresholds: Wert mit den Punkten. */
    value?: string;
    /** xp/milestone: Wert mit der Stufe. */
    level?: string;
    /** xp/thresholds: Tabelle Stufe → Schwelle (xp) bzw. Schwelle je Schritt. */
    table?: string;
    /** checkmarks: Listen mit Häkchen, Würfel, Erfolg, Zuwachs, Feld bei `entries`. */
    lists?: string[];
    dice?: string;
    success?: string;
    gain?: string;
    field?: string;
}

export const ADVANCEMENT_STEP_TYPES = ['rollOrAverage', 'points', 'choose', 'addEntry', 'set', 'note'] as const;
export type AdvancementStepType = typeof ADVANCEMENT_STEP_TYPES[number];

export interface AdvancementStep {
    track: string;
    /** Bedingung (Variable `level` = neue Stufe), z. B. `always` oder `level in [4, 8]`. */
    when: string;
    type: AdvancementStepType;
    label?: TemplateLabel;
    target?: string;
    dice?: string;
    add?: string;
    min?: number;
    targets?: string[];
    amount?: number;
    maxPer?: number;
    cap?: number;
    /** Punkte-Schritt: statt der Punkte darf ein Eintrag (z. B. Talent) in diese Chips-Liste. */
    orList?: string;
    list?: string;
    field?: string;
    value?: number | string;
    count?: number;
    formula?: string;
}

export const BLOCK_TYPES = ['grid', 'valueList', 'list', 'pairs', 'table', 'counters', 'bar', 'progress', 'chips', 'equipment', 'text'] as const;
export type BlockType = typeof BLOCK_TYPES[number];

export interface LayoutBlock {
    block: BlockType;
    title?: TemplateLabel;
    /** Symbol am Titel (`TemplateIcon`); ohne Angabe wählt die App eins nach Art des Bereichs. */
    icon?: TemplateIcon;
    source?: string | string[];
    /** grid: `mod` zeigt groß den Bonus (Formel `checkBonus`), klein den Wert. */
    show?: 'value' | 'mod';
    columns?: number;
    events?: string[];
    style?: 'tiles' | 'rows';
    dmOnly?: boolean;
}

export interface TemplateLayout { columns: LayoutBlock[][] }

export const MODIFIER_OPS = ['add', 'set', 'min', 'max', 'append', 'variant'] as const;
export type ModifierOp = typeof MODIFIER_OPS[number];

export interface Modifier {
    target: string;
    op: ModifierOp;
    value: string;
    when?: 'equipped' | 'always' | 'carried';
}

export interface ItemAction {
    label: TemplateLabel;
    check: string;
    bonus?: string;
    damage?: string;
    damageType?: string;
}

/** Systemwerte eines Grimoire-Items für eine Vorlage (Grimoire-DB `RecipeTemplateData`). */
export interface ItemTemplateData {
    slot?: string | null;
    occupies?: string[];
    modifiers?: Modifier[];
    actions?: ItemAction[];
    fields?: Record<string, unknown>;
}

export interface TemplateSpells {
    fields: ListField[];
    entries: ({ key: string; label: TemplateLabel } & Record<string, unknown>)[];
}

/** Merkmal eines Katalog-Eintrags (z. B. Klassenmerkmal ab Stufe 3). */
export interface CatalogFeature {
    key: string;
    label: TemplateLabel;
    description?: TemplateLabel;
    /** Bedingung (Formel), ab wann das Merkmal gilt, z. B. `stufe >= 3`. Ohne Angabe: immer. */
    if?: string;
    /** Wirkt, solange das Merkmal gilt. Ziele wie bei Items, zusätzlich `<liste>.<eintrag>.<feld>` (z. B. Übung). */
    modifiers?: Modifier[];
}

/** Startgegenstand eines Eintrags: Name (Grimoire-Item gleichen Namens oder freies Item) und Anzahl. */
export interface CatalogItem { name: string; quantity?: number }

export interface CatalogEntry {
    key: string;
    label: TemplateLabel;
    description?: TemplateLabel;
    icon?: TemplateIcon;
    /** Unterkatalog: Schlüssel des Eintrags im Elternkatalog (z. B. Unterklasse → Klasse). */
    parent?: string;
    /** Wirkt, solange der Eintrag gewählt ist. */
    modifiers?: Modifier[];
    features?: CatalogFeature[];
    items?: CatalogItem[];
}

/**
 * Katalog = Auswahl mit Eigenschaften (Klassen, Unterklassen, Spezies, Hintergründe, Kulturen …). Gehört zum Auswahlwert
 * mit demselben Schlüssel (`values[].key`, Typ `choice`); dort steht die Wahl des Charakters (Schlüssel des Eintrags).
 */
export interface TemplateCatalog {
    key: string;
    label: TemplateLabel;
    /** Ausgeschaltet: Wert erscheint nicht im Bogen, Einträge wirken nicht. */
    disabled?: boolean;
    /** Unterkatalog von (Schlüssel eines anderen Katalogs). */
    parent?: string;
    /** Spieler dürfen eigenen Text statt eines Eintrags eintragen (auch: alte Freitexte bleiben erhalten). */
    allowCustom?: boolean;
    /** Aktive Merkmale erscheinen zusätzlich als Chips in dieser Liste (Typ `chips`, z. B. „Merkmale & Talente“), mit Quelle. */
    featureList?: string;
    entries: CatalogEntry[];
}

export interface GameTemplate {
    format: typeof TEMPLATE_FORMAT;
    formatVersion: number;
    meta: TemplateMeta;
    values: TemplateValue[];
    catalogs?: TemplateCatalog[];
    functions?: TemplateFunction[];
    tables?: TemplateTable[];
    checks?: TemplateCheck[];
    lists?: TemplateList[];
    resources?: TemplateResource[];
    events?: TemplateEvent[];
    slots?: TemplateSlot[];
    itemFields?: ListField[];
    ammo?: TemplateAmmo | null;
    inventory?: TemplateInventory | null;
    progression?: ProgressionTrack[];
    advancement?: AdvancementStep[];
    spells?: TemplateSpells | null;
    layout?: TemplateLayout | null;
}

// ============================================================================= Charakterdaten

export type CharacterScalar = number | string | boolean | null;

export interface CharacterBonus {
    id: string;
    target: string;
    op: ModifierOp;
    value: string;
    reason: string;
    /** `dm` oder `player` – Spieler können DM-Boni nicht ändern. */
    by: 'dm' | 'player';
    until?: string | null;
}

export interface CharacterTrackState {
    /** Meilensteine: vom DM gewährte Aufstiege (gesamt). */
    granted?: number;
    /** Durchgeführte Aufstiege dieser Spur. */
    applied?: number;
    /** Freigegeben bis (Anzahl Aufstiege), wenn die Kampagne Freigaben verlangt. */
    approved?: number;
    /** Spieler hat eine Freigabe angefragt. */
    requested?: boolean;
}

/** Charakter je Kampagne und Spieler (Grimoire-DB `Characters`). Gespeichert werden nur Eingaben. */
export interface CharacterData {
    values: Record<string, CharacterScalar>;
    /** entries: `{ [entryKey]: { feld: wert, check?, label?, custom? } }`, pairs: `{ [key]: { left, check?, checkRight? } }`, table: Zeilen, chips: Schlüssel/Texte. */
    lists: Record<string, unknown>;
    resources: Record<string, { current?: number; temp?: number }>;
    bonuses: CharacterBonus[];
    notes: Record<string, string>;
    progression?: Record<string, CharacterTrackState>;
    /** Schon übernommene Startausrüstung (`<katalog>:<eintrag>`), setzt nur der Server. */
    startItems?: string[];
}

export const emptyCharacterData = (): CharacterData => ({ values: {}, lists: {}, resources: {}, bonuses: [], notes: {}, progression: {} });

/** Campaign-Einstellungen zur Vorlage (Grimoire-DB `Campaigns.templateSettings`). */
export interface CampaignTemplateSettings {
    /** Aufstieg braucht die Freigabe des DM. */
    requireApproval?: boolean;
    /** Trefferpunkte beim Aufstieg: Spieler wählt, immer Durchschnitt, immer würfeln. */
    hpMode?: 'choice' | 'average' | 'roll';
}

export const labelText = (label: TemplateLabel | undefined | null, language = 'de'): string => {
    if (label === undefined || label === null) return '';
    if (typeof label === 'string') return label;
    return label[language] ?? label.de ?? label.en ?? Object.values(label)[0] ?? '';
};

export const optionKey = (option: string | number | ChoiceOption): string =>
    typeof option === 'object' ? option.key : String(option);

/** Medaillon einer Option (`emblem:` bzw. bloßer Schlüssel), sonst `null`. */
export const optionEmblem = (option: string | number | ChoiceOption | undefined): TemplateEmblem | null => {
    const icon = typeof option === 'object' ? parseIcon(option.icon) : null;
    return icon?.kind === 'emblem' ? icon.key : null;
};

export const optionLabel = (option: string | number | ChoiceOption, language = 'de'): string =>
    typeof option === 'object' ? (labelText(option.label, language) || option.key) : String(option);
