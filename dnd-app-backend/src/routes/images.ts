import { Router, Request, Response } from 'express';
import { forbidden, notFound } from '../httpError';
import { storage, verifyImageSignature } from '../services/images';
import { assertValidKey } from '../services/storage';
import { TILE_OPEN, isTile } from '@tavern/shared';
import { getGrimoirePoolUnchecked } from '../grimoirePoolManager';
import { currentFog, playerFogMask } from '../services/mapFog';
import { playerTile, readTile, tileSetOf, verifyTicket, type TileAccess } from '../services/mapTiles';
import { z } from 'zod';
import { registry, schemas } from '../docs/openapi';

registry.registerPath({
    method: 'get',
    path: '/images/f/{key}',
    tags: ['Images'],
    summary: 'Bild abrufen (signierte URL, ohne Token)',
    description: [
        'Die URLs stehen in den Bildfeldern der Antworten (`image`, `avatar`, `characterImage` …). Gültig 24–48 h; danach Daten neu laden.',
        '`size=thumb` liefert die kleine Vorschau (Inventar, Crafting, Avatare), sonst die große Variante. Immer WebP.',
    ].join(' '),
    request: {
        params: z.object({ key: z.string().describe('Dateischlüssel inkl. `.webp`, z. B. `grimoires/g1/recipes/r1-<hash>.webp`') }),
        query: z.object({ exp: z.string(), sig: z.string(), size: z.enum(['full', 'thumb']).optional() }),
    },
    responses: {
        200: { description: 'Bild (image/webp)', content: { 'image/webp': { schema: z.string().openapi({ format: 'binary' }) } } },
        403: { description: 'Signatur ungültig oder abgelaufen', content: { 'application/json': { schema: schemas.ApiError } } },
        404: { description: 'Kein Bild', content: { 'application/json': { schema: schemas.ApiError } } },
    },
});

/**
 * Bild-Auslieferung ohne Bearer-Token: Zugriff nur mit gültiger Signatur
 * (die URLs erzeugt das Backend in den Antworten, siehe services/images.ts).
 */
const imagesRouter = Router();

/**
 * @route   GET /api/images/f/<key>.webp?exp=&sig=[&size=thumb]
 * @desc    Liefert eine Bilddatei aus `UPLOAD_DIR` (keine Datenbankabfrage).
 * @returns 200 Bild · 403 Signatur ungültig/abgelaufen · 404 kein Bild
 */
imagesRouter.get('/f/*path', async (req: Request, res: Response) => {
    const segments = (req.params as { path?: string | string[] }).path;
    const raw = Array.isArray(segments) ? segments.join('/') : String(segments ?? '');
    const key = raw.replace(/\.webp$/, '');
    const { exp, sig, size } = req.query as { exp?: string; sig?: string; size?: string };

    try {
        assertValidKey(key);
    } catch {
        throw notFound('Image not found.');
    }
    if (!exp || !sig || !verifyImageSignature(key, Number(exp), sig)) throw forbidden('Invalid or expired image link.');

    const data = await storage.read(key, size === 'thumb' ? 'thumb' : 'full');
    if (!data) throw notFound('Image not found.');

    const maxAge = Math.max(0, Number(exp) - Math.floor(Date.now() / 1000));
    res.setHeader('Content-Type', 'image/webp');
    // Der Hash im Schlüssel ändert sich mit jedem neuen Bild → Inhalt einer URL ist unveränderlich
    res.setHeader('Cache-Control', `private, max-age=${maxAge}, immutable`);
    res.setHeader('ETag', `"${key.slice(key.lastIndexOf('-') + 1)}-${size === 'thumb' ? 't' : 'f'}"`);
    res.send(data);
});

registry.registerPath({
    method: 'get',
    path: '/images/t/{access}/{key}/{z}/{tile}',
    tags: ['Images'],
    summary: 'Kachel einer Karte abrufen (signierte URL, ohne Token)',
    description: [
        'Adressen stehen in `tiles.url` der Karten. `{tile}` = `<x>_<y>.webp`, `v` = Zustand des Nebels über der Kachel (`fogTileState` in `@tavern/shared`, ohne Nebel „o“).',
        'Für Spieler mit Nebel (`access` = `f`) ist der Nebel eingerechnet; ganz verdeckte Kacheln → 404.',
    ].join(' '),
    request: {
        params: z.object({ access: z.enum(['a', 'f']), key: z.string(), z: z.string(), tile: z.string() }),
        query: z.object({ v: z.string().optional(), g: z.string(), m: z.string(), exp: z.string(), sig: z.string() }),
    },
    responses: {
        200: { description: 'Kachel (image/webp)', content: { 'image/webp': { schema: z.string().openapi({ format: 'binary' }) } } },
        403: { description: 'Signatur ungültig oder abgelaufen', content: { 'application/json': { schema: schemas.ApiError } } },
        404: { description: 'Keine oder verdeckte Kachel', content: { 'application/json': { schema: schemas.ApiError } } },
    },
});

/**
 * @route   GET /api/images/t/<a|f>/<bildschlüssel>/<stufe>/<x>_<y>.webp?v=&g=&m=&exp=&sig=
 * @desc    Kachel eines Kartenbilds; mit `f` wird der aktuelle Nebel geprüft und eingerechnet.
 */
imagesRouter.get('/t/:access/*path', async (req: Request, res: Response) => {
    const { access, path: segments } = req.params as unknown as { access: TileAccess; path: string[] };
    const parts = [...segments];
    const tile = /^(\d{1,5})_(\d{1,5})\.webp$/.exec(parts.pop() ?? '');
    const level = Number(parts.pop());
    const key = parts.join('/');
    const { v, g, m, exp, sig } = req.query as Record<string, string | undefined>;
    if (!tile || (access !== 'a' && access !== 'f')) throw notFound('Tile not found.');
    try {
        assertValidKey(key);
    } catch {
        throw notFound('Tile not found.');
    }
    if (!g || !m || !exp || !sig || !verifyTicket({ access, key, grimoireId: g, mapId: m, exp: Number(exp) }, sig)) throw forbidden('Invalid or expired image link.');

    const [x, y] = [Number(tile[1]), Number(tile[2])];
    const set = await tileSetOf(await getGrimoirePoolUnchecked(g), m, key);
    if (!set || !isTile(set, level, x, y)) throw notFound('Tile not found.');
    let data: Buffer | null;
    let lasting = true;
    if (access === 'a') data = await readTile(key, level, x, y);
    else {
        const alpha = await currentFog(() => getGrimoirePoolUnchecked(g), m);
        const result = alpha ? await playerTile(key, playerFogMask(alpha), set, level, x, y) : null; // kein Nebelstand = verdeckt
        data = result?.tile ?? null;
        // Nur merken lassen, wenn der Browser denselben Stand des Nebels kennt
        lasting = !!result && result.state === (v ?? TILE_OPEN);
    }
    if (!data) { res.setHeader('Cache-Control', 'no-store'); throw notFound('Tile not found.'); }
    res.setHeader('Content-Type', 'image/webp');
    res.setHeader('Cache-Control', lasting ? `private, max-age=${Math.max(0, Number(exp) - Math.floor(Date.now() / 1000))}, immutable` : 'no-store');
    res.send(data);
});

export default imagesRouter;
