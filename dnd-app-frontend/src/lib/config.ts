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

/** Cookie mit der Wahl hell/dunkel (`light`/`dark`). Fehlt es, entscheidet das Gerät. */
export const THEME_COOKIE = 'tavern-theme';

/** Läuft im Layout vor dem ersten Zeichnen, damit Startseite und Vorlagen-Builder beim Neuladen nicht kurz dunkel aufblitzen (siehe components/tavern/tavern-theme.tsx). */
export const TAVERN_THEME_SCRIPT = `try{if(location.pathname==='/'||location.pathname.indexOf('/templates/')===0){var c='; '+document.cookie+';',d=c.indexOf('; ${THEME_COOKIE}=dark;')>=0||(c.indexOf('; ${THEME_COOKIE}=light;')<0&&matchMedia('(prefers-color-scheme: dark)').matches),h=document.documentElement;h.dataset.tavern=d?'dark':'light';h.classList.toggle('dark',d)}}catch(e){}`;
