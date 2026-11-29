import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config';

/**
 * Ablage der Bilddateien. In der Datenbank steht nur ein **Schlüssel** (z. B.
 * `grimoires/<grimoireId>/recipes/<id>-<hash>`), nie eine URL oder ein Pfad.
 * Je Bild gibt es zwei Varianten: `full` (aufbereitet, große Ansicht) und `thumb` (Vorschau).
 *
 * Heute: lokaler Ordner (`UPLOAD_DIR`). Die Schnittstelle erlaubt später einen Objektspeicher (S3 o. Ä.).
 */
export type ImageSize = 'full' | 'thumb';

export interface ImageStorage {
    put(key: string, variants: Record<ImageSize, Buffer>): Promise<void>;
    read(key: string, size: ImageSize): Promise<Buffer | null>;
    copy(fromKey: string, toKey: string): Promise<void>;
    remove(key: string): Promise<void>;
}

/** Erlaubte Schlüssel: Kleinbuchstaben/Ziffern/`_`/`-` in Segmenten, getrennt durch `/` – kein `..`, keine Laufwerke. */
const KEY_PATTERN = /^[a-z0-9_-]+(\/[a-z0-9_-]+)*$/i;

export function assertValidKey(key: string): void {
    if (!KEY_PATTERN.test(key) || key.length > 240) throw new Error(`Invalid image key: ${key}`);
}

/** Teil eines Schlüssels aus einer beliebigen ID (z. B. Rezept-IDs mit `:` oder `.`). */
export const keySegment = (value: string) => value.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80) || '_';

const suffix = (size: ImageSize) => (size === 'thumb' ? '.thumb.webp' : '.webp');

export class LocalImageStorage implements ImageStorage {
    constructor(private readonly root: string) {}

    /** Absoluter Pfad einer Variante; wirft, falls der Schlüssel aus dem Ordner herausführen würde. */
    pathOf(key: string, size: ImageSize): string {
        assertValidKey(key);
        const file = path.resolve(this.root, `${key}${suffix(size)}`);
        if (!file.startsWith(path.resolve(this.root) + path.sep)) throw new Error(`Image key escapes upload dir: ${key}`);
        return file;
    }

    async put(key: string, variants: Record<ImageSize, Buffer>): Promise<void> {
        const full = this.pathOf(key, 'full');
        await fs.mkdir(path.dirname(full), { recursive: true });
        await fs.writeFile(this.pathOf(key, 'thumb'), variants.thumb);
        await fs.writeFile(full, variants.full);
    }

    async read(key: string, size: ImageSize): Promise<Buffer | null> {
        try {
            return await fs.readFile(this.pathOf(key, size));
        } catch (error: any) {
            if (error?.code === 'ENOENT') return null;
            throw error;
        }
    }

    async copy(fromKey: string, toKey: string): Promise<void> {
        const target = this.pathOf(toKey, 'full');
        await fs.mkdir(path.dirname(target), { recursive: true });
        for (const size of ['thumb', 'full'] as const) await fs.copyFile(this.pathOf(fromKey, size), this.pathOf(toKey, size));
    }

    async remove(key: string): Promise<void> {
        for (const size of ['full', 'thumb'] as const) {
            await fs.rm(this.pathOf(key, size), { force: true });
        }
    }
}

export const storage: ImageStorage = new LocalImageStorage(config.uploadDir);
