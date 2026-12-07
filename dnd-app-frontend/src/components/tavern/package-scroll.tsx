import { stableHash, GRIMOIRE_COLORS, GRIMOIRE_COLOR_KEYS } from '@tavern/shared';
import { Package, Upload, Wrench } from 'lucide-react';
import { GrimoireSymbolIcon } from './grimoire-cover';

/** Siegel der mitgelieferten Pakete (Anfang des Paket-Schlüssels); andere Pakete bekommen eine feste Farbe aus dem Schlüssel. */
const SEALS: [string, string, 'sword' | 'shield' | 'star' | 'tools' | 'package'][] = [
    ['waffen', '#8a2f3f', 'sword'],
    ['ruestungen', '#35597a', 'shield'],
    ['ausruestung', '#68442c', 'package'],
    ['werkzeuge', '#3d6650', 'tools'],
    ['magische', '#57407c', 'star'],
];

/** Zusammengerollte Schriftrolle mit Siegel für ein Item-Paket. */
export function PackageScroll({ packageKey }: { packageKey: string }) {
    const [, color, icon] = SEALS.find(([prefix]) => packageKey.startsWith(prefix))
        ?? ['', GRIMOIRE_COLORS[GRIMOIRE_COLOR_KEYS[stableHash(packageKey) % GRIMOIRE_COLOR_KEYS.length]], 'package'] as const;
    const position = { x: 44, y: 25, size: 24 };
    return (
        <svg viewBox="0 0 112 74" aria-hidden="true" color="#fff3dc">
            <rect x="2" y="27" width="108" height="20" rx="5" fill="#5b3219" /><rect x="11" y="15" width="90" height="44" rx="9" fill="#f6e3bd" />
            <path d="M11,47 H101 V50 A9,9 0 0 1 92,59 H20 A9,9 0 0 1 11,50Z" fill="#dcbd86" /><path d="M20,15 q8,22 0,44 M92,15 q-8,22 0,44" stroke="#c9a468" strokeWidth="2" fill="none" />
            <rect x="47" y="15" width="18" height="44" fill={color} /><circle cx="56" cy="37" r="19" fill={color} stroke="#fff" strokeOpacity=".35" strokeWidth="2" />
            {icon === 'tools' ? <Wrench {...position} /> : icon === 'package' ? <Package {...position} /> : <GrimoireSymbolIcon symbol={icon} {...position} />}
        </svg>
    );
}

/** Leerer Platz für eine eigene JSON-Datei. */
export const EmptyScroll = () => (
    <svg viewBox="0 0 112 74" aria-hidden="true">
        <rect x="8" y="17" width="96" height="40" rx="8" fill="none" stroke="currentColor" strokeWidth="3" strokeDasharray="7 6" /><Upload x={42} y={23} size={28} />
    </svg>
);
