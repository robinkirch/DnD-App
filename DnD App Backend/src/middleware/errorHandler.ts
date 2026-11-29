import type { NextFunction, Request, Response } from 'express';
import type { ApiErrorBody } from '@tavern/shared';
import { HttpError } from '../httpError';
import logger from '../logger';

/** 404 für unbekannte Routen. */
export function notFoundHandler(req: Request, res: Response) {
    const body: ApiErrorBody = { error: 'Route not found.', requestId: req.requestId };
    res.status(404).json(body);
}

/**
 * Zentrale Fehlerbehandlung. Express 5 leitet auch Fehler aus async-Handlern hierher.
 * Interna (Stacktraces, SQL-Meldungen) gehen nur ins Log, nie an den Client.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
    const status = err instanceof HttpError ? err.status
        : (err as any)?.type === 'entity.too.large' ? 413
        : (err as any)?.type === 'entity.parse.failed' ? 400
        : 500;

    const expose = err instanceof HttpError ? err.expose : status < 500;
    const message = expose && err instanceof Error ? err.message
        : status === 413 ? 'Payload too large.'
        : status === 400 ? 'Invalid request body.'
        : 'Internal server error.';

    // Bei kaputtem JSON enthält die Meldung von Node einen Ausschnitt des Bodies (evtl. Passwort) → neutral loggen
    const parseError = (err as any)?.type === 'entity.parse.failed';
    const logMessage = parseError ? 'Invalid JSON body' : err instanceof Error ? err.message : String(err);
    logger.log(status >= 500 ? 'error' : 'warn', `Request failed: ${logMessage}`, {
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl.split('?')[0],
        status,
        user: req.user?.username,
        error: err instanceof Error && !parseError ? err : undefined,
    });

    if (res.headersSent) return;
    const body: ApiErrorBody = { error: message, requestId: req.requestId };
    res.status(status).json(body);
}
