/**
 * Soundboard und Geräuschquellen auf Karten (nur der DM steuert, alle hören).
 *
 * - **Soundboard:** Der DM lädt Audiodateien je Kampagne hoch (MP3, OGG, WAV, WebM, M4A, FLAC; ohne Umwandlung).
 *   Er spielt sie für alle ab (`playbacks`, ohne Ort) – einmal oder in Schleife.
 * - **Geräuschquellen:** Symbol mit einem Sound an einer Stelle der Karte (`emitters`). Der DM schaltet sie an und aus.
 *   Spieler sehen nur laufende Quellen (mit Schallwellen) und nie welche auf verborgenen Karten; die Lautstärke fällt mit dem
 *   Abstand der eigenen Figur zur Quelle (`radius` = Reichweite als Anteil der Kartenbreite).
 * - Gleichlauf: Startzeit `startedAt` (Server-Zeit, ms); die Antwort enthält `now`, damit Clients ihre Uhr ausgleichen.
 * - Einmalige Sounds gelten nach ihrer Länge (`durationMs`) als beendet (ohne Länge nach `ONE_SHOT_FALLBACK_MS`).
 */

export const SOUND_MIME_TYPES = {
    'audio/mpeg': 'mp3',
    'audio/ogg': 'ogg',
    'audio/wav': 'wav',
    'audio/webm': 'webm',
    'audio/mp4': 'm4a',
    'audio/flac': 'flac',
} as const;
export type SoundMime = keyof typeof SOUND_MIME_TYPES;
export const SOUND_MIMES = Object.keys(SOUND_MIME_TYPES) as SoundMime[];

/** Höchstgröße einer Datei, Anzahl und Gesamtgröße je Kampagne. */
export const MAX_SOUND_BYTES = 10 * 1024 * 1024;
export const MAX_SOUNDS_PER_CAMPAIGN = 100;
export const MAX_SOUND_BYTES_PER_CAMPAIGN = 250 * 1024 * 1024;
export const MAX_EMITTERS_PER_MAP = 100;
export const MAX_PLAYBACKS = 20;
export const SOUND_NAME_MAX = 80;

/** Reichweite einer Geräuschquelle als Anteil der Kartenbreite. */
export const SOUND_RADIUS_MIN = 0.02;
export const SOUND_RADIUS_MAX = 2;
export const DEFAULT_SOUND_RADIUS = 0.25;
export const DEFAULT_SOUND_VOLUME = 0.8;
/** Einmalige Sounds ohne bekannte Länge gelten nach dieser Zeit als beendet. */
export const ONE_SHOT_FALLBACK_MS = 5 * 60_000;

/** Läuft ein Sound mit Startzeit noch? Schleifen immer, sonst bis zum Ende (mit kleinem Puffer). */
export function soundStillPlaying(startedAt: number | null, loop: boolean, durationMs: number | null, now: number): boolean {
    if (startedAt === null) return false;
    if (loop) return true;
    return now < startedAt + (durationMs ?? ONE_SHOT_FALLBACK_MS) + 1_000;
}

/**
 * Lautstärke einer Geräuschquelle für einen Hörer im Abstand `distance` (Anteil der Kartenbreite): voll bis zu einem Viertel
 * der Reichweite, dann weich abfallend, außerhalb der Reichweite still. Ohne eigene Figur (`distance` null) = volle Lautstärke.
 */
export function emitterGain(distance: number | null, radius: number): number {
    if (distance === null) return 1;
    if (distance >= radius) return 0;
    const inner = radius * 0.25;
    if (distance <= inner) return 1;
    const t = (distance - inner) / (radius - inner);
    return (1 - t) * (1 - t);
}

/** Dateityp an den ersten Bytes erkennen (keine Umwandlung, nur Prüfung). */
export function sniffSoundMime(bytes: Uint8Array): SoundMime | null {
    const ascii = (from: number, length: number) => String.fromCharCode(...bytes.slice(from, from + length));
    if (bytes.length < 12) return null;
    if (ascii(0, 3) === 'ID3' || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
    if (ascii(0, 4) === 'OggS') return 'audio/ogg';
    if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WAVE') return 'audio/wav';
    if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'audio/webm';
    if (ascii(4, 4) === 'ftyp') return 'audio/mp4';
    if (ascii(0, 4) === 'fLaC') return 'audio/flac';
    return null;
}
