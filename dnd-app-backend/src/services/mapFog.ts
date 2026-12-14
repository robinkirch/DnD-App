import { createHash } from 'crypto';
import type { Pool } from 'mysql2/promise';
import sharp from 'sharp';
import { pointInPolygon, type MapFogMode } from '@tavern/shared';
import { withTransaction, type Queryable } from '../db';
import { notFound } from '../httpError';
import logger from '../logger';
import { removeImage, storage } from './images';

/**
 * Kriegsnebel einer Karte, drei Ebenen als kleine PNGs (graue Fläche, Deckkraft = gesetzt), jede Änderung erhöht `version`:
 * - `mask`: Nebel; durchsichtig = vom DM aufgedeckt („sichtbar“, auch ohne Sicht einer Figur),
 * - `explored`: erkundet (Karte zu sehen, Markierungen des DM nicht) – malt der DM oder entsteht aus der Sicht der Figuren,
 * - `locked`: gesperrt (bleibt für Spieler Nebel, auch wenn eine Figur hinsieht).
 * Jede Stelle hat genau einen Zustand; die Pinsel-Arten setzen die Ebenen passend (`LAYER_OPS`).
 *
 * Verdecktes verlässt den Server für Spieler nicht: Sie bekommen statt des Originals ein Bild mit eingerechnetem Nebel
 * (`foggedImageKey`, entsteht nach jeder Änderung), und Markierungen außerhalb des Sichtbaren fehlen (`fogView`).
 * Im Zweifel (Maske oder Bild fehlt) gilt alles als verdeckt.
 */
const FOG_COLOR = { r: 107, g: 110, b: 116 };
/** Längste Kante der Maske bzw. des Bildes für Spieler (kleiner als das Original: entsteht bei jeder Änderung neu). */
const MASK_EDGE = 1024;
const FOGGED_EDGE = 3072;
/** So lange bleibt das vorige Bild liegen (offene Seiten laden es vielleicht noch). */
const OLD_IMAGE_GRACE_MS = 120_000;

export interface FogStroke { mode: MapFogMode; width: number; points: number[] }
export interface FogLayers { mask: Buffer; explored: Buffer | null; locked: Buffer | null }
export interface FogState extends FogLayers { version: number }

type LayerOp = 'set' | 'clear' | null;
/** Was ein Pinsel mit den Ebenen macht (null = unverändert). */
const LAYER_OPS: Record<MapFogMode, { mask: LayerOp; explored: LayerOp; locked: LayerOp }> = {
    cover: { mask: 'set', explored: 'clear', locked: 'clear' },
    reveal: { mask: 'clear', explored: null, locked: 'clear' },
    explore: { mask: 'set', explored: 'set', locked: 'clear' },
    lock: { mask: 'set', explored: 'clear', locked: 'set' },
};

const solid = (width: number, height: number, alpha: number) =>
    sharp({ create: { width, height, channels: 4, background: { ...FOG_COLOR, alpha } } }).png().toBuffer();
const fullFog = (width: number, height: number) => solid(width, height, 1);

const sizeOf = async (png: Buffer) => {
    const { width = 1, height = 1 } = await sharp(png).metadata();
    return { width, height };
};

/** SVG eines Pinselstrichs in Maskengröße. */
function strokeSvg(width: number, height: number, stroke: FogStroke): Buffer {
    let path = '';
    for (let i = 0; i + 1 < stroke.points.length; i += 2) {
        path += `${i === 0 ? 'M' : 'L'}${(stroke.points[i] * width).toFixed(1)} ${(stroke.points[i + 1] * height).toFixed(1)}`;
    }
    // Einzelner Klick: winzige Strecke, damit die runden Enden einen Punkt ergeben
    path += 'l0.1 0';
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><path d="${path}" fill="none" `
        + `stroke="rgb(${FOG_COLOR.r},${FOG_COLOR.g},${FOG_COLOR.b})" stroke-width="${(stroke.width * width).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/></svg>`);
}

/** SVG von Vielecken (flach, Kartenkoordinaten 0–1) in Maskengröße. */
function polygonSvg(width: number, height: number, polygons: number[][]): Buffer {
    const paths = polygons.filter(p => p.length >= 6).map(p => {
        let d = '';
        for (let i = 0; i + 1 < p.length; i += 2) d += `${i === 0 ? 'M' : 'L'}${(p[i] * width).toFixed(1)} ${(p[i + 1] * height).toFixed(1)}`;
        return `${d}Z`;
    }).join('');
    return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><path d="${paths || 'M0 0'}" fill="rgb(${FOG_COLOR.r},${FOG_COLOR.g},${FOG_COLOR.b})"/></svg>`);
}

async function applyOp(layer: Buffer | null, op: LayerOp, overlay: Buffer, width: number, height: number): Promise<Buffer | null> {
    if (!op) return layer;
    if (!layer) {
        if (op === 'clear') return null;
        layer = await solid(width, height, 0);
    }
    return sharp(layer).composite([{ input: overlay, blend: op === 'set' ? 'over' : 'dest-out' }]).png().toBuffer();
}

async function applyOverlay(layers: FogLayers, mode: MapFogMode, overlay: (width: number, height: number) => Buffer): Promise<FogLayers> {
    const { width, height } = await sizeOf(layers.mask);
    const shape = overlay(width, height);
    const ops = LAYER_OPS[mode];
    const [mask, explored, locked] = await Promise.all([
        applyOp(layers.mask, ops.mask, shape, width, height),
        applyOp(layers.explored, ops.explored, shape, width, height),
        applyOp(layers.locked, ops.locked, shape, width, height),
    ]);
    return { mask: mask!, explored, locked };
}

/** Pinselstrich auf alle Ebenen anwenden. */
export const applyFogLayers = (layers: FogLayers, stroke: FogStroke) => applyOverlay(layers, stroke.mode, (w, h) => strokeSvg(w, h, stroke));

/** Ganze Karte in einen Zustand setzen. */
export const fillFogLayers = (layers: FogLayers, mode: MapFogMode) =>
    applyOverlay(layers, mode, (w, h) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="rgb(${FOG_COLOR.r},${FOG_COLOR.g},${FOG_COLOR.b})"/></svg>`));

/** Nur die Nebel-Ebene: verdecken malt Nebel, aufdecken radiert ihn (ältere Aufrufer und Tests). */
export async function applyFogStroke(mask: Buffer, stroke: FogStroke): Promise<Buffer> {
    return (await applyFogLayers({ mask, explored: null, locked: null }, stroke)).mask;
}

/** Nur die Nebel-Ebene: alles verdecken oder alles aufdecken. */
export async function fillFog(mask: Buffer, mode: MapFogMode): Promise<Buffer> {
    const { width, height } = await sizeOf(mask);
    return mode === 'reveal' ? solid(width, height, 0) : fullFog(width, height);
}

/** Beim ersten Einschalten: Maske im Seitenverhältnis der Karte, alles verdeckt. */
export async function ensureFog(db: Queryable, mapId: string, imageKey: string | null): Promise<void> {
    const [rows]: any = await db.execute('SELECT version FROM MapFog WHERE mapId = ?', [mapId]);
    if (rows[0]) return;
    const image = imageKey ? await storage.read(imageKey, 'full') : null;
    const { width = 1, height = 1 } = image ? await sharp(image).metadata() : {};
    const scale = MASK_EDGE / Math.max(width, height);
    const mask = await fullFog(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
    await db.execute('INSERT IGNORE INTO MapFog (mapId, mask, version) VALUES (?, ?, 1)', [mapId, mask.toString('base64')]);
}

const decodeLayer = (value: unknown) => (value ? Buffer.from(String(value), 'base64') : null);
const rowToState = (row: any): FogState => ({
    version: Number(row.version),
    mask: Buffer.from(String(row.mask), 'base64'),
    explored: decodeLayer(row.explored),
    locked: decodeLayer(row.locked),
});

export async function loadFog(db: Queryable, mapId: string): Promise<FogState | null> {
    const [rows]: any = await db.execute('SELECT mask, explored, locked, version FROM MapFog WHERE mapId = ?', [mapId]);
    return rows[0] ? rowToState(rows[0]) : null;
}

const saveState = (db: Queryable, mapId: string, state: FogState) => db.execute(
    'UPDATE MapFog SET mask = ?, version = ?, explored = ?, locked = ? WHERE mapId = ?',
    [state.mask.toString('base64'), state.version, state.explored?.toString('base64') ?? null, state.locked?.toString('base64') ?? null, mapId]);

/** Ebenen ändern; die Zeile ist dabei gesperrt, damit gleichzeitige Striche nicht verloren gehen. */
export function changeFog(pool: Pool, mapId: string, change: (layers: FogLayers) => Promise<FogLayers>): Promise<FogState> {
    return withTransaction(pool, async connection => {
        const [rows]: any = await connection.execute('SELECT mask, explored, locked, version FROM MapFog WHERE mapId = ? FOR UPDATE', [mapId]);
        if (!rows[0]) throw notFound('This map has no fog.');
        const current = rowToState(rows[0]);
        const next = { ...(await change(current)), version: current.version + 1 };
        await saveState(connection, mapId, next);
        return next;
    });
}

// ----------------------------------------------------------------------------- Rohdaten der Ebenen

/** Deckkraft einer Ebene als Rohdaten (1 Byte je Pixel), in Maskengröße; null = leer. */
async function alphaOf(png: Buffer | null, width: number, height: number): Promise<Buffer | null> {
    if (!png) return null;
    return sharp(png).ensureAlpha().resize({ width, height, fit: 'fill' }).extractChannel(3).raw().toBuffer();
}

export interface FogAlpha { version: number; width: number; height: number; mask: Buffer; explored: Buffer | null; locked: Buffer | null }

async function decodeAlpha(state: FogState): Promise<FogAlpha> {
    const { data: mask, info } = await sharp(state.mask).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
    const [explored, locked] = await Promise.all([alphaOf(state.explored, info.width, info.height), alphaOf(state.locked, info.width, info.height)]);
    return { version: state.version, width: info.width, height: info.height, mask, explored, locked };
}

/** Rohdaten als PNG (graue Fläche mit dieser Deckkraft). */
function alphaPng(alpha: Uint8Array, width: number, height: number): Promise<Buffer> {
    const rgba = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        rgba[i * 4] = FOG_COLOR.r;
        rgba[i * 4 + 1] = FOG_COLOR.g;
        rgba[i * 4 + 2] = FOG_COLOR.b;
        rgba[i * 4 + 3] = alpha[i];
    }
    return sharp(rgba, { raw: { width, height, channels: 4 } }).png().toBuffer();
}

/** Was für Spieler Nebel ist: nie Gesehenes (Nebel und nicht erkundet) und Gesperrtes. */
function playerFogAlpha(alpha: FogAlpha): Uint8Array {
    const { width, height, mask, explored, locked } = alpha;
    const result = new Uint8Array(width * height);
    for (let i = 0; i < result.length; i++) {
        const fog = explored ? Math.min(mask[i], 255 - explored[i]) : mask[i];
        result[i] = locked ? Math.max(fog, locked[i]) : fog;
    }
    return result;
}

/** Vielecke als Deckkraft (1 Byte je Pixel) in Maskengröße. */
async function polygonAlpha(polygons: number[][], width: number, height: number): Promise<Buffer> {
    const base = await solid(width, height, 0);
    return sharp(base).composite([{ input: polygonSvg(width, height, polygons) }]).ensureAlpha().extractChannel(3).raw().toBuffer();
}

/** Maske des Nebels für Spieler (PNG). */
export async function playerFogPng(state: FogState): Promise<Buffer> {
    if (!state.explored && !state.locked) return state.mask;
    const alpha = await decodeAlpha(state);
    return alphaPng(playerFogAlpha(alpha), alpha.width, alpha.height);
}

/**
 * Erkundet, aber gerade nicht sichtbar (abgedunkelt; Markierungen fehlen dort) für einen Betrachter mit diesen Sichtflächen.
 * Sichtbar = nicht gesperrt und (vom DM aufgedeckt oder in Sicht). null = nichts abgedunkelt.
 */
export async function dimPng(state: FogState, polygons: number[][]): Promise<Buffer | null> {
    const alpha = await decodeAlpha(state);
    const { width, height, mask, locked } = alpha;
    const fog = playerFogAlpha(alpha);
    const sight = polygons.length ? await polygonAlpha(polygons, width, height) : null;
    const dim = new Uint8Array(width * height);
    let any = false;
    for (let i = 0; i < dim.length; i++) {
        const open = Math.max(255 - mask[i], sight ? sight[i] : 0);
        const visible = locked ? Math.min(255 - locked[i], open) : open;
        // Rest zwischen Nebel und Sichtbarem (weiche Kanten teilen sich auf, statt doppelt zu zählen)
        dim[i] = Math.max(0, 255 - fog[i] - visible);
        if (dim[i] > 16) any = true;
    }
    return any ? alphaPng(dim, width, height) : null;
}

/**
 * Gesehenes zu „erkundet“ hinzufügen (nicht in gesperrten Stellen). Speichert nur, wenn wirklich Neues dazukam;
 * liefert dann den neuen Stand (Version + 1), sonst null.
 */
export function exploreFog(pool: Pool, mapId: string, polygons: number[][]): Promise<FogState | null> {
    if (polygons.length === 0) return Promise.resolve(null);
    return withTransaction(pool, async connection => {
        const [rows]: any = await connection.execute('SELECT mask, explored, locked, version FROM MapFog WHERE mapId = ? FOR UPDATE', [mapId]);
        if (!rows[0]) return null;
        const state = rowToState(rows[0]);
        const alpha = await decodeAlpha(state);
        const { width, height, mask, explored, locked } = alpha;
        const sight = await polygonAlpha(polygons, width, height);
        const next = Buffer.from(explored ?? new Uint8Array(width * height));
        let changed = 0;
        for (let i = 0; i < next.length; i++) {
            // Nur, was noch Nebel ist (vom DM Aufgedecktes muss nicht erkundet werden)
            const value = Math.min(sight[i], locked ? 255 - locked[i] : 255, mask[i]);
            if (value > next[i] + 32) changed++;
            if (value > next[i]) next[i] = value;
        }
        if (changed === 0) return null;
        const result: FogState = { ...state, explored: await alphaPng(next, width, height), version: state.version + 1 };
        await saveState(connection, mapId, result);
        return result;
    });
}

// ----------------------------------------------------------------------------- Was Spieler sehen

/** Entpackte Ebenen der zuletzt benutzten Karten (Spieler fragen Markierungen oft ab). */
const alphaCache = new Map<string, FogAlpha>();

export interface FogMap { id: string; imageKey: string | null; fog: number; fogVersion: number | null }

/** Ebenen einer Karte als Rohdaten (zwischengespeichert je Version); null = kein Nebel gespeichert. */
export async function fogAlpha(db: Queryable, map: FogMap): Promise<FogAlpha | null> {
    let alpha = alphaCache.get(map.id);
    if (!alpha || alpha.version !== Number(map.fogVersion)) {
        const fog = await loadFog(db, map.id);
        if (!fog) return null;
        alpha = await decodeAlpha(fog);
        alphaCache.delete(map.id);
        alphaCache.set(map.id, alpha);
        if (alphaCache.size > 20) alphaCache.delete(alphaCache.keys().next().value!);
    }
    return alpha;
}

export interface FogView {
    /** Für Spieler Nebel (nie gesehen oder gesperrt): dort fehlt auch das Kartenbild. */
    fogged: (x: number, y: number) => boolean;
    /** Sichtbar (alles zu sehen); mit `radius` (Anteil der Breite): irgendein Teil des Kreises. */
    visible: (x: number, y: number, radius?: number) => boolean;
}

const ALL_FOG: FogView = { fogged: () => true, visible: () => false };

/** Sicht eines Betrachters: Ebenen und seine Sichtflächen (Vielecke, Kartenkoordinaten). */
export function fogView(alpha: FogAlpha | null, polygons: number[][] = []): FogView {
    if (!alpha) return ALL_FOG;
    const { width, height, mask, explored, locked } = alpha;
    const index = (x: number, y: number) =>
        Math.min(height - 1, Math.max(0, Math.floor(y * height))) * width + Math.min(width - 1, Math.max(0, Math.floor(x * width)));
    const inSight = (x: number, y: number) => polygons.some(p => pointInPolygon(x, y, p));
    const visibleAt = (x: number, y: number) => {
        const i = index(x, y);
        if (locked && locked[i] > 127) return false;
        return mask[i] <= 127 || inSight(x, y);
    };
    return {
        fogged: (x, y) => {
            const i = index(x, y);
            if (locked && locked[i] > 127) return true;
            return mask[i] > 127 && !(explored && explored[i] > 127) && !inSight(x, y);
        },
        visible: (x, y, radius = 0) => {
            if (visibleAt(x, y)) return true;
            for (const r of radius ? [radius * 0.5, radius] : []) for (let i = 0; i < 12; i++) {
                const angle = i * Math.PI / 6;
                if (visibleAt(x + Math.cos(angle) * r, y + Math.sin(angle) * r * width / height)) return true;
            }
            return false;
        },
    };
}

/** Prüft, ob ein Punkt (0–1) der Karte nicht sichtbar ist (ohne Sicht der Figuren); mit `radius`, ob ein ganzer Kreis verdeckt ist. */
export async function coveredAt(db: Queryable, map: FogMap): Promise<(x: number, y: number, radius?: number) => boolean> {
    if (!map.fog) return () => false;
    const view = fogView(await fogAlpha(db, map));
    return (x, y, radius = 0) => !view.visible(x, y, radius);
}

/** Kartenbild und Nebel zusammenrechnen (beide WebP-Varianten). */
export async function renderFogged(image: Buffer, mask: Buffer): Promise<{ full: Buffer; thumb: Buffer }> {
    const { data, info } = await sharp(image).flatten({ background: FOG_COLOR })
        .resize({ width: FOGGED_EDGE, height: FOGGED_EDGE, fit: 'inside', withoutEnlargement: true })
        .raw().toBuffer({ resolveWithObject: true });
    // Linear vergrößern: andere Verfahren schwingen an Kanten über und ließen das Bild minimal durchscheinen
    const fog = await sharp(mask).ensureAlpha().resize({ width: info.width, height: info.height, fit: 'fill', kernel: 'linear' }).raw().toBuffer();
    const fogged = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } })
        .composite([{ input: fog, raw: { width: info.width, height: info.height, channels: 4 } }])
        .raw().toBuffer({ resolveWithObject: true });
    const source = () => sharp(fogged.data, { raw: { width: info.width, height: info.height, channels: fogged.info.channels } });
    const [full, thumb] = await Promise.all([
        source().webp({ quality: 80, effort: 2 }).toBuffer(),
        source().resize({ width: 480, height: 480, fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer(),
    ]);
    return { full, thumb };
}

/** Laufende Berechnung je Karte und der Nebelstand, den sie mindestens enthält. */
const rendering = new Map<string, { version: number; work: Promise<string | null> }>();

/**
 * Bildschlüssel der Karte mit eingerechnetem Nebel. Fehler → null (kein Bild statt des Originals).
 * Läuft schon eine Berechnung für einen älteren Stand (der DM malt weiter), wird danach neu gerechnet – sonst bekäme der
 * Spieler das veraltete Bild und nach dem letzten Pinselstrich käme nichts mehr.
 */
export function foggedImageKey(db: Queryable, map: FogMap, prefix: string): Promise<string | null> {
    const running = rendering.get(map.id);
    if (running) return Number(map.fogVersion ?? 0) <= running.version ? running.work : running.work.then(() => foggedImageKey(db, map, prefix));
    const work = (async () => {
        const [rows]: any = await db.execute('SELECT version, renderedKey, renderedFor FROM MapFog WHERE mapId = ?', [map.id]);
        if (!rows[0] || !map.imageKey) return null;
        if (rows[0].renderedKey && rows[0].renderedFor === `${rows[0].version}:${map.imageKey}`) return String(rows[0].renderedKey);
        const [fog, image] = await Promise.all([loadFog(db, map.id), storage.read(map.imageKey, 'full')]);
        if (!fog || !image) return null;
        const variants = await renderFogged(image, await playerFogPng(fog));
        // Version im Hash: gleicher Nebel wie früher ergibt trotzdem eine neue Datei (die alte wird gleich gelöscht)
        const hash = createHash('sha256').update(variants.full).update(String(fog.version)).digest('hex').slice(0, 16);
        const key = `${prefix}-fog-${hash}`;
        await storage.put(key, variants);
        await db.execute('UPDATE MapFog SET renderedKey = ?, renderedFor = ? WHERE mapId = ?', [key, `${fog.version}:${map.imageKey}`, map.id]);
        const old = rows[0].renderedKey;
        if (old && old !== key) setTimeout(() => void removeImage(old), OLD_IMAGE_GRACE_MS).unref();
        return key;
    })().catch(error => {
        logger.error('Could not render fogged map', { mapId: map.id, error });
        return null;
    }).finally(() => { if (rendering.get(map.id)?.work === work) rendering.delete(map.id); });
    rendering.set(map.id, { version: Number(map.fogVersion ?? 0), work });
    return work;
}
