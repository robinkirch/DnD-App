'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { BoxSelect, CircleHelp, DraftingCompass, ExternalLink, Eye, EyeOff, ImagePlus, Map as MapIcon, MoreHorizontal, PanelsTopLeft, Pencil, ScrollText, Settings2, Star, StarOff, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { DEFAULT_MAP_VISION, DEFAULT_MARKER_COLOR, DEFAULT_SHAPE_BREADTH, DEFAULT_STROKE_COLOR, LIVE_SELECT_REPEAT_MS, LIVE_SELECT_TTL_MS, LIVE_TRANSIENT_INTERVAL_MS, MAP_STAMPS, MAX_SELECTED_MARKERS, isCampaignDm, type MapDoorState, type Campaign, type MapFogMode, type MapMarkerType, type MapShape, type MapStamp, type MapVision } from '@tavern/shared';
import type { LivePresenceEntry, MapDoor, MapInfo, MapMarker, MapMarkerInput, MapMarkerUpdate, MapStroke } from '@tavern/shared/schemas';
import type { Quest } from '@/lib/types';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { errorText } from '@/lib/api-error';
import { thumbnailUrl } from '@/lib/image-url';
import { handleImageError } from '@/lib/image-expiry';
import { queryKeys, useInvalidate, useLivePresenceList, useMapDoors, useMapMarkers, useMapStrokes, useMapVision, useMaps, useQuestboards } from '@/lib/queries';
import {
    clearMapStrokes, createMap, createMapMarker, createMapStroke, deleteMap, deleteMapMarker, eraseMapStrokes, setMapDoor, sendMarkerDrag, sendMarkerSelect, updateMap, updateMapMarker, updateMapStroke, updateMapSettings,
} from '@/lib/data-service';
import { cn } from '@/lib/utils';
import { useLive, useLivePresence } from '@/lib/live/live-context';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { colorOf } from '@/components/dice/dice-faces';
import { TavernThemeToggle } from '@/components/tavern/tavern-theme';
import { LiveStatusIcon } from '@/components/live/live-status';
import { MapCanvas, type MapCanvasHandle, type MarkerSelector, type TableSheet, type TableSides } from './map-canvas';
import { MapFormDialog, PlayerStampsDialog } from './map-dialogs';
import { MapEditor } from './editor/map-editor';
import { MarkerPanel } from './marker-panel';
import { DrawToolbar } from './draw-toolbar';
import { FogToolbar, useMapFog } from './map-fog';
import { usePlayerFog } from './player-fog';
import type { MapTool, PenSettings } from './drawing';
import { MapQuestList } from './quest-list';
import { PlayerToken, STAMP_LABELS, StampIcon } from './stamps';
import { IconPickerDialog } from './icon-picker';
import { gameIcon } from './game-icons';
import { SoundControl } from '@/components/sound/sound-provider';
import { useTour, useTourPage } from '@/components/tour/tour-provider';
import { SoundEmitterLayer, SoundEmitterPanel, Soundboard, useEmitterMove } from '@/components/sound/sound-map';

const storageKey = (campaignId: string) => `tavern-map:${campaignId}`;
const readStored = (campaignId: string) => { try { return localStorage.getItem(storageKey(campaignId)); } catch { return null; } };
/** Welche Karte zuerst gezeigt wird: Sprungziel, sonst hervorgehobene, sonst zuletzt gewählte, sonst erste (auch für das Vorladen am Kartentisch). */
export function initialMapId(campaignId: string, maps: { id: string }[], highlightedMapId: string | null, focusId?: string | null): string | null {
    if (focusId && maps.some(m => m.id === focusId)) return focusId;
    if (highlightedMapId && maps.some(m => m.id === highlightedMapId)) return highlightedMapId;
    const stored = readStored(campaignId);
    return stored && maps.some(m => m.id === stored) ? stored : maps[0]?.id ?? null;
}
const writeStored = (campaignId: string, mapId: string) => { try { localStorage.setItem(storageKey(campaignId), mapId); } catch { /* egal */ } };

type MarkerExtra = Pick<MapMarkerInput, 'label' | 'ref' | 'color' | 'icon'>;
/** Eigene, vielleicht noch nicht im Serverstand enthaltene Änderung einer Markierung (ohne Verweis). */
interface PendingChange { seq: number; patch: Omit<MapMarkerUpdate, 'ref'>; savedAt?: number }
const isSettled = (change: PendingChange, marker: MapMarker) => change.savedAt !== undefined && marker.updatedAt >= change.savedAt;

/**
 * Reiter „Karte“: mehrere Karten je Kampagne, jeder wählt selbst. Der DM kann eine Karte für alle hervorheben
 * (Spieler springen dorthin), Karten verbergen, Spieler-Stempel festlegen. Avatare zeigen, wer auf welcher Karte ist.
 * Mit Questbrettern verknüpfte Karten zeigen deren Aufträge zum Markieren. Live-Stand per regelmäßiger Abfrage, bis die Live-Updates kommen.
 * `standalone`: eigene Seite für einen Browser-Tab (`/campaigns/[id]/map`). Die Karte liegt auf dem Tisch und füllt das Fenster,
 * ab `lg` schweben Stempel, Werkzeuge und Aufträge darüber (ausblendbar). `lead` steht links in der Kopfzeile.
 */
export function MapTab({ campaign, onOpenQuestboard, focus, standalone = false, lead, sheet, sides }: {
    campaign: Campaign;
    /** Fehlt, wenn der DM die Questbretter für diesen Spieler ausblendet. */
    onOpenQuestboard?: (boardId: string, questId?: string) => void;
    /** Von außen gewählte Karte, optional mit der Markierung eines Auftrags (`at` erlaubt dasselbe Ziel erneut). */
    focus?: { id: string; questId?: string; at: number } | null;
    standalone?: boolean;
    lead?: ReactNode;
    /** Charakterbogen als Blatt auf dem Tisch (nur im eigenen Tab). */
    sheet?: TableSheet;
    /** Bücher auf den Beistelltischen (nur am Kartentisch) */
    sides?: TableSides;
}) {
    const { t, language } = useI18n();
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
    // Ausgewählte Markierungen (mehrere möglich); `selectedMarker` = genau eine (für das Panel)
    const [selection, setSelection] = useState<string[]>([]);
    const selectedMarker = selection.length === 1 ? selection[0] : null;
    const setSelectedMarker = useCallback((id: string | null) => setSelection(id ? [id] : []), []);
    const [selectedSound, setSelectedSound] = useState<string | null>(null);
    const [formOpen, setFormOpen] = useState<'create' | 'edit' | null>(null);
    const [stampsOpen, setStampsOpen] = useState(false);
    // Karteneditor (DM): Karte, die gerade bearbeitet wird
    const [editorMap, setEditorMap] = useState<MapInfo | null>(null);
    // Eigenes Symbol: Auswahl öffnen, danach in der Kartenmitte setzen
    const [iconPickerOpen, setIconPickerOpen] = useState(false);
    const [toolsShown, setToolsShown] = useState(true);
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
    // Tour „Karte“ (nur mit geöffneter Karte; im Karteneditor übernimmt dessen eigene Tour)
    useTourPage('map', { ready: !!current && !editorMap, isDm });
    const tour = useTour();
    const choose = (mapId: string) => { setCurrentId(mapId); setSelectedMarker(null); setSelectedSound(null); writeStored(campaignId, mapId); };

    // Sprung von außen (Questbrett): Karte wählen, danach die Markierung des Auftrags auswählen
    const [pendingQuest, setPendingQuest] = useState<string | null>(null);
    useEffect(() => {
        if (!focus || !maps.some(m => m.id === focus.id)) return;
        choose(focus.id);
        setPendingQuest(focus.questId ?? null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focus, mapsQuery.isSuccess]);

    // Präsenz über die Live-Verbindung: offene Karte melden; wer wo ist, kommt per Signal
    const live = useLive();
    useLivePresence('map', currentId ? { mapId: currentId } : null);
    const presence = useLivePresenceList(campaignId, live.status === 'live' && maps.length > 0);
    const presenceByMap = useMemo(() => {
        const byMap = new Map<string, LivePresenceEntry[]>();
        for (const entry of presence.data ?? []) {
            if (entry.mapId) byMap.set(entry.mapId, [...(byMap.get(entry.mapId) ?? []), entry]);
        }
        return byMap;
    }, [presence.data]);

    // Markierungen
    const markersQuery = useMapMarkers(campaignId, currentId);
    // Eigene Änderungen liegen über dem Serverstand, bis dieser sie enthält (`savedAt`). So springt eine verschobene
    // Markierung weder beim Loslassen noch durch eine schon laufende Abfrage kurz zurück.
    const [pending, setPending] = useState<Record<string, PendingChange>>({});
    const changeSeq = useRef(0);
    // Flüssiges Ziehen: Zwischenstände anderer (flüchtig, nicht gespeichert) liegen über dem Serverstand,
    // bis der gespeicherte Stand sie enthält oder nichts mehr kommt
    const [remoteDrag, setRemoteDrag] = useState<Record<string, { x: number; y: number; end: boolean; at: number }>>({});
    useEffect(() => live.subscribeTransient(message => {
        if (message.kind !== 'marker-drag' || message.mapId !== currentId) return;
        const at = Date.now();
        setRemoteDrag(prev => {
            const next = { ...prev, [message.markerId]: { x: message.x, y: message.y, end: !!message.end, at } };
            for (const o of message.others ?? []) next[o.markerId] = { x: o.x, y: o.y, end: !!message.end, at };
            return next;
        });
    }), [live, currentId]);
    useEffect(() => { setRemoteDrag({}); }, [currentId]);
    // Wer welche Markierung ausgewählt hat (andere): kommt per Live, wiederholt, verfällt ohne Wiederholung.
    // Ziehen zählt auch als Auswahl.
    const [remoteSelect, setRemoteSelect] = useState<Record<string, { markerIds: string[]; at: number }>>({});
    useEffect(() => live.subscribeTransient(message => {
        if (message.mapId !== currentId) return;
        if (message.kind === 'marker-select') {
            setRemoteSelect(prev => {
                if (!message.markerId) { const { [message.by]: _gone, ...rest } = prev; return rest; }
                const markerIds = message.markerIds?.length ? message.markerIds : [message.markerId];
                return { ...prev, [message.by]: { markerIds, at: Date.now() } };
            });
        } else if (message.kind === 'marker-drag') {
            const markerIds = [message.markerId, ...(message.others ?? []).map(o => o.markerId)];
            setRemoteSelect(prev => ({ ...prev, [message.by]: { markerIds, at: Date.now() } }));
        }
    }), [live, currentId]);
    useEffect(() => { setRemoteSelect({}); }, [currentId]);
    useEffect(() => {
        if (Object.keys(remoteSelect).length === 0) return;
        const timer = setInterval(() => setRemoteSelect(prev => {
            const keep = Object.entries(prev).filter(([, s]) => Date.now() - s.at < LIVE_SELECT_TTL_MS);
            return keep.length === Object.keys(prev).length ? prev : Object.fromEntries(keep);
        }), 5000);
        return () => clearInterval(timer);
    }, [remoteSelect]);
    const selectedBy = useMemo(() => {
        const people = campaign.invitedUsernames ?? [];
        const byMarker = new Map<string, MarkerSelector[]>();
        for (const [username, sel] of Object.entries(remoteSelect)) {
            if (username === user?.username) continue;
            const p = people.find(q => q.username === username);
            const entry: MarkerSelector = { username, name: p?.characterName || username, image: p?.characterImage || p?.avatar, color: colorOf(people, username) };
            for (const markerId of sel.markerIds) byMarker.set(markerId, [...(byMarker.get(markerId) ?? []), entry]);
        }
        return byMarker;
    }, [remoteSelect, campaign.invitedUsernames, user?.username]);
    useEffect(() => {
        const ids = Object.keys(remoteDrag);
        if (ids.length === 0) return;
        const timer = setInterval(() => {
            const now = Date.now();
            setRemoteDrag(prev => {
                const keep = Object.entries(prev).filter(([, d]) => now - d.at < (d.end ? 5000 : 2000));
                return keep.length === Object.keys(prev).length ? prev : Object.fromEntries(keep);
            });
        }, 500);
        return () => clearInterval(timer);
    }, [remoteDrag]);
    useEffect(() => {
        // Losgelassen und gespeichert: Serverstand hat die Lage → Zwischenstand entfernen
        const done = (markersQuery.data ?? []).filter(m => {
            const d = remoteDrag[m.id];
            return d?.end && Math.abs(m.x - d.x) < 1e-6 && Math.abs(m.y - d.y) < 1e-6;
        }).map(m => m.id);
        if (done.length > 0) setRemoteDrag(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !done.includes(id))));
    }, [markersQuery.data, remoteDrag]);
    const movingIds = useMemo(() => new Set(Object.keys(remoteDrag)), [remoteDrag]);
    const markers = useMemo(() => (markersQuery.data ?? []).map(m => {
        const own = pending[m.id];
        if (own && !isSettled(own, m)) return { ...m, ...own.patch } as MapMarker;
        const d = remoteDrag[m.id];
        return d ? { ...m, x: d.x, y: d.y } : m;
    }), [markersQuery.data, pending, remoteDrag]);

    // Eigenes Ziehen an die anderen weiterreichen (gedrosselt; das Loslassen kommt immer an)
    const dragSent = useRef(0);
    const reportDrag = useCallback((markerId: string, x: number, y: number, end: boolean, others?: { markerId: string; x: number; y: number }[]) => {
        if (!live.connectionId || !currentId) return;
        const now = Date.now();
        if (!end && now - dragSent.current < LIVE_TRANSIENT_INTERVAL_MS) return;
        dragSent.current = now;
        sendMarkerDrag(campaignId, currentId, markerId, {
            connectionId: live.connectionId, x, y, ...(end ? { end } : {}), ...(others?.length ? { others } : {}),
        }).catch(() => undefined);
    }, [live.connectionId, currentId, campaignId]);
    useEffect(() => {
        const done = (markersQuery.data ?? []).filter(m => pending[m.id] && isSettled(pending[m.id], m)).map(m => m.id);
        if (done.length > 0) setPending(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !done.includes(id))));
    }, [markersQuery.data, pending]);
    const marker = markers.find(m => m.id === selectedMarker) ?? null;
    // Eigene Auswahl an die anderen melden und wiederholen, solange sie besteht; beim Wechsel/Abwählen aufheben
    // (Aufheben nur, wenn danach nichts Neues auf derselben Karte gewählt ist – sonst käme es womöglich nach der neuen Auswahl an)
    const ownSelect = useRef<{ mapId: string } | null>(null);
    useEffect(() => () => { ownSelect.current = null; }, []);
    const selectionKey = selection.join(',');
    useEffect(() => {
        const connectionId = live.connectionId;
        const ids = selectionKey ? selectionKey.split(',') : [];
        ownSelect.current = connectionId && currentId && ids.length > 0 ? { mapId: currentId } : null;
        if (!connectionId || !currentId || ids.length === 0) return;
        const mapId = currentId;
        const send = (markerIds: string[]) => sendMarkerSelect(campaignId, mapId, {
            connectionId, markerId: markerIds[0] ?? null, ...(markerIds.length > 1 ? { markerIds: markerIds.slice(0, MAX_SELECTED_MARKERS) } : {}),
        }).catch(() => undefined);
        void send(ids);
        const timer = setInterval(() => void send(ids), LIVE_SELECT_REPEAT_MS);
        return () => {
            clearInterval(timer);
            queueMicrotask(() => { if (ownSelect.current?.mapId !== mapId) void send([]); });
        };
    }, [selectionKey, currentId, campaignId, live.connectionId]);
    // Mehrfachauswahl: Umschalten, Rahmen, Escape hebt auf
    const selectMarker = useCallback((id: string | null, mode?: 'toggle') => {
        if (id) { setSelectedSound(null); setSelectedStroke(null); }
        if (mode === 'toggle' && id) {
            setSelection(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id].slice(-MAX_SELECTED_MARKERS)));
        } else setSelection(id ? [id] : []);
    }, []);
    const selectMany = useCallback((ids: string[], add: boolean) => {
        if (ids.length > 0) { setSelectedSound(null); setSelectedStroke(null); }
        setSelection(prev => (add ? [...new Set([...prev, ...ids])] : ids).slice(0, MAX_SELECTED_MARKERS));
    }, []);
    useEffect(() => {
        if (selection.length === 0) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            const el = e.target as HTMLElement | null;
            if (el?.closest('input,textarea,[role="dialog"],[contenteditable="true"]')) return;
            setSelection([]);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [selection.length]);
    // Gelöschte oder nicht mehr sichtbare Markierungen fallen aus der Auswahl
    useEffect(() => {
        if (!markersQuery.data || selection.length === 0) return;
        const known = new Set(markersQuery.data.map(m => m.id));
        if (selection.some(id => !known.has(id))) setSelection(prev => prev.filter(id => known.has(id)));
    }, [markersQuery.data, selection]);
    const multi = useMemo(() => (selection.length > 1 ? markers.filter(m => selection.includes(m.id)) : []), [selection, markers]);
    // Eigene Spielerfigur (zuletzt bewegte) = Ohr für Geräuschquellen; der DM hört alles voll
    const listener = useMemo(() => {
        if (isDm || !user) return null;
        const own = markers.filter(m => m.type === 'player' && m.ref?.id === user.username).sort((a, b) => b.updatedAt - a.updatedAt)[0];
        return own ? { x: own.x, y: own.y } : null;
    }, [isDm, user, markers]);
    const moveEmitter = useEmitterMove(campaignId, currentId ?? '');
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

    const place = async (stamp: MapMarkerType, point: { x: number; y: number }, extra?: MarkerExtra) => {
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
        const seq = ++changeSeq.current;
        const { ref: _ref, ...shown } = patch;
        setPending(prev => ({ ...prev, [markerId]: { seq, patch: { ...prev[markerId]?.patch, ...shown } } }));
        try {
            const saved = await updateMapMarker(campaignId, currentId, markerId, patch);
            setMarkers(list => list.map(m => (m.id === markerId && m.updatedAt <= saved.updatedAt ? saved : m)));
            // Läuft schon die nächste Änderung, entscheidet deren Antwort
            setPending(prev => (prev[markerId]?.seq === seq ? { ...prev, [markerId]: { ...prev[markerId], savedAt: saved.updatedAt } } : prev));
        } catch (error) {
            setPending(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== markerId)));
            failed(error);
        }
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

    const removeMany = (targets: MapMarker[]) => showConfirm(
        t('Delete markers'), t('Really delete {{count}} markers?', { count: targets.length }), t('Markers deleted'),
        async () => {
            const done = new Set<string>();
            try {
                for (const target of targets) { await deleteMapMarker(campaignId, target.mapId, target.id); done.add(target.id); }
            } finally {
                setMarkers(list => list.filter(m => !done.has(m.id)));
                setSelection(prev => prev.filter(id => !done.has(id)));
                invalidate(queryKeys.maps(campaignId));
            }
        },
    );

    // Türen aus dem Karteneditor: DM stellt jeden Zustand ein, Spieler öffnen/schließen in Reichweite ihrer Figur
    const doorsQuery = useMapDoors(campaignId, currentId);
    const doorsKey = currentId ? queryKeys.mapDoors(campaignId, currentId) : null;
    const changeDoor = async (door: MapDoor, state: MapDoorState, secret?: boolean) => {
        if (!currentId || !doorsKey) return;
        if (!isDm && door.state === 'locked') { toast({ title: t('The door is locked') }); return; }
        const previous = queryClient.getQueryData<MapDoor[]>(doorsKey);
        queryClient.setQueryData<MapDoor[]>(doorsKey, list => list?.map(d => (d.id === door.id ? { ...d, state, secret: secret ?? d.secret } : d)));
        try {
            await setMapDoor(campaignId, currentId, door.id, secret === undefined ? { state } : { state, secret });
        } catch (error) {
            queryClient.setQueryData(doorsKey, previous);
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        } finally {
            invalidate(doorsKey);
            invalidate(queryKeys.maps(campaignId));
        }
    };

    // Zeichnungen: jeder malt und radiert (auch fremde Striche), „Alles löschen“ nur der DM.
    // Eigene, noch nicht vom Server gelieferte Striche und lokal radierte IDs werden mit dem Serverstand verrechnet –
    // so kann eine regelmäßige Abfrage einen gerade gemalten Strich nie wieder verschwinden lassen.
    const [chosenTool, setTool] = useState<MapTool>('move');
    // Nebel-Werkzeuge gibt es nur auf Karten mit Nebel
    const tool: MapTool = chosenTool.startsWith('fog') && !current?.fog ? 'move' : chosenTool;
    const [pen, setPen] = useState<PenSettings>({ color: DEFAULT_STROKE_COLOR, width: 'medium', breadth: DEFAULT_SHAPE_BREADTH });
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
    // Eigene Änderungen an Flächen (Lage, Sperre) liegen über dem Serverstand, bis dieser sie enthält
    const [strokePatch, setStrokePatch] = useState<Record<string, { points?: number[]; locked?: boolean }>>({});
    const [selectedStroke, setSelectedStroke] = useState<string | null>(null);
    useEffect(() => { setStrokePatch({}); setSelectedStroke(null); }, [currentId]);
    useEffect(() => {
        const server = strokesQuery.data;
        if (!server) return;
        const done = Object.entries(strokePatch).filter(([id, patch]) => {
            const s = server.find(x => x.id === id);
            return !s || ((patch.points === undefined || patch.points.every((v, i) => Math.abs(v - s.points[i]) < 1e-6)) && (patch.locked === undefined || patch.locked === s.locked));
        }).map(([id]) => id);
        if (done.length > 0) setStrokePatch(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => !done.includes(id))));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [strokesQuery.data]);
    const strokes = useMemo(() => {
        const server = strokesQuery.data ?? [];
        const known = new Set(server.map(s => s.id));
        return [...server, ...localStrokes.filter(s => !known.has(s.id))].filter(s => !hiddenStrokes.has(s.id)).map(s => (strokePatch[s.id] ? { ...s, ...strokePatch[s.id] } : s));
    }, [strokesQuery.data, localStrokes, hiddenStrokes, strokePatch]);
    const patchStroke = async (strokeId: string, patch: { points?: number[]; locked?: boolean }) => {
        if (!currentId || strokeId.startsWith('tmp-')) return;
        setStrokePatch(prev => ({ ...prev, [strokeId]: { ...prev[strokeId], ...patch } }));
        try {
            const saved = await updateMapStroke(campaignId, currentId, strokeId, patch);
            setLocalStrokes(list => list.map(s => (s.id === strokeId ? saved : s)));
        } catch (error) {
            setStrokePatch(prev => Object.fromEntries(Object.entries(prev).filter(([id]) => id !== strokeId)));
            drawFailed(error);
        }
    };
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
    /** Freihand-Strich oder Fläche (`shape`, Start und Ende in `points`). */
    const draw = async (points: number[], shape: MapShape | null = null, breadth: number | null = null) => {
        if (!currentId) return;
        const mapId = currentId;
        const tempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        setMyStrokes(ids => [...ids, tempId]);
        setLocalStrokes(list => [...list, { id: tempId, mapId, color: pen.color, width: pen.width, points, shape, breadth, creatorName: '', mine: true, locked: false, createdAt: Date.now() }]);
        try {
            const saved = await createMapStroke(campaignId, mapId, { color: pen.color, width: pen.width, points, ...(shape ? { shape, breadth } : {}) });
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
        const present = myStrokes.filter(id => strokes.some(s => s.id === id && !s.locked));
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

    // Kriegsnebel (nur DM). Aufdecken lässt sich bei den Spielern nicht zurücknehmen → vor den großen Schritten nachfragen
    const [fogBrush, setFogBrush] = useState(0.08);
    const { fog, paint: paintFog } = useMapFog(campaignId, current, isDm, error => toast({ title: t('Error'), description: errorText(error), variant: 'destructive' }));
    const { imageUrl, playerFog, dim } = usePlayerFog(campaignId, current, isDm, () => void invalidate(queryKeys.maps(campaignId)));
    const toggleFog = () => {
        if (!current) return;
        if (!current.fog) { void run(() => updateMap(campaignId, current.id, { fog: true })); return; }
        showConfirm(t('Turn off fog of war'), t('Players then see the whole map "{{name}}". What you have painted is kept for the next time.', { name: current.name }), t('Fog of war is off'), async () => {
            await updateMap(campaignId, current.id, { fog: false });
            await invalidate(queryKeys.maps(campaignId));
        });
    };
    // Automatische Sicht: Ein/Aus und abgetrennte Spieler (DM); Sichtflächen zum Anzeigen
    const vision: MapVision = current?.vision ?? DEFAULT_MAP_VISION;
    const [showSight, setShowSight] = useState(false);
    const sightQuery = useMapVision(campaignId, current?.id ?? null, current?.sightKey ?? '', isDm && vision.enabled && showSight);
    const sight = useMemo(() => (isDm && vision.enabled && showSight ? (sightQuery.data?.tokens ?? []).map(token => token.polygon) : undefined),
        [isDm, vision.enabled, showSight, sightQuery.data]);
    const visionPlayers = (campaign.invitedUsernames ?? []).filter(p => !isCampaignDm(campaign, p.username)).map(p => ({ username: p.username, name: p.characterName || p.username }));
    const changeVision = (next: MapVision) => current && void run(() => updateMap(campaignId, current.id, { vision: next }));
    const fogAll = (mode: MapFogMode) => {
        if (mode === 'cover') showConfirm(t('Cover all'), t('Really cover the whole map again?'), t('Map covered'), () => paintFog({ mode, all: true }));
        else showConfirm(t('Reveal all'), t('Really show the whole map to the players?'), t('Map revealed'), () => paintFog({ mode, all: true }));
    };

    // Stempel aus der Leiste ziehen (Klick ohne Ziehen = in die Mitte der sichtbaren Karte)
    const [ghost, setGhost] = useState<{ icon: ReactNode; centered: boolean; x: number; y: number } | null>(null);
    const startDrag = (event: ReactPointerEvent<HTMLButtonElement>, icon: (size: number) => ReactNode, centered: boolean, onDrop: (point: { x: number; y: number }) => void) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const start = { x: event.clientX, y: event.clientY };
        const ghostIcon = icon(canvas.current?.stampPx() ?? 40);
        let moved = false;
        const move = (e: PointerEvent) => {
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 5) moved = true;
            if (moved) setGhost({ icon: ghostIcon, centered, x: e.clientX, y: e.clientY });
        };
        const up = (e: PointerEvent) => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            setGhost(null);
            const point = moved ? canvas.current?.pointAt(e.clientX, e.clientY) : canvas.current?.center();
            if (point && e.type === 'pointerup') onDrop(point);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };
    const onStampDown = (event: ReactPointerEvent<HTMLButtonElement>, stamp: MapStamp, extra?: MarkerExtra) =>
        startDrag(event, size => <StampIcon stamp={stamp} size={size} />, false, point => void place(stamp, point, extra));

    // Spielerfiguren (nur DM): jedes Ziehen setzt eine neue, ein Spieler darf mehrere haben (z. B. Begleiter).
    const players = isDm ? (campaign.invitedUsernames ?? []).filter(p => !isCampaignDm(campaign, p.username)).map(p => ({
        username: p.username, name: p.characterName || p.username, image: p.characterImage || p.avatar, color: colorOf(campaign.invitedUsernames, p.username),
    })) : [];
    const placePlayer = (player: (typeof players)[number], point: { x: number; y: number } | undefined) => {
        if (point) void place('player', point, { label: player.name.slice(0, 60), color: player.color, ref: { type: 'user', id: player.username } });
    };

    // Aufträge als Markierung: Fragezeichen (sonst erster erlaubter Stempel), Text = Auftrag, Verweis auf den Auftrag
    const questStamp: MapStamp | undefined = allowedStamps.includes('question') ? 'question' : allowedStamps[0];
    const questExtra = (quest: Quest) => ({ label: quest.name.slice(0, 60), ref: { type: 'quest' as const, id: quest.id } });
    const onQuestDown = (event: ReactPointerEvent<HTMLButtonElement>, quest: Quest) => { if (questStamp) onStampDown(event, questStamp, questExtra(quest)); };
    const onQuestKey = (quest: Quest) => { const p = canvas.current?.center(); if (p && questStamp) void place(questStamp, p, questExtra(quest)); };

    // DM-Aktionen an der Karte
    const saveMap = async (input: { name: string; image?: string; hidden?: boolean; fog?: boolean; stampSize: number | null; questBoardIds: string[]; openEditor: boolean }) => {
        if (formOpen === 'edit' && current) {
            await updateMap(campaignId, current.id, { name: input.name, stampSize: input.stampSize, questBoardIds: input.questBoardIds, ...(input.image ? { image: input.image } : {}) });
        } else {
            const created = await createMap(campaignId, { name: input.name, image: input.image!, hidden: input.hidden, fog: input.fog, stampSize: input.stampSize, questBoardIds: input.questBoardIds });
            choose(created.id);
            if (input.openEditor) setEditorMap(created);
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

    const plainHeader = standalone && <div className="tv-top mb-3 flex items-center justify-between px-3 py-2">{lead}<div className="flex items-center gap-1"><LiveStatusIcon /><TavernThemeToggle /></div></div>;
    if (mapsQuery.isPending) return <>{plainHeader}<Skeleton className="h-[480px] w-full rounded-lg" /></>;

    if (maps.length === 0) {
        return (
            <>
            {plainHeader}
            <div className="flex flex-col items-center justify-center gap-3 cr-plain py-16 text-center" data-testid="map-empty">
                <MapIcon className="h-10 w-10 text-muted-foreground" />
                <h3 className="font-headline text-2xl">{t('No maps yet')}</h3>
                <p className="max-w-md text-muted-foreground">{isDm ? t('Upload a map. Players then see it here and can mark places on it.') : t('The DM has not uploaded a map yet.')}</p>
                {isDm && <Button onClick={() => setFormOpen('create')} data-testid="map-add"><ImagePlus className="mr-2 h-4 w-4" />{t('Add map')}</Button>}
                <MapFormDialog campaignId={campaignId} open={formOpen !== null} onOpenChange={open => !open && setFormOpen(null)} map={null} samplePlayer={players[0]} onSubmit={saveMap} />
            </div>
            </>
        );
    }

    const questList = linkedBoards.length > 0 && onOpenQuestboard && (
        <MapQuestList
            boards={linkedBoards}
            markers={markers}
            canPlace={!!questStamp}
            onPlaceDown={onQuestDown}
            onPlaceKey={onQuestKey}
            onSelectMarker={setSelectedMarker}
            onOpenQuestboard={onOpenQuestboard}
            narrow
        />
    );
    // Platz für die schwebenden Leisten der eigenen Seite
    const insets = !standalone ? undefined : toolsShown
        ? { left: 180, right: questList ? 320 : 76, top: isDm ? 124 : 80, bottom: 28 }
        : { left: 28, right: 76, top: 28, bottom: 28 };

    const mapHead = current && (
            <div className={cn('flex flex-wrap items-center justify-between gap-2', standalone && 'w-full min-w-0 lg:w-auto lg:flex-1')}>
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
                {!standalone && (
                    <Button size="sm" variant="outline" className="ml-auto" asChild>
                        <a href={`/campaigns/${encodeURIComponent(campaignId)}/map?map=${encodeURIComponent(current.id)}`} target="_blank" rel="noopener" data-testid="map-open-tab" data-tour="map-open-tab">
                            <ExternalLink className="mr-2 h-4 w-4" />{t('Open in new tab')}
                        </a>
                    </Button>
                )}
                {isDm && (
                    <div className="flex flex-wrap gap-2" data-testid="map-dm-tools" data-tour="map-dm-tools">
                        <Button size="sm" variant={current.id === highlightedMapId ? 'default' : 'outline'} onClick={toggleHighlight} disabled={current.hidden} data-testid="map-highlight">
                            {current.id === highlightedMapId ? <StarOff className="mr-2 h-4 w-4" /> : <Star className="mr-2 h-4 w-4" />}
                            {current.id === highlightedMapId ? t('Stop showing') : t('Show to everyone')}
                        </Button>
                        <Button size="sm" variant="outline" onClick={toggleHidden} data-testid="map-toggle-hidden">
                            {current.hidden ? <Eye className="mr-2 h-4 w-4" /> : <EyeOff className="mr-2 h-4 w-4" />}{current.hidden ? t('Show to players') : t('Hide from players')}
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild><Button size="sm" variant="outline" aria-label={t('More actions')} title={t('More actions')} data-testid="map-more"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                                <DropdownMenuItem onSelect={() => setFormOpen('edit')} data-testid="map-edit"><Pencil className="mr-2 h-4 w-4" />{t('Edit')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setEditorMap(current)} data-testid="map-editor-open"><DraftingCompass className="mr-2 h-4 w-4" />{t('Map editor')}</DropdownMenuItem>
                                <DropdownMenuItem onSelect={() => setStampsOpen(true)} data-testid="map-player-stamps"><Settings2 className="mr-2 h-4 w-4" />{t('Stamps for players')}</DropdownMenuItem>
                                <DropdownMenuItem className="text-destructive" onSelect={removeMap} data-testid="map-delete"><Trash2 className="mr-2 h-4 w-4" />{t('Delete')}</DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                )}
            </div>
    );

    return (
        <div className={standalone ? 'flex flex-1 flex-col lg:min-h-0' : undefined} data-testid="map-tab">
            <div className={standalone ? 'tv-top flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2' : 'mb-3'}>
            {lead}
            {/* Kartenauswahl mit Präsenz */}
            <div className={cn('flex shrink-0 gap-3 overflow-x-auto', standalone ? 'max-w-full p-1 lg:max-w-[45%]' : 'pb-1')} data-tour="map-list">
                {maps.map(m => {
                    const here = presenceByMap.get(m.id) ?? [];
                    return (
                        <button key={m.id} type="button" onClick={() => choose(m.id)} data-testid="map-card" data-map-name={m.name} aria-pressed={m.id === currentId}
                            className={cn('group relative w-40 shrink-0 overflow-hidden rounded-lg border text-left transition', m.id === currentId ? 'border-primary ring-2 ring-primary/40' : 'hover:border-primary/60', !standalone && 'cr-mapcard')}>
                            <div className={cn('relative bg-muted', standalone ? 'h-8' : 'h-24')}>
                                {m.image && (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img src={thumbnailUrl(m.image)} alt="" className="h-full w-full object-cover" onError={handleImageError} />
                                )}
                                {m.id === highlightedMapId && <span className="absolute left-1 top-1 flex items-center gap-1 rounded bg-amber-500 px-1.5 text-xs font-bold text-black" data-testid="map-highlighted"><Star className="h-3 w-3" />{t('Shown')}</span>}
                                {m.hidden && <span className="absolute right-1 top-1 rounded bg-black/70 p-1 text-white" title={t('Hidden from players')}><EyeOff className="h-3 w-3" /></span>}
                            </div>
                            <div className="flex items-center justify-between gap-1" style={{ padding: standalone ? '2px 8px' : 8 }}>
                                <span className="truncate text-sm font-semibold">{m.name}</span>
                                <Avatars people={here} />
                            </div>
                        </button>
                    );
                })}
                {isDm && (
                    <button type="button" onClick={() => setFormOpen('create')} data-testid="map-add" data-tour="map-add"
                        className={cn('flex w-32 shrink-0 flex-col items-center justify-center gap-1 rounded-lg border-2 border-dashed text-sm', standalone ? 'opacity-80 hover:opacity-100' : 'text-muted-foreground hover:border-primary hover:text-foreground cr-mapcard')}>
                        <ImagePlus className="h-6 w-6" />{t('Add map')}
                    </button>
                )}
            </div>

            {standalone && mapHead}
            {standalone && (
                <div className="flex items-center gap-1">
                    <Button variant="ghost" size="icon" className="hidden h-9 w-9 lg:inline-flex" aria-pressed={toolsShown} onClick={() => setToolsShown(!toolsShown)} data-testid="map-toggle-tools"
                        aria-label={toolsShown ? t('Hide tools') : t('Show tools')} title={toolsShown ? t('Hide tools') : t('Show tools')}><PanelsTopLeft className="h-4 w-4" /></Button>
                    {/* Live-Verbindung direkt neben hell/dunkel */}
                    <SoundControl />
                    {/* Kartentisch hat keine Kopfzeile mit „?“ */}
                    <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => tour.start('map')} data-testid="map-help"
                        aria-label={t('Help & tour')} title={t('Help & tour')}><CircleHelp className="h-4 w-4" /></Button>
                    <LiveStatusIcon />
                    <TavernThemeToggle />
                </div>
            )}
            </div>

            {current && (
                <section className={standalone ? 'contents' : 'cr-pan block'}><div className={standalone ? 'contents' : 'cr-in space-y-3'}>
                    {!standalone && mapHead}
                    <div className={cn('grid gap-4', standalone ? 'p-3 lg:relative lg:block lg:min-h-0 lg:flex-1 lg:p-0' : 'lg:grid-cols-[104px_minmax(0,1fr)_250px]')}>
                        <div className={cn('grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] content-start gap-1.5', standalone
                            ? cn('rounded-lg border bg-card p-2 lg:absolute lg:left-3 lg:top-3 lg:z-10 lg:max-h-[calc(100%-6.5rem)] lg:w-[150px] lg:grid-cols-3 lg:overflow-y-auto lg:shadow-lg', !toolsShown && 'lg:hidden')
                            : 'lg:grid-cols-2')} data-tour="map-stamps" data-testid="map-stamp-rail">
                            {allowedStamps.length === 0
                                ? <p className="col-span-full text-sm text-muted-foreground">{t('The DM has not allowed players to place markers.')}</p>
                                : allowedStamps.map(stamp => stamp === 'icon' ? (
                                    <button key={stamp} type="button" onClick={() => setIconPickerOpen(true)}
                                        data-testid="map-stamp-icon" title={t('Choose a symbol')}
                                        className="flex select-none items-center gap-2 rounded-md border bg-card px-2 py-1 text-left text-sm font-semibold hover:border-primary lg:justify-center">
                                        <StampIcon stamp="icon" size={28} /><span className="lg:sr-only">{t(STAMP_LABELS.icon)}</span>
                                    </button>
                                ) : (
                                    <button key={stamp} type="button" onPointerDown={e => onStampDown(e, stamp)}
                                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const p = canvas.current?.center(); if (p) void place(stamp, p); } }}
                                        data-testid={`map-stamp-${stamp}`} title={t(STAMP_LABELS[stamp])}
                                        className={cn('flex touch-none select-none items-center gap-2 rounded-md border bg-card px-2 py-1 text-left text-sm font-semibold hover:border-primary cursor-grab lg:justify-center')}>
                                        <StampIcon stamp={stamp} size={28} /><span className="lg:sr-only">{t(STAMP_LABELS[stamp])}</span>
                                    </button>
                                ))}
                            {players.length > 0 && <p className="col-span-full mt-2 text-xs font-semibold text-muted-foreground" >{t('Players')}</p>}
                            {players.map((player, i) => (
                                <button key={player.username} type="button" data-tour={i === 0 ? 'map-players' : undefined}
                                    onPointerDown={e => startDrag(e, size => <PlayerToken name={player.name} image={player.image} color={player.color} size={size} />, true, point => placePlayer(player, point))}
                                    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); placePlayer(player, canvas.current?.center()); } }}
                                    data-testid="map-player" data-username={player.username} title={player.name}
                                    className="flex min-w-0 touch-none lg:col-span-full select-none items-center gap-2 rounded-md border bg-card px-2 py-1 text-left text-sm font-semibold hover:border-primary cursor-grab">
                                    <PlayerToken name={player.name} image={player.image} color={player.color} size={28} /><span className="truncate">{player.name}</span>
                                </button>
                            ))}
                            {!isDm && allowedStamps.length > 0 && <p className="col-span-full text-xs text-muted-foreground">{t('Drag a stamp onto the map.')}</p>}
                        </div>
                        <div className={cn('min-w-0', standalone ? 'isolate flex flex-col gap-2 lg:absolute lg:inset-0 lg:block' : 'space-y-2')}>
                            <div className={standalone ? cn('flex flex-col gap-2 lg:pointer-events-none lg:absolute lg:left-[174px] lg:top-3 lg:z-20 lg:flex-row lg:flex-wrap lg:items-start lg:[&>*]:pointer-events-auto lg:[&>*]:shadow-lg',
                                questList || marker || selectedSound ? 'lg:right-[312px]' : 'lg:right-16', !toolsShown && 'lg:hidden') : 'flex flex-wrap items-start gap-2'}>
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
                                scale={current.scale}
                            />
                            {isDm && <FogToolbar enabled={current.fog} onToggle={toggleFog} tool={tool} onTool={setTool} brush={fogBrush} onBrush={setFogBrush} onAll={fogAll}
                                vision={vision} onVision={changeVision} players={visionPlayers} showSight={showSight} onShowSight={setShowSight}
                                key={`fog-${current.id}`} style={current.fogStyle} image={current.image} onStyle={fogStyle => void run(() => updateMap(campaignId, current.id, { fogStyle }))} />}
                            {isDm && <Soundboard campaignId={campaignId} mapId={current.id} onPlaceStart={(e, icon, onDrop) => startDrag(e, icon, true, onDrop)} />}
                            </div>
                            <MapCanvas
                                key={current.id}
                                ref={canvas}
                                imageUrl={imageUrl}
                                stampSize={current.stampSize}
                                scale={current.scale}
                                grid={current.grid}
                                className={standalone ? 'h-[75dvh] lg:h-full lg:rounded-none lg:border-0' : undefined}
                                table={insets}
                                sheet={sheet}
                                sides={sides}
                                markers={markers}
                                selectedIds={selection}
                                onSelect={selectMarker}
                                onSelectMany={selectMany}
                                doors={doorsQuery.data}
                                doorMode={isDm ? 'dm' : 'player'}
                                onDoor={(door, state, secret) => void changeDoor(door, state, secret)}
                                onMove={(id, x, y, facing) => change(id, facing === undefined ? { x, y } : { x, y, facing })}
                                onRotate={(id, facing) => change(id, { facing })}
                                onDragging={reportDrag}
                                movingIds={movingIds}
                                selectedBy={selectedBy}
                                vision={vision.enabled}
                                sight={sight}
                                dim={dim}
                                strokes={strokes}
                                tool={tool}
                                pen={pen}
                                onDraw={points => void draw(points)}
                                selectedStrokeId={selectedStroke}
                                onSelectStroke={id => { setSelectedStroke(id); if (id) { setSelectedMarker(null); setSelectedSound(null); } }}
                                onStrokeMove={(id, points) => void patchStroke(id, { points })}
                                onStrokeLock={(id, locked) => void patchStroke(id, { locked })}
                                canLockStroke={s => isDm || s.mine}
                                onShape={(shape, points, breadth) => void draw(points, shape, breadth)}
                                onErase={ids => void erase(ids)}
                                fog={fog}
                                playerFog={playerFog}
                                fogBrush={fogBrush}
                                onFog={(mode, points) => void paintFog({ mode, width: fogBrush, points })}
                                overlay={view => (
                                    <SoundEmitterLayer view={view} mapId={current.id} isDm={isDm} selectedId={selectedSound} listener={listener}
                                        onSelect={id => { setSelectedSound(id); if (id) setSelectedMarker(null); }} onMove={moveEmitter} />
                                )}
                            />
                        </div>
                        <div className={cn('flex min-w-0 flex-col gap-4', standalone && 'lg:absolute lg:right-14 lg:top-3 lg:z-10 lg:max-h-[calc(100%-1.5rem)] lg:w-60 lg:overflow-y-auto')}>
                        {isDm && selectedSound && (
                            <SoundEmitterPanel campaignId={campaignId} mapId={current.id} emitterId={selectedSound} onClose={() => setSelectedSound(null)} />
                        )}
                        {multi.length > 1 && (
                            <div className="space-y-2 rounded-lg border bg-card p-3 text-sm shadow-sm" data-testid="map-multi-select" data-count={multi.length}>
                                <p className="flex items-center gap-2 font-semibold" title={t('Drag one of them to move all. Shift + click adds or removes a marker, Esc clears the selection.')}>
                                    <BoxSelect className="h-4 w-4" />{t('{{count}} markers selected', { count: multi.length })}
                                </p>
                                <div className="flex flex-wrap gap-2">
                                    <Button size="sm" variant="outline" onClick={() => setSelection([])} data-testid="map-multi-clear">{t('Clear selection')}</Button>
                                    {multi.some(m => m.editable) && (
                                        <Button size="sm" variant="destructive" onClick={() => removeMany(multi.filter(m => m.editable))} data-testid="map-multi-delete">
                                            <Trash2 className="mr-1 h-4 w-4" />{t('Delete ({{count}})', { count: multi.filter(m => m.editable).length })}
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}
                        <div className={cn(standalone && !marker && 'lg:hidden', (selectedSound || multi.length > 1) && !marker && 'hidden')}>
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
                        {questList && <div className={cn(standalone && !toolsShown && 'lg:hidden')}>{questList}</div>}
                        </div>
                    </div>

                </div></section>
            )}

            {ghost && (
                <div className={cn('pointer-events-none fixed z-50 -translate-x-1/2 drop-shadow-lg', ghost.centered ? '-translate-y-1/2' : '-translate-y-full')} style={{ left: ghost.x, top: ghost.y }}>
                    {ghost.icon}
                </div>
            )}
            <MapFormDialog campaignId={campaignId} open={formOpen !== null} onOpenChange={open => !open && setFormOpen(null)} map={formOpen === 'edit' ? current : null} samplePlayer={players[0]} onSubmit={saveMap} />
            {isDm && (
                <MapEditor campaignId={campaignId} map={editorMap ? maps.find(m => m.id === editorMap.id) ?? editorMap : null} open={!!editorMap} onOpenChange={open => { if (!open) setEditorMap(null); }}
                    onStampSize={async stampSize => { if (editorMap) await run(() => updateMap(campaignId, editorMap.id, { stampSize }), t('Stamp size adjusted')); }} />
            )}
            <PlayerStampsDialog open={stampsOpen} onOpenChange={setStampsOpen} value={playerStamps}
                onSave={stamps => run(() => updateMapSettings(campaignId, { playerStamps: stamps }), t('Saved'))} />
            {confirmDialog}
            <IconPickerDialog open={iconPickerOpen} onOpenChange={setIconPickerOpen} onPick={(icon, color) => {
                const point = canvas.current?.center();
                const entry = gameIcon(icon);
                if (point) void place('icon', point, { icon, color, label: entry ? (language === 'de' ? entry.de : entry.en) : null });
            }} />
        </div>
    );
}

/** Kleine Avatare (Charakterbild, sonst Initiale); DM mit goldenem Rand. */
function Avatars({ people, withNames = false }: { people: LivePresenceEntry[]; withNames?: boolean }) {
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
