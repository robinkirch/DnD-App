import { randomBytes } from 'crypto';
import type { Response } from 'express';
import {
    LIVE_BUFFER_SIZE, LIVE_EVENTS, LIVE_HEARTBEAT_SECONDS, LIVE_MAX_CONNECTIONS_PER_USER, LIVE_RETRY_MS, LIVE_TRANSIENT_INTERVAL_MS,
    liveEventId, parseLiveEventId, type LiveByeReason, type LiveHello, type LivePresenceWhere, type LiveSignal, type LiveTopic, type LiveTransient,
} from '@tavern/shared';
import logger from '../logger';

/**
 * Signalbus für Live-Updates (Plan: docs/live-updates.md).
 *
 * Hält je Kampagne die offenen SSE-Verbindungen, eine laufende Nummer und einen Ringpuffer der letzten Signale
 * (Wiederaufnahme per `Last-Event-ID`). Signale enthalten nie Inhalte – der Browser lädt über die normale API nach.
 *
 * Wichtig: Alles liegt im Arbeitsspeicher und gilt nur, solange das Backend in EINEM Prozess läuft
 * (auf dem Server geprüft 2026-12-12). Laufen je mehrere Prozesse, braucht es einen gemeinsamen Kanal (DB/Redis).
 */

export interface LiveSignalInput {
    topic: LiveTopic;
    id?: string;
    scope?: string;
    /** Nur an den DM der Kampagne (verborgene Karten, „nur DM“-Markierungen …). */
    dmOnly?: boolean;
    /** Nicht an den DM, auch nicht in seiner Spielersicht (Dokumente, die Spieler vor ihm verbergen). */
    playersOnly?: boolean;
}

interface StoredSignal extends LiveSignal { dmOnly: boolean; playersOnly: boolean }

interface Connection {
    id: string;
    username: string;
    isDm: boolean;
    /** Spielersicht des DMs: bekommt alles wie ein Spieler, zählt aber nicht als anwesend. */
    observer: boolean;
    res: Response;
    /** Präsenz: wo diese Verbindung gerade ist und wann sich das zuletzt geändert hat. */
    where: LivePresenceWhere;
    whereAt: number;
    /** Letzte flüchtige Nachricht (Drosselung). */
    transientAt: number;
}

interface Channel {
    /** Kennung der Sitzung: gleich für alle, die gerade in dieser Kampagne verbunden sind (neu nach Serverstart). */
    sessionId: string;
    seq: number;
    grimoireId: string | null;
    buffer: StoredSignal[];
    connections: Set<Connection>;
}

export const LIVE_LIMITS = { perUser: LIVE_MAX_CONNECTIONS_PER_USER, total: 1000, buffer: LIVE_BUFFER_SIZE } as const;

/** Kennung dieses Serverstarts (Teil jeder Event-ID). */
export const LIVE_BOOT = randomBytes(6).toString('hex');

const channels = new Map<string, Channel>();
let openTotal = 0;
let heartbeat: NodeJS.Timeout | null = null;

const channelOf = (campaignId: string): Channel => {
    let channel = channels.get(campaignId);
    if (!channel) {
        channel = { sessionId: randomBytes(4).toString('hex'), seq: 0, grimoireId: null, buffer: [], connections: new Set() };
        channels.set(campaignId, channel);
        logger.info('Live: Sitzung gestartet', { campaignId, sessionId: channel.sessionId });
    }
    return channel;
};

function write(connection: Connection, text: string): void {
    try {
        connection.res.write(text);
    } catch (error) {
        logger.debug('Live: write failed', { error: (error as Error).message });
    }
}

const eventText = (event: string, data: unknown, id?: string) =>
    `${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;

const publicSignal = ({ dmOnly: _dmOnly, playersOnly: _playersOnly, ...signal }: StoredSignal): LiveSignal => signal;

const reaches = (connection: Connection, signal: StoredSignal) =>
    (!signal.dmOnly || connection.isDm) && (!signal.playersOnly || (!connection.isDm && !connection.observer));

function ensureHeartbeat(): void {
    if (heartbeat) return;
    heartbeat = setInterval(() => {
        for (const channel of channels.values()) {
            for (const connection of channel.connections) write(connection, ': ping\n\n');
        }
    }, LIVE_HEARTBEAT_SECONDS * 1000);
    heartbeat.unref();
}

function stopHeartbeatIfIdle(): void {
    if (openTotal === 0 && heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
    }
}

export class LiveLimitError extends Error {}

/**
 * Öffnet eine Verbindung (Header müssen schon gesendet sein) und schickt `hello`.
 * `lastEventId` = Header `Last-Event-ID`: passende Signale werden nachgeliefert, sonst `resync`.
 * Gibt eine Funktion zum Schließen zurück (bei `req.on('close')` aufrufen).
 */
export function openConnection(options: {
    campaignId: string;
    grimoireId: string | null;
    username: string;
    isDm: boolean;
    observer?: boolean;
    res: Response;
    lastEventId?: string | null;
    /** Kennung der Verbindung (Request-ID des Streams = Zeile im Request-Log); sonst zufällig. */
    id?: string;
}): () => void {
    const channel = channelOf(options.campaignId);
    channel.grimoireId = options.grimoireId;

    const sameUser = [...channels.values()].reduce((sum, c) => sum + [...c.connections].filter(x => x.username === options.username).length, 0);
    if (sameUser >= LIVE_LIMITS.perUser || openTotal >= LIVE_LIMITS.total) throw new LiveLimitError('Too many live connections.');

    const connection: Connection = {
        id: options.id || randomBytes(8).toString('hex'), username: options.username, isDm: options.isDm, observer: !!options.observer, res: options.res,
        where: {}, whereAt: 0, transientAt: 0,
    };
    const before = presenceSnapshot(channel, options.username);
    channel.connections.add(connection);
    openTotal++;
    ensureHeartbeat();

    // Wiederaufnahme: gleiche Serverkennung und die Lücke liegt noch im Puffer
    const last = parseLiveEventId(options.lastEventId);
    const oldest = channel.buffer[0]?.seq ?? channel.seq + 1;
    const resumed = !!last && last.boot === LIVE_BOOT && last.seq <= channel.seq && last.seq >= oldest - 1;

    write(connection, `retry: ${LIVE_RETRY_MS}\n\n`);
    const hello: LiveHello = { boot: LIVE_BOOT, seq: channel.seq, connectionId: connection.id, sessionId: channel.sessionId, resumed };
    write(connection, eventText(LIVE_EVENTS.hello, hello, liveEventId(LIVE_BOOT, channel.seq)));
    if (resumed) {
        for (const signal of channel.buffer) {
            if (signal.seq > last!.seq && reaches(connection, signal)) {
                write(connection, eventText(LIVE_EVENTS.change, publicSignal(signal), liveEventId(LIVE_BOOT, signal.seq)));
            }
        }
    } else if (last) {
        write(connection, eventText(LIVE_EVENTS.resync, { reason: last.boot === LIVE_BOOT ? 'gap' : 'restart' }));
    }

    if (!before.online && !connection.observer) publish(options.campaignId, { topic: 'presence' }, options.username);

    let closed = false;
    return () => {
        if (closed) return;
        closed = true;
        const previous = presenceSnapshot(channel, connection.username);
        channel.connections.delete(connection);
        openTotal--;
        stopHeartbeatIfIdle();
        announcePresence(options.campaignId, connection.username, previous);
    };
}

// ----------------------------------------------------------------------------- Präsenz

interface PresenceSnapshot { online: boolean; isDm: boolean; where: LivePresenceWhere }

/** Online = mindestens eine Verbindung; Ort = der zuletzt geänderte aller Verbindungen des Nutzers (mehrere Tabs). */
function presenceSnapshot(channel: Channel, username: string): PresenceSnapshot {
    let latest: Connection | null = null;
    for (const connection of channel.connections) {
        if (connection.username !== username || connection.observer) continue;
        if (!latest || connection.whereAt >= latest.whereAt) latest = connection;
    }
    return latest ? { online: true, isDm: latest.isDm, where: latest.where } : { online: false, isDm: false, where: {} };
}

const sameWhere = (a: LivePresenceWhere, b: LivePresenceWhere) =>
    a.tab === b.tab && a.section === b.section && a.mapId === b.mapId && a.sheet === b.sheet && a.book === b.book;

/**
 * Signal `presence`, wenn sich für andere etwas geändert hat. Ändert sich nur, was ausschließlich der DM sieht
 * (Reiter, Bogen, Buch), geht es nur an den DM.
 */
function announcePresence(campaignId: string, username: string, before: PresenceSnapshot): void {
    const channel = channels.get(campaignId);
    if (!channel) return;
    const after = presenceSnapshot(channel, username);
    if (before.online === after.online && sameWhere(before.where, after.where)) return;
    const dmOnly = before.online === after.online && before.where.mapId === after.where.mapId;
    publish(campaignId, { topic: 'presence', dmOnly }, username);
}

/**
 * Ort einer Verbindung setzen (ersetzt den bisherigen). false = Verbindung unbekannt oder gehört jemand anderem
 * (z. B. schon geschlossen) – dann neu verbinden.
 */
export function setPresence(campaignId: string, connectionId: string, username: string, where: LivePresenceWhere): boolean {
    const channel = channels.get(campaignId);
    const connection = channel && [...channel.connections].find(c => c.id === connectionId);
    if (!channel || !connection || connection.username !== username) return false;
    const before = presenceSnapshot(channel, username);
    connection.where = Object.fromEntries(Object.entries(where).filter(([, value]) => value !== undefined && value !== '')) as LivePresenceWhere;
    connection.whereAt = Date.now();
    announcePresence(campaignId, username, before);
    return true;
}

/** Alle, die gerade verbunden sind, mit ihrem Ort (ungefiltert – die Route filtert je Betrachter). */
export function presenceOf(campaignId: string): Array<{ username: string; isDm: boolean; where: LivePresenceWhere }> {
    const channel = channels.get(campaignId);
    if (!channel) return [];
    const names = new Set([...channel.connections].filter(c => !c.observer).map(c => c.username));
    return [...names].map(username => {
        const snapshot = presenceSnapshot(channel, username);
        return { username, isDm: snapshot.isDm, where: snapshot.where };
    });
}

/** Wer gerade mit den Augen eines Spielers zuschaut (Spieler und die Spielersicht des DMs); mit `mapId` nur, wer diese Karte offen hat. */
export function playerViewers(campaignId: string, mapId?: string): string[] {
    const connections = [...channels.get(campaignId)?.connections ?? []];
    return [...new Set(connections.filter(c => !c.isDm && (!mapId || c.where.mapId === mapId)).map(c => c.username))];
}

// ----------------------------------------------------------------------------- Flüchtige Nachrichten

/**
 * Flüchtige Nachricht (z. B. Markierung wird gezogen) an alle anderen Verbindungen der Kampagne; nicht gepuffert.
 * Zwischenstände beim Ziehen derselben Verbindung schneller als `LIVE_TRANSIENT_INTERVAL_MS` werden verworfen (nicht `end`, nicht Auswahl).
 * Liefert, ob gesendet wurde.
 */
export function sendTransient(campaignId: string, fromConnectionId: string, message: LiveTransient, options: { dmOnly?: boolean } = {}): boolean {
    const channel = channels.get(campaignId);
    if (!channel) return false;
    const sender = [...channel.connections].find(c => c.id === fromConnectionId && c.username === message.by);
    const now = Date.now();
    // Auswahl und Loslassen nie verwerfen (selten, aber wichtig); nur Zwischenstände beim Ziehen werden gedrosselt
    const throttled = message.kind === 'marker-drag' && !message.end;
    if (sender && throttled && now - sender.transientAt < LIVE_TRANSIENT_INTERVAL_MS * 0.8) return false;
    if (sender && throttled) sender.transientAt = now;
    const text = eventText(LIVE_EVENTS.transient, message);
    for (const connection of channel.connections) {
        if (connection === sender || (options.dmOnly && !connection.isDm)) continue;
        write(connection, text);
    }
    return true;
}

/** Nachricht je Verbindung zusammenstellen (null = nichts senden); nicht gepuffert. */
export function sendToEach(campaignId: string, messageFor: (connection: { username: string; isDm: boolean; observer: boolean; where: LivePresenceWhere }) => LiveTransient | null): void {
    const texts = new Map<LiveTransient, string>();
    for (const connection of channels.get(campaignId)?.connections ?? []) {
        const message = messageFor(connection);
        if (!message) continue;
        if (!texts.has(message)) texts.set(message, eventText(LIVE_EVENTS.transient, message));
        write(connection, texts.get(message)!);
    }
}

/** Andere Dienste hören mit (z. B. um Gemerktes zu verwerfen). */
type SignalListener = (campaignId: string, signal: LiveSignalInput) => void;
const signalListeners = new Set<SignalListener>();
export const onSignal = (listener: SignalListener): void => { signalListeners.add(listener); };

/** Verschickt Signale an alle Verbindungen der Kampagne (dmOnly nur an den DM). */
export function publish(campaignId: string, inputs: LiveSignalInput | LiveSignalInput[], by?: string): void {
    const channel = channelOf(campaignId);
    for (const input of Array.isArray(inputs) ? inputs : [inputs]) {
        for (const listener of signalListeners) listener(campaignId, input);
        const signal: StoredSignal = {
            seq: ++channel.seq,
            topic: input.topic,
            ...(input.id !== undefined ? { id: input.id } : {}),
            ...(input.scope !== undefined ? { scope: input.scope } : {}),
            ...(by ? { by } : {}),
            at: Date.now(),
            dmOnly: !!input.dmOnly,
            playersOnly: !!input.playersOnly,
        };
        channel.buffer.push(signal);
        if (channel.buffer.length > LIVE_LIMITS.buffer) channel.buffer.shift();
        const text = eventText(LIVE_EVENTS.change, publicSignal(signal), liveEventId(LIVE_BOOT, signal.seq));
        for (const connection of channel.connections) {
            if (reaches(connection, signal)) write(connection, text);
        }
    }
}

/**
 * Signale an alle Kampagnen eines Grimoires (Rezepte, Kategorien … gelten in jeder Kampagne des Grimoires).
 * Erreicht nur Kampagnen, für die seit dem Start schon einmal jemand verbunden war – nur die brauchen es.
 */
export function publishGrimoire(grimoireId: string, inputs: LiveSignalInput | LiveSignalInput[], by?: string): void {
    for (const [campaignId, channel] of channels) {
        if (channel.grimoireId === grimoireId) publish(campaignId, inputs, by);
    }
}

/** Beendet Verbindungen (alle der Kampagne oder nur die eines Nutzers) mit `bye`. */
export function kick(campaignId: string, reason: LiveByeReason, username?: string): void {
    const channel = channels.get(campaignId);
    if (!channel) return;
    for (const connection of [...channel.connections]) {
        if (username && connection.username !== username) continue;
        write(connection, eventText(LIVE_EVENTS.bye, { reason }));
        connection.res.end();
    }
}

/** Beendet alle Verbindungen eines Nutzers in allen Kampagnen (Passwortwechsel, Konto gelöscht). */
export function kickUser(username: string, reason: LiveByeReason): void {
    for (const campaignId of channels.keys()) kick(campaignId, reason, username);
}

/** Offene Verbindungen (für Diagnose und Tests). */
export function liveStats(campaignId?: string): { open: number; campaign?: number } {
    return { open: openTotal, ...(campaignId ? { campaign: channels.get(campaignId)?.connections.size ?? 0 } : {}) };
}

/** Nur für Tests: alles zurücksetzen. */
export function resetLiveBus(): void {
    for (const channel of channels.values()) for (const connection of channel.connections) connection.res.end();
    channels.clear();
    openTotal = 0;
    stopHeartbeatIfIdle();
}
