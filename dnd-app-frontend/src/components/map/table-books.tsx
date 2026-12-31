'use client';

import { useLivePresence } from '@/lib/live/live-context';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { isCampaignDm, isSectionVisible, markdownSearchText, type Campaign, type Monster, type Note } from '@tavern/shared';
import { ArrowLeft, BookOpen, ExternalLink, MapPin, Search } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { handleImageError } from '@/lib/image-expiry';
import { thumbnailUrl } from '@/lib/image-url';
import { useDamageTypes, useMonsters, useNotes } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { RichText } from '@/components/refs/ref-editor';
import { BAR_BUTTON, DEFAULT_ZOOM, FloatingWindow, fitBox, isBox, isZoom, type Box } from '@/components/character/floating-window';
import monsterplaceholder from '../../images/monster_placeholder.png';

/** Bücher auf den Beistelltischen am Kartentisch. */
export const TABLE_BOOKS = ['notes', 'bestiary'] as const;
export type TableBookKind = (typeof TABLE_BOOKS)[number];

const MIN = { w: 260, h: 240 };

interface BookState { open: boolean; box: Box; zoom?: number; selected?: string | null }
type Stored = Record<TableBookKind, BookState>;

const storageKey = (campaignId: string, viewer: string) => `tavern-book-windows:${campaignId}:${viewer}`;

function defaults(): Stored {
    const w = window.innerWidth < 640 ? 280 : 340;
    const h = Math.min(560, window.innerHeight - 120);
    return {
        notes: { open: false, box: { x: Math.max(16, window.innerWidth - 2 * w - 40), y: 90, w, h } },
        bestiary: { open: false, box: { x: Math.max(16, window.innerWidth - w - 24), y: 110, w, h } },
    };
}

function load(key: string): Stored {
    const base = defaults();
    try {
        const raw = JSON.parse(localStorage.getItem(key) ?? 'null');
        if (!raw || typeof raw !== 'object') return base;
        const one = (kind: TableBookKind): BookState => {
            const s = raw[kind];
            if (!s || typeof s !== 'object') return base[kind];
            return {
                open: s.open === true,
                box: isBox(s.box) ? fitBox(s.box, MIN) : base[kind].box,
                zoom: isZoom(s.zoom) ? s.zoom : undefined,
                selected: typeof s.selected === 'string' ? s.selected : null,
            };
        };
        return { notes: one('notes'), bestiary: one('bestiary') };
    } catch { return base; }
}

/** Welche Bücher der Betrachter sieht (DM alle, Spieler nach den Reitern, die der DM freigibt). */
export function visibleBooks(campaign: Campaign, viewer: string): TableBookKind[] {
    if (!campaign.grimoireId) return [];
    if (isCampaignDm(campaign, viewer)) return [...TABLE_BOOKS];
    return TABLE_BOOKS.filter(kind => isSectionVisible(campaign.tabSettings, kind, viewer));
}

/** Offene Buch-Fenster je Kampagne und Betrachter, gemerkt im Browser. */
export function useTableBooks(campaignId: string, viewer: string) {
    const key = storageKey(campaignId, viewer);
    const [state, setState] = useState<Stored | null>(null);
    useEffect(() => { setState(load(key)); }, [key]);
    useEffect(() => { if (state) localStorage.setItem(key, JSON.stringify(state)); }, [key, state]);
    const update = useCallback((kind: TableBookKind, change: Partial<BookState>) =>
        setState(s => s && { ...s, [kind]: { ...s[kind], ...change } }), []);
    return { state, update, open: (kind: TableBookKind) => update(kind, { open: true }) };
}

/** Buch auf dem Beistelltisch (Tischeinheiten, füllt den Rahmen, den `MapCanvas` dafür setzt). */
export function TableBook({ kind, open, onOpen }: { kind: TableBookKind; open: boolean; onOpen: () => void }) {
    const { t } = useI18n();
    const label = kind === 'notes' ? t('Notes & books') : t('NPCs & monsters');
    return (
        <button type="button" onClick={onOpen} title={label} aria-label={label} aria-expanded={open}
            data-testid="map-table-book" data-book={kind} data-open={open}
            className={cn('tk-book block h-full w-full outline-none', `tk-book-${kind}`, kind === 'notes' ? 'tk-book-left' : 'tk-book-right', open && 'tk-book-lifted')} />
    );
}

/** Fenster der Bücher (Notizen & Bücher, NPCs & Monster): Liste mit Suche, Klick öffnet den Eintrag. Nur lesen. */
export function BookWindows({ campaign, books, state, update, z, onFocus }: {
    campaign: Campaign;
    books: TableBookKind[];
    state: Stored | null;
    update: (kind: TableBookKind, change: Partial<BookState>) => void;
    z?: (kind: TableBookKind) => number;
    onFocus?: (kind: TableBookKind) => void;
}) {
    if (!state) return null;
    return (
        <>
            {books.filter(kind => state[kind].open).map(kind => (
                <BookWindow key={kind} kind={kind} campaign={campaign} state={state[kind]} update={change => update(kind, change)}
                    z={z?.(kind)} onFocus={() => onFocus?.(kind)} />
            ))}
        </>
    );
}

interface Entry { id: string; title: string; subtitle: string; image: string | null; search: string; hidden?: boolean }

function BookWindow(props: Parameters<typeof BookWindowInner>[0]) {
    // Präsenz (nur der DM sieht das): offenes Buch am Kartentisch
    useLivePresence(`book:${props.kind}`, { book: props.kind });
    return <BookWindowInner {...props} />;
}

function BookWindowInner({ kind, campaign, state, update, z, onFocus }: {
    kind: TableBookKind;
    campaign: Campaign;
    state: BookState;
    update: (change: Partial<BookState>) => void;
    z?: number;
    onFocus: () => void;
}) {
    const { t } = useI18n();
    const notes = useNotes(campaign.id, kind === 'notes');
    const monsters = useMonsters(campaign.id, kind === 'bestiary');
    const damageTypes = useDamageTypes(campaign.id, kind === 'bestiary').data ?? [];
    const [term, setTerm] = useState('');
    const title = kind === 'notes' ? t('Notes & books') : t('NPCs & monsters');
    const loading = kind === 'notes' ? notes.isLoading : monsters.isLoading;

    const entries: Entry[] = useMemo(() => kind === 'notes'
        ? (notes.data ?? []).map((n: Note) => ({
            id: n.id, title: n.title, subtitle: [n.hidden ? t('DM only') : '', n.location, ...n.tags].filter(Boolean).join(' · '), image: n.image, hidden: !!n.hidden,
            search: `${n.title} ${n.location} ${n.tags.join(' ')} ${markdownSearchText(n.content)}`.toLowerCase(),
        }))
        : (monsters.data ?? []).map((m: Monster) => ({
            id: m.id, title: m.name, subtitle: [m.isNPC ? t('NPC') : t('Monster'), m.location].filter(Boolean).join(' · '), image: m.image ?? null,
            search: `${m.name} ${m.location ?? ''} ${markdownSearchText(m.description)}`.toLowerCase(),
        })), [kind, notes.data, monsters.data, t]);
    const shown = useMemo(() => {
        const q = term.trim().toLowerCase();
        return [...(q ? entries.filter(e => e.search.includes(q)) : entries)].sort((a, b) => a.title.localeCompare(b.title));
    }, [entries, term]);

    const note = kind === 'notes' ? notes.data?.find(n => n.id === state.selected) : undefined;
    const monster = kind === 'bestiary' ? monsters.data?.find(m => m.id === state.selected) : undefined;
    const selected = note ?? monster;
    const tab = kind === 'notes' ? 'notes' : 'bestiary';
    const campaignLink = `/campaigns/${encodeURIComponent(campaign.id)}?tab=${tab}`;

    const damage = (ids: number[] = []) => ids.map(id => damageTypes.find(d => d.id === id)).filter(Boolean).map(d => t(d!.name as any)).join(', ');

    return (
        <FloatingWindow box={state.box} onBox={box => update({ box })} min={MIN} zoom={state.zoom ?? DEFAULT_ZOOM} onZoom={zoom => update({ zoom })}
            label={title} testId="book-window" z={z} onFocus={onFocus} onClose={() => update({ open: false })}
            icon={<BookOpen className="h-4 w-4" />} title={<span data-book={kind}>{title}</span>}
            actions={<Link href={campaignLink} target={`tavern-campaign-${campaign.id}`} title={t('Open in the campaign')} aria-label={t('Open in the campaign')}
                className={BAR_BUTTON} data-testid="book-open-campaign"><ExternalLink className="h-3.5 w-3.5" /></Link>}
            header={
                <div className="flex items-center gap-1 border-b border-[#8d5a34]/30 bg-[#f6e3bd] px-1.5 py-1">
                    {selected ? (
                        <>
                            <button type="button" onClick={() => update({ selected: null })} aria-label={t('Back to the list')} title={t('Back to the list')}
                                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-[#8d5a34]/15" data-testid="book-back"><ArrowLeft className="h-4 w-4" /></button>
                            <span className="min-w-0 flex-1 truncate font-headline text-sm font-bold">{note?.title ?? monster?.name}</span>
                        </>
                    ) : (
                        <div className="relative flex-1">
                            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 opacity-60" />
                            <Input value={term} onChange={e => setTerm(e.target.value)} placeholder={t('Search')} aria-label={t('Search')}
                                className="h-7 border-[#8d5a34]/40 bg-[#fbf0d6] pl-7 text-sm" data-testid="book-search" />
                        </div>
                    )}
                </div>
            }>
            <div className="tk-book-text p-2" data-testid="book-window-body" data-book={kind}>
                {loading ? <Skeleton className="h-40 w-full" /> : selected ? (
                    <article className="flex flex-col gap-2" data-testid="book-detail">
                        {(note?.image || monster) && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={(note?.image ?? monster?.image) || monsterplaceholder.src} alt="" onError={handleImageError}
                                className="max-h-56 w-full rounded-md border border-[#8d5a34]/40 object-cover" />
                        )}
                        <h3 className="font-headline text-lg font-bold leading-tight">{note?.title ?? monster?.name}</h3>
                        {note?.hidden && <span className="self-start rounded-full bg-[#3a2716] px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#f6ecd2]" data-testid="book-dm-only">{t('DM only')}</span>}
                        {monster && (
                            <div className="flex flex-wrap gap-1 text-xs">
                                <span className="rounded bg-[#1f4e63] px-1.5 py-0.5 text-white">{monster.isNPC ? t('NPC') : t('Monster')}</span>
                                {monster.behavior && <span className="rounded border border-[#8d5a34]/50 px-1.5 py-0.5">{t(monster.behavior)}</span>}
                                {monster.hitPoints ? <span className="rounded border border-[#8a1c2b]/50 px-1.5 py-0.5 font-semibold text-[#8a1c2b]">{monster.hitPoints} {t('HP')}</span> : null}
                            </div>
                        )}
                        {(note?.location || monster?.location) && <p className="flex items-center gap-1 text-xs opacity-80"><MapPin className="h-3.5 w-3.5" />{note?.location || monster?.location}</p>}
                        {note && note.tags.length > 0 && <div className="flex flex-wrap gap-1 text-xs">{note.tags.map(tag => <span key={tag} className="rounded bg-[#8d5a34]/15 px-1.5 py-0.5">{tag}</span>)}</div>}
                        {(note?.content || monster?.description) && <RichText markdown={(note?.content ?? monster?.description) as string} refs={note?.refs ?? monster?.refs} />}
                        {monster && ([['Resistances', monster.resistances], ['Immunities', monster.immunities], ['Vulnerabilities', monster.vulnerabilities]] as const).map(([label, ids]) => {
                            const text = damage(ids);
                            return text ? <p key={label} className="text-xs"><span className="font-bold">{t(label)}:</span> {text}</p> : null;
                        })}
                    </article>
                ) : shown.length === 0 ? (
                    <p className="p-3 text-center text-sm opacity-80" data-testid="book-empty">{entries.length ? t('Nothing found.') : kind === 'notes' ? t('No notes yet.') : t('No creatures yet.')}</p>
                ) : (
                    <ul className="flex flex-col gap-1">
                        {shown.map(e => (
                            <li key={e.id}>
                                <button type="button" onClick={() => update({ selected: e.id })} data-testid="book-entry" data-name={e.title} data-hidden={e.hidden ? '' : undefined}
                                    className={cn('flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left hover:bg-[#8d5a34]/15', e.hidden && 'opacity-60')}>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src={e.image ? thumbnailUrl(e.image) : kind === 'bestiary' ? monsterplaceholder.src : '/table/book-notes-light.svg'} alt="" onError={handleImageError}
                                        className="h-9 w-9 shrink-0 rounded object-cover" />
                                    <span className="min-w-0">
                                        <span className="block truncate text-sm font-semibold">{e.title}</span>
                                        {e.subtitle && <span className="block truncate text-xs opacity-75">{e.subtitle}</span>}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </FloatingWindow>
    );
}
