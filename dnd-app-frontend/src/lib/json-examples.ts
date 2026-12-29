import { labelText, type ListField, type TemplateLabel, type TemplateSpells } from '@tavern/shared';
import type { TranslationKey } from '@/context/i18n-context';

/**
 * Beispieldateien für die JSON-Importe (Hilfe „?“ an jedem Import). Jede Datei ist so, wie sie ist, importierbar;
 * Erklärungen stehen im Hilfe-Dialog, weil JSON keine Kommentare kennt.
 * `rows` = Erklärung je Feld; `text` ist ein Übersetzungsschlüssel (beide Locales), `vars` Platzhalter dafür.
 */
export interface JsonHelpRow { field: string; text: TranslationKey; vars?: Record<string, string> }

/** Item-Paket (`tavern-item-package`), Systemwerte für die D&D-Vorlage. */
export const ITEM_PACKAGE_EXAMPLE = {
    format: 'tavern-item-package',
    formatVersion: 1,
    key: 'mein-paket',
    meta: {
        name: { de: 'Mein Paket', en: 'My package' },
        description: { de: 'Drei Beispiel-Items.', en: 'Three example items.' },
        templateId: 'builtin-dnd5e',
        license: 'Eigene Inhalte.',
    },
    categories: [
        // Die Spielvorlage ordnet Kategorien Ausrüstungsplätzen zu (D&D: „Einfache Nahkampfwaffen“ → Haupt-/Nebenhand)
        { key: 'waffen', name: 'Waffen' },
        { key: 'einfache_nahkampfwaffen', name: 'Einfache Nahkampfwaffen' },
        { key: 'ruestungen', name: 'Rüstungen' },
        { key: 'mittelschwere_ruestungen', name: 'Mittelschwere Rüstungen' },
        { key: 'traenke', name: 'Tränke' },
    ],
    rarities: [
        { key: 'gewoehnlich', name: 'Gewöhnlich', color: '#9ca3af' },
        { key: 'ungewoehnlich', name: 'Ungewöhnlich', color: '#22c55e' },
    ],
    items: [
        {
            key: 'dolch',
            name: 'Dolch',
            aliases: 'Dagger',
            description: 'Einfache Nahkampfwaffe. Schaden: 1W4 Stich.',
            value: '2 GM',
            categories: ['waffen', 'einfache_nahkampfwaffen'],
            rarity: 'gewoehnlich',
            systemValues: {
                actions: [{
                    label: { de: 'Angriff', en: 'Attack' },
                    check: 'angriff',
                    bonus: 'ueb + max(mod(str), mod(ges))',
                    damage: '1d4+{max(mod(str), mod(ges))}',
                    damageType: 'Stich',
                }],
                fields: { gewicht: 0.5, eigenschaften: 'Finesse, Leicht, Wurfwaffe (Reichweite 6/18 m)' },
            },
        },
        {
            key: 'kettenhemd',
            name: 'Kettenhemd',
            aliases: 'Chain Shirt',
            description: 'Mittelschwere Rüstung. RK 13 + GES-Modifikator (max. 2).',
            value: '50 GM',
            categories: ['ruestungen', 'mittelschwere_ruestungen'],
            rarity: 'gewoehnlich',
            systemValues: {
                modifiers: [{ target: 'rk_basis', op: 'set', value: '13 + min(mod(ges), 2)' }],
                fields: { gewicht: 9.1 },
            },
        },
        {
            key: 'heiltrank',
            name: 'Heiltrank',
            aliases: 'Potion of Healing',
            description: 'Du erhältst 2W4 + 2 Trefferpunkte zurück.',
            value: '50 GM',
            categories: ['traenke'],
            rarity: 'ungewoehnlich',
            systemValues: { fields: { gewicht: 0.2 } },
        },
    ],
};

export const ITEM_PACKAGE_ROWS: JsonHelpRow[] = [
    { field: 'format, formatVersion', text: 'jsonhelp_item_format' },
    { field: 'key', text: 'jsonhelp_item_key' },
    { field: 'meta.name, meta.description', text: 'jsonhelp_label' },
    { field: 'meta.templateId', text: 'jsonhelp_item_template' },
    { field: 'meta.license', text: 'jsonhelp_item_license' },
    { field: 'categories, rarities', text: 'jsonhelp_item_lists' },
    { field: 'items[].key', text: 'jsonhelp_item_item_key' },
    { field: 'items[].name, aliases', text: 'jsonhelp_item_name' },
    { field: 'items[].description, value', text: 'jsonhelp_item_text' },
    { field: 'items[].categories, rarity', text: 'jsonhelp_item_refs' },
    { field: 'items[].systemValues', text: 'jsonhelp_item_system' },
];

/** Leere Spielvorlage (`tavern-template`), wie `templates/empty.json` im Backend. */
export const TEMPLATE_EXAMPLE = {
    format: 'tavern-template',
    formatVersion: 1,
    meta: {
        name: { de: 'Mein System', en: 'My system' },
        description: { de: 'Ausgangspunkt für ein eigenes System.', en: 'Starting point for your own system.' },
        locale: 'de',
    },
    values: [],
    functions: [],
    tables: [],
    checks: [],
    lists: [],
    resources: [],
    events: [],
    slots: [{ key: 'hand', label: { de: 'Hand', en: 'Hand' }, count: 2, categories: ['Waffen'] }],
    itemFields: [],
    ammo: null,
    progression: [],
    advancement: [],
    spells: null,
    layout: { bands: [{ split: '1-1-1', columns: [[{ block: 'text', source: 'notes', title: { de: 'Notizen', en: 'Notes' } }], [], []] }] },
};

export const TEMPLATE_ROWS: JsonHelpRow[] = [
    { field: 'format, formatVersion', text: 'jsonhelp_template_format' },
    { field: 'meta.name, meta.description', text: 'jsonhelp_label' },
    { field: 'meta.locale', text: 'jsonhelp_template_locale' },
    { field: 'values, functions, tables', text: 'jsonhelp_template_values' },
    { field: 'checks, lists, resources', text: 'jsonhelp_template_checks' },
    { field: 'slots, itemFields, ammo', text: 'jsonhelp_template_slots' },
    { field: 'progression, advancement', text: 'jsonhelp_template_progress' },
    { field: 'spells', text: 'jsonhelp_template_spells' },
    { field: 'layout', text: 'jsonhelp_template_layout' },
];

/** Beispielwert eines Zauberfelds nach seinem Typ. */
function sampleValue(field: ListField, lang: string): unknown {
    switch (field.type) {
        case 'number': return field.min ?? 1;
        case 'flag': return false;
        case 'dice': return '1d10';
        case 'longText': return lang === 'de' ? 'Beschreibung des Zaubers.' : 'Description of the spell.';
        case 'choice': {
            const first = field.options?.[0];
            return typeof first === 'object' && first ? first.key : first ?? '';
        }
        default: return '';
    }
}

/** Zauberdatei (`tavern-spells`) mit den Feldern der Vorlage; ohne Felder nur Schlüssel und Name. */
export function spellFileExample(spells: TemplateSpells | null | undefined, lang: string) {
    const fields = spells?.fields ?? [];
    const spell = (key: string, de: string, en: string) => ({
        key, label: { de, en },
        ...Object.fromEntries(fields.map(f => [f.key, sampleValue(f, lang)])),
    });
    return {
        format: 'tavern-spells',
        formatVersion: 1,
        name: lang === 'de' ? 'Meine Zauber' : 'My spells',
        spells: [spell('funkenschlag', 'Funkenschlag', 'Spark Strike'), spell('nebelschritt', 'Nebelschritt', 'Mist Step')],
    };
}

const typeName: Record<string, TranslationKey> = {
    number: 'jsonhelp_type_number', text: 'jsonhelp_type_text', longText: 'jsonhelp_type_text', flag: 'jsonhelp_type_flag',
    dice: 'jsonhelp_type_dice', choice: 'jsonhelp_type_choice', valueRef: 'jsonhelp_type_text', spellRef: 'jsonhelp_type_text',
};

/** Erklärung je Feld der Zauberdatei, Felder aus der Vorlage mit Namen, Typ und erlaubten Werten. */
export function spellFileRows(spells: TemplateSpells | null | undefined, lang: string): JsonHelpRow[] {
    const options = (f: ListField) => (f.options ?? []).map(o => typeof o === 'object' && o ? o.key : String(o)).join(', ');
    return [
        { field: 'format, formatVersion, name', text: 'jsonhelp_spell_format' },
        { field: 'spells[].key', text: 'jsonhelp_spell_key' },
        { field: 'spells[].label', text: 'jsonhelp_label' },
        ...(spells?.fields ?? []).map((f): JsonHelpRow => ({
            field: `spells[].${f.key}`,
            text: f.type === 'choice' && f.options?.length ? 'jsonhelp_spell_field_options' : 'jsonhelp_spell_field',
            vars: { name: labelText(f.label as TemplateLabel, lang) || f.key, type: typeName[f.type] ?? 'jsonhelp_type_text', options: options(f) },
        })),
    ];
}
