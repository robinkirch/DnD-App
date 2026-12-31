'use client';

import { useMemo, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp, ChevronDown, GalleryVerticalEnd, LayoutGrid, Search, Table2, X, type LucideIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { useI18n } from '@/context/i18n-context';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { handleImageError } from '@/lib/image-expiry';
import { cn } from '@/lib/utils';

/** Gemeinsame Listen-Bausteine für Grimoire, Bestiarium, Notizen und Kampagnenprotokoll: Suche, Filter, Sortierung und drei Ansichten. */

/** `grid`: kleine Karten, `table`: Zeilen (beide mit geöffnetem Eintrag daneben), `detail`: große Karten mit allen Angaben. */
export type ListViewMode = 'grid' | 'table' | 'detail';
const MODES: ListViewMode[] = ['table', 'grid', 'detail'];
export interface ListViewOption { mode: ListViewMode; label: string; Icon: LucideIcon }
type SortValue = string | number | null | undefined;

export interface ListColumn<T> {
    key: string;
    label: string;
    cell: (item: T) => ReactNode;
    /** Sortierwert; fehlt er, ist die Spalte nicht sortierbar. Leere Werte stehen immer am Ende. */
    sort?: (item: T) => SortValue;
    className?: string;
}

export interface ListFilter<T> {
    key: string;
    label: string;
    /** Auswahl in dieser Reihenfolge; ohne Angabe alle vorkommenden Werte alphabetisch. */
    options?: { value: string; label: string; color?: string }[];
    values: (item: T) => string[];
}

interface ListOptions<T> {
    /** Schlüssel für die gemerkte Ansicht und Sortierung (je Gerät). */
    id: string;
    items: T[];
    columns: ListColumn<T>[];
    filters: ListFilter<T>[];
    matcher: (term: string) => (item: T) => boolean;
    /** Name der Reihenfolge ohne Sortierung. */
    defaultOrder?: string;
}

interface Stored { view: ListViewMode; sort: { key: string; desc: boolean } | null }

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const isEmpty = (value: SortValue) => value === null || value === undefined || value === '';

function readStored(id: string): Stored {
    try {
        const value = JSON.parse(localStorage.getItem(`tavern-list:${id}`) ?? '{}');
        return { view: MODES.includes(value.view) ? value.view : 'grid', sort: value.sort?.key ? { key: String(value.sort.key), desc: !!value.sort.desc } : null };
    } catch {
        return { view: 'grid', sort: null };
    }
}

export function useList<T>({ id, items, columns, filters, matcher, defaultOrder }: ListOptions<T>) {
    const [stored, setStored] = useState(() => readStored(id));
    const [search, setSearch] = useState('');
    const [selected, setSelected] = useState<Record<string, string[]>>({});

    const store = (patch: Partial<Stored>) => {
        const next = { ...stored, ...patch };
        setStored(next);
        try { localStorage.setItem(`tavern-list:${id}`, JSON.stringify(next)); } catch { /* Speicher gesperrt: gilt nur bis zum Neuladen */ }
    };

    const facets = useMemo(() => filters.map(filter => {
        const counts = new Map<string, number>();
        for (const item of items) for (const value of new Set(filter.values(item))) if (value) counts.set(value, (counts.get(value) ?? 0) + 1);
        const options = filter.options ?? [...counts.keys()].sort(collator.compare).map(value => ({ value, label: value }));
        const active = selected[filter.key] ?? [];
        return { ...filter, active, options: options.filter(o => counts.has(o.value) || active.includes(o.value)).map(o => ({ color: undefined, ...o, count: counts.get(o.value) ?? 0 })) };
    }), [filters, items, selected]);

    const sortColumn = columns.find(c => c.sort && c.key === stored.sort?.key);
    const desc = !!stored.sort?.desc;
    const visible = useMemo(() => {
        const matches = matcher(search.trim().toLowerCase());
        const result = items.filter(item => matches(item) && filters.every(f => {
            const active = selected[f.key];
            return !active?.length || f.values(item).some(v => active.includes(v));
        }));
        if (!sortColumn?.sort) return result;
        const value = sortColumn.sort;
        return result.sort((a, b) => {
            const [x, y] = [value(a), value(b)];
            if (isEmpty(x) || isEmpty(y)) return Number(isEmpty(x)) - Number(isEmpty(y));
            return (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y))) * (desc ? -1 : 1);
        });
    }, [items, filters, selected, search, matcher, sortColumn, desc]);

    return {
        columns, facets, search, setSearch, visible, defaultOrder,
        total: items.length,
        view: stored.view,
        setView: (view: ListViewMode) => store({ view }),
        sortKey: sortColumn?.key ?? null,
        desc,
        sortBy: (key: string | null, down = false) => store({ sort: key ? { key, desc: down } : null }),
        setFilter: (key: string, values: string[]) => setSelected(all => ({ ...all, [key]: values })),
        isFiltered: search.trim() !== '' || Object.values(selected).some(v => v.length > 0),
        reset: () => { setSearch(''); setSelected({}); },
    };
}

export type ListState<T> = ReturnType<typeof useList<T>>;

/** Leiste über der Liste: Suche, Filter, Sortierung, Trefferzahl und Ansicht. */
export function ListToolbar<T>({ list, placeholder, views, sortable = true }: {
    list: ListState<T>;
    placeholder: string;
    /** Ansichten; Standard: Tabelle, Raster, Detailraster. */
    views?: ListViewOption[];
    /** Sortierung anbieten. */
    sortable?: boolean;
}) {
    const { t } = useI18n();
    const shownViews = views ?? [
        { mode: 'table' as const, label: t('Table'), Icon: Table2 },
        { mode: 'grid' as const, label: t('Grid'), Icon: LayoutGrid },
        { mode: 'detail' as const, label: t('Detail grid'), Icon: GalleryVerticalEnd },
    ];
    const sortOptions = list.columns.filter(c => c.sort);
    const facets = list.facets.filter(f => f.options.length > 1 || f.active.length > 0);

    return (
        <section className="cr-pan cr-gap" data-testid="list-toolbar"><div className="cr-in flex flex-wrap items-center gap-2">
                <div className="relative min-w-0 flex-1 basis-60">
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input placeholder={placeholder} aria-label={placeholder} className="px-9" value={list.search} onChange={e => list.setSearch(e.target.value)} />
                    {list.search && (
                        <button type="button" onClick={() => list.setSearch('')} aria-label={t('Clear search')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground">
                            <X className="h-4 w-4" />
                        </button>
                    )}
                </div>
                {facets.map(facet => <FilterMenu key={facet.key} facet={facet} onChange={values => list.setFilter(facet.key, values)} />)}
                {sortable && (
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button type="button" variant="outline" data-testid="list-sort">
                                <ArrowDownUp className="mr-1.5 h-3.5 w-3.5" />
                                {sortOptions.find(c => c.key === list.sortKey)?.label ?? list.defaultOrder ?? t('Default order')}
                                {list.sortKey && (list.desc ? <ArrowDown className="ml-1 h-3.5 w-3.5" /> : <ArrowUp className="ml-1 h-3.5 w-3.5" />)}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start">
                            <DropdownMenuRadioGroup value={list.sortKey ? `${list.sortKey}:${list.desc}` : ''}
                                onValueChange={value => { const at = value.lastIndexOf(':'); list.sortBy(value ? value.slice(0, at) : null, value.endsWith(':true')); }}>
                                <DropdownMenuRadioItem value="">{list.defaultOrder ?? t('Default order')}</DropdownMenuRadioItem>
                                {sortOptions.flatMap(c => [false, true].map(down => (
                                    <DropdownMenuRadioItem key={`${c.key}:${down}`} value={`${c.key}:${down}`}>
                                        {c.label} {down ? <ArrowDown className="ml-1 h-3.5 w-3.5" aria-label={t('descending')} /> : <ArrowUp className="ml-1 h-3.5 w-3.5" aria-label={t('ascending')} />}
                                    </DropdownMenuRadioItem>
                                )))}
                            </DropdownMenuRadioGroup>
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
                {list.isFiltered && <Button type="button" size="sm" variant="ghost" onClick={list.reset} data-testid="list-reset"><X className="mr-1 h-3.5 w-3.5" />{t('Reset filters')}</Button>}
                <span className="ml-auto px-1 text-sm font-bold" aria-live="polite" data-testid="list-count">
                    {list.isFiltered ? t('{{shown}} of {{total}} entries', { shown: list.visible.length, total: list.total }) : t('{{total}} entries', { total: list.total })}
                </span>
                <TooltipProvider delayDuration={100}>
                    <div role="group" aria-label={t('View mode')} className="cr-seg">
                        {shownViews.map(({ mode, label, Icon }) => (
                            <Tooltip key={mode}>
                                <TooltipTrigger asChild>
                                    <button type="button" aria-label={label} aria-pressed={list.view === mode} onClick={() => list.setView(mode)} data-testid={`list-view-${mode}`}><Icon className="h-5 w-5" /></button>
                                </TooltipTrigger>
                                <TooltipContent>{label}</TooltipContent>
                            </Tooltip>
                        ))}
                    </div>
                </TooltipProvider>
        </div></section>
    );
}

function FilterMenu({ facet, onChange }: {
    facet: { key: string; label: string; active: string[]; options: { value: string; label: string; color?: string; count: number }[] };
    onChange: (values: string[]) => void;
}) {
    const { t } = useI18n();
    const [term, setTerm] = useState('');
    const { active, options } = facet;
    const shown = options.filter(o => o.label.toLowerCase().includes(term.trim().toLowerCase()));
    const first = options.find(o => o.value === active[0])?.label;

    return (
        <DropdownMenu onOpenChange={() => setTerm('')}>
            <DropdownMenuTrigger asChild>
                <Button type="button" variant={active.length ? 'secondary' : 'outline'} className={cn('max-w-64', active.length > 0 && 'ring-1 ring-primary')} data-testid={`list-filter-${facet.key}`}>
                    <span className="truncate">{facet.label}{active.length > 0 && `: ${first}${active.length > 1 ? ` +${active.length - 1}` : ''}`}</span>
                    <ChevronDown className="ml-1 h-3.5 w-3.5 shrink-0 opacity-60" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="max-h-[min(24rem,var(--radix-dropdown-menu-content-available-height))] min-w-52 max-w-80 overflow-y-auto">
                {options.length > 10 && (
                    // Tippen darf nicht die Buchstabensuche des Menüs auslösen
                    <Input value={term} onChange={e => setTerm(e.target.value)} onKeyDown={e => { if (!['Escape', 'ArrowDown', 'Tab'].includes(e.key)) e.stopPropagation(); }}
                        placeholder={t('Search')} aria-label={t('Search')} className="mb-1 h-8" />
                )}
                {shown.map(option => (
                    <DropdownMenuCheckboxItem key={option.value} checked={active.includes(option.value)} onSelect={e => e.preventDefault()}
                        onCheckedChange={on => onChange(on ? [...active, option.value] : active.filter(v => v !== option.value))}>
                        {option.color && <span className="mr-2 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: option.color }} />}
                        <span className="truncate">{option.label}</span>
                        <span className="ml-auto pl-4 text-xs text-muted-foreground">{option.count}</span>
                    </DropdownMenuCheckboxItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

const PAGE = 100;

/** Tabelle wie im Datei-Explorer: Klick auf den Spaltenkopf sortiert, Klick irgendwo in die Zeile öffnet den Eintrag. */
function ListTable<T>({ list, limit, current, rowKey, rowName, onOpen, actions }: {
    limit: number;
    /** Schlüssel des geöffneten Eintrags. */
    current?: string;
    list: ListState<T>;
    rowKey: (item: T) => string;
    rowName: (item: T) => string;
    onOpen: (item: T) => void;
    actions?: (item: T) => ReactNode;
}) {
    const { t } = useI18n();
    return (
        <section className="cr-pan" data-testid="list-table"><div className="cr-in">
            <Table>
                <TableHeader>
                    <TableRow>
                        {list.columns.map(column => {
                            const sorted = list.sortKey === column.key;
                            return (
                                <TableHead key={column.key} className={cn('h-10 px-3', column.className)} aria-sort={sorted ? (list.desc ? 'descending' : 'ascending') : undefined}>
                                    {column.sort ? (
                                        <button type="button" onClick={() => list.sortBy(column.key, sorted && !list.desc)} className={cn('flex items-center gap-1 hover:text-foreground', sorted && 'text-foreground')}>
                                            {column.label}{sorted && (list.desc ? <ArrowDown className="h-3.5 w-3.5" /> : <ArrowUp className="h-3.5 w-3.5" />)}
                                        </button>
                                    ) : column.label}
                                </TableHead>
                            );
                        })}
                        {actions && <TableHead className="h-10 w-20 px-3"><span className="sr-only">{t('Actions')}</span></TableHead>}
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {list.visible.slice(0, limit).map(item => {
                        const open = () => onOpen(item);
                        return (
                            <TableRow key={rowKey(item)} className="cr-trow" aria-current={rowKey(item) === current || undefined} onClick={open} data-testid="list-row" data-name={rowName(item)}>
                                {list.columns.map((column, index) => (
                                    <TableCell key={column.key} className={cn('px-3 py-2', column.className)}>
                                        {index === 0
                                            ? <button type="button" className="text-left" onClick={e => { e.stopPropagation(); open(); }}>{column.cell(item)}</button>
                                            : column.cell(item)}
                                    </TableCell>
                                ))}
                                {actions && <TableCell className="px-3 py-1" onClick={e => e.stopPropagation()}><div className="flex justify-end gap-1">{actions(item)}</div></TableCell>}
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </div></section>
    );
}

const WIDE = '(min-width: 900px)';
const watchWide = (changed: () => void) => { const query = window.matchMedia(WIDE); query.addEventListener('change', changed); return () => query.removeEventListener('change', changed); };
const isWide = () => window.matchMedia(WIDE).matches;

/**
 * Inhalt der Liste in der gewählten Ansicht, je 100 Einträge. Raster und Tabelle zeigen rechts den geöffneten Eintrag
 * (anfangs den ersten), auf schmalen Bildschirmen als Fenster.
 */
export function ListBody<T>({ list, rowKey, rowName, tile, detail, card, actions, opened, onOpen }: {
    list: ListState<T>;
    rowKey: (item: T) => string;
    rowName: (item: T) => string;
    /** Kleine Karte im Raster. */
    tile: (item: T) => ReactNode;
    /** Geöffneter Eintrag. */
    detail: (item: T) => ReactNode;
    /** Große Karte im Detailraster. */
    card: (item: T) => ReactNode;
    actions?: (item: T) => ReactNode;
    opened: string | null;
    onOpen: (key: string | null) => void;
}) {
    const { t } = useI18n();
    const [limit, setLimit] = useState(PAGE);
    const wide = useSyncExternalStore(watchWide, isWide, () => true);
    const items = list.visible.slice(0, limit);
    const more = list.visible.length > limit && (
        <div className="p-3 text-center">
            <Button type="button" className="cr-btn" onClick={() => setLimit(l => l + PAGE)} data-testid="list-more">{t('Show more')} ({list.visible.length - limit})</Button>
        </div>
    );

    if (list.view === 'detail') return <><div className="cr-big">{items.map(card)}</div>{more}</>;

    const chosen = list.visible.find(item => rowKey(item) === opened);
    const shown = chosen ?? (wide ? list.visible[0] : undefined);
    const current = shown && rowKey(shown);
    const open = (item: T) => onOpen(rowKey(item));
    return (
        <div className="cr-md">
            <div className="min-w-0">
                {list.view === 'table'
                    ? <ListTable list={list} limit={limit} current={current} rowKey={rowKey} rowName={rowName} onOpen={open} actions={actions} />
                    : (
                        <div className="cr-tiles">
                            {items.map(item => (
                                <button key={rowKey(item)} type="button" className="cr-pan cr-tile" aria-current={rowKey(item) === current || undefined} onClick={() => open(item)} data-testid="list-tile" data-name={rowName(item)}>
                                    <span className="cr-in">{tile(item)}</span>
                                </button>
                            ))}
                        </div>
                    )}
                {more}
            </div>
            {wide ? shown && (
                <aside className="cr-pan cr-leaf" data-testid="list-detail"><div className="cr-in" key={current}>{detail(shown)}</div></aside>
            ) : (
                <Dialog open={!!shown} onOpenChange={isOpen => !isOpen && onOpen(null)}>
                    <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto border-none bg-transparent p-0 shadow-none" aria-describedby={undefined} data-testid="list-detail">
                        <DialogTitle className="sr-only">{shown && rowName(shown)}</DialogTitle>
                        {shown && detail(shown)}
                    </DialogContent>
                </Dialog>
            )}
        </div>
    );
}

/** Inhalt einer kleinen Karte: Bild oder Symbol, Name, Merkmale, zwei Zeilen Text. */
export function TileContent({ image, fallback, color, name, meta, text, muted }: { image?: string; fallback: ReactNode; /** Rahmenfarbe (Seltenheit). */ color?: string | null; name: string; meta?: ReactNode; text?: ReactNode; /** Blass (z. B. vor Spielern verborgen). */ muted?: boolean }) {
    return (
        <>
            <span className={cn('cr-thumbnail', muted && 'opacity-50 grayscale')} style={color ? { '--rc': color } as CSSProperties : undefined}>
                {image ? <img src={image} alt="" loading="lazy" onError={handleImageError} /> : fallback}
            </span>
            <span className="min-w-0">
                <b className={cn(muted && 'opacity-60')}>{name}</b>
                {meta && <span className="cr-meta">{meta}</span>}
                {text && <span className="cr-clamp">{text}</span>}
            </span>
        </>
    );
}

/** Kleines Bild plus Name, erste Spalte der Tabellen. */
export function NameCell({ image, fallback, name, muted }: { image?: ReactNode; fallback: ReactNode; name: string; muted?: boolean }) {
    return (
        <span className={cn('flex items-center gap-3 font-semibold', muted && 'opacity-60')}>
            <span className={cn('flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded bg-muted text-muted-foreground', muted && 'grayscale')}>{image ?? fallback}</span>
            {name}
        </span>
    );
}
