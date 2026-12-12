'use client';

import { createContext, useContext, useEffect } from 'react';
import { LIVE_FALLBACK_POLL_SECONDS, type LivePresenceWhere, type LiveSignal, type LiveTransient } from '@tavern/shared';
import { appConfig } from '@/lib/config';
import type { LiveStatus } from './live-client';

/** Live-Updates einer Kampagne (`LiveProvider`). Ohne Provider: `offline` → bisheriges Polling. */
export interface LiveApi {
    /** true = innerhalb eines `LiveProvider` mit aktivem Stream (Kampagne mit Grimoire). */
    active: boolean;
    /** Kampagne des Providers (null ohne Provider). */
    campaignId: string | null;
    status: LiveStatus;
    /** Kennung der aktuellen Verbindung (vom Server im `hello`), für die Fehlersuche im Backend-Log. */
    connectionId: string | null;
    /** Sitzung der Kampagne (vom Server im `hello`): gleich für alle, die gerade gemeinsam verbunden sind. */
    sessionId: string | null;
    /** Rohsignale abonnieren (z. B. Würfel-Ebene); gibt die Abmeldung zurück. */
    subscribe: (listener: (signal: LiveSignal) => void) => () => void;
    /** Flüchtige Nachrichten abonnieren (z. B. Markierung wird gezogen). */
    subscribeTransient: (listener: (message: LiveTransient) => void) => () => void;
    /** Teil des eigenen Orts melden (`part` = Quelle, z. B. `page`, `map`, `sheet`); null = Teil entfällt. */
    reportPresence: (part: string, where: LivePresenceWhere | null) => void;
}

export const LiveContext = createContext<LiveApi>({
    active: false, campaignId: null, status: 'offline', connectionId: null, sessionId: null,
    subscribe: () => () => undefined, subscribeTransient: () => () => undefined, reportPresence: () => undefined,
});

export const useLive = () => useContext(LiveContext);

/**
 * Abfrage-Intervall abhängig vom Live-Stream: steht er, reicht ein langsames Sicherheitsnetz
 * (`LIVE_FALLBACK_POLL_SECONDS`), sonst gilt das bisherige Intervall.
 */
export function useLiveInterval(ms: number | false): number | false {
    const { status } = useLive();
    if (ms === false) return false;
    if (status !== 'live') return ms;
    return appConfig.liveFallback ? Math.max(ms, LIVE_FALLBACK_POLL_SECONDS * 1000) : false;
}

/**
 * Meldet, wo man gerade ist (Präsenz), solange die Komponente da ist. Mehrere Teile werden zusammengeführt
 * (Seite: Reiter; Karte: `mapId`; Bogen: `sheet` …). Ohne `LiveProvider` passiert nichts.
 */
export function useLivePresence(part: string, where: LivePresenceWhere | null) {
    const { reportPresence } = useLive();
    const key = where ? JSON.stringify(where) : null;
    useEffect(() => {
        reportPresence(part, key ? JSON.parse(key) as LivePresenceWhere : null);
    }, [part, key, reportPresence]);
    useEffect(() => () => reportPresence(part, null), [part, reportPresence]);
}
