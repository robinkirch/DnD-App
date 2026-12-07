import { PLANKS_MARKUP, WALL_MARKUP } from './tavern-markup';

/** Wand von vorn: Fenster, Flaschenregal, Wirt mit Krug, Fässer und Tresen. */
export function TavernWall() {
    return <svg className="tv-wall" viewBox="0 0 1440 300" aria-hidden="true" dangerouslySetInnerHTML={{ __html: WALL_MARKUP }} />;
}

/** Dielenboden hinter dem Inhalt, kachelt sich auf jede Größe. */
export function TavernFloor() {
    return (
        <svg className="tv-floor" aria-hidden="true">
            <defs><pattern id="tv-planks" width="1440" height="552" patternUnits="userSpaceOnUse" dangerouslySetInnerHTML={{ __html: PLANKS_MARKUP }} /></defs>
            <rect width="100%" height="100%" fill="url(#tv-planks)" />
        </svg>
    );
}
