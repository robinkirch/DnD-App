import { MAP_CONE_DEG, MAX_STROKE_POINTS, mapDistance, type MapScale, type MapShape } from '@tavern/shared';

/**
 * Hilfsfunktionen für Zeichnungen auf Karten. Punkte sind flache Listen [x1, y1, x2, y2, …] relativ zur Karte (0–1);
 * gerechnet wird in Pixeln der Karte bei Zoom 1 (`w` × `h`), damit Abstände in x und y gleich zählen.
 */

/** `fog…`: Kriegsnebel-Pinsel (nur DM); `shape…`: Flächen (Wirkungsbereiche) einzeichnen. */
export type MapTool = 'move' | 'select' | 'pen' | 'eraser' | 'measure' | 'fogCover' | 'fogReveal' | 'fogExplore' | 'fogLock' | 'fogDark' | 'fogBright' | 'lightPlace' | 'shapeCone' | 'shapeCircle' | 'shapeTriangle' | 'shapeLine';
/** `breadth`: Breite des Streifens bei der Linie (Anteil der Kartenbreite). */
export interface PenSettings { color: string; /** Strichstärke als Anteil der Kartenbreite. */ width: number; breadth: number }

export const SHAPE_TOOLS = { shapeCone: 'cone', shapeCircle: 'circle', shapeTriangle: 'triangle', shapeLine: 'line' } as const satisfies Record<string, MapShape>;
export const shapeOfTool = (tool: MapTool): MapShape | null => (tool in SHAPE_TOOLS ? SHAPE_TOOLS[tool as keyof typeof SHAPE_TOOLS] : null);
export const FOG_TOOLS = { fogCover: 'cover', fogReveal: 'reveal', fogExplore: 'explore', fogLock: 'lock', fogDark: 'dark', fogBright: 'bright' } as const;
export const fogModeOfTool = (tool: MapTool) => (tool in FOG_TOOLS ? FOG_TOOLS[tool as keyof typeof FOG_TOOLS] : null);

/**
 * Umriss einer Fläche in Pixeln der Karte (geschlossen, flach [x1, y1, …]). `points` = [Start x, y, Ende x, y] (0–1),
 * `breadth` = Breite der Linie als Anteil der Kartenbreite.
 */
export function shapeOutline(shape: MapShape, points: number[], breadth: number | null, w: number, h: number): number[] {
    const ax = points[0] * w, ay = points[1] * h, bx = points[2] * w, by = points[3] * h;
    const length = Math.hypot(bx - ax, by - ay);
    const angle = Math.atan2(by - ay, bx - ax);
    const at = (r: number, a: number) => [ax + Math.cos(a) * r, ay + Math.sin(a) * r];
    if (shape === 'circle') return Array.from({ length: 48 }, (_, i) => at(length, (i / 48) * Math.PI * 2)).flat();
    if (shape === 'cone') {
        const half = MAP_CONE_DEG * Math.PI / 360;
        const arc = Array.from({ length: 17 }, (_, i) => at(length, angle - half + (i / 16) * half * 2)).flat();
        return [ax, ay, ...arc];
    }
    const nx = -Math.sin(angle), ny = Math.cos(angle);
    if (shape === 'triangle') return [ax, ay, bx + nx * length / 2, by + ny * length / 2, bx - nx * length / 2, by - ny * length / 2];
    const half = ((breadth ?? 0.01) * w) / 2;
    return [ax + nx * half, ay + ny * half, bx + nx * half, by + ny * half, bx - nx * half, by - ny * half, ax - nx * half, ay - ny * half];
}

/** SVG-Pfad einer Fläche (Kegel mit echtem Bogen). */
export function shapePath(shape: MapShape, points: number[], breadth: number | null, w: number, h: number): string {
    const ax = points[0] * w, ay = points[1] * h, bx = points[2] * w, by = points[3] * h;
    const length = Math.hypot(bx - ax, by - ay);
    if (shape === 'circle') return `M${ax - length} ${ay}a${length} ${length} 0 1 0 ${length * 2} 0a${length} ${length} 0 1 0 ${-length * 2} 0Z`;
    if (shape === 'cone') {
        const angle = Math.atan2(by - ay, bx - ax);
        const half = MAP_CONE_DEG * Math.PI / 360;
        const p1 = [ax + Math.cos(angle - half) * length, ay + Math.sin(angle - half) * length];
        const p2 = [ax + Math.cos(angle + half) * length, ay + Math.sin(angle + half) * length];
        return `M${ax} ${ay}L${p1[0]} ${p1[1]}A${length} ${length} 0 0 1 ${p2[0]} ${p2[1]}Z`;
    }
    const outline = shapeOutline(shape, points, breadth, w, h);
    let d = '';
    for (let i = 0; i < outline.length; i += 2) d += `${i === 0 ? 'M' : 'L'}${outline[i].toFixed(1)} ${outline[i + 1].toFixed(1)}`;
    return `${d}Z`;
}

/** Maße einer Fläche in Einheiten der Karte (ohne Maßstab null): Länge/Radius und Breite. */
export function shapeSize(shape: MapShape, points: number[], breadth: number | null, scale: MapScale | null): { length: number; width: number } | null {
    const length = mapDistance(scale, [points[0], points[1]], [points[2], points[3]]);
    if (length === null || !scale) return null;
    if (shape === 'circle') return { length, width: length * 2 };
    if (shape === 'line') return { length, width: (breadth ?? 0) * scale.widthUnits };
    return { length, width: length };
}

/** Strichstärke in Pixeln der Karte (bei Zoom 1). */
export const strokePx = (width: number, mapWidth: number) => width * mapWidth;

/** SVG-Pfad mit geglätteten Kurven (Mittelpunkte als Stützstellen). */
export function strokePath(points: number[], w: number, h: number): string {
    const n = points.length / 2;
    if (n === 0) return '';
    const px = (i: number) => points[i * 2] * w;
    const py = (i: number) => points[i * 2 + 1] * h;
    if (n === 1) return `M${px(0)} ${py(0)}l0.01 0`;
    let d = `M${px(0).toFixed(1)} ${py(0).toFixed(1)}`;
    for (let i = 1; i < n - 1; i++) {
        const mx = (px(i) + px(i + 1)) / 2;
        const my = (py(i) + py(i + 1)) / 2;
        d += `Q${px(i).toFixed(1)} ${py(i).toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    d += `L${px(n - 1).toFixed(1)} ${py(n - 1).toFixed(1)}`;
    return d;
}

/** Abstand Punkt–Strecke in Pixeln. */
function segmentDistance(x: number, y: number, ax: number, ay: number, bx: number, by: number): number {
    const dx = bx - ax;
    const dy = by - ay;
    const len = dx * dx + dy * dy;
    const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len));
    return Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
}

/**
 * Vereinfacht einen Strich (Ramer-Douglas-Peucker, Toleranz `epsilon` in Pixeln der Karte) und begrenzt die Punktzahl.
 * Ein einzelner Punkt wird zum winzigen Strich (erscheint als Punkt).
 */
export function simplifyStroke(points: number[], w: number, h: number, epsilon: number): number[] {
    const n = points.length / 2;
    if (n === 0) return [];
    if (n === 1) return [points[0], points[1], Math.min(1, points[0] + 0.0001), points[1]];
    const keep = new Uint8Array(n);
    keep[0] = 1;
    keep[n - 1] = 1;
    const stack: [number, number][] = [[0, n - 1]];
    while (stack.length > 0) {
        const [first, last] = stack.pop()!;
        let index = -1;
        let max = epsilon;
        for (let i = first + 1; i < last; i++) {
            const d = segmentDistance(points[i * 2] * w, points[i * 2 + 1] * h, points[first * 2] * w, points[first * 2 + 1] * h, points[last * 2] * w, points[last * 2 + 1] * h);
            if (d > max) { max = d; index = i; }
        }
        if (index >= 0) {
            keep[index] = 1;
            stack.push([first, index], [index, last]);
        }
    }
    let result: number[] = [];
    for (let i = 0; i < n; i++) if (keep[i]) result.push(points[i * 2], points[i * 2 + 1]);
    // Zu viele Punkte (sehr langer Strich): gleichmäßig ausdünnen, Endpunkt behalten
    if (result.length / 2 > MAX_STROKE_POINTS) {
        const count = result.length / 2;
        const step = count / MAX_STROKE_POINTS;
        const thinned: number[] = [];
        for (let i = 0; i < MAX_STROKE_POINTS - 1; i++) {
            const j = Math.floor(i * step);
            thinned.push(result[j * 2], result[j * 2 + 1]);
        }
        thinned.push(result[result.length - 2], result[result.length - 1]);
        result = thinned;
    }
    return result.map(v => Math.round(Math.min(1, Math.max(0, v)) * 10_000) / 10_000);
}

export interface StrokeBox { id: string; minX: number; minY: number; maxX: number; maxY: number; points: number[]; half: number }

/** Begrenzungsrahmen in Pixeln der Karte (für schnelle Treffer-Prüfung beim Radieren). */
export function strokeBox(id: string, points: number[], width: number, w: number, h: number): StrokeBox {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (let i = 0; i < points.length; i += 2) {
        const x = points[i] * w;
        const y = points[i + 1] * h;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
    }
    return { id, minX, minY, maxX, maxY, points, half: strokePx(width, w) / 2 };
}

/** Striche, die der Radierer (Kreis mit `radius` Pixeln um x/y, Pixel der Karte) berührt. */
export function strokesHit(boxes: StrokeBox[], x: number, y: number, radius: number, w: number, h: number): string[] {
    const hits: string[] = [];
    for (const box of boxes) {
        const reach = radius + box.half;
        if (x < box.minX - reach || x > box.maxX + reach || y < box.minY - reach || y > box.maxY + reach) continue;
        const p = box.points;
        if (p.length === 2 ? Math.hypot(x - p[0] * w, y - p[1] * h) <= reach : false) { hits.push(box.id); continue; }
        for (let i = 0; i + 3 < p.length; i += 2) {
            if (segmentDistance(x, y, p[i] * w, p[i + 1] * h, p[i + 2] * w, p[i + 3] * h) <= reach) { hits.push(box.id); break; }
        }
    }
    return hits;
}
