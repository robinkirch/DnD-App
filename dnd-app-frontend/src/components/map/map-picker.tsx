'use client';

import './tool-rail.css';
import './map-picker.css';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown, EyeOff, Folder, ImagePlus, Lock, ScrollText, Search } from 'lucide-react';
import type { LivePresenceEntry, MapInfo } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { thumbnailUrl } from '@/lib/image-url';
import { handleImageError } from '@/lib/image-expiry';
import { cn } from '@/lib/utils';

/** Ordner der Kartenauswahl: ein Questbrett oder (`boardId` null) alle Karten ohne Brett. */
export interface MapFolder { boardId: string | null; name: string; maps: MapInfo[] }

/**
 * Karten nach Questbrettern (alphabetisch) ordnen. Eine Karte an mehreren Brettern steht in jedem Ordner, leere Ordner entfallen.
 * Karten, deren Bretter der Betrachter nicht kennt, gelten als nicht zugeordnet.
 */
export function mapFolders(maps: MapInfo[], boards: { id: string; cityName: string }[], unassigned: string): MapFolder[] {
    const known = new Set(boards.map(b => b.id));
    return [
        ...[...boards].sort((a, b) => a.cityName.localeCompare(b.cityName, undefined, { numeric: true })).map(b => ({ boardId: b.id, name: b.cityName, maps: maps.filter(m => m.questBoardIds.includes(b.id)) })),
        { boardId: null, name: unassigned, maps: maps.filter(m => !m.questBoardIds.some(id => known.has(id))) },
    ].filter(folder => folder.maps.length > 0);
}

/** Suche: passt der Ordnername, bleiben alle seine Karten. */
export function searchFolders(folders: MapFolder[], text: string): MapFolder[] {
    const wanted = text.trim().toLowerCase();
    if (!wanted) return folders;
    return folders
        .map(f => f.boardId !== null && f.name.toLowerCase().includes(wanted) ? f : { ...f, maps: f.maps.filter(m => m.name.toLowerCase().includes(wanted)) })
        .filter(f => f.maps.length > 0);
}

const keyOf = (folder: MapFolder) => folder.boardId ?? '';
const PANEL_WIDTH = 410;
const PANEL_MARGIN = 12;

function Thumb({ map }: { map: MapInfo }) {
    return (
        <span className="mp-thumb">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {map.image && <img src={thumbnailUrl(map.image)} alt="" loading="lazy" onError={handleImageError} />}
        </span>
    );
}

/** Kartenauswahl: Knopf mit der offenen Karte, Klick klappt die Ordner auf. */
export function MapPicker({ maps, boards, currentId, presenceByMap, isDm, onChoose, onAdd }: {
    maps: MapInfo[];
    /** Questbretter, die der Betrachter sehen darf (leer = Liste ohne Ordner). */
    boards: { id: string; cityName: string }[];
    currentId: string | null;
    presenceByMap: Map<string, LivePresenceEntry[]>;
    /** Spieler öffnen gesperrte Karten nicht. */
    isDm: boolean;
    onChoose: (mapId: string) => void;
    /** Nur DM */
    onAdd?: () => void;
}) {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    const [search, setSearch] = useState('');
    // Von Hand auf- oder zugeklappte Ordner; sonst ist der mit der offenen Karte offen
    const [toggled, setToggled] = useState<Record<string, boolean>>({});
    const [place, setPlace] = useState<CSSProperties>({});
    const root = useRef<HTMLDivElement>(null);
    const trigger = useRef<HTMLButtonElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const panelId = useId();

    const current = maps.find(m => m.id === currentId) ?? null;
    const folders = useMemo(() => mapFolders(maps, boards, t('Not assigned')), [maps, boards, t]);
    const shown = searchFolders(folders, search);
    const homes = folders.filter(f => f.maps.some(m => m.id === currentId));
    const flat = folders.length === 1 && folders[0].boardId === null;
    const isOpen = (folder: MapFolder) => !!search.trim() || (toggled[keyOf(folder)] ?? folder === homes[0]);

    const show = (next: boolean) => { setOpen(next); if (next) setSearch(''); };
    const close = () => { setOpen(false); trigger.current?.focus(); };

    // Im Fenster halten: nicht über den rechten Rand, nicht höher als der Platz darunter
    useLayoutEffect(() => {
        if (!open) return;
        const measure = () => {
            const box = trigger.current?.getBoundingClientRect();
            if (!box) return;
            const width = Math.min(PANEL_WIDTH, window.innerWidth - 2 * PANEL_MARGIN);
            setPlace({
                left: Math.min(0, window.innerWidth - PANEL_MARGIN - width - box.left),
                maxHeight: Math.max(320, Math.min(720, window.innerHeight - box.bottom - 2 * PANEL_MARGIN)),
            });
        };
        measure();
        window.addEventListener('resize', measure);
        return () => window.removeEventListener('resize', measure);
    }, [open]);

    useEffect(() => {
        if (!open) return;
        // Auf Touch-Geräten bleibt die Tastatur zu
        if (window.matchMedia('(pointer: fine)').matches) root.current?.querySelector('input')?.focus({ preventScroll: true });
        const row = list.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
        // Nur scrollen, wenn die offene Karte sonst nicht zu sehen wäre
        if (row && list.current) {
            const hiddenBelow = row.getBoundingClientRect().bottom - list.current.getBoundingClientRect().bottom;
            if (hiddenBelow > 0) list.current.scrollTop += hiddenBelow + 60;
        }
        // `capture`: die Karte hält Zeiger-Ereignisse an
        const outside = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
        document.addEventListener('pointerdown', outside, true);
        return () => document.removeEventListener('pointerdown', outside, true);
    }, [open]);

    return (
        <div ref={root} className="mp" data-tour="map-list" onKeyDown={e => { if (open && e.key === 'Escape') { e.stopPropagation(); close(); } }}>
            <button ref={trigger} type="button" className="mp-open" onClick={() => show(!open)} aria-expanded={open} aria-controls={open ? panelId : undefined} title={t('Choose a map')} data-testid="map-picker">
                {current && <Thumb map={current} />}
                <span className="mp-name">
                    <b className="font-headline" data-testid="map-title">{current?.name ?? t('Choose a map')}</b>
                    {!flat && homes.length > 0 && <small>{homes.map(f => f.name).join(', ')}</small>}
                </span>
                {current?.locked && <Lock role="img" aria-label={t('Locked for players')} />}
                {current?.hidden && <EyeOff role="img" aria-label={t('Hidden from players')} />}
                <ChevronDown className="mp-chevron" aria-hidden />
            </button>
            {open && (
                <div id={panelId} className="tr-panel mp-panel" style={place} role="group" aria-label={t('Maps')} data-testid="map-picker-panel">
                    <label className="mp-find">
                        <Search aria-hidden />
                        <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search maps')} aria-label={t('Search maps')} data-testid="map-search" />
                    </label>
                    <div ref={list} className="mp-list">
                        {shown.length === 0 && <p className="tr-soft px-2 py-4">{t('No map with this name.')}</p>}
                        {shown.map(folder => {
                            const unfolded = flat || isOpen(folder);
                            return (
                                <div key={keyOf(folder)} data-testid="map-folder" data-folder-name={folder.name}>
                                    {!flat && (
                                        <button type="button" className="mp-folder" aria-expanded={unfolded} disabled={!!search.trim()} data-testid="map-folder-toggle"
                                            onClick={() => setToggled(prev => ({ ...prev, [keyOf(folder)]: !unfolded }))}>
                                            {folder.boardId === null ? <Folder aria-hidden /> : <ScrollText aria-hidden />}
                                            <b>{folder.name}</b>
                                            {!unfolded && <Avatars people={folder.maps.flatMap(m => presenceByMap.get(m.id) ?? [])} />}
                                            <span className="mp-count">{folder.maps.length}</span>
                                            <ChevronDown className="mp-chevron" aria-hidden />
                                        </button>
                                    )}
                                    {unfolded && (
                                        <div className={cn('mp-rows', !flat && 'is-inset')}>
                                            {folder.maps.map(m => (
                                                <button key={m.id} type="button" className={cn('mp-row', (m.hidden || m.locked) && 'is-hidden')} aria-pressed={m.id === currentId} disabled={m.locked && !isDm}
                                                    title={m.locked && !isDm ? t('Locked by the DM') : m.name}
                                                    onClick={() => { onChoose(m.id); close(); }} data-testid="map-card" data-map-name={m.name}>
                                                    <Thumb map={m} />
                                                    <b>{m.name}</b>
                                                    <Avatars people={presenceByMap.get(m.id) ?? []} />
                                                    {m.locked && <Lock role="img" aria-label={isDm ? t('Locked for players') : t('Locked by the DM')} />}
                                                    {m.hidden && <EyeOff role="img" aria-label={t('Hidden from players')} />}
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    {onAdd && (
                        <div className="mp-foot">
                            <button type="button" className="tr-btn" onClick={() => { setOpen(false); onAdd(); }} data-testid="map-add"><ImagePlus />{t('Add map')}</button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

/** Kleine Bilder der Anwesenden einer Karte. */
export function Avatars({ people, withNames = false }: { people: LivePresenceEntry[]; withNames?: boolean }) {
    if (people.length === 0) return null;
    return (
        <span className="flex shrink-0 items-center -space-x-1.5">
            {people.slice(0, 6).map(p => (
                <span key={p.username} title={p.name} data-testid="map-presence-avatar" data-username={p.username}
                    className={cn('flex h-6 w-6 items-center justify-center overflow-hidden rounded-full border-2 bg-muted text-[10px] font-bold', p.isDm ? 'border-amber-500' : 'border-background')}>
                    {p.image
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={thumbnailUrl(p.image)} alt="" className="h-full w-full object-cover" onError={handleImageError} />
                        : p.name.slice(0, 1).toUpperCase()}
                </span>
            ))}
            {withNames && <span className="pl-3 text-sm">{people.map(p => p.name).join(', ')}</span>}
        </span>
    );
}
