import axios, { type InternalAxiosRequestConfig } from 'axios';
import { appConfig, STORAGE_KEYS } from './config';
import { toApiError } from './api-error';
import { logger } from './logger';
import { viewHeaders } from './player-view';

const log = logger.scope('api');

const api = axios.create({
    baseURL: appConfig.apiUrl,
    headers: { 'Content-Type': 'application/json' },
});

/** Startzeit für die Dauer im Log. */
type TimedConfig = InternalAxiosRequestConfig & { metadata?: { startedAt: number } };

const describe = (config: TimedConfig | undefined) => ({
    method: config?.method?.toUpperCase(),
    url: config?.url,
    durationMs: config?.metadata ? Math.round(performance.now() - config.metadata.startedAt) : undefined,
});

api.interceptors.request.use((config: TimedConfig) => {
    const token = typeof window !== 'undefined' ? localStorage.getItem(STORAGE_KEYS.token) : null;
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    for (const [name, value] of Object.entries(viewHeaders())) config.headers.set(name, value);
    config.metadata = { startedAt: performance.now() };
    return config;
});

/** Wird aufgerufen, wenn das Backend 401 meldet (Token fehlt/abgelaufen). */
let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(handler: (() => void) | null) {
    onUnauthorized = handler;
}
/** Für Anfragen außerhalb von axios (z. B. Live-Stream per fetch): 401 wie überall behandeln. */
export function reportUnauthorized() {
    onUnauthorized?.();
}

api.interceptors.response.use(
    response => {
        // Nur in der Entwicklung sichtbar (Level debug)
        log.debug(`${response.status} ${response.config.method?.toUpperCase()} ${response.config.url}`, describe(response.config as TimedConfig));
        return response;
    },
    error => {
        const status: number | undefined = error?.response?.status;
        const url: string = error?.config?.url ?? '';
        const apiError = toApiError(error);

        // Ein Eintrag pro fehlgeschlagenem Request; requestId = Zeile im Backend-Log
        const context = { ...describe(error?.config), status, requestId: apiError.requestId, message: apiError.message };
        if (!status) log.error('Network error (backend unreachable?)', context);
        else if (status >= 500) log.error(`Server error ${status}`, context);
        else if (status === 401 || status === 404) log.info(`Request failed ${status}`, context);
        else log.warn(`Request failed ${status}`, context);

        // Login/Registrierung selbst liefern 401 bei falschem Passwort – dort nicht abmelden.
        if (status === 401 && !url.startsWith('/auth/')) {
            onUnauthorized?.();
        }
        // Einheitlicher Fehler: err.message = Meldung des Backends, err.status = HTTP-Status
        return Promise.reject(apiError);
    },
);

export default api;
