'use client';

import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Loader2 } from 'lucide-react';
import { labelText } from '@tavern/shared';
import { itemPackageSchema, type ItemPackage, type ItemPackageImportResult } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { importItemPackage } from '@/lib/data-service';
import { queryKeys, useGrimoire, useInvalidate, useItemPackage, useItemPackages, useTemplates } from '@/lib/queries';
import { Badge } from '@/components/ui/badge';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { EmptyScroll, PackageScroll } from '@/components/tavern/package-scroll';
import { JsonHelpButton } from '@/components/json-help';
import { ITEM_PACKAGE_EXAMPLE, ITEM_PACKAGE_ROWS } from '@/lib/json-examples';

/** Leerer Wert im Seltenheits-Feld = Seltenheit neu anlegen. */
const CREATE = '__create__';

/** Namensvergleich für „gleicher Name schon vorhanden“: Leerzeichen am Rand und Groß-/Kleinschreibung egal. */
const normName = (name: string | null | undefined) => (name ?? '').trim().toLocaleLowerCase();

/** Grundform aus der Beschreibung („Grundform: Langschwert, …“), sonst leer. */
const baseFormOf = (description: string | null | undefined) => /(?:^|\n)Grundform: ([^,.\n]+)/.exec(description ?? '')?.[1]?.trim() ?? '';

/** Wert in Kupfer für die Sortierung („400 GM“, „1 SM“), Zahlen unverändert; unbekannt = -1. */
const COIN: Record<string, number> = { km: 1, cp: 1, sm: 10, sp: 10, em: 50, ep: 50, gm: 100, gp: 100, pm: 1000, pp: 1000 };
function valueRank(value: string | number | null | undefined): number {
    if (typeof value === 'number') return value;
    const m = /([\d.,]+)\s*([a-z]+)?/i.exec(value ?? '');
    if (!m) return -1;
    const n = Number(m[1].replace(/\./g, '').replace(',', '.'));
    return Number.isFinite(n) ? n * (COIN[(m[2] ?? '').toLowerCase()] ?? 1) : -1;
}

type SortKey = 'name' | 'category' | 'rarity' | 'base' | 'value' | 'weight';
type StatusFilter = 'all' | 'selected' | 'deselected';
const ALL = '__all__';

/** Kennung eines Pakets wie im Backend (`key`, sonst aus dem Namen) – nur für die Anzeige „schon vorhanden“. */
function packageKeyOf(pkg: ItemPackage): string {
    if (pkg.key) return pkg.key;
    const name = labelText(pkg.meta.name, 'en') || labelText(pkg.meta.name, 'de');
    return name.toLowerCase().normalize('NFKD').replace(/[^\x00-\x7f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'package';
}

/**
 * Items aus einem Paket in ein Grimoire importieren: vorgefertigte Pakete (Schriftrollen) oder eigene JSON-Datei.
 * Vorschau: Anzahl, Items je Kategorie, Liste (Name, Kategorie), schon vorhandene Items. Seltenheiten des Pakets
 * werden vorhandenen zugeordnet (gleicher Name vorausgewählt) oder neu angelegt (Feld leer).
 * Auswahl per Haken je Item: schon importierte (gleiche ID) sind gesperrt, Items mit gleichem Namen wie ein vorhandenes
 * Rezept sind anfangs abgewählt.
 */
export function ImportItemsDialog({ grimoireId, grimoireName, open, onOpenChange }: {
    grimoireId: string;
    grimoireName: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    const { t, language } = useI18n();
    const invalidate = useInvalidate();
    const [source, setSource] = useState<'builtin' | 'upload'>('builtin');
    const [chosenKey, setChosenKey] = useState<string | null>(null);
    const [uploaded, setUploaded] = useState<{ pkg: ItemPackage; raw: unknown; file: string } | null>(null);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const [rarityChoice, setRarityChoice] = useState<Record<string, string>>({});
    const [categoryChoice, setCategoryChoice] = useState<Record<string, string>>({});
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [importing, setImporting] = useState(false);
    const [importError, setImportError] = useState<string | null>(null);
    const [result, setResult] = useState<ItemPackageImportResult | null>(null);
    const [search, setSearch] = useState('');
    const [categoryFilter, setCategoryFilter] = useState(ALL);
    const [rarityFilter, setRarityFilter] = useState(ALL);
    const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
    const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 } | null>(null);

    const packages = useItemPackages(open);
    // Ohne Auswahl liegt das erste Paket ausgerollt da
    const packageKey = chosenKey ?? packages.data?.[0]?.key ?? null;
    const builtin = useItemPackage(packageKey, open && source === 'builtin');
    const grimoire = useGrimoire(grimoireId, open);
    const templates = useTemplates(open);

    const pkg: ItemPackage | null = source === 'builtin' ? builtin.data ?? null : uploaded?.pkg ?? null;
    const rarities = grimoire.data?.rarities ?? [];
    const categories = grimoire.data?.categories ?? [];

    // Beim Öffnen zurücksetzen
    useEffect(() => {
        if (!open) return;
        setSource('builtin'); setChosenKey(null); setUploaded(null); setUploadError(null);
        setRarityChoice({}); setCategoryChoice({}); setSelected(new Set()); setImportError(null); setResult(null);
    }, [open]);

    // Beim Öffnen und bei jedem Paketwechsel Filter zurücksetzen (Kategorien/Seltenheiten gehören zum Paket)
    useEffect(() => {
        setSearch(''); setCategoryFilter(ALL); setRarityFilter(ALL); setStatusFilter('all'); setSort(null);
    }, [open, packageKey, source, uploaded]);

    const preview = useMemo(() => {
        if (!pkg) return null;
        const categoryName = new Map(pkg.categories.map(c => [c.key, c.name]));
        const perCategory = new Map<string, number>();
        for (const item of pkg.items) for (const c of item.categories) perCategory.set(c, (perCategory.get(c) ?? 0) + 1);
        const perRarity = new Map<string, number>();
        for (const item of pkg.items) if (item.rarity) perRarity.set(item.rarity, (perRarity.get(item.rarity) ?? 0) + 1);
        const key = packageKeyOf(pkg);
        const recipes = grimoire.data?.recipes ?? [];
        const existing = new Set(recipes.map(r => r.id));
        const names = new Set(recipes.map(r => normName(r.name)));
        const isPresent = (itemKey: string) => existing.has(`${key}--${itemKey}`);
        const rarityName = new Map(pkg.rarities.map(r => [r.key, r.name]));
        const rarityOrder = new Map(pkg.rarities.map((r, i) => [r.key, i]));
        const present = pkg.items.filter(item => isPresent(item.key)).length;
        return {
            categories: [...perCategory.entries()].map(([k, count]) => ({ key: k, name: categoryName.get(k) ?? k, count })),
            rarities: pkg.rarities.filter(r => perRarity.has(r.key)).map(r => ({ ...r, count: perRarity.get(r.key)! })),
            items: pkg.items.map(item => {
                const weight = item.systemValues?.fields?.gewicht ?? item.systemValues?.fields?.weight;
                return {
                    key: item.key, name: item.name, categories: item.categories.map(c => categoryName.get(c) ?? c).join(', '),
                    categoryKeys: item.categories,
                    search: `${item.name} ${item.aliases ?? ''}`.toLocaleLowerCase(),
                    rarityKey: item.rarity ?? null,
                    rarity: item.rarity ? rarityName.get(item.rarity) ?? item.rarity : '',
                    rarityRank: item.rarity ? rarityOrder.get(item.rarity) ?? 99 : -1,
                    base: baseFormOf(item.description),
                    value: item.value == null ? '' : String(item.value),
                    valueRank: valueRank(item.value),
                    weight: typeof weight === 'number' ? weight : null,
                    present: isPresent(item.key),
                    sameName: !isPresent(item.key) && names.has(normName(item.name)),
                };
            }),
            present,
            withSystemValues: pkg.items.filter(item => item.systemValues).length,
        };
    }, [pkg, grimoire.data?.recipes]);

    // Auswahl vorbelegen, sobald Paket und Grimoire da sind: alles außer schon importierten und Namensgleichen.
    // Nicht bei jedem Neuladen des Grimoires (z. B. Fenster-Fokus), sonst gingen Änderungen des Users verloren.
    const selectionFor = preview && grimoire.isSuccess && pkg ? `${packageKeyOf(pkg)}|${pkg.items.length}` : null;
    useEffect(() => {
        if (!selectionFor || !preview) return;
        setSelected(new Set(preview.items.filter(i => !i.present && !i.sameName).map(i => i.key)));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectionFor]);
    // Angezeigte Zeilen: Suche (Name + Aliase), Filter, Sortierung (dritter Klick = Paketreihenfolge)
    const shown = useMemo(() => {
        if (!preview) return [];
        const q = search.trim().toLocaleLowerCase();
        const list = preview.items.filter(i =>
            (!q || i.search.includes(q))
            && (categoryFilter === ALL || i.categoryKeys.includes(categoryFilter))
            && (rarityFilter === ALL || i.rarityKey === rarityFilter)
            && (statusFilter === 'all' || (statusFilter === 'selected') === (!i.present && selected.has(i.key))));
        if (!sort) return list;
        type Row = typeof list[number];
        const pick = (i: Row): string | number => {
            switch (sort.key) {
                case 'name': return i.name;
                case 'category': return i.categories;
                case 'rarity': return i.rarityRank;
                case 'base': return i.base;
                case 'value': return i.valueRank;
                case 'weight': return i.weight ?? -1;
            }
        };
        return [...list].sort((a, b) => {
            const x = pick(a), y = pick(b);
            const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), language);
            return (c || a.name.localeCompare(b.name, language)) * sort.dir;
        });
    }, [preview, search, categoryFilter, rarityFilter, statusFilter, sort, selected, language]);
    const shownSelectable = shown.filter(i => !i.present);
    const allSelected = shownSelectable.length > 0 && shownSelectable.every(i => selected.has(i.key));
    const someSelected = shownSelectable.some(i => selected.has(i.key));
    const setShown = (on: boolean) => setSelected(prev => {
        const next = new Set(prev);
        for (const i of shownSelectable) if (on) next.add(i.key); else next.delete(i.key);
        return next;
    });
    const hasBase = preview?.items.some(i => i.base) ?? false;
    const hasValue = preview?.items.some(i => i.value) ?? false;
    const hasWeight = preview?.items.some(i => i.weight != null) ?? false;
    const hasRarity = (preview?.rarities.length ?? 0) > 0;
    const sortBy = (key: SortKey) => setSort(prev => prev?.key !== key ? { key, dir: 1 } : prev.dir === 1 ? { key, dir: -1 } : null);
    const sortHead = (key: SortKey, label: string, right = false) => (
        <th className={`p-2 font-medium whitespace-nowrap ${right ? 'text-right' : 'text-left'}`} aria-sort={sort?.key === key ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
            <button type="button" className="inline-flex items-center gap-1 hover:underline" onClick={() => sortBy(key)} data-testid={`import-sort-${key}`}>
                {label}
                {sort?.key === key ? (sort.dir === 1 ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />) : <ArrowUpDown className="h-3 w-3 opacity-40" />}
            </button>
        </th>
    );
    const toggle = (itemKey: string, on: boolean) => setSelected(prev => {
        const next = new Set(prev);
        if (on) next.add(itemKey); else next.delete(itemKey);
        return next;
    });
    const sameNameCount = preview?.items.filter(i => i.sameName).length ?? 0;

    // Seltenheiten und Kategorien vorbelegen: vorhandene mit gleichem Namen, sonst neu anlegen
    const sameName = (a: string, b: string) => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();
    useEffect(() => {
        if (!preview) return;
        setRarityChoice(Object.fromEntries(preview.rarities.map(r => [r.key, rarities.find(x => sameName(x.name, r.name))?.id ?? CREATE])));
        setCategoryChoice(Object.fromEntries(preview.categories.map(c => [c.key, categories.find(x => sameName(x.name, c.name))?.id ?? CREATE])));
    }, [preview, rarities, categories]);

    const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
        setUploaded(null); setUploadError(null); setResult(null);
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            const raw = JSON.parse(await file.text());
            const parsed = itemPackageSchema.safeParse(raw);
            if (!parsed.success) {
                setUploadError(parsed.error.issues.slice(0, 3).map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join(' · '));
                return;
            }
            setUploaded({ pkg: parsed.data, raw, file: file.name });
        } catch {
            setUploadError(t('The file is not valid JSON.'));
        }
    };

    const templateName = pkg?.meta.templateId
        ? (templates.data ?? []).find(x => x.id === pkg.meta.templateId)?.name ?? pkg.meta.templateId
        : null;

    const runImport = async () => {
        if (!pkg) return;
        setImporting(true); setImportError(null);
        try {
            const toMap = (choice: Record<string, string>) => Object.fromEntries(Object.entries(choice).map(([k, v]) => [k, v === CREATE ? null : v]));
            const rarityMap = toMap(rarityChoice);
            const categoryMap = toMap(categoryChoice);
            const res = await importItemPackage(grimoireId, source === 'builtin'
                ? { packageKey: packageKey!, rarityMap, categoryMap, itemKeys: [...selected] }
                : { package: uploaded!.raw, rarityMap, categoryMap, itemKeys: [...selected] });
            setResult(res);
            await invalidate(queryKeys.grimoire(grimoireId), queryKeys.grimoires);
            toast({ title: t('Items imported'), description: t('{{created}} created, {{skipped}} skipped', { created: res.created, skipped: res.skipped }) });
        } catch (error) {
            setImportError(errorText(error) ?? t('Error'));
        } finally {
            setImporting(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[94vh] flex-col sm:max-w-[min(1320px,96vw)]" data-testid="import-items-dialog">
                <DialogHeader>
                    <DialogTitle className="font-headline text-2xl">{t('Import items into {{name}}', { name: grimoireName })}</DialogTitle>
                    <DialogDescription>{t('Choose a prepared package or upload your own JSON file. Items that already exist are skipped.')}</DialogDescription>
                </DialogHeader>

                <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
                    <div className="shrink-0">
                        <div className="tv-rolls" role="group" aria-label={t('Package')}>
                            {(packages.data ?? []).map(p => (
                                <button
                                    key={p.key} type="button" className="tv-roll" data-testid="item-package" data-package-key={p.key}
                                    aria-pressed={source === 'builtin' && packageKey === p.key}
                                    onClick={() => { setSource('builtin'); setChosenKey(p.key); setResult(null); setImportError(null); }}
                                >
                                    <PackageScroll packageKey={p.key} /><strong>{labelText(p.name, language)}</strong><span>{t('{{count}} items', { count: p.itemCount })}</span>
                                </button>
                            ))}
                            <button
                                type="button" className="tv-roll" data-testid="import-source-upload" aria-pressed={source === 'upload'}
                                onClick={() => { setSource('upload'); setResult(null); setImportError(null); }}
                            >
                                <EmptyScroll /><strong>{t('Own file')}</strong><span>JSON</span>
                            </button>
                        </div>
                        <div className="tv-plank" />
                    </div>

                    {source === 'upload' && (
                        <div className="space-y-1 px-1">
                            <div className="flex items-center gap-1">
                                <Label htmlFor="item-package-file">{t('JSON file')}</Label>
                                <JsonHelpButton
                                    title={t('Item package file')}
                                    intro={t('jsonhelp_item_intro')}
                                    rows={ITEM_PACKAGE_ROWS}
                                    example={ITEM_PACKAGE_EXAMPLE}
                                    fileName="beispiel-item-paket.json"
                                    testId="item-package-help"
                                />
                            </div>
                            <Input id="item-package-file" type="file" accept="application/json,.json" onChange={onFile} data-testid="item-package-file" />
                            {uploadError && <p className="text-sm font-medium text-destructive" role="alert">{uploadError}</p>}
                        </div>
                    )}

                    {source === 'builtin' && builtin.isFetching && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{t('Loading data...')}</p>}

                    {pkg && preview && (
                        <div className="tv-unroll grid gap-5 md:grid-cols-[340px_minmax(0,1fr)]" data-testid="import-preview">
                            <div className="space-y-4">
                                <div className="space-y-1">
                                    <h3 className="font-headline text-2xl font-bold">{labelText(pkg.meta.name, language)}</h3>
                                    {pkg.meta.description && <p className="text-sm text-muted-foreground">{labelText(pkg.meta.description, language)}</p>}
                                    <p className="text-sm">
                                        <span className="font-semibold" data-testid="import-item-count">{t('{{count}} items', { count: pkg.items.length })}</span>
                                        {templateName && preview.withSystemValues > 0 && <> · {t('System values for {{template}}', { template: templateName })}</>}
                                        {' · '}<span data-testid="import-selected-count">{t('{{selected}} of {{count}} selected', { selected: selected.size, count: pkg.items.length })}</span>
                                    </p>
                                    {preview.present > 0 && (
                                        <p className="text-sm text-amber-800 dark:text-amber-300" data-testid="import-present">{t('{{count}} items already exist in this grimoire and will be skipped.', { count: preview.present })}</p>
                                    )}
                                    {sameNameCount > 0 && (
                                        <p className="text-sm text-amber-800 dark:text-amber-300" data-testid="import-same-name">{t('{{count}} items have the same name as an existing item and are deselected.', { count: sameNameCount })}</p>
                                    )}
                                </div>

                                <div className="space-y-2" data-testid="import-category-map">
                                    <p className="font-headline text-lg font-bold">{t('Assign categories')}</p>
                                    {preview.categories.map(c => (
                                        <div key={c.key} className="grid grid-cols-[minmax(0,1fr)_10rem] items-center gap-3" data-testid={`import-category-${c.key}`}>
                                            <span className="text-sm">{c.name} <span className="text-muted-foreground">({c.count})</span></span>
                                            <Select value={categoryChoice[c.key] ?? CREATE} onValueChange={value => setCategoryChoice(prev => ({ ...prev, [c.key]: value }))}>
                                                <SelectTrigger aria-label={t('Category for "{{category}}"', { category: c.name })}><SelectValue /></SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value={CREATE}>{t('Create "{{category}}"', { category: c.name })}</SelectItem>
                                                    {categories.map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
                                                </SelectContent>
                                            </Select>
                                        </div>
                                    ))}
                                </div>

                                {preview.rarities.length > 0 && (
                                    <div className="space-y-2">
                                        <p className="font-headline text-lg font-bold">{t('Assign rarities')}</p>
                                        {preview.rarities.map(r => (
                                            <div key={r.key} className="grid grid-cols-[minmax(0,1fr)_10rem] items-center gap-3" data-testid={`import-rarity-${r.key}`}>
                                                <p className="text-sm">{t('{{count}} items are "{{rarity}}".', { count: r.count, rarity: r.name })}</p>
                                                <Select value={rarityChoice[r.key] ?? CREATE} onValueChange={value => setRarityChoice(prev => ({ ...prev, [r.key]: value }))}>
                                                    <SelectTrigger aria-label={t('Rarity for "{{rarity}}"', { rarity: r.name })}><SelectValue /></SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value={CREATE}>{t('Create "{{rarity}}"', { rarity: r.name })}</SelectItem>
                                                        {rarities.map(x => <SelectItem key={x.id} value={x.id}>{x.name}</SelectItem>)}
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        ))}
                                    </div>
                                )}
                                {pkg.meta.license && <p className="text-xs text-muted-foreground">{pkg.meta.license}</p>}
                            </div>

                            <div className="flex min-w-0 flex-col gap-2">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Input
                                        type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search')}
                                        aria-label={t('Search')} className="h-9 w-56" data-testid="import-search"
                                    />
                                    <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                                        <SelectTrigger className="h-9 w-48" aria-label={t('Category')} data-testid="import-filter-category"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value={ALL}>{t('All categories')}</SelectItem>
                                            {preview.categories.map(c => <SelectItem key={c.key} value={c.key}>{c.name}</SelectItem>)}
                                        </SelectContent>
                                    </Select>
                                    {hasRarity && (
                                        <Select value={rarityFilter} onValueChange={setRarityFilter}>
                                            <SelectTrigger className="h-9 w-44" aria-label={t('Rarity')} data-testid="import-filter-rarity"><SelectValue /></SelectTrigger>
                                            <SelectContent>
                                                <SelectItem value={ALL}>{t('All rarities')}</SelectItem>
                                                {preview.rarities.map(r => <SelectItem key={r.key} value={r.key}>{r.name}</SelectItem>)}
                                            </SelectContent>
                                        </Select>
                                    )}
                                    <Select value={statusFilter} onValueChange={value => setStatusFilter(value as StatusFilter)}>
                                        <SelectTrigger className="h-9 w-44" aria-label={t('Status')} data-testid="import-filter-status"><SelectValue /></SelectTrigger>
                                        <SelectContent>
                                            <SelectItem value="all">{t('All items')}</SelectItem>
                                            <SelectItem value="selected">{t('Only selected')}</SelectItem>
                                            <SelectItem value="deselected">{t('Only deselected')}</SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <div className="flex-1" />
                                    <Button type="button" variant="outline" size="sm" onClick={() => setShown(true)} disabled={!shownSelectable.length || allSelected} data-testid="import-select-shown">{t('Select shown')}</Button>
                                    <Button type="button" variant="outline" size="sm" onClick={() => setShown(false)} disabled={!someSelected} data-testid="import-deselect-shown">{t('Deselect shown')}</Button>
                                </div>
                                <div className="h-[60vh] overflow-auto rounded-md border bg-card md:h-[calc(94vh-17rem)] md:min-h-[24rem]">
                                    <table className="w-full text-sm" data-testid="import-item-list">
                                        <thead className="sticky top-0 z-10 bg-muted">
                                            <tr>
                                                <th className="w-8 p-2">
                                                    <Checkbox
                                                        checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                                                        onCheckedChange={on => setShown(on === true)}
                                                        disabled={!shownSelectable.length}
                                                        aria-label={t('Select all shown')}
                                                        data-testid="import-select-all"
                                                    />
                                                </th>
                                                {sortHead('name', t('Name'))}
                                                {sortHead('category', t('Categories'))}
                                                {hasRarity && sortHead('rarity', t('Rarity'))}
                                                {hasBase && sortHead('base', t('Base form'))}
                                                {hasValue && sortHead('value', t('Value'), true)}
                                                {hasWeight && sortHead('weight', t('Weight'), true)}
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {shown.map(item => {
                                                const on = !item.present && selected.has(item.key);
                                                return (
                                                    <tr
                                                        key={item.key}
                                                        className={`border-t ${on ? '' : 'text-muted-foreground'}`}
                                                        data-testid="import-item-row"
                                                        data-item-key={item.key}
                                                        data-selected={on}
                                                    >
                                                        <td className="p-2">
                                                            <Checkbox
                                                                checked={on}
                                                                disabled={item.present}
                                                                onCheckedChange={value => toggle(item.key, value === true)}
                                                                aria-label={t('Import "{{name}}"', { name: item.name })}
                                                            />
                                                        </td>
                                                        <td className="p-2">
                                                            <span className={on ? '' : 'line-through decoration-muted-foreground/50'}>{item.name}</span>
                                                            {item.present && <Badge variant="outline" className="ml-2 text-xs">{t('already imported')}</Badge>}
                                                            {item.sameName && <Badge variant="outline" className="ml-2 text-xs border-amber-500/60 text-amber-800 dark:text-amber-300">{t('same name exists')}</Badge>}
                                                        </td>
                                                        <td className="p-2">{item.categories}</td>
                                                        {hasRarity && <td className="p-2 whitespace-nowrap">{item.rarity}</td>}
                                                        {hasBase && <td className="p-2 whitespace-nowrap">{item.base || '–'}</td>}
                                                        {hasValue && <td className="p-2 whitespace-nowrap text-right">{item.value}</td>}
                                                        {hasWeight && <td className="p-2 whitespace-nowrap text-right">{item.weight == null ? '' : item.weight.toLocaleString(language)}</td>}
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                    {!shown.length && <p className="p-4 text-sm text-muted-foreground" data-testid="import-no-match">{t('No items match the filter.')}</p>}
                                </div>
                                <p className="text-xs text-muted-foreground" data-testid="import-shown-count">
                                    {t('Showing {{shown}} of {{count}} · {{selected}} selected', { shown: shown.length, count: pkg.items.length, selected: selected.size })}
                                </p>
                            </div>
                        </div>
                    )}

                    {importError && <p className="text-sm font-medium text-destructive" role="alert" data-testid="import-error">{importError}</p>}
                    {result && (
                        <p className="text-sm rounded-md border border-emerald-700/60 bg-emerald-600/15 p-3" role="status" data-testid="import-result">
                            {t('Imported: {{created}} new, {{skipped}} skipped, {{categories}} categories and {{rarities}} rarities created.', {
                                created: result.created, skipped: result.skipped, categories: result.categoriesCreated, rarities: result.raritiesCreated,
                            })}
                        </p>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>{t('Close')}</Button>
                    <Button onClick={runImport} disabled={!pkg || importing || !!result || selected.size === 0} data-testid="import-submit">
                        {importing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{selected.size > 0 && !result ? t('Import {{count}} items', { count: selected.size }) : t('Import')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
