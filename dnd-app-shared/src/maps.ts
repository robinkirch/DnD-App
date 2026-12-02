/**
 * Karten einer Kampagne: Stempel (Markierungsarten), Grenzen und Präsenz.
 *
 * - Der DM lädt Karten als Bild hoch (mehrere je Kampagne), kann sie vor Spielern verbergen und **eine Karte für alle
 *   hervorheben** (Spieler springen dann dorthin).
 * - Markierungen sind **vorgegebene Stempel** mit Text, Farbe, optionalem Verweis und Sichtbarkeit (alle / nur DM).
 *   Position relativ zur Karte (0–1), unabhängig von Bildgröße und Zoom.
 * - Spieler dürfen eigene Markierungen setzen, wenn der DM es erlaubt (`playerStamps`), und nur ihre eigenen ändern.
 * - Zeichnungen: Freihand-Striche (Farbe, Stärke, Punkte relativ zur Karte). Jedes Mitglied darf malen und jeden Strich
 *   entfernen (Entscheidung des Users), „Alles löschen“ je Karte nur der DM.
 * - Präsenz: Jeder meldet regelmäßig, welche Karte er gerade ansieht; als „da“ gilt, wer sich innerhalb von
 *   `MAP_PRESENCE_TTL_SECONDS` gemeldet hat.
 */

export const MAP_STAMPS = ['flag', 'city', 'castle', 'camp', 'danger', 'battle', 'treasure', 'question', 'cave', 'ship', 'tower', 'star'] as const;
export type MapStamp = (typeof MAP_STAMPS)[number];

/** Stempel, die Spieler ohne weitere Einstellung setzen dürfen. */
export const DEFAULT_PLAYER_STAMPS: MapStamp[] = ['flag', 'question'];

export const MAP_MARKER_VISIBILITY = ['all', 'dm'] as const;
export type MapMarkerVisibility = (typeof MAP_MARKER_VISIBILITY)[number];

/** Verweis einer Markierung: Kampagnen-Inhalte (wie im Protokoll) und zusätzlich Questbretter. */
export const MAP_REF_TYPES = ['recipe', 'monster', 'note', 'quest', 'user', 'questboard'] as const;
export type MapRefType = (typeof MAP_REF_TYPES)[number];

export const MAX_MAPS_PER_CAMPAIGN = 50;
/** Höchstzahl verknüpfter Questbretter je Karte. */
export const MAX_QUESTBOARDS_PER_MAP = 50;
export const MAX_MARKERS_PER_MAP = 300;
export const MAP_MARKER_LABEL_MAX = 60;

/** Präsenz: Meldung alle 25 s, gilt 75 s. */
export const MAP_PRESENCE_HEARTBEAT_SECONDS = 25;
export const MAP_PRESENCE_TTL_SECONDS = 75;

/** Farben zur Auswahl (frei wählbar ist jede #RRGGBB-Farbe). */
export const MAP_MARKER_COLORS = ['#8a1c2b', '#2f6fb8', '#3f7d3a', '#c88a1c', '#5b3a8c', '#2b1d12'] as const;
export const DEFAULT_MARKER_COLOR = '#8a1c2b';

/** Strichstärken: Anteil an der Kartenbreite (wächst beim Zoomen mit, wie auf Papier). */
export const MAP_STROKE_WIDTHS = { thin: 0.0025, medium: 0.005, thick: 0.01 } as const;
export type MapStrokeWidth = keyof typeof MAP_STROKE_WIDTHS;
export const MAP_STROKE_WIDTH_KEYS = Object.keys(MAP_STROKE_WIDTHS) as MapStrokeWidth[];
/** Stiftfarben zur Auswahl (frei wählbar ist jede #RRGGBB-Farbe). */
export const MAP_STROKE_COLORS = ['#8a1c2b', '#2f6fb8', '#3f7d3a', '#c88a1c', '#5b3a8c', '#2b1d12', '#f4e8cb'] as const;
export const DEFAULT_STROKE_COLOR = '#8a1c2b';
export const MAX_STROKES_PER_MAP = 2000;
/** Höchstzahl Punkte je Strich (x und y zählen zusammen als ein Punkt). */
export const MAX_STROKE_POINTS = 1500;
/** Höchstzahl Striche, die mit einem Radiervorgang entfernt werden. */
export const MAX_ERASE_STROKES = 200;

export interface MapSettings {
    /** Für alle hervorgehobene Karte (null = keine). */
    highlightedMapId: string | null;
    /** Stempel, die Spieler setzen dürfen (leer = Spieler dürfen keine Markierungen setzen). */
    playerStamps: MapStamp[];
}

const isStamp = (value: unknown): value is MapStamp => (MAP_STAMPS as readonly unknown[]).includes(value);

/** Gespeicherte Karten-Einstellungen bereinigen (JSON aus der DB, fehlend = Standard). */
export function normalizeMapSettings(raw: unknown): MapSettings {
    const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof MapSettings, unknown>>;
    return {
        highlightedMapId: typeof value.highlightedMapId === 'string' && value.highlightedMapId ? value.highlightedMapId : null,
        playerStamps: Array.isArray(value.playerStamps) ? [...new Set(value.playerStamps.filter(isStamp))] : [...DEFAULT_PLAYER_STAMPS],
    };
}

/** Darf der Betrachter diesen Stempel setzen? DM immer, Spieler nur erlaubte. */
export const canPlaceStamp = (settings: MapSettings, stamp: MapStamp, isDm: boolean) => isDm || settings.playerStamps.includes(stamp);
