/**
 * Dokumente der Spieler (Reiter „Chronik“): gemeinsame Dokumente, in denen alle gleichzeitig schreiben, und je Spieler eine
 * private Notiz. Inhalt = Yjs-Dokument (Lexical-Editor), der Server speichert nur den Stand und verteilt Änderungen.
 *
 * Entscheidungen des Users (2027-01-01):
 * - Spieler legen beliebig viele Dokumente an, Sessions bleiben beim DM.
 * - Alle Spieler dürfen jedes gemeinsame Dokument ändern, umbenennen, löschen, für den DM freigeben oder verbergen.
 * - Der DM sieht und bearbeitet nur freigegebene Dokumente, legt selbst keine an.
 * - Jeder Spieler hat genau eine private Notiz; niemand sonst sieht sie, auch der DM nicht.
 * - Versionen: nach 10 Minuten Schreiben oder 10 Minuten Ruhe (nur mit Änderung); behalten werden alle Stände der letzten
 *   3 Tage mit Versionen, ein neuer Tag verdrängt den ältesten. Zurückholen darf jeder, der das Dokument bearbeiten darf.
 */

export const DOCUMENT_KINDS = ['shared', 'private'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_LIMITS = {
    title: 120,
    /** Gemeinsame Dokumente je Kampagne. */
    perCampaign: 200,
    /** Gespeicherter Yjs-Stand (Bytes). */
    stateBytes: 2 * 1024 * 1024,
    /** Eine Änderung (Bytes, vor Base64). */
    updateBytes: 512 * 1024,
    /** Zustand der Schreibmarke eines Nutzers (Zeichen JSON). */
    awarenessChars: 4000,
} as const;

/** Versionen: Abstand beim Schreiben, Ruhezeit, behaltene Tage. */
export const DOCUMENT_VERSION_RULES = {
    writeMs: 10 * 60 * 1000,
    idleMs: 10 * 60 * 1000,
    keepDays: 3,
} as const;

/** Tage der Versionen zählen in dieser Zeitzone (die Gruppe spielt in Deutschland). */
export const DOCUMENT_TIME_ZONE = 'Europe/Berlin';

/** Schreibmarke gilt bei den anderen so lange ohne neue Meldung; der Browser meldet sie spätestens alle `repeatMs`. */
export const DOCUMENT_AWARENESS = { repeatMs: 15_000, ttlMs: 40_000, throttleMs: 150 } as const;

/** Tag (JJJJ-MM-TT) eines Zeitpunkts in `DOCUMENT_TIME_ZONE`. */
export function documentDay(ms: number, timeZone: string = DOCUMENT_TIME_ZONE): string {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(ms));
    const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
    return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Soll jetzt eine Version entstehen? `dirtySince` = erste Änderung seit der letzten Version (null = nichts geändert),
 * `lastChangeAt` = letzte Änderung.
 */
export function shouldSnapshotDocument(state: { dirtySince: number | null; lastChangeAt: number | null }, now: number): boolean {
    if (state.dirtySince == null) return false;
    if (now - state.dirtySince >= DOCUMENT_VERSION_RULES.writeMs) return true;
    return state.lastChangeAt != null && now - state.lastChangeAt >= DOCUMENT_VERSION_RULES.idleMs;
}

/** Welche Versionen wegfallen: alles außer den Tagen `keepDays` mit den neuesten Versionen. */
export function documentVersionsToDrop<T extends { createdAt: number }>(versions: readonly T[], timeZone: string = DOCUMENT_TIME_ZONE): T[] {
    const days = [...new Set(versions.map(v => documentDay(v.createdAt, timeZone)))].sort().reverse();
    const kept = new Set(days.slice(0, DOCUMENT_VERSION_RULES.keepDays));
    return versions.filter(v => !kept.has(documentDay(v.createdAt, timeZone)));
}

// ----------------------------------------------------------------------------- Rechte

export interface DocumentAccess {
    kind: DocumentKind;
    /** Private Notiz: Username des Spielers. */
    ownerUsername: string | null;
    dmVisible: boolean;
}

/**
 * Betrachter. `isDm` = DM der Kampagne, auch in der Spielersicht (die darf verborgene Dokumente nicht zeigen).
 */
export interface DocumentViewer {
    username: string;
    isDm: boolean;
}

/** Lesen und Schreiben (wer lesen darf, darf auch schreiben und Stände zurückholen). */
export function canUseDocument(doc: DocumentAccess, viewer: DocumentViewer): boolean {
    if (doc.kind === 'private') return !viewer.isDm && doc.ownerUsername === viewer.username;
    return viewer.isDm ? doc.dmVisible : true;
}

/** Anlegen, Umbenennen, Löschen, Freigeben/Verbergen: nur Spieler, nur gemeinsame Dokumente. */
export function canManageDocument(doc: DocumentAccess, viewer: DocumentViewer): boolean {
    return doc.kind === 'shared' && !viewer.isDm;
}

export const canCreateDocument = (viewer: DocumentViewer) => !viewer.isDm;

// ----------------------------------------------------------------------------- Live

/** Änderung am Yjs-Dokument (Base64), an alle, die es benutzen dürfen. `client` = Yjs-clientID des Absenders. */
export interface LiveDocUpdate { kind: 'doc-update'; docId: string; generation: number; update: string; client: number; by: string }
/** Schreibmarke/Auswahl eines Nutzers (Zustand wie bei Lexical/Yjs), null = hat das Dokument verlassen. */
export interface LiveDocAwareness { kind: 'doc-awareness'; docId: string; generation: number; client: number; state: Record<string, unknown> | null; by: string }
/** Ein alter Stand wurde zurückgeholt: neu laden (neue `generation`). */
export interface LiveDocReload { kind: 'doc-reload'; docId: string; generation: number; by: string }
export type LiveDocMessage = LiveDocUpdate | LiveDocAwareness | LiveDocReload;
