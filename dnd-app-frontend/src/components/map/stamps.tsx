import type { MapMarkerType, MapStamp } from '@tavern/shared';
import type { MapMarker } from '@tavern/shared/schemas';
import { handleImageError } from '@/lib/image-expiry';
import { thumbnailUrl } from '@/lib/image-url';
import type { TranslationKey } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { gameIcon } from './game-icons';

/**
 * Stempel der Karte als SVG (Tinten-Optik, 40×40). `color` färbt den Akzent (Fahne, Dach, Siegel …).
 * Neue Stempel: in `MAP_STAMPS` (`@tavern/shared`) ergänzen, hier zeichnen und in `STAMP_LABELS` benennen.
 */
const INK = '#3a2414';
const PAPER = '#f1e6c8';

export const STAMP_LABELS: Record<MapMarkerType, TranslationKey> = {
    player: 'stamp_player',
    monster: 'stamp_monster',
    flag: 'stamp_flag',
    city: 'stamp_city',
    castle: 'stamp_castle',
    camp: 'stamp_camp',
    danger: 'stamp_danger',
    battle: 'stamp_battle',
    treasure: 'stamp_treasure',
    question: 'stamp_question',
    cave: 'stamp_cave',
    ship: 'stamp_ship',
    tower: 'stamp_tower',
    star: 'stamp_star',
    icon: 'stamp_icon',
};

function Shape({ stamp, color }: { stamp: Exclude<MapStamp, 'icon'>; color: string }) {
    switch (stamp) {
        case 'flag':
            return <>
                <line x1="11" y1="5" x2="11" y2="37" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />
                <path d="M12 6 C20 3 24 10 34 7 L31 14 L34 21 C24 24 20 17 12 20Z" fill={color} stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
                <ellipse cx="11" cy="37.5" rx="5" ry="1.6" fill={INK} opacity=".35" />
            </>;
        case 'city':
            return <>
                <path d="M5 35V22l6-5 6 5v13z" fill={PAPER} stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
                <path d="M15 35V16l8-7 8 7v19z" fill={PAPER} stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
                <path d="M3.5 23l7.5-6.5 7.5 6.5M13.5 17L23 8.5 32.5 17" fill="none" stroke={color} strokeWidth="3" strokeLinejoin="round" />
                <rect x="21" y="27" width="4" height="8" fill={INK} /><rect x="9" y="27" width="3" height="4" fill={INK} />
                <line x1="2" y1="35.5" x2="38" y2="35.5" stroke={INK} strokeWidth="1.8" />
            </>;
        case 'castle':
            return <>
                <path d="M6 36V16h4v-4h4v4h4V9h4v7h4v-4h4v4h4v20z" fill={PAPER} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
                <path d="M16 9l4-5 4 5z" fill={color} stroke={INK} strokeWidth="1.6" />
                <path d="M17 36v-7a3 3 0 016 0v7" fill={INK} />
            </>;
        case 'camp':
            return <>
                <path d="M4 34L20 8l16 26z" fill={color} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
                <path d="M20 8v26h-5z" fill="#0003" />
                <path d="M17 34l3-9 3 9z" fill={INK} />
            </>;
        case 'danger':
            return <>
                <path d="M20 5c-8 0-13 5-13 12 0 4 2 7 4 8v5h4v-3h2v3h6v-3h2v3h4v-5c2-1 4-4 4-8 0-7-5-12-13-12z" fill={PAPER} stroke={INK} strokeWidth="2" />
                <circle cx="14.5" cy="18" r="3.4" fill={color} stroke={INK} strokeWidth="1" /><circle cx="25.5" cy="18" r="3.4" fill={color} stroke={INK} strokeWidth="1" />
                <path d="M20 21l-2 4h4z" fill={INK} />
            </>;
        case 'battle':
            return <g strokeLinecap="round">
                <path d="M8 8l18 18M32 8L14 26" stroke={INK} strokeWidth="4.5" />
                <path d="M8 8l18 18M32 8L14 26" stroke="#ddd6c6" strokeWidth="2" />
                <path d="M22 30l8-8M10 22l8 8" stroke={INK} strokeWidth="2.2" />
                <path d="M28 28l5 5M12 28l-5 5" stroke={color} strokeWidth="3.6" />
            </g>;
        case 'treasure':
            return <>
                <rect x="6" y="17" width="28" height="17" rx="2" fill="#9a6232" stroke={INK} strokeWidth="2" />
                <path d="M6 17c0-7 5-10 14-10s14 3 14 10z" fill="#b5773d" stroke={INK} strokeWidth="2" />
                <rect x="17" y="15" width="6" height="8" rx="1" fill={color} stroke={INK} strokeWidth="1.4" />
            </>;
        case 'question':
            return <>
                <circle cx="20" cy="20" r="15" fill={PAPER} stroke={color} strokeWidth="3" />
                <text x="20" y="27.5" textAnchor="middle" fontFamily="Georgia, serif" fontWeight="700" fontSize="22" fill={color}>?</text>
            </>;
        case 'cave':
            return <>
                <path d="M3 35C6 20 12 9 20 9s14 11 17 26z" fill="#b9a27a" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
                <path d="M12 35c1-8 4-13 8-13s7 5 8 13z" fill={INK} />
                <path d="M9 18l4 2M30 17l-3 3" stroke={color} strokeWidth="2.4" strokeLinecap="round" />
            </>;
        case 'ship':
            return <>
                <path d="M4 26h32l-5 8H9z" fill="#9a6232" stroke={INK} strokeWidth="2" strokeLinejoin="round" />
                <line x1="20" y1="5" x2="20" y2="26" stroke={INK} strokeWidth="2.2" />
                <path d="M21 7c7 3 10 8 10 15H21z" fill={PAPER} stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
                <path d="M19 9c-5 3-8 7-8 13h8z" fill={color} stroke={INK} strokeWidth="1.6" strokeLinejoin="round" />
                <path d="M3 37q4-3 8 0t8 0 8 0 8 0" fill="none" stroke="#3d6470" strokeWidth="1.6" />
            </>;
        case 'tower':
            return <>
                <path d="M13 36l2-22h10l2 22z" fill={PAPER} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
                <path d="M11 14h18l-9-10z" fill={color} stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />
                <rect x="18" y="19" width="4" height="6" rx="2" fill={INK} /><path d="M17.5 36v-5a2.5 2.5 0 015 0v5" fill={INK} />
            </>;
        case 'star':
            return <path d="M20 4l4.6 10.4 11.4 1.1-8.6 7.6 2.5 11.2L20 28.5l-9.9 5.8 2.5-11.2L4 15.5l11.4-1.1z" fill={color} stroke={INK} strokeWidth="1.8" strokeLinejoin="round" />;
    }
}

/** Symbol aus `public/map-icons` (game-icons.net), eingefärbt per CSS-Maske. */
export function GameIconGlyph({ icon, color, size, className }: { icon: string; color: string; size: number; className?: string }) {
    const url = `url(/map-icons/${icon}.svg)`;
    return <span aria-hidden="true" className={cn('block shrink-0', className)}
        style={{ width: size, height: size, backgroundColor: color, maskImage: url, WebkitMaskImage: url, maskSize: 'contain', WebkitMaskSize: 'contain', maskRepeat: 'no-repeat', WebkitMaskRepeat: 'no-repeat', maskPosition: 'center', WebkitMaskPosition: 'center' }} />;
}

/** Eigenes Symbol als rundes Siegel (Papier, Tintenrand, Symbol in der Stempelfarbe). Ohne Schlüssel: Funkeln als Platzhalter. */
export function IconSeal({ icon, color, size = 38 }: { icon?: string | null; color?: string | null; size?: number }) {
    const known = !!gameIcon(icon);
    return (
        <span aria-hidden="true" className="flex shrink-0 items-center justify-center rounded-full"
            style={{ width: size, height: size, background: PAPER, border: `${Math.max(1, size * 0.06)}px solid ${INK}`, boxShadow: `inset 0 0 0 ${Math.max(1, size * 0.04)}px ${color || '#8a1c2b'}55` }}>
            <GameIconGlyph icon={known ? icon! : 'sparkles'} color={known ? color || '#8a1c2b' : INK} size={size * 0.68} className={known ? undefined : 'opacity-60'} />
        </span>
    );
}

/** Stempel-Grafik. `size` in px (Standard 38). `icon` nur beim Stempel „eigenes Symbol“. */
export function StampIcon({ stamp, color = '#8a1c2b', size = 38, className, icon }: { stamp: MapStamp; color?: string | null; size?: number; className?: string; icon?: string | null }) {
    if (stamp === 'icon') return <span className={className}><IconSeal icon={icon} color={color} size={size} /></span>;
    return (
        <svg viewBox="0 0 40 40" width={size} height={size} className={className} aria-hidden="true">
            <Shape stamp={stamp} color={color || '#8a1c2b'} />
        </svg>
    );
}

/** Figur: rundes Bild, sonst Symbol (Monster ohne Bild, `creatureIcon`), sonst Initiale, mit farbigem Rand. */
export function PlayerToken({ name, image, icon, color, size = 38 }: { name: string; image?: string | null; icon?: string | null; color?: string | null; size?: number }) {
    return (
        <span className="flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-[#f4e8cb] font-bold leading-none text-[#2b1d12]"
            style={{ width: size, height: size, border: `${Math.max(1, size * 0.07)}px solid ${color || '#8a1c2b'}`, fontSize: size * 0.45 }} aria-hidden="true">
            {image
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={thumbnailUrl(image)} alt="" draggable={false} className="h-full w-full object-cover" onError={handleImageError} />
                : gameIcon(icon) ? <GameIconGlyph icon={icon!} color={INK} size={size * 0.7} />
                : (name || '?').slice(0, 1).toUpperCase()}
        </span>
    );
}

/** Grafik einer Markierung: Stempel, Spieler- oder Monsterfigur. */
export function MarkerIcon({ marker, size }: { marker: Pick<MapMarker, 'type' | 'color' | 'label' | 'ref' | 'icon'>; size?: number }) {
    return marker.type === 'player' || marker.type === 'monster'
        ? <PlayerToken name={marker.ref?.name || marker.label || ''} image={marker.ref?.image} icon={marker.type === 'monster' ? marker.icon : null} color={marker.color} size={size} />
        : <StampIcon stamp={marker.type} color={marker.color} size={size} icon={marker.icon} />;
}
