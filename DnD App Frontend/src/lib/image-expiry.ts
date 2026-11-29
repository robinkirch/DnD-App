'use client';

/**
 * Signierte Bild-URLs des Backends (`/api/images/...?...&exp=...&sig=...`) gelten 24–48 Stunden.
 * Danach liefert der Bild-Endpunkt 403. Die Daten müssen neu geladen werden, dann gibt es neue URLs.
 *
 * - `handleImageError` als `onError` an Bildern mit signierten URLs hängen.
 * - Der `QueryProvider` hört auf `onImagesExpired` und lädt alle aktiven Abfragen neu.
 *   Nach langer Inaktivität lädt TanStack Query beim Fokus des Tabs ohnehin neu (staleTime).
 */

const EXPIRED_EVENT = 'tavern:images-expired';
/** Höchstens ein Neuladen pro Minute, auch wenn viele Bilder gleichzeitig scheitern. */
const EVENT_THROTTLE_MS = 60_000;

let lastEventAt = 0;

/** true, wenn die URL eine signierte Bild-URL des Backends ist. */
export function isSignedImageUrl(src: string | null | undefined): boolean {
    return !!src && src.includes('/images/') && src.includes('sig=');
}

/** Meldet ein fehlgeschlagenes Bild. Bei signierten URLs werden die Daten neu geladen. */
export function reportImageError(src: string | null | undefined): void {
    if (typeof window === 'undefined' || !isSignedImageUrl(src)) return;
    const now = Date.now();
    if (now - lastEventAt < EVENT_THROTTLE_MS) return;
    lastEventAt = now;
    window.dispatchEvent(new Event(EXPIRED_EVENT));
}

/** `onError`-Handler für `<img>` und `next/image`. */
export function handleImageError(event: { currentTarget: HTMLImageElement }): void {
    reportImageError(event.currentTarget.getAttribute('src') ?? event.currentTarget.src);
}

/** Abonniert abgelaufene Bilder. Gibt die Abmeldefunktion zurück. */
export function onImagesExpired(listener: () => void): () => void {
    window.addEventListener(EXPIRED_EVENT, listener);
    return () => window.removeEventListener(EXPIRED_EVENT, listener);
}
