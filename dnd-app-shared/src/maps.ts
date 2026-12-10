/**
 * Karten einer Kampagne: Stempel (Markierungsarten), Grenzen und Präsenz.
 *
 * - Der DM lädt Karten als Bild hoch (mehrere je Kampagne), kann sie vor Spielern verbergen und **eine Karte für alle
 *   hervorheben** (Spieler springen dann dorthin).
 * - Markierungen sind **vorgegebene Stempel** mit Text, Farbe, optionalem Verweis und Sichtbarkeit (alle / nur DM).
 *   Position relativ zur Karte (0–1), unabhängig von Bildgröße und Zoom.
 * - Spieler dürfen eigene Markierungen setzen, wenn der DM es erlaubt (`playerStamps`), und nur ihre eigenen ändern.
 * - Eigene Symbole (`ICON_STAMP`): Symbol aus dem Katalog des Frontends, Schlüssel in `icon`.
 * - Spielerfiguren (`PLAYER_MARKER`): rundes Bild eines Spielers (Verweis `user`), setzt und bewegt nur der DM.
 * - Stempelgröße je Karte (`stampSize`): Anteil der Kartenbreite, wächst beim Zoomen mit; null = feste Größe am Bildschirm.
 * - Zeichnungen: Freihand-Striche (Farbe, Stärke, Punkte relativ zur Karte). Jedes Mitglied darf malen und jeden Strich
 *   entfernen (Entscheidung des Users), „Alles löschen“ je Karte nur der DM.
 * - Kriegsnebel je Karte (`fog`): malt und entfernt nur der DM; Verdecktes liefert der Server nicht an Spieler aus.
 * - Präsenz: Jeder meldet regelmäßig, welche Karte er gerade ansieht; als „da“ gilt, wer sich innerhalb von
 *   `MAP_PRESENCE_TTL_SECONDS` gemeldet hat.
 */

export const MAP_STAMPS = ['flag', 'city', 'castle', 'camp', 'danger', 'battle', 'treasure', 'question', 'cave', 'ship', 'tower', 'star', 'icon'] as const;
export type MapStamp = (typeof MAP_STAMPS)[number];

/**
 * Stempelart „eigenes Symbol“: rundes Siegel mit einem Symbol aus dem Katalog des Frontends (game-icons.net, CC BY 3.0),
 * gespeichert als Schlüssel in `icon` (Pflicht bei dieser Art). Der Server prüft nur das Format, unbekannte Schlüssel
 * zeigt das Frontend als leeres Siegel.
 */
export const ICON_STAMP = 'icon';
export const MAP_ICON_KEY_PATTERN = /^[a-z0-9-]{1,64}$/;

/** Markierungsart „Spielerfigur“: kein wählbarer Stempel, Verweis `user` (Username) ist Pflicht. */
export const PLAYER_MARKER = 'player';
export const MAP_MARKER_TYPES = [...MAP_STAMPS, PLAYER_MARKER] as const;
export type MapMarkerType = (typeof MAP_MARKER_TYPES)[number];

/** Stempelgröße einer Karte: Anteil der Kartenbreite (2 bis 200 Stempel nebeneinander). */
export const MAP_STAMP_SIZE_MIN = 0.005;
export const MAP_STAMP_SIZE_MAX = 0.5;
export const DEFAULT_MAP_STAMP_SIZE = 0.05;

/** Kriegsnebel: verdecken oder aufdecken; Pinselbreite als Anteil der Kartenbreite. */
export const MAP_FOG_MODES = ['cover', 'reveal'] as const;
export type MapFogMode = (typeof MAP_FOG_MODES)[number];
export const MAP_FOG_BRUSH_MIN = 0.005;
export const MAP_FOG_BRUSH_MAX = 0.4;

/** Zugrichtung des Nebels in Grad: 0 = nach rechts, 90 = nach unten. */
export const FOG_DIRECTIONS = [0, 45, 90, 135, 180, 225, 270, 315] as const;
/** Aussehen des Nebels für Spieler (HSL ohne Deckkraft: Verdecktes bleibt dicht). `softness` = Breite der weichen Kante (0,2–1). */
export interface FogStyle { hue: number; saturation: number; lightness: number; direction: (typeof FOG_DIRECTIONS)[number]; softness: number }
export const DEFAULT_FOG_STYLE: FogStyle = { hue: 220, saturation: 4, lightness: 44, direction: 0, softness: 1 };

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

/** Darf der Betrachter diesen Stempel setzen? DM immer, Spieler nur erlaubte (nie Spielerfiguren). */
export const canPlaceStamp = (settings: MapSettings, stamp: MapMarkerType, isDm: boolean) => isDm || (isStamp(stamp) && settings.playerStamps.includes(stamp));
