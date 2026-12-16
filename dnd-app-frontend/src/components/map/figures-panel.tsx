'use client';

import type { KeyboardEvent, PointerEvent as ReactPointerEvent, ReactNode } from 'react';
import { Shapes } from 'lucide-react';
import type { MapStamp } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { CreatureRail, type CreatureMarker } from '@/components/creatures/creature-rail';
import { GAME_ICONS } from './game-icons';
import { PlayerToken, STAMP_LABELS, StampIcon } from './stamps';

export type FigureTab = 'monsters' | 'players' | 'symbols';
export interface FigurePlayer { username: string; name: string; image?: string | null; color: string }
type Down = ReactPointerEvent<HTMLButtonElement>;

/**
 * Fächer „Hinzufügen“: Ziehen setzt an die Stelle, Klick oder Enter in die Mitte der sichtbaren Karte. Der DM hat Reiter für Monster,
 * Spieler und Symbole, Spieler nur die vom DM freigegebenen Symbole.
 */
export function FiguresPanel({ campaignId, isDm, tab, onTab, stamps, onStampDown, onStampKey, onPickIcon, players, onPlayerDown, onPlayerKey, onMonsterDown, onMonsterKey, onOpenLibrary }: {
    campaignId: string;
    isDm: boolean;
    tab: FigureTab;
    onTab: (tab: FigureTab) => void;
    stamps: MapStamp[];
    onStampDown: (event: Down, stamp: MapStamp) => void;
    onStampKey: (stamp: MapStamp) => void;
    onPickIcon: () => void;
    players: FigurePlayer[];
    onPlayerDown: (event: Down, player: FigurePlayer) => void;
    onPlayerKey: (player: FigurePlayer) => void;
    onMonsterDown: (event: Down, icon: (size: number) => ReactNode, marker: CreatureMarker) => void;
    onMonsterKey: (marker: CreatureMarker) => void;
    onOpenLibrary: () => void;
}) {
    const { t } = useI18n();
    const onKey = (action: () => void) => (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); action(); } };
    const tabs: { key: FigureTab; label: string }[] = [{ key: 'monsters', label: t('Monsters') }, { key: 'players', label: t('Players') }, { key: 'symbols', label: t('Symbols') }];
    return (
        <>
            {isDm && (
                <div className="tr-tabs" role="tablist" aria-label={t('Figures')}>
                    {tabs.map(item => <button key={item.key} type="button" role="tab" aria-selected={tab === item.key} onClick={() => onTab(item.key)} data-testid={`map-figures-${item.key}`}>{item.label}</button>)}
                </div>
            )}
            {isDm && tab === 'monsters' && <CreatureRail campaignId={campaignId} onOpenLibrary={onOpenLibrary} onDragStart={onMonsterDown} onPlace={onMonsterKey} />}
            {isDm && tab === 'players' && (
                <div className="tr-list">
                    {players.map(player => (
                        <button key={player.username} type="button" className="tr-item" onPointerDown={e => onPlayerDown(e, player)} onKeyDown={onKey(() => onPlayerKey(player))}
                            data-testid="map-player" data-username={player.username} title={player.name}>
                            <PlayerToken name={player.name} image={player.image} color={player.color} size={34} /><span className="min-w-0 flex-1"><b>{player.name}</b></span>
                        </button>
                    ))}
                    {players.length === 0 && <p className="tr-soft">{t('Nobody has joined this campaign yet.')}</p>}
                </div>
            )}
            {(!isDm || tab === 'symbols') && (
                <div className="flex flex-col gap-2" data-testid="map-stamp-rail">
                    <div className="tr-stamps">
                        {stamps.filter(stamp => stamp !== 'icon').map(stamp => (
                            <button key={stamp} type="button" onPointerDown={e => onStampDown(e, stamp)} onKeyDown={onKey(() => onStampKey(stamp))} data-testid={`map-stamp-${stamp}`} title={t(STAMP_LABELS[stamp])}>
                                <StampIcon stamp={stamp} size={34} /><span>{t(STAMP_LABELS[stamp])}</span>
                            </button>
                        ))}
                    </div>
                    {stamps.includes('icon') && (
                        <button type="button" className="tr-btn" onClick={onPickIcon} data-testid="map-stamp-icon"><Shapes className="h-4 w-4" />{t('All {{count}} symbols', { count: GAME_ICONS.length })}</button>
                    )}
                </div>
            )}
            <p className="tr-soft">{t('Drag onto the map. A click puts it in the middle.')}</p>
        </>
    );
}
