/**
 * Zentrale Frontend-Konfiguration aus den NEXT_PUBLIC_-Variablen (.env).
 * Hinweis: Diese Werte werden beim Build fest eingebaut. Nach einer Änderung neu bauen.
 */
export const appConfig = {
    appName: process.env.NEXT_PUBLIC_APP_NAME || 'Tavern Keeper',
    apiUrl: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5001/api',
} as const;

export const STORAGE_KEYS = {
    user: 'tavern-user',
    token: 'userToken',
    language: 'tavern-lang',
} as const;
