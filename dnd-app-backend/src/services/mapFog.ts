import { createHash } from 'crypto';
import type { Pool } from 'mysql2/promise';
import sharp from 'sharp';
import { lightAlpha, NOTHING_SEEN, seenLayers, type Seen } from './sightRaster';
import { viewSees, type FogMask, type MapFogMode } from '@tavern/shared';
import { withTransaction, type Queryable } from '../db';
import { notFound } from '../httpError';
import logger from '../logger';
import { removeImage, storage } from './images';

/**
 * Kriegsnebel einer Karte, drei Ebenen als kleine PNGs (graue Fläche, Deckkraft = gesetzt), jede Änderung erhöht `version`:
 * - `mask`: Nebel; durchsichtig = vom DM aufgedeckt („sichtbar“, auch ohne Sicht einer Figur),
 * - `explored`: erkundet (Karte zu sehen, Markierungen des DM nicht) – malt der DM oder entsteht aus der Sicht der Figuren,
 * - `locked`: gesperrt (bleibt für Spieler Nebel, auch wenn eine Figur hinsieht).
 * Jede Stelle hat genau einen dieser Zustände; die Pinsel-Arten setzen die Ebenen passend (`LAYER_OPS`).
 * Dazu, unabhängig davon, `dark`: dunkle Bereiche (Licht; sonst ist alles hell), gemalt mit den Pinseln `dark` und `bright`.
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
export interface FogLayers { mask: Buffer; explored: Buffer | null; locked: Buffer | null; dark: Buffer | null }
export interface FogState extends FogLayers { version: number }

type LayerOp = 'set' | 'clear' | null;
/** Was ein Pinsel mit den Ebenen macht (null = unverändert). */
const LAYER_OPS: Record<MapFogMode, Record<keyof FogLayers, LayerOp>> = {
    cover: { mask: 'set', explored: 'clear', locked: 'clear', dark: null },
    reveal: { mask: 'clear', explored: null, locked: 'clear', dark: null },
    explore: { mask: 'set', explored: 'set', locked: 'clear', dark: null },
    lock: { mask: 'set', explored: 'clear', locked: 'set', dark: null },
    dark: { mask: null, explored: null, locked: null, dark: 'set' },
    bright: { mask: null, explored: null, locked: null, dark: 'clear' },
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
    const [mask, explored, locked, dark] = await Promise.all([
        applyOp(layers.mask, ops.mask, shape, width, height),
        applyOp(layers.explored, ops.explored, shape, width, height),
        applyOp(layers.locked, ops.locked, shape, width, height),
        applyOp(layers.dark, ops.dark, shape, width, height),
    ]);
    return { mask: mask!, explored, locked, dark };
}

/** Pinselstrich auf alle Ebenen anwenden. */
export const applyFogLayers = (layers: FogLayers, stroke: FogStroke) => applyOverlay(layers, stroke.mode, (w, h) => strokeSvg(w, h, stroke));

/** Ganze Karte in einen Zustand setzen. */
export const fillFogLayers = (layers: FogLayers, mode: MapFogMode) =>
    applyOverlay(layers, mode, (w, h) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="rgb(${FOG_COLOR.r},${FOG_COLOR.g},${FOG_COLOR.b})"/></svg>`));

/** Nur die Nebel-Ebene: verdecken malt Nebel, aufdecken radiert ihn (ältere Aufrufer und Tests). */
export async function applyFogStroke(mask: Buffer, stroke: FogStroke): Promise<Buffer> {
    return (await applyFogLayers({ mask, explored: null, locked: null, dark: null }, stroke)).mask;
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
    forgetFog(mapId);
}

const decodeLayer = (value: unknown) => (value ? Buffer.from(String(value), 'base64') : null);
const rowToState = (row: any): FogState => ({
    version: Number(row.version),
    mask: Buffer.from(String(row.mask), 'base64'),
    explored: decodeLayer(row.explored),
    locked: decodeLayer(row.locked),
    dark: decodeLayer(row.dark),
});

export async function loadFog(db: Queryable, mapId: string): Promise<FogState | null> {
    const [rows]: any = await db.execute('SELECT mask, explored, locked, dark, version FROM MapFog WHERE mapId = ?', [mapId]);
    return rows[0] ? rowToState(rows[0]) : null;
}

const saveState = (db: Queryable, mapId: string, state: FogState) => db.execute(
    'UPDATE MapFog SET mask = ?, version = ?, explored = ?, locked = ?, dark = ? WHERE mapId = ?',
    [state.mask.toString('base64'), state.version, state.explored?.toString('base64') ?? null, state.locked?.toString('base64') ?? null, state.dark?.toString('base64') ?? null, mapId]);

/** Änderungen am Nebel einer Karte nacheinander (ein Prozess). */
const queues = new Map<string, Promise<unknown>>();
function inOrder<T>(mapId: string, work: () => Promise<T>): Promise<T> {
    const result = (queues.get(mapId) ?? Promise.resolve()).then(work, work);
    const tail = result.catch(() => undefined).finally(() => { if (queues.get(mapId) === tail) queues.delete(mapId); });
    queues.set(mapId, tail);
    return result;
}

/** Ebenen ändern; die Zeile ist dabei gesperrt, damit gleichzeitige Striche nicht verloren gehen. */
export const changeFog = (pool: Pool, mapId: string, change: (layers: FogLayers) => Promise<FogLayers>): Promise<FogState> => inOrder(mapId, async () => {
    await saveExplored(mapId);
    const state = await withTransaction(pool, async connection => {
        const [rows]: any = await connection.execute('SELECT mask, explored, locked, dark, version FROM MapFog WHERE mapId = ? FOR UPDATE', [mapId]);
        if (!rows[0]) throw notFound('This map has no fog.');
        const current = rowToState(rows[0]);
        const next = { ...(await change(current)), version: current.version + 1 };
        await saveState(connection, mapId, next);
        return next;
    });
    remember(mapId, await decodeAlpha(state));
    return state;
});

// ----------------------------------------------------------------------------- Rohdaten der Ebenen

/** Deckkraft einer Ebene als Rohdaten (1 Byte je Pixel), in Maskengröße; null = leer. */
async function alphaOf(png: Buffer | null, width: number, height: number): Promise<Buffer | null> {
    if (!png) return null;
    return sharp(png).ensureAlpha().resize({ width, height, fit: 'fill' }).extractChannel(3).raw().toBuffer();
}

export interface FogAlpha { version: number; width: number; height: number; mask: Buffer; explored: Buffer | null; locked: Buffer | null; dark: Buffer | null }

async function decodeAlpha(state: FogState): Promise<FogAlpha> {
    const { data: mask, info } = await sharp(state.mask).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
    const [explored, locked, dark] = await Promise.all([alphaOf(state.explored, info.width, info.height), alphaOf(state.locked, info.width, info.height), alphaOf(state.dark, info.width, info.height)]);
    return { version: state.version, width: info.width, height: info.height, mask, explored, locked, dark };
}

/** Rohdaten als graue Fläche mit dieser Deckkraft. */
function alphaImage(alpha: Uint8Array, width: number, height: number) {
    // Grau + Deckkraft statt RGBA: halb so viele Daten, mit schneller Kompression reicht das für jeden Erkundungsschritt
    const pixels = Buffer.alloc(width * height * 2, FOG_COLOR.g);
    for (let i = 0; i < width * height; i++) pixels[i * 2 + 1] = alpha[i];
    return sharp(pixels, { raw: { width, height, channels: 2 } });
}
/** Zum Speichern. */
const alphaPng = (alpha: Uint8Array, width: number, height: number): Promise<Buffer> => alphaImage(alpha, width, height).png({ compressionLevel: 2 }).toBuffer();
/** Für die Browser: geht beim Ziehen mehrmals je Sekunde hinaus; verlustfreies WebP ist ein Drittel so groß wie PNG. */
const alphaWebp = (alpha: Uint8Array, width: number, height: number): Promise<Buffer> => alphaImage(alpha, width, height).webp({ lossless: true, effort: 1 }).toBuffer();
/** Bild aus `playerFogImage`, `dimImage`, `exploredImage` als Data-URI. */
export const webpUri = (image: Buffer): string => `data:image/webp;base64,${image.toString('base64')}`;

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

/** Maske des Nebels für Spieler (PNG). */
export async function playerFogPng(state: FogState): Promise<Buffer> {
    if (!state.explored && !state.locked) return state.mask;
    return playerFogImage(await decodeAlpha(state));
}

/** Nebel der Spieler je Stand nur einmal rechnen (Kacheln, Maske und Abdunkelung brauchen ihn). */
const playerMasks = new WeakMap<FogAlpha, FogMask>();
export function playerFogMask(alpha: FogAlpha): FogMask {
    let mask = playerMasks.get(alpha);
    if (!mask) {
        mask = { width: alpha.width, height: alpha.height, data: playerFogAlpha(alpha) };
        playerMasks.set(alpha, mask);
    }
    return mask;
}
const playerImages = new WeakMap<FogAlpha, Promise<Buffer>>();
export function playerFogImage(alpha: FogAlpha): Promise<Buffer> {
    let image = playerImages.get(alpha);
    if (!image) {
        image = alphaWebp(playerFogMask(alpha).data as Uint8Array, alpha.width, alpha.height);
        playerImages.set(alpha, image);
    }
    return image;
}

/** Sicht je Stand und Betrachter nur einmal rechnen (Abdunkelung und Licht brauchen dieselbe). */
const layerCache = new WeakMap<FogAlpha, WeakMap<Seen, ReturnType<typeof seenLayers>>>();
function layersOf(alpha: FogAlpha, seen: Seen) {
    let known = layerCache.get(alpha);
    if (!known) { known = new WeakMap(); layerCache.set(alpha, known); }
    let layers = known.get(seen);
    if (!layers) { layers = seenLayers(seen, alpha.dark, alpha.width, alpha.height); known.set(seen, layers); }
    return layers;
}

/** Gerade sichtbar für einen Betrachter (0–255): nicht gesperrt und (vom DM aufgedeckt oder in Sicht). */
function visibleAlpha(alpha: FogAlpha, seen: Seen): Uint8Array {
    const { mask, locked } = alpha;
    const sight = seen.views.length ? layersOf(alpha, seen).seen : null;
    const visible = new Uint8Array(alpha.width * alpha.height);
    for (let i = 0; i < visible.length; i++) {
        const open = Math.max(255 - mask[i], sight ? sight[i] : 0);
        visible[i] = locked ? Math.min(255 - locked[i], open) : open;
    }
    return visible;
}

/**
 * Erkundet, aber gerade nicht sichtbar (abgedunkelt; Markierungen fehlen dort) für einen Betrachter mit dieser Sicht.
 * null = nichts abgedunkelt.
 */
export async function dimPng(state: FogState, seen: Seen): Promise<Buffer | null> {
    return dimImage(await decodeAlpha(state), seen);
}

export async function dimImage(alpha: FogAlpha, seen: Seen): Promise<Buffer | null> {
    const fog = playerFogMask(alpha).data;
    const visible = visibleAlpha(alpha, seen);
    const dim = new Uint8Array(alpha.width * alpha.height);
    let any = false;
    for (let i = 0; i < dim.length; i++) {
        // Rest zwischen Nebel und Sichtbarem (weiche Kanten teilen sich auf, statt doppelt zu zählen)
        dim[i] = Math.max(0, 255 - fog[i] - visible[i]);
        if (dim[i] > 16) any = true;
    }
    return any ? alphaWebp(dim, alpha.width, alpha.height) : null;
}

/**
 * Licht für einen Spieler (beides null ohne dunkle Bereiche): `gray` = dunkle Bereiche ohne Farben (nur mit Dunkelsicht gesehen,
 * vom DM aufgedeckt oder erkundet, nicht beleuchtet), `gold` = dunkle Bereiche, die eine Lichtquelle gerade sichtbar erhellt.
 * Im Dämmerlicht gehen beide ineinander über.
 */
export async function shadeImages(alpha: FogAlpha, seen: Seen): Promise<{ gray: Buffer | null; gold: Buffer | null }> {
    const { dark, width, height } = alpha;
    if (!dark) return { gray: null, gold: null };
    const fog = playerFogMask(alpha).data;
    const visible = visibleAlpha(alpha, seen);
    const color = seen.views.length ? layersOf(alpha, seen).color : null;
    const light = seen.lit.length ? lightAlpha(seen.lit, width, height) : null;
    const gray = new Uint8Array(width * height);
    const gold = new Uint8Array(width * height);
    let anyGray = false, anyGold = false;
    for (let i = 0; i < gray.length; i++) {
        const d = dark[i];
        if (!d) continue;
        const lit = light ? Math.min(visible[i], light[i]) : 0;
        const colored = Math.max(lit, color ? color[i] : 0);
        gray[i] = Math.round((255 - fog[i]) * d * (255 - colored) / 65025);
        gold[i] = Math.round(lit * d / 255);
        if (gray[i] > 8) anyGray = true;
        if (gold[i] > 8) anyGold = true;
    }
    const [grayImage, goldImage] = await Promise.all([anyGray ? alphaWebp(gray, width, height) : null, anyGold ? alphaWebp(gold, width, height) : null]);
    return { gray: grayImage, gold: goldImage };
}

/** Licht in dunklen Bereichen für den DM (ohne Rücksicht auf Sicht und Nebel); null = nichts beleuchtet. */
export async function litImage(alpha: Pick<FogAlpha, 'width' | 'height' | 'dark'>, seen: Pick<Seen, 'lit'>): Promise<Buffer | null> {
    const { dark, width, height } = alpha;
    if (!dark || seen.lit.length === 0) return null;
    const light = lightAlpha(seen.lit, width, height);
    const result = new Uint8Array(width * height);
    let any = false;
    for (let i = 0; i < result.length; i++) {
        result[i] = Math.round(light[i] * dark[i] / 255);
        if (result[i] > 8) any = true;
    }
    return any ? alphaWebp(result, width, height) : null;
}

/**
 * Gesehenes zu „erkundet“ hinzufügen (nicht in gesperrten Stellen). Der neue Stand gilt sofort (im Arbeitsspeicher) und wird kurz
 * danach gespeichert: beim Ziehen einer Figur käme sonst je Schritt ein Datenbankzugriff dazu. Liefert den neuen Stand
 * (Version + 1), wenn wirklich Neues dazukam, sonst null.
 */
export const exploreFog = (pool: Pool, mapId: string, seen: Seen): Promise<FogAlpha | null> => inOrder(mapId, async () => {
    if (seen.views.length === 0) return null;
    let alpha = alphaCache.get(mapId);
    if (!alpha) {
        const state = await loadFog(pool, mapId);
        if (!state) return null;
        alpha = await decodeAlpha(state);
    }
    const { width, height, mask, explored, locked } = alpha;
    const sight = seenLayers(seen, alpha.dark, width, height).seen;
    const next = Buffer.from(explored ?? new Uint8Array(width * height));
    let changed = 0;
    for (let i = 0; i < next.length; i++) {
        if (!sight[i]) continue;
        // Nur, was noch Nebel ist (vom DM Aufgedecktes muss nicht erkundet werden)
        const value = Math.min(sight[i], locked ? 255 - locked[i] : 255, mask[i]);
        if (value > next[i] + 32) changed++;
        if (value > next[i]) next[i] = value;
    }
    if (changed === 0) return null;
    const result: FogAlpha = { ...alpha, explored: next, version: alpha.version + 1 };
    const open = unsaved.get(mapId);
    unsaved.set(mapId, {
        pool, alpha: result, savedVersion: open?.savedVersion ?? alpha.version,
        timer: open?.timer ?? setTimeout(() => void flushFog(mapId), SAVE_DELAY_MS).unref(),
    });
    remember(mapId, result);
    return result;
});

/** Erkundetes, das noch nicht in der Datenbank steht. `savedVersion` = Version dort. */
const unsaved = new Map<string, { pool: Pool; alpha: FogAlpha; savedVersion: number; timer: NodeJS.Timeout }>();
/** Höchstens so viel Erkundetes ginge bei einem Absturz verloren. */
const SAVE_DELAY_MS = 1_000;

/** Nur innerhalb von `inOrder` aufrufen. */
async function saveExplored(mapId: string): Promise<void> {
    const open = unsaved.get(mapId);
    if (!open) return;
    clearTimeout(open.timer);
    unsaved.delete(mapId);
    const { alpha, pool, savedVersion } = open;
    const explored = (await alphaPng(alpha.explored!, alpha.width, alpha.height)).toString('base64');
    const [result]: any = await pool.execute('UPDATE MapFog SET explored = ?, version = ? WHERE mapId = ? AND version = ?', [explored, alpha.version, mapId, savedVersion]);
    // Jemand anderes hat die Zeile geändert (oder die Karte ist weg): die Datenbank gilt, Gesehenes kommt mit dem nächsten Schritt wieder
    if (!result?.affectedRows) {
        logger.warn('Fog changed outside of this process, reloading it', { mapId });
        alphaCache.delete(mapId);
    }
}

/** Erkundetes jetzt speichern (vor allem, was den Nebel aus der Datenbank liest). */
export const flushFog = (mapId: string): Promise<void> => (unsaved.has(mapId) || queues.has(mapId)
    ? inOrder(mapId, () => saveExplored(mapId)).catch(error => { logger.error('Could not save explored fog', { mapId, error }); })
    : Promise.resolve());

/** Beim Herunterfahren: alles Offene speichern. */
export const flushAllFog = async (): Promise<void> => { await Promise.all([...unsaved.keys()].map(flushFog)); };

/** Gemerkten Nebel verwerfen (Karte gelöscht oder Nebel neu angelegt). */
export function forgetFog(mapId: string): void {
    clearTimeout(unsaved.get(mapId)?.timer);
    unsaved.delete(mapId);
    alphaCache.delete(mapId);
}

/** Version des Nebels: der gemerkte Stand kann der Datenbank kurz voraus sein. */
export const fogVersionOf = (mapId: string, saved: number | null | undefined): number => Math.max(Number(saved ?? 0), unsaved.get(mapId)?.alpha.version ?? 0);

/** Was die Figuren wirklich sehen (für den DM). */
export const seenImage = (alpha: FogAlpha, seen: Seen): Promise<Buffer> => alphaWebp(layersOf(alpha, seen).seen, alpha.width, alpha.height);

/** Ebene „dunkel“ (für den DM). */
export const darkImage = (alpha: FogAlpha): Promise<Buffer | null> => (alpha.dark ? alphaWebp(alpha.dark, alpha.width, alpha.height) : Promise.resolve(null));

/** Ebene „erkundet“ (für den DM). */
export const exploredImage = (alpha: FogAlpha): Promise<Buffer | null> => (alpha.explored ? alphaWebp(alpha.explored, alpha.width, alpha.height) : Promise.resolve(null));

// ----------------------------------------------------------------------------- Was Spieler sehen

/** Entpackte Ebenen der zuletzt benutzten Karten (Spieler fragen Markierungen oft ab). */
const alphaCache = new Map<string, FogAlpha>();
/** Stand merken (nach jeder Änderung und beim Laden); ein älterer verdrängt nie einen neueren. */
function remember(mapId: string, alpha: FogAlpha): void {
    const known = alphaCache.get(mapId);
    if (known && known.version > alpha.version) return;
    alphaCache.delete(mapId);
    alphaCache.set(mapId, alpha);
    if (alphaCache.size > 20) {
        // Noch nicht Gespeichertes bleibt
        const oldest = [...alphaCache.keys()].find(id => !unsaved.has(id));
        if (oldest) alphaCache.delete(oldest);
    }
}

/**
 * Aktueller Stand ohne Kenntnis der Version (Auslieferung der Kacheln). Alle Änderungen laufen durch diesen Prozess und stehen
 * sofort im Speicher; sicherheitshalber wird die Version alle paar Sekunden mit der Datenbank verglichen.
 */
const checkedAt = new Map<string, number>();
const CHECK_INTERVAL_MS = 15_000;
export async function currentFog(db: () => Promise<Queryable>, mapId: string): Promise<FogAlpha | null> {
    const known = alphaCache.get(mapId);
    if (known && Date.now() - (checkedAt.get(mapId) ?? 0) < CHECK_INTERVAL_MS) return known;
    const pool = await db();
    const [rows]: any = await pool.execute('SELECT version FROM MapFog WHERE mapId = ?', [mapId]);
    if (!rows[0]) return null;
    const alpha = await fogAlpha(pool, { id: mapId, imageKey: null, fog: 1, fogVersion: Math.max(Number(rows[0].version), alphaCache.get(mapId)?.version ?? 0) });
    checkedAt.set(mapId, Date.now());
    if (checkedAt.size > 200) checkedAt.delete(checkedAt.keys().next().value!);
    return alpha;
}

export interface FogMap { id: string; imageKey: string | null; fog: number; fogVersion: number | null }

/** Ebenen einer Karte als Rohdaten (zwischengespeichert je Version); null = kein Nebel gespeichert. */
export async function fogAlpha(db: Queryable, map: FogMap): Promise<FogAlpha | null> {
    let alpha = alphaCache.get(map.id);
    if (!alpha || alpha.version < Number(map.fogVersion)) {
        const fog = await loadFog(db, map.id);
        if (!fog) return null;
        alpha = await decodeAlpha(fog);
        remember(map.id, alpha);
    }
    return alpha;
}

export interface FogView {
    /** Für Spieler Nebel (nie gesehen oder gesperrt): dort fehlt auch das Kartenbild. */
    fogged: (x: number, y: number) => boolean;
    /** Sichtbar (alles zu sehen); mit `radius` (Anteil der Breite): irgendein Teil des Kreises; `height` (Meter) = so hoch ist, was dort steht. */
    visible: (x: number, y: number, radius?: number, height?: number) => boolean;
}

const ALL_FOG: FogView = { fogged: () => true, visible: () => false };

/** Sicht eines Betrachters: Ebenen und was seine Figuren sehen. */
export function fogView(alpha: FogAlpha | null, seen: Seen = NOTHING_SEEN): FogView {
    if (!alpha) return ALL_FOG;
    const { width, height, mask, explored, locked, dark } = alpha;
    const index = (x: number, y: number) =>
        Math.min(height - 1, Math.max(0, Math.floor(y * height))) * width + Math.min(width - 1, Math.max(0, Math.floor(x * width)));
    const inSight = (x: number, y: number, tall = 0) => {
        const inDark = !!dark && dark[index(x, y)] > 127;
        return seen.views.some(view => viewSees(view, seen.lit, x, y, tall, inDark, seen.aspect));
    };
    const visibleAt = (x: number, y: number, tall: number) => {
        const i = index(x, y);
        if (locked && locked[i] > 127) return false;
        return mask[i] <= 127 || inSight(x, y, tall);
    };
    return {
        fogged: (x, y) => {
            const i = index(x, y);
            if (locked && locked[i] > 127) return true;
            return mask[i] > 127 && !(explored && explored[i] > 127) && !inSight(x, y);
        },
        visible: (x, y, radius = 0, tall = 0) => {
            if (visibleAt(x, y, tall)) return true;
            for (const r of radius ? [radius * 0.5, radius] : []) for (let i = 0; i < 12; i++) {
                const angle = i * Math.PI / 6;
                if (visibleAt(x + Math.cos(angle) * r, y + Math.sin(angle) * r * width / height, tall)) return true;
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
export function foggedImageKey(db: Queryable, map: FogMap, prefix: string, preview = false): Promise<string | null> {
    const running = rendering.get(map.id);
    if (running) return Number(map.fogVersion ?? 0) <= running.version ? running.work : running.work.then(() => foggedImageKey(db, map, prefix, preview));
    const work = (async () => {
        await flushFog(map.id);
        const [rows]: any = await db.execute('SELECT version, renderedKey, renderedFor FROM MapFog WHERE mapId = ?', [map.id]);
        if (!rows[0] || !map.imageKey) return null;
        if (rows[0].renderedKey && rows[0].renderedFor === `${rows[0].version}:${map.imageKey}`) return String(rows[0].renderedKey);
        const [fog, image] = await Promise.all([loadFog(db, map.id), storage.read(map.imageKey, preview ? 'thumb' : 'full')]);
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

/** Verzögerte Vorschaubilder je Karte. */
const previews = new Map<string, ReturnType<typeof setTimeout>>();
const PREVIEW_DELAY_MS = 2_000;

/**
 * Kleine Vorschau mit Nebel (Kartenauswahl) für Karten mit Kacheln. Wartet nicht: Solange sich der Nebel ändert, bleibt die vorige
 * Vorschau, die neue entsteht, wenn kurz Ruhe ist, und wird über `onReady` gemeldet.
 */
export async function foggedPreviewKey(db: Queryable, map: FogMap, prefix: string, onReady: () => void): Promise<string | null> {
    const [rows]: any = await db.execute('SELECT version, renderedKey, renderedFor FROM MapFog WHERE mapId = ?', [map.id]);
    const row = rows[0];
    if (!row || !map.imageKey) return null;
    // Noch keine oder eine vom vorigen Kartenbild: gleich rechnen (aus der Vorschau geht das schnell)
    if (!row.renderedKey || !String(row.renderedFor ?? '').endsWith(`:${map.imageKey}`)) return foggedImageKey(db, map, prefix, true);
    if (row.renderedFor !== `${row.version}:${map.imageKey}`) {
        clearTimeout(previews.get(map.id));
        const timer = setTimeout(() => {
            previews.delete(map.id);
            void foggedImageKey(db, { ...map, fogVersion: Number.MAX_SAFE_INTEGER }, prefix, true).then(key => { if (key) onReady(); });
        }, PREVIEW_DELAY_MS);
        timer.unref();
        previews.set(map.id, timer);
    }
    return String(row.renderedKey);
}
