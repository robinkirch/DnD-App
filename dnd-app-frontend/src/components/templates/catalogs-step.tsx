'use client';

import { useState } from 'react';
import {
    labelText, MODIFIER_OPS,
    type CatalogEntry, type CatalogFeature, type CatalogItem, type GameTemplate, type Modifier, type TemplateCatalog, type TemplateValue,
} from '@tavern/shared';
import { ArrowDown, ArrowUp, ChevronDown, Plus, Trash2, X } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { modifierTargets } from '@/components/character/item-data-editor';
import { type Lang } from '@/components/character/sheet-utils';
import { setLabel } from './rows-editor';
import { IconField, TemplateIconView } from './template-icon';
import { Section, type StepProps } from './builder-steps';

/**
 * Builder-Schritt „Kataloge“: Einträge für Auswahlwerte (Klassen, Unterklassen, Spezies, Hintergründe, Kulturen …)
 * mit Beschreibung, Symbol, Modifikatoren, Merkmalen je Bedingung (z. B. Stufe) und Startausrüstung.
 * Ein Katalog gehört zum Eingabewert mit demselben Schlüssel; ausgeschaltete Kataloge blenden den Wert im Bogen aus.
 */

const NONE = '__none__';

const slug = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').replace(/^(\d)/, 'x$1').slice(0, 60) || 'eintrag';
const freshKey = (base: string, taken: string[]) => {
    if (!taken.includes(base)) return base;
    let i = 2;
    while (taken.includes(`${base}${i}`)) i++;
    return `${base}${i}`;
};
const move = <T,>(list: T[], index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= list.length) return list;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    return next;
};
/** Feld entfernen, wenn leer (kein `undefined` im JSON). */
function patch<T extends object>(obj: T, changes: Partial<T>): T {
    const next: any = { ...obj, ...changes };
    for (const [k, v] of Object.entries(changes)) if (v === undefined || v === '' || (Array.isArray(v) && v.length === 0)) delete next[k];
    return next;
}

/** Ziele für Modifikatoren im Katalog: wie bei Items, zusätzlich Felder von Listeneinträgen (`liste.eintrag.feld`, z. B. Übung). */
function catalogTargets(template: GameTemplate, language: Lang) {
    const result = modifierTargets(template, language);
    for (const list of template.lists ?? []) {
        if (list.type !== 'entries') continue;
        for (const field of list.fields ?? []) {
            if (field.fixed || !['number', 'choice'].includes(field.type)) continue;
            for (const e of list.entries ?? []) result.push({ key: `${list.key}.${e.key}.${field.key}`, label: `${labelText(list.label, language)}: ${labelText(e.label, language) || e.key} · ${labelText(field.label, language) || field.key}` });
        }
    }
    return result;
}

export function CatalogsStep({ template, onChange, readOnly }: StepProps) {
    const { t, language } = useI18n();
    const catalogs = template.catalogs ?? [];
    const setCatalogs = (next: TemplateCatalog[]) => onChange({ ...template, catalogs: next.length ? next : undefined });
    const updateCatalog = (index: number, next: TemplateCatalog) => setCatalogs(catalogs.map((c, i) => (i === index ? next : c)));
    // Kandidaten: Eingabewerte (Auswahl oder Text) ohne Katalog
    const candidates = (template.values ?? []).filter(v => v.kind === 'input' && (v.type === 'choice' || v.type === 'text') && !catalogs.some(c => c.key === v.key));
    const [pick, setPick] = useState<string>(NONE);

    const addCatalog = (value: TemplateValue) => {
        // Bisherige Optionen werden zu Einträgen, der Wert wird zur Auswahl
        const entries: CatalogEntry[] = (value.options ?? []).map(o => (typeof o === 'object'
            ? patch({ key: o.key, label: o.label ?? o.key } as CatalogEntry, { icon: o.icon })
            : { key: String(o), label: String(o) }));
        const values = template.values.map(v => (v.key === value.key ? (({ options: _o, ...rest }) => ({ ...rest, type: 'choice' as const }))(v) : v));
        onChange({
            ...template, values,
            catalogs: [...catalogs, { key: value.key, label: value.label, allowCustom: value.type === 'text' ? true : undefined, entries } as TemplateCatalog].map(c => patch(c, {})),
        });
        setPick(NONE);
    };

    return (
        <Section title={t('Catalogs')} description={t('Entries for choice values such as classes, subclasses, species, backgrounds or cultures: description, symbol, modifiers, features by level and starting equipment. Switch a catalog off if the system does not use it (e.g. no species).')}>
            <div className="flex flex-col gap-3" data-testid="builder-catalogs">
                {catalogs.map((catalog, index) => (
                    <CatalogCard key={catalog.key} template={template} catalog={catalog} readOnly={readOnly}
                        onChange={next => updateCatalog(index, next)}
                        onRemove={() => setCatalogs(catalogs.filter((_, i) => i !== index))} />
                ))}
                {catalogs.length === 0 && <p className="text-sm text-muted-foreground">{t('No catalogs yet.')}</p>}
                {!readOnly && (
                    <div className="flex flex-wrap items-center gap-2">
                        <Select value={pick} onValueChange={setPick}>
                            <SelectTrigger className="h-8 w-64" aria-label={t('Value for the new catalog')} data-testid="catalog-add-value"><SelectValue placeholder={t('Value for the new catalog')} /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={NONE}>{t('Value for the new catalog')}</SelectItem>
                                {candidates.map(v => <SelectItem key={v.key} value={v.key}>{labelText(v.label, language) || v.key} ({v.key})</SelectItem>)}
                            </SelectContent>
                        </Select>
                        <Button size="sm" variant="outline" disabled={pick === NONE} data-testid="catalog-add"
                            onClick={() => { const v = template.values.find(x => x.key === pick); if (v) addCatalog(v); }}>
                            <Plus className="mr-1 h-4 w-4" />{t('Add catalog')}
                        </Button>
                        {candidates.length === 0 && <span className="text-xs text-muted-foreground">{t('Create a base value of type text or choice first (step 2).')}</span>}
                    </div>
                )}
            </div>
        </Section>
    );
}

function CatalogCard({ template, catalog, readOnly, onChange, onRemove }: {
    template: GameTemplate; catalog: TemplateCatalog; readOnly: boolean; onChange: (next: TemplateCatalog) => void; onRemove: () => void;
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const others = (template.catalogs ?? []).filter(c => c.key !== catalog.key);
    const chipLists = (template.lists ?? []).filter(l => l.type === 'chips');
    const parentCatalog = others.find(c => c.key === catalog.parent);
    const [open, setOpen] = useState<number | null>(null);
    const setEntries = (entries: CatalogEntry[]) => onChange({ ...catalog, entries });

    return (
        <div className={cn('rounded-md border p-3 flex flex-col gap-3', catalog.disabled && 'opacity-70')} data-testid="catalog-card" data-catalog={catalog.key}>
            <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-muted-foreground">{catalog.key}</span>
                <Input className="h-8 w-56" aria-label={t('Label')} value={labelText(catalog.label, language)} readOnly={readOnly}
                    onChange={e => onChange({ ...catalog, label: setLabel(catalog.label, e.target.value, language) })} />
                <label className="flex items-center gap-1.5 text-sm">
                    <Switch checked={!catalog.disabled} disabled={readOnly} onCheckedChange={on => onChange(patch(catalog, { disabled: on ? undefined : true }))} data-testid="catalog-enabled" />
                    {catalog.disabled ? t('Switched off') : t('Used')}
                </label>
                <label className="flex items-center gap-1.5 text-sm">
                    <Switch checked={!!catalog.allowCustom} disabled={readOnly} onCheckedChange={on => onChange(patch(catalog, { allowCustom: on || undefined }))} data-testid="catalog-allow-custom" />
                    {t('Own text allowed')}
                </label>
                <span className="flex-1" />
                {!readOnly && <Button size="icon" variant="ghost" className="h-8 w-8" aria-label={t('Remove')} onClick={onRemove}><Trash2 className="h-4 w-4" /></Button>}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    {t('Sub-catalog of (e.g. subclass → class)')}
                    <Select value={catalog.parent ?? NONE} onValueChange={v => onChange(patch(catalog, { parent: v === NONE ? undefined : v }))} disabled={readOnly}>
                        <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value={NONE}>–</SelectItem>
                            {others.map(c => <SelectItem key={c.key} value={c.key}>{labelText(c.label, language) || c.key}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">
                    {t('Show active features as chips in')}
                    <Select value={catalog.featureList ?? NONE} onValueChange={v => onChange(patch(catalog, { featureList: v === NONE ? undefined : v }))} disabled={readOnly}>
                        <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value={NONE}>–</SelectItem>
                            {chipLists.map(l => <SelectItem key={l.key} value={l.key}>{labelText(l.label, language) || l.key}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </label>
            </div>

            <div className="flex flex-col gap-1.5">
                {/* Schlüssel = Position: Bezeichnung und Schlüssel ändern sich beim Tippen, sonst baut React den Eintrag neu auf (Fokus weg) */}
                {catalog.entries.map((entry, i) => (
                    <Collapsible key={i} open={open === i} onOpenChange={o => setOpen(o ? i : null)} className="rounded-md border" data-testid="catalog-entry" data-entry={entry.key}>
                        <div className="flex items-center gap-2 px-2 py-1">
                            <CollapsibleTrigger className="flex flex-1 items-center gap-2 text-left text-sm min-w-0" data-testid="catalog-entry-toggle">
                                <ChevronDown className={cn('h-4 w-4 shrink-0 transition-transform', open === i && 'rotate-180')} />
                                <span className="grid h-6 w-6 shrink-0 place-items-center"><TemplateIconView icon={entry.icon} className="h-6 w-6" /></span>
                                <span className="truncate font-medium">{labelText(entry.label, language) || entry.key}</span>
                                {entry.parent && <span className="truncate text-xs text-muted-foreground">↳ {labelText(parentCatalog?.entries.find(p => p.key === entry.parent)?.label, language) || entry.parent}</span>}
                                <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                                    {t('{{n}} features', { n: String(entry.features?.length ?? 0) })} · {t('{{n}} items', { n: String(entry.items?.length ?? 0) })}
                                </span>
                            </CollapsibleTrigger>
                            {!readOnly && (
                                <span className="flex shrink-0">
                                    <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t('Move up')} onClick={() => setEntries(move(catalog.entries, i, -1))}><ArrowUp className="h-3.5 w-3.5" /></Button>
                                    <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t('Move down')} onClick={() => setEntries(move(catalog.entries, i, 1))}><ArrowDown className="h-3.5 w-3.5" /></Button>
                                    <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t('Remove')} onClick={() => setEntries(catalog.entries.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>
                                </span>
                            )}
                        </div>
                        <CollapsibleContent className="border-t p-2">
                            {open === i && (
                                <EntryEditor template={template} catalog={catalog} parentCatalog={parentCatalog} entry={entry} readOnly={readOnly} lang={lang}
                                    onChange={next => setEntries(catalog.entries.map((e, j) => (j === i ? next : e)))} />
                            )}
                        </CollapsibleContent>
                    </Collapsible>
                ))}
                {catalog.entries.length === 0 && <p className="text-sm text-muted-foreground">{t('No entries yet.')}</p>}
                {!readOnly && (
                    <Button size="sm" variant="outline" className="self-start" data-testid="catalog-entry-add" onClick={() => {
                        const key = freshKey('neu', catalog.entries.map(e => e.key));
                        setEntries([...catalog.entries, { key, label: t('New entry') }]);
                        setOpen(catalog.entries.length);
                    }}><Plus className="mr-1 h-4 w-4" />{t('Add entry')}</Button>
                )}
            </div>
        </div>
    );
}

function EntryEditor({ template, catalog, parentCatalog, entry, readOnly, lang, onChange }: {
    template: GameTemplate; catalog: TemplateCatalog; parentCatalog?: TemplateCatalog; entry: CatalogEntry; readOnly: boolean; lang: Lang;
    onChange: (next: CatalogEntry) => void;
}) {
    const { t } = useI18n();
    const set = (changes: Partial<CatalogEntry>) => onChange(patch(entry, changes));
    const takenKeys = catalog.entries.filter(e => e !== entry).map(e => e.key);
    const keyTaken = takenKeys.includes(entry.key);
    return (
        <div className="flex flex-col gap-3">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Label')}
                    <Input className="h-8" value={labelText(entry.label, lang)} readOnly={readOnly} data-testid="catalog-entry-label"
                        onChange={e => {
                            const label = setLabel(entry.label, e.target.value, lang);
                            // neuer Eintrag: Schlüssel folgt dem Namen, bis er von Hand geändert wurde
                            const auto = /^neu\d*$/.test(entry.key) || entry.key === slug(labelText(entry.label, lang));
                            set(auto ? { label, key: freshKey(slug(e.target.value), takenKeys) } : { label });
                        }} />
                </label>
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Key')}
                    <Input className={cn('h-8 font-mono', keyTaken && 'border-destructive')} value={entry.key} readOnly={readOnly}
                        onChange={e => set({ key: e.target.value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) })} />
                </label>
                <div className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Symbol')}
                    <IconField value={entry.icon} readOnly={readOnly} onChange={icon => set({ icon })} testId="catalog-entry-icon" />
                </div>
                {parentCatalog && (
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Belongs to')}
                        <Select value={entry.parent ?? NONE} onValueChange={v => set({ parent: v === NONE ? undefined : v })} disabled={readOnly}>
                            <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={NONE}>{t('all')}</SelectItem>
                                {parentCatalog.entries.map(p => <SelectItem key={p.key} value={p.key}>{labelText(p.label, lang) || p.key}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </label>
                )}
            </div>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Description (Markdown)')}
                <Textarea rows={3} value={labelText(entry.description, lang)} readOnly={readOnly} data-testid="catalog-entry-description"
                    onChange={e => set({ description: e.target.value ? setLabel(entry.description, e.target.value, lang) : undefined })} />
            </label>
            <ModifierRows template={template} lang={lang} readOnly={readOnly} title={t('Modifiers (while chosen)')}
                value={entry.modifiers ?? []} onChange={modifiers => set({ modifiers })} testId="catalog-entry-modifiers" />
            <FeatureRows template={template} lang={lang} readOnly={readOnly} value={entry.features ?? []} onChange={features => set({ features })} />
            <ItemRows readOnly={readOnly} value={entry.items ?? []} onChange={items => set({ items })} />
        </div>
    );
}

function ModifierRows({ template, lang, readOnly, value, onChange, title, testId }: {
    template: GameTemplate; lang: Lang; readOnly: boolean; value: Modifier[]; onChange: (next: Modifier[]) => void; title: string; testId?: string;
}) {
    const { t } = useI18n();
    const [listId] = useState(() => `catalog-targets-${Math.random().toString(36).slice(2, 8)}`);
    const targets = catalogTargets(template, lang);
    const setMod = (i: number, changes: Partial<Modifier>) => onChange(value.map((m, j) => (j === i ? { ...m, ...changes } : m)));
    return (
        <div className="flex flex-col gap-1.5" data-testid={testId}>
            <div className="flex items-center justify-between">
                <span className="text-xs font-medium">{title}</span>
                {!readOnly && <Button size="sm" variant="ghost" className="h-7" onClick={() => onChange([...value, { target: '', op: 'add', value: '1' }])}><Plus className="mr-1 h-3.5 w-3.5" />{t('Add')}</Button>}
            </div>
            <datalist id={listId}>{targets.map(x => <option key={x.key} value={x.key}>{x.label}</option>)}</datalist>
            {value.map((m, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_110px_minmax(0,1fr)_28px] items-center gap-1.5">
                    <Input className="h-8" list={listId} placeholder={t('Target')} value={m.target} readOnly={readOnly} aria-label={t('Target')} onChange={e => setMod(i, { target: e.target.value })} />
                    <Select value={m.op} onValueChange={op => setMod(i, { op: op as Modifier['op'] })} disabled={readOnly}>
                        <SelectTrigger className="h-8" aria-label={t('Operation')}><SelectValue /></SelectTrigger>
                        <SelectContent>{MODIFIER_OPS.map(op => <SelectItem key={op} value={op}>{t(`op_${op}` as any)}</SelectItem>)}</SelectContent>
                    </Select>
                    <Input className="h-8 font-mono" placeholder={t('Value or formula')} value={m.value} readOnly={readOnly} aria-label={t('Value or formula')} onChange={e => setMod(i, { value: e.target.value })} />
                    {!readOnly && <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t('Remove')} onClick={() => onChange(value.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></Button>}
                </div>
            ))}
        </div>
    );
}

function FeatureRows({ template, lang, readOnly, value, onChange }: { template: GameTemplate; lang: Lang; readOnly: boolean; value: CatalogFeature[]; onChange: (next: CatalogFeature[]) => void }) {
    const { t } = useI18n();
    const set = (i: number, changes: Partial<CatalogFeature>) => onChange(value.map((f, j) => (j === i ? patch(f, changes) : f)));
    const level = ['stufe', 'level'].find(key => template.values.some(v => v.key === key)) ?? null;
    return (
        <div className="flex flex-col gap-1.5" data-testid="catalog-entry-features">
            <div className="flex items-center justify-between">
                <span className="text-xs font-medium">{t('Features')}</span>
                {!readOnly && <Button size="sm" variant="ghost" className="h-7" data-testid="catalog-feature-add"
                    onClick={() => onChange([...value, { key: freshKey('merkmal', value.map(f => f.key)), label: t('New feature') }])}><Plus className="mr-1 h-3.5 w-3.5" />{t('Add')}</Button>}
            </div>
            {value.map((f, i) => (
                <div key={i} className="rounded-md border p-2 flex flex-col gap-1.5">
                    <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-1.5">
                        <Input className="h-8" aria-label={t('Label')} value={labelText(f.label, lang)} readOnly={readOnly} onChange={e => set(i, { label: setLabel(f.label, e.target.value, lang) })} />
                        <Input className="h-8 font-mono" aria-label={t('Key')} value={f.key} readOnly={readOnly} onChange={e => set(i, { key: e.target.value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) })} />
                        <Input className="h-8 font-mono" aria-label={t('Condition (formula)')} title={t('Condition (formula)')} readOnly={readOnly}
                            placeholder={level ? `${level} >= 3` : t('Condition (formula)')} value={f.if ?? ''} onChange={e => set(i, { if: e.target.value || undefined })} data-testid="catalog-feature-if" />
                        <span className="flex">
                            {!readOnly && <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t('Move up')} onClick={() => onChange(move(value, i, -1))}><ArrowUp className="h-3.5 w-3.5" /></Button>}
                            {!readOnly && <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t('Remove')} onClick={() => onChange(value.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></Button>}
                        </span>
                    </div>
                    <Textarea rows={2} className="text-sm" placeholder={t('Description')} value={labelText(f.description, lang)} readOnly={readOnly}
                        onChange={e => set(i, { description: e.target.value ? setLabel(f.description, e.target.value, lang) : undefined })} />
                    <ModifierRows template={template} lang={lang} readOnly={readOnly} title={t('Modifiers (while active)')}
                        value={f.modifiers ?? []} onChange={modifiers => set(i, { modifiers })} />
                </div>
            ))}
            {value.length === 0 && <p className="text-xs text-muted-foreground">{t('Features appear on the sheet; a condition such as "stufe >= 3" makes them active from that level.')}</p>}
        </div>
    );
}

function ItemRows({ readOnly, value, onChange }: { readOnly: boolean; value: CatalogItem[]; onChange: (next: CatalogItem[]) => void }) {
    const { t } = useI18n();
    const set = (i: number, changes: Partial<CatalogItem>) => onChange(value.map((it, j) => (j === i ? patch(it, changes) : it)));
    return (
        <div className="flex flex-col gap-1.5" data-testid="catalog-entry-items">
            <div className="flex items-center justify-between">
                <span className="text-xs font-medium">{t('Starting equipment')}</span>
                {!readOnly && <Button size="sm" variant="ghost" className="h-7" onClick={() => onChange([...value, { name: '' }])}><Plus className="mr-1 h-3.5 w-3.5" />{t('Add')}</Button>}
            </div>
            {value.map((item, i) => (
                <div key={i} className="grid grid-cols-[minmax(0,1fr)_80px_28px] items-center gap-1.5">
                    <Input className="h-8" aria-label={t('Name')} placeholder={t('Item name (as in the grimoire)')} value={item.name} readOnly={readOnly} onChange={e => set(i, { name: e.target.value })} />
                    <Input className="h-8" type="number" min={1} max={999} aria-label={t('Quantity')} value={item.quantity ?? 1} readOnly={readOnly}
                        onChange={e => set(i, { quantity: Math.max(1, Math.min(999, Number(e.target.value) || 1)) === 1 ? undefined : Math.max(1, Math.min(999, Number(e.target.value) || 1)) })} />
                    {!readOnly && <Button size="icon" variant="ghost" className="h-7 w-7" aria-label={t('Remove')} onClick={() => onChange(value.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></Button>}
                </div>
            ))}
            {value.length > 0 && <p className="text-xs text-muted-foreground">{t('Items with the same name from the grimoire are used, everything else becomes a free item.')}</p>}
        </div>
    );
}
