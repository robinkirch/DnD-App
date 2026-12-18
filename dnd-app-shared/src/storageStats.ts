/** Speicherstatistik für DMs (`GET /me/storage`): wofür Dateien auf dem Server liegen. Reihenfolge = Reihenfolge in der Anzeige. */
export const STORAGE_KINDS = ['maps', 'sounds', 'recipes', 'monsters', 'notes', 'portraits'] as const;
export type StorageKind = (typeof STORAGE_KINDS)[number];
