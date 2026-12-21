'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { CircleHelp, Hand, Loader2, Magnet, Map as MapIcon, Minus, MousePointer2, Plus, Redo2, Ruler, Spline, Square, Trash2, Undo2, Waypoints, Grid3x3 } from 'lucide-react';
import {
    DEFAULT_GRID_COLOR, EMPTY_MAP_SCENE, MAP_PEEK_MODES, canBePeeked, MAP_STAMP_SIZE_MAX, MAP_STAMP_SIZE_MIN, MAP_WALL_KINDS, MAX_MAP_WALLS, defaultWallHeight,
    type MapPeekMode, type MapDoorState, type MapGrid, type MapScale, type MapScene, type MapUnit, type MapWall, type MapWallKind,
} from '@tavern/shared';
import type { MapInfo } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { errorText } from '@/lib/api-error';
import { saveMapScene } from '@/lib/data-service';
import { queryKeys, useInvalidate, useMapScene } from '@/lib/queries';
import { handleImageError } from '@/lib/image-expiry';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { useTour, useTourPage } from '@/components/tour/tour-provider';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { TileLayer } from '../tile-layer';
import { GridLayer } from '../grid-layer';
import {
    controlThrough, dist, distToWall, endsAt, gridPx, insertOpening, newWallId, pxToUnits, roomWalls, same, snapAngle, snapPoint, toNorm, toNormLoose, toPx,
    wallInBox, wallLengthPx, wallMid, wallPath, wallPx, type Pt, type SnapKind, type Snapped,
} from './geometry';

type Tool = 'select' | 'pan' | 'line' | 'curve' | 'room' | 'measure';
type Draft =
    | { tool: 'line'; points: Pt[] }
    | { tool: 'curve'; a: Pt; b?: Pt }
    | { tool: 'room'; start: Pt; end: Pt }
    | { tool: 'measure'; a: Pt; b: Pt; done: boolean }
    | { tool: 'box'; start: Pt; end: Pt; add: boolean };

/** Farben je Art (auch Legende in der Leiste). Geheimtüren lila, offene Türen gestrichelt. */
const KIND_STYLE: Record<MapWallKind, { color: string; dash?: string }> = {
    wall: { color: '#e5484d' },
    low: { color: '#f5a524', dash: '7 4' },
    door: { color: '#30a46c' },
    window: { color: '#0ea5e9', dash: '2 3' },
};
const SECRET_COLOR = '#8e4ec6';
const KIND_LABEL: Record<MapWallKind, 'Wall' | 'Low wall' | 'Door' | 'Window'> = { wall: 'Wall', low: 'Low wall', door: 'Door', window: 'Window' };
const DOOR_LABEL: Record<MapDoorState, 'Closed' | 'Open' | 'Locked'> = { closed: 'Closed', open: 'Open', locked: 'Locked' };

const PEEK_LABEL: Record<MapPeekMode, 'Players and DM' | 'DM only' | 'Nobody'> = { players: 'Players and DM', dm: 'DM only', off: 'Nobody' };

/** Fangradius und Trefferradius in Bildschirm-Pixeln. */
const SNAP_PX = 12;
const HIT_PX = 8;
const MAX_ZOOM = 16;
const HISTORY = 100;

const isTyping = (target: EventTarget | null) => target instanceof HTMLElement && !!target.closest('input, textarea, select, [contenteditable="true"]');

/**
 * Karteneditor (nur DM, Vollbild): Maßstab messen, Raster einstellen, Wände/Halbwände/Türen/Fenster zeichnen.
 * Werkzeuge: Auswahl (Enden/Biegung/ganze Wände ziehen, Rahmen mit gedrückter Umschalttaste), Hand, Linienzug
 * (Klick setzt Punkte, Doppelklick/Enter beendet, Klick auf den Anfang schließt), Kurve (Anfang, Ende, Biegung),
 * Raum (Rechteck ziehen), Maßstab (Strecke ziehen, Länge eingeben). Umschalt = 15°-Schritte, Alt = ohne Magnet.
 * Gespeichert wird erst mit „Speichern“ (eine Anfrage für die ganze Szene).
 */
export function MapEditor({ campaignId, map, open, onOpenChange, onStampSize }: {
    campaignId: string;
    map: MapInfo | null;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Stempelgröße der Karte an ein Rasterfeld anpassen (Anteil der Kartenbreite). */
    onStampSize?: (size: number) => Promise<void>;
}) {
    const { t } = useI18n();
    const tour = useTour();
    const invalidate = useInvalidate();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const sceneQuery = useMapScene(campaignId, map?.id ?? null, open);

    // Arbeitskopie: einmal je Öffnen aus dem Server übernommen
    const [scale, setScale] = useState<MapScale | null>(null);
    const [grid, setGrid] = useState<MapGrid | null>(null);
    const [walls, setWalls] = useState<MapWall[]>([]);
    const [past, setPast] = useState<MapWall[][]>([]);
    const [future, setFuture] = useState<MapWall[][]>([]);
    const [dirty, setDirtyState] = useState(false);
    // Zähler je Änderung: was während des Speicherns geändert wird, bleibt ungespeichert
    const edits = useRef(0);
    const setDirty = (value: boolean) => { if (value) edits.current += 1; setDirtyState(value); };
    const [loaded, setLoaded] = useState(false);
    const [saving, setSaving] = useState(false);
    useEffect(() => { if (!open) setLoaded(false); }, [open]);
    useEffect(() => {
        if (!open || loaded || !sceneQuery.data) return;
        const scene = sceneQuery.data ?? EMPTY_MAP_SCENE;
        setScale(scene.scale); setGrid(scene.grid); setWalls(scene.walls);
        setPast([]); setFuture([]); setDirty(false); setSelection(new Set()); setDraft(null); setLoaded(true);
    }, [open, loaded, sceneQuery.data]);

    const [tool, setToolState] = useState<Tool>('line');
    const [kind, setKind] = useState<MapWallKind>('wall');
    const [magnet, setMagnet] = useState(true);
    const [gridSnap, setGridSnap] = useState(false);
    const [selection, setSelection] = useState<Set<string>>(() => new Set());
    const [draft, setDraft] = useState<Draft | null>(null);
    const [cursor, setCursor] = useState<Snapped | null>(null);
    const setTool = (next: Tool) => { setToolState(next); setDraft(null); };

    // ---------------------------------------------------------------- Ansicht (Zoom/Verschieben)
    const viewport = useRef<HTMLDivElement>(null);
    const [imageAspect, setAspect] = useState(1.5);
    const aspect = map?.tiles ? map.tiles.width / map.tiles.height : imageAspect;
    const [size, setSize] = useState({ w: 0, h: 0 });
    const [view, setView] = useState({ x: 0, y: 0, z: 1 });
    useEffect(() => {
        const el = viewport.current;
        if (!el || !open) return;
        const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
        observer.observe(el);
        return () => observer.disconnect();
    }, [open, loaded]);
    const world = useMemo(() => {
        if (!size.w || !size.h) return { w: 0, h: 0 };
        const pad = 24;
        const aw = size.w - pad * 2;
        const ah = size.h - pad * 2;
        return aw / ah > aspect ? { w: ah * aspect, h: ah } : { w: aw, h: aw / aspect };
    }, [size.w, size.h, aspect]);
    const home = useCallback(() => setView({ z: 1, x: (size.w - world.w) / 2, y: (size.h - world.h) / 2 }), [size.w, size.h, world.w, world.h]);
    useEffect(() => { home(); }, [home]);
    const maxZoom = map?.tiles && world.w ? Math.max(MAX_ZOOM, map.tiles.width * 2 / world.w) : MAX_ZOOM;
    const zoomAt = useCallback((factor: number, px?: number, py?: number) => {
        setView(v => {
            const z = Math.min(maxZoom, Math.max(0.5, v.z * factor));
            const cx = px ?? size.w / 2;
            const cy = py ?? size.h / 2;
            return { z, x: cx - (cx - v.x) * (z / v.z), y: cy - (cy - v.y) * (z / v.z) };
        });
    }, [size.w, size.h, maxZoom]);
    useEffect(() => {
        const el = viewport.current;
        if (!el) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const rect = el.getBoundingClientRect();
            zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX - rect.left, event.clientY - rect.top);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [zoomAt, loaded]);
    const toWorld = (clientX: number, clientY: number): Pt => {
        const rect = viewport.current!.getBoundingClientRect();
        return { x: (clientX - rect.left - view.x) / view.z, y: (clientY - rect.top - view.y) / view.z };
    };

    // ---------------------------------------------------------------- Bearbeiten mit Verlauf
    const unit: MapUnit = scale?.unit ?? 'm';
    const cell = gridPx(scale, grid, world.w, world.h);
    const pxWalls = useMemo(() => new Map(walls.map(wall => [wall.id, wallPx(wall, world.w, world.h)])), [walls, world.w, world.h]);

    const commit = (next: MapWall[]) => {
        setPast(p => [...p.slice(-HISTORY + 1), walls]);
        setFuture([]);
        setWalls(next);
        setDirty(true);
    };
    const undo = () => {
        if (draft) { setDraft(null); return; }
        const prev = past.at(-1);
        if (!prev) return;
        setFuture(f => [walls, ...f]);
        setPast(p => p.slice(0, -1));
        setWalls(prev);
        setSelection(s => new Set([...s].filter(id => prev.some(w => w.id === id))));
        setDirty(true);
    };
    const redo = () => {
        const next = future[0];
        if (!next) return;
        setPast(p => [...p, walls]);
        setFuture(f => f.slice(1));
        setWalls(next);
        setDirty(true);
    };
    const addWalls = (added: MapWall[]) => {
        if (walls.length + added.length > MAX_MAP_WALLS) { toast({ title: t('Too many walls'), description: t('A map can have at most {{n}} walls.', { n: MAX_MAP_WALLS }), variant: 'destructive' }); return; }
        let next = walls;
        for (const wall of added) next = wall.kind === 'door' || wall.kind === 'window' ? insertOpening(next, wall, world.w, world.h) : [...next, wall];
        commit(next);
    };
    const newWall = (a: Pt, b: Pt, c?: Pt): MapWall => ({
        id: newWallId(), kind, a: toNorm(a, world.w, world.h), b: toNorm(b, world.w, world.h),
        ...(c ? { c: toNormLoose(c, world.w, world.h) } : {}),
        ...(kind === 'door' ? { door: { state: 'closed' as const, secret: false } } : {}),
    });
    const removeSelected = () => {
        if (selection.size === 0) return;
        commit(walls.filter(w => !selection.has(w.id)));
        setSelection(new Set());
    };
    const updateSelected = (patch: (wall: MapWall) => MapWall) => commit(walls.map(w => (selection.has(w.id) ? patch(w) : w)));

    // ---------------------------------------------------------------- Einrasten
    const snap = (raw: Pt, event: { shiftKey: boolean; altKey: boolean }, from?: Pt, exclude?: Set<string>): Snapped => {
        if (from && event.shiftKey) return { p: snapAngle(from, raw), kind: 'angle' };
        return snapPoint(raw, {
            walls, w: world.w, h: world.h, radius: SNAP_PX / view.z, magnet: magnet && !event.altKey,
            onWalls: kind === 'door' || kind === 'window', grid: gridSnap && !event.altKey ? cell : null, exclude,
        });
    };
    const draftFrom = (): Pt | undefined => {
        if (!draft) return undefined;
        if (draft.tool === 'line') return draft.points.at(-1);
        if (draft.tool === 'curve' && !draft.b) return draft.a;
        if (draft.tool === 'measure' && !draft.done) return draft.a;
        return undefined;
    };

    // ---------------------------------------------------------------- Zeiger
    const drag = useRef<
        | { type: 'pan'; start: Pt; view: typeof view }
        | { type: 'ends'; refs: { id: string; end: 'a' | 'b' }[]; ids: Set<string>; before: MapWall[]; moved: boolean }
        | { type: 'bend'; id: string; before: MapWall[]; moved: boolean }
        | { type: 'move'; start: Pt; ids: Set<string>; before: MapWall[]; moved: boolean }
        | null
    >(null);
    const spaceDown = useRef(false);

    const hitWall = (p: Pt): string | null => {
        let best: string | null = null;
        let bestD = HIT_PX / view.z;
        for (const wall of walls) {
            const d = distToWall(p, pxWalls.get(wall.id)!);
            if (d <= bestD) { best = wall.id; bestD = d; }
        }
        return best;
    };

    const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if ((event.target as HTMLElement).closest('[data-editor-control]')) return;
        if (world.w === 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const raw = toWorld(event.clientX, event.clientY);
        // Mittlere/rechte Taste, Leertaste oder Hand = verschieben
        if (event.button === 1 || event.button === 2 || spaceDown.current || tool === 'pan') {
            drag.current = { type: 'pan', start: { x: event.clientX, y: event.clientY }, view };
            return;
        }
        if (event.button !== 0) return;
        const from = draftFrom();
        const s = snap(raw, event, from);
        const p = s.p;

        if (tool === 'select') {
            // Griffe der Auswahl: Biegung, dann Enden
            for (const id of selection) {
                const wall = pxWalls.get(id);
                if (wall && dist(raw, wallMid(wall)) <= HIT_PX / view.z) {
                    drag.current = { type: 'bend', id, before: walls, moved: false };
                    return;
                }
            }
            for (const wall of walls) {
                const px = pxWalls.get(wall.id)!;
                for (const end of [px.a, px.b]) {
                    if (dist(raw, end) <= HIT_PX / view.z) {
                        const refs = endsAt(walls, end, world.w, world.h);
                        drag.current = { type: 'ends', refs, ids: new Set(refs.map(r => r.id)), before: walls, moved: false };
                        if (!selection.has(wall.id) && !event.shiftKey) setSelection(new Set([wall.id]));
                        return;
                    }
                }
            }
            const hit = hitWall(raw);
            if (hit) {
                const next = event.shiftKey ? new Set(selection) : selection.has(hit) ? new Set(selection) : new Set([hit]);
                if (event.shiftKey && next.has(hit)) next.delete(hit); else next.add(hit);
                setSelection(next);
                drag.current = { type: 'move', start: raw, ids: next, before: walls, moved: false };
                return;
            }
            setDraft({ tool: 'box', start: raw, end: raw, add: event.shiftKey });
            return;
        }
        if (tool === 'line') {
            if (!draft || draft.tool !== 'line') { setDraft({ tool: 'line', points: [p] }); return; }
            const last = draft.points.at(-1)!;
            if (same(last, p, 1)) return;
            // Klick auf den Anfang schließt den Linienzug
            const closes = draft.points.length >= 2 && dist(draft.points[0], p) <= SNAP_PX / view.z;
            const end = closes ? draft.points[0] : p;
            addWalls([newWall(last, end)]);
            setDraft(closes ? null : { tool: 'line', points: [...draft.points, end] });
            return;
        }
        if (tool === 'curve') {
            if (!draft || draft.tool !== 'curve') { setDraft({ tool: 'curve', a: p }); return; }
            if (!draft.b) { if (!same(draft.a, p, 1)) setDraft({ ...draft, b: p }); return; }
            addWalls([newWall(draft.a, draft.b, controlThrough(draft.a, draft.b, raw))]);
            setDraft(null);
            return;
        }
        if (tool === 'room') { setDraft({ tool: 'room', start: p, end: p }); return; }
        if (tool === 'measure') { setDraft({ tool: 'measure', a: p, b: p, done: false }); return; }
    };

    const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (world.w === 0) return;
        const raw = toWorld(event.clientX, event.clientY);
        const d = drag.current;
        if (d?.type === 'pan') {
            setView({ ...d.view, x: d.view.x + event.clientX - d.start.x, y: d.view.y + event.clientY - d.start.y });
            return;
        }
        if (d?.type === 'ends') {
            const s = snap(raw, event, undefined, d.ids);
            const n = toNorm(s.p, world.w, world.h);
            d.moved = true;
            setCursor(s);
            setWalls(d.before.map(wall => {
                const ends = d.refs.filter(r => r.id === wall.id);
                if (ends.length === 0) return wall;
                return ends.reduce((acc, r) => ({ ...acc, [r.end]: n }), wall);
            }));
            return;
        }
        if (d?.type === 'bend') {
            d.moved = true;
            setWalls(d.before.map(wall => {
                if (wall.id !== d.id) return wall;
                const px = wallPx(wall, world.w, world.h);
                return { ...wall, c: toNormLoose(controlThrough(px.a, px.b, raw), world.w, world.h) };
            }));
            return;
        }
        if (d?.type === 'move') {
            const dx = (raw.x - d.start.x) / world.w;
            const dy = (raw.y - d.start.y) / world.h;
            if (!d.moved && Math.hypot(dx * world.w, dy * world.h) * view.z < 3) return;
            d.moved = true;
            const shift = (p: [number, number]): [number, number] => [Math.min(1, Math.max(0, p[0] + dx)), Math.min(1, Math.max(0, p[1] + dy))];
            setWalls(d.before.map(wall => (d.ids.has(wall.id) ? { ...wall, a: shift(wall.a), b: shift(wall.b), ...(wall.c ? { c: [wall.c[0] + dx, wall.c[1] + dy] as [number, number] } : {}) } : wall)));
            return;
        }
        if (draft?.tool === 'box') { setDraft({ ...draft, end: raw }); return; }
        const from = draftFrom();
        const s = tool === 'select' || tool === 'pan' ? null : snap(raw, event, from);
        setCursor(s);
        if (draft?.tool === 'room' && s) {
            let end = s.p;
            if (event.shiftKey) { const side = Math.max(Math.abs(end.x - draft.start.x), Math.abs(end.y - draft.start.y)); end = { x: draft.start.x + Math.sign(end.x - draft.start.x || 1) * side, y: draft.start.y + Math.sign(end.y - draft.start.y || 1) * side }; }
            setDraft({ ...draft, end });
        }
        if (draft?.tool === 'measure' && !draft.done && s) setDraft({ ...draft, b: s.p });
    };

    const onPointerUp = () => {
        const d = drag.current;
        drag.current = null;
        if (d && (d.type === 'ends' || d.type === 'bend' || d.type === 'move') && d.moved) {
            setPast(p => [...p.slice(-HISTORY + 1), d.before]);
            setFuture([]);
            setDirty(true);
            setCursor(null);
            return;
        }
        if (draft?.tool === 'box') {
            const inBox = walls.filter(wall => wallInBox(pxWalls.get(wall.id)!, draft.start, draft.end)).map(w => w.id);
            setSelection(dist(draft.start, draft.end) * view.z < 3 ? (draft.add ? selection : new Set()) : new Set([...(draft.add ? selection : []), ...inBox]));
            setDraft(null);
            return;
        }
        if (draft?.tool === 'room') {
            if (Math.abs(draft.end.x - draft.start.x) * view.z > 4 && Math.abs(draft.end.y - draft.start.y) * view.z > 4) {
                addWalls(roomWalls(draft.start, draft.end, kind === 'door' || kind === 'window' ? 'wall' : kind, world.w, world.h));
            }
            setDraft(null);
            return;
        }
        if (draft?.tool === 'measure' && !draft.done) {
            if (dist(draft.a, draft.b) * view.z < 4) { setDraft(null); return; }
            setDraft({ ...draft, done: true });
        }
    };

    const finishLine = () => { if (draft?.tool === 'line') setDraft(null); };

    // ---------------------------------------------------------------- Tastatur
    const keyRef = useRef<(event: KeyboardEvent) => void>(() => {});
    keyRef.current = (event: KeyboardEvent) => {
        if (isTyping(event.target)) return;
        if (event.key === ' ') { spaceDown.current = event.type === 'keydown'; event.preventDefault(); return; }
        if (event.type !== 'keydown') return;
        const mod = event.ctrlKey || event.metaKey;
        if (mod && event.key.toLowerCase() === 'z') { event.preventDefault(); if (event.shiftKey) redo(); else undo(); return; }
        if (mod && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); return; }
        if (event.key === 'Escape') { event.preventDefault(); if (draft) setDraft(null); else setSelection(new Set()); return; }
        if (event.key === 'Enter') { finishLine(); return; }
        if (event.key === 'Delete' || event.key === 'Backspace') { event.preventDefault(); removeSelected(); return; }
        if (mod) return;
        const keys: Record<string, Tool> = { v: 'select', h: 'pan', l: 'line', c: 'curve', r: 'room', m: 'measure' };
        if (keys[event.key.toLowerCase()]) { setTool(keys[event.key.toLowerCase()]); return; }
        const kinds: Record<string, MapWallKind> = { 1: 'wall', 2: 'low', 3: 'door', 4: 'window' };
        if (kinds[event.key]) setKind(kinds[event.key]);
    };
    useEffect(() => {
        if (!open) return;
        const handler = (event: KeyboardEvent) => keyRef.current(event);
        window.addEventListener('keydown', handler);
        window.addEventListener('keyup', handler);
        return () => { window.removeEventListener('keydown', handler); window.removeEventListener('keyup', handler); };
    }, [open]);

    // ---------------------------------------------------------------- Speichern/Schließen
    const save = async () => {
        if (!map) return;
        setSaving(true);
        const at = edits.current;
        try {
            const scene: MapScene = { scale, grid: scale ? grid : null, walls };
            await saveMapScene(campaignId, map.id, scene);
            if (edits.current === at) setDirtyState(false);
            await invalidate(queryKeys.maps(campaignId));
            toast({ title: t('Map saved') });
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        } finally {
            setSaving(false);
        }
    };
    const close = () => {
        if (!dirty) { onOpenChange(false); return; }
        showConfirm(t('Discard changes?'), t('The map editor has unsaved changes.'), t('Changes discarded'), async () => { setDirty(false); onOpenChange(false); });
    };

    // ---------------------------------------------------------------- Anzeige
    const fmt = (n: number | null) => (n === null ? '–' : `${new Intl.NumberFormat(undefined, { maximumFractionDigits: n < 10 ? 2 : 1 }).format(n)} ${unit}`);
    const units = (px: number) => pxToUnits(px, world.w, scale);
    const selected = walls.filter(w => selection.has(w.id));
    const z = view.z;
    const cursorClass = tool === 'pan' ? 'cursor-grab' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair';

    const preview = (() => {
        if (!cursor && !draft) return null;
        const c = cursor?.p;
        const style = KIND_STYLE[kind];
        const line = (a: Pt, b: Pt, extra?: { dash?: string; color?: string }) => (
            <path d={`M${a.x} ${a.y}L${b.x} ${b.y}`} stroke={extra?.color ?? style.color} strokeWidth={3 / z} strokeDasharray={extra?.dash ?? style.dash ? (extra?.dash ?? style.dash)!.split(' ').map(v => Number(v) / z).join(' ') : undefined} opacity={0.8} />
        );
        if (draft?.tool === 'line' && c) return <>{draft.points.slice(1).map((p, i) => <g key={i}>{line(draft.points[i], p)}</g>)}{line(draft.points.at(-1)!, c)}</>;
        if (draft?.tool === 'curve' && c) {
            if (!draft.b) return line(draft.a, c);
            const ctl = controlThrough(draft.a, draft.b, c);
            return <path d={`M${draft.a.x} ${draft.a.y}Q${ctl.x} ${ctl.y} ${draft.b.x} ${draft.b.y}`} stroke={style.color} strokeWidth={3 / z} opacity={0.8} fill="none" />;
        }
        if (draft?.tool === 'room') {
            const x = Math.min(draft.start.x, draft.end.x); const y = Math.min(draft.start.y, draft.end.y);
            return <rect x={x} y={y} width={Math.abs(draft.end.x - draft.start.x)} height={Math.abs(draft.end.y - draft.start.y)} stroke={KIND_STYLE.wall.color} strokeWidth={3 / z} fill="none" opacity={0.8} />;
        }
        if (draft?.tool === 'measure') return line(draft.a, draft.b, { color: '#facc15', dash: '6 4' });
        if (draft?.tool === 'box') {
            const x = Math.min(draft.start.x, draft.end.x); const y = Math.min(draft.start.y, draft.end.y);
            return <rect x={x} y={y} width={Math.abs(draft.end.x - draft.start.x)} height={Math.abs(draft.end.y - draft.start.y)} stroke="#fff" strokeWidth={1 / z} strokeDasharray={`${4 / z} ${3 / z}`} fill="rgb(255 255 255 / .08)" />;
        }
        return null;
    })();
    const liveLength = (() => {
        const from = draftFrom();
        const to = draft?.tool === 'measure' ? draft.b : cursor?.p;
        if (!from || !to) return null;
        return { at: to, text: fmt(units(dist(from, to))) };
    })();

    return (
        <Dialog open={open} onOpenChange={next => (next ? onOpenChange(true) : close())}>
            <DialogContent className="h-[100dvh] max-h-none w-screen max-w-none gap-0 overflow-hidden p-0 sm:rounded-none" data-testid="map-editor" data-dirty={dirty} data-saving={saving}
                onEscapeKeyDown={e => e.preventDefault()} onInteractOutside={e => e.preventDefault()}>
                <div className="flex h-full min-h-0 flex-col">
                    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-card px-3 py-2 pr-12">
                        <DialogTitle className="font-headline text-xl">{t('Map editor')}</DialogTitle>
                        <DialogDescription className="sr-only">{t('Set the scale, an optional grid and draw walls, doors and windows.')}</DialogDescription>
                        <span className="truncate text-sm text-muted-foreground">{map?.name}</span>
                        <div className="ml-auto flex items-center gap-2">
                            <span className="text-xs text-muted-foreground" data-testid="editor-wall-count">{t('{{n}} walls', { n: walls.length })}</span>
                            <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => tour.start('mapEditor')} aria-label={t('Help & tour')} title={t('Help & tour')}
                                data-testid="editor-help" data-tour="editor-help"><CircleHelp className="h-4 w-4" /></Button>
                            <Button size="sm" variant="outline" onClick={close} data-testid="editor-close">{t('Close')}</Button>
                            <Button size="sm" onClick={() => void save()} disabled={saving || !dirty} data-testid="editor-save" data-tour="editor-save">
                                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t('Save')}
                            </Button>
                        </div>
                    </div>

                    <div className="flex min-h-0 flex-1">
                        {/* Werkzeuge */}
                        <div className="flex w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r bg-card py-2" data-testid="editor-tools">
                            <ToolButton label={`${t('Select')} (V)`} active={tool === 'select'} onClick={() => setTool('select')} testId="editor-tool-select"><MousePointer2 className="h-5 w-5" /></ToolButton>
                            <ToolButton label={`${t('Move view')} (H)`} active={tool === 'pan'} onClick={() => setTool('pan')} testId="editor-tool-pan"><Hand className="h-5 w-5" /></ToolButton>
                            <div className="my-1 h-px w-8 bg-border" />
                            <div className="flex flex-col items-center gap-1" data-tour="editor-wall-tools">
                                <ToolButton label={`${t('Polyline')} (L)`} active={tool === 'line'} onClick={() => setTool('line')} testId="editor-tool-line"><Waypoints className="h-5 w-5" /></ToolButton>
                                <ToolButton label={`${t('Curve')} (C)`} active={tool === 'curve'} onClick={() => setTool('curve')} testId="editor-tool-curve"><Spline className="h-5 w-5" /></ToolButton>
                                <ToolButton label={`${t('Room')} (R)`} active={tool === 'room'} onClick={() => setTool('room')} testId="editor-tool-room"><Square className="h-5 w-5" /></ToolButton>
                            </div>
                            <ToolButton label={`${t('Scale')} (M)`} active={tool === 'measure'} onClick={() => setTool('measure')} testId="editor-tool-measure"><Ruler className="h-5 w-5" /></ToolButton>
                            <div className="my-1 h-px w-8 bg-border" />
                            <div className="flex flex-col items-center gap-1" data-tour="editor-wall-kinds">
                                {MAP_WALL_KINDS.map((k, i) => (
                                    <ToolButton key={k} label={`${t(KIND_LABEL[k])} (${i + 1})`} active={kind === k} onClick={() => setKind(k)} testId={`editor-kind-${k}`}>
                                        <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden><path d="M3 18L19 4" stroke={KIND_STYLE[k].color} strokeWidth="4" strokeDasharray={KIND_STYLE[k].dash} strokeLinecap="round" /></svg>
                                    </ToolButton>
                                ))}
                            </div>
                            <div className="my-1 h-px w-8 bg-border" />
                            <div className="flex flex-col items-center gap-1" data-tour="editor-snap-tools">
                                <ToolButton label={`${t('Magnet')} (Alt)`} active={magnet} onClick={() => setMagnet(!magnet)} testId="editor-magnet"><Magnet className="h-5 w-5" /></ToolButton>
                                <ToolButton label={t('Snap to grid')} active={gridSnap} disabled={!cell} onClick={() => setGridSnap(!gridSnap)} testId="editor-grid-snap"><Grid3x3 className="h-5 w-5" /></ToolButton>
                            </div>
                            <div className="my-1 h-px w-8 bg-border" />
                            <ToolButton label={`${t('Undo')} (Ctrl+Z)`} disabled={past.length === 0 && !draft} onClick={undo} testId="editor-undo"><Undo2 className="h-5 w-5" /></ToolButton>
                            <ToolButton label={`${t('Redo')} (Ctrl+Y)`} disabled={future.length === 0} onClick={redo} testId="editor-redo"><Redo2 className="h-5 w-5" /></ToolButton>
                        </div>

                        {/* Karte */}
                        <div ref={viewport} className={cn('relative min-w-0 flex-1 touch-none select-none overflow-hidden bg-[#1d1812]', cursorClass)}
                            data-testid="editor-canvas" data-tour="editor-canvas" data-no-menu data-tool={tool} data-zoom={view.z.toFixed(3)}
                            onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
                            onPointerLeave={() => setCursor(null)} onDoubleClick={finishLine} onContextMenu={e => e.preventDefault()}>
                            {!loaded && <div className="absolute inset-0 flex items-center justify-center text-muted-foreground"><Loader2 className="h-6 w-6 animate-spin" /></div>}
                            {map?.image && (
                                <div className="absolute left-0 top-0 origin-top-left" style={{ width: world.w, height: world.h, transform: `translate(${view.x}px, ${view.y}px) scale(${z})` }}>
                                    {map.tiles && world.w > 0 && <TileLayer tiles={map.tiles} fog={null} view={view} world={world} size={size} />}
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    {!map.tiles && <img src={map.image} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full"
                                        onLoad={e => { const img = e.currentTarget; if (img.naturalWidth && img.naturalHeight) setAspect(img.naturalWidth / img.naturalHeight); }}
                                        onError={handleImageError} />}
                                    <GridLayer scale={scale} grid={grid} width={world.w} height={world.h} zoom={z} force />
                                    {world.w > 0 && (
                                        <svg className="pointer-events-none absolute inset-0 overflow-visible" width={world.w} height={world.h} viewBox={`0 0 ${world.w} ${world.h}`} style={{ zIndex: 2 }} data-testid="editor-walls">
                                            {walls.map(wall => {
                                                const px = pxWalls.get(wall.id)!;
                                                const style = KIND_STYLE[wall.kind];
                                                const color = wall.door?.secret ? SECRET_COLOR : style.color;
                                                const dash = wall.kind === 'door' && wall.door?.state === 'open' ? '8 5' : style.dash;
                                                const isSel = selection.has(wall.id);
                                                return (
                                                    <g key={wall.id} data-testid="editor-wall" data-kind={wall.kind} data-selected={isSel || undefined}>
                                                        {isSel && <path d={wallPath(px)} stroke="#fff" strokeWidth={9 / z} fill="none" strokeLinecap="round" opacity={0.85} />}
                                                        <path d={wallPath(px)} stroke={color} strokeWidth={(wall.kind === 'wall' ? 4 : 3.5) / z} fill="none" strokeLinecap="round"
                                                            strokeDasharray={dash ? dash.split(' ').map(v => Number(v) / z).join(' ') : undefined} />
                                                        {wall.kind === 'door' && wall.door?.state === 'locked' && <circle cx={wallMid(px).x} cy={wallMid(px).y} r={4 / z} fill={color} />}
                                                    </g>
                                                );
                                            })}
                                            {tool === 'select' && walls.map(wall => {
                                                const px = pxWalls.get(wall.id)!;
                                                return [px.a, px.b].map((p, i) => <rect key={`${wall.id}${i}`} x={p.x - 3.5 / z} y={p.y - 3.5 / z} width={7 / z} height={7 / z} fill="#fff" stroke="#111" strokeWidth={1 / z} />);
                                            })}
                                            {tool === 'select' && selected.map(wall => {
                                                const m = wallMid(pxWalls.get(wall.id)!);
                                                return <circle key={`bend-${wall.id}`} cx={m.x} cy={m.y} r={5 / z} fill="#facc15" stroke="#111" strokeWidth={1 / z} data-testid="editor-bend-handle" />;
                                            })}
                                            {preview}
                                            {cursor && <SnapMark p={cursor.p} kind={cursor.kind} z={z} />}
                                            {liveLength && scale && (
                                                <text x={liveLength.at.x + 10 / z} y={liveLength.at.y - 10 / z} fontSize={13 / z} fill="#fff" stroke="#000" strokeWidth={3 / z} paintOrder="stroke" data-testid="editor-live-length">{liveLength.text}</text>
                                            )}
                                        </svg>
                                    )}
                                </div>
                            )}
                            <div className="absolute right-2 top-2 z-10 flex flex-col gap-1" data-editor-control>
                                <Button size="icon" variant="secondary" className="h-9 w-9" aria-label={t('Zoom in')} title={t('Zoom in')} onClick={() => zoomAt(1.4)}><Plus className="h-4 w-4" /></Button>
                                <Button size="icon" variant="secondary" className="h-9 w-9" aria-label={t('Zoom out')} title={t('Zoom out')} onClick={() => zoomAt(1 / 1.4)}><Minus className="h-4 w-4" /></Button>
                                <Button size="icon" variant="secondary" className="h-9 w-9" aria-label={t('Show whole map')} title={t('Show whole map')} onClick={home}><MapIcon className="h-4 w-4" /></Button>
                            </div>
                            <p className="pointer-events-none absolute bottom-2 left-2 z-10 max-w-[70%] rounded bg-black/60 px-2 py-1 text-xs text-white" data-testid="editor-hint">
                                {t(HINTS[tool])}
                            </p>
                        </div>

                        {/* Einstellungen */}
                        <div className="w-72 shrink-0 space-y-5 overflow-y-auto border-l bg-card p-3 text-sm" data-editor-control>
                            <ScaleSection scale={scale} aspect={aspect} measure={draft?.tool === 'measure' && draft.done ? dist(draft.a, draft.b) / (world.w || 1) : null}
                                onScale={next => { setScale(next); setDirty(true); if (draft?.tool === 'measure') setDraft(null); }} onMeasure={() => setTool('measure')} fmt={fmt} />
                            <GridSection scale={scale} grid={grid} aspect={aspect}
                                onGrid={next => { setGrid(next); setDirty(true); }} onScale={next => { setScale(next); setDirty(true); }}
                                onStampSize={onStampSize && cell ? () => onStampSize(Math.min(MAP_STAMP_SIZE_MAX, Math.max(MAP_STAMP_SIZE_MIN, cell.cw / world.w))) : undefined} />
                            <SelectionSection walls={selected} unit={unit} length={selected.length === 1 ? fmt(units(wallLengthPx(pxWalls.get(selected[0].id)!))) : null}
                                onPatch={updateSelected} onDelete={removeSelected} />
                        </div>
                    </div>
                </div>
                {confirmDialog}
                {open && <EditorTour ready={loaded} />}
            </DialogContent>
        </Dialog>
    );
}

const HINTS: Record<Tool, 'editor_hint_select' | 'editor_hint_pan' | 'editor_hint_line' | 'editor_hint_curve' | 'editor_hint_room' | 'editor_hint_measure'> = {
    select: 'editor_hint_select', pan: 'editor_hint_pan', line: 'editor_hint_line', curve: 'editor_hint_curve', room: 'editor_hint_room', measure: 'editor_hint_measure',
};

function ToolButton({ label, active, disabled, onClick, testId, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; testId: string; children: React.ReactNode }) {
    return (
        <button type="button" title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick} data-testid={testId}
            className={cn('flex h-10 w-10 items-center justify-center rounded-md border border-transparent transition disabled:opacity-40',
                active ? 'border-primary bg-primary/15 text-primary' : 'hover:bg-muted')}>
            {children}
        </button>
    );
}

/** Zeigt, woran der Punkt einrastet (Ende = Quadrat, Wand = Raute, Raster = Kreuz, Winkel = Kreis). */
function SnapMark({ p, kind, z }: { p: Pt; kind: SnapKind; z: number }) {
    const r = 6 / z;
    const stroke = { stroke: '#facc15', strokeWidth: 2 / z, fill: 'none' };
    if (kind === 'end') return <rect x={p.x - r} y={p.y - r} width={r * 2} height={r * 2} {...stroke} data-testid="editor-snap" data-snap="end" />;
    if (kind === 'wall') return <path d={`M${p.x} ${p.y - r}L${p.x + r} ${p.y}L${p.x} ${p.y + r}L${p.x - r} ${p.y}Z`} {...stroke} data-testid="editor-snap" data-snap="wall" />;
    if (kind === 'grid') return <path d={`M${p.x - r} ${p.y}H${p.x + r}M${p.x} ${p.y - r}V${p.y + r}`} {...stroke} data-testid="editor-snap" data-snap="grid" />;
    return <circle cx={p.x} cy={p.y} r={kind === 'angle' ? r : r / 2} {...stroke} data-testid="editor-snap" data-snap={kind ?? 'free'} />;
}

function NumberField({ id, value, onChange, min = 0, step = 'any', testId, placeholder }: { id: string; value: number | null; onChange: (n: number | null) => void; min?: number; step?: string; testId: string; placeholder?: string }) {
    const [draft, setDraft] = useState<string | null>(null);
    return (
        <Input id={id} type="number" inputMode="decimal" min={min} step={step} className="h-8" data-testid={testId} placeholder={placeholder}
            value={draft ?? (value === null ? '' : String(Math.round(value * 1000) / 1000))}
            onBlur={() => setDraft(null)}
            onChange={e => {
                setDraft(e.target.value);
                const n = Number(e.target.value.replace(',', '.'));
                onChange(e.target.value.trim() === '' ? null : Number.isFinite(n) && n >= min ? n : null);
            }} />
    );
}

/** Meldet die Tour des Editors nur an, solange er offen ist (sonst übernähme sie den „?“-Knopf der Karte). */
function EditorTour({ ready }: { ready: boolean }) {
    useTourPage('mapEditor', { ready, isDm: true });
    return null;
}

function Section({ title, children, testId, badge }: { title: string; children: React.ReactNode; testId: string; badge?: 'optional' | 'recommended' }) {
    const { t } = useI18n();
    return (
        <section className="space-y-2" data-testid={testId} data-tour={testId}>
            <h4 className="flex items-center gap-2 font-headline text-base font-semibold">
                {title}
                {badge && (
                    <span className={cn('rounded-full px-1.5 py-px font-body text-[10px] font-bold uppercase tracking-wide',
                        badge === 'optional' ? 'bg-sky-500/15 text-sky-700 dark:text-sky-300' : 'bg-amber-500/20 text-amber-800 dark:text-amber-300')}
                        data-testid="editor-section-badge" data-badge={badge}>
                        {badge === 'optional' ? t('Optional') : t('Recommended')}
                    </span>
                )}
            </h4>
            {children}
        </section>
    );
}

function UnitToggle({ unit, onUnit }: { unit: MapUnit; onUnit: (unit: MapUnit) => void }) {
    const { t } = useI18n();
    return (
        <div className="inline-flex overflow-hidden rounded-md border" role="radiogroup" aria-label={t('Unit')}>
            {(['m', 'ft'] as const).map(u => (
                <button key={u} type="button" role="radio" aria-checked={unit === u} onClick={() => onUnit(u)} data-testid={`editor-unit-${u}`}
                    className={cn('px-2.5 py-1 text-xs font-semibold', unit === u ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>{u === 'm' ? t('Meters') : t('Feet')}</button>
            ))}
        </div>
    );
}

/** Maßstab: Strecke messen und Länge eingeben, oder die Breite der Karte direkt angeben. */
function ScaleSection({ scale, aspect, measure, onScale, onMeasure, fmt }: {
    scale: MapScale | null; aspect: number;
    /** Gemessene Strecke als Anteil der Kartenbreite (nach dem Ziehen mit dem Maßstab-Werkzeug). */
    measure: number | null;
    onScale: (scale: MapScale | null) => void; onMeasure: () => void; fmt: (n: number | null) => string;
}) {
    const { t } = useI18n();
    const [unit, setUnit] = useState<MapUnit>(scale?.unit ?? 'm');
    const [length, setLength] = useState<number | null>(null);
    useEffect(() => { if (scale) setUnit(scale.unit); }, [scale]);
    return (
        <Section title={t('Scale')} testId="editor-scale" badge="recommended">
            <UnitToggle unit={unit} onUnit={u => { setUnit(u); if (scale) onScale({ ...scale, unit: u }); }} />
            {measure !== null ? (
                <div className="space-y-2 rounded-md border border-amber-400/60 bg-amber-400/10 p-2">
                    <Label htmlFor="editor-measure-length">{t('How long is the measured distance?')}</Label>
                    <div className="flex gap-2">
                        <NumberField id="editor-measure-length" value={length} onChange={setLength} testId="editor-measure-length" placeholder={unit === 'm' ? '1,5' : '5'} />
                        <Button size="sm" disabled={!length} onClick={() => { if (length) { onScale({ unit, widthUnits: length / measure, aspect }); setLength(null); } }} data-testid="editor-measure-apply">{t('Apply')}</Button>
                    </div>
                </div>
            ) : (
                <Button size="sm" variant="outline" className="w-full" onClick={onMeasure} data-testid="editor-measure"><Ruler className="mr-2 h-4 w-4" />{t('Measure a known distance')}</Button>
            )}
            <div className="space-y-1">
                <Label htmlFor="editor-width-units">{t('Width of the whole map')}</Label>
                <NumberField id="editor-width-units" value={scale?.widthUnits ?? null} testId="editor-width-units"
                    onChange={n => onScale(n && n > 0 ? { unit, widthUnits: n, aspect } : null)} />
                <p className="text-xs text-muted-foreground">{scale ? t('Map: {{w}} × {{h}}', { w: fmt(scale.widthUnits), h: fmt(scale.widthUnits / aspect) }) : t('No scale yet. Distances and the grid need one.')}</p>
            </div>
        </Section>
    );
}

/** Raster (optional): Feldgröße in Einheiten, Versatz, Farbe; ohne Maßstab über „Felder über die Breite“. */
function GridSection({ scale, grid, aspect, onGrid, onScale, onStampSize }: {
    scale: MapScale | null; grid: MapGrid | null; aspect: number;
    onGrid: (grid: MapGrid | null) => void; onScale: (scale: MapScale) => void; onStampSize?: () => Promise<void>;
}) {
    const { t } = useI18n();
    const unit = scale?.unit ?? 'm';
    const base: MapGrid = grid ?? { show: true, size: unit === 'm' ? 1.5 : 5, offsetX: 0, offsetY: 0, color: DEFAULT_GRID_COLOR, opacity: 0.35 };
    const [cells, setCells] = useState<number | null>(null);
    const [busy, setBusy] = useState(false);
    const across = scale && grid ? scale.widthUnits / grid.size : null;
    return (
        <Section title={t('Grid')} testId="editor-grid" badge="optional">
            <label className="flex items-center gap-2">
                <Checkbox checked={!!grid?.show} disabled={!scale && !grid} onCheckedChange={v => onGrid({ ...base, show: v === true })} data-testid="editor-grid-show" />
                {t('Show grid to everyone')}
            </label>
            <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                    <Label htmlFor="editor-grid-size">{t('Square size')} ({unit})</Label>
                    <NumberField id="editor-grid-size" value={grid?.size ?? base.size} testId="editor-grid-size"
                        onChange={n => { if (n && n > 0) onGrid({ ...base, size: n }); }} />
                </div>
                <div className="space-y-1">
                    <Label htmlFor="editor-grid-cells">{t('Squares across')}</Label>
                    <NumberField id="editor-grid-cells" value={cells ?? (across !== null ? Math.round(across * 100) / 100 : null)} testId="editor-grid-cells"
                        onChange={n => {
                            setCells(n);
                            // Felder über die Breite legen den Maßstab fest (Feldgröße bleibt)
                            if (n && n > 0) { onScale({ unit, widthUnits: base.size * n, aspect }); onGrid({ ...base }); }
                        }} />
                </div>
            </div>
            {!scale && <p className="text-xs text-muted-foreground">{t('Without a scale: enter the squares across the map, this sets the scale too.')}</p>}
            {grid && scale && (
                <>
                    <SliderRow label={t('Shift right')} value={grid.offsetX} onChange={v => onGrid({ ...grid, offsetX: v })} testId="editor-grid-offset-x" />
                    <SliderRow label={t('Shift down')} value={grid.offsetY} onChange={v => onGrid({ ...grid, offsetY: v })} testId="editor-grid-offset-y" />
                    <SliderRow label={t('Opacity')} value={grid.opacity} min={0.05} onChange={v => onGrid({ ...grid, opacity: v })} testId="editor-grid-opacity" />
                    <div className="flex items-center gap-2">
                        <Label htmlFor="editor-grid-color">{t('Color')}</Label>
                        <input id="editor-grid-color" type="color" value={grid.color} onChange={e => onGrid({ ...grid, color: e.target.value })} className="h-8 w-12 cursor-pointer rounded border" data-testid="editor-grid-color" />
                        <Button size="sm" variant="ghost" className="ml-auto text-destructive" onClick={() => onGrid(null)} data-testid="editor-grid-remove">{t('Remove grid')}</Button>
                    </div>
                    {onStampSize && (
                        <Button size="sm" variant="outline" className="w-full" disabled={busy} data-testid="editor-stamp-size"
                            onClick={async () => { setBusy(true); try { await onStampSize(); } finally { setBusy(false); } }}>{t('Stamps and tokens = one square')}</Button>
                    )}
                </>
            )}
        </Section>
    );
}

function SliderRow({ label, value, onChange, min = 0, testId }: { label: string; value: number; onChange: (v: number) => void; min?: number; testId: string }) {
    return (
        <label className="flex items-center gap-2 text-xs">
            <span className="w-24 shrink-0">{label}</span>
            <input type="range" min={min} max={1} step={0.01} value={value} onChange={e => onChange(Number(e.target.value))} className="flex-1 accent-primary" data-testid={testId} />
        </label>
    );
}

/** Eigenschaften der ausgewählten Wände (mehrere gleichzeitig änderbar). */
function SelectionSection({ walls, unit, length, onPatch, onDelete }: {
    walls: MapWall[]; unit: MapUnit; length: string | null;
    onPatch: (patch: (wall: MapWall) => MapWall) => void; onDelete: () => void;
}) {
    const { t } = useI18n();
    if (walls.length === 0) return <Section title={t('Selection')} testId="editor-selection" badge="optional"><p className="text-xs text-muted-foreground">{t('Select walls with the arrow tool to change them. Shift adds to the selection, Shift + drag selects with a frame.')}</p></Section>;
    const first = walls[0];
    const allSame = <K extends keyof MapWall>(key: K) => walls.every(w => JSON.stringify(w[key]) === JSON.stringify(first[key]));
    const kind = allSame('kind') ? first.kind : null;
    const height = allSame('height') ? first.height ?? null : null;
    const setKind = (k: MapWallKind) => onPatch(w => {
        const { door: _door, sill: _sill, peek, ...rest } = w;
        return { ...rest, kind: k, ...(k === 'door' ? { door: w.door ?? { state: 'closed', secret: false } } : {}), ...(k === 'window' && w.sill !== undefined ? { sill: w.sill } : {}), ...(peek && canBePeeked({ kind: k }) ? { peek } : {}) };
    });
    return (
        <Section title={walls.length === 1 ? t('Selected wall') : t('{{n}} walls selected', { n: walls.length })} testId="editor-selection" badge="optional">
            {length && <p className="text-xs text-muted-foreground" data-testid="editor-selection-length">{t('Length: {{l}}', { l: length })}</p>}
            <div className="grid grid-cols-2 gap-1">
                {MAP_WALL_KINDS.map(k => (
                    <button key={k} type="button" onClick={() => setKind(k)} data-testid={`editor-set-kind-${k}`} aria-pressed={kind === k}
                        className={cn('flex items-center gap-1.5 rounded-md border px-2 py-1 text-xs', kind === k ? 'border-primary bg-primary/10' : 'hover:bg-muted')}>
                        <span className="h-1 w-4 rounded" style={{ background: KIND_STYLE[k].color }} />{t(KIND_LABEL[k])}
                    </button>
                ))}
            </div>
            <div className="space-y-1">
                <Label htmlFor="editor-wall-height">{t('Height')} ({unit})</Label>
                <NumberField id="editor-wall-height" value={height} testId="editor-wall-height" placeholder={kind === 'wall' || kind === 'door' ? t('Ceiling') : kind ? String(defaultWallHeight(kind, unit)) : ''}
                    onChange={n => onPatch(w => { const { height: _h, ...rest } = w; return n === null ? rest : { ...rest, height: n }; })} />
                <p className="text-xs text-muted-foreground">{kind === 'wall' || kind === 'door' ? t('Empty = up to the ceiling. With a height, tall or flying tokens can look over it.') : t('Empty = usual height. A strip of ground behind it stays hidden, wider the farther away the token stands.')}</p>
            </div>
            {kind === 'window' && (
                <div className="space-y-1">
                    <Label htmlFor="editor-window-sill">{t('Sill height')} ({unit})</Label>
                    <NumberField id="editor-window-sill" value={allSame('sill') ? first.sill ?? null : null} testId="editor-window-sill" placeholder={String(defaultWallHeight('low', unit))}
                        onChange={n => onPatch(w => { const { sill: _s, ...rest } = w; return n === null ? rest : { ...rest, sill: n }; })} />
                </div>
            )}
            {walls.every(canBePeeked) && (
                <div className="space-y-1">
                    <Label>{t('Who may peek here?')}</Label>
                    <div className="grid grid-cols-3 gap-1">
                        {MAP_PEEK_MODES.map(mode => {
                            const active = walls.every(w => (w.peek ?? 'players') === mode);
                            return (
                                <button key={mode} type="button" aria-pressed={active} onClick={() => onPatch(w => { const { peek: _p, ...rest } = w; return mode === 'players' ? rest : { ...rest, peek: mode }; })} data-testid={`editor-peek-${mode}`}
                                    className={cn('rounded-md border px-1 py-1 text-xs', active ? 'border-primary bg-primary/10' : 'hover:bg-muted')}>{t(PEEK_LABEL[mode])}</button>
                            );
                        })}
                    </div>
                </div>
            )}
            {kind === 'door' && (
                <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-1">
                        {(['closed', 'open', 'locked'] as const).map(state => (
                            <button key={state} type="button" onClick={() => onPatch(w => ({ ...w, door: { state, secret: w.door?.secret ?? false } }))} data-testid={`editor-door-${state}`}
                                aria-pressed={walls.every(w => w.door?.state === state)}
                                className={cn('rounded-md border px-2 py-1 text-xs', walls.every(w => w.door?.state === state) ? 'border-primary bg-primary/10' : 'hover:bg-muted')}>{t(DOOR_LABEL[state])}</button>
                        ))}
                    </div>
                    <label className="flex items-center gap-2 text-xs">
                        <Checkbox checked={walls.every(w => w.door?.secret)} onCheckedChange={v => onPatch(w => ({ ...w, door: { state: w.door?.state ?? 'closed', secret: v === true } }))} data-testid="editor-door-secret" />
                        {t('Secret door (counts as a wall for players until revealed)')}
                    </label>
                </div>
            )}
            <div className="flex flex-wrap gap-2">
                {walls.some(w => w.c) && <Button size="sm" variant="outline" onClick={() => onPatch(w => { const { c: _c, ...rest } = w; return rest; })} data-testid="editor-straighten">{t('Straighten')}</Button>}
                <Button size="sm" variant="outline" className="text-destructive" onClick={onDelete} data-testid="editor-delete"><Trash2 className="mr-2 h-4 w-4" />{t('Delete')}</Button>
            </div>
        </Section>
    );
}
