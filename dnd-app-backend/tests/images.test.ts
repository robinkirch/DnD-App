import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { beforeAll, describe, expect, it } from 'vitest';
import { LocalImageStorage, assertValidKey, keySegment } from '../src/services/storage';
import { copyImage, imageKeyPrefix, processImageField, removeImage, storage, storeDataUri } from '../src/services/images';
import { migrateGrimoireImages } from '../src/services/imageMigration';
import { fakeDb } from './fakeDb';

/** Echtes PNG (400×200) als Data-URI. */
let dataUri = '';
beforeAll(async () => {
    const png = await sharp({ create: { width: 400, height: 200, channels: 3, background: { r: 200, g: 40, b: 40 } } }).png().toBuffer();
    dataUri = `data:image/png;base64,${png.toString('base64')}`;
});

describe('Speicher (lokaler Ordner)', () => {
    it('Schlüssel: nur sichere Zeichen, keine Pfad-Tricks', () => {
        expect(() => assertValidKey('grimoires/g1/recipes/r1-abc')).not.toThrow();
        for (const bad of ['../etc/passwd', '/abs/path', 'a/../b', 'c:/windows', 'a//b', 'a b']) {
            expect(() => assertValidKey(bad), bad).toThrow();
        }
        expect(keySegment('2026-11-14T10:13:26.130Z0.37')).toBe('2026-11-14T10_13_26_130Z0_37');
    });

    it('schreibt, liest, kopiert und löscht beide Varianten', async () => {
        const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'tavern-storage-'));
        const local = new LocalImageStorage(dir);
        await local.put('a/b-1', { full: Buffer.from('F'), thumb: Buffer.from('T') });
        expect((await local.read('a/b-1', 'full'))?.toString()).toBe('F');
        expect((await local.read('a/b-1', 'thumb'))?.toString()).toBe('T');
        await local.copy('a/b-1', 'c/d-1');
        expect((await local.read('c/d-1', 'full'))?.toString()).toBe('F');
        await local.remove('a/b-1');
        expect(await local.read('a/b-1', 'full')).toBeNull();
        expect(await local.read('c/d-1', 'thumb')).not.toBeNull();
    });
});

describe('Bildverarbeitung', () => {
    it('Data-URI → zwei WebP-Varianten, Größen nach Preset, Hash im Schlüssel', async () => {
        const key = await storeDataUri(dataUri, imageKeyPrefix.recipe('g1', 'r1'), 'recipe');
        expect(key).toMatch(/^grimoires\/g1\/recipes\/r1-[0-9a-f]{16}$/);
        const full = await sharp((await storage.read(key, 'full'))!).metadata();
        const thumb = await sharp((await storage.read(key, 'thumb'))!).metadata();
        expect(full.format).toBe('webp');
        expect(full.width).toBe(400); // nie vergrößert
        expect(thumb.width).toBe(256); // Preset recipe: 256
        expect(thumb.height).toBe(128); // Seitenverhältnis bleibt
        await removeImage(key);
        expect(await storage.read(key, 'full')).toBeNull();
    });

    it('processImageField: fehlt/URL = behalten, null = entfernen, Data-URI = neue Datei', async () => {
        expect(await processImageField(undefined, 'x/y', 'note')).toEqual({ action: 'keep' });
        expect(await processImageField('https://api.test/api/images/f/x.webp?exp=1&sig=s', 'x/y', 'note')).toEqual({ action: 'keep' });
        expect(await processImageField(null, 'x/y', 'note')).toEqual({ action: 'set', key: null });
        const update = await processImageField(dataUri, imageKeyPrefix.note('g1', 'n1'), 'note');
        expect(update.action).toBe('set');
        if (update.action === 'set') expect(update.key).toMatch(/^grimoires\/g1\/notes\/n1-/);
    });

    it('copyImage legt eine eigene Datei mit gleichem Hash an', async () => {
        const key = await storeDataUri(dataUri, imageKeyPrefix.campaign('c1'), 'campaign');
        const copy = await copyImage(key, imageKeyPrefix.campaign('c2'));
        expect(copy).toBe(`campaigns/c2/cover-${key.split('-').pop()}`);
        expect(await storage.read(copy!, 'full')).not.toBeNull();
    });
});

describe('Migration der Base64-Bilder', () => {
    it('zieht Rezeptbilder in Dateien um und setzt imageKey (nur fehlende)', async () => {
        const updates: unknown[][] = [];
        const grimoire = fakeDb([
            [/SELECT id AS id FROM Recipes\s+WHERE imageKey IS NULL/, [{ id: 'r1' }]],
            [/SELECT image AS image FROM Recipes WHERE id = \?/, [{ image: dataUri }]],
            [/UPDATE Recipes SET imageKey = \?/, (params: unknown[]) => { updates.push(params); return { affectedRows: 1 }; }],
        ]);
        const main = fakeDb();
        await migrateGrimoireImages(grimoire as any, 'g1', main as any);
        expect(updates).toHaveLength(1);
        expect(String(updates[0][0])).toMatch(/^grimoires\/g1\/recipes\/r1-[0-9a-f]{16}$/);
        expect(updates[0][1]).toBe('r1');
        expect(await storage.read(String(updates[0][0]), 'thumb')).not.toBeNull();
    });

    it('Kampagnenbild: abgeschnittenes Grimoire-Bild (alte TEXT-Spalte) → vollständige Main-Version', async () => {
        // Das alte Backend hat große Bilder in eine TEXT-Spalte geschrieben → bei 65.535 Zeichen abgeschnitten
        const truncated = dataUri.slice(0, Math.floor(dataUri.length / 2));
        const updates: unknown[][] = [];
        const grimoire = fakeDb([[/SELECT image FROM Campaigns WHERE id = \?/, [{ image: truncated }]]]);
        const main = fakeDb([
            [/SELECT id FROM Campaigns WHERE grimoireId = \?/, [{ id: 'c1' }]],
            [/SELECT image FROM Campaigns WHERE id = \?/, [{ image: dataUri }]],
            [/UPDATE Campaigns SET imageKey = \?/, (params: unknown[]) => { updates.push(params); return { affectedRows: 1 }; }],
        ]);
        await migrateGrimoireImages(grimoire as any, 'g1', main as any);
        expect(updates).toHaveLength(1);
        expect(String(updates[0][0])).toMatch(/^campaigns\/c1\/cover-[0-9a-f]{16}$/);
        expect(updates[0][1]).toBe('c1');
    });

    it('Kampagnenbild: intaktes Grimoire-Bild hat Vorrang vor der Main-Version', async () => {
        const updates: unknown[][] = [];
        const grimoire = fakeDb([[/SELECT image FROM Campaigns WHERE id = \?/, [{ image: dataUri }]]]);
        const main = fakeDb([
            [/SELECT id FROM Campaigns WHERE grimoireId = \?/, [{ id: 'c1' }]],
            [/UPDATE Campaigns SET imageKey = \?/, (params: unknown[]) => { updates.push(params); return { affectedRows: 1 }; }],
        ]);
        await migrateGrimoireImages(grimoire as any, 'g1', main as any);
        expect(updates).toHaveLength(1);
        expect(main.callsMatching(/SELECT image FROM Campaigns WHERE id = \?/)).toHaveLength(0);
    });
});
