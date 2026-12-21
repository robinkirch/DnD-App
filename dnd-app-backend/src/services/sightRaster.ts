import { lightFalloff, type LitArea, type SightArea, type TokenView } from '@tavern/shared';

/**
 * Sicht und Licht als Bilder in Größe der Nebelmaske (je Pixel 0–255). Selbst gerechnet statt über SVG: Schatten, Dunkelheit und
 * Licht lassen sich so je Figur verrechnen, und es geht ohne Umweg über ein Bildformat (läuft beim Ziehen mehrmals je Sekunde).
 */

/** Was ein Betrachter sieht: Sicht seiner Figuren und die beleuchteten Flächen der Karte. */
export interface Seen { views: TokenView[]; lit: LitArea[]; aspect: number }
export const NOTHING_SEEN: Seen = { views: [], lit: [], aspect: 1 };

/** Zwischenzeilen je Pixel für weiche Kanten (waagrecht wird genau gerechnet). */
const SUB = 3;

interface Box { x0: number; y0: number; x1: number; y1: number }

/** Deckung eines Vielecks auf `target` (0–255, Ausschnitt `box`) addieren; `target` sättigt von selbst bei 255. */
function addPolygon(target: Uint8ClampedArray, box: Box, width: number, height: number, polygon: number[]): void {
    const columns = box.x1 - box.x0;
    const rows = box.y1 - box.y0;
    if (columns <= 0 || rows <= 0 || polygon.length < 6) return;
    const crossings: number[][] = [];
    const lines = rows * SUB;
    for (let i = 0, j = polygon.length - 2; i < polygon.length; j = i, i += 2) {
        let ax = polygon[j] * width - box.x0, ay = (polygon[j + 1] * height - box.y0) * SUB - 0.5;
        let bx = polygon[i] * width - box.x0, by = (polygon[i + 1] * height - box.y0) * SUB - 0.5;
        if (ay > by) [ax, ay, bx, by] = [bx, by, ax, ay];
        const from = Math.max(0, Math.ceil(ay)), to = Math.min(lines, Math.ceil(by));
        const slope = (bx - ax) / (by - ay);
        for (let line = from; line < to; line++) (crossings[line] ??= []).push(ax + (line - ay) * slope);
    }
    const share = 255 / SUB;
    const row = new Float32Array(columns + 1);
    for (let y = 0; y < rows; y++) {
        let any = false;
        for (let s = 0; s < SUB; s++) {
            const xs = crossings[y * SUB + s];
            if (!xs) continue;
            xs.sort((a, b) => a - b);
            for (let k = 0; k + 1 < xs.length; k += 2) {
                const from = Math.max(0, xs[k]), to = Math.min(columns, xs[k + 1]);
                if (to <= from) continue;
                any = true;
                const first = Math.floor(from), last = Math.floor(to);
                if (first === last) { row[first] += (to - from) * share; continue; }
                row[first] += (first + 1 - from) * share;
                for (let x = first + 1; x < last; x++) row[x] += share;
                row[last] += (to - last) * share;
            }
        }
        if (!any) continue;
        const start = y * columns;
        for (let x = 0; x < columns; x++) if (row[x]) target[start + x] += row[x];
        row.fill(0);
    }
}

/** Pixel-Ausschnitt eines Vielecks. */
function boxOf(polygon: number[], width: number, height: number): Box {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < polygon.length; i += 2) {
        x0 = Math.min(x0, polygon[i]); x1 = Math.max(x1, polygon[i]);
        y0 = Math.min(y0, polygon[i + 1]); y1 = Math.max(y1, polygon[i + 1]);
    }
    return { x0: Math.max(0, Math.floor(x0 * width)), y0: Math.max(0, Math.floor(y0 * height)), x1: Math.min(width, Math.ceil(x1 * width)), y1: Math.min(height, Math.ceil(y1 * height)) };
}

/** Licht der Lichtquellen (1 = hell, im Dämmerlicht nach außen weniger), je Stand der Karte einmal. */
const lightImages = new WeakMap<LitArea[], { width: number; height: number; alpha: Uint8ClampedArray }>();
export function lightAlpha(lit: LitArea[], width: number, height: number): Uint8ClampedArray {
    let image = lightImages.get(lit);
    if (!image || image.width !== width || image.height !== height) {
        const alpha = new Uint8ClampedArray(width * height);
        for (const area of lit) {
            const box = boxOf(area.polygon, width, height);
            const columns = box.x1 - box.x0;
            const shape = new Uint8ClampedArray(Math.max(0, columns) * Math.max(0, box.y1 - box.y0));
            addPolygon(shape, box, width, height, area.polygon);
            for (let i = 0; i < shape.length; i++) {
                if (!shape[i]) continue;
                const px = box.x0 + i % columns, py = box.y0 + Math.floor(i / columns);
                // Abstand in Kartenbreiten (y über das Seitenverhältnis der Maske)
                const distance = Math.hypot((px + 0.5) / width - area.x, ((py + 0.5) / height - area.y) * height / width);
                const value = shape[i] * lightFalloff(area, distance);
                const at = py * width + px;
                if (value > alpha[at]) alpha[at] = value;
            }
        }
        image = { width, height, alpha };
        lightImages.set(lit, image);
    }
    return image.alpha;
}

interface Shape { box: Box; width: number; height: number; alpha: Uint8ClampedArray }
/** Zuletzt gezeichnete Flächen ohne Licht: Erkunden, Abdunkeln und die Anzeige des DMs brauchen je Schritt dieselben. */
const shapes = new Map<SightArea, Shape>();
const MAX_SHAPES = 40;
function shapeOf(area: SightArea, width: number, height: number): Shape {
    const known = shapes.get(area);
    if (known && known.width === width && known.height === height) return known;
    const box = boxOf(area.polygon, width, height);
    const size = Math.max(0, box.x1 - box.x0) * Math.max(0, box.y1 - box.y0);
    const alpha = new Uint8ClampedArray(size);
    addPolygon(alpha, box, width, height, area.polygon);
    if (area.holes.length > 0) {
        // Aneinanderstoßende Schatten addieren sich, sonst bliebe dazwischen eine feine Linie
        const shadow = new Uint8ClampedArray(size);
        for (const hole of area.holes) addPolygon(shadow, box, width, height, hole);
        for (let i = 0; i < size; i++) if (shadow[i]) alpha[i] = alpha[i] * (255 - shadow[i]) / 255;
    }
    const shape = { box, width, height, alpha };
    shapes.set(area, shape);
    if (shapes.size > MAX_SHAPES) shapes.delete(shapes.keys().next().value!);
    return shape;
}

/** Wert einer Fläche an einem Pixel der ganzen Maske (0 außerhalb ihres Ausschnitts). */
function shapeAt(shape: Shape, px: number, py: number): number {
    const { box } = shape;
    if (px < box.x0 || px >= box.x1 || py < box.y0 || py >= box.y1) return 0;
    return shape.alpha[(py - box.y0) * (box.x1 - box.x0) + px - box.x0];
}

/**
 * Was die Figuren sehen, je Pixel: `seen` = überhaupt zu sehen, `color` = im Dunkeln mit Farben (Figur sieht dort normal).
 * Im Dunkeln (`dark`, Ebene des Nebels) zählt nur, was in der Dunkelsicht liegt oder beleuchtet ist.
 */
export function seenLayers(seen: Seen, dark: Uint8Array | null, width: number, height: number): { seen: Uint8Array; color: Uint8Array } {
    const result = new Uint8Array(width * height);
    const color = new Uint8Array(width * height);
    const light = dark && seen.lit.length > 0 ? lightAlpha(seen.lit, width, height) : null;
    for (const view of seen.views) {
        const sight = shapeOf(view.sight, width, height);
        const darkvision = view.darkvision && view.darkvision !== view.sight ? shapeOf(view.darkvision, width, height) : null;
        const { box, alpha } = sight;
        const columns = box.x1 - box.x0;
        for (let i = 0; i < alpha.length; i++) {
            const s = alpha[i];
            if (!s) continue;
            const px = box.x0 + i % columns, py = box.y0 + Math.floor(i / columns);
            const at = py * width + px;
            const d = dark ? dark[at] : 0;
            let value = s;
            if (d && !view.seesDark) {
                const pass = Math.max(view.darkvision === view.sight ? 255 : darkvision ? shapeAt(darkvision, px, py) : 0, light ? light[at] : 0);
                value = Math.round(s * ((255 - d) * 255 + d * pass) / 65025);
            }
            if (value > result[at]) result[at] = value;
            if (view.seesDark && s > color[at]) color[at] = s;
        }
    }
    return { seen: result, color };
}

/** Kurz: nur „überhaupt zu sehen“. */
export const seenAlpha = (seen: Seen, dark: Uint8Array | null, width: number, height: number): Uint8Array => seenLayers(seen, dark, width, height).seen;
