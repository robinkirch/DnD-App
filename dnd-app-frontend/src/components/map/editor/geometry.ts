import type { MapGrid, MapPoint, MapScale, MapWall, MapWallKind } from '@tavern/shared';

/**
 * Geometrie des Karteneditors. Gerechnet wird in Karten-Pixeln bei Zoom 1 (`w` × `h` = Kartengröße auf dem Bildschirm),
 * gespeichert relativ zur Karte (0–1). So gelten Fangradien und Winkel gleich in beiden Richtungen.
 */
export interface Pt { x: number; y: number }

export const toPx = (p: MapPoint, w: number, h: number): Pt => ({ x: p[0] * w, y: p[1] * h });
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const toNorm = (p: Pt, w: number, h: number): MapPoint => [clamp01(p.x / w), clamp01(p.y / h)];
/** Kontrollpunkt einer Kurve: darf neben der Karte liegen (Grenzen wie im Schema). */
export const toNormLoose = (p: Pt, w: number, h: number): MapPoint => [Math.min(2, Math.max(-1, p.x / w)), Math.min(2, Math.max(-1, p.y / h))];

export const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
export const same = (a: Pt, b: Pt, eps = 0.5) => dist(a, b) <= eps;

let counter = 0;
/** Kurze, eindeutige ID für neue Wände (Zeit + Zähler + Zufall). */
export const newWallId = () => `w${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Winkel in `step`-Grad-Schritten einrasten (Länge bleibt). */
export function snapAngle(from: Pt, to: Pt, step = 15): Pt {
    const len = dist(from, to);
    if (len === 0) return to;
    const rad = (Math.round(Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI / step) * step) * Math.PI / 180;
    return { x: from.x + Math.cos(rad) * len, y: from.y + Math.sin(rad) * len };
}

/** Punkt auf einer quadratischen Kurve a → b mit Kontrollpunkt c. */
export const bezier = (a: Pt, c: Pt, b: Pt, t: number): Pt => ({
    x: (1 - t) ** 2 * a.x + 2 * (1 - t) * t * c.x + t ** 2 * b.x,
    y: (1 - t) ** 2 * a.y + 2 * (1 - t) * t * c.y + t ** 2 * b.y,
});
/** Kontrollpunkt so wählen, dass die Kurve in ihrer Mitte durch `mid` geht. */
export const controlThrough = (a: Pt, b: Pt, mid: Pt): Pt => ({ x: 2 * mid.x - (a.x + b.x) / 2, y: 2 * mid.y - (a.y + b.y) / 2 });

/** Nächster Punkt auf der Strecke a–b und dessen Anteil `t` (0–1). */
export function projectOnSegment(p: Pt, a: Pt, b: Pt): { point: Pt; t: number; d: number } {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
    const point = { x: a.x + t * dx, y: a.y + t * dy };
    return { point, t, d: dist(p, point) };
}

export interface WallPx { a: Pt; b: Pt; c?: Pt }
export const wallPx = (wall: MapWall, w: number, h: number): WallPx => ({ a: toPx(wall.a, w, h), b: toPx(wall.b, w, h), ...(wall.c ? { c: toPx(wall.c, w, h) } : {}) });

/** Abstand eines Punkts zu einer Wand (Kurven angenähert). */
export function distToWall(p: Pt, wall: WallPx): number {
    if (!wall.c) return projectOnSegment(p, wall.a, wall.b).d;
    let best = Infinity;
    let prev = wall.a;
    for (let i = 1; i <= 24; i++) {
        const next = bezier(wall.a, wall.c, wall.b, i / 24);
        best = Math.min(best, projectOnSegment(p, prev, next).d);
        prev = next;
    }
    return best;
}

/** SVG-Pfad einer Wand in Karten-Pixeln. */
export const wallPath = (wall: WallPx) => (wall.c
    ? `M${wall.a.x} ${wall.a.y}Q${wall.c.x} ${wall.c.y} ${wall.b.x} ${wall.b.y}`
    : `M${wall.a.x} ${wall.a.y}L${wall.b.x} ${wall.b.y}`);

/** Mitte der Wand (bei Kurven auf der Kurve) – dort sitzt der Griff zum Biegen. */
export const wallMid = (wall: WallPx): Pt => (wall.c ? bezier(wall.a, wall.c, wall.b, 0.5) : { x: (wall.a.x + wall.b.x) / 2, y: (wall.a.y + wall.b.y) / 2 });

/** Länge in Pixeln (Kurven angenähert). */
export function wallLengthPx(wall: WallPx): number {
    if (!wall.c) return dist(wall.a, wall.b);
    let len = 0;
    let prev = wall.a;
    for (let i = 1; i <= 24; i++) { const next = bezier(wall.a, wall.c, wall.b, i / 24); len += dist(prev, next); prev = next; }
    return len;
}

/** Pixel → Einheiten der Karte (Breite der Karte = `scale.widthUnits`). */
export const pxToUnits = (px: number, w: number, scale: MapScale | null) => (scale && w > 0 ? px / w * scale.widthUnits : null);

export type SnapKind = 'end' | 'wall' | 'grid' | 'angle' | null;
export interface Snapped { p: Pt; kind: SnapKind; /** Bei `wall`: getroffene gerade Wand. */ wallId?: string }

/**
 * Punkt einrasten: zuerst Wand-Enden (Magnet), dann – für Türen/Fenster – auf eine gerade Wand, dann das Raster.
 * `radius` in Karten-Pixeln (Bildschirm-Fangradius / Zoom).
 */
export function snapPoint(p: Pt, opts: {
    walls: MapWall[]; w: number; h: number; radius: number; magnet: boolean; onWalls: boolean;
    grid: { cw: number; ch: number; ox: number; oy: number } | null; exclude?: Set<string>;
}): Snapped {
    if (opts.magnet) {
        let best: Pt | null = null;
        let bestD = opts.radius;
        for (const wall of opts.walls) {
            if (opts.exclude?.has(wall.id)) continue;
            for (const end of [wall.a, wall.b]) {
                const q = toPx(end, opts.w, opts.h);
                const d = dist(p, q);
                if (d <= bestD) { best = q; bestD = d; }
            }
        }
        if (best) return { p: best, kind: 'end' };
        if (opts.onWalls) {
            let hit: Snapped | null = null;
            let hitD = opts.radius;
            for (const wall of opts.walls) {
                if (wall.c || opts.exclude?.has(wall.id) || (wall.kind !== 'wall' && wall.kind !== 'low')) continue;
                const { point, d } = projectOnSegment(p, toPx(wall.a, opts.w, opts.h), toPx(wall.b, opts.w, opts.h));
                if (d <= hitD) { hit = { p: point, kind: 'wall', wallId: wall.id }; hitD = d; }
            }
            if (hit) return hit;
        }
    }
    if (opts.grid) {
        const { cw, ch, ox, oy } = opts.grid;
        const g = { x: ox + Math.round((p.x - ox) / cw) * cw, y: oy + Math.round((p.y - oy) / ch) * ch };
        if (dist(g, p) <= Math.max(opts.radius, Math.min(cw, ch) / 2)) return { p: g, kind: 'grid' };
    }
    return { p, kind: null };
}

/** Rasterfeld in Karten-Pixeln (Breite/Höhe, Versatz); ohne Raster null. */
export function gridPx(scale: MapScale | null, grid: MapGrid | null, w: number, h: number) {
    if (!scale || !grid || grid.size <= 0 || w <= 0) return null;
    const cw = grid.size / scale.widthUnits * w;
    // Felder sind quadratisch: gleiche Länge in beiden Richtungen
    const ch = cw;
    return { cw, ch, ox: grid.offsetX * cw, oy: grid.offsetY * ch };
}

/** Raum: vier Wände eines Rechtecks. */
export function roomWalls(p1: Pt, p2: Pt, kind: MapWallKind, w: number, h: number): MapWall[] {
    const corners: Pt[] = [p1, { x: p2.x, y: p1.y }, p2, { x: p1.x, y: p2.y }];
    return corners.map((a, i) => ({ id: newWallId(), kind, a: toNorm(a, w, h), b: toNorm(corners[(i + 1) % 4], w, h) }));
}

/**
 * Tür/Fenster in eine gerade Wand setzen: liegt die neue Strecke auf einer Wand, wird die Wand an dieser Stelle aufgeteilt
 * (Reststücke behalten Art und Höhe). Sonst bleibt alles, wie es ist, und die Öffnung kommt einfach dazu.
 */
export function insertOpening(walls: MapWall[], opening: MapWall, w: number, h: number): MapWall[] {
    const a = toPx(opening.a, w, h);
    const b = toPx(opening.b, w, h);
    const host = walls.find(wall => {
        if (wall.c || (wall.kind !== 'wall' && wall.kind !== 'low')) return false;
        const wa = toPx(wall.a, w, h);
        const wb = toPx(wall.b, w, h);
        return projectOnSegment(a, wa, wb).d < 1 && projectOnSegment(b, wa, wb).d < 1;
    });
    if (!host) return [...walls, opening];
    const wa = toPx(host.a, w, h);
    const wb = toPx(host.b, w, h);
    const ta = projectOnSegment(a, wa, wb).t;
    const tb = projectOnSegment(b, wa, wb).t;
    const [t1, t2] = ta <= tb ? [ta, tb] : [tb, ta];
    const at = (t: number): MapPoint => toNorm({ x: wa.x + (wb.x - wa.x) * t, y: wa.y + (wb.y - wa.y) * t }, w, h);
    const { id: _id, ...rest } = host;
    const parts: MapWall[] = [];
    if (t1 > 0.001) parts.push({ ...rest, id: newWallId(), a: host.a, b: at(t1) });
    parts.push({ ...opening, a: at(t1), b: at(t2) });
    if (t2 < 0.999) parts.push({ ...rest, id: newWallId(), a: at(t2), b: host.b });
    return walls.flatMap(wall => (wall.id === host.id ? parts : [wall]));
}

/** Alle Wand-Enden, die auf `p` liegen (verbundene Ecken bewegen sich gemeinsam). */
export function endsAt(walls: MapWall[], p: Pt, w: number, h: number): { id: string; end: 'a' | 'b' }[] {
    const out: { id: string; end: 'a' | 'b' }[] = [];
    for (const wall of walls) {
        if (same(toPx(wall.a, w, h), p)) out.push({ id: wall.id, end: 'a' });
        if (same(toPx(wall.b, w, h), p)) out.push({ id: wall.id, end: 'b' });
    }
    return out;
}

/** Liegt die Wand (ihre beiden Enden) im Rechteck? */
export function wallInBox(wall: WallPx, p1: Pt, p2: Pt): boolean {
    const x1 = Math.min(p1.x, p2.x); const x2 = Math.max(p1.x, p2.x);
    const y1 = Math.min(p1.y, p2.y); const y2 = Math.max(p1.y, p2.y);
    const inside = (p: Pt) => p.x >= x1 && p.x <= x2 && p.y >= y1 && p.y <= y2;
    return inside(wall.a) && inside(wall.b);
}
