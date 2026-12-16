'use client';

import { useMemo, useState } from 'react';
import { Check, ChevronDown, Download, Search } from 'lucide-react';
import { challengeValue, packageCreaturePresence } from '@tavern/shared';
import type { CreaturePackageContent, CreatureSummary } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { useCreaturePackage, useCreaturePackages, usePackageCreature } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { StatBlock } from './stat-block';

const FIELD = 'h-9 rounded-md border bg-background px-2 text-sm';

/** Monster-Paket in die Sammlung übernehmen: suchen, filtern, anhaken, Wertekasten vorab ansehen. Vorhandene sind markiert und gesperrt. */
export function PackageImport({ collection, onImport }: {
    collection: CreatureSummary[];
    onImport: (packageKey: string, creatureKeys: string[]) => Promise<void>;
}) {
    const { t, language: locale } = useI18n();
    const packages = useCreaturePackages().data;
    const [chosen, setChosen] = useState<string | null>(null);
    const key = chosen ?? packages?.[0]?.key ?? null;
    const content = useCreaturePackage(key).data;
    if (packages?.length === 0) return <p className="text-sm text-muted-foreground">{t('No monster package available.')}</p>;
    return (
        <div className="space-y-3" data-testid="creature-package-view">
            {packages && packages.length > 1 && (
                <select className={cn(FIELD, 'w-full')} value={key ?? ''} onChange={e => setChosen(e.target.value)} aria-label={t('Monster package')} data-testid="creature-package-select">
                    {packages.map(p => <option key={p.key} value={p.key}>{p.name[locale]}</option>)}
                </select>
            )}
            {content ? <PackageList key={content.key} content={content} collection={collection} onImport={onImport} /> : <Skeleton className="h-64 w-full" />}
        </div>
    );
}

function PackageList({ content, collection, onImport }: { content: CreaturePackageContent; collection: CreatureSummary[]; onImport: (packageKey: string, creatureKeys: string[]) => Promise<void> }) {
    const { t, language: locale } = useI18n();
    const [search, setSearch] = useState('');
    const [type, setType] = useState('');
    const [range, setRange] = useState({ from: '', to: '' });
    const [byChallenge, setByChallenge] = useState(false);
    const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
    const [preview, setPreview] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);

    const present = useMemo(() => {
        const isPresent = packageCreaturePresence(content.key, collection);
        return new Set(content.creatures.filter(isPresent).map(c => c.key));
    }, [content, collection]);
    const challenges = useMemo(() => [...new Set(content.creatures.map(c => c.cr))].sort((a, b) => challengeValue(a) - challengeValue(b)), [content]);
    const types = useMemo(() => Object.entries(content.types).map(([id, label]) => ({ id, label: label[locale] })).sort((a, b) => a.label.localeCompare(b.label, locale)), [content, locale]);

    const query = search.trim().toLowerCase();
    const shown = content.creatures.filter(c => (!type || c.type === type)
        && (!range.from || challengeValue(c.cr) >= challengeValue(range.from)) && (!range.to || challengeValue(c.cr) <= challengeValue(range.to))
        && `${c.name} ${c.nameEn}`.toLowerCase().includes(query));
    if (byChallenge) shown.sort((a, b) => challengeValue(a.cr) - challengeValue(b.cr) || a.name.localeCompare(b.name, 'de'));

    const free = shown.filter(c => !present.has(c.key)).map(c => c.key);
    const allPicked = free.length > 0 && free.every(k => picked.has(k));
    /** Auch zwischenzeitlich importierte (anderer Tab) zählen nicht mehr mit. */
    const keys = [...picked].filter(k => !present.has(k));
    const toggle = (list: string[], on: boolean) => setPicked(prev => {
        const next = new Set(prev);
        for (const k of list) { if (on) next.add(k); else next.delete(k); }
        return next;
    });
    const submit = () => {
        setBusy(true);
        void onImport(content.key, keys).then(() => setPicked(new Set()), () => undefined).finally(() => setBusy(false));
    };

    return (
        <>
            <p className="text-sm">{content.description[locale]} {t('Monsters you already have are marked and left as they are.')}</p>
            <div className="flex flex-wrap gap-2">
                <div className="relative min-w-40 flex-1"><Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input className="h-9 pl-8" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Name, also in English')} aria-label={t('Search monsters')} data-testid="creature-package-search" /></div>
                <select className={FIELD} value={type} onChange={e => setType(e.target.value)} aria-label={t('Creature type')} data-testid="creature-package-type">
                    <option value="">{t('All types')}</option>
                    {types.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
                </select>
                {(['from', 'to'] as const).map(side => (
                    <select key={side} className={FIELD} value={range[side]} onChange={e => setRange({ ...range, [side]: e.target.value })} data-testid={`creature-package-cr-${side}`}
                        aria-label={side === 'from' ? t('Challenge rating from') : t('Challenge rating to')}>
                        <option value="">{side === 'from' ? t('CR from') : t('CR to')}</option>
                        {challenges.map(cr => <option key={cr} value={cr}>{side === 'from' ? t('from CR {{cr}}', { cr }) : t('to CR {{cr}}', { cr })}</option>)}
                    </select>
                ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <label className="flex cursor-pointer items-center gap-2 font-semibold">
                    <input type="checkbox" className="h-4 w-4 accent-primary" checked={allPicked} disabled={free.length === 0} onChange={e => toggle(free, e.target.checked)} data-testid="creature-package-all" />
                    {free.length === 0 && shown.length > 0 ? t('All shown are already in the collection') : t('Select all {{count}} shown', { count: free.length })}
                </label>
                <button type="button" className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground" onClick={() => setByChallenge(v => !v)} data-testid="creature-package-sort">
                    {byChallenge ? t('Sort by name') : t('Sort by challenge rating')}
                </button>
            </div>
            <ul className="space-y-0.5" data-testid="creature-package-list" data-count={shown.length}>
                {shown.map(c => {
                    const has = present.has(c.key);
                    const open = preview === c.key;
                    return (
                        <li key={c.key} className="[contain-intrinsic-size:auto_2.4rem] [content-visibility:auto]" data-testid="creature-package-row" data-key={c.key} data-present={has || undefined}>
                            <div className={cn('flex items-center gap-1 rounded-md border px-2', picked.has(c.key) && !has ? 'border-primary/60 bg-primary/10' : 'border-transparent hover:bg-muted/50')}>
                            <label className={cn('flex min-h-9 min-w-0 flex-1 items-center gap-2 text-sm', has ? 'text-muted-foreground' : 'cursor-pointer')}>
                                {has ? <Check className="h-4 w-4 shrink-0" aria-hidden />
                                    : <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={picked.has(c.key)} onChange={e => toggle([c.key], e.target.checked)} />}
                                <span className="min-w-0 flex-1 truncate"><b className="font-semibold">{c.name}</b>
                                    {c.nameEn !== c.name && <span className="ml-1.5 hidden text-xs text-muted-foreground lg:inline">{c.nameEn}</span>}</span>
                                {has && <span className="shrink-0 text-xs">{t('In the collection')}</span>}
                                <span className="hidden w-24 shrink-0 truncate text-xs text-muted-foreground sm:block">{content.types[c.type]?.[locale]}</span>
                                <span className="w-14 shrink-0 text-right text-xs tabular-nums">{t('CR {{cr}}', { cr: c.cr })}</span>
                            </label>
                            <Button size="icon" variant="ghost" className="h-8 w-8 shrink-0" onClick={() => setPreview(open ? null : c.key)} aria-expanded={open} title={t('Show stat block')}
                                aria-label={t('Show the stat block of {{name}}', { name: c.name })} data-testid="creature-package-preview"><ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} /></Button>
                            </div>
                            {open && <Preview packageKey={content.key} creatureKey={c.key} />}
                        </li>
                    );
                })}
            </ul>
            {shown.length === 0 && <p className="text-sm text-muted-foreground">{t('No monster found.')}</p>}
            <p className="text-[0.7rem] leading-snug text-muted-foreground">{content.license}</p>
            <div className="sticky bottom-0 flex justify-end border-t bg-background py-2">
                <Button disabled={keys.length === 0 || busy} onClick={submit} data-testid="creature-package-submit"><Download className="mr-1 h-4 w-4" />
                    {keys.length === 0 ? t('Nothing selected') : keys.length === 1 ? t('Add 1 monster') : t('Add {{count}} monsters', { count: keys.length })}</Button>
            </div>
        </>
    );
}

function Preview({ packageKey, creatureKey }: { packageKey: string; creatureKey: string }) {
    const creature = usePackageCreature(packageKey, creatureKey).data;
    return (
        <div className="mb-2 ml-6 mr-1 rounded-md border bg-card p-3" data-testid="creature-package-detail">
            {creature ? <StatBlock creature={creature} /> : <Skeleton className="h-64 w-full" />}
        </div>
    );
}
