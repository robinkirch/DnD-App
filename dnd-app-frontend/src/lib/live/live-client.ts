import {
    LIVE_RETRY_MS, LIVE_STALE_SECONDS, isLiveTopic,
    type LiveByeReason, type LiveHello, type LiveSignal, type LiveTransient,
} from '@tavern/shared';
import { appConfig, STORAGE_KEYS } from '@/lib/config';
import { reportUnauthorized } from '@/lib/api';
import { logger } from '@/lib/logger';
import { viewHeaders } from '@/lib/player-view';

const log = logger.scope('live');

/**
 * Live-Stream einer Kampagne (Server-Sent Events, Plan: docs/live-updates.md).
 * Gelesen per `fetch`, weil `EventSource` kein Bearer-Token senden kann. Baut die Verbindung nach Abbrüchen
 * selbst wieder auf (mit `Last-Event-ID`) und meldet, wenn Signale verpasst wurden (`onResync`).
 */
export type LiveStatus = 'connecting' | 'live' | 'offline';

export interface LiveHandlers {
    onSignal: (signal: LiveSignal) => void;
    /** Signale verpasst (Neustart, lange Pause) → alles der Kampagne neu laden. */
    onResync: () => void;
    onStatus: (status: LiveStatus) => void;
    /** Verbindung steht (`hello`), mit der Kennung des Servers. */
    onConnected?: (hello: LiveHello) => void;
    /** Zugriff entzogen (Spieler entfernt, Kampagne gelöscht) – es wird nicht neu verbunden. */
    onBye: (reason: LiveByeReason) => void;
    /** Flüchtige Nachricht (z. B. Markierung wird gerade gezogen). */
    onTransient?: (message: LiveTransient) => void;
}

/** Wartezeiten zwischen Verbindungsversuchen; der letzte Wert gilt danach dauerhaft. */
const BACKOFF_MS = [LIVE_RETRY_MS, 6000, 15000, 30000];

interface SseEvent { id?: string; event: string; data: string }

/** Zerlegt SSE-Text in Ereignisse; gibt den unvollständigen Rest zurück. */
export function parseSse(buffer: string): { events: SseEvent[]; rest: string } {
    const blocks = buffer.replace(/\r\n/g, '\n').split('\n\n');
    const rest = blocks.pop() ?? '';
    const events: SseEvent[] = [];
    for (const block of blocks) {
        let id: string | undefined;
        let event = 'message';
        const data: string[] = [];
        for (const line of block.split('\n')) {
            if (!line || line.startsWith(':')) continue;
            const colon = line.indexOf(':');
            const field = colon < 0 ? line : line.slice(0, colon);
            const value = colon < 0 ? '' : line.slice(colon + 1).replace(/^ /, '');
            if (field === 'id') id = value;
            else if (field === 'event') event = value;
            else if (field === 'data') data.push(value);
        }
        if (data.length > 0 || id) events.push({ id, event, data: data.join('\n') });
    }
    return { events, rest };
}

/** Startet die Verbindung; die zurückgegebene Funktion beendet sie endgültig. */
export function connectLive(campaignId: string, handlers: LiveHandlers): () => void {
    let stopped = false;
    let controller: AbortController | null = null;
    let lastEventId: string | null = null;
    let attempt = 0;
    let connectedBefore = false;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;

    const scheduleRetry = () => {
        if (stopped) return;
        handlers.onStatus('offline');
        const delay = BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length - 1)];
        attempt++;
        retryTimer = setTimeout(() => void run(), delay);
    };

    const run = async () => {
        if (stopped) return;
        handlers.onStatus('connecting');
        controller = new AbortController();
        const own = controller;
        let watchdog: ReturnType<typeof setTimeout> | undefined;
        const feedWatchdog = () => {
            clearTimeout(watchdog);
            // Kommt so lange nichts (auch kein Lebenszeichen), ist die Verbindung tot
            watchdog = setTimeout(() => own.abort(), LIVE_STALE_SECONDS * 1000);
        };
        let resyncedThisConnection = false;
        const resync = () => {
            if (resyncedThisConnection) return;
            resyncedThisConnection = true;
            handlers.onResync();
        };
        let bye: LiveByeReason | null = null;

        try {
            const token = localStorage.getItem(STORAGE_KEYS.token);
            const response = await fetch(`${appConfig.apiUrl}/campaigns/${encodeURIComponent(campaignId)}/live`, {
                headers: {
                    Accept: 'text/event-stream',
                    ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    ...(lastEventId ? { 'Last-Event-ID': lastEventId } : {}),
                    ...viewHeaders(),
                },
                cache: 'no-store',
                signal: own.signal,
            });
            if (response.status === 401) {
                stopped = true;
                handlers.onStatus('offline');
                reportUnauthorized();
                return;
            }
            if (response.status === 403 || response.status === 404) {
                // Kein Mitglied (mehr) oder Kampagne ohne Grimoire: Polling bleibt
                stopped = true;
                handlers.onStatus('offline');
                return;
            }
            if (!response.ok || !response.body) throw new Error(`Live stream: HTTP ${response.status}`);

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let buffer = '';
            feedWatchdog();
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                feedWatchdog();
                buffer += decoder.decode(value, { stream: true });
                const parsed = parseSse(buffer);
                buffer = parsed.rest;
                for (const message of parsed.events) {
                    if (message.id) lastEventId = message.id;
                    let data: any = null;
                    try { data = message.data ? JSON.parse(message.data) : null; } catch { continue; }
                    if (message.event === 'hello') {
                        const hello = data as LiveHello;
                        attempt = 0;
                        handlers.onConnected?.(hello);
                        handlers.onStatus('live');
                        // Nach einem Abbruch ohne Wiederaufnahme fehlen Signale
                        if (connectedBefore && !hello.resumed) resync();
                        connectedBefore = true;
                    } else if (message.event === 'change') {
                        if (data && isLiveTopic(data.topic)) handlers.onSignal(data as LiveSignal);
                    } else if (message.event === 'transient') {
                        if (data && typeof data.kind === 'string') handlers.onTransient?.(data as LiveTransient);
                    } else if (message.event === 'resync') {
                        resync();
                    } else if (message.event === 'bye') {
                        bye = data?.reason ?? 'removed';
                    }
                }
            }
        } catch (error) {
            if (!stopped) log.debug('Live stream interrupted', { error: (error as Error)?.message });
        } finally {
            clearTimeout(watchdog);
        }
        if (stopped) return;
        if (bye === 'removed' || bye === 'deleted') {
            stopped = true;
            handlers.onStatus('offline');
            handlers.onBye(bye);
            return;
        }
        // Abgemeldet woanders (Passwort/Username geändert): mit dem aktuellen Token neu versuchen, sonst 401
        scheduleRetry();
    };

    void run();
    return () => {
        stopped = true;
        clearTimeout(retryTimer);
        controller?.abort();
    };
}
