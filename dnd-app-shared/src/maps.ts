/**
 * Karten einer Kampagne: Stempel (Markierungsarten), Grenzen und Präsenz.
 *
 * - Der DM lädt Karten als Bild hoch (mehrere je Kampagne), kann sie vor Spielern verbergen und **eine Karte für alle
 *   hervorheben** (Spieler springen dann dorthin).
 * - Markierungen sind **vorgegebene Stempel** mit Text, Farbe, optionalem Verweis und Sichtbarkeit (alle / nur DM).
 *   Position relativ zur Karte (0–1), unabhängig von Bildgröße und Zoom.
 * - Spieler dürfen eigene Markierungen setzen, wenn der DM es erlaubt (`playerStamps`), und nur ihre eigenen ändern.
 * - Eigene Symbole (`ICON_STAMP`): Symbol aus dem Katalog des Frontends, Schlüssel in `icon`.
 * - Spielerfiguren (`PLAYER_MARKER`): rundes Bild eines Spielers (Verweis `user`), setzt und bewegt nur der DM.
 * - Stempelgröße je Karte (`stampSize`): Anteil der Kartenbreite, wächst beim Zoomen mit; null = feste Größe am Bildschirm.
 * - Zeichnungen: Freihand-Striche (Farbe, Stärke, Punkte relativ zur Karte). Jedes Mitglied darf malen und jeden Strich
 *   entfernen (Entscheidung des Users), „Alles löschen“ je Karte nur der DM.
 * - Kriegsnebel je Karte (`fog`): malt und entfernt nur der DM; Verdecktes liefert der Server nicht an Spieler aus.
 * - Präsenz (wer auf welcher Karte ist): über die Live-Verbindung, siehe `live.ts` (`LivePresenceWhere`).
 */

import type { BodySize } from './templates/types';
import type { MapLight, MapPeekMode } from './mapSight';

export const MAP_STAMPS = ['flag', 'city', 'castle', 'camp', 'danger', 'battle', 'treasure', 'question', 'cave', 'ship', 'tower', 'star', 'icon'] as const;
export type MapStamp = (typeof MAP_STAMPS)[number];

/**
 * Stempelart „eigenes Symbol“: rundes Siegel mit einem Symbol aus dem Katalog des Frontends (game-icons.net, CC BY 3.0),
 * gespeichert als Schlüssel in `icon` (Pflicht bei dieser Art). Der Server prüft nur das Format, unbekannte Schlüssel
 * zeigt das Frontend als leeres Siegel.
 */
export const ICON_STAMP = 'icon';
export const MAP_ICON_KEY_PATTERN = /^[a-z0-9-]{1,64}$/;

/** Markierungsart „Spielerfigur“: kein wählbarer Stempel, Verweis `user` (Username) ist Pflicht. */
export const PLAYER_MARKER = 'player';
/** Markierungsart „Monsterfigur“: rundes Bild eines Eintrags aus dem Bestiarium (Verweis `monster` Pflicht), setzt nur der DM. */
export const MONSTER_MARKER = 'monster';
export const DEFAULT_MONSTER_COLOR = '#c23b2c';
export const MAP_MARKER_TYPES = [...MAP_STAMPS, PLAYER_MARKER, MONSTER_MARKER] as const;
/** Runde Figuren stehen mittig auf ihrem Punkt und können eine Größe haben. */
export const isTokenMarker = (type: string): boolean => type === PLAYER_MARKER || type === MONSTER_MARKER;
/** Größe einer Figur (Körpergröße) als Vielfaches der Stempelgröße der Karte. */
export const TOKEN_SIZE_SCALE: Record<BodySize, number> = { tiny: 0.5, small: 0.8, medium: 1, large: 2, huge: 3, gargantuan: 4 };
export const tokenScale = (size: BodySize | null | undefined): number => (size ? TOKEN_SIZE_SCALE[size] : 1);
export type MapMarkerType = (typeof MAP_MARKER_TYPES)[number];

/** Stempelgröße einer Karte: Anteil der Kartenbreite (2 bis 200 Stempel nebeneinander). */
export const MAP_STAMP_SIZE_MIN = 0.005;
export const MAP_STAMP_SIZE_MAX = 0.5;
export const DEFAULT_MAP_STAMP_SIZE = 0.05;

/**
 * Kriegsnebel: Pinsel-Arten des DM, Pinselbreite als Anteil der Kartenbreite. Jede Stelle hat genau einen Zustand:
 * - `cover` = Nebel (Standard; mit automatischer Sicht decken die Figuren ihn auf),
 * - `explore` = erkundet (Karte zu sehen, Markierungen des DM und fremde Figuren nicht),
 * - `reveal` = sichtbar (alles zu sehen, auch ohne Sicht einer Figur),
 * - `lock` = gesperrt (bleibt Nebel, auch wenn eine Figur hinsieht).
 */
/** Pinsel des Nebels; `dark`/`bright` malen nur die Ebene „dunkel“ (Licht), die übrigen Ebenen bleiben. */
export const MAP_FOG_MODES = ['cover', 'reveal', 'explore', 'lock', 'dark', 'bright'] as const;
export type MapFogMode = (typeof MAP_FOG_MODES)[number];
export const MAP_FOG_BRUSH_MIN = 0.005;
export const MAP_FOG_BRUSH_MAX = 0.4;

/** Zugrichtung des Nebels in Grad: 0 = nach rechts, 90 = nach unten. */
export const FOG_DIRECTIONS = [0, 45, 90, 135, 180, 225, 270, 315] as const;
/** Aussehen des Nebels für Spieler (HSL ohne Deckkraft: Verdecktes bleibt dicht). `softness` = Breite der weichen Kante (0,2–1). */
export interface FogStyle { hue: number; saturation: number; lightness: number; direction: (typeof FOG_DIRECTIONS)[number]; softness: number }
export const DEFAULT_FOG_STYLE: FogStyle = { hue: 220, saturation: 4, lightness: 44, direction: 0, softness: 1 };

/** Stempel, die Spieler ohne weitere Einstellung setzen dürfen. */
export const DEFAULT_PLAYER_STAMPS: MapStamp[] = ['flag', 'question'];

export const MAP_MARKER_VISIBILITY = ['all', 'dm'] as const;
export type MapMarkerVisibility = (typeof MAP_MARKER_VISIBILITY)[number];

/** Verweis einer Markierung: Kampagnen-Inhalte (wie im Protokoll) und zusätzlich Questbretter. */
export const MAP_REF_TYPES = ['recipe', 'monster', 'note', 'quest', 'user', 'questboard', 'creature'] as const;
export type MapRefType = (typeof MAP_REF_TYPES)[number];

/** Höchstzahl verknüpfter Questbretter je Karte. */
export const MAX_QUESTBOARDS_PER_MAP = 50;
export const MAX_MARKERS_PER_MAP = 300;
export const MAP_MARKER_LABEL_MAX = 60;

/** Farben zur Auswahl (frei wählbar ist jede #RRGGBB-Farbe). */
export const MAP_MARKER_COLORS = ['#8a1c2b', '#2f6fb8', '#3f7d3a', '#c88a1c', '#5b3a8c', '#2b1d12'] as const;
export const DEFAULT_MARKER_COLOR = '#8a1c2b';

/** Strichstärke: Anteil an der Kartenbreite, stufenlos (wächst beim Zoomen mit, wie auf Papier). */
export const MAP_STROKE_WIDTH_MIN = 0.001;
export const MAP_STROKE_WIDTH_MAX = 0.04;
export const DEFAULT_STROKE_WIDTH = 0.005;
/** Frühere feste Stärken; stehen noch in älteren Zeichnungen. */
export const MAP_STROKE_WIDTHS = { thin: 0.0025, medium: 0.005, thick: 0.01 } as const;
/** Gespeicherte oder gesendete Stärke (Zahl, Zahl als Text oder frühere Stufe) als Anteil der Kartenbreite. */
export function strokeWidthOf(value: unknown): number {
    const known = typeof value === 'string' ? (MAP_STROKE_WIDTHS as Record<string, number>)[value] : undefined;
    const width = known ?? Number(value);
    return Number.isFinite(width) && width > 0 ? Math.min(MAP_STROKE_WIDTH_MAX, Math.max(MAP_STROKE_WIDTH_MIN, width)) : DEFAULT_STROKE_WIDTH;
}
/** Stiftfarben zur Auswahl (frei wählbar ist jede #RRGGBB-Farbe). */
export const MAP_STROKE_COLORS = ['#8a1c2b', '#2f6fb8', '#3f7d3a', '#c88a1c', '#5b3a8c', '#2b1d12', '#f4e8cb'] as const;
export const DEFAULT_STROKE_COLOR = '#8a1c2b';
export const MAX_STROKES_PER_MAP = 2000;
/** Höchstzahl Punkte je Strich (x und y zählen zusammen als ein Punkt). */
export const MAX_STROKE_POINTS = 1500;
/** Höchstzahl Striche, die mit einem Radiervorgang entfernt werden. */
export const MAX_ERASE_STROKES = 200;

/**
 * Flächen zum Einzeichnen (Wirkungsbereiche): gefüllt und gestrichelt umrandet, `points` = [Start x, y, Ende x, y].
 * - `circle`: Mittelpunkt → Rand (Radius),
 * - `cone`: Kreisausschnitt ab dem Start, Breite am Ende = Länge (Öffnungswinkel `MAP_CONE_DEG`),
 * - `triangle`: Spitze am Start, gerade Grundseite am Ende mit Breite = Länge,
 * - `line`: Streifen vom Start zum Ende mit der Breite `breadth` (Anteil der Kartenbreite).
 */
export const MAP_SHAPES = ['cone', 'circle', 'triangle', 'line'] as const;
export type MapShape = (typeof MAP_SHAPES)[number];
/** Öffnungswinkel des Kegels: Breite am Ende = Länge (2 · atan(1/2)). */
export const MAP_CONE_DEG = 2 * Math.atan(0.5) * 180 / Math.PI;
export const MAP_SHAPE_BREADTH_MIN = 0.001;
export const MAP_SHAPE_BREADTH_MAX = 0.5;
export const DEFAULT_SHAPE_BREADTH = 0.01;

export interface MapSettings {
    /** Stempel, die Spieler setzen dürfen (leer = Spieler dürfen keine Markierungen setzen). */
    playerStamps: MapStamp[];
}

const isStamp = (value: unknown): value is MapStamp => (MAP_STAMPS as readonly unknown[]).includes(value);

/** Gespeicherte Karten-Einstellungen bereinigen (JSON aus der DB, fehlend = Standard). */
export function normalizeMapSettings(raw: unknown): MapSettings {
    const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof MapSettings, unknown>>;
    return {
        playerStamps: Array.isArray(value.playerStamps) ? [...new Set(value.playerStamps.filter(isStamp))] : [...DEFAULT_PLAYER_STAMPS],
    };
}

/** Darf der Betrachter diesen Stempel setzen? DM immer, Spieler nur erlaubte (nie Spielerfiguren). */
export const canPlaceStamp = (settings: MapSettings, stamp: MapMarkerType, isDm: boolean) => isDm || (isStamp(stamp) && settings.playerStamps.includes(stamp));

/** Karte für Spieler geschlossen: verborgen (steht auch nicht in ihrer Liste) oder gesperrt (steht mit Schloss in der Liste, Inhalt bleibt zu). */
export const isMapClosed = (map: { hidden: boolean | number; locked?: boolean | number | null }) => !!Number(map.hidden) || !!Number(map.locked ?? 0);

// ----------------------------------------------------------------------------- Karteneditor (Maßstab, Raster, Wände)

/**
 * Szene einer Karte (Karteneditor, nur der DM bearbeitet sie):
 * - `scale`: Maßstab = Breite der ganzen Karte in Längeneinheiten (`widthUnits`, z. B. 45 m). `aspect` = Breite/Höhe des Bilds,
 *   damit Strecken in beiden Richtungen richtig gemessen werden.
 * - `grid`: optionales Raster (Feldgröße in Einheiten, Versatz als Anteil eines Felds), braucht einen Maßstab. Spieler sehen es.
 * - `walls`: Wände als Strecken (Punkte relativ zur Karte 0–1), optional gebogen (`c` = Kontrollpunkt einer quadratischen Kurve).
 *   Spieler bekommen die Wände nicht (sie sind im Bild zu sehen); später Grundlage für Sicht und Bewegung.
 */
export const MAP_UNITS = ['m', 'ft'] as const;
export type MapUnit = (typeof MAP_UNITS)[number];

/** `wall` = durchgehend, `low` = Halbwand/Zaun/Geländer (Höhe zählt), `door` = Tür, `window` = Fenster (Brüstung bis Sturz offen). */
export const MAP_WALL_KINDS = ['wall', 'low', 'door', 'window'] as const;
export type MapWallKind = (typeof MAP_WALL_KINDS)[number];
export const MAP_DOOR_STATES = ['closed', 'open', 'locked'] as const;
/** Höchstens so viele Markierungen auf einmal auswählen und gemeinsam ziehen. */
export const MAX_SELECTED_MARKERS = 50;
/** Reichweite, in der eine Spielerfigur eine Tür öffnen/schließen kann (Meter); ohne Maßstab `DOOR_REACH_FALLBACK` (Anteil der Kartenbreite). */
export const DOOR_REACH_M = 3;
export const DOOR_REACH_FALLBACK = 0.06;

/**
 * Sicht beim Ziehen einer Spielerfigur: der Server rechnet höchstens alle `SIGHT_DRAG_INTERVAL_MS` neu, und nur solange die Figur
 * nicht schneller als `SIGHT_DRAG_MAX_SPEED_M` (Meter je Sekunde; ohne Maßstab `SIGHT_DRAG_MAX_SPEED_FALLBACK` Kartenbreiten je Sekunde)
 * gezogen wird. Schneller: die Figur bewegt sich, die Sicht bleibt stehen (kein Aufdecken im Vorbeiwischen). Loslassen rechnet immer.
 */
export const SIGHT_DRAG_INTERVAL_MS = 80;
export const SIGHT_DRAG_MAX_SPEED_M = 12;
export const SIGHT_DRAG_MAX_SPEED_FALLBACK = 0.2;

/** Abstand eines Punkts zur Strecke a–b in „Breiten-Einheiten“ (y durch das Seitenverhältnis geteilt). */
export function segmentDistance(p: MapPoint, a: MapPoint, b: MapPoint, aspect: number): number {
    const [px, py, ax, ay, bx, by] = [p[0], p[1] / aspect, a[0], a[1] / aspect, b[0], b[1] / aspect];
    const dx = bx - ax, dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
/**
 * Prüfpunkte einer Tür: Mitte und Viertel, jeweils auch etwas links und rechts davon.
 * Eine geschlossene Tür begrenzt die Sichtfläche – ihre Linie liegt genau auf dem Rand und zählte sonst als Nebel.
 */
export function doorSamples(door: { a: MapPoint; b: MapPoint; c?: MapPoint | null }, aspect: number): [number, number][] {
    const { a, b } = door;
    const at = (t: number): [number, number] => {
        if (!door.c) return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        const u = 1 - t, c = door.c;
        return [u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]];
    };
    // Senkrechte zur Tür in Breiten-Einheiten (y durch aspect), Abstand 1 % der Kartenbreite
    const dx = b[0] - a[0], dy = (b[1] - a[1]) / aspect;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len * 0.01, ny = dx / len * 0.01 * aspect;
    const points: [number, number][] = [];
    for (const t of [0.5, 0.25, 0.75]) {
        const [x, y] = at(t);
        points.push([x, y], [x + nx, y + ny], [x - nx, y - ny]);
    }
    return points;
}
export type MapDoorState = (typeof MAP_DOOR_STATES)[number];

/** Standardhöhen in Metern (umgerechnet, wenn die Karte in Fuß misst). */
export const DEFAULT_WALL_HEIGHTS_M: Record<MapWallKind, number> = { wall: 3, low: 1, door: 2.2, window: 2.2 };
export const DEFAULT_WINDOW_SILL_M = 1;
export const FEET_PER_METER = 3.28084;
export const MAX_MAP_WALLS = 4000;

export type MapPoint = [number, number];
export interface MapWall {
    id: string;
    kind: MapWallKind;
    a: MapPoint;
    b: MapPoint;
    /** Kontrollpunkt einer Kurve (quadratische Bézierkurve), fehlt = gerade. */
    c?: MapPoint;
    /** Höhe in den Einheiten der Karte; fehlt = Wände und Türen bis zur Decke, sonst Standard der Art. */
    height?: number;
    /** Fenster: Höhe der Brüstung (Unterkante der Öffnung). */
    sill?: number;
    /** Türen: Zustand und Geheimtür (wirkt für Spieler wie eine Wand, bis der DM sie aufdeckt). */
    door?: { state: MapDoorState; secret: boolean };
    /** Fenster und Halbwände: wer dort spähen darf (fehlt = jeder in Reichweite). */
    peek?: MapPeekMode;
}
export interface MapScale { unit: MapUnit; widthUnits: number; aspect: number }
export interface MapGrid { show: boolean; size: number; offsetX: number; offsetY: number; color: string; opacity: number }
export interface MapScene { scale: MapScale | null; grid: MapGrid | null; walls: MapWall[];
    /** Lichtquellen (setzt der DM auf der Karte, nicht im Karteneditor). */
    lights?: MapLight[];
}

export const DEFAULT_GRID_COLOR = '#000000';
export const EMPTY_MAP_SCENE: MapScene = { scale: null, grid: null, walls: [] };

/** Standardhöhe einer Wandart in den Einheiten der Karte. */
export const defaultWallHeight = (kind: MapWallKind, unit: MapUnit) =>
    Math.round(DEFAULT_WALL_HEIGHTS_M[kind] * (unit === 'ft' ? FEET_PER_METER : 1) * 10) / 10;

/** Länge einer Strecke (Punkte 0–1) in Einheiten der Karte; ohne Maßstab null. */
export function mapDistance(scale: MapScale | null, a: MapPoint, b: MapPoint): number | null {
    if (!scale) return null;
    const dx = b[0] - a[0];
    const dy = (b[1] - a[1]) / scale.aspect;
    return Math.hypot(dx, dy) * scale.widthUnits;
}

/** Rasterfeld als Anteil der Kartenbreite bzw. -höhe; ohne Maßstab/Raster null. */
export function gridCell(scene: Pick<MapScene, 'scale' | 'grid'>): { w: number; h: number } | null {
    if (!scene.scale || !scene.grid || scene.grid.size <= 0) return null;
    const w = scene.grid.size / scene.scale.widthUnits;
    return { w, h: w * scene.scale.aspect };
}

// ----------------------------------------------------------------------------- Automatische Sicht

/**
 * Automatische Sicht je Karte (nur mit Kriegsnebel): Spielerfiguren decken auf, was sie sehen – nach vorn ein Kegel
 * (`VISION_CONE_DEG`) bis zur Sichtweite, rundum ein Kreis mit einem Drittel davon (`VISION_NEAR_FACTOR`). Wände, geschlossene
 * Türen und Geheimtüren halten die Sicht auf; Höhen, Licht und Spähen siehe `mapSight.ts`.
 * - Sichtbar = was die Figuren gerade sehen (alle zusammen); `separated` = Spieler, die der DM abgetrennt hat: sie sehen nur ihre
 *   eigene Sicht, die anderen nicht ihre.
 * - Erkundet = alles, was je gesehen wurde, für alle gemeinsam (auch für Abgetrennte).
 * - Die Sichtweite kommt aus der Spielvorlage (`body.sight`), sonst `DEFAULT_SIGHT`.
 */
export interface MapVision { enabled: boolean; separated: string[] }
export const DEFAULT_MAP_VISION: MapVision = { enabled: false, separated: [] };
export const VISION_CONE_DEG = 120;
export const VISION_NEAR_FACTOR = 1 / 3;
export const DEFAULT_SIGHT = { distance: 18, unit: 'm' as MapUnit };
/** Ohne Maßstab: Sichtweite als Anteil der Kartenbreite. */
export const VISION_FALLBACK_RANGE = 0.2;
/** Blickrichtung ohne gespeicherten Wert (Grad, 0 = rechts, 90 = unten): nach oben. */
export const DEFAULT_FACING = -90;

/** Gespeicherte Sicht-Einstellungen bereinigen. */
export function normalizeMapVision(raw: unknown): MapVision {
    const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof MapVision, unknown>>;
    return {
        enabled: value.enabled === true,
        separated: Array.isArray(value.separated) ? [...new Set(value.separated.filter((name): name is string => typeof name === 'string' && !!name))] : [],
    };
}

/** Sichtweite als Anteil der Kartenbreite. */
export function sightRange(scale: MapScale | null, distance: number, unit: MapUnit): number {
    if (!scale || !(distance > 0)) return VISION_FALLBACK_RANGE;
    const inMapUnits = unit === scale.unit ? distance : unit === 'm' ? distance * FEET_PER_METER : distance / FEET_PER_METER;
    return inMapUnits / scale.widthUnits;
}

/** Strecke in „Breiten-Einheiten“ (x wie gespeichert, y durch das Seitenverhältnis geteilt → Abstände stimmen in beide Richtungen). */
export interface SightSegment { ax: number; ay: number; bx: number; by: number }

/** Wand als gerade Strecken (Kurven in 8 Stücken). */
export function wallPieces(wall: Pick<MapWall, 'a' | 'b' | 'c'>, aspect: number): SightSegment[] {
    const ya = (y: number) => y / aspect;
    if (!wall.c) return [{ ax: wall.a[0], ay: ya(wall.a[1]), bx: wall.b[0], by: ya(wall.b[1]) }];
    const result: SightSegment[] = [];
    let px = wall.a[0];
    let py = wall.a[1];
    for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const u = 1 - t;
        const x = u * u * wall.a[0] + 2 * u * t * wall.c[0] + t * t * wall.b[0];
        const y = u * u * wall.a[1] + 2 * u * t * wall.c[1] + t * t * wall.b[1];
        result.push({ ax: px, ay: ya(py), bx: x, by: ya(y) });
        px = x;
        py = y;
    }
    return result;
}

const RAY_STEP = Math.PI / 90;
const EPS = 1e-4;

/**
 * Sichtfläche einer Figur als Vieleck (flach: x1, y1, x2, y2 … in Kartenkoordinaten 0–1).
 * `origin` in Kartenkoordinaten, `facing` in Grad, `range` als Anteil der Kartenbreite, `aspect` = Breite/Höhe des Bilds.
 * `nearFactor` = Anteil der Weite rundum außerhalb des Kegels (1 = Vollkreis).
 */
export function sightPolygon(origin: MapPoint, facing: number, range: number, segments: SightSegment[], aspect: number, nearFactor = VISION_NEAR_FACTOR): number[] {
    const ox = origin[0];
    const oy = origin[1] / aspect;
    const near = range * nearFactor;
    const dir = facing * Math.PI / 180;
    const half = VISION_CONE_DEG * Math.PI / 360;
    // Nur Wände in Reichweite
    const close = segments.filter(s =>
        Math.min(s.ax, s.bx) <= ox + range && Math.max(s.ax, s.bx) >= ox - range && Math.min(s.ay, s.by) <= oy + range && Math.max(s.ay, s.by) >= oy - range);
    const angles: number[] = [];
    for (let a = -Math.PI; a < Math.PI; a += RAY_STEP) angles.push(a);
    const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
    for (const edge of [dir - half, dir + half]) angles.push(wrap(edge - EPS), wrap(edge + EPS));
    for (const s of close) for (const [x, y] of [[s.ax, s.ay], [s.bx, s.by]]) {
        if (Math.hypot(x - ox, y - oy) > range) continue;
        const a = Math.atan2(y - oy, x - ox);
        angles.push(wrap(a - EPS), a, wrap(a + EPS));
    }
    angles.sort((a, b) => a - b);
    const points: number[] = [];
    for (const angle of angles) {
        const inCone = Math.abs(wrap(angle - dir)) <= half;
        let dist = inCone ? range : near;
        const dx = Math.cos(angle);
        const dy = Math.sin(angle);
        for (const s of close) {
            // Strahl o + t·d gegen Strecke a + u·(b − a)
            const ex = s.bx - s.ax;
            const ey = s.by - s.ay;
            const denom = dx * ey - dy * ex;
            if (Math.abs(denom) < 1e-12) continue;
            const qx = s.ax - ox;
            const qy = s.ay - oy;
            const t = (qx * ey - qy * ex) / denom;
            const u = (qx * dy - qy * dx) / denom;
            if (t > 0 && t < dist && u >= 0 && u <= 1) dist = t;
        }
        points.push(ox + dx * dist, (oy + dy * dist) * aspect);
    }
    return points;
}

/** Liegt ein Punkt (Kartenkoordinaten) in einem Vieleck (flach, Kartenkoordinaten)? */
export function pointInPolygon(x: number, y: number, polygon: number[]): boolean {
    let inside = false;
    for (let i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2) {
        const xi = polygon[i], yi = polygon[i + 1], xj = polygon[j], yj = polygon[j + 1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
}
