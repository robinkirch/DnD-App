import type { BodySize } from './templates/types';
import {
    DEFAULT_WALL_HEIGHTS_M, DEFAULT_WINDOW_SILL_M, DOOR_REACH_FALLBACK, DOOR_REACH_M, FEET_PER_METER, VISION_FALLBACK_RANGE,
    pointInPolygon, segmentDistance, sightPolygon, wallPieces,
    type MapPoint, type MapScale, type MapScene, type MapWall, type SightSegment,
} from './maps';

/**
 * Höhe, Licht und Spähen für die automatische Sicht (Grundlage: `sightPolygon` in `maps.ts`).
 * - Höhe: Wände und geschlossene Türen ohne eigene Höhe reichen bis zur Decke und begrenzen die Sichtfläche. Halbwände, Fenster und alles
 *   mit eingetragener Höhe werfen einen Schatten: dahinter ist der Boden so weit nicht zu sehen, wie es Augenhöhe und Abstand ergeben.
 * - Licht: Der DM malt dunkle Bereiche (Ebene `dark` des Nebels, sonst ist alles hell) und setzt Lichtquellen mit einem hellen und
 *   einem dämmrigen Radius. Wände und geschlossene Türen werfen Schatten.
 * - Im Dunkeln sieht eine Figur bis zu ihrer Dunkelsicht (ohne Farben), dazu alles Beleuchtete in Sichtweite. `seesDark` (vom DM an
 *   der Figur, z. B. Fackel oder wahre Sicht): sieht im Dunkeln normal.
 * - Spähen: zusätzliche Sicht durch ein Fenster oder über eine Halbwand, direkt von dort aus.
 * Höhen hier immer in Metern, Strecken in Kartenbreiten.
 */

// ----------------------------------------------------------------------------- Größen

/** Körperhöhe je Größe (Meter). */
export const BODY_HEIGHTS_M: Record<BodySize, number> = { tiny: 0.5, small: 1, medium: 1.8, large: 3, huge: 5.5, gargantuan: 9 };
export const bodyHeight = (size: BodySize | null | undefined): number => BODY_HEIGHTS_M[size ?? 'medium'];
/** Fliegende Figuren schauen so viel höher (Meter). */
export const FLYING_HEIGHT_M = 3;
export const eyeHeight = (size: BodySize | null | undefined, flying = false): number => bodyHeight(size) * 0.9 + (flying ? FLYING_HEIGHT_M : 0);

/** Ohne Maßstab angenommene Breite der Karte: passt zur Sichtweite ohne Maßstab (18 m = `VISION_FALLBACK_RANGE`). */
export const FALLBACK_MAP_WIDTH_M = 18 / VISION_FALLBACK_RANGE;
/** Meter als Anteil der Kartenbreite. */
export const metersToWidth = (scale: MapScale | null, meters: number): number =>
    scale ? (scale.unit === 'ft' ? meters * FEET_PER_METER : meters) / scale.widthUnits : meters / FALLBACK_MAP_WIDTH_M;
/** Länge in Einheiten der Karte (ohne Maßstab Meter) als Meter. */
const toMeters = (scale: MapScale | null, value: number) => (scale?.unit === 'ft' ? value / FEET_PER_METER : value);

// ----------------------------------------------------------------------------- Licht

/** Lichtquelle, vom DM auf die Karte gesetzt. Radien in Einheiten der Karte (ohne Maßstab Meter): hell bis `bright`, dämmrig bis `dim`. */
export interface MapLight { id: string; x: number; y: number; bright: number; dim: number; on: boolean }
export const MAX_MAP_LIGHTS = 200;
/** Neue Lichtquelle (Meter; der DM stellt die Radien danach ein). */
export const DEFAULT_LIGHT_M = { bright: 6, dim: 12 };
/** Radien einer neuen Lichtquelle in den Einheiten der Karte (Fuß auf 5 gerundet). */
export const defaultLightRadii = (unit: 'm' | 'ft') => (unit === 'ft'
    ? { bright: Math.round(DEFAULT_LIGHT_M.bright * FEET_PER_METER / 5) * 5, dim: Math.round(DEFAULT_LIGHT_M.dim * FEET_PER_METER / 5) * 5 }
    : { ...DEFAULT_LIGHT_M });
/** Dunkelsicht, solange Vorlage und DM nichts festlegen. */
export const DEFAULT_DARKVISION = { distance: 0, unit: 'm' as const };

// ----------------------------------------------------------------------------- Wände mit Höhe

/** Hindernis mit begrenzter Höhe: Blicke kommen nur zwischen `low` und `high` (Meter) durch. */
export interface SightObstacle extends SightSegment { wallId: string; low: number; high: number }

/** Öffnung einer Wand in Metern; null = undurchsichtig bis zur Decke, 'open' = kein Hindernis. */
export function wallOpening(wall: MapWall, scale: MapScale | null): { low: number; high: number } | 'open' | null {
    if (wall.kind === 'door' && wall.door?.state === 'open') return 'open';
    const height = wall.height === undefined ? null : toMeters(scale, wall.height);
    if (wall.kind === 'window') {
        const low = wall.sill === undefined ? DEFAULT_WINDOW_SILL_M : toMeters(scale, wall.sill);
        return { low, high: Math.max(low, height ?? DEFAULT_WALL_HEIGHTS_M.window) };
    }
    if (height === null) return wall.kind === 'low' ? { low: DEFAULT_WALL_HEIGHTS_M.low, high: Infinity } : null;
    return height <= 0 ? 'open' : { low: height, high: Infinity };
}

/** Wände einer Szene für Sicht und Licht: `solid` hält Blick und Licht auf, `obstacles` nur den Blick, je nach Höhe. */
export interface SightScene { scale: MapScale | null; aspect: number; solid: SightSegment[]; obstacles: SightObstacle[] }

/** Wände einer Szene für die Sicht aufbereitet. */
export function sightScene(scene: Pick<MapScene, 'scale' | 'walls'>, aspect: number): SightScene {
    const result: SightScene = { scale: scene.scale, aspect, solid: [], obstacles: [] };
    for (const wall of scene.walls) {
        const opening = wallOpening(wall, scene.scale);
        if (opening === 'open') continue;
        const pieces = wallPieces(wall, aspect);
        if (!opening) { result.solid.push(...pieces); continue; }
        for (const piece of pieces) result.obstacles.push({ ...piece, wallId: wall.id, ...opening });
    }
    return result;
}

// ----------------------------------------------------------------------------- Sichtflächen

/**
 * Was von einem Auge aus zu sehen ist: das Vieleck ohne die Schatten (`holes`, Boden hinter niedrigen Wänden). Vielecke flach in
 * Kartenkoordinaten (0–1, Schatten auch darüber hinaus).
 */
export interface SightArea { polygon: number[]; holes: number[][]; eye: { x: number; y: number; height: number }; obstacles: SightObstacle[] }
/** Sicht einer Figur: bis zur Sichtweite, die Dunkelsicht (null = keine oder nicht nötig) und ob sie im Dunkeln normal sieht. */
export interface TokenView { sight: SightArea; darkvision: SightArea | null; seesDark: boolean }
/** Licht einer Lichtquelle: Fläche bis zum Rand des Dämmerlichts (Wände werfen Schatten), Mitte (0–1) und Radien in Kartenbreiten. */
export interface LitArea { polygon: number[]; x: number; y: number; bright: number; dim: number }

const roundAll = (points: number[]) => points.map(n => Math.round(n * 10_000) / 10_000);

/** Radien einer Lichtquelle in Kartenbreiten. */
export const lightRadii = (light: Pick<MapLight, 'bright' | 'dim'>, scale: MapScale | null) =>
    ({ bright: metersToWidth(scale, toMeters(scale, light.bright)), dim: metersToWidth(scale, toMeters(scale, light.dim)) });

/** Beleuchtete Flächen der eingeschalteten Lichtquellen. */
export function litAreas(lights: MapLight[], scene: SightScene): LitArea[] {
    const result: LitArea[] = [];
    for (const light of lights) {
        if (!light.on) continue;
        const { bright, dim } = lightRadii(light, scene.scale);
        const reach = Math.max(bright, dim);
        if (reach <= 0) continue;
        result.push({ polygon: roundAll(sightPolygon([light.x, light.y], 0, reach, scene.solid, scene.aspect, 1)), x: light.x, y: light.y, bright, dim: reach });
    }
    return result;
}

/** Stärke einer Lichtquelle im Abstand `distance` (Kartenbreiten): 1 im hellen Licht, im Dämmerlicht nach außen bis 0. */
export const lightFalloff = (area: Pick<LitArea, 'bright' | 'dim'>, distance: number): number =>
    distance <= area.bright ? 1 : distance >= area.dim ? 0 : (area.dim - distance) / (area.dim - area.bright);

/** Wie hell ist es an dieser Stelle durch Lichtquellen (0 = gar nicht, 1 = hell)? */
export function lightLevel(lit: LitArea[], x: number, y: number, aspect: number): number {
    let best = 0;
    for (const area of lit) {
        const distance = Math.hypot(x - area.x, (y - area.y) / aspect);
        if (distance >= area.dim) continue;
        const level = lightFalloff(area, distance);
        if (level > best && pointInPolygon(x, y, area.polygon)) best = level;
        if (best >= 1) break;
    }
    return best;
}

/** Schatten hinter Hindernissen in Reichweite: Bodenstellen, die von `eye` aus verdeckt sind. */
function shadows(eye: { x: number; y: number; height: number }, range: number, obstacles: SightObstacle[], aspect: number): number[][] {
    const ox = eye.x;
    const oy = eye.y / aspect;
    const holes: number[][] = [];
    for (const o of obstacles) {
        const ax = o.ax - ox, ay = o.ay - oy, bx = o.bx - ox, by = o.by - oy;
        const dx = bx - ax, dy = by - ay;
        const length = Math.hypot(dx, dy);
        if (length === 0) continue;
        const toLine = Math.abs(ax * by - ay * bx) / length;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (length * length)));
        // Außer Reichweite, oder die Figur steht auf der Wand
        if (Math.hypot(ax + t * dx, ay + t * dy) > range || toLine < 1e-6) continue;
        const far = Math.min(1000, Math.max(1, range / toLine));
        /** Streifen zwischen dem `from`- und dem `to`-fachen Abstand der Wand zum Auge. */
        const band = (from: number, to: number) => {
            if (to <= from) return;
            const at = (x: number, y: number, k: number) => [ox + x * k, (oy + y * k) * aspect];
            holes.push(roundAll([...at(ax, ay, from), ...at(bx, by, from), ...at(bx, by, to), ...at(ax, ay, to)]));
        };
        if (o.low > 0) band(1, eye.height > o.low ? Math.min(far, eye.height / (eye.height - o.low)) : far);
        if (eye.height > o.high) band(Math.max(1, eye.height / (eye.height - o.high)), far);
    }
    return holes;
}

export interface SightInput {
    x: number; y: number;
    /** Blickrichtung in Grad. */
    facing: number;
    /** Sichtweite und Dunkelsicht in Kartenbreiten. */
    range: number; darkvision: number;
    /** Sieht im Dunkeln normal (Schalter des DM an der Figur). */
    seesDark: boolean;
    /** Augenhöhe in Metern. */
    eye: number;
    /** Wand, über die oder durch die gerade gespäht wird: kein Hindernis. */
    through?: string;
}

/** Sicht einer Figur. Die Dunkelsicht reicht nie weiter als die Sichtweite. */
export function tokenView(input: SightInput, scene: SightScene): TokenView {
    const eye = { x: input.x, y: input.y, height: input.eye };
    const obstacles = input.through ? scene.obstacles.filter(o => o.wallId !== input.through) : scene.obstacles;
    const area = (range: number): SightArea => ({
        polygon: roundAll(sightPolygon([input.x, input.y], input.facing, range, scene.solid, scene.aspect)),
        holes: shadows(eye, range, obstacles, scene.aspect), eye, obstacles,
    });
    const sight = area(input.range);
    const darkvision = input.seesDark || input.darkvision <= 0 ? null : input.darkvision >= input.range ? sight : area(input.darkvision);
    return { sight, darkvision, seesDark: input.seesDark };
}

/** Verdeckt ein Hindernis den Blick auf etwas, das an dieser Stelle `height` Meter hoch ist? */
function hidden(area: SightArea, x: number, y: number, height: number, aspect: number): boolean {
    const ex = area.eye.x, ey = area.eye.y / aspect;
    const dx = x - ex, dy = y / aspect - ey;
    return area.obstacles.some(o => {
        const sx = o.bx - o.ax, sy = o.by - o.ay;
        const denom = dx * sy - dy * sx;
        if (Math.abs(denom) < 1e-12) return false;
        const qx = o.ax - ex, qy = o.ay - ey;
        const t = (qx * sy - qy * sx) / denom;
        const u = (qx * dy - qy * dx) / denom;
        if (t <= 0 || t >= 1 || u < 0 || u > 1) return false;
        const z = area.eye.height + (height - area.eye.height) * t;
        return z < o.low || z > o.high;
    });
}

/** Liegt die Stelle in der Fläche (und nicht im Schatten)? `height` = Höhe dessen, was dort steht (Meter, 0 = Boden). */
export function inSightArea(area: SightArea, x: number, y: number, height: number, aspect: number): boolean {
    if (!pointInPolygon(x, y, area.polygon)) return false;
    return !(height > 0 ? hidden(area, x, y, height, aspect) : area.holes.some(hole => pointInPolygon(x, y, hole)));
}

/** Sieht die Figur diese Stelle? `dark` = die Stelle liegt in einem dunklen Bereich. */
export function viewSees(view: TokenView, lit: LitArea[], x: number, y: number, height: number, dark: boolean, aspect: number): boolean {
    if (!inSightArea(view.sight, x, y, height, aspect)) return false;
    if (!dark || view.seesDark) return true;
    if (view.darkvision && inSightArea(view.darkvision, x, y, height, aspect)) return true;
    return lightLevel(lit, x, y, aspect) > 0;
}

// ----------------------------------------------------------------------------- Spähen

/** Wer darf durch dieses Fenster bzw. über diese Halbwand spähen? Fehlt = alle in Reichweite. */
export const MAP_PEEK_MODES = ['players', 'dm', 'off'] as const;
export type MapPeekMode = (typeof MAP_PEEK_MODES)[number];
export const canBePeeked = (wall: Pick<MapWall, 'kind'>): boolean => wall.kind === 'window' || wall.kind === 'low';
/** Höchstens so viele Stellen zum Spähen je Figur anbieten (die nächsten). */
const MAX_PEEK_SPOTS = 6;
/** So weit neben der Wand liegt das Auge beim Spähen, und so nah dürfen sich zwei Stellen kommen (Meter). */
const PEEK_OFFSET_M = 0.15;
const PEEK_SPACING_M = 0.75;

export interface PeekSpot { wallId: string; x: number; y: number; distance: number }

/** Schneidet die Strecke p–q (y schon durch das Seitenverhältnis geteilt) eine dieser Wände? */
const crosses = (px: number, py: number, qx: number, qy: number, segments: SightSegment[]) => segments.some(s => {
    const dx = qx - px, dy = qy - py, ex = s.bx - s.ax, ey = s.by - s.ay;
    const denom = dx * ey - dy * ex;
    if (Math.abs(denom) < 1e-12) return false;
    const t = ((s.ax - px) * ey - (s.ay - py) * ex) / denom;
    const u = ((s.ax - px) * dy - (s.ay - py) * dx) / denom;
    return t > 1e-6 && t < 0.999 && u >= 0 && u <= 1;
});

/** Nächster Punkt einer Wand zu einer Stelle und die Richtung des Wandstücks. */
function nearestOn(wall: MapWall, at: MapPoint, aspect: number) {
    const px = at[0], py = at[1] / aspect;
    let best = { x: 0, y: 0, dx: 1, dy: 0, distance: Infinity };
    for (const s of wallPieces(wall, aspect)) {
        const dx = s.bx - s.ax, dy = s.by - s.ay;
        const len = dx * dx + dy * dy;
        if (len === 0) continue;
        // Nicht ganz am Ende: dort stößt meist die nächste Wand an
        const t = Math.max(0.05, Math.min(0.95, ((px - s.ax) * dx + (py - s.ay) * dy) / len));
        const x = s.ax + t * dx, y = s.ay + t * dy;
        const distance = Math.hypot(px - x, py - y);
        if (distance < best.distance) best = { x, y, dx: dx / Math.sqrt(len), dy: dy / Math.sqrt(len), distance };
    }
    return best;
}

/** Reichweite zum Spähen in Kartenbreiten (wie bei Türen), dazu die halbe Figur. */
export const peekReach = (scale: MapScale | null, tokenRadius = 0): number => (scale ? metersToWidth(scale, DOOR_REACH_M) : DOOR_REACH_FALLBACK) + tokenRadius;

/** Wo kann eine Figur gerade spähen? Nächste zuerst; keine Stelle hinter einer undurchsichtigen Wand. */
export function peekSpots(walls: MapWall[], at: MapPoint, reach: number, isDm: boolean, scene: SightScene): PeekSpot[] {
    const spots: PeekSpot[] = [];
    for (const wall of walls) {
        if (!canBePeeked(wall) || wall.peek === 'off' || (wall.peek === 'dm' && !isDm)) continue;
        // Schneller Ausschluss: gerade Wände weit weg
        if (!wall.c && segmentDistance(at, wall.a, wall.b, scene.aspect) > reach) continue;
        const near = nearestOn(wall, at, scene.aspect);
        if (near.distance > reach || crosses(at[0], at[1] / scene.aspect, near.x, near.y, scene.solid)) continue;
        spots.push({ wallId: wall.id, x: near.x, y: near.y * scene.aspect, distance: near.distance });
    }
    const spacing = metersToWidth(scene.scale, PEEK_SPACING_M);
    const result: PeekSpot[] = [];
    for (const spot of spots.sort((a, b) => a.distance - b.distance)) {
        if (result.length >= MAX_PEEK_SPOTS) break;
        if (!result.some(other => Math.hypot(other.x - spot.x, (other.y - spot.y) / scene.aspect) < spacing)) result.push(spot);
    }
    return result;
}

/**
 * Auge einer spähenden Figur: knapp hinter der Wand, hoch genug zum Darüberschauen. Blick geradeaus hindurch; mit der Blickrichtung
 * der Figur lässt er sich bis zu 45° nach beiden Seiten drehen.
 */
export function peekEye(wall: MapWall, at: MapPoint, facing: number, eye: number, scene: SightScene): Pick<SightInput, 'x' | 'y' | 'facing' | 'eye' | 'through'> {
    const near = nearestOn(wall, at, scene.aspect);
    let nx = -near.dy, ny = near.dx;
    if ((near.x - at[0]) * nx + (near.y - at[1] / scene.aspect) * ny < 0) { nx = -nx; ny = -ny; }
    const offset = metersToWidth(scene.scale, PEEK_OFFSET_M);
    const straight = Math.atan2(ny, nx) * 180 / Math.PI;
    const turn = ((facing - straight) % 360 + 540) % 360 - 180;
    const opening = wallOpening(wall, scene.scale);
    const low = opening && opening !== 'open' ? opening.low : 0;
    return {
        x: near.x + nx * offset, y: (near.y + ny * offset) * scene.aspect, through: wall.id,
        facing: straight + (Math.abs(turn) > 90 ? 0 : Math.max(-45, Math.min(45, turn))), eye: Math.max(eye, low + 0.3),
    };
}
