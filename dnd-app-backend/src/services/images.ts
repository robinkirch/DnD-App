import { createHash, createHmac, timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import sharp from 'sharp';
import { config } from '../config';
import logger from '../logger';
import { assertValidKey, keySegment, storage, type ImageSize } from './storage';

/**
 * Bilder: Verarbeitung beim Speichern, Ablage als Dateien und signierte Bild-URLs.
 *
 * - Speichern: Data-URI → mit sharp zu **zwei WebP-Varianten** (`full` für die große Ansicht,
 *   `thumb` für Inventar, Crafting, Avatare) → Dateien unter `UPLOAD_DIR` (services/storage.ts).
 *   In der Datenbank steht nur der Schlüssel (`…Key`-Spalten), z. B. `grimoires/<g>/recipes/<id>-<hash>`.
 *   Der Hash im Schlüssel macht jedes neue Bild zu einer neuen Datei (Cache-sicher).
 * - Ausliefern: `GET /api/images/f/<key>.webp?exp=&sig=[&size=thumb]`. Die Signatur ersetzt das
 *   Bearer-Token (ein `<img>` kann keinen Header senden), gilt 24–48 h und ist innerhalb eines UTC-Tages gleich.
 *   `size=thumb` braucht keine eigene Signatur (gleiche Berechtigung).
 */

export type ImageKind = 'recipe' | 'monster' | 'note' | 'character' | 'campaign' | 'avatar' | 'map';

/** Maximale Kantenlänge je Bildart (Seitenverhältnis bleibt, nie vergrößert). */
export const IMAGE_PRESETS: Record<ImageKind, { full: number; thumb: number }> = {
    recipe: { full: 1024, thumb: 256 },
    monster: { full: 1024, thumb: 256 },
    note: { full: 1600, thumb: 320 },
    campaign: { full: 1600, thumb: 480 },
    character: { full: 512, thumb: 128 },
    avatar: { full: 512, thumb: 128 },
    /** Karten brauchen Details beim Zoomen. */
    map: { full: 4096, thumb: 480 },
};

/** Schlüssel-Präfix (ohne Hash) je Bildart. */
export const imageKeyPrefix = {
    recipe: (grimoireId: string, recipeId: string) => `grimoires/${keySegment(grimoireId)}/recipes/${keySegment(recipeId)}`,
    monster: (grimoireId: string, monsterId: string) => `grimoires/${keySegment(grimoireId)}/monsters/${keySegment(monsterId)}`,
    creature: (grimoireId: string, creatureId: string) => `grimoires/${keySegment(grimoireId)}/creatures/${keySegment(creatureId)}`,
    note: (grimoireId: string, noteId: string) => `grimoires/${keySegment(grimoireId)}/notes/${keySegment(noteId)}`,
    character: (grimoireId: string, userId: string) => `grimoires/${keySegment(grimoireId)}/characters/${keySegment(userId)}`,
    campaign: (campaignId: string) => `campaigns/${keySegment(campaignId)}/cover`,
    map: (grimoireId: string, mapId: string) => `grimoires/${keySegment(grimoireId)}/maps/${keySegment(mapId)}`,
    /** Benutzerbilder: zufällige ID statt Username (keine personenbezogenen Daten im Dateinamen). */
    avatar: (randomId: string) => `users/${keySegment(randomId)}`,
};

const signingKey = createHmac('sha256', config.jwtSecret).update('tavern-image-urls').digest();
const DAY = 86_400;

const sign = (key: string, exp: number) => createHmac('sha256', signingKey).update(`${key}/${exp}`).digest('base64url');

/** Basis-URL des Backends für absolute Bild-URLs (`PUBLIC_URL` oder aus dem Request). */
export function baseUrlOf(req: Request): string {
    return config.publicUrl || `${req.protocol}://${req.get('host')}`;
}

/** Erzeugt signierte Bild-URLs. Ohne Schlüssel (kein Bild) → null. */
export function imageUrlFactory(baseUrl: string) {
    const exp = (Math.floor(Date.now() / 1000 / DAY) + 2) * DAY; // Ende des Folgetags (UTC)
    return (key: string | null | undefined): string | null => {
        if (!key) return null;
        return `${baseUrl}/api/images/f/${key}.webp?exp=${exp}&sig=${sign(key, exp)}`;
    };
}

/** Prüft Signatur und Ablauf einer Bild-URL. */
export function verifyImageSignature(key: string, exp: number, sig: string): boolean {
    if (!Number.isInteger(exp) || exp < Date.now() / 1000) return false;
    const expected = Buffer.from(sign(key, exp));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Data-URI → beide Varianten speichern; liefert den neuen Schlüssel. Wirft bei unlesbaren Bildern. */
export async function storeDataUri(dataUri: string, prefix: string, kind: ImageKind): Promise<string> {
    return storeImageBuffer(Buffer.from(dataUri.replace(/^data:image\/[\w.+-]+;base64,/, ''), 'base64'), prefix, kind);
}

/**
 * Fertiges WebP (z. B. aus einem Monster-Paket, schon klein genug) unverändert als große Variante ablegen,
 * nur die Vorschau wird gerechnet; liefert den neuen Schlüssel.
 */
export async function storePreparedWebp(full: Buffer, prefix: string, kind: ImageKind): Promise<string> {
    const thumb = await sharp(full)
        .resize({ width: IMAGE_PRESETS[kind].thumb, height: IMAGE_PRESETS[kind].thumb, fit: sharp.fit.inside, withoutEnlargement: true })
        .webp({ quality: 75 })
        .toBuffer();
    const key = `${prefix}-${createHash('sha256').update(full).digest('hex').slice(0, 16)}`;
    assertValidKey(key);
    await storage.put(key, { full, thumb });
    return key;
}

/** Bilddaten → beide Varianten speichern; liefert den neuen Schlüssel. */
export async function storeImageBuffer(buffer: Buffer, prefix: string, kind: ImageKind): Promise<string> {
    const preset = IMAGE_PRESETS[kind];
    const render = (size: number, quality: number) => sharp(buffer)
        .rotate() // EXIF-Ausrichtung übernehmen
        .resize({ width: size, height: size, fit: sharp.fit.inside, withoutEnlargement: true })
        .webp({ quality })
        .toBuffer();
    const [full, thumb] = await Promise.all([render(preset.full, 82), render(preset.thumb, 75)]);
    const hash = createHash('sha256').update(full).digest('hex').slice(0, 16);
    const key = `${prefix}-${hash}`;
    assertValidKey(key);
    await storage.put(key, { full, thumb });
    return key;
}

/** Ergebnis der Bildverarbeitung beim Speichern. */
export type ImageUpdate = { action: 'keep' } | { action: 'set'; key: string | null };

/**
 * Bildfeld aus einem Request auswerten:
 * - fehlt (undefined) oder ist eine URL (z. B. die eigene Bild-URL) → unverändert lassen
 * - null oder "" → Bild entfernen
 * - Data-URI → zwei WebP-Varianten als Dateien ablegen (SVG wird dabei gerastert)
 */
export async function processImageField(image: unknown, prefix: string, kind: ImageKind): Promise<ImageUpdate> {
    if (image === undefined) return { action: 'keep' };
    if (image === null || image === '') return { action: 'set', key: null };
    if (typeof image !== 'string' || !image.startsWith('data:image')) return { action: 'keep' };

    try {
        return { action: 'set', key: await storeDataUri(image, prefix, kind) };
    } catch (error) {
        logger.warn('Image processing failed', { error, kind });
        return { action: 'set', key: null };
    }
}

/** Aktueller Bildschlüssel eines Eintrags (für Ersetzen/Löschen). */
export async function imageKeyOf(
    db: { execute: (sql: string, params?: any[]) => Promise<any> },
    table: 'Recipes' | 'Monsters' | 'Notes' | 'Maps',
    id: string,
): Promise<string | null> {
    const [rows]: any = await db.execute(`SELECT imageKey FROM ${table} WHERE id = ?`, [id]);
    return rows[0]?.imageKey ?? null;
}

/** Alte Dateien entfernen, nachdem ein Bild ersetzt oder gelöscht wurde (Fehler nur loggen). */
export async function removeImage(key: string | null | undefined): Promise<void> {
    if (!key) return;
    try {
        await storage.remove(key);
    } catch (error) {
        logger.warn('Could not remove image files', { key, error });
    }
}

/** Nach einem Update: alte Datei weg, wenn sich der Schlüssel geändert hat. */
export async function cleanupReplacedImage(oldKey: string | null | undefined, update: ImageUpdate): Promise<void> {
    if (update.action === 'set' && oldKey && oldKey !== update.key) await removeImage(oldKey);
}

/** Bild für eine Kopie (z. B. kopierte Kampagne) duplizieren, damit Löschen die Kopie nicht trifft. */
export async function copyImage(key: string | null | undefined, prefix: string): Promise<string | null> {
    if (!key) return null;
    const hash = key.slice(key.lastIndexOf('-') + 1);
    const newKey = `${prefix}-${hash}`;
    try {
        await storage.copy(key, newKey);
        return newKey;
    } catch (error) {
        logger.warn('Could not copy image files', { key, error });
        return null;
    }
}

export { storage, type ImageSize };
