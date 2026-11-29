/**
 * Fehler mit HTTP-Status. Wird von der Error-Middleware in eine JSON-Antwort übersetzt.
 * `expose` steuert, ob die Nachricht an den Client geht (sonst generische Meldung).
 */
export class HttpError extends Error {
    constructor(
        public readonly status: number,
        message: string,
        public readonly expose = status < 500,
    ) {
        super(message);
        this.name = 'HttpError';
    }
}

export const badRequest = (message = 'Bad request') => new HttpError(400, message);
export const unauthorized = (message = 'Unauthorized') => new HttpError(401, message);
export const forbidden = (message = 'Forbidden') => new HttpError(403, message);
export const notFound = (message = 'Not found') => new HttpError(404, message);
