'use client';

import { useState } from 'react';
import {
    BODY_SIZE_LABELS, BODY_SIZES, FEATURE_EFFECTS, labelText, MODIFIER_OPS, MOVEMENT_MODE_LABELS, MOVEMENT_MODES, turnRulesOf,
    type CatalogChoice, type CatalogEntry, type CatalogFeature, type FeatureEffect, type CatalogItem, type GameTemplate, type Modifier, type MovementMode, type TemplateBody, type TemplateCatalog, type TemplateTurnAction, type TemplateTurnOption, type TemplateTurnSpells, type TemplateValue,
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
import { CsvInput, setLabel } from './rows-editor';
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
                        onRemove={() => {
                            const next = catalogs.filter((_, i) => i !== index);
                            const body = template.body?.sizeCatalog === catalog.key ? { ...template.body, sizeCatalog: undefined } : template.body;
                            onChange({ ...template, catalogs: next.length ? next : undefined, body });
                        }} />
                ))}
                {catalogs.length === 0 && <p className="text-sm text-muted-foreground">{t('No catalogs yet.')}</p>}
                <BodySettings template={template} readOnly={readOnly} onChange={onChange} />
                <TurnSettings template={template} readOnly={readOnly} onChange={onChange} />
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
                        <Button size="sm" variant="outline" data-testid="catalog-add-pool" onClick={() => {
                            const key = freshKey('auswahl', [...catalogs.map(c => c.key), ...template.values.map(v => v.key)]);
                            setCatalogs([...catalogs, { key, label: setLabel(undefined, t('New selection catalog'), language), pool: true, entries: [] }]);
                        }}><Plus className="mr-1 h-4 w-4" />{t('Add selection catalog (feats …)')}</Button>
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
                {catalog.pool && !readOnly
                    ? <Input className="h-8 w-32 font-mono text-xs" aria-label={t('Key')} value={catalog.key} data-testid="catalog-key"
                        onChange={e => onChange({ ...catalog, key: e.target.value.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || catalog.key })} />
                    : <span className="font-mono text-xs text-muted-foreground">{catalog.key}</span>}
                {catalog.pool && <span className="rounded-full border px-2 py-0.5 text-xs" data-testid="catalog-pool">{t('Selection catalog')}</span>}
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
            {catalog.pool && (
                <div className="grid gap-2 sm:grid-cols-2">
                    <p className="text-xs text-muted-foreground">{t('Selection catalog: no value of its own on the sheet. Entries come from choices on features (e.g. fighting style), from advancement (feat instead of points) or are granted by the DM.')}</p>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Categories (one per line: key = label)')}
                        <CategoriesField value={catalog.categories} readOnly={readOnly} lang={lang} onChange={categories => onChange(patch(catalog, { categories }))} />
                    </label>
                </div>
            )}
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
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                {(catalog.categories?.length ?? 0) > 0 && (
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Category')}
                        <Select value={entry.category ?? NONE} onValueChange={v => set({ category: v === NONE ? undefined : v })} disabled={readOnly}>
                            <SelectTrigger className="h-8" data-testid="catalog-entry-category"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={NONE}>–</SelectItem>
                                {catalog.categories!.map(c => <SelectItem key={c.key} value={c.key}>{labelText(c.label, lang) || c.key}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </label>
                )}
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Prerequisite (formula)')}
                    <Input className="h-8 font-mono" placeholder="stufe >= 4" value={entry.requires ?? ''} readOnly={readOnly} data-testid="catalog-entry-requires"
                        onChange={e => set({ requires: e.target.value || undefined })} />
                </label>
                <EffectSelect value={entry.effect} readOnly={readOnly} onChange={effect => set({ effect })} testId="catalog-entry-effect" />
                <TurnToggles template={template} lang={lang} label={t('Costs in combat')} value={entry.turn} readOnly={readOnly} onChange={turn => set({ turn })} testId="catalog-entry-turn" />
                <label className="flex items-center gap-1.5 self-end pb-1 text-sm">
                    <Switch checked={!!entry.repeatable} disabled={readOnly} onCheckedChange={on => set({ repeatable: on || undefined })} data-testid="catalog-entry-repeatable" />
                    {t('Can be chosen more than once')}
                </label>
            </div>
            {template.body?.sizeCatalog === catalog.key && <SizeToggles value={entry.sizes} readOnly={readOnly} lang={lang} onChange={sizes => set({ sizes })} />}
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

/** Körper: aus welchem Katalog die Größe kommt, welcher Wert Fliegen/Schwimmen freischaltet, welcher Wert die Sichtweite auf Karten ist. */
function BodySettings({ template, readOnly, onChange }: { template: GameTemplate; readOnly: boolean; onChange: (next: GameTemplate) => void }) {
    const { t, language } = useI18n();
    const body: TemplateBody = template.body ?? {};
    const setBody = (next: TemplateBody) => {
        const clean = { ...next, sizeCatalog: next.sizeCatalog || undefined, movement: next.movement?.length ? next.movement : undefined, sight: next.sight?.value ? next.sight : undefined, darkvision: next.darkvision?.value ? next.darkvision : undefined };
        onChange({ ...template, body: clean.sizeCatalog || clean.movement || clean.sight || clean.darkvision ? clean : undefined });
    };
    const numbers = (template.values ?? []).filter(v => (v.type ?? 'number') === 'number');
    const movementValue = (mode: MovementMode) => body.movement?.find(m => m.mode === mode)?.value;
    const setMovement = (mode: MovementMode, value: string | undefined) => {
        const rest = (body.movement ?? []).filter(m => m.mode !== mode);
        setBody({ ...body, movement: value ? [...rest, { mode, value }].sort((a, b) => MOVEMENT_MODES.indexOf(a.mode) - MOVEMENT_MODES.indexOf(b.mode)) : rest });
    };
    const lang = language === 'en' ? 'en' : 'de';
    return (
        <div className="flex flex-col gap-2 rounded-md border p-3" data-testid="builder-body">
            <span className="text-sm font-medium">{t('Body & movement')}</span>
            <div className="grid gap-2 sm:grid-cols-3">
                <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Body size comes from')}
                    <Select value={body.sizeCatalog ?? NONE} onValueChange={v => setBody({ ...body, sizeCatalog: v === NONE ? undefined : v })} disabled={readOnly}>
                        <SelectTrigger className="h-8" data-testid="body-size-catalog"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value={NONE}>{t('nothing (medium, freely selectable)')}</SelectItem>
                            {(template.catalogs ?? []).map(c => <SelectItem key={c.key} value={c.key}>{labelText(c.label, language) || c.key}</SelectItem>)}
                        </SelectContent>
                    </Select>
                </label>
                {MOVEMENT_MODES.map(mode => (
                    <label key={mode} className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Switch {{mode}} uses value', { mode: MOVEMENT_MODE_LABELS[mode][lang] })}
                        <Select value={movementValue(mode) ?? NONE} onValueChange={v => setMovement(mode, v === NONE ? undefined : v)} disabled={readOnly}>
                            <SelectTrigger className="h-8" data-testid={`body-movement-${mode}`}><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={NONE}>{t('no switch')}</SelectItem>
                                {numbers.map(v => <SelectItem key={v.key} value={v.key}>{labelText(v.label, language) || v.key} ({v.key})</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </label>
                ))}
                {(['sight', 'darkvision'] as const).map(sense => (
                    <label key={sense} className="flex flex-col gap-1 text-xs text-muted-foreground">{sense === 'sight' ? t('Sight range on maps') : t('Darkvision on maps')}
                        <div className="flex gap-1">
                            <Select value={body[sense]?.value ?? NONE} onValueChange={v => setBody({ ...body, [sense]: v === NONE ? undefined : { value: v, unit: body[sense]?.unit ?? 'm' } })} disabled={readOnly}>
                                <SelectTrigger className="h-8" data-testid={`body-${sense}`}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value={NONE}>{sense === 'sight' ? t('none (18 m)') : t('none')}</SelectItem>
                                    {numbers.map(v => <SelectItem key={v.key} value={v.key}>{labelText(v.label, language) || v.key} ({v.key})</SelectItem>)}
                                </SelectContent>
                            </Select>
                            <Select value={body[sense]?.unit ?? 'm'} onValueChange={v => body[sense] && setBody({ ...body, [sense]: { ...body[sense], unit: v as 'm' | 'ft' } })} disabled={readOnly || !body[sense]}>
                                <SelectTrigger className="h-8 w-20" data-testid={`body-${sense}-unit`}><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="m">m</SelectItem>
                                    <SelectItem value="ft">ft</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </label>
                ))}
            </div>
            <span className="text-xs text-muted-foreground">{t('The size buttons appear at the entries of the chosen catalog. A movement switch appears on the sheet only while its value is above 0, e.g. set by a species feature (default 0 = cannot).')} {t('Sight range: how far player tokens see on maps with automatic sight (cone ahead, a third of it all around).')} {t('Darkvision: up to this distance darkness counts as dim light and dim light as bright.')}</span>
        </div>
    );
}

/** Zug im Kampf: Strecke je Zug und was man einmal je Zug tun kann. Solange nichts gesetzt ist, gilt der Standard aus `turnRulesOf`. */
function TurnSettings({ template, readOnly, onChange }: { template: GameTemplate; readOnly: boolean; onChange: (next: GameTemplate) => void }) {
    const { t, language } = useI18n();
    const { speed, actions } = turnRulesOf(template);
    const save = (next: Partial<{ speed: typeof speed; actions: TemplateTurnAction[]; spells: TemplateTurnSpells | undefined; attacks: string | undefined }>) => onChange({ ...template, combat: { ...template.combat, speed, actions, ...next } });
    const set = (i: number, patch: Partial<TemplateTurnAction>) => save({ actions: actions.map((a, j) => (j === i ? { ...a, ...patch } : a)) });
    const numbers = (template.values ?? []).filter(v => (v.type ?? 'number') === 'number');
    // Zauber im Bereich „Im Kampf“: Felder der Zauberliste und Ja/Nein-Feld „vorbereitet“ am Charakter
    const turnSpells = template.combat?.spells ?? undefined;
    const spellFields = template.spells?.fields ?? [];
    const preparedFields = (template.lists ?? []).filter(l => (l.fields ?? []).some(f => f.type === 'spellRef')).flatMap(l => (l.fields ?? []).filter(f => f.type === 'flag'));
    const spellSelect = (label: string, key: Exclude<keyof TemplateTurnSpells, 'noteFields' | 'slots'>, options: { key: string; label?: CatalogEntry['label'] }[]) => (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">{label}
            <Select value={turnSpells?.[key] ?? NONE} disabled={readOnly || (key !== 'time' && !turnSpells)}
                onValueChange={v => save({ spells: key === 'time' ? (v === NONE ? undefined : { ...turnSpells, time: v }) : { ...turnSpells!, [key]: v === NONE ? undefined : v } })}>
                <SelectTrigger className="h-8" data-testid={`turn-spells-${key}`}><SelectValue /></SelectTrigger>
                <SelectContent>
                    <SelectItem value={NONE}>–</SelectItem>
                    {options.map(f => <SelectItem key={f.key} value={f.key}>{labelText(f.label, language) || f.key}</SelectItem>)}
                </SelectContent>
            </Select>
        </label>
    );
    const spellText = (label: string, value: string, save: (text: string) => void, placeholder: string, testId: string) => (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">{label}
            <Input className="h-8 font-mono" key={value} defaultValue={value} placeholder={placeholder} readOnly={readOnly || !turnSpells} onBlur={e => e.target.value.trim() !== value && save(e.target.value.trim())} data-testid={testId} />
        </label>
    );
    const words = (text: string) => text.split(',').map(x => x.trim()).filter(Boolean);
    const add = () => {
        let n = actions.length + 1;
        while (actions.some(a => a.key === `aktion_${n}`)) n++;
        save({ actions: [...actions, { key: `aktion_${n}`, label: setLabel(undefined, t('New action'), language) }] });
    };
    return (
        <div className="flex flex-col gap-2 rounded-md border p-3" data-testid="builder-turn">
            <span className="text-sm font-medium">{t('Turn in combat')}</span>
            <label className="flex max-w-sm flex-col gap-1 text-xs text-muted-foreground">{t('Distance per turn')}
                <div className="flex gap-1">
                    <Select value={speed?.value ?? NONE} onValueChange={v => save({ speed: v === NONE ? null : { value: v, unit: speed?.unit ?? 'm' } })} disabled={readOnly}>
                        <SelectTrigger className="h-8" data-testid="turn-speed"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value={NONE}>{t('none (distance only counted)')}</SelectItem>
                            {numbers.map(v => <SelectItem key={v.key} value={v.key}>{labelText(v.label, language) || v.key} ({v.key})</SelectItem>)}
                        </SelectContent>
                    </Select>
                    <Select value={speed?.unit ?? 'm'} onValueChange={v => speed && save({ speed: { ...speed, unit: v as 'm' | 'ft' } })} disabled={readOnly || !speed}>
                        <SelectTrigger className="h-8 w-20" data-testid="turn-speed-unit"><SelectValue /></SelectTrigger>
                        <SelectContent>
                            <SelectItem value="m">m</SelectItem>
                            <SelectItem value="ft">ft</SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </label>
            <label className="flex max-w-sm flex-col gap-1 text-xs text-muted-foreground">{t('Attacks per action (value)')}
                <Select value={template.combat?.attacks ?? NONE} onValueChange={v => save({ attacks: v === NONE ? undefined : v })} disabled={readOnly}>
                    <SelectTrigger className="h-8" data-testid="turn-attacks"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value={NONE}>{t('always one')}</SelectItem>
                        {numbers.map(v => <SelectItem key={v.key} value={v.key}>{labelText(v.label, language) || v.key} ({v.key})</SelectItem>)}
                    </SelectContent>
                </Select>
            </label>
            <span className="text-xs text-muted-foreground">{t('Once per turn')}</span>
            {actions.map((a, i) => (
                <div key={a.key} className="flex flex-wrap items-center gap-2" data-testid="turn-action" data-action={a.key}>
                    <IconField compact value={a.icon} readOnly={readOnly} onChange={icon => set(i, { icon: icon || undefined })} />
                    <Input className="h-8 w-44" aria-label={t('Label')} value={labelText(a.label, language)} readOnly={readOnly} onChange={e => set(i, { label: setLabel(a.label, e.target.value, language) })} />
                    <label className="flex items-center gap-2 text-xs"><Switch checked={!!a.anytime} disabled={readOnly} onCheckedChange={on => set(i, { anytime: on || undefined })} />{t('Also on the turns of others')}</label>
                    {!readOnly && <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={t('Remove')} onClick={() => save({ actions: actions.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></Button>}
                    <TurnOptionRows value={a.options ?? []} readOnly={readOnly} onChange={options => set(i, { options })} />
                </div>
            ))}
            {!readOnly && actions.length < 8 && <Button type="button" size="sm" variant="outline" className="self-start" onClick={add} data-testid="turn-action-add"><Plus className="mr-1 h-4 w-4" />{t('Add action')}</Button>}
            {template.spells && (
                <div className="grid gap-2 sm:grid-cols-3">
                    {spellSelect(t('Spell field: casting time'), 'time', spellFields.filter(f => f.type === 'text' || f.type === 'choice'))}
                    {spellSelect(t('Field: prepared'), 'prepared', preparedFields)}
                    {spellSelect(t('Spell field: level (0 = always ready)'), 'level', spellFields.filter(f => f.type === 'number'))}
                    {spellSelect(t('Spell field: spell attack (filled = attack)'), 'attackField', spellFields)}
                    {spellSelect(t('Value: spell attack bonus'), 'attackValue', numbers)}
                    {spellSelect(t('Check for spell attacks'), 'attackCheck', template.checks ?? [])}
                    {spellSelect(t('Spell field: saving throw'), 'saveField', spellFields)}
                    {spellSelect(t('Value: difficulty of the save'), 'saveValue', numbers)}
                    {spellSelect(t('Spell field: range'), 'rangeField', spellFields)}
                    {spellSelect(t('Spell field: dice (damage, healing)'), 'effectField', spellFields.filter(f => f.type === 'text'))}
                    {spellSelect(t('Spell field: kind of effect'), 'effectTypeField', spellFields)}
                    {spellSelect(t('Spell field: more dice per level'), 'scaleField', spellFields.filter(f => f.type === 'text'))}
                    {spellText(t('Level 0: steps of more dice (formula)'), turnSpells?.freeScale ?? '', v => save({ spells: { ...turnSpells!, freeScale: v || undefined } }), 'if(stufe >= 5, 1, 0)', 'turn-spells-freeScale')}
                    {spellText(t('Further columns (spell fields)'), (turnSpells?.noteFields ?? []).join(', '), v => save({ spells: { ...turnSpells!, noteFields: words(v).length ? words(v) : undefined } }), spellFields.slice(0, 2).map(f => f.key).join(', '), 'turn-spells-notes')}
                    {spellText(t('Spell slots (resource=level)'), (turnSpells?.slots ?? []).map(s => `${s.resource}=${s.level}`).join('; '), v => {
                        const slots = v.split(';').flatMap(part => { const [resource, ...level] = part.split('='); return resource.trim() && level.length ? [{ resource: resource.trim(), level: level.join('=').trim() }] : []; });
                        save({ spells: { ...turnSpells!, slots: slots.length ? slots : undefined } });
                    }, 'plaetze_1=1; plaetze_2=2', 'turn-spells-slots')}
                </div>
            )}
            <span className="text-xs text-muted-foreground">{t('The sheet block "In combat" sorts attacks, features and spells by these actions. A spell belongs to the action whose name its casting time starts with.')}</span>
            <span className="text-xs text-muted-foreground">{t('During a fight a bar below the map shows what is already used this turn. The distance is measured when the figure is moved (needs a map scale).')}</span>
        </div>
    );
}

/** Körpergrößen des Eintrags (z. B. Spezies): erste = Standard, mehrere = der Charakter wählt. Keine = Eintrag legt nichts fest. */
function SizeToggles({ value, readOnly, lang, onChange }: { value?: CatalogEntry['sizes']; readOnly: boolean; lang: Lang; onChange: (next: CatalogEntry['sizes']) => void }) {
    const { t } = useI18n();
    const current = value ?? [];
    const toggle = (size: typeof BODY_SIZES[number]) => {
        const next = current.includes(size) ? current.filter(s => s !== size) : [...current, size];
        onChange(next.length ? next : undefined);
    };
    return (
        <div className="flex flex-col gap-1" data-testid="catalog-entry-sizes">
            <span className="text-xs font-medium">{t('Body size')}</span>
            <div className="flex flex-wrap gap-1">
                {BODY_SIZES.map(size => {
                    const index = current.indexOf(size);
                    return (
                        <Button key={size} type="button" size="sm" variant={index >= 0 ? 'default' : 'outline'} className="h-7 px-2 text-xs" disabled={readOnly}
                            aria-pressed={index >= 0} onClick={() => toggle(size)} data-testid={`catalog-entry-size-${size}`}>
                            {BODY_SIZE_LABELS[size][lang === 'en' ? 'en' : 'de']}{index === 0 && current.length > 1 ? ` (${t('default')})` : ''}
                        </Button>
                    );
                })}
            </div>
            <span className="text-xs text-muted-foreground">{t('Used for the map. The first selected size is the default; with several, the character chooses. None selected: no size from this entry.')}</span>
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
                    <TurnToggles template={template} lang={lang} label={t('Costs in combat')} value={f.turn} readOnly={readOnly} onChange={turn => set(i, { turn })} testId="catalog-feature-turn" />
                    <TurnToggles template={template} lang={lang} label={t('Gives one more this turn')} value={f.extraTurn} readOnly={readOnly} onChange={extraTurn => set(i, { extraTurn })} testId="catalog-feature-extra-turn" />
                    <div className="grid gap-2 sm:grid-cols-[180px_minmax(0,1fr)]">
                        <EffectSelect value={f.effect} readOnly={readOnly} onChange={effect => set(i, { effect })} testId="catalog-feature-effect" />
                        <ChoiceEditor template={template} lang={lang} readOnly={readOnly} feature={f} onChange={changes => set(i, changes)} />
                    </div>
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

/** Kosten im Zug (Aktion, Bonusaktion …): Merkmal erscheint damit im Bogen-Bereich „Im Kampf“. */
function TurnToggles({ template, lang, label, value, readOnly, onChange, testId }: {
    template: GameTemplate; lang: Lang; label: string; value?: string[]; readOnly: boolean; onChange: (next?: string[]) => void; testId: string;
}) {
    const { actions } = turnRulesOf(template);
    const current = value ?? [];
    if (!actions.length) return null;
    const toggle = (key: string) => {
        const next = current.includes(key) ? current.filter(k => k !== key) : [...current, key];
        onChange(next.length ? next : undefined);
    };
    return (
        <div className="flex flex-col gap-1 text-xs text-muted-foreground" role="group" aria-label={label} data-testid={testId}>{label}
            <div className="flex flex-wrap gap-1">
                {actions.map(a => (
                    <Button key={a.key} type="button" size="sm" variant={current.includes(a.key) ? 'default' : 'outline'} className="h-7 px-2 text-xs" disabled={readOnly}
                        aria-pressed={current.includes(a.key)} onClick={() => toggle(a.key)}>{labelText(a.label, lang) || a.key}</Button>
                ))}
            </div>
        </div>
    );
}

/** Was jeder Charakter mit einer Aktion tun kann (z. B. Ausweichen), unabhängig von Merkmalen. */
function TurnOptionRows({ value, readOnly, onChange }: { value: TemplateTurnOption[]; readOnly: boolean; onChange: (next?: TemplateTurnOption[]) => void }) {
    const { t, language } = useI18n();
    const save = (next: TemplateTurnOption[]) => onChange(next.length ? next : undefined);
    const set = (i: number, changes: Partial<TemplateTurnOption>) => save(value.map((o, j) => (j === i ? { ...o, ...changes } : o)));
    return (
        <Collapsible className="w-full pl-2">
            <CollapsibleTrigger className="flex items-center gap-1 text-xs text-muted-foreground hover:underline" data-testid="turn-action-options">
                <ChevronDown className="h-3.5 w-3.5" />{t('Anyone can do this ({{count}})', { count: String(value.length) })}
            </CollapsibleTrigger>
            <CollapsibleContent className="mt-1 flex flex-col gap-1.5">
                {value.map((o, i) => {
                    const attacks = (patch: { match?: string[]; exclude?: string[] }) => {
                        const next = { ...(o.attacks ?? {}), ...patch };
                        if (!next.match?.length) delete next.match;
                        if (!next.exclude?.length) delete next.exclude;
                        // ohne Wörter, aber eingeschaltet = alle Waffen
                        set(i, { attacks: next });
                    };
                    return (
                        <div key={o.key} className="flex flex-col gap-1 rounded-md border border-dashed p-1.5" data-testid="turn-option-row">
                            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)_28px] items-center gap-1.5">
                                <Input className="h-8" aria-label={t('Label')} value={labelText(o.label, language)} readOnly={readOnly} onChange={e => set(i, { label: setLabel(o.label, e.target.value, language) })} />
                                <Input className="h-8" aria-label={t('Description')} placeholder={t('Description')} value={labelText(o.description, language)} readOnly={readOnly}
                                    onChange={e => set(i, { description: e.target.value ? setLabel(o.description, e.target.value, language) : undefined })} />
                                {!readOnly && <Button type="button" size="icon" variant="ghost" className="h-7 w-7" aria-label={t('Remove')} onClick={() => save(value.filter((_, j) => j !== i))}><X className="h-3.5 w-3.5" /></Button>}
                            </div>
                            <div className="grid grid-cols-[minmax(0,2fr)_auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-1.5">
                                <CsvInput value={o.rolls ?? []} readOnly={readOnly} label={t('Rolls')} placeholder={t('Rolls: entry:fertigkeiten:heimlichkeit, value:str')}
                                    testId="turn-option-rolls" onValue={v => set(i, { rolls: (v as string[]).length ? v as string[] : undefined })} />
                                <label className="flex items-center gap-1 text-xs text-muted-foreground" title={t('Show fitting equipped weapons as a hint')}>
                                    <Switch checked={!!o.attacks} disabled={readOnly} onCheckedChange={on => set(i, { attacks: on ? {} : undefined })} data-testid="turn-option-attacks" />{t('Weapons')}
                                </label>
                                {o.attacks ? (
                                    <>
                                        <CsvInput value={o.attacks.match ?? []} readOnly={readOnly} label={t('Weapon has one of the words')} placeholder={t('has: Light')}
                                            testId="turn-option-attacks-match" onValue={v => attacks({ match: v as string[] })} />
                                        <CsvInput value={o.attacks.exclude ?? []} readOnly={readOnly} label={t('Weapon has none of the words')} placeholder={t('not: Ammunition')}
                                            testId="turn-option-attacks-exclude" onValue={v => attacks({ exclude: v as string[] })} />
                                    </>
                                ) : <span className="col-span-2" />}
                            </div>
                        </div>
                    );
                })}
                {!readOnly && value.length < 40 && <Button type="button" size="sm" variant="ghost" className="h-7 self-start"
                    onClick={() => save([...value, { key: freshKey('option', value.map(o => o.key)), label: setLabel(undefined, t('New entry'), language) }])}><Plus className="mr-1 h-3.5 w-3.5" />{t('Add')}</Button>}
            </CollapsibleContent>
        </Collapsible>
    );
}

/** Wirkung: rechnet die App (aus den Modifikatoren abgeleitet) oder ausdrücklich teilweise/selbst anwenden. */
function EffectSelect({ value, readOnly, onChange, testId }: { value?: FeatureEffect; readOnly: boolean; onChange: (next?: FeatureEffect) => void; testId?: string }) {
    const { t } = useI18n();
    const labels: Record<FeatureEffect, string> = { auto: t('Calculated'), partial: t('Partly calculated'), manual: t('Apply yourself') };
    return (
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Effect')}
            <Select value={value ?? NONE} onValueChange={v => onChange(v === NONE ? undefined : v as FeatureEffect)} disabled={readOnly}>
                <SelectTrigger className="h-8" data-testid={testId}><SelectValue /></SelectTrigger>
                <SelectContent>
                    <SelectItem value={NONE}>{t('Automatic (from modifiers)')}</SelectItem>
                    {FEATURE_EFFECTS.map(e => <SelectItem key={e} value={e}>{labels[e]}</SelectItem>)}
                </SelectContent>
            </Select>
        </label>
    );
}

/** Kategorien eines Auswahl-Katalogs als Zeilen `schlüssel = Name`. */
function CategoriesField({ value, readOnly, lang, onChange }: { value?: TemplateCatalog['categories']; readOnly: boolean; lang: Lang; onChange: (next?: TemplateCatalog['categories']) => void }) {
    const [text, setText] = useState(() => (value ?? []).map(c => `${c.key} = ${labelText(c.label, lang)}`).join('\n'));
    const commit = (raw: string) => {
        const rows = raw.split('\n').map(line => line.split('=')).filter(([k]) => k?.trim())
            .map(([k, ...rest]) => {
                const key = k.trim().replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
                const old = value?.find(c => c.key === key);
                return { key, label: setLabel(old?.label, rest.join('=').trim() || key, lang) };
            }).filter(c => c.key);
        onChange(rows.length ? rows : undefined);
    };
    return <Textarea rows={3} className="font-mono text-xs" value={text} readOnly={readOnly} data-testid="catalog-categories"
        onChange={e => setText(e.target.value)} onBlur={() => commit(text)} placeholder={'herkunft = Herkunft\nkampfstil = Kampfstil'} />;
}

/**
 * Auswahl an einem Merkmal (z. B. Kampfstil aus dem Katalog „Talente“, Expertise mit eigenen Optionen) oder feste
 * Vergabe von Einträgen eines Auswahl-Katalogs (z. B. Hintergrund → Herkunftstalent).
 */
function ChoiceEditor({ template, lang, readOnly, feature, onChange }: {
    template: GameTemplate; lang: Lang; readOnly: boolean; feature: CatalogFeature; onChange: (changes: Partial<CatalogFeature>) => void;
}) {
    const { t } = useI18n();
    const pools = (template.catalogs ?? []).filter(c => c.pool);
    const mode = feature.choose ? 'choose' : feature.grant ? 'grant' : 'none';
    const choose = feature.choose;
    const setChoose = (changes: Partial<CatalogChoice>) => onChange({ choose: patch({ ...(choose ?? {}) } as CatalogChoice, changes) });
    const [optionsText, setOptionsText] = useState(() => (choose?.options ? JSON.stringify(choose.options, null, 2) : ''));
    const [optionsError, setOptionsError] = useState(false);
    return (
        <div className="flex flex-col gap-1.5 rounded-md border border-dashed p-2" data-testid="catalog-feature-choice">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Choice on this feature')}
                <Select value={mode} disabled={readOnly} onValueChange={v => onChange(v === 'choose'
                    ? { choose: { catalog: pools[0]?.key, count: '1' }, grant: undefined }
                    : v === 'grant' ? { grant: { catalog: pools[0]?.key ?? '', entries: [] }, choose: undefined } : { choose: undefined, grant: undefined })}>
                    <SelectTrigger className="h-8" data-testid="catalog-feature-choice-mode"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value="none">{t('none')}</SelectItem>
                        <SelectItem value="choose">{t('Character chooses')}</SelectItem>
                        <SelectItem value="grant" disabled={!pools.length}>{t('Grants fixed entries')}</SelectItem>
                    </SelectContent>
                </Select>
            </label>
            {choose && (
                <div className="grid gap-2 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Options from')}
                        <Select value={choose.catalog ?? NONE} disabled={readOnly} onValueChange={v => setChoose({ catalog: v === NONE ? undefined : v })}>
                            <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                            <SelectContent>
                                <SelectItem value={NONE}>{t('own options (JSON)')}</SelectItem>
                                {pools.map(c => <SelectItem key={c.key} value={c.key}>{labelText(c.label, lang) || c.key}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Label')}
                        <Input className="h-8" value={labelText(choose.label, lang)} readOnly={readOnly} onChange={e => setChoose({ label: e.target.value ? setLabel(choose.label, e.target.value, lang) : undefined })} />
                    </label>
                    {choose.catalog && (
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Only categories (comma-separated)')}
                            <Input className="h-8 font-mono" value={(choose.categories ?? []).join(', ')} readOnly={readOnly}
                                onChange={e => setChoose({ categories: e.target.value.split(',').map(x => x.trim()).filter(Boolean).length ? e.target.value.split(',').map(x => x.trim()).filter(Boolean) : undefined })} />
                        </label>
                    )}
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Count (formula)')}
                        <Input className="h-8 font-mono" value={choose.count ?? ''} placeholder="1" readOnly={readOnly} onChange={e => setChoose({ count: e.target.value || undefined })} />
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Same option at most')}
                        <Input className="h-8" type="number" min={1} value={choose.maxPer ?? 1} readOnly={readOnly} onChange={e => setChoose({ maxPer: Number(e.target.value) > 1 ? Number(e.target.value) : undefined })} />
                    </label>
                    <label className="flex items-center gap-1.5 self-end pb-1 text-sm">
                        <Switch checked={!!choose.optional} disabled={readOnly} onCheckedChange={on => setChoose({ optional: on || undefined })} />{t('optional')}
                    </label>
                    {!choose.catalog && (
                        <label className="flex flex-col gap-1 text-xs text-muted-foreground sm:col-span-2">{t('Options (JSON: list of entries with key, label, description, modifiers)')}
                            <Textarea rows={5} className={cn('font-mono text-xs', optionsError && 'border-destructive')} value={optionsText} readOnly={readOnly} data-testid="catalog-feature-options"
                                onChange={e => setOptionsText(e.target.value)}
                                onBlur={() => {
                                    if (!optionsText.trim()) { setOptionsError(false); setChoose({ options: undefined }); return; }
                                    try {
                                        const parsed = JSON.parse(optionsText);
                                        if (!Array.isArray(parsed)) throw new Error('array');
                                        setOptionsError(false); setChoose({ options: parsed as CatalogEntry[] });
                                    } catch { setOptionsError(true); }
                                }} />
                        </label>
                    )}
                </div>
            )}
            {feature.grant && (
                <div className="grid gap-2 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Catalog')}
                        <Select value={feature.grant.catalog || NONE} disabled={readOnly} onValueChange={v => onChange({ grant: { catalog: v === NONE ? '' : v, entries: [] } })}>
                            <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                            <SelectContent>{pools.map(c => <SelectItem key={c.key} value={c.key}>{labelText(c.label, lang) || c.key}</SelectItem>)}</SelectContent>
                        </Select>
                    </label>
                    <label className="flex flex-col gap-1 text-xs text-muted-foreground">{t('Entries (keys, comma-separated)')}
                        <Input className="h-8 font-mono" value={feature.grant.entries.join(', ')} readOnly={readOnly}
                            onChange={e => onChange({ grant: { ...feature.grant!, entries: e.target.value.split(',').map(x => x.trim()).filter(Boolean) } })} />
                    </label>
                </div>
            )}
        </div>
    );
}
