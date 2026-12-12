import { createHash } from 'crypto';
import type { Pool } from 'mysql2/promise';
import sharp from 'sharp';
import type { MapFogMode } from '@tavern/shared';
import { withTransaction, type Queryable } from '../db';
import { notFound } from '../httpError';
import logger from '../logger';
import { removeImage, storage } from './images';

/**
 * Kriegsnebel einer Karte. Gespeichert ist er als kleines PNG (`MapFog.mask`, graue Fläche, Deckkraft = Nebel),
 * jede Änderung erhöht `version`.
 *
 * Verdecktes verlässt den Server für Spieler nicht: Sie bekommen statt des Originals ein Bild mit eingerechnetem Nebel
 * (`foggedImageKey`, entsteht beim ersten Abruf nach einer Änderung), und Markierungen unter dem Nebel fehlen (`coveredAt`).
 * Im Zweifel (Maske oder Bild fehlt) gilt alles als verdeckt.
 */
const FOG_COLOR = { r: 107, g: 110, b: 116 };
/** Längste Kante der Maske bzw. des Bildes für Spieler (kleiner als das Original: entsteht bei jeder Änderung neu). */
const MASK_EDGE = 1024;
const FOGGED_EDGE = 3072;
/** So lange bleibt das vorige Bild liegen (offene Seiten laden es vielleicht noch). */
const OLD_IMAGE_GRACE_MS = 120_000;

export interface FogStroke { mode: MapFogMode; width: number; points: number[] }
export interface FogState { version: number; mask: Buffer }

const fullFog = (width: number, height: number) =>
    sharp({ create: { width, height, channels: 4, background: { ...FOG_COLOR, alpha: 1 } } }).png().toBuffer();

/** Strich in die Maske rechnen: verdecken malt Nebel, aufdecken radiert ihn. */
export async function applyFogStroke(mask: Buffer, stroke: FogStroke): Promise<Buffer> {
    const { width = 1, height = 1 } = await sharp(mask).metadata();
    let path = '';
    for (let i = 0; i + 1 < stroke.points.length; i += 2) {
        path += `${i === 0 ? 'M' : 'L'}${(stroke.points[i] * width).toFixed(1)} ${(stroke.points[i + 1] * height).toFixed(1)}`;
    }
    // Einzelner Klick: winzige Strecke, damit die runden Enden einen Punkt ergeben
    path += 'l0.1 0';
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><path d="${path}" fill="none" `
        + `stroke="rgb(${FOG_COLOR.r},${FOG_COLOR.g},${FOG_COLOR.b})" stroke-width="${(stroke.width * width).toFixed(1)}" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
    return sharp(mask).composite([{ input: Buffer.from(svg), blend: stroke.mode === 'cover' ? 'over' : 'dest-out' }]).png().toBuffer();
}

/** Alles verdecken oder alles aufdecken. */
export async function fillFog(mask: Buffer, mode: MapFogMode): Promise<Buffer> {
    const { width = 1, height = 1 } = await sharp(mask).metadata();
    return mode === 'cover' ? fullFog(width, height)
        : sharp({ create: { width, height, channels: 4, background: { ...FOG_COLOR, alpha: 0 } } }).png().toBuffer();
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

export async function loadFog(db: Queryable, mapId: string): Promise<FogState | null> {
    const [rows]: any = await db.execute('SELECT mask, version FROM MapFog WHERE mapId = ?', [mapId]);
    return rows[0] ? { version: Number(rows[0].version), mask: Buffer.from(String(rows[0].mask), 'base64') } : null;
}

/** Maske ändern; die Zeile ist dabei gesperrt, damit gleichzeitige Striche nicht verloren gehen. */
export function changeFog(pool: Pool, mapId: string, change: (mask: Buffer) => Promise<Buffer>): Promise<FogState> {
    return withTransaction(pool, async connection => {
        const [rows]: any = await connection.execute('SELECT mask, version FROM MapFog WHERE mapId = ? FOR UPDATE', [mapId]);
        if (!rows[0]) throw notFound('This map has no fog.');
        const mask = await change(Buffer.from(String(rows[0].mask), 'base64'));
        const version = Number(rows[0].version) + 1;
        await connection.execute('UPDATE MapFog SET mask = ?, version = ? WHERE mapId = ?', [mask.toString('base64'), version, mapId]);
        return { version, mask };
    });
}

// ----------------------------------------------------------------------------- Was Spieler sehen

interface Alpha { version: number; width: number; height: number; data: Buffer }
/** Entpackte Masken der zuletzt benutzten Karten (Spieler fragen Markierungen alle paar Sekunden ab). */
const alphaCache = new Map<string, Alpha>();

export interface FogMap { id: string; imageKey: string | null; fog: number; fogVersion: number | null }

/** Prüft, ob ein Punkt (0–1) der Karte unter Nebel liegt; mit `radius` (Anteil der Breite), ob ein ganzer Kreis verdeckt ist. */
export async function coveredAt(db: Queryable, map: FogMap): Promise<(x: number, y: number, radius?: number) => boolean> {
    if (!map.fog) return () => false;
    let alpha = alphaCache.get(map.id);
    if (!alpha || alpha.version !== Number(map.fogVersion)) {
        const fog = await loadFog(db, map.id);
        if (!fog) return () => true;
        const { data, info } = await sharp(fog.mask).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
        alpha = { version: fog.version, width: info.width, height: info.height, data };
        alphaCache.delete(map.id);
        alphaCache.set(map.id, alpha);
        if (alphaCache.size > 20) alphaCache.delete(alphaCache.keys().next().value!);
    }
    const { width, height, data } = alpha;
    const at = (x: number, y: number) => {
        const px = Math.min(width - 1, Math.max(0, Math.floor(x * width)));
        const py = Math.min(height - 1, Math.max(0, Math.floor(y * height)));
        return data[py * width + px] > 127;
    };
    return (x, y, radius = 0) => {
        if (!at(x, y)) return false;
        for (const r of radius ? [radius * 0.5, radius] : []) for (let i = 0; i < 12; i++) {
            const angle = i * Math.PI / 6;
            if (!at(x + Math.cos(angle) * r, y + Math.sin(angle) * r * width / height)) return false;
        }
        return true;
    };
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
        const variants = await renderFogged(image, fog.mask);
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
