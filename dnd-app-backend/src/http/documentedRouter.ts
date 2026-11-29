import { Router, type RequestHandler } from 'express';
import type { RouteConfig } from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';
import { registry, schemas } from '../docs/openapi';
import { validateBody, validateQuery } from '../middleware/validate';

/**
 * Router, der jede Route gleichzeitig registriert (OpenAPI) und absichert/validiert.
 *
 *   const r = documentedRouter('/campaigns/:campaignId/notes', { tags: ['Notes'] });
 *   r.post('/', { summary: 'Notiz anlegen', body: noteSchema, response: { status: 201, schema: schemas.Note } }, handler);
 *
 * Reihenfolge der Middleware: `spec.middleware` (z. B. Rechte) → Query-/Body-Validierung → Handler.
 * Pfad-Parameter (`:name`) werden automatisch dokumentiert.
 */

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';

type AnySchema = { safeParse(data: unknown): any };

export interface RouteSpec {
    summary: string;
    description?: string;
    /** Request-Body (zod, i. d. R. aus @tavern/shared/schemas) – wird validiert. */
    body?: AnySchema;
    /** Query-Parameter (zod-Objekt) – wird validiert. */
    query?: AnySchema;
    /** Erfolgsantwort; ohne `schema` keine JSON-Antwort (z. B. 204). */
    response?: { status?: number; schema?: unknown; description?: string };
    /** Weitere dokumentierte Fehlercodes (400/401/404 sind Standard). */
    errors?: number[];
    /** Middleware vor der Validierung (Rechteprüfung u. ä.). */
    middleware?: RequestHandler[];
    /** Überschreibt `auth` des Routers. */
    auth?: boolean;
}

const ERROR_TEXT: Record<number, string> = {
    400: 'Ungültige Eingabe',
    401: 'Nicht angemeldet / Token abgelaufen',
    403: 'Keine Berechtigung',
    404: 'Nicht gefunden (oder kein Zugriff)',
    409: 'Konflikt',
    413: 'Body zu groß',
    429: 'Zu viele Anfragen',
};

/** Express-Pfad → OpenAPI-Pfad (`/a/:id` → `/a/{id}`), ohne abschließenden Slash. */
export const toOpenApiPath = (path: string) => (path.replace(/:(\w+)/g, '{$1}').replace(/\/+$/, '') || '/');

const pathParams = (path: string) => [...path.matchAll(/:(\w+)/g)].map(m => m[1]);

export function documentedRouter(basePath: string, options: { tags: string[]; auth?: boolean }) {
    const router = Router({ mergeParams: true });
    const routerAuth = options.auth ?? true;

    const add = (method: Method) => (path: string, spec: RouteSpec, handler: RequestHandler) => {
        const fullPath = `${basePath}${path === '/' ? '' : path}`;
        const params = pathParams(fullPath);
        const auth = spec.auth ?? routerAuth;
        const status = spec.response?.status ?? 200;

        const responses: RouteConfig['responses'] = {
            [status]: spec.response?.schema
                ? { description: spec.response.description ?? 'Erfolg', content: { 'application/json': { schema: spec.response.schema as any } } }
                : { description: spec.response?.description ?? 'Erfolg (ohne Inhalt)' },
        };
        const errorCodes = new Set([400, ...(auth ? [401] : []), 404, ...(spec.errors ?? [])]);
        if (!spec.body && !spec.query && !spec.errors?.includes(400)) errorCodes.delete(400);
        for (const code of [...errorCodes].sort()) {
            responses[code] = { description: ERROR_TEXT[code] ?? 'Fehler', content: { 'application/json': { schema: schemas.ApiError } } };
        }

        registry.registerPath({
            method,
            path: toOpenApiPath(fullPath),
            tags: options.tags,
            summary: spec.summary,
            description: spec.description,
            security: auth ? [{ bearerAuth: [] }] : [],
            request: {
                ...(params.length > 0 ? { params: z.object(Object.fromEntries(params.map(p => [p, z.string()]))) } : {}),
                ...(spec.query ? { query: spec.query as any } : {}),
                ...(spec.body ? { body: { content: { 'application/json': { schema: spec.body as any } } } } : {}),
            },
            responses,
        });

        const handlers: RequestHandler[] = [
            ...(spec.middleware ?? []),
            ...(spec.query ? [validateQuery(spec.query)] : []),
            ...(spec.body ? [validateBody(spec.body)] : []),
            handler,
        ];
        router[method](path, ...handlers);
    };

    return {
        router,
        get: add('get'),
        post: add('post'),
        put: add('put'),
        patch: add('patch'),
        delete: add('delete'),
    };
}
