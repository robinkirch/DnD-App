/**
 * Kein Browser-Kontextmenü auf Bildern (Wunsch des Users): Charakterbilder, Flaggen, Karten, Grimoire-Einträge usw.
 * Ein Listener am Dokument statt `onContextMenu` an jedem Bild; eigene Kontextmenüs der App (z. B. im Inventar)
 * laufen weiter, weil nur das Standardmenü des Browsers unterdrückt wird. `data-no-menu` sperrt ganze Bereiche
 * (Karte mit eingefärbten Symbolen aus CSS-Masken).
 */
const GUARDED = 'img, picture, svg image, canvas, video, [data-no-menu]';

export function installImageMenuGuard(): () => void {
    const onMenu = (event: MouseEvent) => {
        const target = event.target as Element | null;
        if (target?.closest?.(GUARDED)) event.preventDefault();
    };
    document.addEventListener('contextmenu', onMenu);
    return () => document.removeEventListener('contextmenu', onMenu);
}
