import {
    catalogOf, defaultValueOf, evaluateFormula, formulaNumber, labelText, optionKey, optionLabel, parseIcon, progressionControlledValues, scopeFromSheet, valueOptions,
    type BodySize, type CharacterData, type MovementMode, type ComputedSheet, type DerivationPart, type GameTemplate, type TemplateEmblem, type TemplateIcon, type TemplateLabel, type TemplateValue,
} from '@tavern/shared';

/** Hilfen für den Charakterbogen (Anzeige, Änderungen an CharacterData). */

export type Lang = 'de' | 'en';

export const L = (label: TemplateLabel | undefined | null, language: Lang) => labelText(label, language);

export const signed = (value: unknown) => {
    const n = Number(value);
    if (!Number.isFinite(n)) return String(value ?? '–');
    return n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '0';
};

export const display = (value: unknown) => {
    if (value === null || value === undefined || value === '') return '–';
    if (typeof value === 'boolean') return value ? '✓' : '–';
    if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(1);
    return String(value);
};

/** Bild eines Vorlagen-Symbols (Klassen-Medaillon). */
export const emblemUrl = (emblem: TemplateEmblem) => `/classes/${emblem}.webp`;

/** Option eines Auswahlwerts zum gespeicherten Wert (aus `options` oder dem Katalog gleichen Namens). */
function selectedOption(template: GameTemplate | undefined, def: TemplateValue | undefined, value: unknown) {
    if (def?.type !== 'choice' || value === null || value === undefined || value === '') return undefined;
    const options = template ? valueOptions(template, def) : (def.options ?? []);
    return options.find(o => optionKey(o) === String(value));
}

/** Symbol (jede Art, siehe `parseIcon`) der gewählten Option eines Auswahlwerts, sonst `null`. */
export function choiceIcon(template: GameTemplate | undefined, def: TemplateValue | undefined, value: unknown): TemplateIcon | null {
    const option = selectedOption(template, def, value);
    return typeof option === 'object' && parseIcon(option.icon) ? option.icon ?? null : null;
}

/** Symbol eines Charakters: erster Auswahlwert, dessen gewählte Option ein Symbol hat (z. B. die Klasse). Ausgeschaltete Kataloge zählen nicht. */
export function sheetEmblem(template: GameTemplate | undefined, data: CharacterData | undefined, language: Lang): { icon: TemplateIcon; label: string } | null {
    if (!template) return null;
    for (const def of template.values ?? []) {
        if (def.kind !== 'input' || def.type !== 'choice' || catalogOf(template, def.key)?.disabled) continue;
        const value = data?.values?.[def.key] ?? defaultValueOf(def, catalogOf(template, def.key));
        const icon = choiceIcon(template, def, value);
        if (icon) return { icon, label: valueText(def, value, language, template) };
    }
    return null;
}

/** Anzeigewert eines Werts (Auswahl → Label der Option bzw. des Katalog-Eintrags, eigener Text bleibt). */
export function valueText(def: TemplateValue | undefined, value: unknown, language: Lang, template?: GameTemplate): string {
    if (def?.type === 'choice') {
        const option = selectedOption(template, def, value);
        return option !== undefined ? optionLabel(option, language) : display(value);
    }
    return display(value);
}

/** Bonus, mit dem ein Wert würfelt (`checkBonus`, Standard: der Wert). */
export function bonusOf(template: GameTemplate, sheet: ComputedSheet, def: TemplateValue): number | null {
    const value = sheet.values[def.key]?.value;
    if (!def.checkBonus) return typeof value === 'number' ? value : null;
    try {
        return formulaNumber(evaluateFormula(def.checkBonus, scopeFromSheet(template, sheet, { value: (value ?? null) as any })));
    } catch {
        return null;
    }
}

/** Herleitung als Textzeilen (Tooltip „so setzt sich der Wert zusammen“). */
export function derivationLines(parts: DerivationPart[], t: (key: any, vars?: any) => string): { label: string; value: string }[] {
    return parts.map(part => {
        switch (part.op) {
            case 'base': return { label: part.source ? `${t('Base')}: ${part.source}` : t('Base'), value: display(part.value) };
            case 'set': return { label: `${part.source ?? ''} (${t('sets')})`, value: display(part.value) };
            case 'add': return { label: part.source ?? '', value: signed(part.value) };
            case 'min': return { label: `${part.source ?? ''} (${t('at least')})`, value: display(part.value) };
            case 'max': return { label: `${part.source ?? ''} (${t('at most')})`, value: display(part.value) };
            default: return { label: part.source ?? '', value: display(part.value) };
        }
    });
}

/** Darf der Betrachter diesen Eingabewert direkt ändern? */
export function canEditValue(template: GameTemplate, def: TemplateValue, isDm: boolean): boolean {
    if (def.kind !== 'input') return false;
    if (isDm) return true;
    if (def.editableBy === 'dm') return false;
    return !progressionControlledValues(template).has(def.key);
}

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

export const edit = {
    value: (key: string, value: unknown) => (d: CharacterData): CharacterData => ({ ...d, values: { ...d.values, [key]: value as any } }),
    entryField: (list: string, entry: string, field: string, value: unknown) => (d: CharacterData): CharacterData => {
        const lists = clone(d.lists ?? {});
        const current = (lists[list] && typeof lists[list] === 'object' && !Array.isArray(lists[list]) ? lists[list] : {}) as Record<string, any>;
        current[entry] = { ...(current[entry] ?? {}), [field]: value };
        if (value === undefined) delete current[entry][field];
        lists[list] = current;
        return { ...d, lists };
    },
    removeEntry: (list: string, entry: string) => (d: CharacterData): CharacterData => {
        const lists = clone(d.lists ?? {});
        const current = (lists[list] ?? {}) as Record<string, any>;
        delete current[entry];
        lists[list] = current;
        return { ...d, lists };
    },
    pair: (list: string, pair: string, patch: Record<string, unknown>) => (d: CharacterData): CharacterData => {
        const lists = clone(d.lists ?? {});
        const current = (lists[list] ?? {}) as Record<string, any>;
        current[pair] = { ...(current[pair] ?? {}), ...patch };
        lists[list] = current;
        return { ...d, lists };
    },
    listArray: (list: string, value: unknown[]) => (d: CharacterData): CharacterData => ({ ...d, lists: { ...d.lists, [list]: value } }),
    resource: (key: string, patch: { current?: number; temp?: number }) => (d: CharacterData): CharacterData => ({
        ...d, resources: { ...d.resources, [key]: { ...(d.resources?.[key] ?? {}), ...patch } },
    }),
    note: (key: string, value: string) => (d: CharacterData): CharacterData => ({ ...d, notes: { ...d.notes, [key]: value } }),
    size: (size: BodySize) => (d: CharacterData): CharacterData => ({ ...d, size }),
    movement: (mode: MovementMode, on: boolean) => (d: CharacterData): CharacterData => {
        const rest = (d.movement ?? []).filter(m => m !== mode);
        return { ...d, movement: on ? [...rest, mode] : rest };
    },
    /**
     * Auswahl setzen (`CharacterData.choices[id]`). Wird die Wahl an Stelle `removed` entfernt, rücken die Unterauswahlen
     * der späteren Stellen nach (`<id>#<i>>…`), die der entfernten verschwinden.
     */
    choice: (id: string, keys: string[], removed?: number) => (d: CharacterData): CharacterData => {
        const choices: Record<string, string[]> = {};
        const prefix = `${id}#`;
        for (const [key, value] of Object.entries(d.choices ?? {})) {
            if (removed === undefined || !key.startsWith(prefix)) { choices[key] = value; continue; }
            const m = /^(\d+)>(.*)$/.exec(key.slice(prefix.length));
            if (!m) continue;
            const index = Number(m[1]);
            if (index < removed) choices[key] = value;
            else if (index > removed) choices[`${prefix}${index - 1}>${m[2]}`] = value;
        }
        if (keys.length) choices[id] = keys; else delete choices[id];
        return { ...d, choices };
    },
};

export const toneClass = (tone: string | null | undefined) => ({
    great: 'text-amber-800 dark:text-amber-400',
    good: 'text-emerald-700 dark:text-emerald-400',
    bad: 'text-red-700 dark:text-red-400',
}[tone ?? ''] ?? 'text-muted-foreground');

/** Neuer Schlüssel für eigene Einträge (eindeutig, nur erlaubte Zeichen). */
export const newEntryKey = (prefix = 'custom') => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
