'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { BoxSelect, CircleHelp, DraftingCompass, ExternalLink, Eye, EyeOff, ImagePlus, Lock, Map as MapIcon, MoreHorizontal, PanelsTopLeft, Pencil, ScanEye, ScrollText, Settings2, Swords, Trash2, Undo2, Users } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { DEFAULT_MAP_VISION, DEFAULT_MARKER_COLOR, DEFAULT_SHAPE_BREADTH, DEFAULT_STROKE_COLOR, DEFAULT_STROKE_WIDTH, LIVE_SELECT_REPEAT_MS, LIVE_SELECT_TTL_MS, LIVE_TRANSIENT_INTERVAL_MS, MAP_STAMPS, MAX_SELECTED_MARKERS, isCampaignDm, isMapClosed, isTokenMarker, defaultLightRadii, type MapLight, type MapDoorState, type Campaign, type MapFogMode, type MapMarkerType, type MapShape, type MapStamp, type MapVision } from '@tavern/shared';
import type { CombatParticipant, LivePresenceEntry, MapDoor, MapInfo, MapLighting, MapMarker, MapMarkerInput, MapMarkerUpdate, MapStroke } from '@tavern/shared/schemas';
import type { Quest } from '@/lib/types';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { errorText } from '@/lib/api-error';
import { thumbnailUrl } from '@/lib/image-url';
import { handleImageError } from '@/lib/image-expiry';
import { queryKeys, useCombat, useInvalidate, useLivePresenceList, useMapDoors, useMapLighting, useMapMarkers, useMapStrokes, useMaps, useQuestboards } from '@/lib/queries';
import {
    bringPlayersToMap, clearMapStrokes, createMap, createMapMarker, createMapStroke, deleteMap, deleteMapMarker, endCombat, eraseMapStrokes, setMapDoor, putMapLight, deleteMapLight, peekMarker, sendMarkerDrag, sendMarkerSelect, updateMap, updateMapMarker, updateMapStroke, updateMapSettings,
} from '@/lib/data-service';
import { cn } from '@/lib/utils';
import { useLive, useLivePresence } from '@/lib/live/live-context';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import { Switch } from '@/components/ui/switch';
import { colorOf } from '@/components/dice/dice-faces';
import { TavernThemeToggle } from '@/components/tavern/tavern-theme';
import { LiveStatusIcon } from '@/components/live/live-status';
import { MapCanvas, type MapCanvasHandle, type MarkerSelector, type TableSheet, type TableSides, type TokenMark } from './map-canvas';
import { MapFormDialog, PlayerStampsDialog } from './map-dialogs';
import { MapEditor } from './editor/map-editor';
import { MarkerPanel } from './marker-panel';
import { DrawPanel } from './draw-panel';
import { FiguresPanel, type FigurePlayer, type FigureTab } from './figures-panel';
import { ToolRail, type RailPanel } from './tool-rail';
import { FogToolbar, LightToolbar, useLiveSight, useMapFog, type FogMode } from './map-fog';
import { usePlayerFog } from './player-fog';
import { LightPanel } from './light-panel';
import { shapeOfTool, type MapTool, type PenSettings } from './drawing';
import { Avatars, MapPicker } from './map-picker';
import { ArrivalDialog, type Arrival } from './arrival-dialog';
import { MapQuestList } from './quest-list';
import { PlayerToken, STAMP_LABELS, StampIcon } from './stamps';
import { IconPickerDialog } from './icon-picker';
import { gameIcon } from './game-icons';
import { SoundControl, useSound } from '@/components/sound/sound-provider';
import { useTour, useTourPage } from '@/components/tour/tour-provider';
import { useCombatActions } from '@/components/combat/use-combat-actions';
import { CombatStrip, RollInitiativeCard, TurnRibbon } from '@/components/combat/combat-strip';
import { CombatTurnBar } from '@/components/combat/combat-turn-bar';
import { SheetWindows } from '@/components/character/sheet-window';
import { CombatBoard } from '@/components/combat/combat-board';
import { CreatureLibrary } from '@/components/creatures/creature-library';
import { CreatureWindow } from '@/components/creatures/creature-window';
import { CombatSetupPanel, InitiativePanel } from '@/components/combat/combat-setup';
import { CombatJoinCard } from '@/components/combat/combat-join-card';
import { CombatTokenMenu } from '@/components/combat/combat-token-menu';
import { CombatNoticeButton } from '@/components/combat/combat-notice';
import { SoundEmitterLayer, SoundEmitterPanel, Soundboard, useEmitterMove } from '@/components/sound/sound-map';

const storageKey = (campaignId: string) => `tavern-map:${campaignId}`;
const readStored = (campaignId: string) => { try { return localStorage.getItem(storageKey(campaignId)); } catch { return null; } };
/**
 * Welche Karte zuerst gezeigt wird: Sprungziel, sonst zuletzt gewählte, sonst erste (auch für das Vorladen am Kartentisch).
 * Für Spieler gesperrte Karten (ohne Bild) nur, wenn es keine andere gibt.
 */
export function initialMapId(campaignId: string, all: { id: string; locked: boolean; image: string | null }[], focusId?: string | null): string | null {
    const open = all.filter(m => !m.locked || m.image);
    const maps = open.length > 0 ? open : all;
    if (focusId && maps.some(m => m.id === focusId)) return focusId;
    const stored = readStored(campaignId);
    return stored && maps.some(m => m.id === stored) ? stored : maps[0]?.id ?? null;
}
const writeStored = (campaignId: string, mapId: string) => { try { localStorage.setItem(storageKey(campaignId), mapId); } catch { /* egal */ } };

type MarkerExtra = Pick<MapMarkerInput, 'label' | 'ref' | 'color' | 'icon' | 'size' | 'hitPoints'>;
/** Eigene, vielleicht noch nicht im Serverstand enthaltene Änderung einer Markierung (ohne Verweis). */
interface PendingChange { seq: number; patch: Omit<MapMarkerUpdate, 'ref'>; savedAt?: number }
const isSettled = (change: PendingChange, marker: MapMarker) => change.savedAt !== undefined && marker.updatedAt >= change.savedAt;

/**
 * Reiter „Karte“: mehrere Karten je Kampagne, jeder wählt selbst. Der DM nimmt Spieler, die gerade eine
 * Karte offen haben, mit auf seine (ohne Rückfrage), sperrt oder verbirgt Karten und legt Spieler-Stempel fest. Avatare zeigen, wer auf welcher Karte ist.
 * Mit Questbrettern verknüpfte Karten zeigen deren Aufträge zum Markieren. Live-Stand per regelmäßiger Abfrage, bis die Live-Updates kommen.
 * `standalone`: eigene Seite für einen Browser-Tab (`/campaigns/[id]/map`). Die Karte liegt auf dem Tisch und füllt das Fenster,
 * ab `lg` schweben Werkzeugleiste (`ToolRail`, auch auf der Kampagnenseite) und Aufträge darüber (ausblendbar). `lead` steht links in der Kopfzeile.
 * `playerView`: der DM schaut mit den Augen der Spieler (`/campaigns/[id]/map/player`), nur zum Ansehen.
 */
export function MapTab({ campaign, onOpenQuestboard, focus, standalone = false, playerView = false, lead, sheet, sides, onOpenCombatPage }: {
    campaign: Campaign;
    /** Fehlt, wenn der DM die Questbretter für diesen Spieler ausblendet. */
    onOpenQuestboard?: (boardId: string, questId?: string) => void;
    /** Von außen gewählte Karte, optional mit der Markierung eines Auftrags (`at` erlaubt dasselbe Ziel erneut). */
    focus?: { id: string; questId?: string; at: number } | null;
    standalone?: boolean;
    playerView?: boolean;
    lead?: ReactNode;
    /** Charakterbogen als Blatt auf dem Tisch (nur im eigenen Tab). */
    sheet?: TableSheet;
    /** Bücher auf den Beistelltischen (nur am Kartentisch) */
    sides?: TableSides;
    /** Seite „Im Kampf“ eines Charakters öffnen; fehlt das, öffnet der Reiter sie selbst. */
    onOpenCombatPage?: (username: string) => void;
}) {
    const { t, language } = useI18n();
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const invalidate = useInvalidate();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const isDm = !!user && !playerView && isCampaignDm(campaign, user.username);
    const campaignId = campaign.id;

    const mapsQuery = useMaps(campaignId, true, true);
    const maps = mapsQuery.data?.maps ?? [];
    const playerStamps = mapsQuery.data?.playerStamps ?? [];
    const allowedStamps: MapStamp[] = isDm ? [...MAP_STAMPS] : playerView ? [] : playerStamps;

    const [chosenId, setCurrentId] = useState<string | null>(null);
    // Gesperrte Karte: Spieler bleiben darauf, sehen aber nichts davon; nach dem Entsperren geht es von selbst weiter
    const lockedMap = isDm ? null : maps.find(m => m.id === chosenId && m.locked) ?? null;
    const currentId = lockedMap ? null : chosenId;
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

    // Auswahl: zuletzt gewählte Karte, sonst erste
    useEffect(() => {
        if (maps.length === 0) { setCurrentId(null); return; }
        setCurrentId(prev => (prev && maps.some(m => m.id === prev) ? prev : initialMapId(campaignId, maps)));
    }, [maps, campaignId]);

    const current = maps.find(m => m.id === currentId) ?? null;
    // Tour „Karte“ (nur mit geöffneter Karte; im Karteneditor übernimmt dessen eigene Tour)
    const [arrival, setArrival] = useState<Arrival | null>(null);
    useTourPage('map', { ready: !!current && !editorMap && !playerView && !arrival, isDm });
    const tour = useTour();
    const choose = (mapId: string) => { setCurrentId(mapId); setSelectedMarker(null); setSelectedSound(null); if (!playerView) writeStored(campaignId, mapId); };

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
    useLivePresence('map', chosenId ? { mapId: chosenId } : null);
    const presence = useLivePresenceList(campaignId, live.status === 'live' && maps.length > 0);
    const presenceByMap = useMemo(() => {
        const byMap = new Map<string, LivePresenceEntry[]>();
        for (const entry of presence.data ?? []) {
            if (entry.mapId) byMap.set(entry.mapId, [...(byMap.get(entry.mapId) ?? []), entry]);
        }
        return byMap;
    }, [presence.data]);

    // Der DM nimmt alle mit, die gerade eine Karte offen haben. Eben erst freigegebene Karten fehlen vielleicht noch in der Liste
    const [broughtTo, setBroughtTo] = useState<string | null>(null);
    useEffect(() => live.subscribeTransient(message => {
        if (message.kind !== 'map-bring' || isDm) return;
        setBroughtTo(message.mapId);
        invalidate(queryKeys.maps(campaignId));
    }), [live, isDm, invalidate, campaignId]);
    useEffect(() => {
        const target = broughtTo && maps.find(m => m.id === broughtTo && !m.locked);
        if (!target) return;
        setBroughtTo(null);
        setArrival(null);
        choose(target.id);
        if (!playerView) toast({ title: t('The DM takes you to the map "{{name}}"', { name: target.name }) });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [broughtTo, maps]);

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
        if (!('mapId' in message) || message.mapId !== currentId) return;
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
        const shown = d ? { ...m, x: d.x, y: d.y } : m;
        return playerView ? { ...shown, editable: false, movable: false } : shown;
    }), [markersQuery.data, pending, remoteDrag, playerView]);

    // Eigenes Ziehen an die anderen weiterreichen (gedrosselt; das Loslassen kommt immer an)
    const dragSent = useRef(0);
    const reportDrag = useCallback((markerId: string, x: number, y: number, end: boolean, others?: { markerId: string; x: number; y: number }[]) => {
        if (!live.connectionId || !currentId) return;
        const now = Date.now();
        if (!end && now - dragSent.current < LIVE_TRANSIENT_INTERVAL_MS) return;
        dragSent.current = now;
        sendMarkerDrag(campaignId, currentId, markerId, {
            connectionId: live.connectionId, at: now, x, y, ...(end ? { end } : {}), ...(others?.length ? { others } : {}),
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
        if (playerView || !connectionId || !currentId || ids.length === 0) return;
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
    }, [selectionKey, currentId, campaignId, live.connectionId, playerView]);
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
    const visibleBoards = useMemo(() => (hasQuestboards ? questboards.data ?? [] : []), [questboards.data, hasQuestboards]);
    const linkedBoards = useMemo(() => visibleBoards.filter(b => current?.questBoardIds.includes(b.id)), [visibleBoards, current?.questBoardIds]);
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
            // Neue Figur während eines Kampfs: fragen, ob sie mitkämpft
            if (isDm && combatHere && !setup && isTokenMarker(created.type)) setJoining(created.id);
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
            if (patch.visibility !== undefined || patch.size !== undefined || patch.label !== undefined || patch.x !== undefined || patch.y !== undefined) invalidate(queryKeys.combat(campaignId));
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
            invalidate(queryKeys.combat(campaignId));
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
                invalidate(queryKeys.combat(campaignId));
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
    // Offener Fächer der Werkzeugleiste
    const [railPanel, setRailPanel] = useState<RailPanel | null>(null);
    const [figureTab, setFigureTab] = useState<FigureTab>('monsters');
    const sound = useSound()?.state;
    const soundOn = !!sound && (sound.playbacks.length > 0 || sound.emitters.some(e => e.playing));
    // Nebel-Werkzeuge gibt es nur auf Karten mit Nebel
    const tool: MapTool = chosenTool.startsWith('fog') && !current?.fog ? 'move' : chosenTool;
    const [pen, setPen] = useState<PenSettings>({ color: DEFAULT_STROKE_COLOR, width: DEFAULT_STROKE_WIDTH, breadth: DEFAULT_SHAPE_BREADTH });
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
    const { imageUrl, playerFog, dim, shade, tileFog, onTilesSettled } = usePlayerFog(campaignId, current, isDm, () => void invalidate(queryKeys.maps(campaignId)));
    /** Wer deckt auf? Umschalten ändert nur Nebel und Sicht, nie das schon Gemalte. */
    const changeFogMode = (mode: FogMode) => {
        if (!current) return;
        if (mode !== 'off') {
            setTool(mode === 'dm' ? 'fogReveal' : 'move');
            void run(() => updateMap(campaignId, current.id, { fog: true, vision: { ...(current.vision ?? DEFAULT_MAP_VISION), enabled: mode === 'players' } }));
            return;
        }
        setTool('move');
        showConfirm(t('Turn off fog of war'), t('Players then see the whole map "{{name}}". What you have painted is kept for the next time.', { name: current.name }), t('Fog of war is off'), async () => {
            await updateMap(campaignId, current.id, { fog: false });
            await invalidate(queryKeys.maps(campaignId));
        });
    };
    // Automatische Sicht: Ein/Aus und abgetrennte Spieler (DM); Sichtflächen zum Anzeigen
    const vision: MapVision = current?.vision ?? DEFAULT_MAP_VISION;
    const [showSight, setShowSight] = useState(false);
    const sightTokens = useLiveSight(campaignId, current, isDm && vision.enabled, showSight);
    const sight = useMemo(() => sightTokens?.tokens.map(token => token.polygon), [sightTokens]);
    // Licht (DM): dunkle Bereiche und Lichtquellen wirken nur mit Nebel (in beiden Arten des Aufdeckens)
    const lighting = useMapLighting(campaignId, currentId, isDm && !!current?.fog && !playerView).data;
    const [selectedLight, setSelectedLight] = useState<string | null>(null);
    useEffect(() => { setSelectedLight(null); }, [currentId]);
    /** Lichtquelle setzen/ändern bzw. entfernen: sofort lokal, danach der Stand des Servers (mit neuem Lichtbild). */
    const changeLight = async (light: MapLight | null, removeId?: string) => {
        if (!currentId) return;
        const key = queryKeys.mapLighting(campaignId, currentId);
        queryClient.setQueryData<MapLighting>(key, old => old && {
            ...old,
            lights: light ? (old.lights.some(l => l.id === light.id) ? old.lights.map(l => (l.id === light.id ? light : l)) : [...old.lights, light]) : old.lights.filter(l => l.id !== removeId),
        });
        try {
            const { id, ...body } = light ?? { id: removeId! };
            queryClient.setQueryData(key, light ? await putMapLight(campaignId, currentId, id, body as Omit<MapLight, 'id'>) : await deleteMapLight(campaignId, currentId, id));
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
            void invalidate(key);
        }
    };
    /** Nur anzeigen (Regler im Panel wird gezogen): Ringe auf der Karte folgen sofort, gespeichert wird beim Loslassen. */
    const previewLight = (light: MapLight) => {
        if (!currentId) return;
        queryClient.setQueryData<MapLighting>(queryKeys.mapLighting(campaignId, currentId), old => old && { ...old, lights: old.lights.map(l => (l.id === light.id ? light : l)) });
    };
    const placeLight = (x: number, y: number) => {
        const id = `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        void changeLight({ id, x, y, on: true, ...defaultLightRadii(current?.scale?.unit ?? 'm') });
        setSelectedLight(id);
        setSelectedMarker(null);
    };
    const lightUnit = current?.scale?.unit ?? 'm';
    const shownLight = lighting?.lights.find(l => l.id === selectedLight) ?? null;
    const peek = async (target: MapMarker, wallId: string | null) => {
        try {
            const saved = await peekMarker(campaignId, target.mapId, target.id, wallId);
            setMarkers(list => list.map(m => (m.id === saved.id && m.updatedAt <= saved.updatedAt ? saved : m)));
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
            void invalidate(queryKeys.mapMarkers(campaignId, target.mapId));
        }
    };
    const visionPlayers = (campaign.invitedUsernames ?? []).filter(p => !isCampaignDm(campaign, p.username)).map(p => ({ username: p.username, name: p.characterName || p.username }));
    const changeVision = (next: MapVision) => current && void run(() => updateMap(campaignId, current.id, { vision: next }));
    const fogAll = (mode: MapFogMode) => {
        if (mode === 'dark') showConfirm(t('All dark'), t('Really make the whole map dark?'), t('Map is dark'), () => paintFog({ mode, all: true }));
        else if (mode === 'bright') showConfirm(t('All bright'), t('Really make the whole map bright again?'), t('Map is bright'), () => paintFog({ mode, all: true }));
        else if (mode === 'cover') showConfirm(t('Cover all'), t('Really cover the whole map again?'), t('Map covered'), () => paintFog({ mode, all: true }));
        else showConfirm(t('Reveal all'), t('Really show the whole map to the players?'), t('Map revealed'), () => paintFog({ mode, all: true }));
    };

    // Kampf (höchstens einer je Kampagne, gehört zu einer Karte): DM bereitet vor und steuert, Spieler springen zu Beginn dorthin
    const combatQuery = useCombat(campaignId);
    const combat = combatQuery.data?.combat ?? null;
    const combatHere = combat && combat.mapId === current?.id ? combat : null;
    const fighting = combatHere?.phase === 'running';
    const combatActions = useCombatActions(campaignId);
    const [combatPage, setCombatPage] = useState<{ username: string; n: number } | null>(null);
    const openCombatPage = onOpenCombatPage ?? ((username: string) => setCombatPage(prev => ({ username, n: (prev?.n ?? 0) + 1 })));
    const [setup, setSetup] = useState<'start' | 'add' | null>(null);
    const [markerDetails, setMarkerDetails] = useState(false);
    useEffect(() => { setMarkerDetails(false); }, [selectedMarker]);
    useEffect(() => { setSetup(null); }, [currentId]);
    const seenCombat = useRef<string | null | undefined>(undefined);
    useEffect(() => {
        // Beginnt ein Kampf, während man eine Karte offen hat, geht es dorthin. Ein schon laufender beim Öffnen ist nur eine Frage (unten)
        if (isDm || !combatQuery.isSuccess) return;
        if (seenCombat.current === undefined) { seenCombat.current = combat?.id ?? null; return; }
        if (!combat || seenCombat.current === combat.id || !maps.some(m => m.id === combat.mapId)) return;
        seenCombat.current = combat.id;
        choose(combat.mapId);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [combat?.id, combat?.mapId, combatQuery.isSuccess, maps, isDm]);

    // Spieler öffnen die Karten: einmal fragen, ob sie zum Kampf bzw. zum DM wollen (nicht beim Sprung zu einem Auftrag)
    const arrived = useRef(false);
    useEffect(() => {
        if (arrived.current || isDm || playerView || !chosenId || !combatQuery.isSuccess || live.status !== 'live' || !presence.isSuccess || presence.isFetching) return;
        arrived.current = true;
        if (focus?.questId) return;
        const dmMap = presence.data.find(p => p.isDm)?.mapId;
        const target: Arrival | null = combat ? { mapId: combat.mapId, reason: 'combat' } : dmMap ? { mapId: dmMap, reason: 'dm' } : null;
        if (target && target.mapId !== chosenId && maps.some(m => m.id === target.mapId && !m.locked)) setArrival(target);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isDm, playerView, chosenId, combatQuery.isSuccess, live.status, presence.isSuccess, presence.isFetching]);
    const arrivalMap = arrival && arrival.mapId !== chosenId ? maps.find(m => m.id === arrival.mapId && !m.locked) ?? null : null;
    // Im Kampf gesetzte Figur, die noch nicht mitkämpft: Frage direkt an der Figur
    const [joining, setJoining] = useState<string | null>(null);

    const fighters = useMemo(() => new Map((combatHere?.participants ?? []).flatMap(p => (p.markerId ? [[p.markerId, p] as const] : []))), [combatHere]);
    const marks = useMemo(() => new Map<string, TokenMark>([...fighters].map(([id, p]) =>
        [id, { current: fighting && p.turn === 'current', defeated: p.defeated, conditions: p.conditions, ...(isDm && p.name ? { name: p.name } : {}) }])), [fighters, fighting, isDm]);
    const setupMarkers = useMemo(() => (setup ? selection.flatMap(id => markers.filter(m => m.id === id && !fighters.has(id))) : []), [setup, selection, markers, fighters]);
    const freeTokens = () => markers.filter(m => isTokenMarker(m.type) && !fighters.has(m.id)).map(m => m.id);
    const openSetup = (mode: 'start' | 'add') => {
        setSelectedSound(null);
        setSelectedStroke(null);
        // Schon Ausgewähltes übernehmen, sonst zum Start alle Figuren der Karte
        const chosen = selection.filter(id => !fighters.has(id));
        setSelection((mode === 'add' ? [] : chosen.length > 0 ? chosen : freeTokens()).slice(0, MAX_SELECTED_MARKERS));
        setTool('select');
        setRailPanel(null);
        setSetup(mode);
    };
    const closeSetup = () => { setSetup(null); setTool('move'); setSelection([]); };
    const showParticipant = (p: CombatParticipant) => {
        const target = markers.find(m => m.id === p.markerId);
        if (!target) return;
        if (!setup) { setTool('move'); selectMarker(target.id); }
        canvas.current?.reveal(target);
    };
    const finishCombat = () => showConfirm(t('End combat'), t('Really end the combat? Order, conditions and hit points of the foes are lost.'), t('Combat ended'), async () => {
        await endCombat(campaignId);
        queryClient.setQueryData(queryKeys.combat(campaignId), { combat: null });
    });
    const menuFighter = isDm && !setup && !markerDetails && marker ? fighters.get(marker.id) : undefined;
    const joinMarker = isDm && combatHere && !setup && marker && marker.id === joining && !fighters.has(marker.id) ? marker : null;
    const initiativeOpen = isDm && combatHere?.phase === 'initiative';

    // Monster (nur DM): Sammlung, Wertekasten als Fenster
    const [libraryOpen, setLibraryOpen] = useState(false);
    const [statBlock, setStatBlock] = useState<{ id: string; shownAs: string } | null>(null);
    const openStatBlock = (id: string, shownAs: string) => setStatBlock({ id, shownAs });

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
            // Über dem Fächer losgelassen = doch nicht setzen
            if (moved && document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-rail-panel]')) return;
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
    const players: FigurePlayer[] = isDm ? (campaign.invitedUsernames ?? []).filter(p => !isCampaignDm(campaign, p.username)).map(p => ({
        username: p.username, name: p.characterName || p.username, image: p.characterImage || p.avatar, color: colorOf(campaign.invitedUsernames, p.username),
    })) : [];
    const placePlayer = (player: FigurePlayer, point: { x: number; y: number } | undefined) => {
        if (point) void place('player', point, { label: player.name.slice(0, 60), color: player.color, ref: { type: 'user', id: player.username } });
    };

    // Aufträge als Markierung: Fragezeichen (sonst erster erlaubter Stempel), Text = Auftrag, Verweis auf den Auftrag
    const questStamp: MapStamp | undefined = allowedStamps.includes('question') ? 'question' : allowedStamps[0];
    const questExtra = (quest: Quest) => ({ label: quest.name.slice(0, 60), ref: { type: 'quest' as const, id: quest.id } });
    const onQuestDown = (event: ReactPointerEvent<HTMLButtonElement>, quest: Quest) => { if (questStamp) onStampDown(event, questStamp, questExtra(quest)); };
    const onQuestKey = (quest: Quest) => { const p = canvas.current?.center(); if (p && questStamp) void place(questStamp, p, questExtra(quest)); };

    // DM-Aktionen an der Karte
    const saveMap = async (input: { name: string; image?: string; uploadId?: string; hidden?: boolean; fog?: boolean; stampSize: number | null; questBoardIds: string[]; openEditor: boolean }) => {
        if (formOpen === 'edit' && current) {
            await updateMap(campaignId, current.id, { name: input.name, stampSize: input.stampSize, questBoardIds: input.questBoardIds, ...(input.image ? { image: input.image } : {}), ...(input.uploadId ? { uploadId: input.uploadId } : {}) });
        } else {
            const created = await createMap(campaignId, { name: input.name, image: input.image, uploadId: input.uploadId, hidden: input.hidden, fog: input.fog, stampSize: input.stampSize, questBoardIds: input.questBoardIds });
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
    const bringPlayers = async () => {
        if (!current) return;
        try {
            const names = await bringPlayersToMap(campaignId, current.id);
            toast(names.length > 0
                ? { title: t('Taken along: {{names}}', { names: names.join(', ') }) }
                : { title: t('Nobody to take along'), description: t('No other player has a different map open right now. Whoever opens the maps later is asked whether to join you.') });
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        }
    };
    const toggleLocked = (locked: boolean) => current && run(() => updateMap(campaignId, current.id, { locked }), locked ? t('Map is locked for players') : t('Map is unlocked for players'));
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
    // Offen bleibt ein Fächer nur, solange er zum Werkzeug passt (das Werkzeug wechselt auch von außen)
    const openPanel: RailPanel | null = (railPanel === 'pen' || railPanel === 'eraser') && tool !== railPanel ? null : railPanel === 'shapes' && !shapeOfTool(tool) ? null : railPanel;
    const RAIL_TITLES: Record<RailPanel, string> = {
        figures: isDm ? t('Add') : t('Symbols'), pen: t('Draw'), shapes: t('Areas'), eraser: t('Eraser'), fog: t('Fog of war'), light: t('Light'), sound: t('Soundboard'),
    };
    // Platz für die schwebenden Leisten der eigenen Seite
    const widePanel = isDm && (!!setup || initiativeOpen);
    // Spieler: Schilder oben; DM: Brett links (auf der Kampagnenseite rechts neben der Karte)
    const stripTop = standalone && !isDm && combatHere ? 224 : 0;
    const boardLeft = standalone && isDm && fighting ? 344 : 0;
    const boardBeside = !standalone && isDm && fighting;
    const insets = !standalone ? undefined : {
        left: boardLeft + (toolsShown ? 104 : 28), right: widePanel ? 412 : toolsShown && questList ? 320 : 76,
        top: stripTop + 28, bottom: fighting ? 100 : 28,
    };

    // Am Kartentisch zählt jede Zeile der Kopfleiste: seltenere Knöpfe dort nur als Symbol (Text als Tooltip)
    const compactIcon = cn('mr-2 h-4 w-4', standalone && 'lg:mr-0');
    const compactText = standalone ? 'lg:sr-only' : undefined;
    const mapHead = current && (
            <div className={cn('flex flex-wrap items-center justify-between gap-2', standalone && 'w-full min-w-0 lg:w-auto lg:flex-1')}>
                <div className="flex flex-wrap items-center gap-2">
                    {linkedBoards.map(b => (
                        <button key={b.id} type="button" onClick={() => onOpenQuestboard?.(b.id)} data-testid="map-board-link"
                            className="inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold hover:border-primary">
                            <ScrollText className="h-3.5 w-3.5" />{b.cityName}
                        </button>
                    ))}
                    {(presenceByMap.get(current.id) ?? []).length > 0 && (
                        <span className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="map-presence">
                            {t('Here now:')} <Avatars people={presenceByMap.get(current.id) ?? []} withNames={!standalone} />
                        </span>
                    )}
                    {combat && !combatHere && maps.some(m => m.id === combat.mapId) && <CombatNoticeButton combat={combat} onOpen={() => choose(combat.mapId)} />}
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
                        {!combat && !setup && <Button size="sm" onClick={() => openSetup('start')} data-testid="combat-start" data-tour="map-combat"><Swords className="mr-2 h-4 w-4" />{t('Start combat')}</Button>}
                        <Button size="sm" variant="outline" onClick={() => void bringPlayers()} disabled={isMapClosed(current)} data-testid="map-bring"
                            title={isMapClosed(current) ? t('Players cannot open this map right now.') : t('All players who have another map open switch to this one right away.')}>
                            <Users className="mr-2 h-4 w-4" />{t('Take players along')}
                        </Button>
                        <label className="inline-flex h-9 cursor-pointer items-center gap-2 px-1 text-sm font-semibold" title={t('Locked: players see the map in their list but cannot open it. Whoever is on it has to wait.')}>
                            <Switch checked={current.locked} onCheckedChange={toggleLocked} data-testid="map-lock" /><Lock className="h-4 w-4" aria-hidden />{t('Lock')}
                        </label>
                        <Button size="sm" variant="outline" onClick={toggleHidden} title={current.hidden ? t('Show to players') : t('Hide from players')} data-testid="map-toggle-hidden">
                            {current.hidden ? <Eye className={compactIcon} /> : <EyeOff className={compactIcon} />}<span className={compactText}>{current.hidden ? t('Show to players') : t('Hide from players')}</span>
                        </Button>
                        <Button size="sm" variant="outline" asChild>
                            <a href={`/campaigns/${encodeURIComponent(campaignId)}/map/player?map=${encodeURIComponent(current.id)}`} target="_blank" rel="noopener" data-testid="map-player-view"
                                title={t('Opens a tab that shows what your group sees.')}>
                                <ScanEye className={compactIcon} /><span className={compactText}>{t('Player view')}</span>
                            </a>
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
            <ArrivalDialog arrival={arrivalMap ? arrival : null} mapName={arrivalMap?.name ?? ''} onGo={() => { if (arrivalMap) choose(arrivalMap.id); setArrival(null); }} onStay={() => setArrival(null)} />
            {combatPage && user && <SheetWindows campaign={campaign} viewer={user.username} isDm={isDm} open={false} onOpenChange={() => undefined} combatPage={combatPage} remember={false} />}
            <div className={standalone ? 'tv-top flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2' : 'mb-3'}>
            {lead}
            <MapPicker maps={maps} boards={visibleBoards} currentId={chosenId} presenceByMap={presenceByMap} isDm={isDm}
                onChoose={choose} onAdd={isDm ? () => setFormOpen('create') : undefined} />

            {standalone && mapHead}
            {standalone && (
                <div className="flex items-center gap-1">
                    {!playerView && <Button variant="ghost" size="icon" className="hidden h-9 w-9 lg:inline-flex" aria-pressed={toolsShown} onClick={() => setToolsShown(!toolsShown)} data-testid="map-toggle-tools"
                        aria-label={toolsShown ? t('Hide tools') : t('Show tools')} title={toolsShown ? t('Hide tools') : t('Show tools')}><PanelsTopLeft className="h-4 w-4" /></Button>}
                    {/* Live-Verbindung direkt neben hell/dunkel */}
                    {!playerView && <SoundControl />}
                    {/* Kartentisch hat keine Kopfzeile mit „?“ */}
                    {!playerView && <Button variant="ghost" size="icon" className="h-9 w-9" onClick={() => tour.start('map')} data-testid="map-help"
                        aria-label={t('Help & tour')} title={t('Help & tour')}><CircleHelp className="h-4 w-4" /></Button>}
                    <LiveStatusIcon />
                    <TavernThemeToggle />
                </div>
            )}
            </div>

            {playerView && focus && !maps.some(m => m.id === focus.id) && (
                <p className="cr-plain mx-3 mt-2 px-4 py-2 text-center text-sm font-semibold" data-testid="player-view-hidden">{t('The map you came from is hidden from players. They see only the maps in this list.')}</p>
            )}
            {lockedMap && (
                <div className={cn('flex flex-col items-center justify-center gap-3 cr-plain py-16 text-center', standalone && 'm-3 flex-1')} data-testid="map-locked">
                    <Lock className="h-10 w-10 text-muted-foreground" aria-hidden />
                    <h3 className="font-headline text-2xl">{t('The DM has locked this map')}</h3>
                    <p className="max-w-md text-muted-foreground">{t('It opens by itself as soon as the DM unlocks it.')}</p>
                </div>
            )}
            {current && (
                <section className={standalone ? 'contents' : 'cr-pan block'}><div className={standalone ? 'contents' : 'cr-in space-y-3'}>
                    {!standalone && mapHead}
                    <div className={cn('grid grid-cols-[minmax(0,1fr)] gap-4', standalone
                        ? cn('p-3 lg:relative lg:block lg:min-h-0 lg:flex-1 lg:p-0', stripTop > 0 && 'lg:[--ct:224px]', boardLeft > 0 && 'lg:[--cl:344px]')
                        : boardBeside ? 'lg:grid-cols-[74px_minmax(0,1fr)_340px] lg:grid-rows-[auto_1fr]'
                        : widePanel ? 'lg:grid-cols-[74px_minmax(0,1fr)_340px]' : 'lg:grid-cols-[74px_minmax(0,1fr)_250px]')}>
                        {combatHere && !isDm && <CombatStrip combat={combatHere} actions={combatActions} onTable={standalone} onSelect={showParticipant} />}
                        {fighting && isDm && <CombatBoard combat={combatHere} actions={combatActions} onTable={standalone} onSelect={showParticipant} onAdd={() => openSetup('add')} onEnd={finishCombat}
                            className={standalone ? undefined : 'lg:col-start-3 lg:row-start-1'} />}
                        <div className={cn(boardBeside && 'lg:row-span-2', standalone ? cn('lg:contents', !toolsShown && 'lg:hidden') : 'lg:h-full', playerView && 'hidden lg:hidden')}>
                            <ToolRail isDm={isDm} onTable={standalone} tool={tool} onTool={setTool} panel={openPanel} onPanel={setRailPanel} canPlace={allowedStamps.length > 0} fogOn={current.fog} darkOn={!!fog?.dark || (lighting?.lights.length ?? 0) > 0} soundOn={soundOn}
                                title={openPanel ? RAIL_TITLES[openPanel] : ''}>
                                {openPanel === 'figures' && (
                                    <FiguresPanel campaignId={campaignId} isDm={isDm} tab={figureTab} onTab={setFigureTab} stamps={allowedStamps} players={players}
                                        onStampDown={onStampDown} onStampKey={stamp => { const p = canvas.current?.center(); if (p) void place(stamp, p); }} onPickIcon={() => setIconPickerOpen(true)}
                                        onPlayerDown={(e, player) => startDrag(e, size => <PlayerToken name={player.name} image={player.image} color={player.color} size={size} />, true, point => placePlayer(player, point))}
                                        onPlayerKey={player => placePlayer(player, canvas.current?.center())}
                                        onMonsterDown={(e, icon, extra) => startDrag(e, icon, true, point => void place('monster', point, extra))}
                                        onMonsterKey={extra => { const point = canvas.current?.center(); if (point) void place('monster', point, extra); }}
                                        onOpenLibrary={() => setLibraryOpen(true)} />
                                )}
                                {(openPanel === 'pen' || openPanel === 'shapes' || openPanel === 'eraser') && (
                                    <DrawPanel mode={openPanel} tool={tool} onTool={setTool} pen={pen} onPen={setPen} canUndo={myStrokes.some(id => strokes.some(s => s.id === id))} onUndo={undo}
                                        isDm={isDm} hasStrokes={strokes.length > 0} onClear={clearAll} scale={current.scale} />
                                )}
                                {openPanel === 'fog' && (
                                    <FogToolbar mode={!current.fog ? 'off' : vision.enabled ? 'players' : 'dm'} onMode={changeFogMode} tool={tool} onTool={setTool} brush={fogBrush} onBrush={setFogBrush} onAll={fogAll}
                                        vision={vision} onVision={changeVision} players={visionPlayers} showSight={showSight} onShowSight={setShowSight}
                                        key={`fog-${current.id}`} style={current.fogStyle} image={current.image} onStyle={fogStyle => void run(() => updateMap(campaignId, current.id, { fogStyle }))} />
                                )}
                                {openPanel === 'light' && (
                                    <LightToolbar fogOn={current.fog} tool={tool} onTool={setTool} brush={fogBrush} onBrush={setFogBrush} onAll={fogAll} lights={lighting?.lights.length ?? 0} />
                                )}
                                {openPanel === 'sound' && <Soundboard campaignId={campaignId} mapId={current.id} onPlaceStart={(e, icon, onDrop) => startDrag(e, icon, true, onDrop)} />}
                            </ToolRail>
                        </div>
                        <div className={cn('min-w-0', boardBeside && 'lg:row-span-2', standalone ? 'isolate flex flex-col gap-2 lg:absolute lg:inset-0 lg:block' : 'space-y-2')}>
                            <div className={cn('relative', standalone && 'lg:h-full')}>
                            {combatHere && !isDm && <><TurnRibbon combat={combatHere} onTable={standalone} /><RollInitiativeCard combat={combatHere} actions={combatActions} onTable={standalone} /></>}
                            <MapCanvas
                                key={current.id}
                                ref={canvas}
                                imageUrl={imageUrl}
                                tiles={current.tiles}
                                tileFog={tileFog}
                                onTilesSettled={onTilesSettled}
                                stampSize={current.stampSize}
                                scale={current.scale}
                                grid={current.grid}
                                className={standalone ? 'h-[75dvh] lg:h-full lg:rounded-none lg:border-0' : undefined}
                                table={insets}
                                sheet={sheet}
                                sides={sides}
                                markers={markers}
                                selectedIds={selection}
                                onSelect={setup ? id => { if (id) selectMarker(id, 'toggle'); } : selectMarker}
                                onSelectMany={setup ? ids => { if (ids.length > 0) selectMany(ids, true); } : selectMany}
                                marks={marks}
                                menu={joinMarker ? {
                                    markerId: joinMarker.id,
                                    node: <CombatJoinCard key={joinMarker.id} marker={joinMarker} actions={combatActions} onDone={() => { setJoining(null); setSelectedMarker(null); }} />,
                                } : menuFighter && marker && tool === 'move' ? {
                                    markerId: marker.id,
                                    node: <CombatTokenMenu key={menuFighter.id} p={menuFighter} marker={marker} actions={combatActions} onMarker={patch => void change(marker.id, patch)} onDelete={() => remove(marker)} onDetails={() => setMarkerDetails(true)} onStatBlock={openStatBlock} />,
                                } : null}
                                doors={doorsQuery.data}
                                doorMode={isDm ? 'dm' : 'player'}
                                onDoor={playerView ? undefined : (door, state, secret) => void changeDoor(door, state, secret)}
                                onMove={(id, x, y, facing) => change(id, facing === undefined ? { x, y } : { x, y, facing })}
                                onRotate={(id, facing) => change(id, { facing })}
                                onDragging={reportDrag}
                                movingIds={movingIds}
                                selectedBy={selectedBy}
                                vision={vision.enabled}
                                sight={sight}
                                seen={sightTokens?.seen}
                                lights={isDm && current.fog && !playerView ? lighting?.lights : undefined}
                                lit={isDm && current.fog && !playerView ? lighting?.lit : undefined}
                                selectedLightId={selectedLight}
                                onSelectLight={id => { setSelectedLight(id); if (id) { setSelectedMarker(null); setSelectedSound(null); } }}
                                onLightMove={(id, x, y) => { const light = lighting?.lights.find(l => l.id === id); if (light) void changeLight({ ...light, x, y }); }}
                                onPlaceLight={tool === 'lightPlace' ? placeLight : undefined}
                                shade={shade}
                                onPeek={playerView || setup ? undefined : (target, wallId) => void peek(target, wallId)}
                                dim={dim}
                                strokes={strokes}
                                tool={tool}
                                pen={pen}
                                onDraw={points => void draw(points)}
                                selectedStrokeId={selectedStroke}
                                onSelectStroke={id => { if (playerView) return; setSelectedStroke(id); if (id) { setSelectedMarker(null); setSelectedSound(null); } }}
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
                            {fighting && <CombatTurnBar onOpenSheet={openCombatPage} combat={combatHere} actions={combatActions} onTable={standalone} isDm={isDm} />}
                            </div>
                        </div>
                        <div className={cn('flex min-w-0 flex-col gap-4', boardBeside && 'lg:col-start-3 lg:row-start-2', standalone && 'lg:absolute lg:right-[calc(3.5rem+min(var(--ct,0px),2.5rem))] lg:top-[calc(0.75rem+var(--ct,0px))] lg:z-10 lg:max-h-[calc(100%-1.5rem-var(--ct,0px))] lg:overflow-y-auto', standalone && (widePanel ? 'lg:w-[340px]' : 'lg:w-60'))}>
                        {isDm && setup && <CombatSetupPanel campaignId={campaignId} mapId={current.id} mapHidden={isMapClosed(current)} markers={setupMarkers} combat={setup === 'add' ? combatHere : null} actions={combatActions}
                            onRemove={id => setSelection(prev => prev.filter(x => x !== id))} onSelectAll={() => selectMany(freeTokens(), true)} onClose={closeSetup} />}
                        {initiativeOpen && !setup && <InitiativePanel combat={combatHere!} actions={combatActions} onAdd={() => openSetup('add')} onEnd={finishCombat} onSelect={showParticipant} />}
                        {markerDetails && marker && fighters.has(marker.id) && (
                            <Button size="sm" variant="outline" onClick={() => setMarkerDetails(false)} data-testid="combat-back-to-menu"><Undo2 className="mr-2 h-4 w-4" />{t('Back to the combat menu')}</Button>
                        )}
                        {isDm && shownLight && !playerView && !marker && (
                            <LightPanel key={shownLight.id} light={shownLight} unit={lightUnit} onLive={previewLight} onChange={light => void changeLight(light)}
                                onDelete={() => { setSelectedLight(null); void changeLight(null, shownLight.id); }} onClose={() => setSelectedLight(null)} />
                        )}
                        {isDm && selectedSound && (
                            <SoundEmitterPanel campaignId={campaignId} mapId={current.id} emitterId={selectedSound} onClose={() => setSelectedSound(null)} />
                        )}
                        {multi.length > 1 && !setup && (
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
                        <div className={cn(standalone && !marker && 'lg:hidden', (selectedSound || multi.length > 1 || initiativeOpen) && !marker && 'hidden', (setup || menuFighter || joinMarker) && 'hidden')}>
                        {isDm && combatHere && marker && isTokenMarker(marker.type) && !fighters.has(marker.id) && (
                            <Button size="sm" className="mb-2 w-full" onClick={() => setJoining(marker.id)} data-testid="combat-join-open"><Swords className="mr-2 h-4 w-4" />{t('Join the fight')}</Button>
                        )}
                        <MarkerPanel
                            campaignId={campaignId}
                            marker={marker}
                            isDm={isDm}
                            allowedStamps={allowedStamps}
                            onChange={change}
                            onDelete={remove}
                            onOpenQuestboard={onOpenQuestboard}
                            linkedBoards={linkedBoards}
                            onStatBlock={openStatBlock}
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
            {isDm && <CreatureLibrary campaignId={campaignId} open={libraryOpen} onOpenChange={setLibraryOpen} />}
            {isDm && statBlock && <CreatureWindow campaignId={campaignId} creatureId={statBlock.id} shownAs={statBlock.shownAs} onClose={() => setStatBlock(null)} />}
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
