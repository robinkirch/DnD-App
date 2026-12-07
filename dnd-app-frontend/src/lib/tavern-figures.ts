import { stableHash } from '@tavern/shared';

/**
 * Spielfiguren an den Tischen der Startseite. Jeder Benutzername bekommt automatisch und dauerhaft dieselbe Figur
 * aus diesem Vorrat. Neue Figuren verschieben die Zuordnung, deshalb den Vorrat nicht ohne Grund ändern.
 */
export interface Figure {
    coat: string;
    skin: string;
    hair: string;
    /** Dunkler Ton der Kleidung (Kanten, Kapuze). */
    trim: string;
    kind: 'short' | 'long' | 'elf' | 'beard' | 'hood' | 'helm';
}

export const FIGURES: readonly Figure[] = [
    { coat: '#3f5a86', skin: '#d9a27c', hair: '#3a2430', trim: '#24365c', kind: 'hood' },
    { coat: '#6c4a86', skin: '#f0c3a0', hair: '#c9543f', trim: '#47305f', kind: 'long' },
    { coat: '#7a5230', skin: '#d89a74', hair: '#b5592e', trim: '#4e3421', kind: 'beard' },
    { coat: '#3d6f62', skin: '#e6b592', hair: '#e8d08a', trim: '#234a40', kind: 'elf' },
    { coat: '#5c5f70', skin: '#c98e6a', hair: '#a9b6c6', trim: '#3b3f50', kind: 'helm' },
    { coat: '#8a5d2c', skin: '#e6b48e', hair: '#4b2f2a', trim: '#5a2f3f', kind: 'short' },
    { coat: '#4a2f5f', skin: '#b98fb5', hair: '#1f1430', trim: '#2b1a3f', kind: 'long' },
    { coat: '#8a4456', skin: '#8d5a3f', hair: '#2b1a1a', trim: '#5a2436', kind: 'long' },
    { coat: '#4f7040', skin: '#f0c8a4', hair: '#a8592c', trim: '#2f4a2a', kind: 'short' },
    { coat: '#2f6a80', skin: '#c98e6a', hair: '#d9d3df', trim: '#1d4557', kind: 'elf' },
    { coat: '#8a6a2c', skin: '#e6b592', hair: '#6b4a2c', trim: '#4e3a18', kind: 'short' },
    { coat: '#a04a3c', skin: '#f0c3a0', hair: '#e0b060', trim: '#5f2620', kind: 'long' },
    { coat: '#2f7a6a', skin: '#7a4c34', hair: '#1f1616', trim: '#1a4a40', kind: 'short' },
    { coat: '#9c5a2a', skin: '#9cb07a', hair: '#2f3a24', trim: '#5c3214', kind: 'elf' },
    { coat: '#6a2f3a', skin: '#e0ab86', hair: '#d8d2c8', trim: '#3f1a22', kind: 'beard' },
    { coat: '#4a6a3a', skin: '#a56c48', hair: '#2b1a14', trim: '#24381c', kind: 'hood' },
    { coat: '#7a3a6a', skin: '#f2cbb0', hair: '#5a3a78', trim: '#4a1f40', kind: 'long' },
    { coat: '#3a4a7a', skin: '#8d5a3f', hair: '#d9a441', trim: '#222c50', kind: 'helm' },
];

export const figureFor = (username: string): Figure => FIGURES[stableHash(username.trim().toLowerCase()) % FIGURES.length];
