import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { forbidden, notFound } from '../httpError';
import { soundFileOf, verifySoundSignature } from '../services/soundFiles';
import { registry, schemas } from '../docs/openapi';

registry.registerPath({
    method: 'get',
    path: '/sounds/f/{file}',
    tags: ['Sounds'],
    summary: 'Audiodatei abrufen (signierte URL, ohne Token)',
    description: 'Die URLs stehen in `GET /campaigns/{campaignId}/sounds`. Gültig 24–48 h; danach Daten neu laden. Unterstützt Range-Anfragen (Vorspulen).',
    request: {
        params: z.object({ file: z.string().describe('Schlüssel inkl. Endung, z. B. `grimoires/g1/campaigns/c1/s1-<hash>.mp3`') }),
        query: z.object({ exp: z.string(), sig: z.string() }),
    },
    responses: {
        200: { description: 'Audiodatei', content: { 'audio/mpeg': { schema: z.string().openapi({ format: 'binary' }) } } },
        206: { description: 'Teil der Datei (Range)' },
        403: { description: 'Signatur ungültig oder abgelaufen', content: { 'application/json': { schema: schemas.ApiError } } },
        404: { description: 'Keine Datei', content: { 'application/json': { schema: schemas.ApiError } } },
    },
});

/** Audio-Auslieferung ohne Bearer-Token, nur mit gültiger Signatur (siehe services/soundFiles.ts). */
const soundsRouter = Router();

soundsRouter.get('/f/*path', async (req: Request, res: Response) => {
    const segments = (req.params as { path?: string | string[] }).path;
    const file = Array.isArray(segments) ? segments.join('/') : String(segments ?? '');
    const { exp, sig } = req.query as { exp?: string; sig?: string };
    const target = soundFileOf(file);
    if (!target) throw notFound('Sound not found.');
    if (!exp || !sig || !verifySoundSignature(file, Number(exp), sig)) throw forbidden('Invalid or expired sound link.');

    const maxAge = Math.max(0, Number(exp) - Math.floor(Date.now() / 1000));
    await new Promise<void>((resolve, reject) => {
        // sendFile beantwortet Range-Anfragen selbst (206) und setzt ETag/Last-Modified
        res.sendFile(target.path, {
            headers: { 'Content-Type': target.mime, 'Cache-Control': `private, max-age=${maxAge}, immutable` },
            dotfiles: 'deny',
        }, err => {
            if (!err) return resolve();
            if ((err as NodeJS.ErrnoException).code === 'ENOENT' && !res.headersSent) return reject(notFound('Sound not found.'));
            if (res.headersSent) return resolve(); // Abbruch durch den Browser (z. B. beim Vorspulen)
            reject(err);
        });
    });
});

export default soundsRouter;
