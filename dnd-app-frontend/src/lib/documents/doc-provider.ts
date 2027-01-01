'use client';

import * as Y from 'yjs';
import type { Provider, ProviderAwareness, UserState } from '@lexical/yjs';
import { DOCUMENT_AWARENESS, type LiveDocMessage, type LiveTransient } from '@tavern/shared';
import { sendDocumentAwareness, syncDocument } from '@/lib/data-service';
import { logger } from '@/lib/logger';

const log = logger.scope('documents');

/**
 * Yjs-Provider für die gemeinsamen Dokumente – ohne WebSocket, über die vorhandene Live-Verbindung:
 * eigene Änderungen gehen gesammelt per POST `…/sync` an den Server, fremde kommen als flüchtige
 * Nachricht `doc-update` (Live-Stream). Was unterwegs verloren geht, holt der regelmäßige Abgleich
 * über den Stand-Vektor nach (Yjs ist idempotent, doppelt Ankommendes schadet nicht).
 * Schreibmarken (awareness) laufen genauso über `…/awareness` → `doc-awareness`.
 */

const ORIGIN_SERVER = 'server';
/** Eigene Änderungen so lange sammeln, bevor sie gesendet werden. */
const SEND_DELAY_MS = 100;
/** Abgleich mit dem Server als Sicherheitsnetz. */
const RESYNC_MS = 30_000;
const RETRY_MS = 2_000;

type Listener = (...args: any[]) => void;

/** Kein Recht mehr oder gelöscht: nicht erneut versuchen. */
const isGone = (error: unknown) => {
    const status = (error as { status?: number } | null)?.status;
    return status === 403 || status === 404;
};

const toBase64 = (bytes: Uint8Array): string => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(s);
};
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), c => c.charCodeAt(0));

/** Schreibmarken aller Teilnehmer (Schnittstelle, die Lexical erwartet). */
class DocAwareness implements ProviderAwareness {
    private states = new Map<number, UserState>();
    private seen = new Map<number, number>();
    private listeners = new Set<() => void>();
    constructor(private readonly clientId: number, private readonly onLocal: () => void) {}

    getLocalState = () => this.states.get(this.clientId) ?? null;
    getStates = () => this.states;
    on = (_type: 'update', cb: () => void) => { this.listeners.add(cb); };
    off = (_type: 'update', cb: () => void) => { this.listeners.delete(cb); };
    setLocalState = (state: UserState | null) => {
        if (state) this.states.set(this.clientId, state); else this.states.delete(this.clientId);
        this.emit();
        this.onLocal();
    };
    setLocalStateField = (field: string, value: unknown) => {
        const current = this.states.get(this.clientId);
        if (!current) return;
        this.setLocalState({ ...current, [field]: value });
    };

    /** Fremder Stand kommt an (null = hat das Dokument verlassen). */
    setRemote(client: number, state: UserState | null) {
        if (client === this.clientId) return;
        if (state) { this.states.set(client, state); this.seen.set(client, Date.now()); } else { this.states.delete(client); this.seen.delete(client); }
        this.emit();
    }

    /** Teilnehmer ohne Lebenszeichen entfernen. */
    expire(now: number) {
        let changed = false;
        for (const [client, at] of this.seen) {
            if (now - at > DOCUMENT_AWARENESS.ttlMs) { this.states.delete(client); this.seen.delete(client); changed = true; }
        }
        if (changed) this.emit();
    }

    clearRemote() {
        const local = this.getLocalState();
        this.states.clear();
        this.seen.clear();
        if (local) this.states.set(this.clientId, local);
        this.emit();
    }

    private emit() { for (const cb of this.listeners) cb(); }
}

export interface DocProviderOptions {
    campaignId: string;
    docId: string;
    generation: number;
    doc: Y.Doc;
    /** `subscribeTransient` der Live-Verbindung. */
    subscribeTransient: (listener: (message: LiveTransient) => void) => () => void;
    /** Ein alter Stand wurde zurückgeholt (neue Generation): der Editor muss neu aufgebaut werden. */
    onReload: (generation: number) => void;
    /** Verbunden (Server-Stand geladen) oder nicht. */
    onStatus?: (connected: boolean) => void;
    /** Schreibgeschützt (z. B. Spielersicht des DM): keine eigenen Änderungen senden. */
    readOnly?: boolean;
}

export class DocProvider implements Provider {
    readonly awareness: DocAwareness;
    private readonly listeners = new Map<string, Set<Listener>>();
    private connected = false;
    private pending: Uint8Array[] = [];
    private sendTimer: ReturnType<typeof setTimeout> | null = null;
    private sending = false;
    private resyncTimer: ReturnType<typeof setInterval> | null = null;
    private awarenessTimer: ReturnType<typeof setTimeout> | null = null;
    private awarenessRepeat: ReturnType<typeof setInterval> | null = null;
    private lastAwarenessAt = 0;
    private unsubscribe: (() => void) | null = null;
    private reloaded = false;
    private session = 0;
    private synced = false;
    /** Dokument weg oder kein Recht mehr: nichts mehr senden. */
    private gone = false;

    constructor(private readonly options: DocProviderOptions) {
        this.awareness = new DocAwareness(options.doc.clientID, () => this.scheduleAwareness());
    }

    get doc() { return this.options.doc; }

    on(type: string, cb: Listener) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(cb);
    }
    off(type: string, cb: Listener) { this.listeners.get(type)?.delete(cb); }
    private emit(type: string, ...args: unknown[]) { for (const cb of this.listeners.get(type) ?? []) cb(...args); }

    /**
     * Synchron (kein Promise): Lexical trennt sonst im StrictMode erst nach dem Promise und damit die zweite Verbindung.
     * `session` zählt die Verbindungen, damit Antworten einer alten nichts mehr melden.
     */
    connect(): void {
        if (this.connected || this.gone) return;
        this.connected = true;
        this.session++;
        this.options.doc.on('update', this.onLocalUpdate);
        this.unsubscribe = this.options.subscribeTransient(this.onTransient);
        this.resyncTimer = setInterval(() => {
            this.awareness.expire(Date.now());
            void this.resync();
        }, RESYNC_MS);
        this.awarenessRepeat = setInterval(() => this.scheduleAwareness(true), DOCUMENT_AWARENESS.repeatMs);
        void this.resync(true);
    }

    disconnect(): void {
        if (!this.connected) return;
        this.connected = false;
        this.options.doc.off('update', this.onLocalUpdate);
        this.unsubscribe?.();
        this.unsubscribe = null;
        if (this.resyncTimer) clearInterval(this.resyncTimer);
        if (this.awarenessRepeat) clearInterval(this.awarenessRepeat);
        if (this.awarenessTimer) clearTimeout(this.awarenessTimer);
        this.resyncTimer = this.awarenessRepeat = this.awarenessTimer = null;
        // Offenes noch senden, Schreibmarke abmelden.
        void this.flush();
        if (!this.options.readOnly && !this.gone) {
            sendDocumentAwareness(this.options.campaignId, this.options.docId, {
                generation: this.options.generation, client: this.options.doc.clientID, state: null,
            }).catch(() => undefined);
        }
        this.awareness.clearRemote();
        this.emit('status', { status: 'disconnected' });
        this.options.onStatus?.(false);
    }

    /** Stand mit dem Server abgleichen: schickt Offenes und holt, was fehlt. */
    private async resync(initial = false): Promise<void> {
        const { campaignId, docId, generation, doc } = this.options;
        const session = this.session;
        try {
            const response = await syncDocument(campaignId, docId, {
                generation, client: doc.clientID, stateVector: toBase64(Y.encodeStateVector(doc)),
            });
            if (!this.connected || session !== this.session) return;
            if (response.generation !== generation) return this.reload(response.generation);
            if (response.update) Y.applyUpdate(doc, fromBase64(response.update), ORIGIN_SERVER);
            // Hat der Server etwas nicht, was wir haben (z. B. nach einem Neustart), schicken wir es nach.
            const missing = Y.encodeStateAsUpdate(doc, fromBase64(response.stateVector));
            if (!this.options.readOnly && missing.length > 2) this.queue(missing);
            if (initial) {
                this.emit('status', { status: 'connected' });
                // Nur einmal je Provider: Lexical legt bei jedem `sync` in einem leeren Dokument einen Startabsatz an.
                if (!this.synced) { this.synced = true; this.emit('sync', true); }
                this.options.onStatus?.(true);
            }
        } catch (error) {
            if (isGone(error)) { this.stop(); return; }
            log.warn('Dokument: Abgleich fehlgeschlagen', { docId, error });
            if (initial && this.connected && session === this.session) setTimeout(() => { if (this.connected && session === this.session) void this.resync(true); }, RETRY_MS);
        }
    }

    private reload(generation: number) {
        if (this.reloaded) return;
        this.reloaded = true;
        this.options.onReload(generation);
    }

    private onLocalUpdate = (update: Uint8Array, origin: unknown) => {
        if (origin === ORIGIN_SERVER || this.options.readOnly) return;
        this.queue(update);
    };

    private queue(update: Uint8Array) {
        this.pending.push(update);
        if (!this.sendTimer) this.sendTimer = setTimeout(() => { this.sendTimer = null; void this.flush(); }, SEND_DELAY_MS);
    }

    /** Nicht mehr senden (Dokument gelöscht oder nicht mehr freigegeben). */
    private stop() {
        this.gone = true;
        this.pending = [];
        if (this.sendTimer) clearTimeout(this.sendTimer);
        this.sendTimer = null;
        this.disconnect();
    }

    private async flush(): Promise<void> {
        if (this.gone) { this.pending = []; return; }
        if (this.sending || this.pending.length === 0) return;
        this.sending = true;
        const batch = this.pending;
        this.pending = [];
        const { campaignId, docId, generation, doc } = this.options;
        try {
            const response = await syncDocument(campaignId, docId, {
                generation, client: doc.clientID, update: toBase64(Y.mergeUpdates(batch)),
            });
            if (response.generation !== generation) this.reload(response.generation);
        } catch (error) {
            if (isGone(error)) { this.stop(); return; }
            // Zurück in die Warteschlange, später erneut.
            this.pending = [...batch, ...this.pending];
            log.warn('Dokument: Senden fehlgeschlagen', { docId, error });
            if (this.connected && !this.sendTimer) this.sendTimer = setTimeout(() => { this.sendTimer = null; void this.flush(); }, RETRY_MS);
        } finally {
            this.sending = false;
        }
        if (this.pending.length > 0 && this.connected && !this.sendTimer) {
            this.sendTimer = setTimeout(() => { this.sendTimer = null; void this.flush(); }, SEND_DELAY_MS);
        }
    }

    private onTransient = (message: LiveTransient) => {
        if (!('docId' in message) || message.docId !== this.options.docId) return;
        const doc = message as LiveDocMessage;
        if (doc.kind === 'doc-reload') {
            if (doc.generation !== this.options.generation) this.reload(doc.generation);
            return;
        }
        if (doc.generation !== this.options.generation) return;
        if (doc.kind === 'doc-update') {
            if (doc.client === this.options.doc.clientID) return;
            try {
                Y.applyUpdate(this.options.doc, fromBase64(doc.update), ORIGIN_SERVER);
            } catch (error) {
                log.warn('Dokument: fremde Änderung unlesbar', { error });
                void this.resync();
            }
        } else if (doc.kind === 'doc-awareness') {
            const isNew = !this.awareness.getStates().has(doc.client);
            this.awareness.setRemote(doc.client, deserializeState(doc.state as Record<string, unknown> | null));
            // Neuer Teilnehmer: eigene Schreibmarke gleich zeigen, nicht erst nach 15 s.
            if (isNew && doc.state) this.scheduleAwareness(true);
        }
    };

    /** Eigene Schreibmarke melden (gedrosselt). */
    private scheduleAwareness(force = false) {
        if (!this.connected || this.gone || this.options.readOnly) return;
        if (this.awarenessTimer) return;
        const wait = force ? 0 : Math.max(0, DOCUMENT_AWARENESS.throttleMs - (Date.now() - this.lastAwarenessAt));
        this.awarenessTimer = setTimeout(() => {
            this.awarenessTimer = null;
            this.lastAwarenessAt = Date.now();
            const state = this.awareness.getLocalState();
            sendDocumentAwareness(this.options.campaignId, this.options.docId, {
                generation: this.options.generation, client: this.options.doc.clientID,
                state: state ? serializeState(state) : null,
            }).catch(() => undefined);
        }, wait);
    }
}

/** Schreibmarke als JSON (RelativePosition-Instanzen → JSON; Lexical erwartet auf der Gegenseite wieder Instanzen). */
function serializeState(state: UserState): Record<string, unknown> {
    return {
        ...state,
        anchorPos: state.anchorPos ? Y.relativePositionToJSON(state.anchorPos) : null,
        focusPos: state.focusPos ? Y.relativePositionToJSON(state.focusPos) : null,
    };
}

/** Gegenstück zu `serializeState` für ankommende Schreibmarken. */
export function deserializeState(state: Record<string, unknown> | null): UserState | null {
    if (!state) return null;
    const rel = (value: unknown) => (value ? Y.createRelativePositionFromJSON(value) : null);
    return { ...(state as UserState), anchorPos: rel(state.anchorPos), focusPos: rel(state.focusPos) };
}

/** Nur lesen: zeigt einen gespeicherten Stand (Version) ohne Verbindung zum Server. */
export class StaticDocProvider implements Provider {
    readonly awareness: DocAwareness;
    private readonly listeners = new Map<string, Set<Listener>>();

    constructor(private readonly doc: Y.Doc, private readonly state: string) {
        this.awareness = new DocAwareness(doc.clientID, () => undefined);
    }

    on(type: string, cb: Listener) {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(cb);
    }
    off(type: string, cb: Listener) { this.listeners.get(type)?.delete(cb); }

    connect(): void {
        try { Y.applyUpdate(this.doc, fromBase64(this.state), ORIGIN_SERVER); } catch (error) { log.warn('Version unlesbar', { error }); }
        // Erst nach dem Aufbau der Bindung melden (Lexical hört danach zu).
        setTimeout(() => {
            for (const cb of this.listeners.get('status') ?? []) cb({ status: 'connected' });
            for (const cb of this.listeners.get('sync') ?? []) cb(true);
        }, 0);
    }
    disconnect(): void { /* nichts zu tun */ }
}
