/**
 * Beutel im Hauptinventar eines Spielers (seit Shared 0.82.0).
 *
 * Der DM legt Beutel an (`inventorySettings.bags`, Standard für alle Spieler) und weicht je Spieler davon ab
 * (`inventorySettings.playerBags[username]`: andere Regeln je Beutel, zusätzliche Beutel nur für diesen Spieler).
 * Alle Beutel teilen sich die Gesamtgrenze des Spielers (Plätze oder Gewicht, je nach Spielvorlage; Rucksack wie bisher).
 * Jeder Beutel nimmt nur passende Items: alles, Nahrung, Schlüssel oder bestimmte Grimoire-Kategorien.
 * Freie Items (ohne Grimoire-Rezept) passen in jeden Beutel.
 *
 * Ein Beutel hat höchstens eine eigene Größe (`size`, null = keine eigene Grenze) und zählt zur Gesamtgrenze
 * (`count`: `yes` = mit jedem Platz/Gewicht, `no` = gar nicht, `flat` = pauschal `flat`, sobald etwas darin liegt).
 * „Unbegrenzt“ = keine eigene Größe und zählt nicht bzw. pauschal.
 *
 * Ohne eigene Konfiguration gelten `DEFAULT_BAGS` (wie vor den Beuteln: alles zählt, Nahrung und Schlüssel je pauschal 1).
 * Was voll ist, wird nicht gespeichert, sondern beim Lesen berechnet (`layoutBags`).
 */

export const BAG_ACCEPTS = ['all', 'food', 'key', 'categories'] as const;
export type BagAccept = (typeof BAG_ACCEPTS)[number];

export const BAG_COUNTS = ['yes', 'no', 'flat'] as const;
export type BagCount = (typeof BAG_COUNTS)[number];

/** Größe und Zählweise eines Beutels (je Spieler überschreibbar). */
export interface BagRule {
    /** Eigene Größe (Plätze bzw. Gewicht); null = keine eigene Grenze. */
    size: number | null;
    count: BagCount;
    /** Nur `count: 'flat'`: so viel zählt der Beutel, sobald etwas darin liegt. */
    flat: number;
}

export interface BagDef extends BagRule {
    /** Fester Schlüssel (Buchstaben, Ziffern, `-`, `_`). */
    id: string;
    /** Name des DM; leer = Standardname nach Art (`general`/`food`/`keys` bzw. `accepts`). */
    name: string;
    accepts: BagAccept;
    /** Nur `accepts: 'categories'`. */
    categoryIds: string[];
}

/** Abweichungen eines Spielers: andere Regeln für Standard-Beutel, zusätzliche Beutel. */
export interface PlayerBagSettings {
    rules?: Record<string, Partial<BagRule>>;
    extra?: BagDef[];
}

export const MAX_BAGS = 20;
export const MAX_BAG_NAME = 40;
/** Höchste eigene Beutelgröße bzw. pauschale Anrechnung. */
export const MAX_BAG_SIZE = 100_000;
export const BAG_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;

/** Wie vor den Beuteln: alles zählt, Nahrung und Schlüssel belegen zusammen je einen Platz. */
export const DEFAULT_BAGS: readonly BagDef[] = Object.freeze([
    { id: 'general', name: '', accepts: 'all', categoryIds: [], size: null, count: 'yes', flat: 1 },
    { id: 'food', name: '', accepts: 'food', categoryIds: [], size: null, count: 'flat', flat: 1 },
    { id: 'keys', name: '', accepts: 'key', categoryIds: [], size: null, count: 'flat', flat: 1 },
] as BagDef[]);

export interface BagSettingsSource {
    bags?: unknown;
    playerBags?: unknown;
}

/** Beutel eines Spielers, wie sie gelten. `overridden` = Regel weicht vom Standard ab, `own` = nur für ihn. */
export interface EffectiveBag extends BagDef {
    overridden?: boolean;
    own?: boolean;
}

const num = (value: unknown) => (value === null || value === undefined || value === '' ? NaN : Number(value));

function cleanRule(input: unknown, fallback: BagRule): BagRule {
    const r = (input && typeof input === 'object' ? input : {}) as Partial<Record<keyof BagRule, unknown>>;
    const size = num(r.size);
    const flat = num(r.flat);
    const count = (BAG_COUNTS as readonly string[]).includes(String(r.count)) ? r.count as BagCount : fallback.count;
    return {
        size: 'size' in r ? (Number.isFinite(size) && size >= 0 ? Math.min(Math.round(size * 100) / 100, MAX_BAG_SIZE) : null) : fallback.size,
        count,
        flat: Number.isFinite(flat) && flat >= 0 ? Math.min(Math.round(flat * 100) / 100, MAX_BAG_SIZE) : fallback.flat,
    };
}

function cleanBag(input: unknown): BagDef | null {
    if (!input || typeof input !== 'object') return null;
    const b = input as Record<string, unknown>;
    const id = typeof b.id === 'string' ? b.id.trim() : '';
    if (!BAG_ID_PATTERN.test(id)) return null;
    const accepts = (BAG_ACCEPTS as readonly string[]).includes(String(b.accepts)) ? b.accepts as BagAccept : 'all';
    const categoryIds = accepts === 'categories' && Array.isArray(b.categoryIds)
        ? [...new Set(b.categoryIds.filter((c): c is string => typeof c === 'string' && c.length > 0 && c.length <= 255))]
        : [];
    return {
        id,
        name: typeof b.name === 'string' ? b.name.trim().slice(0, MAX_BAG_NAME) : '',
        accepts,
        categoryIds,
        ...cleanRule(b, { size: null, count: 'yes', flat: 1 }),
    };
}

/** Beutel-Liste bereinigen (doppelte IDs fallen weg, höchstens `MAX_BAGS`). Leer → undefined (= Standard). */
export function sanitizeBagList(input: unknown): BagDef[] | undefined {
    if (!Array.isArray(input)) return undefined;
    const seen = new Set<string>();
    const out: BagDef[] = [];
    for (const raw of input) {
        const bag = cleanBag(raw);
        if (!bag || seen.has(bag.id)) continue;
        seen.add(bag.id);
        out.push(bag);
        if (out.length >= MAX_BAGS) break;
    }
    return out.length > 0 ? out : undefined;
}

/**
 * Abweichungen je Spieler bereinigen; Regeln nur für bekannte Standard-Beutel, eigene Beutel ohne doppelte IDs.
 * `dropSame`: Regeln, die dem Standard gleichen, fallen weg (aus, wenn der Standard noch vom Modus abhängt).
 */
export function sanitizePlayerBags(input: unknown, base: readonly BagDef[], dropSame = true): Record<string, PlayerBagSettings> | undefined {
    if (!input || typeof input !== 'object') return undefined;
    const out: Record<string, PlayerBagSettings> = {};
    for (const [username, raw] of Object.entries(input as Record<string, unknown>)) {
        if (!raw || typeof raw !== 'object') continue;
        const p = raw as { rules?: unknown; extra?: unknown };
        const rules: Record<string, Partial<BagRule>> = {};
        for (const bag of base) {
            const rule = (p.rules as Record<string, unknown> | undefined)?.[bag.id];
            if (!rule || typeof rule !== 'object') continue;
            const clean = cleanRule(rule, bag);
            if (!dropSame || clean.size !== bag.size || clean.count !== bag.count || clean.flat !== bag.flat) rules[bag.id] = clean;
        }
        const extra = (sanitizeBagList(p.extra) ?? []).filter(bag => !base.some(b => b.id === bag.id)).slice(0, MAX_BAGS);
        if (Object.keys(rules).length > 0 || extra.length > 0) {
            out[username] = { ...(Object.keys(rules).length > 0 ? { rules } : {}), ...(extra.length > 0 ? { extra } : {}) };
        }
    }
    return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * Standard-Beutel ohne eigene Konfiguration. Plätze: Nahrung und Schlüssel je pauschal 1 Platz (wie früher der
 * gemeinsame Platz). Gewicht: alles zählt mit seinem Gewicht (wie früher).
 */
export function defaultBags(weight = false): BagDef[] {
    return DEFAULT_BAGS.map(bag => ({ ...bag, categoryIds: [], ...(weight ? { count: 'yes' as BagCount } : {}) }));
}

/** Standard-Beutel der Kampagne (ohne eigene Konfiguration `defaultBags`). */
export function baseBags(settings: BagSettingsSource | null | undefined, weight = false): BagDef[] {
    return sanitizeBagList(settings?.bags) ?? defaultBags(weight);
}

/** Beutel, die für diesen Spieler gelten (Standard mit seinen Abweichungen, danach seine eigenen). */
export function bagsFor(settings: BagSettingsSource | null | undefined, username: string | null | undefined, weight = false): EffectiveBag[] {
    const base = baseBags(settings, weight);
    const player = username ? sanitizePlayerBags(settings?.playerBags, base)?.[username] : undefined;
    return [
        ...base.map(bag => {
            const rule = player?.rules?.[bag.id];
            return rule ? { ...bag, ...cleanRule(rule, bag), overridden: true } : bag;
        }),
        ...(player?.extra ?? []).map(bag => ({ ...bag, own: true })),
    ];
}

/** Beutel ist „unbegrenzt“: keine eigene Größe und belegt keine (bzw. nur pauschal) Plätze der Gesamtgrenze. */
export const bagUnlimited = (bag: BagRule) => bag.size === null && bag.count !== 'yes';

// ============================================================================= Items in Beuteln

/** Was ein Beutel über ein Item wissen muss. */
export interface BagItem {
    id: string;
    bagId: string | null;
    slot: number;
    recipeId: string | null;
    categoryIds: readonly string[];
    food: boolean;
    key: boolean;
    /** Gewicht des ganzen Stapels (nur im Gewichtsmodus wichtig). */
    weight: number;
    /**
     * Ausgerüstet (Wunsch des Users): liegt weiter im Beutel und wird dort angezeigt, zählt aber weder zur Größe des
     * Beutels noch zur Gesamtgrenze und ist nie zu viel. Im Platzmodus bekommt der Beutel dafür einen Platz mehr.
     */
    equipped?: boolean;
}

/**
 * Wie gut passt ein Item in den Beutel? 2 = genau passend (Nahrung, Schlüssel, Kategorie), 1 = Beutel für alles,
 * 0 = nur erlaubt, weil es ein freies Item ist, -1 = passt nicht.
 */
export function bagMatch(bag: Pick<BagDef, 'accepts' | 'categoryIds'>, item: Pick<BagItem, 'recipeId' | 'categoryIds' | 'food' | 'key'>): number {
    if (bag.accepts === 'all') return 1;
    const specific = bag.accepts === 'food' ? item.food
        : bag.accepts === 'key' ? item.key && !item.food
        : item.categoryIds.some(id => bag.categoryIds.includes(id));
    if (specific) return 2;
    return item.recipeId ? -1 : 0;
}

export const bagAccepts = (bag: Pick<BagDef, 'accepts' | 'categoryIds'>, item: Pick<BagItem, 'recipeId' | 'categoryIds' | 'food' | 'key'>) => bagMatch(bag, item) >= 0;

export type BagOverReason = 'fit' | 'bag' | 'total';

export interface BagState {
    id: string;
    /** Belegt: Anzahl Plätze bzw. Gewicht der Items, die gelten. */
    used: number;
    /** So viel zählt der Beutel zur Gesamtgrenze. */
    counted: number;
    /** So viel passt noch hinein (eigene Größe und Gesamtgrenze), Infinity = unbegrenzt. */
    free: number;
    /** Höchster belegter Platz + 1 (0 = leer). */
    extent: number;
    /** Ausgerüstete Items darin (zählen nicht, belegen aber einen Platz im Raster). */
    equipped: number;
}

export interface BagLayout {
    bags: BagState[];
    /** Items, die zu viel sind (werden als temporär angezeigt), mit Grund. */
    over: Map<string, BagOverReason>;
    /** Insgesamt angerechnet (Plätze bzw. Gewicht). */
    used: number;
    /** Gesamtgrenze, null = unbegrenzt. */
    total: number | null;
}

const EPS = 1e-9;

/**
 * Was belegt ist und was zu viel ist. Reihenfolge: Beutel wie konfiguriert, darin nach Platz.
 * Ein Item ist zu viel, wenn es nicht in seinen Beutel passt (`fit`), über dessen eigene Größe geht (`bag`)
 * oder die Gesamtgrenze überschreitet (`total`). Items ohne gültigen Beutel gehören zum ersten Beutel.
 * Plätze: jedes Item belegt einen Platz, ein Platz ab `size` (+ ausgerüstete darin) ist zu viel. Gewicht: Stapelgewicht.
 * Ausgerüstete Items (`equipped`) zählen nie und sind nie zu viel.
 */
export function layoutBags(bags: readonly BagDef[], items: readonly BagItem[], options: { total: number | null; weight?: boolean }): BagLayout {
    const weight = !!options.weight;
    let remaining = options.total ?? Number.POSITIVE_INFINITY;
    const over = new Map<string, BagOverReason>();
    const byBag = new Map<string, BagItem[]>(bags.map(b => [b.id, []]));
    for (const item of items) {
        const id = item.bagId && byBag.has(item.bagId) ? item.bagId : bags[0]?.id;
        if (id !== undefined) byBag.get(id)!.push(item);
    }
    const states: BagState[] = [];
    let used = 0;
    for (const bag of bags) {
        const its = [...byBag.get(bag.id)!].sort((a, b) => a.slot - b.slot || a.id.localeCompare(b.id));
        const equipped = its.filter(i => i.equipped).length;
        const slotLimit = bagSlotLimit(bag, equipped);
        let own = 0;
        const accepted: BagItem[] = [];
        for (const item of its) {
            if (item.equipped) continue;
            if (!bagAccepts(bag, item)) { over.set(item.id, 'fit'); continue; }
            const amount = weight ? Math.max(0, item.weight) : 1;
            const beyond = bag.size !== null && (weight ? own + amount > bag.size + EPS : item.slot >= slotLimit);
            if (beyond) { over.set(item.id, 'bag'); continue; }
            if (bag.count === 'yes') {
                if (amount > remaining + EPS) { over.set(item.id, 'total'); continue; }
                remaining -= amount;
            }
            own += amount;
            accepted.push(item);
        }
        let counted = bag.count === 'yes' ? own : 0;
        if (bag.count === 'flat' && accepted.length > 0) {
            if (bag.flat > remaining + EPS) {
                for (const item of accepted) over.set(item.id, 'total');
                own = 0;
            } else {
                remaining -= bag.flat;
                counted = bag.flat;
            }
        }
        used += counted;
        states.push({ id: bag.id, used: Math.round(own * 100) / 100, counted, free: 0, extent: its.reduce((max, i) => Math.max(max, i.slot + 1), 0), equipped });
    }
    // Freier Platz erst nach allen Beuteln: die Gesamtgrenze ist geteilt
    for (const [index, bag] of bags.entries()) {
        const state = states[index];
        const ownFree = bag.size === null ? Number.POSITIVE_INFINITY : Math.max(0, bag.size - state.used);
        const totalFree = bag.count === 'yes' ? remaining
            : bag.count === 'flat' && state.used === 0 ? (bag.flat <= remaining + EPS ? Number.POSITIVE_INFINITY : 0)
            : Number.POSITIVE_INFINITY;
        state.free = Math.max(0, Math.min(ownFree, totalFree));
        if (Number.isFinite(state.free)) state.free = Math.round(state.free * 100) / 100;
    }
    return { bags: states, over, used: Math.round(used * 100) / 100, total: options.total };
}

/**
 * Beutel für ein neues Item (Regel des Users): zuerst der passendste mit Platz (Nahrung/Schlüssel/Kategorie),
 * dann ein Beutel für alles, dann (freie Items) jeder andere mit Platz; sonst der passendste ohne Platz
 * (das Item ist dann zu viel), ohne passenden Beutel der erste.
 */
export function pickBag(bags: readonly BagDef[], layout: BagLayout, item: Pick<BagItem, 'recipeId' | 'categoryIds' | 'food' | 'key' | 'weight'>, weight = false): BagDef | undefined {
    const need = weight ? Math.max(0, item.weight) : 1;
    const candidates = bags
        .map((bag, index) => ({ bag, index, match: bagMatch(bag, item) }))
        .filter(c => c.match >= 0)
        .sort((a, b) => b.match - a.match || a.index - b.index);
    const room = (bag: BagDef) => (layout.bags.find(s => s.id === bag.id)?.free ?? 0) + EPS >= need;
    return (candidates.find(c => room(c.bag)) ?? candidates[0])?.bag ?? bags[0];
}

/** Plätze eines Beutels im Platzmodus: eigene Größe + ausgerüstete Items darin (die zählen nicht), ohne Größe unbegrenzt. */
export const bagSlotLimit = (bag: Pick<BagDef, 'size'>, equipped = 0): number =>
    bag.size === null ? Number.POSITIVE_INFINITY : bag.size + Math.max(0, equipped);

/**
 * Erster freier Platz in einem Beutel (unterhalb der eigenen Größe + `equipped` im Platzmodus), sonst hinter dem letzten.
 * `equipped` = ausgerüstete Items im Beutel.
 */
export function freeBagSlot(bag: Pick<BagDef, 'size'>, usedSlots: Iterable<number>, weight = false, equipped = 0): number {
    const used = new Set(usedSlots);
    const limit = !weight ? bagSlotLimit(bag, equipped) : Number.POSITIVE_INFINITY;
    for (let slot = 0; slot < limit && slot < MAX_BAG_SLOTS; slot++) if (!used.has(slot)) return slot;
    let slot = 0;
    for (const s of used) slot = Math.max(slot, s + 1);
    return slot;
}

/** Höchster Platz in einem Beutel (der Browser zeichnet alle Plätze davor). */
export const MAX_BAG_SLOTS = 1000;
