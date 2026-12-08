import { MAP_STROKE_WIDTHS, MAX_STROKE_POINTS, type MapStrokeWidth } from '@tavern/shared';

/**
 * Hilfsfunktionen für Zeichnungen auf Karten. Punkte sind flache Listen [x1, y1, x2, y2, …] relativ zur Karte (0–1);
 * gerechnet wird in Pixeln der Karte bei Zoom 1 (`w` × `h`), damit Abstände in x und y gleich zählen.
 */

/** `fogCover`/`fogReveal`: Kriegsnebel malen bzw. wegwischen (nur DM). */
export type MapTool = 'move' | 'pen' | 'eraser' | 'fogCover' | 'fogReveal';
export interface PenSettings { color: string; width: MapStrokeWidth }

/** Strichstärke in Pixeln der Karte (bei Zoom 1). */
export const strokePx = (width: string, mapWidth: number) =>
    (MAP_STROKE_WIDTHS[width as MapStrokeWidth] ?? MAP_STROKE_WIDTHS.medium) * mapWidth;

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
export function strokeBox(id: string, points: number[], width: string, w: number, h: number): StrokeBox {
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
