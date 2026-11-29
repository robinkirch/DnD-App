import type { NextFunction, Request, Response } from 'express';
import { badRequest } from '../httpError';

/**
 * Strukturtyp eines zod-Schemas. Bewusst ohne Import von `zod`: die Schemas kommen aus
 * `@tavern/shared/schemas` (dortige zod-Instanz), so gibt es keine zweite zod-Kopie im Backend.
 */
interface SafeParseSchema<T> {
    safeParse(data: unknown):
        | { success: true; data: T }
        | { success: false; error: { issues: { path: (string | number)[]; message: string }[] } };
}

/** Zod-Fehler als kurze, lesbare Meldung: "name: Required; quantity: Expected number". */
export function formatIssues(issues: { path: (string | number)[]; message: string }[]): string {
    return issues
        .slice(0, 5)
        .map(issue => (issue.path.length > 0 ? `${issue.path.join('.')}: ${issue.message}` : issue.message))
        .join('; ');
}

/**
 * Prüft `req.body` gegen ein Schema und ersetzt es durch das geparste Ergebnis
 * (getrimmte Strings, umgewandelte Zahlen). Fehler → 400 `{ error: "Invalid request: …" }`.
 */
export function validateBody<T>(schema: SafeParseSchema<T>) {
    return (req: Request, _res: Response, next: NextFunction) => {
        const result = schema.safeParse(req.body ?? {});
        if (!result.success) {
            throw badRequest(`Invalid request: ${formatIssues(result.error.issues)}`);
        }
        req.body = result.data;
        next();
    };
}

/**
 * Prüft `req.query`. In Express 5 ist `req.query` ein Getter, deshalb wird das geparste Ergebnis
 * als eigene Eigenschaft gesetzt (danach liefert `req.query` die geparsten Werte).
 */
export function validateQuery<T>(schema: SafeParseSchema<T>) {
    return (req: Request, _res: Response, next: NextFunction) => {
        const result = schema.safeParse(req.query ?? {});
        if (!result.success) {
            throw badRequest(`Invalid query: ${formatIssues(result.error.issues)}`);
        }
        Object.defineProperty(req, 'query', { value: result.data, writable: true, configurable: true, enumerable: true });
        next();
    };
}
