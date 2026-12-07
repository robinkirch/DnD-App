'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Eye, EyeOff, ImagePlus, Map as MapIcon, Pencil, ScrollText, Settings2, Star, StarOff, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { DEFAULT_MARKER_COLOR, DEFAULT_STROKE_COLOR, MAP_PRESENCE_HEARTBEAT_SECONDS, MAP_STAMPS, isCampaignDm, type Campaign, type MapStamp } from '@tavern/shared';
import type { MapMarker, MapMarkerInput, MapMarkerUpdate, MapPresenceEntry, MapStroke } from '@tavern/shared/schemas';
import type { Quest } from '@/lib/types';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { errorText } from '@/lib/api-error';
import { thumbnailUrl } from '@/lib/image-url';
import { handleImageError } from '@/lib/image-expiry';
import { queryKeys, useInvalidate, useMapMarkers, useMapPresence, useMapStrokes, useMaps, useQuestboards } from '@/lib/queries';
import {
    clearMapStrokes, createMap, createMapMarker, createMapStroke, deleteMap, deleteMapMarker, eraseMapStrokes, reportMapPresence, updateMap, updateMapMarker, updateMapSettings,
} from '@/lib/data-service';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { MapCanvas, type MapCanvasHandle } from './map-canvas';
import { MapFormDialog, PlayerStampsDialog } from './map-dialogs';
import { MarkerPanel } from './marker-panel';
import { DrawToolbar } from './draw-toolbar';
import type { MapTool, PenSettings } from './drawing';
import { MapQuestList } from './quest-list';
import { STAMP_LABELS, StampIcon } from './stamps';

const storageKey = (campaignId: string) => `tavern-map:${campaignId}`;
const readStored = (campaignId: string) => { try { return localStorage.getItem(storageKey(campaignId)); } catch { return null; } };
const writeStored = (campaignId: string, mapId: string) => { try { localStorage.setItem(storageKey(campaignId), mapId); } catch { /* egal */ } };

/**
 * Reiter „Karte“: mehrere Karten je Kampagne, jeder wählt selbst. Der DM kann eine Karte für alle hervorheben
 * (Spieler springen dorthin), Karten verbergen, Spieler-Stempel festlegen. Avatare zeigen, wer auf welcher Karte ist.
 * Mit Questbrettern verknüpfte Karten zeigen deren Aufträge zum Markieren. Live-Stand per regelmäßiger Abfrage, bis die Live-Updates kommen.
 */
export function MapTab({ campaign, onOpenQuestboard, focus }: {
    campaign: Campaign;
    /** Fehlt, wenn der DM die Questbretter für diesen Spieler ausblendet. */
    onOpenQuestboard?: (boardId: string, questId?: string) => void;
    /** Von außen gewählte Karte, optional mit der Markierung eines Auftrags (`at` erlaubt dasselbe Ziel erneut). */
    focus?: { id: string; questId?: string; at: number } | null;
}) {
    const { t } = useI18n();
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const invalidate = useInvalidate();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const isDm = !!user && isCampaignDm(campaign, user.username);
    const campaignId = campaign.id;

    const mapsQuery = useMaps(campaignId, true, true);
    const maps = mapsQuery.data?.maps ?? [];
    const highlightedMapId = mapsQuery.data?.highlightedMapId ?? null;
    const playerStamps = mapsQuery.data?.playerStamps ?? [];
    const allowedStamps: MapStamp[] = isDm ? [...MAP_STAMPS] : playerStamps;

    const [currentId, setCurrentId] = useState<string | null>(null);
    const [selectedMarker, setSelectedMarker] = useState<string | null>(null);
    const [formOpen, setFormOpen] = useState<'create' | 'edit' | null>(null);
    const [stampsOpen, setStampsOpen] = useState(false);
    const canvas = useRef<MapCanvasHandle>(null);

    // Auswahl: hervorgehobene Karte, sonst zuletzt gewählte, sonst erste
    useEffect(() => {
        if (maps.length === 0) { setCurrentId(null); return; }
        setCurrentId(prev => {
            if (prev && maps.some(m => m.id === prev)) return prev;
            const stored = readStored(campaignId);
            return highlightedMapId ?? (stored && maps.some(m => m.id === stored) ? stored : maps[0].id);
        });
    }, [maps, highlightedMapId, campaignId]);

    // Neue Hervorhebung durch den DM → Spieler springen dorthin
    const lastHighlight = useRef<string | null | undefined>(undefined);
    useEffect(() => {
        if (!mapsQuery.isSuccess) return;
        const previous = lastHighlight.current;
        lastHighlight.current = highlightedMapId;
        if (previous === undefined || isDm || !highlightedMapId || previous === highlightedMapId) return;
        setCurrentId(highlightedMapId);
        const name = maps.find(m => m.id === highlightedMapId)?.name ?? '';
        toast({ title: t('The DM is showing a map'), description: name });
    }, [highlightedMapId, mapsQuery.isSuccess, isDm, maps, t]);

    const current = maps.find(m => m.id === currentId) ?? null;
    const choose = (mapId: string) => { setCurrentId(mapId); setSelectedMarker(null); writeStored(campaignId, mapId); };

    // Sprung von außen (Questbrett): Karte wählen, danach die Markierung des Auftrags auswählen
    const [pendingQuest, setPendingQuest] = useState<string | null>(null);
    useEffect(() => {
        if (!focus || !maps.some(m => m.id === focus.id)) return;
        choose(focus.id);
        setPendingQuest(focus.questId ?? null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focus, mapsQuery.isSuccess]);

    // Präsenz: Lebenszeichen solange der Reiter offen ist, beim Verlassen abmelden
    useEffect(() => {
        if (!currentId) return;
        const beat = () => { if (!document.hidden) reportMapPresence(campaignId, currentId).catch(() => {}); };
        beat();
        const timer = setInterval(beat, MAP_PRESENCE_HEARTBEAT_SECONDS * 1000);
        return () => clearInterval(timer);
    }, [campaignId, currentId]);
    useEffect(() => () => { reportMapPresence(campaignId, null).catch(() => {}); }, [campaignId]);
    const presence = useMapPresence(campaignId, maps.length > 0);
    const presenceByMap = useMemo(() => {
        const byMap = new Map<string, MapPresenceEntry[]>();
        for (const entry of presence.data ?? []) byMap.set(entry.mapId, [...(byMap.get(entry.mapId) ?? []), entry]);
        return byMap;
    }, [presence.data]);

    // Markierungen
    const markersQuery = useMapMarkers(campaignId, currentId);
    const markers = markersQuery.data ?? [];
    const marker = markers.find(m => m.id === selectedMarker) ?? null;
    useEffect(() => {
        if (!pendingQuest || !markersQuery.isSuccess) return;
        const target = markers.find(m => m.ref?.type === 'quest' && m.ref.id === pendingQuest);
        if (target) setSelectedMarker(target.id);
        setPendingQuest(null);
    }, [pendingQuest, markers, markersQuery.isSuccess]);

    // Verknüpfte Questbretter und ihre Aufträge
    const questboards = useQuestboards(campaignId, true);
    const hasQuestboards = !!onOpenQuestboard;
    const linkedBoards = useMemo(
        () => (hasQuestboards ? questboards.data ?? [] : []).filter(b => current?.questBoardIds.includes(b.id)),
        [questboards.data, current?.questBoardIds, hasQuestboards],
    );
    const markersKey = currentId ? queryKeys.mapMarkers(campaignId, currentId) : null;
    const setMarkers = useCallback((update: (list: MapMarker[]) => MapMarker[]) => {
        if (markersKey) queryClient.setQueryData<MapMarker[]>(markersKey, old => update(old ?? []));
    }, [queryClient, markersKey]);
    const failed = useCallback((error: unknown) => {
        toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        if (markersKey) invalidate(markersKey);
    }, [invalidate, markersKey, t]);

    const place = async (stamp: MapStamp, point: { x: number; y: number }, extra?: Pick<MapMarkerInput, 'label' | 'ref'>) => {
        if (!currentId) return;
        try {
            const created = await createMapMarker(campaignId, currentId, { type: stamp, ...point, label: t(STAMP_LABELS[stamp]), color: DEFAULT_MARKER_COLOR, ...extra });
            setMarkers(list => [...list, created]);
            setSelectedMarker(created.id);
            invalidate(queryKeys.maps(campaignId));
        } catch (error) { failed(error); }
    };
    const change = async (markerId: string, patch: MapMarkerUpdate) => {
        if (!currentId) return;
        setMarkers(list => list.map(m => (m.id === markerId ? { ...m, ...patch, ref: m.ref } as MapMarker : m)));
        try {
            const saved = await updateMapMarker(campaignId, currentId, markerId, patch);
            setMarkers(list => list.map(m => (m.id === markerId ? saved : m)));
        } catch (error) { failed(error); }
    };
    const remove = (target: MapMarker) => showConfirm(
        t('Delete marker'), t('Really delete the marker "{{name}}"?', { name: target.label || t(STAMP_LABELS[target.type]) }), t('Marker deleted'),
        async () => {
            await deleteMapMarker(campaignId, target.mapId, target.id);
            setMarkers(list => list.filter(m => m.id !== target.id));
            setSelectedMarker(null);
            invalidate(queryKeys.maps(campaignId));
        },
    );

    // Zeichnungen: jeder malt und radiert (auch fremde Striche), „Alles löschen“ nur der DM.
    // Eigene, noch nicht vom Server gelieferte Striche und lokal radierte IDs werden mit dem Serverstand verrechnet –
    // so kann eine regelmäßige Abfrage einen gerade gemalten Strich nie wieder verschwinden lassen.
    const [tool, setTool] = useState<MapTool>('move');
    const [pen, setPen] = useState<PenSettings>({ color: DEFAULT_STROKE_COLOR, width: 'medium' });
    // Eigene Striche dieser Sitzung (für „Rückgängig“); noch nicht gespeicherte mit vorläufiger ID `tmp-…`
    const [myStrokes, setMyStrokes] = useState<string[]>([]);
    const [localStrokes, setLocalStrokes] = useState<MapStroke[]>([]);
    const [hiddenStrokes, setHiddenStrokes] = useState<Set<string>>(() => new Set());
    const erasedTemps = useRef(new Set<string>());
    useEffect(() => { setMyStrokes([]); setLocalStrokes([]); setHiddenStrokes(new Set()); erasedTemps.current.clear(); }, [currentId]);
    const strokesQuery = useMapStrokes(campaignId, currentId);
    // Gespeicherte Striche, die der Server schon liefert, braucht es lokal nicht mehr (sonst blieben sie sichtbar,
    // wenn jemand anderes sie radiert)
    useEffect(() => {
        const server = strokesQuery.data;
        if (!server) return;
        const known = new Set(server.map(s => s.id));
        setLocalStrokes(list => (list.some(s => known.has(s.id)) ? list.filter(s => !known.has(s.id)) : list));
    }, [strokesQuery.data]);
    const strokes = useMemo(() => {
        const server = strokesQuery.data ?? [];
        const known = new Set(server.map(s => s.id));
        return [...server, ...localStrokes.filter(s => !known.has(s.id))].filter(s => !hiddenStrokes.has(s.id));
    }, [strokesQuery.data, localStrokes, hiddenStrokes]);
    const strokesKey = currentId ? queryKeys.mapStrokes(campaignId, currentId) : null;
    const drawFailed = useCallback((error: unknown) => {
        toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        if (strokesKey) invalidate(strokesKey);
    }, [invalidate, strokesKey, t]);
    const hide = (ids: string[], hidden: boolean) => setHiddenStrokes(prev => {
        const next = new Set(prev);
        for (const id of ids) { if (hidden) next.add(id); else next.delete(id); }
        return next;
    });
    const draw = async (points: number[]) => {
        if (!currentId) return;
        const mapId = currentId;
        const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setMyStrokes(ids => [...ids, tempId]);
        setLocalStrokes(list => [...list, { id: tempId, mapId, color: pen.color, width: pen.width, points, creatorName: '', mine: true, createdAt: Date.now() }]);
        try {
            const saved = await createMapStroke(campaignId, mapId, { color: pen.color, width: pen.width, points });
            setLocalStrokes(list => list.map(s => (s.id === tempId ? saved : s)));
            if (erasedTemps.current.delete(tempId)) {
                // Schon wieder radiert/zurückgenommen, bevor der Server geantwortet hat
                hide([saved.id], true);
                setMyStrokes(ids => ids.filter(id => id !== tempId));
                await eraseMapStrokes(campaignId, mapId, [saved.id]).catch(drawFailed);
                return;
            }
            setMyStrokes(ids => ids.map(id => (id === tempId ? saved.id : id)));
        } catch (error) {
            setMyStrokes(ids => ids.filter(id => id !== tempId));
            setLocalStrokes(list => list.filter(s => s.id !== tempId));
            drawFailed(error);
        }
    };
    const erase = async (ids: string[]) => {
        if (!currentId) return;
        const real = ids.filter(id => !id.startsWith('tmp-'));
        for (const id of ids) if (id.startsWith('tmp-')) erasedTemps.current.add(id);
        hide(ids, true);
        setMyStrokes(list => list.filter(id => !ids.includes(id)));
        if (real.length === 0) return;
        try {
            await eraseMapStrokes(campaignId, currentId, real);
        } catch (error) {
            hide(real, false);
            drawFailed(error);
        }
    };
    const undo = () => {
        const present = myStrokes.filter(id => strokes.some(s => s.id === id));
        const lastId = present[present.length - 1];
        if (lastId) void erase([lastId]);
        else setMyStrokes([]);
    };
    const clearAll = () => current && showConfirm(
        t('Clear all drawings'), t('Really delete all drawings on the map "{{name}}"? This cannot be undone.', { name: current.name }), t('Drawings deleted'),
        async () => {
            await clearMapStrokes(campaignId, current.id);
            hide(strokes.map(s => s.id), true);
            setMyStrokes([]);
            setLocalStrokes([]);
            if (strokesKey) await invalidate(strokesKey);
        },
    );

    // Stempel aus der Leiste ziehen (Klick ohne Ziehen = in die Mitte der sichtbaren Karte)
    const [ghost, setGhost] = useState<{ stamp: MapStamp; x: number; y: number } | null>(null);
    const onStampDown = (event: ReactPointerEvent<HTMLButtonElement>, stamp: MapStamp, extra?: Pick<MapMarkerInput, 'label' | 'ref'>) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const start = { x: event.clientX, y: event.clientY };
        let moved = false;
        const move = (e: PointerEvent) => {
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) moved = true;
            if (moved) setGhost({ stamp, x: e.clientX, y: e.clientY });
        };
        const up = (e: PointerEvent) => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            setGhost(null);
            const point = moved ? canvas.current?.pointAt(e.clientX, e.clientY) : canvas.current?.center();
            if (point) void place(stamp, point, extra);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    // Aufträge als Markierung: Fragezeichen (sonst erster erlaubter Stempel), Text = Auftrag, Verweis auf den Auftrag
    const questStamp: MapStamp | undefined = allowedStamps.includes('question') ? 'question' : allowedStamps[0];
    const questExtra = (quest: Quest) => ({ label: quest.name.slice(0, 60), ref: { type: 'quest' as const, id: quest.id } });
    const onQuestDown = (event: ReactPointerEvent<HTMLButtonElement>, quest: Quest) => { if (questStamp) onStampDown(event, questStamp, questExtra(quest)); };
    const onQuestKey = (quest: Quest) => { const p = canvas.current?.center(); if (p && questStamp) void place(questStamp, p, questExtra(quest)); };

    // DM-Aktionen an der Karte
    const saveMap = async (input: { name: string; image?: string; hidden?: boolean; questBoardIds: string[] }) => {
        if (formOpen === 'edit' && current) {
            await updateMap(campaignId, current.id, { name: input.name, questBoardIds: input.questBoardIds, ...(input.image ? { image: input.image } : {}) });
        } else {
            const created = await createMap(campaignId, { name: input.name, image: input.image!, hidden: input.hidden, questBoardIds: input.questBoardIds });
            choose(created.id);
        }
        await invalidate(queryKeys.maps(campaignId));
    };
    const run = async (action: () => Promise<unknown>, success?: string) => {
        try {
            await action();
            await invalidate(queryKeys.maps(campaignId));
            if (success) toast({ title: success });
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        }
    };
    const toggleHighlight = () => current && run(
        () => updateMapSettings(campaignId, { highlightedMapId: highlightedMapId === current.id ? null : current.id }),
        highlightedMapId === current.id ? t('Highlight removed') : t('Map highlighted for everyone'),
    );
    const toggleHidden = () => current && run(() => updateMap(campaignId, current.id, { hidden: !current.hidden }), current.hidden ? t('Map is visible to players') : t('Map is hidden from players'));
    const removeMap = () => current && showConfirm(
        t('Delete map'), t('Really delete the map "{{name}}" with all its markers?', { name: current.name }), t('Map deleted'),
        async () => { await deleteMap(campaignId, current.id); setCurrentId(null); await invalidate(queryKeys.maps(campaignId)); },
    );

    if (mapsQuery.isPending) return <Skeleton className="h-[480px] w-full rounded-lg" />;

    if (maps.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed py-16 text-center" data-testid="map-empty">
                <MapIcon className="h-10 w-10 text-muted-foreground" />
                <h3 className="font-headline text-2xl">{t('No maps yet')}</h3>
                <p className="max-w-md text-muted-foreground">{isDm ? t('Upload a map. Players then see it here and can mark places on it.') : t('The DM has not uploaded a map yet.')}</p>
                {isDm && <Button onClick={() => setFormOpen('create')} data-testid="map-add"><ImagePlus className="mr-2 h-4 w-4" />{t('Add map')}</Button>}
                <MapFormDialog campaignId={campaignId} open={formOpen !== null} onOpenChange={open => !open && setFormOpen(null)} map={null} onSubmit={saveMap} />
            </div>
        );
    }

    return (
        <div className="space-y-4" data-testid="map-tab">
            {/* Kartenauswahl mit Präsenz */}
            <div className="flex gap-3 overflow-x-auto pb-1" data-tour="map-list">
                {maps.map(m => {
                    const here = presenceByMap.get(m.id) ?? [];
                    return (
                        <button key={m.id} type="button" onClick={() => choose(m.id)} data-testid="map-card" data-map-name={m.name} aria-pressed={m.id === currentId}
                            className={cn('group relative w-40 shrink-0 overflow-hidden rounded-lg border text-left transition', m.id === currentId ? 'border-primary ring-2 ring-primary/40' : 'hover:border-primary/60')}>
                            <div className="relative h-24 bg-muted">
                                {m.image && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={thumbnailUrl(m.image)} alt="" className="h-full w-full object-cover" onError={handleImageError} />
                                )}
                                {m.id === highlightedMapId && <span className="absolute left-1 top-1 flex items-center gap-1 rounded bg-amber-500 px-1.5 text-xs font-bold text-black" data-testid="map-highlighted"><Star className="h-3 w-3" />{t('Shown')}</span>}
                                {m.hidden && <span className="absolute right-1 top-1 rounded bg-black/70 p-1 text-white" title={t('Hidden from players')}><EyeOff className="h-3 w-3" /></span>}
                            </div>
                            <div className="flex items-center justify-between gap-1 p-2">
                                <span className="truncate text-sm font-semibold">{m.name}</span>
                                <Avatars people={here} />
                            </div>
                        </button>
                    );
                })}
                {isDm && (
                    <button type="button" onClick={() => setFormOpen('create')} data-testid="map-add"
                        className="flex w-32 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-sm text-muted-foreground hover:border-primary hover:text-foreground">
                        <ImagePlus className="h-6 w-6" />{t('Add map')}
                    </button>
                )}
            </div>

            {current && (
                <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                            <h3 className="font-headline text-2xl" data-testid="map-title">{current.name}</h3>
                            {linkedBoards.map(b => (
                                <button key={b.id} type="button" onClick={() => onOpenQuestboard?.(b.id)} data-testid="map-board-link"
                                    className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold hover:border-primary">
                                    <ScrollText className="h-3.5 w-3.5" />{b.cityName}
                                </button>
                            ))}
                            {current.id === highlightedMapId && !isDm && <span className="rounded bg-amber-500/20 px-2 py-0.5 text-sm text-amber-700 dark:text-amber-300">{t('The DM is showing this map')}</span>}
                            {(presenceByMap.get(current.id) ?? []).length > 0 && (
                                <span className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="map-presence">
                                    {t('Here now:')} <Avatars people={presenceByMap.get(current.id) ?? []} withNames />
                                </span>
                            )}
                        </div>
                        {isDm && (
                            <div className="flex flex-wrap gap-2" data-testid="map-dm-tools">
                                <Button size="sm" variant={current.id === highlightedMapId ? 'default' : 'outline'} onClick={toggleHighlight} disabled={current.hidden} data-testid="map-highlight">
                                    {current.id === highlightedMapId ? <StarOff className="mr-2 h-4 w-4" /> : <Star className="mr-2 h-4 w-4" />}
                                    {current.id === highlightedMapId ? t('Stop showing') : t('Show to everyone')}
                                </Button>
                                <Button size="sm" variant="outline" onClick={toggleHidden} data-testid="map-toggle-hidden">
                                    {current.hidden ? <Eye className="mr-2 h-4 w-4" /> : <EyeOff className="mr-2 h-4 w-4" />}{current.hidden ? t('Show to players') : t('Hide from players')}
                                </Button>
                                <Button size="sm" variant="outline" onClick={() => setFormOpen('edit')} data-testid="map-edit"><Pencil className="mr-2 h-4 w-4" />{t('Edit')}</Button>
                                <Button size="sm" variant="outline" onClick={() => setStampsOpen(true)} data-testid="map-player-stamps"><Settings2 className="mr-2 h-4 w-4" />{t('Stamps for players')}</Button>
                                <Button size="sm" variant="outline" className="text-destructive" onClick={removeMap} data-testid="map-delete"><Trash2 className="mr-2 h-4 w-4" />{t('Delete')}</Button>
                            </div>
                        )}
                    </div>

                    <div className="grid gap-4 lg:grid-cols-[150px_minmax(0,1fr)_280px]">
                        <div className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] content-start gap-1.5 lg:grid-cols-1" data-tour="map-stamps" data-testid="map-stamp-rail">
                            {allowedStamps.length === 0
                                ? <p className="text-sm text-muted-foreground">{t('The DM has not allowed players to place markers.')}</p>
                                : allowedStamps.map(stamp => (
                                    <button key={stamp} type="button" onPointerDown={e => onStampDown(e, stamp)}
                                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const p = canvas.current?.center(); if (p) void place(stamp, p); } }}
                                        data-testid={`map-stamp-${stamp}`}
                                        className="flex touch-none select-none items-center gap-2 rounded-md border bg-card px-2 py-1 text-left text-sm font-semibold hover:border-primary cursor-grab">
                                        <StampIcon stamp={stamp} size={28} />{t(STAMP_LABELS[stamp])}
                                    </button>
                                ))}
                            {!isDm && allowedStamps.length > 0 && <p className="text-xs text-muted-foreground">{t('Drag a stamp onto the map.')}</p>}
                        </div>
                        <div className="min-w-0 space-y-2">
                            <DrawToolbar
                                tool={tool}
                                onTool={setTool}
                                pen={pen}
                                onPen={setPen}
                                canUndo={myStrokes.some(id => strokes.some(s => s.id === id))}
                                onUndo={undo}
                                isDm={isDm}
                                hasStrokes={strokes.length > 0}
                                onClear={clearAll}
                            />
                            <MapCanvas
                                ref={canvas}
                                imageUrl={current.image}
                                markers={markers}
                                selectedId={selectedMarker}
                                onSelect={setSelectedMarker}
                                onMove={(id, x, y) => change(id, { x, y })}
                                strokes={strokes}
                                tool={tool}
                                pen={pen}
                                onDraw={points => void draw(points)}
                                onErase={ids => void erase(ids)}
                            />
                        </div>
                        <MarkerPanel
                            campaignId={campaignId}
                            marker={marker}
                            isDm={isDm}
                            allowedStamps={allowedStamps}
                            onChange={change}
                            onDelete={remove}
                            onOpenQuestboard={onOpenQuestboard}
                            linkedBoards={linkedBoards}
                        />
                    </div>

                    {linkedBoards.length > 0 && onOpenQuestboard && (
                        <MapQuestList
                            boards={linkedBoards}
                            markers={markers}
                            canPlace={!!questStamp}
                            onPlaceDown={onQuestDown}
                            onPlaceKey={onQuestKey}
                            onSelectMarker={setSelectedMarker}
                            onOpenQuestboard={onOpenQuestboard}
                        />
                    )}
                </>
            )}

            {ghost && (
                <div className="pointer-events-none fixed z-50 -translate-x-1/2 -translate-y-[85%] drop-shadow-lg" style={{ left: ghost.x, top: ghost.y }}>
                    <StampIcon stamp={ghost.stamp} size={40} />
                </div>
            )}
            <MapFormDialog campaignId={campaignId} open={formOpen !== null} onOpenChange={open => !open && setFormOpen(null)} map={formOpen === 'edit' ? current : null} onSubmit={saveMap} />
            <PlayerStampsDialog open={stampsOpen} onOpenChange={setStampsOpen} value={playerStamps}
                onSave={stamps => run(() => updateMapSettings(campaignId, { playerStamps: stamps }), t('Saved'))} />
            {confirmDialog}
        </div>
    );
}

/** Kleine Avatare (Charakterbild, sonst Initiale); DM mit goldenem Rand. */
function Avatars({ people, withNames = false }: { people: MapPresenceEntry[]; withNames?: boolean }) {
    if (people.length === 0) return null;
    return (
        <span className="flex items-center -space-x-1.5">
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
