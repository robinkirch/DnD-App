import type { LiveDocMessage } from './documents';

/**
 * Live-Updates (Server-Sent Events, Plan: docs/live-updates.md).
 *
 * Der Server meldet je Kampagne nur, WAS sich geändert hat („Signal“), nie Inhalte.
 * Der Browser lädt den Bereich danach über die normale API nach – Rechte, Nebel und verdeckte Würfe bleiben beim Server.
 */

/** Bereiche, die sich ändern können. Jeder Bereich entspricht im Frontend einem oder mehreren Query-Schlüsseln. */
export const LIVE_TOPICS = [
    'campaign',      // Einstellungen, Reiter, Rechte, Tracker, Vorlage der Kampagne
    'members',       // Beitritt, Entfernen, Charaktername/-bild, Username
    'grimoire',      // Rezepte, Kategorien, Seltenheiten, Systemwerte der Items
    'itemOverrides', // Item-Ausnahmen der Kampagne
    'inventory',     // alle Inventare, Geld, Crafting, Ausrüstung
    'characters',    // Charakterbogen (`id` = Username)
    'progression',   // EP, Prüfphase
    'rolls',         // neuer Wurf (`id` = Wurf)
    'rollAnimation', // Aufzeichnung der 3D-Würfel liegt vor (`id` = Wurf)
    'notes',
    'monsters',
    'questboards',
    'sessions',      // Sessions und Session-Notizen
    'log',           // neuer Eintrag im Kampagnenprotokoll
    'maps',          // Karten (auch verbergen, sperren), Spieler-Stempel, Questbrett-Verknüpfung
    'mapMarkers',    // Markierungen (`scope` = Karte)
    'mapStrokes',    // Zeichnungen (`scope` = Karte)
    'mapDoors',      // Türen (`scope` = Karte)
    'mapFog',        // Kriegsnebel und Sicht (`scope` = Karte, `id` = `<Version>:<sightKey>` des neuen Stands)
    'presence',      // wer online ist und wo (Karte; für den DM auch Reiter, Bogen, Buch)
    'spells',
    'sounds',        // Soundboard, laufende Wiedergaben, Geräuschquellen
    'combat',        // Kampf: Teilnehmer, Initiative, Zug und Runde
    'creatures',     // Monstersammlung des DMs (Spieler laden nur Markierungen und Kampf neu, z. B. für ein neues Bild)
    'documents',     // Dokumente der Spieler: Liste, Titel, Freigabe (`id` = Dokument); Inhalte laufen über `transient`
] as const;
export type LiveTopic = (typeof LIVE_TOPICS)[number];

export const isLiveTopic = (value: unknown): value is LiveTopic => typeof value === 'string' && (LIVE_TOPICS as readonly string[]).includes(value);

/** Ein Signal, wie es im Stream ankommt (`event: change`). */
export interface LiveSignal {
    /** Laufende Nummer je Kampagne (seit dem Start des Servers). */
    seq: number;
    topic: LiveTopic;
    /** Betroffener Datensatz (z. B. Notiz, Wurf, Username beim Charakter). */
    id?: string;
    /** Unterbereich (z. B. Karte bei Markierungen). */
    scope?: string;
    /** Username des Auslösers. */
    by?: string;
    /** Zeitpunkt (ms seit 1970). */
    at: number;
}

/** Erstes Ereignis jeder Verbindung (`event: hello`). */
export interface LiveHello {
    /** Kennung des Serverstarts; ändert sie sich, hat der Client Signale verpasst. */
    boot: string;
    seq: number;
    connectionId: string;
    /** Sitzung der Kampagne auf diesem Server: alle, die gemeinsam verbunden sind, sehen dieselbe Kennung. */
    sessionId: string;
    /** true = Wiederaufnahme mit `Last-Event-ID` hat geklappt, verpasste Signale folgen. */
    resumed: boolean;
}

/** Grund für `event: bye` (Verbindung wird vom Server beendet, nicht neu verbinden). */
export type LiveByeReason = 'removed' | 'deleted' | 'signed-out';

/** Ereignisnamen im Stream. Dazu Kommentarzeilen (`: ping`) als Lebenszeichen. */
export const LIVE_EVENTS = { hello: 'hello', change: 'change', resync: 'resync', bye: 'bye', transient: 'transient' } as const;

/**
 * Wo jemand gerade ist (meldet der Browser bei jedem Wechsel, ohne Takt; nur im Arbeitsspeicher des Servers).
 * Spieler sehen von anderen vorerst nur `mapId` (Entscheidung des Users 2026-12-12), der DM alles.
 */
export interface LivePresenceWhere {
    /** Reiter der Kampagnenseite oder `table` (Kartentisch). */
    tab?: string;
    /** Unterreiter (z. B. `sheet`, `inventory`, `map`). */
    section?: string;
    /** Offene Karte. */
    mapId?: string;
    /** Username, dessen Charakterbogen offen ist. */
    sheet?: string;
    /** Offenes Buch am Kartentisch. */
    book?: string;
}

/**
 * Flüchtige Nachricht ohne Speicherung (`event: transient`), z. B. eine Markierung, die gerade gezogen wird.
 * Wird nicht gepuffert und nicht nachgeliefert; das Loslassen speichert wie bisher über die API.
 */
export interface LiveMarkerDrag {
    kind: 'marker-drag';
    mapId: string;
    markerId: string;
    x: number;
    y: number;
    /** true = losgelassen (Speichern folgt über die API). */
    end?: boolean;
    /** Weitere gleichzeitig gezogene Markierungen (Mehrfachauswahl). */
    others?: { markerId: string; x: number; y: number }[];
    by: string;
}
/** Jemand hat eine Markierung ausgewählt (null = Auswahl aufgehoben); kommt wiederholt, solange die Auswahl besteht. */
export interface LiveMarkerSelect {
    kind: 'marker-select';
    mapId: string;
    markerId: string | null;
    /** Mehrfachauswahl: alle ausgewählten Markierungen. */
    markerIds?: string[];
    by: string;
}
/** So oft wiederholt der Browser eine bestehende Auswahl; ohne Wiederholung verfällt sie bei den anderen nach `LIVE_SELECT_TTL_MS`. */
export const LIVE_SELECT_REPEAT_MS = 20_000;
export const LIVE_SELECT_TTL_MS = 45_000;
/**
 * Neuer Nebel bzw. neue Sicht einer Karte, fertig für den Empfänger gerechnet (nur an Verbindungen, die die Karte offen haben).
 * Ausnahme von „nur Signale“: beim Ziehen einer Figur wäre ein Abruf je Schritt zu langsam. Wer eine Nachricht verpasst, merkt es
 * am folgenden Signal `mapFog` (`id`) und holt den Stand über die API.
 */
export interface LiveMapFog {
    kind: 'map-fog';
    mapId: string;
    version: number;
    sightKey: string;
    /** Spieler: Form des Nebels (Bild als Data-URI, Deckkraft = Nebel); fehlt, wenn sich nur die Sicht geändert hat. */
    image?: string;
    /** Spieler: Erkundetes, das gerade nicht sichtbar ist (null = nichts). */
    dim?: string | null;
    /** Spieler: dunkle Bereiche ohne Farben bzw. vom Licht warm hervorgehoben (null = nichts). */
    gray?: string | null;
    gold?: string | null;
    /** DM: Ebene „erkundet“, gilt für den Stand `version - 1`. */
    explored?: string;
    /** DM: Sichtflächen der Figuren. */
    tokens?: { markerId: string; username: string; separated: boolean; polygon: number[] }[];
    /** DM: was die Figuren wirklich sehen (wie `seen` bei `GET …/vision`), null = `tokens` genügen. */
    seen?: string | null;
    by: string;
}
/** Der DM nimmt alle Spieler, die gerade eine Karte offen haben, auf eine andere mit (ohne Rückfrage). */
export interface LiveMapBring { kind: 'map-bring'; mapId: string; by: string }
export type LiveTransient = LiveMarkerDrag | LiveMarkerSelect | LiveMapFog | LiveMapBring | LiveDocMessage;

/**
 * Header für die Spielersicht des DMs (`player`): Der Server antwortet auf Anfragen einer Kampagne wie einem Spieler, schreibende
 * lehnt er ab. Für alle anderen ohne Wirkung.
 */
export const VIEW_AS_HEADER = 'X-View-As';

/** Höchstens so oft schickt der Browser Zwischenstände beim Ziehen (der Server verwirft schnellere). */
export const LIVE_TRANSIENT_INTERVAL_MS = 100;

/** Lebenszeichen: die Proxys auf dem Server trennen nach 60 s ohne Daten (gemessen 2026-12-12). */
export const LIVE_HEARTBEAT_SECONDS = 25;
/** Kommt so lange gar nichts (auch kein Lebenszeichen), gilt die Verbindung als tot. */
export const LIVE_STALE_SECONDS = 60;
/** Wartezeit vor dem ersten Wiederverbinden. */
export const LIVE_RETRY_MS = 3000;
/** Signale je Kampagne, die der Server für die Wiederaufnahme behält. */
export const LIVE_BUFFER_SIZE = 500;
/** Langsames Polling als Sicherheitsnetz, solange die Verbindung steht. */
export const LIVE_FALLBACK_POLL_SECONDS = 60;
/** Höchstzahl offener Verbindungen je Nutzer (z. B. mehrere Tabs). */
export const LIVE_MAX_CONNECTIONS_PER_USER = 8;

/** Event-ID im Stream: `<boot>.<seq>` (für `Last-Event-ID`). */
export const liveEventId = (boot: string, seq: number) => `${boot}.${seq}`;
export function parseLiveEventId(value: string | null | undefined): { boot: string; seq: number } | null {
    const match = /^([\w-]+)\.(\d+)$/.exec(value ?? '');
    return match ? { boot: match[1], seq: Number(match[2]) } : null;
}
