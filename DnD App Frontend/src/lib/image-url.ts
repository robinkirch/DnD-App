/**
 * Bild-URLs des Backends (`/api/images/f/<key>.webp?exp=&sig=`) gibt es in zwei Varianten:
 * groß (Standard) und als kleine Vorschau (`size=thumb`, gleiche Signatur).
 * Vorschau für kleine Darstellungen: Inventar, Crafting, Avatare, Kampagnenkarten.
 * Data-URIs (gerade ausgewählte, noch nicht gespeicherte Bilder) bleiben unverändert.
 */
export function thumbnailUrl<T extends string | null | undefined>(url: T): T {
    if (!url || url.startsWith('data:') || !url.includes('/api/images/f/') || url.includes('size=thumb')) return url;
    return `${url}${url.includes('?') ? '&' : '?'}size=thumb` as T;
}
