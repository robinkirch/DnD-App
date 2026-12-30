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
    /**
     * Zauberliste (Feld `spellRef`): angeboten werden nur Zauber, deren Feld `field` (Text mit Kommas oder Liste, z. B. `klassen`)
     * einen Zugang aus der Chips-Liste `list` enthält. Zugänge kommen per Modifikator `append` (Klasse, Unterklasse, Talent …):
     * `<wert>` (z. B. `magier`), `<wert>:<höchster Grad>` (`magier:1`) oder `#<zauber>` (ein bestimmter Zauber). Ohne Angabe: alle.
     */
    spellAccess?: { field: string; list: string };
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

export interface TemplateSlot {
    key: string;
    label: TemplateLabel;
    count?: number;
    /** Kategorie-Namen, deren Items auf diesen Platz dürfen (Standard; die Kampagne kann je Platz abweichen). */
    categories?: string[];
}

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
    /** Punkte-Schritt: statt der Punkte darf ein Eintrag (z. B. Talent) in diese Chips-Liste (alt, freier Text). */
    orList?: string;
    /** Punkte-Schritt: statt der Punkte ein Eintrag aus diesem Auswahl-Katalog (z. B. `talente`), Voraussetzungen geprüft. */
    orCatalog?: string;
    /** Nur Einträge dieser Kategorien des `orCatalog`. */
    orCategories?: string[];
    list?: string;
    field?: string;
    value?: number | string;
    count?: number;
    formula?: string;
}

export const BLOCK_TYPES = ['grid', 'valueList', 'list', 'pairs', 'table', 'counters', 'bar', 'progress', 'chips', 'actions', 'equipment', 'text'] as const;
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
    /** Veraltet: `tiles` bei Wertelisten, heute `variant`. */
    style?: 'tiles' | 'rows';
    /** Darstellung des Blocks (`BLOCK_VARIANTS`), ohne Angabe die erste. */
    variant?: string;
    /** Größe des Inhalts, ohne Angabe normal. */
    size?: BlockSize;
    dmOnly?: boolean;
}

export const BLOCK_SIZES = ['sm', 'md', 'lg'] as const;
export type BlockSize = typeof BLOCK_SIZES[number];

/** Darstellungen je Blockart; die erste ist der Standard. Blockarten ohne Eintrag haben nur eine. */
export const BLOCK_VARIANTS: Partial<Record<BlockType, readonly string[]>> = {
    grid: ['tiles', 'line'],
    valueList: ['rows', 'tiles', 'compact'],
    list: ['rows', 'compact'],
    bar: ['full', 'compact'],
};

/** Aufteilung eines Bands: Breiten der Spalten in Dritteln. */
export const LAYOUT_SPLITS = ['1-1-1', '2-1', '1-2', '3'] as const;
export type LayoutSplit = typeof LAYOUT_SPLITS[number];
export const splitColumnCount = (split: LayoutSplit): number => split.split('-').length;

/** Ein Band des Bogens: Spalten nach `split`, darin Blöcke untereinander. */
export interface LayoutBand { split: LayoutSplit; columns: LayoutBlock[][] }

/**
 * Bogen-Layout. Alte Vorlagen haben nur `columns` (= ein Band mit drei Spalten), neue `bands`.
 * Lesen immer über `layoutBands`.
 */
export interface TemplateLayout { columns?: LayoutBlock[][]; bands?: LayoutBand[] }

/** Bänder des Layouts (alte Vorlagen: ein Band aus `columns`). */
export function layoutBands(layout: TemplateLayout | null | undefined): LayoutBand[] {
    if (!layout) return [];
    if (layout.bands?.length) return layout.bands;
    return layout.columns?.length ? [{ split: '1-1-1', columns: layout.columns }] : [];
}

/** Darstellung eines Blocks (berücksichtigt das alte `style`). */
export function blockVariant(block: LayoutBlock): string {
    const variants = BLOCK_VARIANTS[block.block];
    if (!variants) return '';
    if (block.variant && variants.includes(block.variant)) return block.variant;
    if (block.block === 'valueList' && block.style === 'tiles') return 'tiles';
    return variants[0];
}

export const MODIFIER_OPS = ['add', 'set', 'min', 'max', 'append', 'variant'] as const;
export type ModifierOp = typeof MODIFIER_OPS[number];

/** Modifikator eines Items, der nur mit (`proficient`) bzw. nur ohne (`unproficient`) Übung im Item wirkt. */
export const MODIFIER_PROFICIENCY = ['proficient', 'unproficient'] as const;
export type ModifierProficiency = typeof MODIFIER_PROFICIENCY[number];

export interface Modifier {
    target: string;
    op: ModifierOp;
    value: string;
    when?: 'equipped' | 'always' | 'carried';
    /** Nur an Items: wirkt nur mit bzw. ohne Übung (`ItemTemplateData.proficient`), z. B. RK des Schilds nur mit Übung. */
    proficiency?: ModifierProficiency;
}

/**
 * Formel-Name in Angriffen eines Items: 1, wenn der Charakter mit dem Item geübt ist (`ItemTemplateData.proficient`),
 * sonst 0. Ohne Bedingung immer 1. Beispiel: `ueb * item.proficient + mod(str)`.
 */
export const ITEM_PROFICIENT_VAR = 'item.proficient';

export interface ItemAction {
    label: TemplateLabel;
    check: string;
    bonus?: string;
    damage?: string;
    damageType?: string;
    /** Was sie im Zug kostet (`combat.actions[].key`); ohne Angabe die erste Aktion der Vorlage. */
    turn?: string;
    /**
     * Plätze, die dafür frei sein müssen (z. B. vielseitige Waffe zweihändig → `nebenhand`). Belegt ein anderes
     * ausgerüstetes Item einen davon, entfällt der Angriff. Plätze, die die Vorlage nicht kennt, gelten als frei.
     */
    requiresFree?: string[];
}

/** Wie ein Zauber am Item gewirkt wird: Ladungen des Items, ohne Kosten oder mit einem Zauberplatz des Charakters. */
export const ITEM_SPELL_USES = ['charges', 'free', 'slot'] as const;
export type ItemSpellUse = typeof ITEM_SPELL_USES[number];

/**
 * Ladungen eines Items (z. B. Zauberstab mit 7 Ladungen). Der Stand liegt am Gegenstand im Inventar (jeder Stab für sich).
 * `recharge`: bei einem Ereignis der Vorlage (`events`, z. B. lange Rast) kommen Ladungen zurück – `max` = alle, sonst Zahl,
 * Formel oder Würfel („1d6+1“, würfelt der Server).
 */
export interface ItemCharges {
    /** Höchstzahl (Formel, meist eine Zahl). */
    max: string;
    recharge?: { event: string; amount: string }[];
}

/** Zauber, den ein ausgerüstetes Item mitbringt (steht nicht auf der Zauberliste des Charakters). */
export interface ItemSpell {
    /** Schlüssel des Zaubers (Zauber der Vorlage oder eigene Zauber). */
    spell: string;
    use: ItemSpellUse;
    /** Ladungen je Wirken (nur `charges`, Standard 1). */
    cost?: number;
    /** Grad, mit dem das Item wirkt; leer = Grad des Zaubers. */
    level?: number | null;
    /** Nur `charges`: höherer Grad möglich, je Grad über `level` eine Ladung mehr. */
    upcast?: boolean;
    /** Fester Rettungswurf-SG bzw. Angriffsbonus; leer = Werte des Charakters. */
    dc?: number | null;
    attack?: number | null;
}

/**
 * Systemwerte eines Grimoire-Items (Grimoire-DB `RecipeItemData`, eine Fassung je Item für alle Vorlagen; Werte, die
 * eine Vorlage nicht kennt, bleiben ohne Wirkung).
 */
export interface ItemTemplateData {
    /** Altwert, wird nicht mehr genutzt: der Platz kommt aus der Zuordnung Kategorie → Platz (`equipSlotsFor`). */
    slot?: string | null;
    /** Weitere Plätze, die das Item belegt, wenn es ausgerüstet ist (z. B. Zweihänder → Nebenhand). */
    occupies?: string[];
    /** Nur in Antworten: Plätze, auf die das Item in dieser Kampagne darf. */
    equipSlots?: string[];
    /** Nur in Antworten: Namen der Grimoire-Kategorien des Items (Anzeige des Typs, z. B. „Leichte Rüstungen“). */
    categories?: string[];
    modifiers?: Modifier[];
    actions?: ItemAction[];
    fields?: Record<string, unknown>;
    charges?: ItemCharges;
    spells?: ItemSpell[];
    /**
     * Wann der Charakter mit dem Item geübt ist (Formel, wahr/falsch), z. B.
     * `has(waffenuebung, "kriegswaffen") or has(waffenuebung, "langbogen")`. Leer = immer geübt. Kennt die Vorlage
     * eine Liste der Formel nicht, gilt das Item als geübt.
     */
    proficient?: string;
    /** Hinweis, was ohne Übung gilt (z. B. „Nachteil auf Stärke- und Geschicklichkeitswürfe, kein Zaubern“). */
    unproficientNote?: string;
}

export interface TemplateSpells {
    fields: ListField[];
    entries: ({ key: string; label: TemplateLabel } & Record<string, unknown>)[];
}

/**
 * Wie weit die App ein Merkmal selbst rechnet: `auto` = vollständig (Modifikatoren), `partial` = teilweise,
 * `manual` = Spieler wendet es selbst an (z. B. „Vorteil im Wald“). Ohne Angabe: mit Modifikatoren `auto`, sonst `manual`.
 */
export const FEATURE_EFFECTS = ['auto', 'partial', 'manual'] as const;
export type FeatureEffect = typeof FEATURE_EFFECTS[number];

/**
 * Auswahl an einem Merkmal (z. B. Kampfstil, Expertise, Anrufungen): aus einem Auswahl-Katalog (`catalog`, ggf. nur
 * `categories`) oder aus festen Optionen (`options`). Gewählte Einträge wirken wie das Merkmal selbst (gleiche Bedingung).
 * Gespeichert in `CharacterData.choices[<Auswahl-ID>]`.
 */
export interface CatalogChoice {
    label?: TemplateLabel;
    catalog?: string;
    categories?: string[];
    options?: CatalogEntry[];
    /** Anzahl (Formel, z. B. `if(stufe >= 9, 4, 2)`), Standard 1. */
    count?: string;
    /** Dieselbe Option bis zu so oft (z. B. +1 auf ein Attribut zweimal), Standard 1. */
    maxPer?: number;
    /** Freiwillig: blockiert den Aufstieg nicht. */
    optional?: boolean;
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
    effect?: FeatureEffect;
    /** Was das Merkmal im Zug kostet (`combat.actions[].key`), z. B. `['bonusaktion']`. Erscheint im Bereich `actions` des Bogens. */
    turn?: string[];
    /** Gibt beim Anwenden zusätzliche Aktionen für diesen Zug (Schlüssel aus `combat.actions`, z. B. „Tatendrang“ → `['aktion']`). */
    extraTurn?: string[];
    choose?: CatalogChoice;
    /** Feste Einträge eines Auswahl-Katalogs (z. B. Hintergrund → Herkunftstalent). */
    grant?: { catalog: string; entries: string[] };
}

/** Startgegenstand eines Eintrags: Name (Grimoire-Item gleichen Namens oder freies Item) und Anzahl. */
export interface CatalogItem { name: string; quantity?: number }

/**
 * Körpergröße (App-weit, z. B. für Figuren und Sicht auf Kampfkarten): sechs Stufen statt Metern.
 * Reihenfolge = von klein nach groß. Ohne Angabe gilt `DEFAULT_BODY_SIZE`.
 */
export const BODY_SIZES = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'] as const;
export type BodySize = typeof BODY_SIZES[number];
export const DEFAULT_BODY_SIZE: BodySize = 'medium';
export const BODY_SIZE_LABELS: Record<BodySize, { de: string; en: string }> = {
    tiny: { de: 'Winzig', en: 'Tiny' },
    small: { de: 'Klein', en: 'Small' },
    medium: { de: 'Mittelgroß', en: 'Medium' },
    large: { de: 'Groß', en: 'Large' },
    huge: { de: 'Riesig', en: 'Huge' },
    gargantuan: { de: 'Gigantisch', en: 'Gargantuan' },
};
export const isBodySize = (value: unknown): value is BodySize => typeof value === 'string' && (BODY_SIZES as readonly string[]).includes(value);

/** Bewegungsarten mit Schalter am Charakter (z. B. für Sicht und Gelände auf Kampfkarten). */
export const MOVEMENT_MODES = ['fly', 'swim'] as const;
export type MovementMode = typeof MOVEMENT_MODES[number];
export const MOVEMENT_MODE_LABELS: Record<MovementMode, { de: string; en: string; active: { de: string; en: string } }> = {
    fly: { de: 'Fliegen', en: 'Fly', active: { de: 'fliegt', en: 'flying' } },
    swim: { de: 'Schwimmen', en: 'Swim', active: { de: 'schwimmt', en: 'swimming' } },
};
export const isMovementMode = (value: unknown): value is MovementMode => typeof value === 'string' && (MOVEMENT_MODES as readonly string[]).includes(value);

/** Körper des Charakters: woher die Größe kommt und welche Bewegungsarten einen Schalter haben. */
export interface TemplateBody {
    /** Katalog, dessen Einträge die Körpergröße vorgeben (z. B. `spezies`). Ohne: Standardgröße, frei wählbar. */
    sizeCatalog?: string | null;
    /**
     * Bewegungsarten mit Schalter: `value` = Zahlenwert der Vorlage (z. B. `flug`). Der Schalter erscheint nur, wenn der
     * berechnete Wert > 0 ist (also Spezies, Merkmal oder Bonus ihn gibt), Standardwert 0 = keine Fähigkeit.
     */
    movement?: { mode: MovementMode; value: string }[];
    /**
     * Sichtweite für die automatische Sicht auf Karten: Zahlenwert der Vorlage (z. B. `sichtweite`) und seine Einheit.
     * Ohne: Standard 18 m. Der Sichtkegel nach vorn reicht so weit, rundum ein Drittel davon.
     */
    sight?: { value: string; unit?: 'm' | 'ft' } | null;
    /** Dunkelsicht: Zahlenwert der Vorlage (0 = keine) und seine Einheit; zählt auf dunklen und schwach beleuchteten Karten. */
    darkvision?: { value: string; unit?: 'm' | 'ft' } | null;
}

/** Etwas, das man je Zug einmal tun kann (Aktion, Bonusaktion, Reaktion …). */
export interface TemplateTurnAction {
    key: string;
    label: TemplateLabel;
    icon?: TemplateIcon;
    /** Geht auch, wenn andere am Zug sind (z. B. Reaktion). */
    anytime?: boolean;
    /** Was jeder Charakter damit tun kann (z. B. Ausweichen, Gelegenheitsangriff), auch ohne Merkmal. */
    options?: TemplateTurnOption[];
}

export interface TemplateTurnOption {
    key: string;
    label: TemplateLabel;
    description?: TemplateLabel;
    /** Würfe dazu als Knöpfe: `value:<wert>` (Wert mit Probe) oder `entry:<liste>:<eintrag>` (z. B. Fertigkeit). */
    rolls?: string[];
    /** Hinweis auf passende ausgerüstete Angriffe (z. B. Gelegenheitsangriff → Nahkampfwaffen), nur Anzeige. */
    attacks?: TurnOptionAttacks;
    /**
     * Angriff ohne Gegenstand (z. B. waffenloser Schlag): die erste Fassung, deren `if` gilt (leer = immer), gibt Treffer
     * und Schaden. Zählt im Kampf wie ein Waffenangriff.
     */
    strikes?: TurnOptionStrike[];
}

export interface TurnOptionStrike {
    if?: string;
    /** Name des Angriffs (Standard: Name der Option) */
    label?: TemplateLabel;
    /** Probe des Trefferwurfs (Standard: erste Probe der Vorlage) */
    check?: string;
    /** Formel für den Trefferbonus */
    bonus?: string;
    /** Schaden: Würfel mit Formeln in `{…}`, z. B. `1d4+{mod(str)}` oder nur `{1 + mod(str)}` */
    damage?: string;
    damageType?: string;
}

/**
 * Welche ausgerüsteten Items mit Angriff passen: verglichen wird mit den Textfeldern des Items (z. B. „Eigenschaften“),
 * ganze Wörter, Groß-/Kleinschreibung egal. `match` = mindestens eins muss vorkommen (leer = alle), `exclude` = keins.
 */
export interface TurnOptionAttacks { match?: string[]; exclude?: string[] }

/** Welche Felder der Zauberliste für den Zug zählen. */
export interface TemplateTurnSpells {
    /** Feld mit dem Zeitaufwand; beginnt der Text mit dem Namen einer Aktion (z. B. „Bonusaktion, wenn …“), gehört der Zauber dorthin. */
    time: string;
    /** Ja/Nein-Feld der Zauberliste am Charakter, das einen Zauber als bereit kennzeichnet (z. B. `vorbereitet`). */
    prepared?: string;
    /** Zahlenfeld mit dem Grad; Grad 0 ist immer bereit. */
    level?: string;
    /** Zauberangriff: Feld der Zauberliste (gefüllt = Angriff), Wert mit dem Bonus und Probe, mit der gewürfelt wird. */
    attackField?: string;
    attackValue?: string;
    attackCheck?: string;
    /** Rettungswurf: Feld der Zauberliste (Auswahl, z. B. Attribut) und Wert mit dem Schwierigkeitsgrad. */
    saveField?: string;
    saveValue?: string;
    /** Schaden/Heilung: Textfeld mit Würfeln (`8d6`, `2d4+{zauber_mod}`), Textfeld mit der Art. */
    effectField?: string;
    effectTypeField?: string;
    /** Spalte „Reichweite“ der Zauberzeilen. */
    rangeField?: string;
    /** Weitere Felder in den Zauberzeilen (z. B. Dauer, Komponenten); Ja/Nein-Felder erscheinen als Kürzel am Namen und als Filter. */
    noteFields?: string[];
    /** Textfeld mit zusätzlichen Würfeln je höherem Grad (Grad 0: je Schritt aus `freeScale`). */
    scaleField?: string;
    /** Formel: wie oft `scaleField` bei Grad 0 dazukommt (z. B. nach Charakterstufe). */
    freeScale?: string;
    /** Zauberplätze: Ressource (Zähler) und Formel für ihren Grad. */
    slots?: { resource: string; level: string }[];
}

/** Zug im Kampf. Ohne Angaben gilt der Standard aus `turnRulesOf` (Aktion, Bonusaktion, Reaktion). */
export interface TemplateCombat {
    /** Zahlenwert mit der Strecke je Zug (z. B. `bewegung`) und seine Einheit. Ohne: die App zählt den Weg ohne Obergrenze. */
    speed?: { value: string; unit?: 'm' | 'ft' } | null;
    actions?: TemplateTurnAction[];
    /** Zahlenwert: Angriffe je Aktion (nur für die erste Aktion, z. B. `angriffe`). Ohne Angabe 1. */
    attacks?: string;
    spells?: TemplateTurnSpells | null;
}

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
    /** Kategorie (Schlüssel aus `TemplateCatalog.categories`), z. B. Herkunft, Kampfstil. */
    category?: string;
    /** Voraussetzung zum Wählen (Formel), z. B. `stufe >= 4 and (str >= 13 or ges >= 13)`. */
    requires?: string;
    /** Darf mehrfach gewählt werden. */
    repeatable?: boolean;
    effect?: FeatureEffect;
    /** Was der Eintrag selbst im Zug kostet (siehe `CatalogFeature.turn`). */
    turn?: string[];
    /**
     * Mögliche Körpergrößen. Wirkt nur im Katalog `body.sizeCatalog` der Vorlage (z. B. Spezies).
     * Erste = Standard; mehrere = der Charakter wählt (`CharacterData.size`).
     */
    sizes?: BodySize[];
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
    /**
     * Auswahl-Katalog ohne eigenen Bogenwert (z. B. Talente, Anrufungen): Einträge kommen nur über Auswahlen an Merkmalen,
     * Aufstiegsschritte oder frei hinzugefügt (`CharacterData.choices`).
     */
    pool?: boolean;
    categories?: { key: string; label: TemplateLabel }[];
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
    body?: TemplateBody | null;
    combat?: TemplateCombat | null;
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
    /** Gewählte Körpergröße, wenn der Katalog-Eintrag mehrere erlaubt (sonst ohne Wirkung). */
    size?: BodySize;
    /**
     * Auswahlen (ID → gewählte Schlüssel). IDs: `<katalog>:<eintrag>:<merkmal>` (Merkmal eines gewählten Eintrags),
     * `adv:<spur>:<stufe>` (Talent beim Aufstieg), `free:<katalog>` (frei hinzugefügt); Unterauswahl eines gewählten Eintrags:
     * `<id>#<nr>><merkmal>`.
     */
    choices?: Record<string, string[]>;
    /** Eingeschaltete Bewegungsarten (nur wirksam, solange die Fähigkeit besteht). */
    movement?: MovementMode[];
    /** Eigene Merkmale/Aktionen, die der DM direkt am Bogen anlegt (nur der DM ändert sie). */
    customFeatures?: CharacterCustomFeature[];
}

/**
 * Eigenes Merkmal bzw. eigene Aktion am Charakter: steht in der Merkmalsliste (`customFeatureList`) und, mit `turn`,
 * unter dieser Aktion im Bereich „Im Kampf“. Würfe: Verweis auf einen Wurf des Bogens (`ref`, wie bei `rolls` der
 * Vorlage) oder freie Würfel (`dice`, Formeln in `{…}` wie bei Item-Schaden).
 */
export interface CharacterCustomFeature {
    id: string;
    label: string;
    description?: string;
    /** Schlüssel aus `combat.actions` (Aktion, Bonusaktion, Reaktion …), leer = kostet nichts im Zug. */
    turn?: string | null;
    rolls?: CharacterCustomRoll[];
}

export interface CharacterCustomRoll { label?: string; ref?: string; dice?: string }

export const MAX_CUSTOM_FEATURES = 50;
export const MAX_CUSTOM_ROLLS = 4;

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
