import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import sharp from 'sharp';
import {
    MAP_TILE_SIZE, MAX_MAP_EDGE, MAX_MAP_PIXELS, TILE_CLOSED, TILE_OPEN, fogTileState, isTile, tileLevelScale,
    type FogMask, type MapTileSet,
} from '@tavern/shared';
import { config } from '../config';
import type { Queryable } from '../db';
import { HttpError, badRequest } from '../httpError';
import logger from '../logger';
import { IMAGE_PRESETS, storage } from './images';
import { publish } from './liveBus';
import { assertValidKey, mapFilePath } from './storage';

/**
 * Karten in Originalgröße: Die hochgeladene Datei bleibt unverändert liegen (`<schlüssel>.orig`), daraus entstehen Kacheln
 * (`<schlüssel>.tiles/<stufe>/<x>_<y>.webp`) und die üblichen Varianten (Übersicht bis 4096 px, Vorschau). Der Browser lädt nur die
 * sichtbaren Kacheln. Für Spieler mit Nebel prüft der Server jede Kachel: ganz Verdecktes gibt es nicht, am Nebelrand wird der Nebel
 * eingerechnet, ganz Freies kommt direkt von der Platte. Verdecktes verlässt den Server also nie.
 */

// Windows: geöffnete Dateien im sharp-Cache ließen sich nicht verschieben oder löschen
sharp.cache({ files: 0 });

const FOG_COLOR = [107, 110, 116] as const;
/** Formate, die als Original bleiben dürfen (alles andere rechnet der Browser vorher in WebP um). */
const ORIGINAL_FORMATS = new Set(['jpeg', 'png', 'webp', 'heif', 'tiff', 'gif']);
const UPLOAD_TTL_MS = 60 * 60_000;
const uploadRoot = path.join(config.uploadDir, 'tmp-maps');
const limits = { limitInputPixels: MAX_MAP_PIXELS } as const;

/** In `Maps.tiles` gespeichert. */
export interface StoredTiles extends MapTileSet { bytes: number; originalBytes: number }

export function parseTiles(raw: unknown): StoredTiles | null {
    if (!raw) return null;
    try {
        const value = typeof raw === 'string' ? JSON.parse(raw) : raw as any;
        return value && value.levels > 0 && value.width > 0 && value.height > 0 ? value as StoredTiles : null;
    } catch {
        return null;
    }
}

// ----------------------------------------------------------------------------- Hochladen

interface PendingUpload { file: string; username: string; campaignId: string; at: number }
const uploads = new Map<string, PendingUpload>();

/** Liegen gebliebene Uploads entfernen (nie gespeichert, Neustart). */
async function cleanUploads(): Promise<void> {
    const now = Date.now();
    for (const [id, upload] of uploads) if (now - upload.at > UPLOAD_TTL_MS) uploads.delete(id);
    const known = new Set([...uploads.values()].map(u => path.basename(u.file)));
    for (const name of await fs.readdir(uploadRoot).catch(() => [] as string[])) {
        const file = path.join(uploadRoot, name);
        const stat = await fs.stat(file).catch(() => null);
        if (stat && !known.has(name) && now - stat.mtimeMs > UPLOAD_TTL_MS) await fs.rm(file, { force: true }).catch(() => undefined);
    }
}

/** Datei entgegennehmen, ohne sie im Speicher zu halten; geprüft wird Größe, Format und Maße. */
export async function receiveUpload(body: Readable, declaredBytes: number, owner: { username: string; campaignId: string }) {
    const maxBytes = config.mapUploadMb * 1024 * 1024;
    const tooLarge = () => new HttpError(413, `The map image can be at most ${config.mapUploadMb} MB.`);
    if (declaredBytes > maxBytes) throw tooLarge();
    await fs.mkdir(uploadRoot, { recursive: true });
    void cleanUploads();
    const id = randomUUID();
    const file = path.join(uploadRoot, id);
    let bytes = 0;
    const counter = new Transform({
        transform(chunk, _encoding, done) {
            bytes += chunk.length;
            if (bytes > maxBytes) done(tooLarge());
            else done(null, chunk);
        },
    });
    try {
        await pipeline(body, counter, createWriteStream(file));
        const meta = await sharp(file, limits).metadata().catch(() => null);
        if (!meta?.width || !meta.height || !ORIGINAL_FORMATS.has(String(meta.format))) throw badRequest('This image format cannot be used for maps.');
        if (Math.max(meta.width, meta.height) > MAX_MAP_EDGE || meta.width * meta.height > MAX_MAP_PIXELS) {
            throw badRequest(`The map image can be at most ${MAX_MAP_EDGE} px long and ${MAX_MAP_PIXELS / 1_000_000} megapixels.`);
        }
        uploads.set(id, { file, ...owner, at: Date.now() });
        // Hochkant gespeicherte Fotos (EXIF) liegen nach dem Drehen quer
        const turned = (meta.orientation ?? 1) >= 5;
        return { uploadId: id, width: turned ? meta.height : meta.width, height: turned ? meta.width : meta.height, bytes };
    } catch (error) {
        await fs.rm(file, { force: true }).catch(() => undefined);
        throw error;
    }
}

async function hashFile(file: string): Promise<string> {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
    return hash.digest('hex').slice(0, 16);
}

/** Hochgeladenes Original übernehmen: Übersicht und Vorschau rechnen, Datei ablegen. Liefert den Bildschlüssel. */
export async function adoptUpload(uploadId: string, owner: { username: string; campaignId: string }, prefix: string): Promise<string> {
    const upload = uploads.get(uploadId);
    if (!upload || upload.username !== owner.username || upload.campaignId !== owner.campaignId) throw badRequest('The uploaded image is no longer available. Please upload it again.');
    uploads.delete(uploadId);
    const key = `${prefix}-${await hashFile(upload.file)}`;
    assertValidKey(key);
    const preset = IMAGE_PRESETS.map;
    // Vorschau aus der Übersicht, damit das große Original nur einmal gelesen wird
    const full = await sharp(upload.file, limits).rotate().resize({ width: preset.full, height: preset.full, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
    const thumb = await sharp(full).resize({ width: preset.thumb, height: preset.thumb, fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
    await storage.put(key, { full, thumb });
    await fs.rename(upload.file, mapFilePath(key, 'orig'));
    return key;
}

// ----------------------------------------------------------------------------- Kacheln schneiden

async function directorySize(dir: string): Promise<number> {
    let sum = 0;
    for (const entry of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
        if (entry.isFile()) sum += (await fs.stat(path.join(entry.parentPath, entry.name))).size;
    }
    return sum;
}

/** Kacheln aus dem Original schneiden, ohne Original (ältere Karten) aus der Übersicht. null = keine Bilddatei da. */
export async function buildTiles(key: string): Promise<StoredTiles | null> {
    const original = mapFilePath(key, 'orig');
    const originalStat = await fs.stat(original).catch(() => null);
    const source = originalStat ? original : mapFilePath(key, 'webp');
    if (!originalStat && !await fs.stat(source).catch(() => null)) return null;
    const meta = await sharp(source, limits).metadata();
    const turned = (meta.orientation ?? 1) >= 5;
    const [width, height] = turned ? [meta.height!, meta.width!] : [meta.width!, meta.height!];
    // Erst in einen Nebenordner, damit nie ein halber Satz ausgeliefert wird
    const temp = `${mapFilePath(key, 'tiles')}-${randomUUID().slice(0, 8)}`;
    const target = mapFilePath(key, 'tiles');
    try {
        await sharp(source, limits).rotate().webp({ quality: 90, effort: 2 })
            .tile({ size: MAP_TILE_SIZE, overlap: 0, depth: 'onetile', layout: 'dz', container: 'fs' })
            .toFile(`${temp}.dz`);
        const made = `${temp}_files`;
        const levels = (await fs.readdir(made)).filter(name => /^\d+$/.test(name)).length;
        const bytes = await directorySize(made);
        await fs.rm(target, { recursive: true, force: true });
        await fs.rename(made, target);
        return { width, height, size: MAP_TILE_SIZE, levels, bytes, originalBytes: originalStat?.size ?? 0 };
    } finally {
        await fs.rm(`${temp}.dz`, { force: true }).catch(() => undefined);
        await fs.rm(`${temp}_files`, { recursive: true, force: true }).catch(() => undefined);
    }
}

/** Nacheinander schneiden, damit mehrere große Karten den Server nicht gleichzeitig belasten. */
let queue: Promise<void> = Promise.resolve();
const queued = new Set<string>();

/**
 * Kacheln einer Karte im Hintergrund schneiden (nach dem Hochladen und einmalig für ältere Karten) und danach melden. Bis dahin
 * zeigt der Browser das bisherige Bild.
 */
export function queueTiles(db: Queryable, map: { id: string; imageKey: string | null }, campaignId: string, dmOnly: boolean): Promise<void> {
    const key = map.imageKey;
    if (!key || queued.has(key)) return queue;
    queued.add(key); // bleibt stehen: Fehlgeschlagenes wird erst nach einem Neustart wieder versucht
    queue = queue.then(async () => {
        try {
            const started = Date.now();
            const tiles = await buildTiles(key);
            if (!tiles) return;
            await db.execute('UPDATE Maps SET tiles = ? WHERE id = ? AND imageKey = ?', [JSON.stringify(tiles), map.id, key]);
            logger.info('Map tiles ready', { mapId: map.id, width: tiles.width, height: tiles.height, levels: tiles.levels, durationMs: Date.now() - started });
            publish(campaignId, [{ topic: 'maps', ...(dmOnly ? { dmOnly: true } : {}) }]);
        } catch (error) {
            logger.error('Could not build map tiles', { mapId: map.id, error });
        }
    });
    return queue;
}

// ----------------------------------------------------------------------------- Adressen

const signingKey = createHmac('sha256', config.jwtSecret).update('tavern-map-tiles').digest();
const DAY = 86_400;
/** `a` = alle Kacheln (DM, Karte ohne Nebel), `f` = Nebel beachten (Spieler). */
export type TileAccess = 'a' | 'f';
export interface TileTicket { access: TileAccess; key: string; grimoireId: string; mapId: string; exp: number }
const sign = (t: TileTicket) => createHmac('sha256', signingKey).update([t.access, t.key, t.grimoireId, t.mapId, t.exp].join('|')).digest('base64url');

/** Angaben für den Browser; `url` mit Platzhaltern `{z}`, `{x}`, `{y}`, `{v}` (Zustand des Nebels, `fogTileState`). */
export function tileInfo(baseUrl: string, tiles: StoredTiles, map: { id: string; imageKey: string }, grimoireId: string, access: TileAccess) {
    const ticket: TileTicket = { access, key: map.imageKey, grimoireId, mapId: map.id, exp: (Math.floor(Date.now() / 1000 / DAY) + 2) * DAY };
    const query = new URLSearchParams({ g: grimoireId, m: map.id, exp: String(ticket.exp), sig: sign(ticket) });
    return {
        width: tiles.width, height: tiles.height, size: tiles.size, levels: tiles.levels, fogged: access === 'f',
        url: `${baseUrl}/api/images/t/${access}/${map.imageKey}/{z}/{x}_{y}.webp?v={v}&${query}`,
    };
}

export function verifyTicket(ticket: TileTicket, sig: string): boolean {
    if (!Number.isInteger(ticket.exp) || ticket.exp < Date.now() / 1000) return false;
    const expected = Buffer.from(sign(ticket));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
}

// ----------------------------------------------------------------------------- Auslieferung

const tileFile = (key: string, level: number, x: number, y: number) => path.join(mapFilePath(key, 'tiles'), String(level), `${x}_${y}.webp`);
export const readTile = (key: string, level: number, x: number, y: number): Promise<Buffer | null> =>
    fs.readFile(tileFile(key, level, x, y)).catch(() => null);

/** Maße eines Satzes zur Adresse (aus der DB, je Schlüssel gemerkt – ein Schlüssel ändert seinen Inhalt nie). */
const setCache = new Map<string, MapTileSet>();
export async function tileSetOf(db: Queryable, mapId: string, key: string): Promise<MapTileSet | null> {
    const known = setCache.get(key);
    if (known) return known;
    const [rows]: any = await db.execute('SELECT tiles FROM Maps WHERE id = ? AND imageKey = ?', [mapId, key]);
    const set = parseTiles(rows[0]?.tiles);
    if (!set) return null;
    setCache.set(key, set);
    if (setCache.size > 500) setCache.delete(setCache.keys().next().value!);
    return set;
}

/**
 * Nebel in eine Kachel einrechnen. Die Deckkraft wird je Pixel aus der ganzen Maske interpoliert (nicht je Kachel), sonst wären an
 * den Kachelgrenzen Kanten zu sehen.
 */
export async function fogTile(tile: Buffer, mask: FogMask, set: MapTileSet, level: number, x: number, y: number): Promise<Buffer> {
    const { data, info } = await sharp(tile).flatten({ background: { r: FOG_COLOR[0], g: FOG_COLOR[1], b: FOG_COLOR[2] } }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const scale = tileLevelScale(set, level);
    const { width: mw, height: mh, data: alpha } = mask;
    // Spalten vorab: Maskenpixel links und Gewicht des rechten Nachbarn
    const left = new Int32Array(info.width);
    const weight = new Float32Array(info.width);
    for (let i = 0; i < info.width; i++) {
        const u = Math.min(mw - 1, Math.max(0, (x * set.size + i + 0.5) * scale / set.width * mw - 0.5));
        left[i] = Math.min(mw - 2, Math.floor(u));
        weight[i] = u - left[i];
    }
    let at = 0;
    for (let j = 0; j < info.height; j++) {
        const v = Math.min(mh - 1, Math.max(0, (y * set.size + j + 0.5) * scale / set.height * mh - 0.5));
        const top = Math.min(mh - 2, Math.floor(v));
        const wy = v - top;
        const row = top * mw;
        for (let i = 0; i < info.width; i++, at += 3) {
            const l = left[i];
            const wx = weight[i];
            const a = (alpha[row + l] * (1 - wx) + alpha[row + l + 1] * wx) * (1 - wy) + (alpha[row + mw + l] * (1 - wx) + alpha[row + mw + l + 1] * wx) * wy;
            if (a <= 0) continue;
            const f = a / 255;
            data[at] += (FOG_COLOR[0] - data[at]) * f;
            data[at + 1] += (FOG_COLOR[1] - data[at + 1]) * f;
            data[at + 2] += (FOG_COLOR[2] - data[at + 2]) * f;
        }
    }
    return sharp(data, { raw: { width: info.width, height: info.height, channels: 3 } }).webp({ quality: 86, effort: 1 }).toBuffer();
}

/** Gerechnete Randkacheln: alle Spieler sehen denselben Nebel, also reicht einmal rechnen. */
const rendered = new Map<string, Promise<Buffer | null>>();
const RENDERED_MAX = 800;

/** Kachel für Spieler. `state` = aktueller Zustand des Nebels, `tile` null = verdeckt oder nicht vorhanden. */
export async function playerTile(key: string, mask: FogMask, set: MapTileSet, level: number, x: number, y: number): Promise<{ state: string; tile: Buffer | null }> {
    const state = isTile(set, level, x, y) ? fogTileState(mask, set, level, x, y) : TILE_CLOSED;
    if (state === TILE_CLOSED) return { state, tile: null };
    if (state === TILE_OPEN) return { state, tile: await readTile(key, level, x, y) };
    const id = `${key}/${level}/${x}_${y}/${state}`;
    let work = rendered.get(id);
    if (work) rendered.delete(id); // wieder ans Ende (zuletzt benutzt)
    else {
        work = readTile(key, level, x, y).then(tile => (tile ? fogTile(tile, mask, set, level, x, y) : null));
        work.catch(() => rendered.delete(id));
    }
    rendered.set(id, work);
    if (rendered.size > RENDERED_MAX) rendered.delete(rendered.keys().next().value!);
    return { state, tile: await work };
}
