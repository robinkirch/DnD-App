import { createHash, createHmac, timingSafeEqual } from 'crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { MAX_SOUND_BYTES, SOUND_MIME_TYPES, sniffSoundMime, type SoundMime } from '@tavern/shared';
import { config } from '../config';
import { badRequest } from '../httpError';
import { assertValidKey, keySegment } from './storage';

/**
 * Audiodateien des Soundboards: liegen unverändert (keine Umwandlung) unter `UPLOAD_DIR/sounds/<schlüssel>.<endung>`,
 * in der DB stehen Schlüssel und Typ. Ausgeliefert über signierte URLs (`/api/sounds/f/…`), wie Bilder ohne Token,
 * damit `<audio>` sie direkt laden und vorspulen kann (Range-Anfragen).
 */
const root = path.resolve(config.uploadDir, 'sounds');

export const soundKeyPrefix = (grimoireId: string, campaignId: string, soundId: string) =>
    `grimoires/${keySegment(grimoireId)}/campaigns/${keySegment(campaignId)}/${keySegment(soundId)}`;

export function soundPath(key: string, mime: SoundMime): string {
    assertValidKey(key);
    const file = path.resolve(root, `${key}.${SOUND_MIME_TYPES[mime]}`);
    if (!file.startsWith(root + path.sep)) throw new Error(`Sound key escapes upload dir: ${key}`);
    return file;
}

/** Data-URI prüfen (Größe, Typ an den ersten Bytes) und speichern; liefert Schlüssel, Typ und Größe. */
export async function storeSound(dataUri: string, prefix: string): Promise<{ key: string; mime: SoundMime; sizeBytes: number }> {
    const match = /^data:[\w/.+-]*(;[\w=.-]+)*;base64,/.exec(dataUri);
    if (!match) throw badRequest('Upload an audio file.');
    const buffer = Buffer.from(dataUri.slice(match[0].length), 'base64');
    if (buffer.length === 0) throw badRequest('The audio file is empty.');
    if (buffer.length > MAX_SOUND_BYTES) throw badRequest(`An audio file can be at most ${Math.round(MAX_SOUND_BYTES / 1024 / 1024)} MB.`);
    const mime = sniffSoundMime(buffer);
    if (!mime) throw badRequest('Unsupported audio format. Use MP3, OGG, WAV, WebM, M4A or FLAC.');
    const key = `${prefix}-${createHash('sha256').update(buffer).digest('hex').slice(0, 16)}`;
    const file = soundPath(key, mime);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, buffer);
    return { key, mime, sizeBytes: buffer.length };
}

export async function removeSound(key: string | null | undefined, mime: string | null | undefined): Promise<void> {
    if (!key || !mime || !(mime in SOUND_MIME_TYPES)) return;
    await fs.rm(soundPath(key, mime as SoundMime), { force: true });
}

// ----------------------------------------------------------------------------- Signierte URLs

const signingKey = createHmac('sha256', config.jwtSecret).update('tavern-sound-urls').digest();
const DAY = 86_400;
const sign = (file: string, exp: number) => createHmac('sha256', signingKey).update(`${file}/${exp}`).digest('base64url');

/** URLs gelten bis zum Ende des Folgetags (wie Bilder). `file` = Schlüssel mit Endung. */
export function soundUrlFactory(baseUrl: string) {
    const exp = (Math.floor(Date.now() / 1000 / DAY) + 2) * DAY;
    return (key: string, mime: string) => {
        const file = `${key}.${SOUND_MIME_TYPES[mime as SoundMime] ?? 'bin'}`;
        return `${baseUrl}/api/sounds/f/${file}?exp=${exp}&sig=${sign(file, exp)}`;
    };
}

export function verifySoundSignature(file: string, exp: number, sig: string): boolean {
    if (!Number.isInteger(exp) || exp < Date.now() / 1000) return false;
    const expected = Buffer.from(sign(file, exp));
    const given = Buffer.from(sig);
    return expected.length === given.length && timingSafeEqual(expected, given);
}

/** Datei zu einer URL-Pfadangabe (`<schlüssel>.<endung>`); null, wenn Endung oder Schlüssel nicht passen. */
export function soundFileOf(file: string): { path: string; mime: SoundMime } | null {
    const dot = file.lastIndexOf('.');
    if (dot < 0) return null;
    const ext = file.slice(dot + 1);
    const mime = (Object.entries(SOUND_MIME_TYPES) as [SoundMime, string][]).find(([, e]) => e === ext)?.[0];
    if (!mime) return null;
    try {
        return { path: soundPath(file.slice(0, dot), mime), mime };
    } catch {
        return null;
    }
}
