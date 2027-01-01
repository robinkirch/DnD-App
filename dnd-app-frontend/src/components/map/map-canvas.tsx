'use client';

import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode, type Ref } from 'react';
import { Armchair, DoorClosed, DoorOpen, Eye, EyeOff, Flame, Lock, LockOpen, Map as MapIcon, Minus, Plus, Trash2 } from 'lucide-react';
import { MAP_STROKE_WIDTHS, DEFAULT_FACING, MAP_STAMP_SIZE_MAX, MAP_STAMP_SIZE_MIN, gridCell, isTokenMarker, mapDistance, tokenScale, pointInPolygon, FALLBACK_MAP_WIDTH_M, type FogMask, type MapLight, type MapFogMode, type MapDoorState, type MapGrid, type MapScale, type MapShape } from '@tavern/shared';
import type { MapDoor, MapMarker, MapStroke } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { handleImageError } from '@/lib/image-expiry';
import { cn } from '@/lib/utils';
import { TokenConditions, useConditionName } from '@/components/combat/condition-badges';
import { MarkerIcon, PlayerToken } from './stamps';
import { FogLayer, type FogState } from './map-fog';
import { PlayerDimLayer, PlayerFogLayer, type PlayerFog } from './player-fog';
import { GridLayer } from './grid-layer';
import { TileLayer, type MapTiles } from './tile-layer';
import { fogModeOfTool, shapeOfTool, shapeOutline, shapePath, shapeSize, simplifyStroke, strokeBox, strokePath, strokePx, strokesHit, type MapTool, type PenSettings } from './drawing';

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
    /** Punkt (0–1) in die Mitte holen, falls er gerade nicht im freien Bereich zu sehen ist. */
    reveal: (point: { x: number; y: number }) => void;
}

/** Kampf: wer dran ist (leuchtender Ring), wer besiegt ist (grau mit Kreuz), Zustände (Abzeichen am Rand), abweichender Name („Goblin 2“). */
export interface TokenMark { current: boolean; defeated: boolean; conditions: string[]; name?: string }

/** Muster-Figur zum Einstellen der Stempelgröße: linke obere Ecke (0–1) und Größe als Anteil der Kartenbreite. */
export interface StampSample { x: number; y: number; size: number }
export interface SamplePlayer { name: string; image?: string | null; color?: string | null }

/** Feste Stempelgröße (px), wenn die Karte keine eigene hat. */
const FIXED_STAMP_PX = 36;

const MIN_ZOOM = 1;
const MAX_ZOOM = 14;

/** Platz rund um die Karte (px), den schwebende Leisten brauchen; gilt ab `lg`, darunter `TABLE_PADDING`. */
/** Was eine zusätzliche Ebene über der Karte braucht: Größe bei Zoom 1, Zoom und Umrechnung Bildschirm → Karte (0–1). */
export interface MapOverlayView {
    width: number; height: number; zoom: number; toMap: (clientX: number, clientY: number) => { x: number; y: number };
    /** Größe eines Symbols am Bildschirm, passend zu den Figuren (`symbolSize`). */
    symbolPx: number; labelPx: number;
    /** Ebene unter dem Spielernebel (`zIndex`), sonst über den Markierungen. */
    belowFog: boolean;
}
/** Ebenen der Karte: Markierungen unter dem Spielernebel 2, Nebel 3, Striche 4, Markierungen von Spielern 5. */
export const MAP_LAYER = { underFog: 2, fog: 3, overlay: 6 } as const;

/**
 * Türen und Geräuschquellen passend zur Figurengröße (px am Bildschirm): mit eingestellter Stempelgröße etwas kleiner als eine Figur
 * und mit ihr wachsend, sonst `full`. Klickbar bleiben sie über eine größere unsichtbare Fläche (`SYMBOL_HIT`).
 */
export const symbolSize = (figurePx: number, scaled: boolean, full: number) => (scaled ? Math.max(6, Math.min(full * 2, figurePx * 0.85)) : full);
export const SYMBOL_HIT = "after:absolute after:left-1/2 after:top-1/2 after:h-full after:min-h-[22px] after:w-full after:min-w-[22px] after:-translate-x-1/2 after:-translate-y-1/2 after:rounded-full after:content-['']";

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
/** Linker Tisch ist größer: dort liegen neben dem Buch die Dokumente (Stapel) und die eigene Notiz (Büchlein). Lagen ab seiner Mitte. */
const SIDE_LEFT = { x: -920, y: 580, size: 330 };
const LEFT_ITEMS = {
    book: { x: -62, y: -28, ...BOOK },
    docs: { x: 58, y: -34, w: 128, h: 144 },
    note: { x: 6, y: 86, w: 82, h: 104 },
};
/** Inhalt der Beistelltische: Bücher links/rechts (z. B. Notizen, Bestiarium), links zusätzlich Dokumente und Notiz. */
export interface TableSides { left?: ReactNode; right?: ReactNode; docs?: ReactNode; note?: ReactNode }
/** Schmaler (Handy) liegt die Karte ohne Tisch im Rahmen. */
const TABLE_MIN_WIDTH = 640;
const clamp01 = (v: number) => Math.min(0.995, Math.max(0.005, v));
/** Kürzeste Strecke (Bildschirm-Pixel), ab der eine Fläche gilt bzw. eine Figur beim Ziehen ihre Blickrichtung ändert. */
const MIN_SHAPE_PX = 6;
const MIN_TURN_PX = 12;

/** Wer eine Markierung gerade ausgewählt hat (kleines Bild oben rechts an der Markierung). */
export interface MarkerSelector { username: string; name: string; image?: string | null; color?: string | null }

/**
 * Licht und Dunkelsicht über dem Kartenbild. Mischmodi statt `backdrop-filter`: der Filter sah die Kacheln nicht
 * und färbte nur Schwarz (Ergebnis schwarz bzw. braun). Mischmodi rechnen direkt mit dem Bild darunter.
 */
type ShadePart = { background: string; blend: CSSProperties['mixBlendMode']; opacity?: number };
const GRAY_LAYERS: ShadePart[] = [
    { background: '#808080', blend: 'saturation' }, // Farben entfernen
    { background: '#0a0e1a', blend: 'normal', opacity: 0.3 }, // etwas dunkler
];
const GOLD_LAYERS: ShadePart[] = [
    { background: '#ffb347', blend: 'soft-light', opacity: 0.75 }, // warm, ohne das Bild zu verdecken
    { background: '#ffc46b', blend: 'normal', opacity: 0.08 },
];

function ShadeLayer({ mask, layers, testId }: { mask: string; layers: ShadePart[]; testId: string }) {
    const masked: CSSProperties = { maskImage: `url(${mask})`, maskSize: '100% 100%', WebkitMaskImage: `url(${mask})`, WebkitMaskSize: '100% 100%' };
    return (
        <>
            {layers.map((part, i) => (
                <div key={i} aria-hidden className="pointer-events-none absolute inset-0" data-testid={i === 0 ? testId : undefined}
                    style={{ zIndex: 1, background: part.background, mixBlendMode: part.blend, opacity: part.opacity, ...masked }} />
            ))}
        </>
    );
}

/**
 * Karte mit Markierungen: Mausrad/Pinch/Knöpfe zoomen (um den Zeiger), Ziehen auf freier Fläche verschiebt,
 * Ziehen einer Markierung bewegt sie (nur `movable`), Klick wählt sie aus. Positionen sind relativ (0–1);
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
export function MapCanvas({ imageUrl, tiles = null, tileFog = null, onTilesSettled, markers, selectedIds = [], onSelect, onSelectMany, doors, doorMode, onDoor, onMove, onRotate, onDragging, movingIds, selectedBy, marks, menu, strokes = [], tool = 'move', pen, onDraw, onShape, onErase,
    selectedStrokeId = null, onSelectStroke, onStrokeMove, onStrokeLock, canLockStroke, stampSize = null, sample, samplePlayer, onSample, fog, playerFog, dim, shade, vision = false, sight, seen, lights, lit, selectedLightId = null, onSelectLight, onLightMove, onPlaceLight, onPeek, fogBrush = 0.08, onFog, scale = null, grid = null, overlay, table: tableInsets, sheet, sides, className, ref }: {
    imageUrl: string | null;
    /** Kartenbild in Originalgröße als Kacheln; ersetzt dann `imageUrl`. `tileFog` = Nebel des Spielers (neuester Stand). */
    tiles?: MapTiles | null;
    tileFog?: FogMask | null;
    onTilesSettled?: () => void;
    markers: MapMarker[];
    /** Ausgewählte Markierungen (mehrere möglich; Umschalt/Strg + Klick, Werkzeug „Auswählen“ oder Umschalt + Rahmen). */
    selectedIds?: readonly string[];
    /** `toggle` = zur Auswahl hinzufügen bzw. daraus entfernen, sonst nur diese. */
    onSelect: (markerId: string | null, mode?: 'toggle') => void;
    /** Rahmen gezogen: diese Markierungen auswählen (`add` = zur bisherigen Auswahl). */
    onSelectMany?: (markerIds: string[], add: boolean) => void;
    /** Türen aus dem Karteneditor; DM ändert jeden Zustand, Spieler öffnen/schließen in Reichweite. */
    doors?: MapDoor[];
    doorMode?: 'dm' | 'player';
    onDoor?: (door: MapDoor, state: MapDoorState, secret?: boolean) => void;
    /** Verschoben; `facing` = neue Blickrichtung (Grad) bei Spielerfiguren mit automatischer Sicht. */
    onMove: (markerId: string, x: number, y: number, facing?: number) => void;
    /** Blickrichtung per Drehgriff geändert. */
    onRotate?: (markerId: string, facing: number) => void;
    /** Zwischenstände beim Ziehen (für andere live sichtbar); `end` = losgelassen. */
    onDragging?: (markerId: string, x: number, y: number, end: boolean, others?: { markerId: string; x: number; y: number }[]) => void;
    /** Markierungen, die gerade jemand anderes zieht (gleiten weich zur neuen Lage). */
    movingIds?: ReadonlySet<string>;
    /** Wer welche Markierung gerade ausgewählt hat (ohne den Betrachter). */
    selectedBy?: ReadonlyMap<string, MarkerSelector[]>;
    marks?: ReadonlyMap<string, TokenMark>;
    /** Menü an einer Markierung (z. B. Kampf: Schaden, Zustände); verschwindet, solange gezogen wird. */
    menu?: { markerId: string; node: ReactNode } | null;
    strokes?: MapStroke[];
    tool?: MapTool;
    pen?: PenSettings;
    onDraw?: (points: number[]) => void;
    /** Ausgewählte Fläche (Klick im Bewegen-Modus), verschieben, sperren, löschen. */
    selectedStrokeId?: string | null;
    onSelectStroke?: (strokeId: string | null) => void;
    onStrokeMove?: (strokeId: string, points: number[]) => void;
    onStrokeLock?: (strokeId: string, locked: boolean) => void;
    canLockStroke?: (stroke: MapStroke) => boolean;
    /** Fläche fertig gezogen: Start und Ende (0–1), Breite nur beim Strich. */
    onShape?: (shape: MapShape, points: number[], breadth: number | null) => void;
    onErase?: (ids: string[]) => void;
    stampSize?: number | null;
    sample?: StampSample;
    samplePlayer?: SamplePlayer;
    onSample?: (sample: StampSample) => void;
    fog?: FogState | null;
    playerFog?: PlayerFog | null;
    /** Abdunkelung des Erkundeten für Spieler (PNG-Data-URI). */
    dim?: string | null;
    /** Automatische Sicht an: Spielerfiguren zeigen ihre Blickrichtung. */
    vision?: boolean;
    /** Sichtflächen (DM), je Fläche flache Liste x,y (0–1). */
    sight?: number[][];
    /** Was davon bei Licht, Wandhöhen und Spähen wirklich zu sehen ist (Bild, Deckkraft = wie gut); ohne gelten die Flächen. */
    seen?: string | null;
    /** Spieler: dunkle Bereiche ohne Farben (nur Dunkelsicht) und vom Licht warm hervorgehobene (PNG-Data-URIs, Deckkraft = Anteil). */
    shade?: { gray: string | null; gold: string | null } | null;
    /** Lichtquellen (DM): Klick wählt aus, Ziehen verschiebt; `lit` = Bild, wo ihr Licht im Dunkeln wirkt. */
    lights?: MapLight[];
    lit?: string | null;
    selectedLightId?: string | null;
    onSelectLight?: (lightId: string | null) => void;
    onLightMove?: (lightId: string, x: number, y: number) => void;
    /** Werkzeug „Lichtquelle setzen“: Klick auf die Karte. */
    onPlaceLight?: (x: number, y: number) => void;
    /** Spähen: Stellen aus `marker.peeks` (Spieler: eigene Figur, DM: ausgewählte Figur); null = beenden. */
    onPeek?: (marker: MapMarker, wallId: string | null) => void;
    fogBrush?: number;
    onFog?: (mode: MapFogMode, points: number[]) => void;
    /** Maßstab und Raster aus dem Karteneditor (Raster nur, wenn `grid.show`). */
    scale?: MapScale | null;
    grid?: MapGrid | null;
    /** Zusätzliche Ebene über den Markierungen (z. B. Geräuschquellen), gezeichnet in Karten-Pixeln bei Zoom 1. */
    overlay?: (view: MapOverlayView) => ReactNode;
    table?: TableInsets;
    sheet?: TableSheet;
    sides?: TableSides;
    /** Höhe der Karte (Standard: an die Fensterhöhe angepasst). */
    className?: string;
    ref?: Ref<MapCanvasHandle>;
}) {
    const { t } = useI18n();
    const conditionName = useConditionName();
    const viewport = useRef<HTMLDivElement>(null);
    const [imageAspect, setAspect] = useState(10 / 7);
    const aspect = tiles ? tiles.width / tiles.height : imageAspect;
    // Zuerst die Karte: das große Tischbild lädt erst, wenn das Kartenbild da ist (spätestens nach ein paar Sekunden)
    const [imageReady, setImageReady] = useState(false);
    useEffect(() => {
        if (imageReady) return;
        const timer = setTimeout(() => setImageReady(true), imageUrl || tiles ? 4000 : 1500);
        return () => clearTimeout(timer);
    }, [imageReady, imageUrl, tiles]);
    const [size, setSize] = useState({ w: 0, h: 0, wide: false });
    const [view, setView] = useState({ x: 0, y: 0, z: 1 });
    // Lage der gerade gezogenen Markierungen (bei Mehrfachauswahl alle mitgezogenen)
    const [dragPos, setDragPos] = useState<Record<string, { x: number; y: number }> | null>(null);
    const [selectBox, setSelectBox] = useState<number[] | null>(null);
    const [doorMenu, setDoorMenu] = useState<string | null>(null);
    const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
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
    // Große Originale: bis zur doppelten Originalgröße hineinzoomen
    const maxZoom = tiles && world.w ? Math.max(MAX_ZOOM, tiles.width * 2 / world.w) : MAX_ZOOM;
    // Mitte der freien Fläche zwischen den Leisten
    const midX = pad.left + area.w / 2;
    const midY = pad.top + area.h / 2;
    // Tisch in Pixeln bei Zoom 1; hochkant gedreht, wenn die Karte hochkant ist
    const portrait = aspect < 1;
    const unit = world.w ? Math.max(world.w / (portrait ? TABLE.mapH : TABLE.mapW), world.h / (portrait ? TABLE.mapW : TABLE.mapH)) : 0;
    const boundsW = hasTable ? unit * (portrait ? TABLE.h : TABLE.w) : world.w;
    const boundsH = hasTable ? unit * (portrait ? TABLE.w : TABLE.h) : world.h;
    const minZoom = hasTable && boundsW ? Math.min(MIN_ZOOM, size.w / boundsW, size.h / boundsH) : MIN_ZOOM;

    const fogMode: MapFogMode | null = fogModeOfTool(tool);
    const shapeTool = shapeOfTool(tool);
    // Gerade gezogene Fläche (Start, Ende; 0–1) und Blickrichtung beim Drehen
    const [shapeDraft, setShapeDraft] = useState<{ shape: MapShape; points: number[] } | null>(null);
    const [turning, setTurning] = useState<{ id: string; facing: number } | null>(null);
    // Maßband (nur lokal; bleibt stehen, bis neu gemessen oder das Werkzeug gewechselt wird) und verschobene Fläche
    const [measure, setMeasure] = useState<number[] | null>(null);
    useEffect(() => { if (tool !== 'measure') setMeasure(null); }, [tool]);
    const [strokeDrag, setStrokeDrag] = useState<{ id: string; dx: number; dy: number } | null>(null);
    // Pinsel-Kreis am Zeiger: direkt am Element verschoben, damit nicht bei jeder Bewegung alles neu gezeichnet wird
    const brushRing = useRef<HTMLDivElement>(null);
    const moveBrush = (event: ReactPointerEvent<HTMLDivElement>) => {
        if (!brushRing.current) return;
        const rect = event.currentTarget.getBoundingClientRect();
        brushRing.current.style.transform = `translate(${event.clientX - rect.left}px, ${event.clientY - rect.top}px) translate(-50%, -50%)`;
        brushRing.current.style.opacity = '1';
    };

    const iconPx = stampSize ? stampSize * world.w * view.z : FIXED_STAMP_PX * Math.min(1, view.z);

    const doorPx = symbolSize(iconPx, !!stampSize, 24);
    const labelPx = stampSize ? Math.min(24, iconPx * 0.4) : 13 * Math.min(1, view.z);

    const clampView = useCallback((v: { x: number; y: number; z: number }) => {
        const z = Math.min(maxZoom, Math.max(minZoom, v.z));
        // Grenze ist der Rand der Karte bzw. des Tischbilds (ragt um `over` über die Karte hinaus)
        const fit = (pos: number, worldSize: number, bounds: number, viewSize: number) => {
            const s = bounds * z;
            const over = (bounds - worldSize) / 2 * z;
            return over + (s <= viewSize ? (viewSize - s) / 2 : Math.min(0, Math.max(viewSize - s, pos - over)));
        };
        return { z, x: fit(v.x, world.w, boundsW, size.w), y: fit(v.y, world.h, boundsH, size.h) };
    }, [world.w, world.h, boundsW, boundsH, minZoom, maxZoom, size.w, size.h]);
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
        reveal: point => {
            const x = view.x + point.x * world.w * view.z;
            const y = view.y + point.y * world.h * view.z;
            if (!world.w || (x >= pad.left && x <= size.w - pad.right && y >= pad.top && y <= size.h - pad.bottom)) return;
            touched.current = true;
            setView(v => clampView({ z: v.z, x: midX - point.x * world.w * v.z, y: midY - point.y * world.h * v.z }));
        },
    }), [toMap, iconPx, midX, midY, view, world.w, world.h, size.w, size.h, pad.left, pad.right, pad.top, pad.bottom, clampView]);

    const zoomAt = useCallback((factor: number, px?: number, py?: number) => {
        touched.current = true;
        setView(v => {
            const z = Math.min(maxZoom, Math.max(minZoom, v.z * factor));
            const cx = px ?? midX;
            const cy = py ?? midY;
            return clampView({ z, x: cx - (cx - v.x) * (z / v.z), y: cy - (cy - v.y) * (z / v.z) });
        });
    }, [clampView, minZoom, maxZoom, midX, midY]);

    // Mausrad: nicht passiv, sonst scrollt die Seite mit
    useEffect(() => {
        const el = viewport.current;
        if (!el) return;
        const onWheel = (event: WheelEvent) => {
            // Im Menü an der Markierung scrollt das Rad das Menü
            if ((event.target as HTMLElement).closest('[data-map-menu]')) return;
            event.preventDefault();
            const rect = el.getBoundingClientRect();
            zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX - rect.left, event.clientY - rect.top);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [zoomAt]);

    // Begrenzungsrahmen der Striche für den Radierer
    // Flächen: Umriss als geschlossener Linienzug (Treffer am Rand) plus Treffer im Inneren
    const boxes = useMemo(() => strokes.map(s => {
        if (s.locked) return null;
        if (!s.shape || world.w === 0) return strokeBox(s.id, s.points, s.width, world.w, world.h);
        const outline = shapeOutline(s.shape, s.points, s.breadth ?? null, world.w, world.h).map((v, i) => i % 2 === 0 ? v / world.w : v / world.h);
        return strokeBox(s.id, [...outline, outline[0], outline[1]], MAP_STROKE_WIDTHS.thin, world.w, world.h);
    }).filter(box => box !== null), [strokes, world.w, world.h]);
    const shapeAreas = useMemo(() => strokes.filter(s => s.shape && world.w > 0).map(s => ({
        id: s.id, locked: s.locked,
        polygon: shapeOutline(s.shape!, s.points, s.breadth ?? null, world.w, world.h),
    })), [strokes, world.w, world.h]);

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
        const paints = mode === 'pen' || !!fogModeOfTool(mode);
        const shape = shapeOfTool(mode);
        let moved = false;
        let pinch: { dist: number; z: number } | null = null;
        const el = event.currentTarget;

        // Zeichnen/Radieren in Pixeln der Karte bei Zoom 1
        const rect0 = el.getBoundingClientRect();
        const toWorld = (clientX: number, clientY: number) => ({ x: (clientX - rect0.left - view.x) / view.z, y: (clientY - rect0.top - view.y) / view.z });
        let points: number[] | null = null;
        let last = { x: event.clientX, y: event.clientY };
        // Nebel geht schon während des Malens stückweise an den Server (die Spieler sehen ihn sonst erst nach dem Loslassen)
        const fogStroke = fogModeOfTool(mode);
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
            for (const area of shapeAreas) if (!area.locked && !hit.has(area.id) && !found.includes(area.id) && pointInPolygon(p.x, p.y, area.polygon)) found.push(area.id);
            if (found.length === 0) return;
            for (const id of found) hit.add(id);
            setErased(new Set(hit));
        };
        if (paints && world.w > 0) { points = []; addPoint(event.clientX, event.clientY); }
        let shapePoints: number[] | null = null;
        const shapeAt = (clientX: number, clientY: number) => {
            const p = toWorld(clientX, clientY);
            return [Math.min(1, Math.max(0, p.x / world.w)), Math.min(1, Math.max(0, p.y / world.h))];
        };
        const boxing = world.w > 0 && (mode === 'select' || (mode === 'move' && event.shiftKey));
        const boxAdd = event.shiftKey || event.ctrlKey || event.metaKey;
        let boxPts: number[] | null = null;
        if (boxing) {
            const a = shapeAt(event.clientX, event.clientY);
            boxPts = [...a, ...a];
            setSelectBox(boxPts);
        }
        if (mode === 'measure' && world.w > 0) {
            const a = shapeAt(event.clientX, event.clientY);
            setMeasure([...a, ...a]);
        }
        // Bewegen-Modus: Klick in eine Fläche wählt sie aus, Ziehen verschiebt sie (wenn nicht gesperrt)
        let grabbed: { id: string; points: number[]; locked: boolean } | null = null;
        if (mode === 'move' && !boxing && isFirst && onSelectStroke && world.w > 0) {
            const p = toWorld(event.clientX, event.clientY);
            const area = [...shapeAreas].reverse().find(a => pointInPolygon(p.x, p.y, a.polygon));
            const stroke = area && strokes.find(s => s.id === area.id);
            if (stroke) {
                grabbed = { id: stroke.id, points: stroke.points, locked: stroke.locked };
                onSelectStroke(stroke.id);
                onSelect(null);
            }
        }
        const grabStart = toWorld(event.clientX, event.clientY);
        let shift = { dx: 0, dy: 0 };
        if (shape && world.w > 0) {
            const a = shapeAt(event.clientX, event.clientY);
            shapePoints = [...a, ...a];
            setShapeDraft({ shape, points: shapePoints });
        }
        if (mode === 'eraser' && world.w > 0) eraseAt(event.clientX, event.clientY);

        const move = (e: PointerEvent) => {
            if (!pointers.current.has(e.pointerId)) return;
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const pts = [...pointers.current.values()];
            if (pts.length >= 2) {
                // Zweiter Finger: angefangener Strich verfällt, Radiertes bleibt stehen
                if (points) { points = null; setDrawing(null); }  // schon gesendeter Nebel bleibt
                if (shapePoints) { shapePoints = null; setShapeDraft(null); }
                const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
                if (!pinch) pinch = { dist, z: view.z };
                const rect = el.getBoundingClientRect();
                const mid = { x: (pts[0].x + pts[1].x) / 2 - rect.left, y: (pts[0].y + pts[1].y) / 2 - rect.top };
                touched.current = true;
                setView(v => { const z = Math.min(maxZoom, Math.max(minZoom, pinch!.z * dist / pinch!.dist)); return clampView({ z, x: mid.x - (mid.x - v.x) * (z / v.z), y: mid.y - (mid.y - v.y) * (z / v.z) }); });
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
            if (shape) {
                if (shapePoints) { shapePoints = [shapePoints[0], shapePoints[1], ...shapeAt(e.clientX, e.clientY)]; setShapeDraft({ shape, points: shapePoints }); }
                return;
            }
            if (boxing) {
                if (boxPts) { boxPts = [boxPts[0], boxPts[1], ...shapeAt(e.clientX, e.clientY)]; setSelectBox(boxPts); }
                return;
            }
            if (mode === 'measure') {
                const b = shapeAt(e.clientX, e.clientY);
                setMeasure(m => (m ? [m[0], m[1], ...b] : m));
                return;
            }
            if (grabbed) {
                if (grabbed.locked || !onStrokeMove || !moved) return;
                const p = toWorld(e.clientX, e.clientY);
                const xs = grabbed.points.filter((_, i) => i % 2 === 0);
                const ys = grabbed.points.filter((_, i) => i % 2 === 1);
                const dx = Math.min(1 - Math.max(...xs), Math.max(-Math.min(...xs), (p.x - grabStart.x) / world.w));
                const dy = Math.min(1 - Math.max(...ys), Math.max(-Math.min(...ys), (p.y - grabStart.y) / world.h));
                shift = { dx, dy };
                setStrokeDrag({ id: grabbed.id, dx, dy });
                return;
            }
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
            if (shape) {
                if (shapePoints && e.type === 'pointerup') {
                    const length = Math.hypot((shapePoints[2] - shapePoints[0]) * world.w, (shapePoints[3] - shapePoints[1]) * world.h) * view.z;
                    const rounded = shapePoints.map(v => Math.round(v * 10_000) / 10_000);
                    if (length >= MIN_SHAPE_PX) onShape?.(shape, rounded, shape === 'line' ? pen?.breadth ?? null : null);
                }
                setShapeDraft(null);
                return;
            }
            if (boxing) {
                const box = boxPts;
                setSelectBox(null);
                if (box && e.type === 'pointerup' && (moved || !boxAdd)) {
                    const [x1, x2] = [Math.min(box[0], box[2]), Math.max(box[0], box[2])];
                    const [y1, y2] = [Math.min(box[1], box[3]), Math.max(box[1], box[3])];
                    // Klick ohne Ziehen hebt die Auswahl auf
                    onSelectMany?.(moved ? markers.filter(m => m.x >= x1 && m.x <= x2 && m.y >= y1 && m.y <= y2).map(m => m.id) : [], boxAdd);
                }
                return;
            }
            if (mode === 'measure') return;
            if (grabbed) {
                if (moved && !grabbed.locked && (shift.dx !== 0 || shift.dy !== 0) && e.type === 'pointerup') {
                    onStrokeMove?.(grabbed.id, grabbed.points.map((v, i) => Math.round((v + (i % 2 === 0 ? shift.dx : shift.dy)) * 10_000) / 10_000));
                }
                setStrokeDrag(null);
                return;
            }
            if (mode === 'eraser') {
                if (hit.size > 0) onErase?.([...hit]);
                setErased(new Set());
                return;
            }
            if (!moved && mode === 'lightPlace' && onMap && e.type === 'pointerup') { onPlaceLight?.(Math.round(at.x * 10_000) / 10_000, Math.round(at.y * 10_000) / 10_000); return; }
            if (!moved) { onSelect(null); onSelectStroke?.(null); onSelectLight?.(null); }
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    // Markierung: Klick wählt aus (Umschalt/Strg oder Werkzeug „Auswählen“: zur Auswahl hinzu/weg), Ziehen verschiebt –
    // gehört sie zu einer Mehrfachauswahl, alle verschiebbaren ausgewählten gemeinsam
    const onMarkerDown = (event: ReactPointerEvent<HTMLButtonElement>, marker: MapMarker) => {
        event.stopPropagation();
        if (tool === 'select' || event.shiftKey || event.ctrlKey || event.metaKey) { onSelect(marker.id, 'toggle'); return; }
        const group = selected.has(marker.id) && selected.size > 1;
        if (!group) onSelect(marker.id);
        if (!marker.movable) return;
        const moving = group ? markers.filter(m => selected.has(m.id) && m.movable) : [marker];
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const start = { x: event.clientX, y: event.clientY };
        let moved = false;
        let shift = { dx: 0, dy: 0 };
        const grab = toMap(event.clientX, event.clientY);
        // Gemeinsamer Versatz, so begrenzt, dass alle auf der Karte bleiben
        const minX = Math.min(...moving.map(m => m.x)), maxX = Math.max(...moving.map(m => m.x));
        const minY = Math.min(...moving.map(m => m.y)), maxY = Math.max(...moving.map(m => m.y));
        const positions = () => Object.fromEntries(moving.map(m => [m.id, { x: m.x + shift.dx, y: m.y + shift.dy }]));
        const others = (pos: Record<string, { x: number; y: number }>) =>
            moving.filter(m => m.id !== marker.id).map(m => ({ markerId: m.id, ...pos[m.id] }));
        const move = (e: PointerEvent) => {
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) moved = true;
            if (!moved) return;
            const p = toMap(e.clientX, e.clientY);
            shift = {
                dx: Math.min(0.995 - maxX, Math.max(0.005 - minX, p.x - grab.x)),
                dy: Math.min(0.995 - maxY, Math.max(0.005 - minY, p.y - grab.y)),
            };
            const pos = positions();
            setDragPos(pos);
            onDragging?.(marker.id, pos[marker.id].x, pos[marker.id].y, false, group ? others(pos) : undefined);
        };
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            if (moved) {
                const pos = positions();
                onDragging?.(marker.id, pos[marker.id].x, pos[marker.id].y, true, group ? others(pos) : undefined);
                // Spielerfiguren schauen danach in Bewegungsrichtung
                const dx = shift.dx * world.w;
                const dy = shift.dy * world.h;
                const turnBy = Math.hypot(dx, dy) * view.z >= MIN_TURN_PX ? Math.round(Math.atan2(dy, dx) * 1800 / Math.PI) / 10 : undefined;
                for (const m of moving) onMove(m.id, pos[m.id].x, pos[m.id].y, vision && m.type === 'player' ? turnBy : undefined);
            }
            setDragPos(null);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    // Lichtquelle: Klick wählt aus, Ziehen verschiebt (gemeldet beim Loslassen)
    const [lightDrag, setLightDrag] = useState<{ id: string; x: number; y: number } | null>(null);
    const onLightDown = (event: ReactPointerEvent<HTMLButtonElement>, light: MapLight) => {
        event.stopPropagation();
        if (event.pointerType === 'mouse' && event.button !== 0) return;
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const start = { x: event.clientX, y: event.clientY };
        let moved = false;
        let pos = { x: light.x, y: light.y };
        const move = (e: PointerEvent) => {
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) moved = true;
            if (!moved || !onLightMove) return;
            const p = toMap(e.clientX, e.clientY);
            pos = { x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) };
            setLightDrag({ id: light.id, ...pos });
        };
        const up = (e: PointerEvent) => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            setLightDrag(null);
            if (e.type !== 'pointerup') return;
            if (moved && onLightMove) onLightMove(light.id, Math.round(pos.x * 10_000) / 10_000, Math.round(pos.y * 10_000) / 10_000);
            else if (!moved) onSelectLight?.(selectedLightId === light.id ? null : light.id);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };
    /** Radius in Einheiten der Karte (ohne Maßstab Meter) als Anteil der Kartenbreite. */
    const radiusOf = (value: number) => (scale ? value / scale.widthUnits : value / FALLBACK_MAP_WIDTH_M);

    // Drehgriff: Blickrichtung = Winkel vom Mittelpunkt der Figur zum Zeiger
    const onRotateDown = (event: ReactPointerEvent<HTMLElement>, marker: MapMarker) => {
        event.preventDefault();
        event.stopPropagation();
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const angleAt = (e: { clientX: number; clientY: number }) => {
            const p = toMap(e.clientX, e.clientY);
            return Math.round(Math.atan2((p.y - marker.y) * world.h, (p.x - marker.x) * world.w) * 1800 / Math.PI) / 10;
        };
        let facing = angleAt(event);
        setTurning({ id: marker.id, facing });
        const move = (e: PointerEvent) => { facing = angleAt(e); setTurning({ id: marker.id, facing }); };
        const up = (e: PointerEvent) => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            if (e.type === 'pointerup') onRotate?.(marker.id, facing);
            setTurning(null);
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
                tool === 'move' ? 'cursor-grab active:cursor-grabbing' : tool === 'eraser' ? 'cursor-cell' : tool === 'select' ? 'cursor-default' : 'cursor-crosshair',
                className ?? 'h-[clamp(340px,68vh,820px)]',
            )}
            onPointerDown={onBackgroundDown}
            onPointerMove={fogMode ? moveBrush : undefined}
            onPointerLeave={() => { if (brushRing.current) brushRing.current.style.opacity = '0'; }}
            data-testid="map-canvas"
            data-tour="map-canvas"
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
                        {(sides.left || sides.docs || sides.note) && (() => {
                            // Liegt nur das Buch da, liegt es in der Mitte
                            const alone = !sides.docs && !sides.note;
                            const items = ([['book', sides.left], ['docs', sides.docs], ['note', sides.note]] as const).filter(([, node]) => node);
                            return (
                                <div>
                                    <div aria-hidden className="tk-side tk-side-large pointer-events-none absolute"
                                        style={{ left: SIDE_LEFT.x - SIDE_LEFT.size / 2, top: SIDE_LEFT.y - SIDE_LEFT.size / 2, width: SIDE_LEFT.size, height: SIDE_LEFT.size }} />
                                    {items.map(([kind, node]) => {
                                        const at = LEFT_ITEMS[kind];
                                        const cx = SIDE_LEFT.x + (alone ? 0 : at.x), cy = SIDE_LEFT.y + (alone ? 0 : at.y);
                                        return <div key={kind} className="absolute" data-map-control style={{ left: cx - at.w / 2, top: cy - at.h / 2, width: at.w, height: at.h }}>{node}</div>;
                                    })}
                                </div>
                            );
                        })()}
                        {sides.right && (
                            <div>
                                <div aria-hidden className="tk-side pointer-events-none absolute" style={{ left: SIDE.x - SIDE.size / 2, top: SIDE.y - SIDE.size / 2, width: SIDE.size, height: SIDE.size }} />
                                <div className="absolute" data-map-control style={{ left: SIDE.x - BOOK.w / 2, top: SIDE.y - BOOK.h / 2, width: BOOK.w, height: BOOK.h }}>{sides.right}</div>
                            </div>
                        )}
                    </div>
                )}
                {tiles && world.w > 0 && (
                    <TileLayer tiles={tiles} fog={tileFog} view={view} world={world} size={size} onSettled={onTilesSettled} onReady={() => setImageReady(true)} />
                )}
                {imageUrl && !tiles && (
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
                <GridLayer scale={scale} grid={grid} width={world.w} height={world.h} zoom={view.z} />
                {world.w > 0 && (
                    <svg className="pointer-events-none absolute inset-0" width={world.w} height={world.h} viewBox={`0 0 ${world.w} ${world.h}`} style={{ zIndex: playerFog ? 4 : 1 }} data-testid="map-strokes">
                        {strokes.map(s => s.shape ? (() => {
                            const points = strokeDrag?.id === s.id ? s.points.map((v, i) => v + (i % 2 === 0 ? strokeDrag.dx : strokeDrag.dy)) : s.points;
                            const d = shapePath(s.shape, points, s.breadth ?? null, world.w, world.h);
                            return (
                                <g key={s.id}>
                                    {s.id === selectedStrokeId && <path d={d} fill="none" stroke="#fff" strokeOpacity={0.9} strokeWidth={strokePx(s.width, world.w) + 4 / view.z} strokeLinejoin="round" data-testid="map-stroke-selected" />}
                                    <path d={d} fill={s.color} fillOpacity={0.22} stroke={s.color}
                                        strokeWidth={strokePx(s.width, world.w)} strokeDasharray={`${strokePx(s.width, world.w) * 3} ${strokePx(s.width, world.w) * 2}`}
                                        strokeLinejoin="round" opacity={erased.has(s.id) ? 0.25 : 1}
                                        data-testid="map-stroke" data-stroke-id={s.id} data-stroke-shape={s.shape} data-stroke-mine={s.mine} data-stroke-color={s.color} data-stroke-locked={s.locked} />
                                </g>
                            );
                        })() : (
                            <path key={s.id} d={strokePath(s.points, world.w, world.h)} fill="none" stroke={s.color} strokeWidth={strokePx(s.width, world.w)}
                                strokeLinecap="round" strokeLinejoin="round" opacity={erased.has(s.id) ? 0.25 : 1}
                                data-testid="map-stroke" data-stroke-mine={s.mine} data-stroke-color={s.color} />
                        ))}
                        {shapeDraft && pen && (
                            <path d={shapePath(shapeDraft.shape, shapeDraft.points, pen.breadth, world.w, world.h)} fill={pen.color} fillOpacity={0.22} stroke={pen.color}
                                strokeWidth={strokePx(pen.width, world.w)} strokeDasharray={`${strokePx(pen.width, world.w) * 3} ${strokePx(pen.width, world.w) * 2}`}
                                strokeLinejoin="round" data-testid="map-shape-drawing" />
                        )}
                        {sight?.map((polygon, i) => (
                            <polygon key={i} points={polygon.map((v, j) => (j % 2 === 0 ? v * world.w : v * world.h).toFixed(1)).join(' ')}
                                fill={seen ? 'none' : '#ffe08a'} fillOpacity={0.12} stroke="#ffd34d" strokeOpacity={0.8} strokeWidth={1.5 / view.z} data-testid="map-sight" />
                        ))}
                        {drawing && pen && !fogMode && (
                            <path d={strokePath(drawing, world.w, world.h)} fill="none" stroke={pen.color} strokeWidth={strokePx(pen.width, world.w)}
                                strokeLinecap="round" strokeLinejoin="round" data-testid="map-stroke-drawing" />
                        )}
                    </svg>
                )}
                {sight && seen && world.w > 0 && (
                    <div aria-hidden className="pointer-events-none absolute inset-0 bg-[#ffe08a] opacity-30" data-testid="map-seen"
                        style={{ zIndex: 1, maskImage: `url(${seen})`, maskSize: '100% 100%', WebkitMaskImage: `url(${seen})`, WebkitMaskSize: '100% 100%' }} />
                )}
                {fog && world.w > 0 && (
                    <FogLayer fog={fog} live={drawing && fogMode ? { mode: fogMode, width: fogBrush, points: drawing } : null} width={world.w} height={world.h} />
                )}
                {lit && world.w > 0 && (
                    // DM: beleuchtete dunkle Bereiche warm hervorgehoben, die Karte bleibt erkennbar
                    <ShadeLayer mask={lit} testId="map-lit" layers={GOLD_LAYERS} />
                )}
                {shade?.gray && world.w > 0 && (
                    // Nur Dunkelsicht: ohne Farben und etwas dunkler (D&D: Dunkelsicht sieht im Dunkeln wie im Dämmerlicht, nur in Grautönen)
                    <ShadeLayer mask={shade.gray} testId="map-shade-gray" layers={GRAY_LAYERS} />
                )}
                {shade?.gold && world.w > 0 && (
                    // Im Licht einer Lichtquelle: warmes Glühen über der Karte
                    <ShadeLayer mask={shade.gold} testId="map-shade-gold" layers={GOLD_LAYERS} />
                )}
                {(dim || playerFog) && world.w > 0 && <PlayerDimLayer dim={dim ?? null} zIndex={3} />}
                {playerFog && world.w > 0 && <PlayerFogLayer fog={playerFog} aspect={aspect} zIndex={3} />}
                {doors && doors.length > 0 && world.w > 0 && (
                    <svg className="pointer-events-none absolute inset-0" width={world.w} height={world.h} viewBox={`0 0 ${world.w} ${world.h}`} style={{ zIndex: 2 }} data-testid="map-doors">
                        {doors.filter(door => door.state !== 'open').map(door => {
                            // Offene Türen: nur das Symbol, keine Linie
                            const [ax, ay, bx, by] = [door.a[0] * world.w, door.a[1] * world.h, door.b[0] * world.w, door.b[1] * world.h];
                            const d = door.c ? `M${ax} ${ay}Q${door.c[0] * world.w} ${door.c[1] * world.h} ${bx} ${by}` : `M${ax} ${ay}L${bx} ${by}`;
                            const color = door.secret ? '#8b5cf6' : door.state === 'locked' ? '#7f1d1d' : door.state === 'open' ? '#d9b779' : '#6b3e1d';
                            const w = Math.max(3, world.w * 0.004);
                            return (
                                <g key={door.id} data-testid="map-door-line" data-door={door.id} data-state={door.state}>
                                    <path d={d} fill="none" stroke="#000" strokeOpacity={0.55} strokeWidth={w + 2} strokeLinecap="round" />
                                    <path d={d} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeDasharray={door.secret ? `${w * 1.6} ${w * 1.2}` : undefined} />
                                </g>
                            );
                        })}
                    </svg>
                )}
                {doors?.map(door => {
                    // Knopf in der Mitte der Tür (bei Kurven auf der Kurve), so groß wie die Figuren der Karte
                    const mid = door.c
                        ? [0.25 * door.a[0] + 0.5 * door.c[0] + 0.25 * door.b[0], 0.25 * door.a[1] + 0.5 * door.c[1] + 0.25 * door.b[1]]
                        : [(door.a[0] + door.b[0]) / 2, (door.a[1] + door.b[1]) / 2];
                    const Icon = door.state === 'locked' ? Lock : door.state === 'open' ? DoorOpen : DoorClosed;
                    const usable = !!onDoor && tool === 'move' && (doorMode === 'dm' || door.state !== 'locked');
                    const label = door.state === 'open' ? t('Close door') : door.state === 'locked' ? t('Locked door') : t('Open door');
                    return (
                        <div key={door.id} className="absolute h-0 w-0" style={{ left: `${mid[0] * 100}%`, top: `${mid[1] * 100}%`, transform: `scale(${1 / view.z})`, zIndex: doorMenu === door.id ? 6 : 2 }}>
                            <button type="button" data-marker data-testid="map-door" data-door={door.id} data-state={door.state} data-secret={door.secret || undefined}
                                aria-label={doorMode === 'dm' ? t('Door') : label} title={doorMode === 'dm' ? t('Door') : label} disabled={!usable}
                                onPointerDown={e => e.stopPropagation()}
                                onClick={() => {
                                    if (!onDoor) return;
                                    if (doorMode === 'dm') setDoorMenu(id => (id === door.id ? null : door.id));
                                    else onDoor(door, door.state === 'open' ? 'closed' : 'open');
                                }}
                                style={{ width: doorPx, height: doorPx, borderWidth: Math.max(1, Math.min(3, doorPx * 0.08)) }}
                                className={cn('absolute -translate-x-1/2 -translate-y-1/2 flex items-center justify-center rounded-full shadow', SYMBOL_HIT,
                                    door.secret ? 'border-violet-300 bg-violet-700 text-white' : door.state === 'locked' ? 'border-red-200 bg-red-900 text-white' : 'border-[#f6e3bd] bg-[#6b3e1d] text-[#f6e3bd]',
                                    usable ? 'cursor-pointer hover:scale-110' : 'cursor-default opacity-80')}>
                                {door.secret ? <EyeOff className="h-[62%] w-[62%]" /> : <Icon className="h-[62%] w-[62%]" />}
                            </button>
                            {doorMode === 'dm' && doorMenu === door.id && onDoor && (
                                <div className="absolute left-4 top-3 flex flex-col gap-0.5 rounded-md border bg-card p-1 text-xs shadow-lg" data-map-control data-testid="map-door-menu" onPointerDown={e => e.stopPropagation()}>
                                    {(['open', 'closed', 'locked'] as const).map(state => (
                                        <button key={state} type="button" data-testid={`map-door-${state}`} aria-pressed={door.state === state}
                                            onClick={() => { onDoor(door, state); setDoorMenu(null); }}
                                            className={cn('flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-1 text-left hover:bg-muted', door.state === state && 'bg-muted font-semibold')}>
                                            {state === 'open' ? <DoorOpen className="h-3.5 w-3.5" /> : state === 'locked' ? <Lock className="h-3.5 w-3.5" /> : <DoorClosed className="h-3.5 w-3.5" />}
                                            {state === 'open' ? t('Open') : state === 'locked' ? t('Locked door') : t('Closed')}
                                        </button>
                                    ))}
                                    <button type="button" data-testid="map-door-secret" aria-pressed={door.secret} onClick={() => { onDoor(door, door.state, !door.secret); setDoorMenu(null); }}
                                        className={cn('flex items-center gap-1.5 whitespace-nowrap rounded px-2 py-1 text-left hover:bg-muted', door.secret && 'bg-muted font-semibold')}>
                                        <EyeOff className="h-3.5 w-3.5" />{t('Secret door (players do not see it)')}
                                    </button>
                                </div>
                            )}
                        </div>
                    );
                })}
                {lights && lights.length > 0 && world.w > 0 && (
                    // Radien: ausgewählte Lichtquelle, beim Setzen alle (hell durchgezogen, dämmrig gestrichelt)
                    <svg className="pointer-events-none absolute inset-0" width={world.w} height={world.h} viewBox={`0 0 ${world.w} ${world.h}`} style={{ zIndex: 2 }} data-testid="map-light-radii">
                        {lights.filter(l => tool === 'lightPlace' || l.id === selectedLightId || l.id === lightDrag?.id).map(light => {
                            const pos = lightDrag?.id === light.id ? lightDrag : light;
                            return [light.dim, light.bright].map((r, i) => r > 0 && (
                                <circle key={`${light.id}-${i}`} cx={pos.x * world.w} cy={pos.y * world.h} r={radiusOf(r) * world.w} fill="none" stroke="#ffb347" strokeOpacity={light.on ? 0.9 : 0.45}
                                    strokeWidth={1.5 / view.z} strokeDasharray={i === 0 ? `${6 / view.z} ${4 / view.z}` : undefined} />
                            ));
                        })}
                    </svg>
                )}
                {lights?.map(light => {
                    const pos = lightDrag?.id === light.id ? lightDrag : light;
                    const label = light.on ? t('Light source (on)') : t('Light source (off)');
                    return (
                        <div key={light.id} className="absolute h-0 w-0" style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, transform: `scale(${1 / view.z})`, zIndex: 6 }}>
                            <button type="button" data-marker data-testid="map-light" data-light={light.id} data-on={light.on} aria-pressed={light.id === selectedLightId}
                                aria-label={label} title={label} onPointerDown={e => onLightDown(e, light)}
                                style={{ width: doorPx, height: doorPx, borderWidth: Math.max(1, Math.min(3, doorPx * 0.08)) }}
                                className={cn('absolute flex -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center rounded-full shadow hover:scale-110', SYMBOL_HIT,
                                    light.on ? 'border-[#fff3cf] bg-[#e08a1e] text-white' : 'border-[#b9b2a5] bg-[#4a443c] text-[#b9b2a5]',
                                    light.id === selectedLightId && 'ring-2 ring-[#ffd34d] ring-offset-1')}>
                                <Flame className="h-[62%] w-[62%]" />
                            </button>
                        </div>
                    );
                })}
                {onPeek && tool === 'move' && !dragPos && markers.filter(m => doorMode === 'player' || selected.has(m.id)).flatMap(marker => marker.peeks.map(spot => {
                    const label = spot.active ? t('Stop peeking') : t('Peek here');
                    return (
                        <div key={`${marker.id}-${spot.wallId}`} className="absolute h-0 w-0" style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%`, transform: `scale(${1 / view.z})`, zIndex: 6 }}>
                            <button type="button" data-marker data-testid="map-peek" data-wall={spot.wallId} data-active={spot.active} aria-pressed={spot.active} aria-label={label} title={label}
                                onPointerDown={e => e.stopPropagation()} onClick={() => onPeek(marker, spot.active ? null : spot.wallId)}
                                style={{ width: doorPx, height: doorPx, borderWidth: Math.max(1, Math.min(3, doorPx * 0.08)) }}
                                className={cn('absolute flex -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full shadow hover:scale-110', SYMBOL_HIT,
                                    spot.active ? 'border-white bg-[#d89b1d] text-white' : 'border-[#cfe6f5] bg-[#1f5673] text-[#e9f5fc]')}>
                                <Eye className="h-[66%] w-[66%]" />
                            </button>
                        </div>
                    );
                }))}
                {markers.map(marker => {
                    const pos = dragPos?.[marker.id] ?? marker;
                    // Spielerfiguren stehen mittig auf dem Punkt, Stempel stecken mit der Spitze darin
                    const centered = isTokenMarker(marker.type) || marker.type === 'icon';
                    const px = iconPx * tokenScale(marker.size);
                    const mark = marks?.get(marker.id);
                    const label = mark?.name ?? marker.label;
                    const conditions = (mark?.conditions ?? []).map(conditionName).join(', ');
                    // Ausgewählt (auch per Antippen) stehen die Zustände als Text unter dem Namen; im Menü des DM stehen sie ohnehin
                    const conditionText = selected.has(marker.id) && menu?.markerId !== marker.id ? conditions : '';
                    const active = selected.has(marker.id) || !!dragPos?.[marker.id];
                    const fontSize = active ? Math.max(12, labelPx) : labelPx;
                    const remote = !!movingIds?.has(marker.id) && !dragPos?.[marker.id];
                    const facing = turning?.id === marker.id ? turning.facing : marker.facing ?? DEFAULT_FACING;
                    const looks = vision && marker.type === 'player';
                    const selectors = selectedBy?.get(marker.id) ?? [];
                    const half = centered ? px / 2 : 0;
                    // Zusätze an der Figur wachsen mit ihr mit, sonst verdecken sie kleine Figuren
                    const badge = stampSize ? Math.max(5, Math.min(40, px * 0.42)) : Math.max(14, Math.min(26, px * 0.42));
                    const arrow = Math.max(stampSize ? 2 : 5, px * 0.16);
                    const handle = stampSize ? Math.max(9, Math.min(16, px * 0.5)) : 16;
                    return (
                        <div key={marker.id} className="absolute h-0 w-0 origin-top-left" data-remote-drag={remote ? 'true' : undefined}
                            style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, transform: `scale(${1 / view.z})`, zIndex: playerFog ? (marker.underFog ? 2 : 5) : active || remote ? 5 : 2, transition: remote ? 'left 120ms linear, top 120ms linear' : undefined }}>
                            {mark?.current && (
                                <span aria-hidden className="cb-turn-ring" data-testid="map-turn-ring" style={{ width: px * 1.55, height: px * 1.55, left: -px * 0.775, top: -px * 0.775 - (centered ? 0 : px / 2) }} />
                            )}
                            <button
                                type="button"
                                data-marker
                                data-turn={mark?.current ? 'current' : undefined}
                                data-defeated={mark?.defeated || undefined}
                                data-testid="map-marker"
                                data-marker-type={marker.type}
                                data-marker-label={marker.label ?? ''}
                                data-visibility={marker.visibility}
                                title={[label, conditions].filter(Boolean).join(' · ') || undefined}
                                aria-label={[label || t(`stamp_${marker.type}` as 'stamp_flag'), conditions].filter(Boolean).join(', ')}
                                onPointerDown={e => onMarkerDown(e, marker)}
                                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onSelect(marker.id); }}
                                className={cn(
                                    'absolute bottom-0 left-0 -translate-x-1/2 rounded-full drop-shadow-[1px_2px_1px_rgba(0,0,0,.45)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                                    !stampSize && 'p-0.5',
                                    centered && 'translate-y-1/2',
                                    marker.movable ? 'cursor-grab' : 'cursor-pointer',
                                    tool !== 'move' && tool !== 'select' && 'pointer-events-none',
                                    selected.has(marker.id) && 'ring-2 ring-primary ring-offset-1 ring-offset-transparent',
                                    marker.visibility === 'dm' && 'opacity-80',
                                )}
                            >
                                <span className={cn('block', mark?.defeated && 'opacity-80 brightness-75 grayscale')}><MarkerIcon marker={marker} size={px} /></span>
                                {mark?.defeated && <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute inset-0 h-full w-full" fill="none" stroke="#e0503c" strokeWidth={2.8} strokeLinecap="round"><path d="M5 5l14 14M19 5 5 19" /></svg>}
                                {!!mark?.conditions.length && (
                                    <span className="absolute" style={{ left: stampSize ? 0 : 2, top: stampSize ? 0 : 2, width: px, height: px }} data-testid="map-conditions">
                                        <TokenConditions conditions={mark.conditions} size={px} />
                                    </span>
                                )}
                            </button>
                            {looks && (
                                <div aria-hidden className="pointer-events-none absolute left-0 top-0 h-0 w-0" data-testid="map-facing" data-facing={Math.round(facing)}
                                    style={{ transform: `rotate(${facing}deg)` }}>
                                    <span className="absolute block" style={{
                                        left: px / 2 + 1, top: -arrow, width: 0, height: 0,
                                        borderTop: `${arrow}px solid transparent`, borderBottom: `${arrow}px solid transparent`,
                                        borderLeft: `${arrow * 1.5}px solid #ffd34d`, filter: 'drop-shadow(0 0 1px rgba(0,0,0,.8))',
                                    }} />
                                </div>
                            )}
                            {looks && marker.movable && selected.has(marker.id) && selected.size === 1 && tool === 'move' && onRotate && (
                                <div className="absolute left-0 top-0 h-0 w-0" style={{ transform: `rotate(${facing}deg)` }}>
                                    <span role="slider" aria-label={t('Turn view direction')} aria-valuenow={Math.round(facing)} tabIndex={-1} data-marker data-testid="map-rotate-handle"
                                        onPointerDown={e => onRotateDown(e, marker)}
                                        className={cn('absolute cursor-grab rounded-full border-2 border-white bg-[#d89b1d] shadow', SYMBOL_HIT)}
                                        style={{ left: px / 2 + arrow * 1.5 + 2, top: -handle / 2, width: handle, height: handle }} />
                                </div>
                            )}
                            {selectors.length > 0 && (
                                <div className="pointer-events-none absolute flex -space-x-1.5" data-testid="map-selected-by" data-usernames={selectors.map(p => p.username).join(',')}
                                    style={{ left: (centered ? px / 2 : px / 2) - badge * 0.55, top: (centered ? -half : -px) - badge * 0.45 }}
                                    title={selectors.map(p => p.name).join(', ')}>
                                    {selectors.slice(0, 3).map(p => <PlayerToken key={p.username} name={p.name} image={p.image} color={p.color} size={badge} />)}
                                </div>
                            )}
                            {(label || conditionText) && fontSize >= 7 && (
                                <span style={{ top: (centered ? px / 2 : 0) + Math.min(4, fontSize * 0.3), fontSize }} className={cn(
                                    'pointer-events-none absolute left-0 -translate-x-1/2 whitespace-nowrap rounded px-[.45em] text-center font-semibold italic leading-[1.5] shadow-sm',
                                    marker.visibility === 'dm' ? 'bg-[#3a0b14]/90 text-[#f3d9a8]' : 'bg-[#f4e8cb]/90 text-[#2b1d12]',
                                )}>{label}{conditionText && <span className="block text-[.86em] not-italic" data-testid="map-condition-names">{conditionText}</span>}</span>
                            )}
                        </div>
                    );
                })}
                {overlay && world.w > 0 && overlay({ width: world.w, height: world.h, zoom: view.z, toMap, belowFog: !!playerFog, symbolPx: symbolSize(iconPx, !!stampSize, 34), labelPx: stampSize ? Math.min(12, labelPx) : 12 })}
                {sample && world.w > 0 && (
                    <div className="absolute cursor-move rounded-full opacity-80" data-marker data-testid="map-sample" onPointerDown={e => onSampleDown(e, 'move')}
                        style={{ left: sample.x * world.w, top: sample.y * world.h, width: sample.size * world.w, height: sample.size * world.w, zIndex: 5 }}>
                        {/* In Bildschirmgröße zeichnen und zurückrechnen (wie echte Figuren), sonst wüchse der mindestens 1 px dicke Rand mit dem Zoom */}
                        <div className="pointer-events-none absolute left-0 top-0 origin-top-left" style={{ transform: `scale(${1 / view.z})` }}><PlayerToken name={samplePlayer?.name || t('Player')} image={samplePlayer?.image} color={samplePlayer?.color} size={sample.size * world.w * view.z} /></div>
                        <div className="absolute left-full top-full h-0 w-0" style={{ transform: `scale(${1 / view.z})` }}>
                            <span role="presentation" data-testid="map-sample-handle" onPointerDown={e => onSampleDown(e, 'resize')}
                                className="absolute -left-1 -top-1 h-6 w-6 cursor-nwse-resize rounded-full border-2 border-white bg-[#e5484d] shadow" />
                        </div>
                    </div>
                )}
            </div>

            {selectBox && world.w > 0 && (
                <div aria-hidden className="pointer-events-none absolute z-10 border-2 border-dashed border-sky-400 bg-sky-400/10" data-testid="map-select-box"
                    style={{
                        left: view.x + Math.min(selectBox[0], selectBox[2]) * world.w * view.z, top: view.y + Math.min(selectBox[1], selectBox[3]) * world.h * view.z,
                        width: Math.abs(selectBox[2] - selectBox[0]) * world.w * view.z, height: Math.abs(selectBox[3] - selectBox[1]) * world.h * view.z,
                    }} />
            )}

            {measure && world.w > 0 && (() => {
                const ax = view.x + measure[0] * world.w * view.z, ay = view.y + measure[1] * world.h * view.z;
                const bx = view.x + measure[2] * world.w * view.z, by = view.y + measure[3] * world.h * view.z;
                const distance = mapDistance(scale, [measure[0], measure[1]], [measure[2], measure[3]]);
                const cell = scale && grid ? gridCell({ scale, grid }) : null;
                const cells = cell ? Math.round(Math.max(Math.abs(measure[2] - measure[0]) / cell.w, Math.abs(measure[3] - measure[1]) / cell.h)) : null;
                const fmt = (v: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: v < 10 ? 1 : 0 }).format(v);
                const text = distance === null ? t('No scale – set one in the map editor') : `${fmt(distance)} ${scale!.unit}${cells !== null ? ` · ${t('{{count}} squares', { count: cells })}` : ''}`;
                return (
                    <>
                        <svg aria-hidden className="pointer-events-none absolute inset-0 z-10 h-full w-full" data-testid="map-measure">
                            <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#000" strokeOpacity={0.6} strokeWidth={5} strokeLinecap="round" />
                            <line x1={ax} y1={ay} x2={bx} y2={by} stroke="#ffd34d" strokeWidth={2.5} strokeDasharray="8 5" strokeLinecap="round" />
                            <circle cx={ax} cy={ay} r={4} fill="#ffd34d" stroke="#000" />
                            <circle cx={bx} cy={by} r={4} fill="#ffd34d" stroke="#000" />
                        </svg>
                        <div className="pointer-events-none absolute z-10 whitespace-nowrap rounded bg-black/75 px-1.5 py-0.5 text-xs font-semibold text-white shadow" data-testid="map-measure-length"
                            style={{ left: bx + 12, top: by + 12 }}>{text}</div>
                    </>
                );
            })()}

            {selectedStrokeId && world.w > 0 && tool === 'move' && (() => {
                const stroke = strokes.find(s => s.id === selectedStrokeId);
                if (!stroke?.shape) return null;
                const points = strokeDrag?.id === stroke.id ? stroke.points.map((v, i) => v + (i % 2 === 0 ? strokeDrag.dx : strokeDrag.dy)) : stroke.points;
                const outline = shapeOutline(stroke.shape, points, stroke.breadth ?? null, world.w, world.h);
                const xs = outline.filter((_, i) => i % 2 === 0);
                const ys = outline.filter((_, i) => i % 2 === 1);
                const left = view.x + ((Math.min(...xs) + Math.max(...xs)) / 2) * view.z;
                const top = view.y + Math.min(...ys) * view.z;
                const lockable = !!onStrokeLock && (canLockStroke?.(stroke) ?? false);
                return (
                    <div className="absolute z-20 flex -translate-x-1/2 -translate-y-full items-center gap-1 rounded-md border bg-card p-1 shadow-lg" data-map-control data-testid="map-stroke-actions"
                        style={{ left, top: Math.max(40, top - 6) }} onPointerDown={e => e.stopPropagation()}>
                        {stroke.locked && !lockable && <span className="flex items-center gap-1 px-1 text-xs text-muted-foreground"><Lock className="h-3.5 w-3.5" />{t('Locked area')}</span>}
                        {lockable && (
                            <button type="button" onClick={() => onStrokeLock!(stroke.id, !stroke.locked)} aria-pressed={stroke.locked} data-testid="map-stroke-lock"
                                title={stroke.locked ? t('Unlock: can be moved and erased again') : t('Lock: nobody can move or erase it by accident')}
                                className={cn('flex h-7 items-center gap-1 rounded px-1.5 text-xs hover:bg-muted', stroke.locked && 'bg-amber-500/20')}>
                                {stroke.locked ? <Lock className="h-3.5 w-3.5" /> : <LockOpen className="h-3.5 w-3.5" />}{stroke.locked ? t('Locked area') : t('Lock')}
                            </button>
                        )}
                        {!stroke.locked && onErase && (
                            <button type="button" onClick={() => { onErase([stroke.id]); onSelectStroke?.(null); }} data-testid="map-stroke-delete" title={t('Delete area')}
                                className="flex h-7 items-center rounded px-1.5 text-destructive hover:bg-muted"><Trash2 className="h-3.5 w-3.5" /></button>
                        )}
                    </div>
                );
            })()}

            {menu && !dragPos && world.w > 0 && (() => {
                const marker = markers.find(m => m.id === menu.markerId);
                if (!marker) return null;
                const x = view.x + marker.x * world.w * view.z;
                const y = view.y + marker.y * world.h * view.z;
                if (x < 0 || x > size.w || y < 0 || y > size.h) return null;
                const px = iconPx * tokenScale(marker.size);
                const centered = isTokenMarker(marker.type) || marker.type === 'icon';
                // Dorthin, wo mehr Platz ist: unter die Beschriftung oder über die Figur
                const under = y + (centered ? px / 2 : 0) + labelPx * 1.8 + 8;
                const over = y - (centered ? px / 2 : px) - 12;
                const below = size.h - under >= Math.min(420, over - pad.top);
                const width = Math.min(312, size.w - 16);
                // Breit genug: neben die Figur, damit sie zu sehen bleibt (rechts, sonst links)
                if (size.w >= 700) {
                    const gap = Math.max(px / 2, 24) + 18;
                    const left = x + gap + width + 56 <= size.w ? x + gap : x - gap - width;
                    const top = Math.max(Math.min(pad.top, y) + 8, Math.min(y - 90, size.h - 430));
                    return <div className="absolute z-30 overflow-y-auto" data-map-control data-map-menu onPointerDown={e => e.stopPropagation()}
                        style={{ width, left: Math.max(8, left), top, maxHeight: size.h - top - 8 }}>{menu.node}</div>;
                }
                return (
                    <div className="absolute z-30 overflow-y-auto" data-map-control data-map-menu onPointerDown={e => e.stopPropagation()}
                        style={{
                            width, left: Math.min(size.w - width - 8, Math.max(8, x - width / 2)), maxHeight: Math.max(140, below ? size.h - under - 8 : over - pad.top - 8),
                            ...(below ? { top: under } : { bottom: size.h - over }),
                        }}>{menu.node}</div>
                );
            })()}

            {shapeDraft && pen && world.w > 0 && (() => {
                const size = shapeSize(shapeDraft.shape, shapeDraft.points, pen.breadth, scale);
                if (!size || !scale) return null;
                const fmt = (v: number) => `${v >= 10 ? Math.round(v) : Math.round(v * 10) / 10} ${scale.unit}`;
                const text = shapeDraft.shape === 'circle' ? `r ${fmt(size.length)} · ⌀ ${fmt(size.width)}` : `${fmt(size.length)} × ${fmt(size.width)}`;
                const x = view.x + shapeDraft.points[2] * world.w * view.z;
                const y = view.y + shapeDraft.points[3] * world.h * view.z;
                return (
                    <div className="pointer-events-none absolute z-10 whitespace-nowrap rounded bg-black/75 px-1.5 py-0.5 text-xs font-semibold text-white shadow" data-testid="map-shape-size"
                        style={{ left: x + 14, top: y + 14 }}>{text}</div>
                );
            })()}

            {fogMode && (
                <div ref={brushRing} aria-hidden className="pointer-events-none absolute left-0 top-0 z-10 rounded-full border-2 border-white opacity-0 shadow-[0_0_0_1px_rgba(0,0,0,.6)]"
                    style={{ width: fogBrush * world.w * view.z, height: fogBrush * world.w * view.z }} />
            )}

            {/* Unter dem Balken (--ct) läge die Leiste hinter der Lasche „Würfelprotokoll“ → dort weiter nach innen */}
            <div className="absolute right-2 top-2 z-10 flex flex-col gap-1" style={{ top: 'calc(.5rem + var(--ct, 0px))', right: 'calc(.5rem + min(var(--ct, 0px), 2.5rem))' }} data-map-control>
                <ZoomButton label={t('Zoom in')} onClick={() => zoomAt(1.4)}><Plus className="h-4 w-4" /></ZoomButton>
                <ZoomButton label={t('Zoom out')} onClick={() => zoomAt(1 / 1.4)}><Minus className="h-4 w-4" /></ZoomButton>
                <ZoomButton label={t('Show whole map')} onClick={() => { touched.current = false; setView(home()); }}><MapIcon className="h-4 w-4" /></ZoomButton>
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
