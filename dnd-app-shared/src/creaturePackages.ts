import type { CreatureSummary } from './creatureSchemas';

/** Monster-Pakete: vorgefertigte Wertekästen für die Monstersammlung (Dateien: `dnd-app-backend/monster-packages/<key>.json`). */

export const CREATURE_PACKAGE_FORMAT = 'tavern-monster-package';

/** ID eines importierten Monsters: stabil, damit ein erneuter Import es wiedererkennt (auch umbenannt). */
export const packageCreatureId = (packageKey: string, creatureKey: string) => `${packageKey}--${creatureKey}`.slice(0, 255);

const plain = (name: string) => name.trim().toLocaleLowerCase('de');

/** Prüft, ob ein Monster des Pakets schon in der Sammlung steht (gleiche ID oder gleicher Name). */
export function packageCreaturePresence(packageKey: string, collection: readonly Pick<CreatureSummary, 'id' | 'name'>[]) {
    const ids = new Set(collection.map(c => c.id));
    const names = new Set(collection.map(c => plain(c.name)));
    return (creature: { key: string; name: string }) => ids.has(packageCreatureId(packageKey, creature.key)) || names.has(plain(creature.name));
}

/** Herausforderungsgrad als Zahl zum Sortieren und Filtern: „1/4“ → 0,25; unbekannt = 0. */
export function challengeValue(cr: string | null | undefined): number {
    const [top, bottom = '1'] = String(cr ?? '').split('/');
    const value = Number(top) / Number(bottom);
    return Number.isFinite(value) ? value : 0;
}
