import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { REQUEST_ID_HEADER } from '@tavern/shared';
import logger from '../logger';

declare global {
    namespace Express {
        interface Request {
            requestId: string;
        }
    }
}

const ID_PATTERN = /^[A-Za-z0-9-]{8,64}$/;

/**
 * Vergibt jeder Anfrage eine Request-ID (übernimmt eine gültige vom Client),
 * setzt sie als Response-Header und loggt nach Abschluss eine Zeile mit
 * Methode, Pfad, Status, Dauer und User. Header und Bodies werden bewusst NICHT geloggt.
 */
/** Pfade, die Clients im Sekundentakt abfragen. */
const QUIET_PATHS = /\/rolls\/(feed|[^/]+\/animation)$/;

export function requestLogger(req: Request, res: Response, next: NextFunction) {
    const incoming = req.get(REQUEST_ID_HEADER);
    req.requestId = incoming && ID_PATTERN.test(incoming) ? incoming : randomUUID();
    res.setHeader(REQUEST_ID_HEADER, req.requestId);

    const start = process.hrtime.bigint();

    res.on('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
        const status = res.statusCode;
        // Regelmäßige Abfragen (Würfel-Feed) nur auf debug, sonst füllen sie das Log
        const quiet = req.method === 'GET' && status < 400 && QUIET_PATHS.test(req.path);
        const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : quiet ? 'debug' : 'info';

        logger.log(level, `${req.method} ${req.originalUrl.split('?')[0]} ${status}`, {
            requestId: req.requestId,
            method: req.method,
            path: req.originalUrl.split('?')[0],
            status,
            durationMs: Math.round(durationMs),
            user: req.user?.username,
            ip: req.ip,
            contentLength: res.getHeader('content-length'),
        });
    });

    next();
}
