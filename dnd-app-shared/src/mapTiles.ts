/**
 * Kartenbilder als Kacheln: Stufe 0 = ganze Karte in einer Kachel, jede weitere Stufe doppelt so fein, die letzte in Originalgröße.
 * Server (Auslieferung, Nebel einrechnen) und Browser (zeichnen) rechnen mit denselben Funktionen.
 */
export const MAP_TILE_SIZE = 512;
/** Grenzen beim Hochladen eines Originals. */
export const MAX_MAP_EDGE = 30_000;
export const MAX_MAP_PIXELS = 400_000_000;

export interface MapTileSet {
    /** Maße des Originals. */
    width: number;
    height: number;
    size: number;
    /** Anzahl Stufen (0 … levels − 1). */
    levels: number;
}

/** Wie viele Original-Pixel ein Pixel dieser Stufe je Richtung abdeckt. */
export const tileLevelScale = (set: MapTileSet, level: number): number => 2 ** (set.levels - 1 - level);

/** Anzahl Kacheln einer Stufe je Richtung. */
export function tileGrid(set: MapTileSet, level: number): { cols: number; rows: number } {
    const scale = tileLevelScale(set, level);
    return { cols: Math.ceil(Math.ceil(set.width / scale) / set.size), rows: Math.ceil(Math.ceil(set.height / scale) / set.size) };
}

export const isTile = (set: MapTileSet, level: number, x: number, y: number): boolean => {
    if (![level, x, y].every(Number.isInteger) || level < 0 || level >= set.levels || x < 0 || y < 0) return false;
    const { cols, rows } = tileGrid(set, level);
    return x < cols && y < rows;
};

/** Gröbste Stufe, die bei dieser Anzeigebreite der ganzen Karte (Gerätepixel) noch scharf ist. */
export function tileLevelFor(set: MapTileSet, displayWidth: number): number {
    for (let level = 0; level < set.levels - 1; level++) {
        // Kleine Toleranz: 15 % Vergrößerung sieht man nicht, spart aber bis zu viermal so viele Kacheln
        if (set.width / tileLevelScale(set, level) * 1.15 >= displayWidth) return level;
    }
    return set.levels - 1;
}

/** Ausschnitt einer Kachel als Anteil der Karte (0–1). */
export function tileRect(set: MapTileSet, level: number, x: number, y: number): { left: number; top: number; right: number; bottom: number } {
    const span = set.size * tileLevelScale(set, level);
    return {
        left: x * span / set.width, top: y * span / set.height,
        right: Math.min(1, (x + 1) * span / set.width), bottom: Math.min(1, (y + 1) * span / set.height),
    };
}

/** Nebel eines Betrachters als Deckkraft (1 Byte je Pixel, 255 = verdeckt). */
export interface FogMask { width: number; height: number; data: Uint8Array | Uint8ClampedArray }

/** Alles frei bzw. alles verdeckt; sonst Prüfsumme des Nebels über der Kachel. */
export const TILE_OPEN = 'o';
export const TILE_CLOSED = 'c';

/**
 * Zustand des Nebels über einer Kachel. Ändert er sich nicht, muss sie nicht neu geladen werden. Er steht als `v` in der Adresse;
 * der Server vergleicht ihn mit seinem Stand und lässt nur Übereinstimmendes dauerhaft zwischenspeichern.
 */
export function fogTileState(mask: FogMask, set: MapTileSet, level: number, x: number, y: number): string {
    const rect = tileRect(set, level, x, y);
    // Ein Maskenpixel Rand: beim Vergrößern mischen sich die Nachbarn
    const x0 = Math.max(0, Math.floor(rect.left * mask.width - 0.5));
    const x1 = Math.min(mask.width - 1, Math.ceil(rect.right * mask.width - 0.5));
    const y0 = Math.max(0, Math.floor(rect.top * mask.height - 0.5));
    const y1 = Math.min(mask.height - 1, Math.ceil(rect.bottom * mask.height - 0.5));
    let min = 255;
    let max = 0;
    let hash = 0x811c9dc5;
    for (let j = y0; j <= y1; j++) {
        for (let i = x0, at = j * mask.width + x0; i <= x1; i++, at++) {
            const value = mask.data[at];
            if (value < min) min = value;
            if (value > max) max = value;
            hash = Math.imul(hash ^ value, 0x01000193);
        }
    }
    if (max === 0) return TILE_OPEN;
    if (min === 255) return TILE_CLOSED;
    return (hash >>> 0).toString(36);
}
