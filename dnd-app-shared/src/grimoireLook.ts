/**
 * Aussehen eines Grimoires (Buch im Regal): feste Einbandfarben und Symbole, gespeichert als Schlüssel.
 * Ohne Angabe (ältere Grimoires) wählen Clients über `grimoireLook()` eine feste Kombination aus der ID.
 */
export const GRIMOIRE_COLORS = {
  wine: '#7a3040',
  rust: '#8f4326',
  ochre: '#795318',
  moss: '#3d6650',
  teal: '#1f6068',
  blue: '#35597a',
  violet: '#57407c',
  plum: '#743a6b',
  slate: '#4a5160',
  leather: '#68442c',
} as const;

export const GRIMOIRE_SYMBOLS = ['sword', 'potion', 'leaf', 'anchor', 'shield', 'star', 'moon', 'flame', 'crown', 'mountain'] as const;

export type GrimoireColor = keyof typeof GRIMOIRE_COLORS;
export type GrimoireSymbol = typeof GRIMOIRE_SYMBOLS[number];

export const GRIMOIRE_COLOR_KEYS = Object.keys(GRIMOIRE_COLORS) as [GrimoireColor, ...GrimoireColor[]];

/** Einfacher, stabiler Hash (gleicher Text → gleiche Zahl ≥ 0), z. B. für feste Farben und Spielfiguren. */
export function stableHash(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash ^ (hash >>> 15)) >>> 0;
}

/** Farbe und Symbol eines Grimoires; fehlende oder unbekannte Angaben werden fest aus der ID abgeleitet. */
export function grimoireLook(grimoire: { id: string; color?: string | null; symbol?: string | null }): { color: GrimoireColor; symbol: GrimoireSymbol } {
  const hash = stableHash(grimoire.id);
  return {
    color: GRIMOIRE_COLOR_KEYS.find(c => c === grimoire.color) ?? GRIMOIRE_COLOR_KEYS[hash % GRIMOIRE_COLOR_KEYS.length],
    symbol: GRIMOIRE_SYMBOLS.find(s => s === grimoire.symbol) ?? GRIMOIRE_SYMBOLS[Math.floor(hash / 64) % GRIMOIRE_SYMBOLS.length],
  };
}
