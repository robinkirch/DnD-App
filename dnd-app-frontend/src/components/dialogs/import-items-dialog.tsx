'use client';

import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { FileJson, Loader2, PackageOpen } from 'lucide-react';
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

/** Leerer Wert im Seltenheits-Feld = Seltenheit neu anlegen. */
const CREATE = '__create__';

/** Namensvergleich für „gleicher Name schon vorhanden“: Leerzeichen am Rand und Groß-/Kleinschreibung egal. */
const normName = (name: string | null | undefined) => (name ?? '').trim().toLocaleLowerCase();

/** Kennung eines Pakets wie im Backend (`key`, sonst aus dem Namen) – nur für die Anzeige „schon vorhanden“. */
function packageKeyOf(pkg: ItemPackage): string {
    if (pkg.key) return pkg.key;
    const name = labelText(pkg.meta.name, 'en') || labelText(pkg.meta.name, 'de');
    return name.toLowerCase().normalize('NFKD').replace(/[^\x00-\x7f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'package';
}

/**
 * Items aus einem Paket in ein Grimoire importieren: vorgefertigte Pakete (Dropdown) oder eigene JSON-Datei.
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
    const [packageKey, setPackageKey] = useState<string | null>(null);
    const [uploaded, setUploaded] = useState<{ pkg: ItemPackage; raw: unknown; file: string } | null>(null);
    const [uploadError, setUploadError] = useState<string | null>(null);
    const [rarityChoice, setRarityChoice] = useState<Record<string, string>>({});
    const [categoryChoice, setCategoryChoice] = useState<Record<string, string>>({});
    const [selected, setSelected] = useState<Set<string>>(new Set());
    const [importing, setImporting] = useState(false);
    const [importError, setImportError] = useState<string | null>(null);
    const [result, setResult] = useState<ItemPackageImportResult | null>(null);

    const packages = useItemPackages(open);
    const builtin = useItemPackage(packageKey, open && source === 'builtin');
    const grimoire = useGrimoire(grimoireId, open);
    const templates = useTemplates(open);

    const pkg: ItemPackage | null = source === 'builtin' ? builtin.data ?? null : uploaded?.pkg ?? null;
    const rarities = grimoire.data?.rarities ?? [];
    const categories = grimoire.data?.categories ?? [];

    // Beim Öffnen zurücksetzen
    useEffect(() => {
        if (!open) return;
        setSource('builtin'); setPackageKey(null); setUploaded(null); setUploadError(null);
        setRarityChoice({}); setCategoryChoice({}); setSelected(new Set()); setImportError(null); setResult(null);
    }, [open]);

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
        const present = pkg.items.filter(item => isPresent(item.key)).length;
        return {
            categories: [...perCategory.entries()].map(([k, count]) => ({ key: k, name: categoryName.get(k) ?? k, count })),
            rarities: pkg.rarities.filter(r => perRarity.has(r.key)).map(r => ({ ...r, count: perRarity.get(r.key)! })),
            items: pkg.items.map(item => ({
                key: item.key, name: item.name, categories: item.categories.map(c => categoryName.get(c) ?? c).join(', '),
                present: isPresent(item.key),
                sameName: !isPresent(item.key) && names.has(normName(item.name)),
            })),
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
    const selectable = preview?.items.filter(i => !i.present) ?? [];
    const allSelected = selectable.length > 0 && selectable.every(i => selected.has(i.key));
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
            <DialogContent className="sm:max-w-[640px]" data-testid="import-items-dialog">
                <DialogHeader>
                    <DialogTitle className="font-headline">{t('Import items into {{name}}', { name: grimoireName })}</DialogTitle>
                    <DialogDescription>{t('Choose a prepared package or upload your own JSON file. Items that already exist are skipped.')}</DialogDescription>
                </DialogHeader>

                <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
                    <Tabs value={source} onValueChange={value => { setSource(value as 'builtin' | 'upload'); setResult(null); setImportError(null); }}>
                        <TabsList className="grid w-full grid-cols-2">
                            <TabsTrigger value="builtin" data-testid="import-source-builtin"><PackageOpen className="mr-2 h-4 w-4" />{t('Prepared packages')}</TabsTrigger>
                            <TabsTrigger value="upload" data-testid="import-source-upload"><FileJson className="mr-2 h-4 w-4" />{t('Own file')}</TabsTrigger>
                        </TabsList>
                    </Tabs>

                    {source === 'builtin' ? (
                        <div className="space-y-1">
                            <Label htmlFor="item-package">{t('Package')}</Label>
                            <Select value={packageKey ?? ''} onValueChange={value => { setPackageKey(value); setResult(null); }}>
                                <SelectTrigger id="item-package" data-testid="item-package-select"><SelectValue placeholder={t('Choose a package')} /></SelectTrigger>
                                <SelectContent>
                                    {(packages.data ?? []).map(p => (
                                        <SelectItem key={p.key} value={p.key}>
                                            {labelText(p.name, language)}{p.system ? ` · ${p.system}` : ''} · {t('{{count}} items', { count: p.itemCount })}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    ) : (
                        <div className="space-y-1">
                            <Label htmlFor="item-package-file">{t('JSON file')}</Label>
                            <Input id="item-package-file" type="file" accept="application/json,.json" onChange={onFile} data-testid="item-package-file" />
                            {uploadError && <p className="text-sm font-medium text-destructive" role="alert">{uploadError}</p>}
                        </div>
                    )}

                    {source === 'builtin' && builtin.isFetching && <p className="text-sm text-muted-foreground flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{t('Loading data...')}</p>}

                    {pkg && preview && (
                        <div className="space-y-4" data-testid="import-preview">
                            <div className="space-y-1">
                                {pkg.meta.description && <p className="text-sm text-muted-foreground">{labelText(pkg.meta.description, language)}</p>}
                                <p className="text-sm">
                                    <span className="font-semibold" data-testid="import-item-count">{t('{{count}} items', { count: pkg.items.length })}</span>
                                    {templateName && preview.withSystemValues > 0 && <> · {t('System values for {{template}}', { template: templateName })}</>}
                                    {' · '}<span data-testid="import-selected-count">{t('{{selected}} of {{count}} selected', { selected: selected.size, count: pkg.items.length })}</span>
                                </p>
                                {preview.present > 0 && (
                                    <p className="text-sm text-amber-600 dark:text-amber-400" data-testid="import-present">{t('{{count}} items already exist in this grimoire and will be skipped.', { count: preview.present })}</p>
                                )}
                                {sameNameCount > 0 && (
                                    <p className="text-sm text-amber-600 dark:text-amber-400" data-testid="import-same-name">{t('{{count}} items have the same name as an existing item and are deselected.', { count: sameNameCount })}</p>
                                )}
                            </div>

                            <div className="flex flex-wrap gap-2" data-testid="import-categories">
                                {preview.categories.map(c => <Badge key={c.key} variant="secondary">{c.name}: {c.count}</Badge>)}
                            </div>

                            <div className="rounded-md border p-3 space-y-2" data-testid="import-category-map">
                                <p className="text-sm font-medium">{t('Assign categories')}</p>
                                {preview.categories.map(c => (
                                    <div key={c.key} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2" data-testid={`import-category-${c.key}`}>
                                        <span className="text-sm truncate">{c.name} <span className="text-muted-foreground">({c.count})</span></span>
                                        <span className="text-muted-foreground text-sm">{t('becomes')}</span>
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

                            {preview.rarities.map(r => (
                                <div key={r.key} className="rounded-md border p-3 space-y-2" data-testid={`import-rarity-${r.key}`}>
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

                            <div className="rounded-md border max-h-60 overflow-y-auto">
                                <table className="w-full text-sm" data-testid="import-item-list">
                                    <thead className="sticky top-0 bg-muted">
                                        <tr>
                                            <th className="w-8 p-2">
                                                <Checkbox
                                                    checked={allSelected ? true : selected.size > 0 ? 'indeterminate' : false}
                                                    onCheckedChange={on => setSelected(on === true ? new Set(selectable.map(i => i.key)) : new Set())}
                                                    disabled={!selectable.length}
                                                    aria-label={t('Select all')}
                                                    data-testid="import-select-all"
                                                />
                                            </th>
                                            <th className="text-left p-2 font-medium">{t('Name')}</th><th className="text-left p-2 font-medium">{t('Categories')}</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {preview.items.map(item => {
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
                                                        {item.sameName && <Badge variant="outline" className="ml-2 text-xs border-amber-500/60 text-amber-700 dark:text-amber-400">{t('same name exists')}</Badge>}
                                                    </td>
                                                    <td className="p-2">{item.categories}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                            {pkg.meta.license && <p className="text-xs text-muted-foreground">{pkg.meta.license}</p>}
                        </div>
                    )}

                    {importError && <p className="text-sm font-medium text-destructive" role="alert" data-testid="import-error">{importError}</p>}
                    {result && (
                        <p className="text-sm rounded-md border border-emerald-600/40 bg-emerald-600/10 p-3" role="status" data-testid="import-result">
                            {t('Imported: {{created}} new, {{skipped}} skipped, {{categories}} categories and {{rarities}} rarities created.', {
                                created: result.created, skipped: result.skipped, categories: result.categoriesCreated, rarities: result.raritiesCreated,
                            })}
                        </p>
                    )}
                </div>

                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)}>{t('Close')}</Button>
                    <Button onClick={runImport} disabled={!pkg || importing || !!result || selected.size === 0} data-testid="import-submit">
                        {importing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t('Import')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
