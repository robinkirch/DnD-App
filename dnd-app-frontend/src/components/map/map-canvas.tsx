'use client';

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from 'react';
import { Armchair, Minus, Plus, RotateCcw } from 'lucide-react';
import { MAP_STAMP_SIZE_MAX, MAP_STAMP_SIZE_MIN, type MapFogMode } from '@tavern/shared';
import type { MapMarker, MapStroke } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { handleImageError } from '@/lib/image-expiry';
import { cn } from '@/lib/utils';
import { MarkerIcon, PlayerToken } from './stamps';
import { FogLayer, type FogState } from './map-fog';
import { PlayerFogLayer, type PlayerFog } from './player-fog';
import { simplifyStroke, strokeBox, strokePath, strokePx, strokesHit, type MapTool, type PenSettings } from './drawing';

/** Radierer: Radius in Bildschirm-Pixeln. */
const ERASER_RADIUS = 10;
/** Abstand, in dem ein laufender Nebel-Pinselstrich stückweise an den Server geht. */
const FOG_CHUNK_MS = 150;

/** Von außen (Stempelleiste): Position unter dem Zeiger bzw. in der Mitte der sichtbaren Karte (0–1). */
export interface MapCanvasHandle {
    pointAt: (clientX: number, clientY: number) => { x: number; y: number } | null;
    center: () => { x: number; y: number };
    /** Aktuelle Stempelgröße in Bildschirm-Pixeln. */
    stampPx: () => number;
}

/** Muster-Figur zum Einstellen der Stempelgröße: linke obere Ecke (0–1) und Größe als Anteil der Kartenbreite. */
export interface StampSample { x: number; y: number; size: number }
export interface SamplePlayer { name: string; image?: string | null; color?: string | null }

/** Feste Stempelgröße (px), wenn die Karte keine eigene hat. */
const FIXED_STAMP_PX = 36;

const MIN_ZOOM = 1;
const MAX_ZOOM = 14;

/** Platz rund um die Karte (px), den schwebende Leisten brauchen; gilt ab `lg`, darunter `TABLE_PADDING`. */
export interface TableInsets { left: number; right: number; top: number; bottom: number }
/** Inhalt an der Stelle des mittleren unteren Blatts auf dem Tisch (Charakterbogen), Maße in Tischeinheiten (`SHEET`). */
export type TableSheet = ReactNode;
const TABLE_PADDING = 28;
/** Maße des Tischbilds (public/table, erzeugt mit docs/intern/kartentisch/gezeichnet/export.cjs): Bild mit Teppich, Platz für die Karte, Papierrand. */
const TABLE = { w: 2700, h: 1960, mapW: 1100, mapH: 700, border: 18 };
/** Mittleres unteres Blatt im Tischbild, in Tischeinheiten ab der Mitte. */
const SHEET = { x: -100, y: 368, w: 200, h: 144 };
/** Beistelltische in den unteren Ecken des Teppichs (Mitte, Tischeinheiten); darauf liegt je ein Buch (`BOOK`). */
const SIDE = { x: 900, y: 560, size: 240 };
const BOOK = { w: 123, h: 156 };
/** Inhalt der Bücher auf den Beistelltischen links/rechts (z. B. Notizen, Bestiarium). */
export interface TableSides { left?: ReactNode; right?: ReactNode }
/** Schmaler (Handy) liegt die Karte ohne Tisch im Rahmen. */
const TABLE_MIN_WIDTH = 640;
const clamp01 = (v: number) => Math.min(0.995, Math.max(0.005, v));

/**
 * Karte mit Markierungen: Mausrad/Pinch/Knöpfe zoomen (um den Zeiger), Ziehen auf freier Fläche verschiebt,
 * Ziehen einer Markierung bewegt sie (nur `editable`), Klick wählt sie aus. Positionen sind relativ (0–1);
 * mit `stampSize` (Anteil der Kartenbreite) wachsen Markierungen beim Zoomen mit, sonst bleiben sie gleich groß.
 * Auch die Beschriftung wächst dann mit; ist sie zu klein zum Lesen, erscheint sie erst an der ausgewählten Markierung.
 * `sample` legt eine runde Muster-Figur auf die Karte, die sich verschieben und am roten Punkt größer oder kleiner ziehen lässt.
 * Zeichnen: Werkzeug `pen` malt mit einem Finger/der Maus Freihand-Striche, `eraser` entfernt berührte Striche ganz
 * (lokal sofort ausgeblendet, gemeldet beim Loslassen). Zwei Finger zoomen weiterhin (ein angefangener Strich verfällt).
 * Striche liegen unter den Markierungen und wachsen beim Zoomen mit.
 * Kriegsnebel (nur DM): `fogCover`/`fogReveal` malen wie der Stift mit der Breite `fogBrush`, gemeldet über `onFog`.
 * Spieler sehen `playerFog`: ziehender Nebel über Figuren und DM-Markierungen (`underFog`); ihre eigenen Markierungen und Zeichnungen liegen darüber.
 * `table`: Die Karte liegt auf dem gezeichneten Tisch, herauszoomen zeigt ihn ganz (hochkant gedreht). Fertige Bilder statt SVG,
 * bewegt nur über die eine Transformation der Karte, damit nichts ruckelt; hell/dunkel über `data-tavern`.
 * Für eine andere Karte einen neuen `key` setzen. Ein neues Bild allein (Nebel geändert) lässt Zoom und Ausschnitt stehen.
 */
export function MapCanvas({ imageUrl, markers, selectedId, onSelect, onMove, onDragging, movingIds, strokes = [], tool = 'move', pen, onDraw, onErase, stampSize = null, sample, samplePlayer, onSample, fog, playerFog, fogBrush = 0.08, onFog, table: tableInsets, sheet, sides, className, ref }: {
    imageUrl: string | null;
    markers: MapMarker[];
    selectedId: string | null;
    onSelect: (markerId: string | null) => void;
    onMove: (markerId: string, x: number, y: number) => void;
    /** Zwischenstände beim Ziehen (für andere live sichtbar); `end` = losgelassen. */
    onDragging?: (markerId: string, x: number, y: number, end: boolean) => void;
    /** Markierungen, die gerade jemand anderes zieht (gleiten weich zur neuen Lage). */
    movingIds?: ReadonlySet<string>;
    strokes?: MapStroke[];
    tool?: MapTool;
    pen?: PenSettings;
    onDraw?: (points: number[]) => void;
    onErase?: (ids: string[]) => void;
    stampSize?: number | null;
    sample?: StampSample;
    samplePlayer?: SamplePlayer;
    onSample?: (sample: StampSample) => void;
    fog?: FogState | null;
    playerFog?: PlayerFog | null;
    fogBrush?: number;
    onFog?: (mode: MapFogMode, points: number[]) => void;
    table?: TableInsets;
    sheet?: TableSheet;
    sides?: TableSides;
    /** Höhe der Karte (Standard: an die Fensterhöhe angepasst). */
    className?: string;
    ref?: Ref<MapCanvasHandle>;
}) {
    const { t } = useI18n();
    const viewport = useRef<HTMLDivElement>(null);
    const [aspect, setAspect] = useState(10 / 7);
    // Zuerst die Karte: das große Tischbild lädt erst, wenn das Kartenbild da ist (spätestens nach ein paar Sekunden)
    const [imageReady, setImageReady] = useState(false);
    useEffect(() => {
        if (imageReady) return;
        const timer = setTimeout(() => setImageReady(true), imageUrl ? 4000 : 1500);
        return () => clearTimeout(timer);
    }, [imageReady, imageUrl]);
    const [size, setSize] = useState({ w: 0, h: 0, wide: false });
    const [view, setView] = useState({ x: 0, y: 0, z: 1 });
    const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number } | null>(null);
    const pointers = useRef(new Map<number, { x: number; y: number }>());
    // Laufender Strich (Punkte relativ zur Karte) und beim Radieren schon getroffene Striche
    const [drawing, setDrawing] = useState<number[] | null>(null);
    const [erased, setErased] = useState<Set<string>>(() => new Set());

    // Kartengröße bei Zoom 1: ganz sichtbar (contain)
    const hasTable = !!tableInsets && size.w >= TABLE_MIN_WIDTH;
    const pad = !hasTable ? { left: 0, right: 0, top: 0, bottom: 0 } : size.wide ? tableInsets
        : { left: TABLE_PADDING, right: TABLE_PADDING, top: TABLE_PADDING, bottom: TABLE_PADDING };
    const area = { w: Math.max(0, size.w - pad.left - pad.right), h: Math.max(0, size.h - pad.top - pad.bottom) };
    const world = (() => {
        if (!area.w || !area.h) return { w: 0, h: 0 };
        return area.w / area.h > aspect ? { w: area.h * aspect, h: area.h } : { w: area.w, h: area.w / aspect };
    })();
    // Mitte der freien Fläche zwischen den Leisten
    const midX = pad.left + area.w / 2;
    const midY = pad.top + area.h / 2;
    // Tisch in Pixeln bei Zoom 1; hochkant gedreht, wenn die Karte hochkant ist
    const portrait = aspect < 1;
    const unit = world.w ? Math.max(world.w / (portrait ? TABLE.mapH : TABLE.mapW), world.h / (portrait ? TABLE.mapW : TABLE.mapH)) : 0;
    const boundsW = hasTable ? unit * (portrait ? TABLE.h : TABLE.w) : world.w;
    const boundsH = hasTable ? unit * (portrait ? TABLE.w : TABLE.h) : world.h;
    const minZoom = hasTable && boundsW ? Math.min(MIN_ZOOM, size.w / boundsW, size.h / boundsH) : MIN_ZOOM;

    const fogMode: MapFogMode | null = tool === 'fogCover' ? 'cover' : tool === 'fogReveal' ? 'reveal' : null;
    // Pinsel-Kreis am Zeiger: direkt am Element verschoben, damit nicht bei jeder Bewegung alles neu gezeichnet wird
    const brushRing = useRef<HTMLDivElement>(null);
    const moveBrush = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!brushRing.current) return;
        const rect = event.currentTarget.getBoundingClientRect();
        brushRing.current.style.transform = `translate(${event.clientX - rect.left}px, ${event.clientY - rect.top}px) translate(-50%, -50%)`;
        brushRing.current.style.opacity = '1';
    };

    const iconPx = stampSize ? stampSize * world.w * view.z : FIXED_STAMP_PX * Math.min(1, view.z);

    const labelPx = stampSize ? Math.min(24, iconPx * 0.4) : 13 * Math.min(1, view.z);

    const clampView = useCallback((v: { x: number; y: number; z: number }) => {
        const z = Math.min(MAX_ZOOM, Math.max(minZoom, v.z));
        // Grenze ist der Rand der Karte bzw. des Tischbilds (ragt um `over` über die Karte hinaus)
        const fit = (pos: number, worldSize: number, bounds: number, viewSize: number) => {
            const s = bounds * z;
            const over = (bounds - worldSize) / 2 * z;
            return over + (s <= viewSize ? (viewSize - s) / 2 : Math.min(0, Math.max(viewSize - s, pos - over)));
        };
        return { z, x: fit(v.x, world.w, boundsW, size.w), y: fit(v.y, world.h, boundsH, size.h) };
    }, [world.w, world.h, boundsW, boundsH, minZoom, size.w, size.h]);
    // Erst nach eigenem Zoomen/Verschieben den Ausschnitt halten, vorher die Karte immer ganz zeigen
    const touched = useRef(false);
    const home = useCallback(() => clampView({ z: 1, x: midX - world.w / 2, y: midY - world.h / 2 }), [clampView, midX, midY, world.w, world.h]);

    useEffect(() => {
        const el = viewport.current;
        if (!el) return;
        const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight, wide: window.matchMedia('(min-width: 1024px)').matches }));
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    // Größe/Seitenverhältnis geändert → Ansicht neu einpassen
    const before = useRef({ w: 0, h: 0, midX: 0, midY: 0 });
    useEffect(() => {
        const old = before.current;
        before.current = { w: world.w, h: world.h, midX, midY };
        if (!hasTable) setView(v => clampView(v));
        else if (!touched.current || !old.w) setView(home());
        else setView(v => clampView({ z: v.z, x: midX - (old.midX - v.x) * world.w / old.w, y: midY - (old.midY - v.y) * world.h / old.h }));
    }, [hasTable, clampView, home, midX, midY, world.w, world.h]);

    const toMap = useCallback((clientX: number, clientY: number) => {
        const rect = viewport.current!.getBoundingClientRect();
        return { x: (clientX - rect.left - view.x) / (world.w * view.z), y: (clientY - rect.top - view.y) / (world.h * view.z) };
    }, [view, world.w, world.h]);

    useImperativeHandle(ref, () => ({
        pointAt: (clientX, clientY) => {
            const rect = viewport.current?.getBoundingClientRect();
            if (!rect || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
            const p = toMap(clientX, clientY);
            if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return null;
            return { x: clamp01(p.x), y: clamp01(p.y) };
        },
        center: () => {
            const rect = viewport.current!.getBoundingClientRect();
            const p = toMap(rect.left + midX, rect.top + midY);
            return { x: clamp01(p.x), y: clamp01(p.y) };
        },
        stampPx: () => iconPx,
    }), [toMap, iconPx, midX, midY]);

    const zoomAt = useCallback((factor: number, px?: number, py?: number) => {
        touched.current = true;
        setView(v => {
            const z = Math.min(MAX_ZOOM, Math.max(minZoom, v.z * factor));
            const cx = px ?? midX;
            const cy = py ?? midY;
            return clampView({ z, x: cx - (cx - v.x) * (z / v.z), y: cy - (cy - v.y) * (z / v.z) });
        });
    }, [clampView, minZoom, midX, midY]);

    // Mausrad: nicht passiv, sonst scrollt die Seite mit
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
    }, [zoomAt]);

    // Begrenzungsrahmen der Striche für den Radierer
    const boxes = useMemo(() => strokes.map(s => strokeBox(s.id, s.points, s.width, world.w, world.h)), [strokes, world.w, world.h]);

    // Freie Fläche: verschieben (1 Finger/Maus) oder zoomen (2 Finger); Klick ohne Bewegung hebt die Auswahl auf.
    // Mit Stift/Radierer malt bzw. radiert der erste Finger; kommt ein zweiter dazu, wird gezoomt.
    const onBackgroundDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if ((event.target as HTMLElement).closest('[data-map-control],[data-marker]')) return;
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const isFirst = pointers.current.size === 0;
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const start = { x: event.clientX, y: event.clientY, view };
        // Neben der Karte (auf dem Tisch) wird verschoben statt gemalt
        const at = toMap(event.clientX, event.clientY);
        const onMap = !hasTable || (at.x >= 0 && at.x <= 1 && at.y >= 0 && at.y <= 1);
        const mode: MapTool = isFirst && onMap ? tool : 'move';
        const paints = mode === 'pen' || mode === 'fogCover' || mode === 'fogReveal';
        let moved = false;
        let pinch: { dist: number; z: number } | null = null;
        const el = event.currentTarget;

        // Zeichnen/Radieren in Pixeln der Karte bei Zoom 1
        const rect0 = el.getBoundingClientRect();
        const toWorld = (clientX: number, clientY: number) => ({ x: (clientX - rect0.left - view.x) / view.z, y: (clientY - rect0.top - view.y) / view.z });
        let points: number[] | null = null;
        let last = { x: event.clientX, y: event.clientY };
        // Nebel geht schon während des Malens stückweise an den Server (die Spieler sehen ihn sonst erst nach dem Loslassen)
        const fogStroke = mode === 'fogCover' ? 'cover' : mode === 'fogReveal' ? 'reveal' : null;
        let sent = 0;
        let sentAt = performance.now();
        const sendFog = (final: boolean) => {
            if (!fogStroke || !points) return;
            if (!final && (points.length - sent < 4 || performance.now() - sentAt < FOG_CHUNK_MS)) return;
            if (final && sent > 0 && points.length <= sent) return;
            // Mit dem letzten gesendeten Punkt beginnen, damit die Stücke lückenlos aneinander anschließen
            const from = Math.max(0, sent - 2);
            onFog?.(fogStroke, simplifyStroke(points.slice(from), world.w, world.h, 0.75 / view.z));
            sent = points.length;
            sentAt = performance.now();
        };
        const hit = new Set<string>();
        const addPoint = (clientX: number, clientY: number) => {
            const p = toWorld(clientX, clientY);
            points!.push(Math.min(1, Math.max(0, p.x / world.w)), Math.min(1, Math.max(0, p.y / world.h)));
            setDrawing([...points!]);
        };
        const eraseAt = (clientX: number, clientY: number) => {
            const p = toWorld(clientX, clientY);
            const found = strokesHit(boxes.filter(b => !hit.has(b.id)), p.x, p.y, ERASER_RADIUS / view.z, world.w, world.h);
            if (found.length === 0) return;
            for (const id of found) hit.add(id);
            setErased(new Set(hit));
        };
        if (paints && world.w > 0) { points = []; addPoint(event.clientX, event.clientY); }
        if (mode === 'eraser' && world.w > 0) eraseAt(event.clientX, event.clientY);

        const move = (e: PointerEvent) => {
            if (!pointers.current.has(e.pointerId)) return;
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const pts = [...pointers.current.values()];
            if (pts.length >= 2) {
                // Zweiter Finger: angefangener Strich verfällt, Radiertes bleibt stehen
                if (points) { points = null; setDrawing(null); }  // schon gesendeter Nebel bleibt
                const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
                if (!pinch) pinch = { dist, z: view.z };
                const rect = el.getBoundingClientRect();
                const mid = { x: (pts[0].x + pts[1].x) / 2 - rect.left, y: (pts[0].y + pts[1].y) / 2 - rect.top };
                touched.current = true;
                setView(v => { const z = Math.min(MAX_ZOOM, Math.max(minZoom, pinch!.z * dist / pinch!.dist)); return clampView({ z, x: mid.x - (mid.x - v.x) * (z / v.z), y: mid.y - (mid.y - v.y) * (z / v.z) }); });
                moved = true;
                return;
            }
            if (pinch) return;
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) moved = true;
            if (paints) {
                if (points && Math.hypot(e.clientX - last.x, e.clientY - last.y) >= 2) { addPoint(e.clientX, e.clientY); last = { x: e.clientX, y: e.clientY }; sendFog(false); }
                return;
            }
            if (mode === 'eraser') { eraseAt(e.clientX, e.clientY); return; }
            if (moved) touched.current = true;
            if (moved) setView(clampView({ ...start.view, x: start.view.x + e.clientX - start.x, y: start.view.y + e.clientY - start.y }));
        };
        const up = (e: PointerEvent) => {
            pointers.current.delete(e.pointerId);
            if (pointers.current.size > 0) return;
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            if (paints) {
                if (points && points.length >= 2 && e.type === 'pointerup') {
                    if (mode === 'pen') onDraw?.(simplifyStroke(points, world.w, world.h, 0.75 / view.z)); else sendFog(true);
                }
                setDrawing(null);
                return;
            }
            if (mode === 'eraser') {
                if (hit.size > 0) onErase?.([...hit]);
                setErased(new Set());
                return;
            }
            if (!moved) onSelect(null);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    // Markierung: Klick wählt aus, Ziehen verschiebt (nur wer darf)
    const onMarkerDown = (event: ReactPointerEvent<HTMLButtonElement>, marker: MapMarker) => {
        event.stopPropagation();
        onSelect(marker.id);
        if (!marker.editable) return;
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const start = { x: event.clientX, y: event.clientY };
        let moved = false;
        let last = { x: marker.x, y: marker.y };
        // Abstand zwischen Griff und Ankerpunkt halten, sonst springt die Markierung beim Anfassen
        const grab = toMap(event.clientX, event.clientY);
        const offset = { x: marker.x - grab.x, y: marker.y - grab.y };
        const move = (e: PointerEvent) => {
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) moved = true;
            if (!moved) return;
            const p = toMap(e.clientX, e.clientY);
            last = { x: clamp01(p.x + offset.x), y: clamp01(p.y + offset.y) };
            setDragPos({ id: marker.id, ...last });
            onDragging?.(marker.id, last.x, last.y, false);
        };
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            if (moved) {
                onDragging?.(marker.id, last.x, last.y, true);
                onMove(marker.id, last.x, last.y);
            }
            setDragPos(null);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    // Muster-Figur: Fläche verschiebt, Ecke ändert die Größe (linke obere Ecke bleibt stehen)
    const onSampleDown = (event: ReactPointerEvent<HTMLElement>, mode: 'move' | 'resize') => {
        if (!sample || !onSample || world.w === 0) return;
        event.preventDefault();
        event.stopPropagation();
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const start = toMap(event.clientX, event.clientY);
        const ratio = world.w / world.h;
        const move = (e: PointerEvent) => {
            const p = toMap(e.clientX, e.clientY);
            const dx = p.x - start.x;
            const dy = p.y - start.y;
            if (mode === 'resize') {
                const size = Math.min(MAP_STAMP_SIZE_MAX, Math.max(MAP_STAMP_SIZE_MIN, sample.size + (dx + dy / ratio) / 2));
                onSample({ ...sample, size });
            } else {
                const fit = (value: number, length: number) => Math.max(0, Math.min(1 - Math.min(1, length), value));
                onSample({ ...sample, x: fit(sample.x + dx, sample.size), y: fit(sample.y + dy, sample.size * ratio) });
            }
        };
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    return (
        <div
            ref={viewport}
            className={cn(
                'relative w-full overflow-hidden rounded-lg border bg-[#2b2219] touch-none select-none',
                tool === 'move' ? 'cursor-grab active:cursor-grabbing' : tool === 'eraser' ? 'cursor-cell' : 'cursor-crosshair',
                className ?? 'h-[clamp(340px,68vh,820px)]',
            )}
            onPointerDown={onBackgroundDown}
            onPointerMove={fogMode ? moveBrush : undefined}
            onPointerLeave={() => { if (brushRing.current) brushRing.current.style.opacity = '0'; }}
            data-testid="map-canvas"
            data-no-menu
            data-tool={tool}
            data-table={hasTable}
            data-zoom={view.z.toFixed(3)}
        >
            <div className="absolute left-0 top-0 origin-top-left" style={{ width: world.w, height: world.h, transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
                {hasTable && world.w > 0 && (
                    <div aria-hidden className="pointer-events-none" data-testid="map-table">
                        <div className="absolute left-1/2 top-1/2 h-0 w-0" style={{ transform: `scale(${unit})` }}>
                            <div className="tk-floor" />
                            <div className={cn('tk-table', portrait && 'rotate-90')} data-ready={imageReady || undefined} style={{ width: TABLE.w, height: TABLE.h, left: -TABLE.w / 2, top: -TABLE.h / 2 }} />
                        </div>
                        <div className="absolute bg-[#f6e3bd]" style={{ inset: -TABLE.border * unit, borderRadius: 4 * unit, boxShadow: `0 ${6 * unit}px ${16 * unit}px rgb(40 18 8 / .5)` }} />
                    </div>
                )}
                {hasTable && world.w > 0 && sheet && (
                    <div className="absolute left-1/2 top-1/2 h-0 w-0" style={{ transform: `scale(${unit})${portrait ? ' rotate(90deg)' : ''}` }}>
                        <div className="absolute" data-map-control style={{ left: SHEET.x, top: SHEET.y, width: SHEET.w, height: SHEET.h }}>{sheet}</div>
                    </div>
                )}
                {hasTable && world.w > 0 && sides && (
                    <div className="absolute left-1/2 top-1/2 h-0 w-0" style={{ transform: `scale(${unit})${portrait ? ' rotate(90deg)' : ''}` }}>
                        {(['left', 'right'] as const).filter(side => sides[side]).map(side => {
                            const cx = side === 'left' ? -SIDE.x : SIDE.x;
                            return (
                                <div key={side}>
                                    <div aria-hidden className="tk-side pointer-events-none absolute" style={{ left: cx - SIDE.size / 2, top: SIDE.y - SIDE.size / 2, width: SIDE.size, height: SIDE.size }} />
                                    <div className="absolute" data-map-control style={{ left: cx - BOOK.w / 2, top: SIDE.y - BOOK.h / 2, width: BOOK.w, height: BOOK.h }}>{sides[side]}</div>
                                </div>
                            );
                        })}
                    </div>
                )}
                {imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={imageUrl}
                        alt=""
                        draggable={false}
                        fetchPriority="high"
                        decoding="async"
                        className="absolute inset-0 h-full w-full pointer-events-none"
                        onLoad={e => { const img = e.currentTarget; if (img.naturalWidth && img.naturalHeight) setAspect(img.naturalWidth / img.naturalHeight); setImageReady(true); }}
                        onError={e => { setImageReady(true); handleImageError(e); }}
                    />
                )}
                {world.w > 0 && (
                    <svg className="pointer-events-none absolute inset-0" width={world.w} height={world.h} viewBox={`0 0 ${world.w} ${world.h}`} style={{ zIndex: playerFog ? 4 : 1 }} data-testid="map-strokes">
                        {strokes.map(s => (
                            <path key={s.id} d={strokePath(s.points, world.w, world.h)} fill="none" stroke={s.color} strokeWidth={strokePx(s.width, world.w)}
                                strokeLinecap="round" strokeLinejoin="round" opacity={erased.has(s.id) ? 0.25 : 1}
                                data-testid="map-stroke" data-stroke-mine={s.mine} data-stroke-color={s.color} />
                        ))}
                        {drawing && pen && !fogMode && (
                            <path d={strokePath(drawing, world.w, world.h)} fill="none" stroke={pen.color} strokeWidth={strokePx(pen.width, world.w)}
                                strokeLinecap="round" strokeLinejoin="round" data-testid="map-stroke-drawing" />
                        )}
                    </svg>
                )}
                {fog && world.w > 0 && (
                    <FogLayer fog={fog} live={drawing && fogMode ? { mode: fogMode, width: fogBrush, points: drawing } : null} width={world.w} height={world.h} />
                )}
                {playerFog && world.w > 0 && <PlayerFogLayer fog={playerFog} aspect={aspect} zIndex={3} />}
                {markers.map(marker => {
                    const pos = dragPos?.id === marker.id ? dragPos : marker;
                    // Spielerfiguren stehen mittig auf dem Punkt, Stempel stecken mit der Spitze darin
                    const centered = marker.type === 'player' || marker.type === 'icon';
                    const active = marker.id === selectedId || dragPos?.id === marker.id;
                    const fontSize = active ? Math.max(12, labelPx) : labelPx;
                    const remote = !!movingIds?.has(marker.id) && dragPos?.id !== marker.id;
                    return (
                        <div key={marker.id} className="absolute h-0 w-0 origin-top-left" data-remote-drag={remote ? 'true' : undefined}
                            style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, transform: `scale(${1 / view.z})`, zIndex: playerFog ? (marker.underFog ? 2 : 5) : active || remote ? 5 : 2, transition: remote ? 'left 120ms linear, top 120ms linear' : undefined }}>
                            <button
                                type="button"
                                data-marker
                                data-testid="map-marker"
                                data-marker-type={marker.type}
                                data-marker-label={marker.label ?? ''}
                                data-visibility={marker.visibility}
                                title={marker.label ?? undefined}
                                aria-label={marker.label || t(`stamp_${marker.type}` as 'stamp_flag')}
                                onPointerDown={e => onMarkerDown(e, marker)}
                                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onSelect(marker.id); }}
                                className={cn(
                                    'absolute bottom-0 left-0 -translate-x-1/2 rounded-full drop-shadow-[1px_2px_1px_rgba(0,0,0,.45)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                                    !stampSize && 'p-0.5',
                                    centered && 'translate-y-1/2',
                                    marker.editable ? 'cursor-grab' : 'cursor-pointer',
                                    tool !== 'move' && 'pointer-events-none',
                                    marker.id === selectedId && 'ring-2 ring-primary ring-offset-1 ring-offset-transparent',
                                    marker.visibility === 'dm' && 'opacity-80',
                                )}
                            >
                                <MarkerIcon marker={marker} size={iconPx} />
                            </button>
                            {marker.label && fontSize >= 7 && (
                                <span style={{ top: (centered ? iconPx / 2 : 0) + Math.min(4, fontSize * 0.3), fontSize }} className={cn(
                                    'pointer-events-none absolute left-0 -translate-x-1/2 whitespace-nowrap rounded px-[.45em] font-semibold italic leading-[1.5] shadow-sm',
                                    marker.visibility === 'dm' ? 'bg-[#3a0b14]/90 text-[#f3d9a8]' : 'bg-[#f4e8cb]/90 text-[#2b1d12]',
                                )}>{marker.label}</span>
                            )}
                        </div>
                    );
                })}
                {sample && world.w > 0 && (
                    <div className="absolute cursor-move rounded-full opacity-80" data-marker data-testid="map-sample" onPointerDown={e => onSampleDown(e, 'move')}
                        style={{ left: sample.x * world.w, top: sample.y * world.h, width: sample.size * world.w, height: sample.size * world.w, zIndex: 5 }}>
                        <div className="pointer-events-none"><PlayerToken name={samplePlayer?.name || t('Player')} image={samplePlayer?.image} color={samplePlayer?.color} size={sample.size * world.w} /></div>
                        <div className="absolute left-full top-full h-0 w-0" style={{ transform: `scale(${1 / view.z})` }}>
                            <span role="presentation" data-testid="map-sample-handle" onPointerDown={e => onSampleDown(e, 'resize')}
                                className="absolute -left-1 -top-1 h-6 w-6 cursor-nwse-resize rounded-full border-2 border-white bg-[#e5484d] shadow" />
                        </div>
                    </div>
                )}
            </div>

            {fogMode && (
                <div ref={brushRing} aria-hidden className="pointer-events-none absolute left-0 top-0 z-10 rounded-full border-2 border-white opacity-0 shadow-[0_0_0_1px_rgba(0,0,0,.6)]"
                    style={{ width: fogBrush * world.w * view.z, height: fogBrush * world.w * view.z }} />
            )}

            <div className="absolute right-2 top-2 z-10 flex flex-col gap-1" data-map-control>
                <ZoomButton label={t('Zoom in')} onClick={() => zoomAt(1.4)}><Plus className="h-4 w-4" /></ZoomButton>
                <ZoomButton label={t('Zoom out')} onClick={() => zoomAt(1 / 1.4)}><Minus className="h-4 w-4" /></ZoomButton>
                <ZoomButton label={t('Show whole map')} onClick={() => { touched.current = false; setView(home()); }}><RotateCcw className="h-4 w-4" /></ZoomButton>
                {hasTable && <ZoomButton label={t('Show whole table')} onClick={() => { touched.current = true; setView(clampView({ x: 0, y: 0, z: minZoom })); }}><Armchair className="h-4 w-4" /></ZoomButton>}
            </div>
        </div>
    );
}

function ZoomButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <button type="button" aria-label={label} title={label} onClick={onClick}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#6b4426] bg-[#f4e8cb] text-[#2b1d12] shadow hover:bg-white">
            {children}
        </button>
    );
}
