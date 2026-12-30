'use client';

import { useMemo, useRef, useState, type ReactNode } from 'react';
import {
    ADVANCEMENT_STEP_TYPES, BLOCK_SIZES, BLOCK_TYPES, BLOCK_VARIANTS, blockVariant, labelText, LAYOUT_SPLITS, layoutBands, splitColumnCount, LIST_FIELD_TYPES, LIST_TYPES, PROGRESSION_MODES, validateTemplate, VALUE_TYPES,
    type AdvancementStep, type GameTemplate, type LayoutBand, type LayoutBlock, type LayoutSplit, type ListEntry, type ListField, type ProgressionTrack, type TemplateCheck,
    type TemplateList, type TemplateResource, type TemplateValue,
} from '@tavern/shared';
import { AlertTriangle, ArrowDown, ArrowUp, BookOpen, FileUp, GripVertical, Plus, Trash2, Wand2, X } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { SpellBrowser, type SpellDraftSave } from '@/components/character/spell-library';
import type { SpellRecord } from '@/lib/data-service';
import {
    DndContext, DragOverlay, KeyboardSensor, MouseSensor, pointerWithin, rectIntersection, TouchSensor, useDraggable, useDroppable, useSensor, useSensors,
    type CollisionDetection, type DragEndEvent, type DragMoveEvent, type DragStartEvent,
} from '@dnd-kit/core';
import { useI18n } from '@/context/i18n-context';
import { JsonHelpButton } from '@/components/json-help';
import { spellFileExample, spellFileRows } from '@/lib/json-examples';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { RowsEditor, setLabel, type Column } from './rows-editor';
import { IconField } from './template-icon';

export interface StepProps {
    template: GameTemplate;
    onChange: (next: GameTemplate) => void;
    readOnly: boolean;
}

type T = (key: any, vars?: any) => string;

const opts = (values: readonly string[], t: T, prefix: string) => values.map(v => ({ value: v, label: t(`${prefix}${v}` as any) }));
const keyed = (items: { key: string; label?: any }[] | undefined, language: string) => (items ?? []).map(i => ({ value: i.key, label: `${labelText(i.label, language) || i.key} (${i.key})` }));

export function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-2">
            <div>
                <h3 className="font-semibold">{title}</h3>
                {description && <p className="text-sm text-muted-foreground">{description}</p>}
            </div>
            {children}
        </section>
    );
}

/** Neuen Schlüssel erzeugen, der noch frei ist. */
const freshKey = (base: string, taken: string[]) => {
    let i = 1;
    while (taken.includes(`${base}${i}`)) i++;
    return `${base}${i}`;
};
const allKeys = (template: GameTemplate) => [
    ...(template.values ?? []), ...(template.lists ?? []), ...(template.resources ?? []), ...(template.tables ?? []),
].map(x => x.key);

// ============================================================================= 1 · Grunddaten

export function MetaStep({ template, onChange, readOnly }: StepProps) {
    const { t, language } = useI18n();
    const meta = template.meta;
    const set = (patch: Partial<GameTemplate['meta']>) => onChange({ ...template, meta: { ...meta, ...patch } });
    return (
        <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5"><Label htmlFor="meta-name">{t('Name')}</Label>
                <Input id="meta-name" value={labelText(meta.name, language)} readOnly={readOnly} onChange={e => set({ name: setLabel(meta.name, e.target.value, language) })} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="meta-system">{t('System')}</Label>
                <Input id="meta-system" value={meta.system ?? ''} readOnly={readOnly} placeholder="z. B. D&D 5e" onChange={e => set({ system: e.target.value || undefined })} /></div>
            <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="meta-description">{t('Description')}</Label>
                <Textarea id="meta-description" rows={3} value={labelText(meta.description, language)} readOnly={readOnly} onChange={e => set({ description: setLabel(meta.description, e.target.value, language) })} /></div>
            <div className="flex flex-col gap-1.5 sm:col-span-2"><Label htmlFor="meta-license">{t('License note')}</Label>
                <Textarea id="meta-license" rows={2} value={meta.license ?? ''} readOnly={readOnly} onChange={e => set({ license: e.target.value || undefined })} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="meta-locale">{t('Language of the labels')}</Label>
                <Select value={meta.locale ?? 'de'} onValueChange={locale => set({ locale })} disabled={readOnly}>
                    <SelectTrigger id="meta-locale"><SelectValue /></SelectTrigger>
                    <SelectContent><SelectItem value="de">Deutsch</SelectItem><SelectItem value="en">English</SelectItem></SelectContent>
                </Select></div>
        </div>
    );
}

// ============================================================================= 2 · Grundwerte

export function InputValuesStep({ template, onChange, readOnly }: StepProps) {
    const { t, language } = useI18n();
    const inputs = (template.values ?? []).filter(v => v.kind === 'input');
    const derived = (template.values ?? []).filter(v => v.kind !== 'input');
    const columns: Column<TemplateValue>[] = [
        { key: 'key', label: t('Key'), type: 'text' },
        { key: 'label', label: t('Label'), type: 'label', span: 2 },
        { key: 'short', label: t('Short'), type: 'text' },
        { key: 'type', label: t('Type'), type: 'select', options: opts(VALUE_TYPES, t, 'valueType_') },
        { key: 'group', label: t('Group'), type: 'text' },
        { key: 'min', label: t('Minimum'), type: 'number', show: r => (r.type ?? 'number') === 'number' },
        { key: 'max', label: t('Maximum'), type: 'number', show: r => (r.type ?? 'number') === 'number' },
        { key: 'default', label: t('Default'), type: 'text' },
        { key: 'options', label: t('Options'), type: 'options', span: 2, show: r => r.type === 'choice' },
        { key: 'editableBy', label: t('Editable by'), type: 'select', options: [{ value: 'player', label: t('Player') }, { value: 'dm', label: 'DM' }] },
        { key: 'check', label: t('Check (click rolls)'), type: 'select', options: keyed(template.checks, language) },
        { key: 'checkBonus', label: t('Bonus for the check (formula, value = this value)'), type: 'formula', span: 2, show: r => !!r.check },
    ];
    return (
        <Section title={t('Base values')} description={t('Values the player enters (attributes, level, class …). Keys are fixed after publishing.')}>
            <RowsEditor rows={inputs} columns={columns} readOnly={readOnly} testId="input-values"
                onChange={rows => onChange({ ...template, values: [...rows.map(normalizeDefault), ...derived] })}
                newRow={() => ({ key: freshKey('wert', allKeys(template)), label: t('New value'), kind: 'input' as const, type: 'number' as const })} />
        </Section>
    );
}

/** Standardwert passend zum Typ (Eingabe kommt als Text). */
function normalizeDefault(value: TemplateValue): TemplateValue {
    if (value.default === undefined || value.default === null) return value;
    const type = value.type ?? 'number';
    if (type === 'number') return { ...value, default: Number(value.default) || 0 };
    if (type === 'flag') return { ...value, default: value.default === true || value.default === 'true' };
    return { ...value, default: String(value.default) };
}

// ============================================================================= 3 · Abgeleitete Werte

export function DerivedStep({ template, onChange, readOnly }: StepProps) {
    const { t, language } = useI18n();
    const inputs = (template.values ?? []).filter(v => v.kind === 'input');
    const derived = (template.values ?? []).filter(v => v.kind !== 'input');
    return (
        <div className="flex flex-col gap-6">
            <Section title={t('Derived values')} description={t('The app calculates these. Equipment can change any of them (modifiers).')}>
                <RowsEditor rows={derived} readOnly={readOnly} testId="derived-values"
                    columns={[
                        { key: 'key', label: t('Key'), type: 'text' },
                        { key: 'label', label: t('Label'), type: 'label', span: 2 },
                        { key: 'short', label: t('Short'), type: 'text' },
                        { key: 'formula', label: t('Formula'), type: 'formula', span: 3, placeholder: '10 + mod(ges)' },
                        { key: 'check', label: t('Check (click rolls)'), type: 'select', options: keyed(template.checks, language) },
                        { key: 'group', label: t('Group'), type: 'text' },
                        { key: 'hidden', label: t('Helper value (not on the sheet)'), type: 'bool' },
                    ]}
                    onChange={rows => onChange({ ...template, values: [...inputs, ...rows.map(r => ({ ...r, kind: 'derived' as const }))] })}
                    newRow={() => ({ key: freshKey('abgeleitet', allKeys(template)), label: t('New value'), kind: 'derived' as const, formula: '0' })} />
            </Section>
            <Section title={t('Own functions')} description={t('Reusable formulas with parameters, e.g. mod(x) = floor((x - 10) / 2).')}>
                <RowsEditor rows={template.functions ?? []} readOnly={readOnly}
                    columns={[
                        { key: 'key', label: t('Name'), type: 'text' },
                        { key: 'params', label: t('Parameters'), type: 'csv' },
                        { key: 'formula', label: t('Formula'), type: 'formula', span: 3 },
                    ]}
                    onChange={functions => onChange({ ...template, functions })}
                    newRow={() => ({ key: freshKey('f', (template.functions ?? []).map(f => f.key)), params: ['x'], formula: 'x' })} />
            </Section>
            <Section title={t('Tables')} description={t('Key → value, also ranges ("1-4") and thresholds. Use with lookup(table, key).')}>
                <RowsEditor rows={template.tables ?? []} readOnly={readOnly}
                    columns={[
                        { key: 'key', label: t('Key'), type: 'text' },
                        { key: 'label', label: t('Label'), type: 'label', span: 2 },
                        { key: 'rows', label: t('Rows (key = value)'), type: 'map' },
                    ]}
                    onChange={tables => onChange({ ...template, tables })}
                    newRow={() => ({ key: freshKey('tabelle', allKeys(template)), rows: { '1': 0 } })} />
            </Section>
            <FormulaHelp />
        </div>
    );
}

function FormulaHelp() {
    const { t } = useI18n();
    return (
        <details className="rounded-md border p-3 text-sm">
            <summary className="cursor-pointer font-medium">{t('Formula reference')}</summary>
            <ul className="mt-2 list-disc ml-5 text-muted-foreground space-y-0.5">
                <li><code>+ - * / %</code>, <code>== != &lt; &lt;= &gt; &gt;=</code>, <code>and or not</code>, <code>x in [4, 8]</code></li>
                <li><code>floor ceil round abs min max clamp(x, lo, hi) if(cond, a, b) concat(…)</code></li>
                <li><code>lookup(tabelle, schluessel)</code>, <code>has(liste, "wert")</code>, <code>count(liste)</code></li>
                <li>{t('Names: value keys, list entries as list.entry, resources as res.max / res.current.')}</li>
            </ul>
        </details>
    );
}

// ============================================================================= 4 · Proben & Würfe

export function ChecksStep({ template, onChange, readOnly }: StepProps) {
    const { t } = useI18n();
    const columns: Column<TemplateCheck>[] = [
        { key: 'key', label: t('Key'), type: 'text' },
        { key: 'label', label: t('Label'), type: 'label', span: 2 },
        { key: 'dice', label: t('Dice'), type: 'text', placeholder: '1d20' },
        { key: 'total', label: t('Total (formula)'), type: 'formula', placeholder: 'roll + bonus' },
        { key: 'target', label: t('Ask for target number'), type: 'bool' },
        { key: 'outcomes', label: t('Outcomes (JSON, checked in order)'), type: 'json', placeholder: '[{"if": "total >= target", "label": "Erfolg", "tone": "good"}]' },
        { key: 'variants', label: t('Variants (JSON)'), type: 'json', placeholder: '[{"key": "vorteil", "label": "Vorteil", "dice": "2d20kh1"}]' },
    ];
    return (
        <Section title={t('Checks & rolls')} description={t('How a check is rolled. Variables in formulas: roll, natural, dice, successes, value, bonus, target, total. Dice: 1d20, 2d20kh1, 6d6cs>=5, {value}d6.')}>
            <RowsEditor rows={template.checks ?? []} columns={columns} readOnly={readOnly} testId="checks"
                onChange={checks => onChange({ ...template, checks })}
                newRow={() => ({ key: freshKey('probe', (template.checks ?? []).map(c => c.key)), label: t('New check'), dice: '1d20', total: 'roll + bonus' })} />
        </Section>
    );
}

// ============================================================================= 5 · Listen (inkl. Zauber)

const fieldColumns = (t: T): Column<ListField>[] => [
    { key: 'key', label: t('Key'), type: 'text' },
    { key: 'label', label: t('Label'), type: 'label' },
    { key: 'type', label: t('Type'), type: 'select', options: opts(LIST_FIELD_TYPES, t, 'fieldType_') },
    { key: 'min', label: t('Minimum'), type: 'number', show: r => r.type === 'number' },
    { key: 'max', label: t('Maximum'), type: 'number', show: r => r.type === 'number' },
    { key: 'options', label: t('Options'), type: 'options', span: 2, show: r => r.type === 'choice' },
    { key: 'fixed', label: t('Fixed by the template'), type: 'bool' },
    { key: 'display', label: t('Display'), type: 'select', options: [{ value: 'dots', label: '●○' }], show: r => r.type === 'choice' },
];

export function ListsStep({ template, onChange, readOnly }: StepProps) {
    const { t, language } = useI18n();
    const lists = template.lists ?? [];
    const [selected, setSelected] = useState(0);
    const current = lists[selected];
    const setList = (patch: Partial<TemplateList>) => onChange({ ...template, lists: lists.map((l, i) => (i === selected ? { ...l, ...patch } : l)) });
    const addList = () => {
        const next = [...lists, { key: freshKey('liste', allKeys(template)), label: t('New list'), type: 'entries' as const, fields: [{ key: 'wert', type: 'number' as const }], entries: [] }];
        onChange({ ...template, lists: next });
        setSelected(next.length - 1);
    };

    const entryColumns = (list: TemplateList): Column<ListEntry>[] => {
        if (list.type === 'pairs') return [
            { key: 'key', label: t('Key'), type: 'text' },
            { key: 'left', label: t('Left'), type: 'label' },
            { key: 'right', label: t('Right'), type: 'label' },
            { key: 'default', label: t('Default (left)'), type: 'number' },
        ];
        const base: Column<ListEntry>[] = [{ key: 'key', label: t('Key'), type: 'text' }, { key: 'label', label: t('Label'), type: 'label', span: 2 }];
        if (list.type === 'chips') return [...base, { key: 'modifiers', label: t('Modifiers while set (JSON)'), type: 'json' }];
        return [...base, ...(list.fields ?? []).filter(f => f.type !== 'spellRef').map(f => ({
            key: f.key, label: labelText(f.label, language) || f.key,
            type: (f.type === 'number' ? 'number' : f.type === 'flag' ? 'bool' : f.type === 'valueRef' ? 'select' : 'text') as Column<ListEntry>['type'],
            options: f.type === 'valueRef' ? keyed(template.values, language) : undefined,
        }))];
    };

    return (
        <div className="flex flex-col gap-6">
            <Section title={t('Lists')} description={t('Skills, traits as opposing pairs, passions, tables (horses, retinue), chips (conditions, languages).')}>
                <div className="flex flex-wrap gap-2">
                    {lists.map((l, i) => (
                        <Button key={l.key + i} size="sm" variant={i === selected ? 'default' : 'outline'} onClick={() => setSelected(i)}>{labelText(l.label, language) || l.key}</Button>
                    ))}
                    {!readOnly && <Button size="sm" variant="outline" onClick={addList} data-testid="list-add"><Plus className="mr-1 h-4 w-4" />{t('New list')}</Button>}
                </div>
                {current && (
                    <div className="rounded-md border p-3 flex flex-col gap-4" data-testid="list-editor">
                        <div className="grid gap-2 grid-cols-2 md:grid-cols-4">
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Key')}<Input className="h-8" value={current.key} readOnly={readOnly} onChange={e => setList({ key: e.target.value })} /></label>
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Label')}<Input className="h-8" value={labelText(current.label, language)} readOnly={readOnly} onChange={e => setList({ label: setLabel(current.label, e.target.value, language) })} /></label>
                            <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Type')}
                                <Select value={current.type} onValueChange={type => setList({ type: type as TemplateList['type'] })} disabled={readOnly}>
                                    <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                                    <SelectContent>{LIST_TYPES.map(lt => <SelectItem key={lt} value={lt}>{t(`listType_${lt}` as any)}</SelectItem>)}</SelectContent>
                                </Select>
                            </label>
                            {current.type !== 'table' && current.type !== 'chips' && (
                                <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Check (click rolls)')}
                                    <Select value={current.check ?? '__none__'} onValueChange={check => setList({ check: check === '__none__' ? undefined : check })} disabled={readOnly}>
                                        <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                                        <SelectContent><SelectItem value="__none__">–</SelectItem>{keyed(template.checks, language).map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                                    </Select>
                                </label>
                            )}
                            {current.type === 'pairs' && <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Sum per pair')}<Input className="h-8" type="number" value={current.sum ?? 20} readOnly={readOnly} onChange={e => setList({ sum: Number(e.target.value) || 20 })} /></label>}
                            {current.type === 'entries' && <label className="flex flex-col gap-1 text-xs text-muted-foreground col-span-2">{t('Value per entry (formula)')}<Input className="h-8 font-mono" value={current.entryFormula ?? ''} readOnly={readOnly} placeholder="mod(attr) + ueb * uebung" onChange={e => setList({ entryFormula: e.target.value || undefined })} /></label>}
                            {(current.type === 'entries' || current.type === 'pairs') && <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Highlight from')}<Input className="h-8" type="number" value={current.highlightFrom ?? ''} readOnly={readOnly} onChange={e => setList({ highlightFrom: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>}
                            <label className="flex items-center gap-2 text-sm"><Switch checked={!!current.checkmarks} disabled={readOnly || current.type === 'table' || current.type === 'chips'} onCheckedChange={checkmarks => setList({ checkmarks: checkmarks || undefined })} />{t('Experience checks')}</label>
                            <label className="flex items-center gap-2 text-sm"><Switch checked={!!current.allowCustom} disabled={readOnly || current.type === 'pairs' || current.type === 'table'} onCheckedChange={allowCustom => setList({ allowCustom: allowCustom || undefined })} />{t('Own entries allowed')}</label>
                            <label className="flex items-center gap-2 text-sm"><Switch checked={current.editableBy === 'dm'} disabled={readOnly} onCheckedChange={dm => setList({ editableBy: dm ? 'dm' : undefined })} />{t('Only the DM edits')}</label>
                            {current.type === 'entries' && (current.fields ?? []).some(f => f.type === 'spellRef') && (
                                <div className="col-span-full grid gap-2 sm:grid-cols-2" data-testid="builder-spell-access">
                                    <p className="text-xs text-muted-foreground sm:col-span-2">{t('Spell access: only offer spells whose field contains an entry of the access list (filled by class, subclass or feat modifiers with "append", e.g. "wizard", "wizard:1" up to level 1, "#fireball"). Empty = all spells.')}</p>
                                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Spell field (lists)')}
                                        <Select value={current.spellAccess?.field ?? '__none__'} disabled={readOnly}
                                            onValueChange={field => setList({ spellAccess: field === '__none__' ? undefined : { field, list: current.spellAccess?.list ?? '' } })}>
                                            <SelectTrigger className="h-8" data-testid="spell-access-field"><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value="__none__">{t('All spells')}</SelectItem>
                                                {(template.spells?.fields ?? []).filter(f => f.type === 'text' || f.type === 'longText' || f.type === 'choice').map(f => <SelectItem key={f.key} value={f.key}>{labelText(f.label, language) || f.key}</SelectItem>)}
                                            </SelectContent>
                                        </Select>
                                    </label>
                                    {current.spellAccess && (
                                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Access list (chips)')}
                                            <Select value={current.spellAccess.list || '__none__'} disabled={readOnly}
                                                onValueChange={list => setList({ spellAccess: { field: current.spellAccess!.field, list: list === '__none__' ? '' : list } })}>
                                                <SelectTrigger className="h-8" data-testid="spell-access-list"><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="__none__">–</SelectItem>
                                                    {lists.filter(l => l.type === 'chips').map(l => <SelectItem key={l.key} value={l.key}>{labelText(l.label, language) || l.key}</SelectItem>)}
                                                </SelectContent>
                                            </Select>
                                        </label>
                                    )}
                                </div>
                            )}
                        </div>
                        {current.type === 'entries' && (
                            <Section title={t('Fields per entry')} description={t('Field type "valueRef" points to a value (e.g. the attribute of a skill), "spellRef" to the spell list.')}>
                                <RowsEditor rows={current.fields ?? []} columns={fieldColumns(t)} readOnly={readOnly} onChange={fields => setList({ fields })}
                                    newRow={() => ({ key: freshKey('feld', (current.fields ?? []).map(f => f.key)), type: 'number' as const })} />
                            </Section>
                        )}
                        {current.type === 'table' && (
                            <Section title={t('Columns')}>
                                <RowsEditor rows={current.columns ?? []} columns={fieldColumns(t)} readOnly={readOnly} onChange={columns => setList({ columns })}
                                    newRow={() => ({ key: freshKey('spalte', (current.columns ?? []).map(f => f.key)), type: 'text' as const })} />
                            </Section>
                        )}
                        {current.type !== 'table' && (
                            <Section title={t('Entries')}>
                                <RowsEditor rows={current.entries ?? []} columns={entryColumns(current)} readOnly={readOnly} onChange={entries => setList({ entries })}
                                    newRow={() => (current.type === 'pairs' ? { key: freshKey('paar', (current.entries ?? []).map(e => e.key)), left: '', right: '', default: Math.floor((current.sum ?? 20) / 2) } : { key: freshKey('eintrag', (current.entries ?? []).map(e => e.key)), label: '' })} />
                            </Section>
                        )}
                        {!readOnly && (
                            <Button variant="ghost" size="sm" className="self-start text-destructive" onClick={() => { onChange({ ...template, lists: lists.filter((_, i) => i !== selected) }); setSelected(0); }}>
                                <Trash2 className="mr-1 h-4 w-4" />{t('Delete list')}
                            </Button>
                        )}
                    </div>
                )}
            </Section>
            <SpellsSection template={template} onChange={onChange} readOnly={readOnly} />
        </div>
    );
}

function SpellsSection({ template, onChange, readOnly }: StepProps) {
    const { t, language } = useI18n();
    const file = useRef<HTMLInputElement>(null);
    const [error, setError] = useState<string | null>(null);
    const [browsing, setBrowsing] = useState(false);
    const spells = template.spells;
    const enable = (on: boolean) => onChange({ ...template, spells: on ? { fields: [{ key: 'grad', label: { de: 'Grad', en: 'Level' }, type: 'number', min: 0, max: 9 }, { key: 'beschreibung', label: { de: 'Beschreibung', en: 'Description' }, type: 'longText' }], entries: [] } : null });
    const importEntries = async (f: File) => {
        try {
            const parsed = JSON.parse(await f.text());
            // Liste, Zauberdatei (`tavern-spells`: `spells` als Liste) oder Vorlage/Block (`spells.entries` bzw. `entries`)
            const entries = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.spells) ? parsed.spells : parsed?.entries ?? parsed?.spells?.entries;
            if (!Array.isArray(entries)) throw new Error('no entries');
            onChange({ ...template, spells: { ...(spells ?? { fields: [] }), entries } });
            setError(null);
        } catch {
            setError(t('The file must contain a JSON list of spells (key, label, fields).'));
        }
    };
    return (
        <Section title={t('Spells')} description={t('Separate table: the entries of this block are imported into the campaign when it uses the template. The game master adds own spells in the campaign, with "Spells" on the character sheet.')}>
            <label className="flex items-center gap-2 text-sm"><Switch checked={!!spells} disabled={readOnly} onCheckedChange={enable} />{t('Template has a spell list')}</label>
            {spells && (
                <>
                    <p className="text-sm text-muted-foreground">{t('Fields of a spell')}</p>
                    <RowsEditor rows={spells.fields ?? []} columns={fieldColumns(t)} readOnly={readOnly} onChange={fields => onChange({ ...template, spells: { ...spells, fields } })}
                        newRow={() => ({ key: freshKey('feld', (spells.fields ?? []).map(f => f.key)), type: 'text' as const })} />
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm">{t('{{count}} spells', { count: String(spells.entries.length) })}</span>
                        <Button size="sm" variant="outline" onClick={() => setBrowsing(true)} data-testid="builder-spells-open"><BookOpen className="mr-1 h-4 w-4" />{readOnly ? t('Show spells') : t('Show and edit spells')}</Button>
                        {!readOnly && (
                            <>
                                <input ref={file} type="file" accept=".json,application/json" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void importEntries(f); e.target.value = ''; }} />
                                <Button size="sm" variant="outline" onClick={() => file.current?.click()}><FileUp className="mr-1 h-4 w-4" />{t('Import spells (JSON)')}</Button>
                                <JsonHelpButton
                                    title={t('Spell file')}
                                    intro={t('jsonhelp_spell_intro_builder')}
                                    rows={spellFileRows(spells, language)}
                                    example={spellFileExample(spells, language)}
                                    fileName="beispiel-zauber.json"
                                    testId="builder-spells-help"
                                />
                            </>
                        )}
                    </div>
                    {error && <p className="text-sm text-destructive">{error}</p>}
                    <BuilderSpellsDialog open={browsing} onOpenChange={setBrowsing} template={template} onChange={onChange} readOnly={readOnly} />
                </>
            )}
        </Section>
    );
}

/** Schlüssel aus einem Namen (Kleinbuchstaben, Umlaute ausgeschrieben). */
const spellKeyOf = (name: string) => name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'zauber';

/** Alle Zauber der Vorlage ansehen und (im Entwurf) ändern, anlegen, löschen; gespeichert wird mit der Vorlage. */
function BuilderSpellsDialog({ open, onOpenChange, template, onChange, readOnly }: StepProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
    const { t, language } = useI18n();
    const spells = template.spells;
    const records = useMemo<SpellRecord[]>(() => (spells?.entries ?? []).map(({ key, label, ...rest }) => ({
        key, label: labelText(label, language) || key, source: 'template' as const, removedFromTemplate: false, data: { ...rest, label },
    })), [spells, language]);
    if (!spells) return null;
    const setEntries = (entries: typeof spells.entries) => onChange({ ...template, spells: { ...spells, entries } });
    const save = async (draft: SpellDraftSave) => {
        const { label: _drop, incomplete: _incomplete, ...data } = draft.data;
        const base = spellKeyOf(draft.label.de || draft.label.en);
        const taken = spells.entries.map(e => e.key);
        const key = draft.key ?? (taken.includes(base) ? freshKey(`${base}_`, taken) : base);
        const entry = { ...data, key, label: draft.label };
        setEntries(draft.key ? spells.entries.map(e => (e.key === draft.key ? entry : e)) : [...spells.entries, entry]);
        return key;
    };
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex h-[90vh] flex-col sm:max-w-3xl" data-testid="builder-spells">
                <DialogHeader>
                    <DialogTitle>{t('Spells')}</DialogTitle>
                    <DialogDescription>{readOnly ? t('{{count}} spells', { count: String(spells.entries.length) }) : t('Changes become part of the draft and apply after publishing.')}</DialogDescription>
                </DialogHeader>
                <SpellBrowser template={template} spells={records}
                    onSave={readOnly ? undefined : save}
                    onDelete={readOnly ? undefined : async key => setEntries(spells.entries.filter(e => e.key !== key))}
                    deleteText={name => t('"{{name}}" is removed from the template. Campaigns notice it only after updating the template.', { name })} />
            </DialogContent>
        </Dialog>
    );
}

// ============================================================================= 6 · Ressourcen

export function ResourcesStep({ template, onChange, readOnly }: StepProps) {
    const { t } = useI18n();
    const columns: Column<TemplateResource>[] = [
        { key: 'key', label: t('Key'), type: 'text' },
        { key: 'label', label: t('Label'), type: 'label', span: 2 },
        { key: 'type', label: t('Type'), type: 'select', options: [{ value: 'bar', label: t('Bar') }, { value: 'counter', label: t('Counter') }, { value: 'pool', label: t('Dice pool') }] },
        { key: 'max', label: t('Maximum (formula)'), type: 'formula', span: 2 },
        { key: 'temp', label: t('Temporary points'), type: 'bool', show: r => r.type === 'bar' },
        { key: 'dice', label: t('Dice'), type: 'text', show: r => r.type === 'pool' },
        { key: 'on', label: t('On event (event = formula with current/max)'), type: 'map', placeholder: 'lange_rast = max' },
        { key: 'markers', label: t('Markers (JSON)'), type: 'json', show: r => r.type === 'bar', placeholder: '[{"at": "0", "label": "Bewusstlos"}]' },
    ];
    return (
        <div className="flex flex-col gap-6">
            <Section title={t('Events')} description={t('Buttons on the sheet like "Short rest". What they do is set per resource.')}>
                <RowsEditor rows={template.events ?? []} readOnly={readOnly}
                    columns={[{ key: 'key', label: t('Key'), type: 'text' }, { key: 'label', label: t('Label'), type: 'label', span: 2 }]}
                    onChange={events => onChange({ ...template, events })}
                    newRow={() => ({ key: freshKey('ereignis', (template.events ?? []).map(e => e.key)), label: t('New event') })} />
            </Section>
            <Section title={t('Resources')} description={t('Hit points, spell slots, hit dice … with maximum and rules for events.')}>
                <RowsEditor rows={template.resources ?? []} columns={columns} readOnly={readOnly} testId="resources"
                    onChange={resources => onChange({ ...template, resources })}
                    newRow={() => ({ key: freshKey('ressource', allKeys(template)), label: t('New resource'), type: 'counter' as const, max: '1' })} />
            </Section>
        </div>
    );
}

// ============================================================================= 7 · Ausrüstungsplätze

export function SlotsStep({ template, onChange, readOnly }: StepProps) {
    const { t } = useI18n();
    return (
        <div className="flex flex-col gap-6">
            <Section title={t('Equipment slots')} description={t('Which slots exist and which grimoire categories may go there (category names, e.g. "Rings"). Campaigns can change this per slot.')}>
                <RowsEditor rows={template.slots ?? []} readOnly={readOnly} testId="slots"
                    columns={[{ key: 'key', label: t('Key'), type: 'text' }, { key: 'label', label: t('Label'), type: 'label', span: 2 }, { key: 'count', label: t('Count'), type: 'number' },
                        { key: 'categories', label: t('Categories (names)'), type: 'csv', span: 3 }]}
                    onChange={slots => onChange({ ...template, slots })}
                    newRow={() => ({ key: freshKey('platz', (template.slots ?? []).map(s => s.key)), label: t('New slot') })} />
            </Section>
            <Section title={t('Additional item fields')} description={t('Extra fields in the grimoire editor for this template (weight, properties …).')}>
                <RowsEditor rows={template.itemFields ?? []} columns={fieldColumns(t)} readOnly={readOnly} onChange={itemFields => onChange({ ...template, itemFields })}
                    newRow={() => ({ key: freshKey('feld', (template.itemFields ?? []).map(f => f.key)), type: 'text' as const })} />
            </Section>
            <InventoryRuleSection template={template} onChange={onChange} readOnly={readOnly} />
        </div>
    );
}

/** Inventar-Regel der Vorlage: Plätze (Kampagneneinstellungen) oder Gewicht (Item-Feld vom Typ Zahl). */
function InventoryRuleSection({ template, onChange, readOnly }: StepProps) {
    const { t } = useI18n();
    const rule = template.inventory ?? { mode: 'slots' as const };
    const numberFields = (template.itemFields ?? []).filter(f => f.type === 'number');
    const set = (patch: Partial<NonNullable<GameTemplate['inventory']>>) => {
        const next = { ...rule, ...patch };
        onChange({ ...template, inventory: next.mode === 'slots' ? null : next });
    };
    return (
        <Section title={t('Weight or slots')} description={t('How inventories are limited in campaigns with this template. Weight needs a number item field (e.g. weight in kg); the campaign sets the carrying capacity.')}>
            <div className="grid gap-3 sm:grid-cols-3" data-testid="builder-inventory-rule">
                <div className="flex flex-col gap-1.5">
                    <Label>{t('Inventory')}</Label>
                    <Select value={rule.mode} disabled={readOnly}
                        onValueChange={mode => set(mode === 'weight' ? { mode: 'weight', weightField: rule.weightField ?? numberFields[0]?.key, unit: rule.unit ?? 'kg' } : { mode: 'slots' })}>
                        <SelectTrigger aria-label={t('Inventory')} data-testid="builder-inventory-mode"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="slots">{t('Slots (campaign settings)')}</SelectItem>
                            <SelectItem value="weight">{t('Weight')}</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
                {rule.mode === 'weight' && (
                    <>
                        <div className="flex flex-col gap-1.5">
                            <Label>{t('Weight field')}</Label>
                            <Select value={rule.weightField ?? ''} disabled={readOnly} onValueChange={weightField => set({ weightField })}>
                                <SelectTrigger aria-label={t('Weight field')}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    {numberFields.map(f => <SelectItem key={f.key} value={f.key}>{typeof f.label === 'string' ? f.label : (f.label?.de ?? f.key)}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="flex flex-col gap-1.5">
                            <Label htmlFor="inventory-unit">{t('Unit')}</Label>
                            <Input id="inventory-unit" value={rule.unit ?? 'kg'} disabled={readOnly} maxLength={20} onChange={e => set({ unit: e.target.value })} />
                        </div>
                    </>
                )}
            </div>
        </Section>
    );
}

// ============================================================================= 8 · Munition

export function AmmoStep({ template, onChange, readOnly }: StepProps) {
    const { t, language } = useI18n();
    const ammo = template.ammo;
    return (
        <Section title={t('Ammunition')} description={t('Name and default number of ammunition slots. Allowed grimoire categories stay a campaign setting (inventory).')}>
            <label className="flex items-center gap-2 text-sm"><Switch checked={!!ammo} disabled={readOnly} onCheckedChange={on => onChange({ ...template, ammo: on ? { label: t('Quiver'), defaultSlots: 1 } : null })} />{t('Template uses ammunition')}</label>
            {ammo && (
                <div className="grid gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1.5"><Label htmlFor="ammo-label">{t('Name')}</Label><Input id="ammo-label" value={labelText(ammo.label, language)} readOnly={readOnly} onChange={e => onChange({ ...template, ammo: { ...ammo, label: setLabel(ammo.label, e.target.value, language) } })} /></div>
                    <div className="flex flex-col gap-1.5"><Label htmlFor="ammo-slots">{t('Default slots per player')}</Label><Input id="ammo-slots" type="number" min={0} max={20} value={ammo.defaultSlots ?? 0} readOnly={readOnly} onChange={e => onChange({ ...template, ammo: { ...ammo, defaultSlots: Number(e.target.value) || 0 } })} /></div>
                </div>
            )}
        </Section>
    );
}

// ============================================================================= 9 · Fortschritt

export function ProgressionStep({ template, onChange, readOnly }: StepProps) {
    const { t, language } = useI18n();
    const numberInputs = (template.values ?? []).filter(v => v.kind === 'input' && (v.type ?? 'number') === 'number');
    const columns: Column<ProgressionTrack>[] = [
        { key: 'key', label: t('Key'), type: 'text' },
        { key: 'label', label: t('Label'), type: 'label', span: 2 },
        { key: 'mode', label: t('Mode'), type: 'select', options: opts(PROGRESSION_MODES, t, 'mode_') },
        { key: 'value', label: t('Points value'), type: 'select', options: keyed(numberInputs, language), show: r => r.mode === 'xp' || r.mode === 'thresholds' },
        { key: 'level', label: t('Level value'), type: 'select', options: keyed(numberInputs, language), show: r => r.mode === 'xp' || r.mode === 'milestone' },
        { key: 'table', label: t('Threshold table'), type: 'select', options: keyed(template.tables, language), show: r => r.mode === 'xp' || r.mode === 'thresholds' },
        { key: 'lists', label: t('Lists with checks'), type: 'csv', span: 2, show: r => r.mode === 'checkmarks' },
        { key: 'dice', label: t('Dice'), type: 'text', show: r => r.mode === 'checkmarks', placeholder: '1d20' },
        { key: 'success', label: t('Success (formula)'), type: 'formula', show: r => r.mode === 'checkmarks', placeholder: 'natural > value' },
        { key: 'gain', label: t('Gain (formula)'), type: 'formula', show: r => r.mode === 'checkmarks', placeholder: '1' },
        { key: 'field', label: t('Field of entries'), type: 'text', show: r => r.mode === 'checkmarks', placeholder: 'wert' },
    ];
    return (
        <Section title={t('Progression')} description={t('XP with thresholds, milestones (DM grants), experience checks with a test phase (e.g. winter phase), thresholds (e.g. glory), or none.')}>
            <RowsEditor rows={template.progression ?? []} columns={columns} readOnly={readOnly} testId="progression"
                onChange={progression => onChange({ ...template, progression })}
                newRow={() => ({ key: freshKey('spur', (template.progression ?? []).map(p => p.key)), label: t('New track'), mode: 'milestone' as const })} />
        </Section>
    );
}

// ============================================================================= 10 · Aufstieg

export function AdvancementStep({ template, onChange, readOnly }: StepProps) {
    const { t, language } = useI18n();
    const inputs = (template.values ?? []).filter(v => v.kind === 'input');
    const columns: Column<AdvancementStep>[] = [
        { key: 'track', label: t('Track'), type: 'select', options: keyed(template.progression, language) },
        { key: 'when', label: t('When (formula with level)'), type: 'formula', placeholder: 'always / level in [4, 8]' },
        { key: 'type', label: t('Type'), type: 'select', options: opts(ADVANCEMENT_STEP_TYPES, t, 'stepType_') },
        { key: 'label', label: t('Label'), type: 'label', span: 2 },
        { key: 'target', label: t('Target value'), type: 'select', options: keyed(inputs, language), show: r => r.type === 'rollOrAverage' || r.type === 'set' },
        { key: 'dice', label: t('Dice'), type: 'formula', show: r => r.type === 'rollOrAverage' },
        { key: 'add', label: t('Add (formula)'), type: 'formula', show: r => r.type === 'rollOrAverage' },
        { key: 'min', label: t('Minimum'), type: 'number', show: r => r.type === 'rollOrAverage' },
        { key: 'targets', label: t('Allowed values'), type: 'csv', span: 2, show: r => r.type === 'points' },
        { key: 'amount', label: t('Points'), type: 'number', show: r => r.type === 'points' },
        { key: 'maxPer', label: t('Max per value'), type: 'number', show: r => r.type === 'points' },
        { key: 'cap', label: t('Cap'), type: 'number', show: r => r.type === 'points' },
        { key: 'orCatalog', label: t('Or an entry of this selection catalog instead'), type: 'select', options: keyed((template.catalogs ?? []).filter(c => c.pool), language), show: r => r.type === 'points' },
        { key: 'orCategories', label: t('Only categories'), type: 'csv', show: r => r.type === 'points' && !!r.orCatalog },
        { key: 'orList', label: t('Or a list entry instead'), type: 'select', options: keyed((template.lists ?? []).filter(l => l.type === 'chips'), language), show: r => r.type === 'points' && !r.orCatalog },
        { key: 'list', label: t('List'), type: 'select', options: keyed(template.lists, language), show: r => r.type === 'choose' || r.type === 'addEntry' },
        { key: 'field', label: t('Field'), type: 'text', show: r => r.type === 'choose' || r.type === 'addEntry' },
        { key: 'count', label: t('Count'), type: 'number', show: r => r.type === 'choose' },
        { key: 'formula', label: t('Formula'), type: 'formula', show: r => r.type === 'set' },
    ];
    return (
        <Section title={t('Advancement')} description={t('Steps when a character advances. "when" decides at which level a step appears.')}>
            <RowsEditor rows={template.advancement ?? []} columns={columns} readOnly={readOnly} testId="advancement"
                rowTitle={row => `${row.track} · ${row.type}`}
                onChange={advancement => onChange({ ...template, advancement })}
                newRow={() => ({ track: template.progression?.[0]?.key ?? '', when: 'always', type: 'note' as const })} />
        </Section>
    );
}

// ============================================================================= 11 · Bogen-Layout

/** Drag-&-Drop-IDs: Block `block:<spalte>:<index>`, Ablageziel `drop:<spalte>:<index>` (Index = Einfügeposition). */
interface Pos { band: number; c: number; b: number }
const blockId = (p: Pos) => `block:${p.band}:${p.c}:${p.b}`;
const dropId = (p: Pos) => `drop:${p.band}:${p.c}:${p.b}`;
const parseId = (id: string): Pos => { const [, band, c, b] = id.split(':'); return { band: Number(band), c: Number(c), b: Number(b) }; };
const samePos = (a: Pos | null, b: Pos | null) => !!a && !!b && a.band === b.band && a.c === b.c && a.b === b.b;
const posKey = (p: Pos) => `${p.band}-${p.c}-${p.b}`;
/** Spaltenbreiten im Builder (ab lg) je Aufteilung. */
const SPLIT_GRID: Record<LayoutSplit, string> = { '1-1-1': 'lg:grid-cols-3', '2-1': 'lg:grid-cols-[2fr_1fr]', '1-2': 'lg:grid-cols-[1fr_2fr]', '3': '' };
const EMPTY_BAND: LayoutBand = { split: '1-1-1', columns: [[], [], []] };

/** Ablageziel: ein Block bzw. das Spaltenende. `marker` = Einfüge-Linie oberhalb (Einfügeposition = dieser Index). */
function DropZone({ id, end, marker, children }: { id: string; end?: boolean; marker?: boolean; children?: ReactNode }) {
    const { setNodeRef, active } = useDroppable({ id });
    return (
        <div ref={setNodeRef} className={cn('relative', end && 'min-h-10 rounded-md', end && active && 'border-2 border-dashed border-muted-foreground/30')} data-testid={end ? 'layout-drop-end' : undefined}>
            {marker && <div className="absolute -top-1.5 left-0 right-0 h-1 rounded-full bg-primary" aria-hidden="true" data-testid="layout-drop-marker" />}
            {children}
        </div>
    );
}

/** Y-Position des Zeigers aus dem Start-Ereignis und der Verschiebung (Maus/Touch); ohne Zeiger (Tastatur) null. */
function pointerY(activator: Event | null, deltaY: number): number | null {
    if (!activator) return null;
    if ('touches' in activator && (activator as TouchEvent).touches.length) return (activator as TouchEvent).touches[0].clientY + deltaY;
    if ('clientY' in activator) return (activator as MouseEvent).clientY + deltaY;
    return null;
}

/** Ziehbarer Block mit Griff (Maus, Touch: kurz halten, Tastatur: Leertaste + Pfeile). */
function DraggableBlock({ id, disabled, invalid, children }: { id: string; disabled: boolean; invalid: boolean; children: (handle: ReactNode) => ReactNode }) {
    const { t } = useI18n();
    const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id, disabled });
    const handle = disabled ? null : (
        <button type="button" {...listeners} {...attributes} aria-label={t('Drag block')} title={t('Drag block')}
            className="h-8 w-7 shrink-0 flex items-center justify-center rounded text-muted-foreground hover:bg-muted cursor-grab active:cursor-grabbing touch-none" data-testid="layout-drag-handle">
            <GripVertical className="h-4 w-4" />
        </button>
    );
    return (
        <div ref={setNodeRef} className={cn('rounded-md border bg-card p-2 flex flex-col gap-2', invalid && 'border-2 border-destructive bg-destructive/5', isDragging && 'opacity-40')}
            data-testid="layout-block" data-invalid={invalid || undefined}>
            {children(handle)}
        </div>
    );
}

export function LayoutStep({ template, onChange, readOnly, onGenerate }: StepProps & { onGenerate: () => void }) {
    const { t, language } = useI18n();
    const stored = layoutBands(template.layout);
    const bands = stored.length ? stored : [EMPTY_BAND];
    const [dragging, setDragging] = useState<Pos | null>(null);
    // Aktuelle Einfügeposition (Band, Spalte, Index) während des Ziehens
    const [insertAt, setInsertAt] = useState<Pos | null>(null);
    const sensors = useSensors(
        useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
        useSensor(KeyboardSensor),
    );
    // Gespeichert wird immer als Bänder (alte Vorlagen mit `columns` werden beim ersten Ändern umgestellt)
    const setBands = (next: LayoutBand[]) => onChange({ ...template, layout: { bands: next } });
    const mapColumns = (band: number, fn: (columns: LayoutBlock[][]) => LayoutBlock[][]) => setBands(bands.map((x, i) => (i === band ? { ...x, columns: fn(x.columns) } : x)));
    const update = (p: Pos, patch: Partial<LayoutBlock>) => mapColumns(p.band, cols => cols.map((col, i) => (i === p.c ? col.map((block, j) => (j === p.b ? { ...block, ...patch } : block)) : col)));
    const remove = (p: Pos) => mapColumns(p.band, cols => cols.map((col, i) => (i === p.c ? col.filter((_, j) => j !== p.b) : col)));

    /** Aufteilung ändern: fehlende Spalten leer anhängen, überzählige in die letzte verbleibende schieben. */
    const setSplit = (band: number, split: LayoutSplit) => {
        const n = splitColumnCount(split);
        setBands(bands.map((x, i) => {
            if (i !== band) return x;
            const columns = x.columns.slice(0, n).map(col => [...col]);
            while (columns.length < n) columns.push([]);
            columns[n - 1].push(...x.columns.slice(n).flat());
            return { split, columns };
        }));
    };
    const moveBand = (band: number, dir: -1 | 1) => {
        const next = [...bands];
        const [x] = next.splice(band, 1);
        next.splice(band + dir, 0, x);
        setBands(next);
    };

    /** Block von `from` an Einfügeposition `to` verschieben (auch in ein anderes Band). */
    const moveTo = (from: Pos, to: Pos) => {
        let target = to.b;
        const sameColumn = from.band === to.band && from.c === to.c;
        if (sameColumn && from.b < target) target -= 1; // Entfernen verschiebt die folgenden Indizes
        if (sameColumn && from.b === target) return;
        const next = bands.map(x => ({ ...x, columns: x.columns.map(col => [...col]) }));
        const [block] = next[from.band].columns[from.c].splice(from.b, 1);
        const column = next[to.band].columns[to.c];
        column.splice(Math.max(0, Math.min(column.length, target)), 0, block);
        setBands(next);
    };
    /** Einfügeposition: über einem Block obere Hälfte = davor, untere Hälfte = danach; Spaltenende = ans Ende. */
    const insertionOf = (event: DragMoveEvent | DragEndEvent): Pos | null => {
        if (!event.over) return null;
        const over = parseId(String(event.over.id));
        if (over.b >= (bands[over.band]?.columns[over.c]?.length ?? 0)) return over;
        const y = pointerY(event.activatorEvent, event.delta.y);
        const rect = event.over.rect;
        return y !== null && y > rect.top + rect.height / 2 ? { ...over, b: over.b + 1 } : over;
    };
    const onDragStart = (event: DragStartEvent) => setDragging(parseId(String(event.active.id)));
    const onDragMove = (event: DragMoveEvent) => {
        const next = insertionOf(event);
        setInsertAt(prev => (samePos(prev, next) || (!prev && !next) ? prev : next));
    };
    const onDragEnd = (event: DragEndEvent) => {
        setDragging(null);
        setInsertAt(null);
        const to = insertionOf(event);
        if (to) moveTo(parseId(String(event.active.id)), to);
    };
    // Feld unter dem Zeiger, ohne Zeiger (Tastatur) Überlappung
    const collision: CollisionDetection = args => { const hits = pointerWithin(args); return hits.length ? hits : rectIntersection(args); };

    const sourceOptions = (block: LayoutBlock) => {
        switch (block.block) {
            case 'grid': case 'valueList': return keyed(template.values, language);
            case 'list': return keyed((template.lists ?? []).filter(l => l.type === 'entries'), language);
            case 'pairs': return keyed((template.lists ?? []).filter(l => l.type === 'pairs'), language);
            case 'table': return keyed((template.lists ?? []).filter(l => l.type === 'table'), language);
            case 'chips': return keyed((template.lists ?? []).filter(l => l.type === 'chips'), language);
            case 'counters': case 'bar': return keyed(template.resources, language);
            case 'progress': return keyed(template.progression, language);
            default: return [];
        }
    };
    const multi = (block: LayoutBlock) => ['grid', 'valueList', 'chips', 'counters'].includes(block.block);
    // Fehler je Block (Pfad layout.bands[i].columns[c][b], alt layout.columns[c][b]) → Block rot markieren, Meldung im Block zeigen
    const blockIssues = useMemo(() => {
        const map = new Map<string, string[]>();
        for (const issue of validateTemplate(template)) {
            if (issue.level !== 'error') continue;
            const m = /^layout\.bands\[(\d+)\]\.columns\[(\d+)\]\[(\d+)\]/.exec(issue.path) ?? /^layout\.()columns\[(\d+)\]\[(\d+)\]/.exec(issue.path);
            if (!m) continue;
            const key = `${m[1] || 0}-${m[2]}-${m[3]}`;
            map.set(key, [...(map.get(key) ?? []), issue.message]);
        }
        return map;
    }, [template]);

    const blockTitle = (block: LayoutBlock) => labelText(block.title, language) || t(`block_${block.block}` as any);

    const renderBlock = (block: LayoutBlock, p: Pos, handle: ReactNode) => {
        const source = block.source === undefined ? [] : Array.isArray(block.source) ? block.source : [block.source];
        const options = sourceOptions(block);
        const known = new Set(options.map(o => o.value));
        // Quellen, die es nicht (mehr) gibt oder nicht zum Blocktyp passen (z. B. gelöschter Wert)
        const invalid = !['equipment', 'text', 'actions'].includes(block.block) ? source.filter(s => !known.has(s)) : [];
        const problems = blockIssues.get(posKey(p)) ?? [];
        return (
            <>
                {problems.length > 0 && (
                    <ul className="flex flex-col gap-0.5 text-xs text-destructive" role="alert">
                        {problems.map((p, i) => <li key={i} className="flex gap-1"><AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />{p}</li>)}
                    </ul>
                )}
                <div className="flex items-center gap-1">
                    {handle}
                    <Select value={block.block} onValueChange={type => update(p, { block: type as LayoutBlock['block'], source: undefined })} disabled={readOnly}>
                        <SelectTrigger className="h-8 flex-1"><SelectValue /></SelectTrigger>
                        <SelectContent>{BLOCK_TYPES.map(bt => <SelectItem key={bt} value={bt}>{t(`block_${bt}` as any)}</SelectItem>)}</SelectContent>
                    </Select>
                    {!readOnly && <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => remove(p)} aria-label={t('Remove')}><Trash2 className="h-3.5 w-3.5" /></Button>}
                </div>
                <div className="flex items-center gap-1">
                    <Input className="h-8 flex-1" placeholder={t('Heading (optional)')} value={labelText(block.title, language)} readOnly={readOnly}
                        onChange={e => update(p, { title: setLabel(block.title, e.target.value, language) || undefined })} />
                    <IconField compact value={block.icon} readOnly={readOnly} label={t('Symbol of the block')} testId="layout-block-icon"
                        onChange={icon => update(p, { icon })} />
                </div>
                {invalid.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                        {invalid.map(s => (
                            <span key={s} className="inline-flex items-center gap-1 rounded-full border border-destructive bg-destructive/10 px-2 py-0.5 text-xs text-destructive" data-testid="layout-invalid-source">
                                {s}
                                {!readOnly && (
                                    <button type="button" aria-label={t('Remove from block')} title={t('Remove from block')}
                                        onClick={() => update(p, { source: multi(block) ? source.filter(x => x !== s) : undefined })}>
                                        <X className="h-3 w-3" />
                                    </button>
                                )}
                            </span>
                        ))}
                    </div>
                )}
                {options.length > 0 && (multi(block) ? (
                    <div className="flex flex-wrap gap-1">
                        {options.map(o => {
                            const on = source.includes(o.value);
                            return (
                                <button key={o.value} type="button" disabled={readOnly}
                                    className={cn('rounded-full border px-2 py-0.5 text-xs', on ? 'bg-primary text-primary-foreground border-primary' : 'text-muted-foreground')}
                                    onClick={() => update(p, { source: on ? source.filter(s => s !== o.value) : [...source, o.value] })}>
                                    {o.label.replace(/ \(.*\)$/, '')}
                                </button>
                            );
                        })}
                    </div>
                ) : (
                    <Select value={source[0] && known.has(source[0]) ? source[0] : '__none__'} onValueChange={v => update(p, { source: v === '__none__' ? undefined : v })} disabled={readOnly}>
                        <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                        <SelectContent><SelectItem value="__none__">–</SelectItem>{options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                    </Select>
                ))}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                    {(BLOCK_VARIANTS[block.block]?.length ?? 0) > 1 && (
                        <Select value={blockVariant(block)} disabled={readOnly} onValueChange={variant => update(p, { variant, style: undefined })}>
                            <SelectTrigger className="h-7 w-auto min-w-32 text-xs" aria-label={t('Display')} data-testid="layout-block-variant"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                {BLOCK_VARIANTS[block.block]!.map(v => <SelectItem key={v} value={v} data-testid={`layout-variant-${v}`}>{t(`variant_${v}` as any)}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    )}
                    <div className="flex rounded-md border" role="group" aria-label={t('Size')} data-testid="layout-block-size">
                        {BLOCK_SIZES.map(size => {
                            const on = (block.size ?? 'md') === size;
                            return (
                                <button key={size} type="button" disabled={readOnly} aria-pressed={on} title={t(`size_${size}` as any)}
                                    className={cn('px-2 py-1 first:rounded-l-md last:rounded-r-md', on ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}
                                    onClick={() => update(p, { size: size === 'md' ? undefined : size })} data-testid={`layout-size-${size}`}>
                                    {size === 'sm' ? 'S' : size === 'md' ? 'M' : 'L'}
                                </button>
                            );
                        })}
                    </div>
                </div>
                <div className="flex flex-wrap gap-3 text-xs">
                    {block.block === 'grid' && (
                        <label className="flex items-center gap-1"><Switch checked={block.show === 'mod'} disabled={readOnly} onCheckedChange={on => update(p, { show: on ? 'mod' : 'value' })} />{t('Show bonus large')}</label>
                    )}
                    {block.block === 'list' && blockVariant(block) === 'rows' && (
                        <label className="flex items-center gap-1"><Switch checked={block.columns === 2} disabled={readOnly} onCheckedChange={on => update(p, { columns: on ? 2 : undefined })} />{t('Two columns')}</label>
                    )}
                    {(block.block === 'counters' || block.block === 'bar') && (template.events ?? []).map(e => (
                        <label key={e.key} className="flex items-center gap-1">
                            <Switch checked={(block.events ?? []).includes(e.key)} disabled={readOnly}
                                onCheckedChange={on => update(p, { events: on ? [...(block.events ?? []), e.key] : (block.events ?? []).filter(x => x !== e.key) })} />
                            {labelText(e.label, language)}
                        </label>
                    ))}
                    <label className="flex items-center gap-1"><Switch checked={!!block.dmOnly} disabled={readOnly} onCheckedChange={dmOnly => update(p, { dmOnly: dmOnly || undefined })} />{t('DM only')}</label>
                </div>
            </>
        );
    };

    const draggedBlock = dragging ? bands[dragging.band]?.columns[dragging.c]?.[dragging.b] : null;

    return (
        <Section title={t('Sheet layout')} description={t('The sheet consists of bands one below the other. Each band has its own columns: three equal ones, a wide one on the left or right, or one across the full width. On phones everything is stacked. Drag blocks by the handle to reorder them or move them to another column or band.')}>
            {!readOnly && <Button size="sm" variant="outline" className="self-start" onClick={onGenerate}><Wand2 className="mr-1 h-4 w-4" />{t('Generate default sheet')}</Button>}
            <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd}
                onDragCancel={() => { setDragging(null); setInsertAt(null); }}>
                <div className="flex flex-col gap-4">
                    {bands.map((band, i) => {
                        const empty = band.columns.every(col => col.length === 0);
                        return (
                            <div key={i} className="flex flex-col gap-2 rounded-lg border p-2" data-testid="layout-band" data-split={band.split}>
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t('Band {{n}}', { n: String(i + 1) })}</span>
                                    <Select value={band.split} disabled={readOnly} onValueChange={v => setSplit(i, v as LayoutSplit)}>
                                        <SelectTrigger className="h-7 w-auto min-w-40 text-xs" aria-label={t('Columns of the band')} data-testid="layout-band-split"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            {LAYOUT_SPLITS.map(split => <SelectItem key={split} value={split} data-testid={`layout-split-${split}`}>{t(`split_${split}` as any)}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                    {!readOnly && (
                                        <div className="ml-auto flex items-center gap-1">
                                            <Button size="icon" variant="ghost" className="h-7 w-7" disabled={i === 0} onClick={() => moveBand(i, -1)} aria-label={t('Move up')} title={t('Move up')} data-testid="layout-band-up"><ArrowUp className="h-3.5 w-3.5" /></Button>
                                            <Button size="icon" variant="ghost" className="h-7 w-7" disabled={i === bands.length - 1} onClick={() => moveBand(i, 1)} aria-label={t('Move down')} title={t('Move down')} data-testid="layout-band-down"><ArrowDown className="h-3.5 w-3.5" /></Button>
                                            <Button size="icon" variant="ghost" className="h-7 w-7" disabled={!empty || bands.length === 1} onClick={() => setBands(bands.filter((_, j) => j !== i))}
                                                aria-label={t('Remove band')} title={empty ? t('Remove band') : t('Only empty bands can be removed')} data-testid="layout-band-remove"><Trash2 className="h-3.5 w-3.5" /></Button>
                                        </div>
                                    )}
                                </div>
                                <div className={cn('grid gap-3', SPLIT_GRID[band.split])}>
                                    {band.columns.map((column, c) => (
                                        <div key={c} className="flex flex-col gap-2 rounded-md border border-dashed p-2" data-testid={`layout-column-${c}`}>
                                            <p className="text-xs uppercase tracking-wide text-muted-foreground">{t('Column {{n}}', { n: String(c + 1) })}</p>
                                            {column.map((block, b) => {
                                                const p = { band: i, c, b };
                                                return (
                                                    <DropZone key={`${c}-${b}`} id={dropId(p)} marker={samePos(insertAt, p)}>
                                                        <DraggableBlock id={blockId(p)} disabled={readOnly} invalid={(blockIssues.get(posKey(p)) ?? []).length > 0}>
                                                            {handle => renderBlock(block, p, handle)}
                                                        </DraggableBlock>
                                                    </DropZone>
                                                );
                                            })}
                                            <DropZone id={dropId({ band: i, c, b: column.length })} end marker={samePos(insertAt, { band: i, c, b: column.length })} />
                                            {!readOnly && (
                                                <Button size="sm" variant="outline" onClick={() => mapColumns(i, cols => cols.map((col, k) => (k === c ? [...col, { block: 'valueList' as const }] : col)))}>
                                                    <Plus className="mr-1 h-4 w-4" />{t('Add block')}
                                                </Button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                    {!readOnly && (
                        <Button size="sm" variant="outline" className="self-start" onClick={() => setBands([...bands, { split: '1-1-1', columns: [[], [], []] }])} data-testid="layout-band-add">
                            <Plus className="mr-1 h-4 w-4" />{t('Add band')}
                        </Button>
                    )}
                </div>
                <DragOverlay dropAnimation={null}>
                    {draggedBlock ? (
                        <div className="rounded-md border bg-card p-2 shadow-lg flex items-center gap-2 text-sm w-64">
                            <GripVertical className="h-4 w-4 text-muted-foreground" />{blockTitle(draggedBlock)}
                        </div>
                    ) : null}
                </DragOverlay>
            </DndContext>
        </Section>
    );
}
