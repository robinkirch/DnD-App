import { Router, Request, Response } from 'express';
import { forbidden, notFound } from '../httpError';
import { storage, verifyImageSignature } from '../services/images';
import { assertValidKey } from '../services/storage';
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

export default imagesRouter;
