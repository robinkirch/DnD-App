import type { ApiErrorBody } from '@tavern/shared';

/**
 * Einheitlicher Fehler für alle API-Aufrufe.
 * `message` enthält die Meldung des Backends (`{ error }`), `status` den HTTP-Status.
 * `error` ist ein Alias von `message` für ältere Stellen, die `err.error` lesen.
 * `response` bleibt erhalten, damit Prüfungen wie `err.response?.status === 404` weiter funktionieren.
 */
export class ApiError extends Error {
    readonly status?: number;
    readonly requestId?: string;
    readonly response?: { status: number; data: unknown };

    constructor(message: string, options: { status?: number; requestId?: string; response?: { status: number; data: unknown } } = {}) {
        super(message);
        this.name = 'ApiError';
        this.status = options.status;
        this.requestId = options.requestId;
        this.response = options.response;
    }

    get error(): string {
        return this.message;
    }
}

/** Wandelt beliebige Fehler (axios, Netzwerk, ApiError) in einen ApiError um. */
export function toApiError(error: unknown, fallbackMessage = 'Request failed'): ApiError {
    if (error instanceof ApiError) return error;

    const err = error as any;
    const response = err?.response;
    if (response) {
        const body = response.data as Partial<ApiErrorBody> & { message?: string } | string | undefined;
        const message = typeof body === 'string'
            ? body || fallbackMessage
            : body?.error ?? body?.message ?? fallbackMessage;
        return new ApiError(message, {
            status: response.status,
            requestId: typeof body === 'object' ? body?.requestId : undefined,
            response: { status: response.status, data: response.data },
        });
    }

    return new ApiError(err?.message || fallbackMessage);
}

/**
 * Meldung für Toasts (undefined, wenn es keine gibt). Bei Serverfehlern (5xx) wird die `requestId`
 * angehängt, damit der User sie melden kann und sie sich im Backend-Log wiederfinden lässt.
 */
export function errorText(error: unknown): string | undefined {
    if (error instanceof ApiError) {
        return error.requestId && (error.status ?? 0) >= 500 ? `${error.message} (Ref: ${error.requestId})` : error.message;
    }
    return error instanceof Error && error.message ? error.message : undefined;
}
