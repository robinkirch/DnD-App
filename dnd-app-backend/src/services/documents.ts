import * as Y from 'yjs';
import { DOCUMENT_LIMITS, documentVersionsToDrop, shouldSnapshotDocument, type DocumentAccess } from '@tavern/shared';
import type { Queryable } from '../db';
import { generateId } from '../util';
import { HttpError } from '../httpError';
import logger from '../logger';

/**
 * Dokumente der Spieler im Arbeitsspeicher (wie der Nebel in `mapFog.ts`).
 *
 * Wer ein Dokument benutzt, lädt es hierher; Änderungen (Yjs-Updates) werden zusammengeführt und gesammelt gespeichert
 * (`SAVE_DELAY_MS`, höchstens so viel geht bei einem Absturz verloren). Ein Takt legt Versionen nach der Regel in
 * `@tavern/shared` (`shouldSnapshotDocument`) an und räumt alte weg (`documentVersionsToDrop`).
 *
 * Gilt nur, solange das Backend in EINEM Prozess läuft (auf dem Server geprüft 2026-12-12).
 */

const SAVE_DELAY_MS = 1000;
const TICK_MS = 60_000;
/** Unbenutzte Dokumente ohne offene Änderungen fallen nach dieser Zeit aus dem Speicher. */
const IDLE_EVICT_MS = 15 * 60_000;

export interface DocumentRow extends DocumentAccess {
    id: string;
    campaignId: string;
    generation: number;
    updatedAt: number;
}

export interface OpenDocument {
    id: string;
    campaignId: string;
    pool: Queryable;
    doc: Y.Doc;
    generation: number;
    /** Rechte (für das Verteilen an Verbindungen), nach PATCH aktualisiert. */
    access: DocumentAccess;
    unsaved: boolean;
    timer: NodeJS.Timeout | null;
    /** Kette der Speichervorgänge (nie zwei gleichzeitig). */
    queue: Promise<void>;
    dirtySince: number | null;
    lastChangeAt: number | null;
    /** Grimoire-Users.id seit der letzten Version. */
    authors: Set<string>;
    lastUserId: string | null;
    lastUsed: number;
    /** Stand zu groß: keine weiteren Änderungen. */
    full: boolean;
}

const open = new Map<string, OpenDocument>();
const loading = new Map<string, Promise<OpenDocument>>();
let ticker: NodeJS.Timeout | null = null;

const toBuffer = (value: unknown): Uint8Array | null =>
    value == null ? null : value instanceof Uint8Array ? value : Buffer.isBuffer(value) ? value : typeof value === 'string' ? Buffer.from(value, 'base64') : null;

function ensureTicker(): void {
    if (ticker) return;
    ticker = setInterval(() => void tick(), TICK_MS);
    ticker.unref();
}

/** Dokument benutzen (laden, falls nötig). `row` aus der DB, Rechte sind vorher geprüft. */
export async function useDocument(pool: Queryable, row: DocumentRow): Promise<OpenDocument> {
    const current = open.get(row.id);
    if (current && current.generation === row.generation) {
        current.lastUsed = Date.now();
        current.access = { kind: row.kind, ownerUsername: row.ownerUsername, dmVisible: row.dmVisible };
        current.pool = pool;
        return current;
    }
    const pending = loading.get(row.id);
    if (pending) return pending;
    const promise = (async () => {
        if (current) await flushDocument(row.id);
        const [[stateRow]]: any = await pool.execute('SELECT state, generation, updatedAt FROM Documents WHERE id = ?', [row.id]);
        const [[last]]: any = await pool.execute('SELECT MAX(createdAt) AS at FROM DocumentVersions WHERE documentId = ?', [row.id]);
        const doc = new Y.Doc();
        const state = toBuffer(stateRow?.state);
        if (state && state.length > 0) Y.applyUpdate(doc, state);
        const updatedAt = Number(stateRow?.updatedAt ?? row.updatedAt);
        const lastVersion = last?.at == null ? null : Number(last.at);
        // Nach einem Neustart: geschrieben nach der letzten Version → gilt als offene Änderung (Version beim nächsten Takt nach Ruhezeit)
        const dirty = !!state && state.length > 0 && (lastVersion == null || updatedAt > lastVersion);
        const entry: OpenDocument = {
            id: row.id, campaignId: row.campaignId, pool, doc, generation: Number(stateRow?.generation ?? row.generation),
            access: { kind: row.kind, ownerUsername: row.ownerUsername, dmVisible: row.dmVisible },
            unsaved: false, timer: null, queue: Promise.resolve(),
            dirtySince: dirty ? updatedAt : null, lastChangeAt: dirty ? updatedAt : null,
            authors: new Set(), lastUserId: null, lastUsed: Date.now(), full: (state?.length ?? 0) > DOCUMENT_LIMITS.stateBytes,
        };
        open.set(row.id, entry);
        ensureTicker();
        return entry;
    })();
    loading.set(row.id, promise);
    try {
        return await promise;
    } finally {
        loading.delete(row.id);
    }
}

/** Änderung übernehmen. Liefert, ob sich etwas geändert hat. */
export function applyDocumentUpdate(entry: OpenDocument, update: Uint8Array, userId: string): boolean {
    if (update.length > DOCUMENT_LIMITS.updateBytes) throw new HttpError(413, 'Update too large.');
    if (entry.full) throw new HttpError(413, 'Document is too large.');
    let changed = false;
    const mark = () => { changed = true; };
    entry.doc.on('update', mark);
    try {
        Y.applyUpdate(entry.doc, update, 'remote');
    } catch (error) {
        throw new HttpError(400, `Invalid update: ${(error as Error).message}`);
    } finally {
        entry.doc.off('update', mark);
    }
    entry.lastUsed = Date.now();
    if (!changed) return false;
    const now = Date.now();
    entry.dirtySince ??= now;
    entry.lastChangeAt = now;
    entry.authors.add(userId);
    entry.lastUserId = userId;
    entry.unsaved = true;
    entry.timer ??= setTimeout(() => void flushDocument(entry.id), SAVE_DELAY_MS);
    entry.timer.unref?.();
    return true;
}

/** Was dem Absender mit `stateVector` fehlt (ohne: der ganze Stand). */
export function documentDiff(entry: OpenDocument, stateVector?: Uint8Array): Uint8Array {
    return stateVector ? Y.encodeStateAsUpdate(entry.doc, stateVector) : Y.encodeStateAsUpdate(entry.doc);
}

export const documentStateVector = (entry: OpenDocument): Uint8Array => Y.encodeStateVector(entry.doc);

async function save(entry: OpenDocument): Promise<void> {
    if (!entry.unsaved) return;
    entry.unsaved = false;
    const state = Y.encodeStateAsUpdate(entry.doc);
    if (state.length > DOCUMENT_LIMITS.stateBytes) {
        entry.full = true;
        logger.warn('Document is too large, further changes are refused', { documentId: entry.id, bytes: state.length });
    }
    try {
        await entry.pool.execute('UPDATE Documents SET state = ?, updatedAt = ?, updatedBy = COALESCE(?, updatedBy) WHERE id = ? AND generation = ?',
            [Buffer.from(state), entry.lastChangeAt ?? Date.now(), entry.lastUserId, entry.id, entry.generation]);
    } catch (error) {
        entry.unsaved = true; // beim nächsten Mal erneut
        logger.error('Saving document failed', { documentId: entry.id, error });
    }
}

/** Offene Änderungen sofort speichern. */
export function flushDocument(id: string): Promise<void> {
    const entry = open.get(id);
    if (!entry) return Promise.resolve();
    if (entry.timer) { clearTimeout(entry.timer); entry.timer = null; }
    entry.queue = entry.queue.then(() => save(entry));
    return entry.queue;
}

export const flushAllDocuments = async (): Promise<void> => { await Promise.all([...open.keys()].map(flushDocument)); };

/** Version anlegen (vorher speichern) und alte entfernen. */
export async function snapshotDocument(entry: OpenDocument, options: { beforeRestore?: boolean } = {}): Promise<void> {
    await flushDocument(entry.id);
    const now = Date.now();
    const authors = [...entry.authors];
    entry.dirtySince = null;
    entry.authors.clear();
    await entry.pool.execute('INSERT INTO DocumentVersions (id, documentId, createdAt, state, authors, beforeRestore) VALUES (?, ?, ?, ?, ?, ?)',
        [await generateId(), entry.id, now, Buffer.from(Y.encodeStateAsUpdate(entry.doc)), JSON.stringify(authors), options.beforeRestore ? 1 : 0]);
    await pruneVersions(entry.pool, entry.id);
}

export async function pruneVersions(pool: Queryable, documentId: string): Promise<number> {
    const [rows]: any = await pool.execute('SELECT id, createdAt FROM DocumentVersions WHERE documentId = ?', [documentId]);
    const drop = documentVersionsToDrop((rows as any[]).map(row => ({ id: row.id as string, createdAt: Number(row.createdAt) })));
    if (drop.length === 0) return 0;
    await pool.execute(`DELETE FROM DocumentVersions WHERE id IN (${drop.map(() => '?').join(',')})`, drop.map(v => v.id));
    return drop.length;
}

/**
 * Alten Stand zurückholen: der jetzige Stand wird vorher als Version gesichert (falls seit der letzten geändert),
 * dann ersetzt ein neues Yjs-Dokument den Stand (neue `generation`, die Browser laden neu).
 */
export async function restoreDocument(entry: OpenDocument, state: Uint8Array, userId: string): Promise<number> {
    if (entry.dirtySince != null || entry.unsaved) await snapshotDocument(entry, { beforeRestore: true });
    else await flushDocument(entry.id);
    const doc = new Y.Doc();
    Y.applyUpdate(doc, state);
    const generation = entry.generation + 1;
    const now = Date.now();
    await entry.pool.execute('UPDATE Documents SET state = ?, generation = ?, updatedAt = ?, updatedBy = ? WHERE id = ?',
        [Buffer.from(Y.encodeStateAsUpdate(doc)), generation, now, userId, entry.id]);
    entry.doc.destroy();
    entry.doc = doc;
    entry.generation = generation;
    entry.dirtySince = null;
    entry.lastChangeAt = now;
    entry.authors.clear();
    entry.full = false;
    return generation;
}

/** Dokument gelöscht: aus dem Speicher, ohne zu speichern. */
export function forgetDocument(id: string): void {
    const entry = open.get(id);
    if (!entry) return;
    if (entry.timer) clearTimeout(entry.timer);
    entry.doc.destroy();
    open.delete(id);
}

export const openDocument = (id: string): OpenDocument | undefined => open.get(id);

/** Takt: Versionen nach der Regel, Unbenutztes aus dem Speicher. Exportiert für Tests. */
export async function tick(now = Date.now()): Promise<void> {
    for (const entry of [...open.values()]) {
        try {
            if (shouldSnapshotDocument(entry, now)) await snapshotDocument(entry);
            else if (entry.unsaved) await flushDocument(entry.id);
            if (!entry.unsaved && entry.dirtySince == null && now - entry.lastUsed > IDLE_EVICT_MS) {
                entry.doc.destroy();
                open.delete(entry.id);
            }
        } catch (error) {
            logger.error('Document tick failed', { documentId: entry.id, error });
        }
    }
}

/** Nur für Tests. */
export function resetDocuments(): void {
    for (const entry of open.values()) { if (entry.timer) clearTimeout(entry.timer); entry.doc.destroy(); }
    open.clear();
    loading.clear();
    if (ticker) { clearInterval(ticker); ticker = null; }
}
