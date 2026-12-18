/**
 * Zentrale Frontend-Konfiguration aus den NEXT_PUBLIC_-Variablen (.env).
 * Hinweis: Diese Werte werden beim Build fest eingebaut. Nach einer Änderung neu bauen.
 */
export const appConfig = {
    appName: process.env.NEXT_PUBLIC_APP_NAME || 'Tavern Keeper',
    apiUrl: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5001/api',
    /** `off` = kein Rückfall-Polling, solange der Live-Stream steht (E2E prüft so, dass Signale wirklich ankommen). */
    liveFallback: process.env.NEXT_PUBLIC_LIVE_FALLBACK !== 'off',
} as const;

/**
 * Angaben für Impressum, Datenschutz und Kontakt (/legal/*). Nur über die .env, nie ins Repository schreiben
 * (das Repository ist öffentlich). Leere Werte erscheinen auf den Seiten als „[nicht hinterlegt]“.
 */
export const legalConfig = {
    name: process.env.NEXT_PUBLIC_LEGAL_NAME || '',
    street: process.env.NEXT_PUBLIC_LEGAL_STREET || '',
    city: process.env.NEXT_PUBLIC_LEGAL_CITY || '',
    country: process.env.NEXT_PUBLIC_LEGAL_COUNTRY || '',
    email: process.env.NEXT_PUBLIC_LEGAL_EMAIL || '',
    phone: process.env.NEXT_PUBLIC_LEGAL_PHONE || '',
    hoster: process.env.NEXT_PUBLIC_LEGAL_HOSTER || '',
} as const;

/** Pflichtangaben vorhanden → Seiten dürfen in Suchmaschinen. */
export const legalConfigured = !!(legalConfig.name && legalConfig.street && legalConfig.city && legalConfig.email);

export const STORAGE_KEYS = {
    user: 'tavern-user',
    token: 'userToken',
    language: 'tavern-lang',
} as const;

/** Cookie mit der Wahl hell/dunkel (`light`/`dark`). Fehlt es, entscheidet das Gerät. */
export const THEME_COOKIE = 'tavern-theme';

/** localStorage: zuletzt gezeigtes Design je Kampagne, nur gegen das Aufblitzen beim Laden (gespeichert ist es auf dem Server). */
export const ROOM_STORAGE_PREFIX = 'tavern-room:';

/** Läuft im Layout vor dem ersten Zeichnen, damit Startseite, Vorlagen-Builder, Kartentisch und Kampagnenseite (dort samt Design) beim Neuladen nicht kurz dunkel aufblitzen (siehe components/tavern/tavern-theme.tsx). */
export const TAVERN_THEME_SCRIPT = `try{var r=/^.campaigns.([^/]+)\\/?$/.exec(location.pathname);if(r||location.pathname==='/'||location.pathname.indexOf('/templates/')===0||location.pathname.indexOf('/account/')===0||/^.campaigns.+.map$/.test(location.pathname)){var c='; '+document.cookie+';',d=c.indexOf('; ${THEME_COOKIE}=dark;')>=0||(c.indexOf('; ${THEME_COOKIE}=light;')<0&&matchMedia('(prefers-color-scheme: dark)').matches),h=document.documentElement;h.dataset.tavern=d?'dark':'light';h.classList.toggle('dark',d&&!r);if(r){h.dataset.paper='';var m=localStorage.getItem('${ROOM_STORAGE_PREFIX}'+r[1]);h.dataset.room=/^[a-z]+$/.test(m||'')?m:'tavern'}}}catch(e){}`;
