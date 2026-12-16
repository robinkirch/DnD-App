'use client';

import type { CSSProperties } from 'react';
import type { CombatParticipant } from '@tavern/shared/schemas';
import type { CombatHealth, CombatSide } from '@tavern/shared';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { handleImageError } from '@/lib/image-expiry';
import { thumbnailUrl } from '@/lib/image-url';
import { cn } from '@/lib/utils';
import { GameIconGlyph, StampIcon } from '@/components/map/stamps';
import { gameIcon } from '@/components/map/game-icons';
import './combat.css';

/** Gemeinsame Bausteine der Kampfanzeigen (Stil: `combat.css`, Präfix `cb-`; Bilder in `public/combat`). */

export const SIDE_LABELS: Record<CombatSide, TranslationKey> = { party: 'combat_side_party', foe: 'combat_side_foe', neutral: 'combat_side_neutral' };
export const HEALTH_LABELS: Record<CombatHealth, TranslationKey> = {
    unhurt: 'combat_health_unhurt', hurt: 'combat_health_hurt', bad: 'combat_health_bad', down: 'combat_health_down',
};

export type PortraitSource = Pick<CombatParticipant, 'known' | 'name' | 'side' | 'image' | 'markerType' | 'color' | 'icon' | 'defeated'>;

function Face({ of: p, width }: { of: PortraitSource; width: number }) {
    // eslint-disable-next-line @next/next/no-img-element
    if (!p.known) return <img src="/combat/unknown.webp" alt="" draggable={false} />;
    // eslint-disable-next-line @next/next/no-img-element
    if (p.image) return <img src={thumbnailUrl(p.image)} alt="" draggable={false} onError={handleImageError} />;
    if (p.markerType === 'icon' && p.icon) return <GameIconGlyph icon={p.icon} color={p.color || '#8a1c2b'} size={width * 0.5} />;
    // Monster ohne Bild: Symbol aus dem Namen (Server)
    if (p.markerType === 'monster' && gameIcon(p.icon)) return <GameIconGlyph icon={p.icon!} color="#3a2414" size={width * 0.56} />;
    if (p.markerType && p.markerType !== 'icon' && p.markerType !== 'player' && p.markerType !== 'monster') return <StampIcon stamp={p.markerType} color={p.color} size={width * 0.6} />;
    return <>{(p.name || '?').slice(0, 1).toUpperCase()}</>;
}

/** Bild im Rahmen: Gold für die Gruppe, Rot für Gegner; Besiegte grau mit rotem Kreuz, Unbekannte als Schatten. */
export function CombatPortrait({ of: p, width, className }: { of: PortraitSource; width: number; className?: string }) {
    return (
        <span aria-hidden="true" className={cn('cb-portrait', p.defeated && 'is-down', className)} style={{ width, height: Math.round(width * 1.0875) }}>
            <span className="cb-face" style={{ fontSize: width * 0.46 }}><Face of={p} width={width} /></span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="cb-frame" src={p.side === 'party' ? '/campaign/portrait-frame.webp' : '/combat/frame-foe.webp'} alt="" draggable={false} />
            {p.defeated && <svg className="cb-cross" viewBox="0 0 24 24"><path d="M5 4l14 16M19 4 5 20" /></svg>}
        </span>
    );
}

export function HpBar({ hp, width, height = 7 }: { hp: { current: number; max: number }; width: number | string; height?: number }) {
    const { t } = useI18n();
    const part = Math.max(0, Math.min(1, hp.current / hp.max));
    return (
        <span role="img" aria-label={t('{{current}} of {{max}} hit points', { current: hp.current, max: hp.max })} className="cb-hp" style={{ width, height }}>
            <span style={{ width: `${part * 100}%`, background: part > 0.6 ? '#6fae4e' : part > 0.3 ? '#e3a035' : '#d8503c' }} />
        </span>
    );
}

export const Chains = ({ width, height = 12, style }: { width: number; height?: number; style?: CSSProperties }) =>
    <span aria-hidden="true" className="cb-chains" style={{ width, height, ...style }} />;

/** Anzeigename: Unbekannte heißen bei Spielern „Unbekannt“. */
export const useParticipantName = () => {
    const { t } = useI18n();
    return (p: Pick<CombatParticipant, 'known' | 'name'>) => (p.known ? p.name : t('combat_unknown'));
};
