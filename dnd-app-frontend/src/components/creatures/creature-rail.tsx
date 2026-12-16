'use client';

import { useState, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { BookOpen, Plus } from 'lucide-react';
import { DEFAULT_MONSTER_COLOR, creatureIcon } from '@tavern/shared';
import type { MapMarkerInput } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { useCreatures } from '@/lib/queries';
import { PlayerToken } from '@/components/map/stamps';

/** So viele Figuren zeigt die Liste auf einmal. */
const RAIL_LIMIT = 60;

/** Was beim Ablegen entsteht (Beschriftung = Name für die Spieler). */
export type CreatureMarker = Pick<MapMarkerInput, 'label' | 'ref' | 'color' | 'size' | 'hitPoints'>;

/**
 * Monster im Fächer „Hinzufügen“ (nur DM): aus der Sammlung auf die Karte ziehen (mehrmals = mehrere Figuren, der Kampf nummeriert sie),
 * dazu die schnelle Figur nur mit Name und Trefferpunkten.
 */
export function CreatureRail({ campaignId, onDragStart, onPlace, onOpenLibrary }: {
    campaignId: string;
    onDragStart: (event: ReactPointerEvent<HTMLButtonElement>, icon: (size: number) => ReactNode, marker: CreatureMarker) => void;
    /** Per Tastatur: in die Mitte der sichtbaren Karte. */
    onPlace: (marker: CreatureMarker) => void;
    onOpenLibrary: () => void;
}) {
    const { t } = useI18n();
    const list = useCreatures(campaignId);
    const creatures = list.data ?? [];
    const [search, setSearch] = useState('');
    const [quick, setQuick] = useState<{ name: string; hp: string } | null>(null);
    const query = search.trim().toLowerCase();
    const found = creatures.filter(c => `${c.name} ${c.alias ?? ''}`.toLowerCase().includes(query));
    const quickName = quick?.name.trim() ?? '';
    const quickHp = Math.round(Number(quick?.hp));

    const token = (key: string, name: string, look: { image: string | null; icon: string | null; info?: string }, marker: CreatureMarker) => (
        <button key={key} type="button" title={name} data-testid="map-monster" data-name={name} className="tr-item"
            onPointerDown={e => onDragStart(e, size => <PlayerToken name={name} image={look.image} icon={look.icon} color={DEFAULT_MONSTER_COLOR} size={size} />, marker)}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPlace(marker); } }}>
            <PlayerToken name={name} image={look.image} icon={look.icon} color={DEFAULT_MONSTER_COLOR} size={34} />
            <span className="min-w-0 flex-1"><b>{name}</b>{look.info && <small>{look.info}</small>}</span>
        </button>
    );
    const field = 'h-9 w-full rounded-md border bg-background px-2 text-sm';
    return (
        <div className="flex flex-col gap-2" data-testid="map-monsters">
            {creatures.length > 5 && <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('Search monsters')} aria-label={t('Search monsters')} className={field} data-testid="map-monster-search" />}
            {creatures.length > 0 ? (
                <div className="tr-list max-h-[min(20rem,38vh)] overflow-y-auto" style={{ scrollbarWidth: 'thin' }}>
                    {found.slice(0, RAIL_LIMIT).map(c => token(c.id, c.name, {
                        image: c.image, icon: creatureIcon(c.name, c.kind), info: [c.hitPoints ? `${c.hitPoints} ${t('combat_hp_short')}` : c.hitDice, c.alias].filter(Boolean).join(' · '),
                    }, { label: (c.alias || c.name).slice(0, 60), color: DEFAULT_MONSTER_COLOR, size: c.size, ref: { type: 'creature', id: c.id } }))}
                    {found.length === 0 && <p className="tr-soft">{t('No monster found.')}</p>}
                    {found.length > RAIL_LIMIT && <p className="tr-soft">{t('{{count}} more, use the search.', { count: found.length - RAIL_LIMIT })}</p>}
                </div>
            ) : list.isSuccess && <p className="tr-soft">{t('The collection is still empty.')}</p>}
            <div className="flex gap-1.5">
                <button type="button" className="tr-btn flex-1 !px-1.5 !text-[13px]" aria-expanded={!!quick} onClick={() => setQuick(prev => (prev ? null : { name: '', hp: '' }))} data-testid="map-quick-figure"><Plus className="h-4 w-4 shrink-0" />{t('Quick figure')}</button>
                <button type="button" className="tr-btn flex-1 !px-1.5 !text-[13px]" onClick={onOpenLibrary} title={t('Monster collection')} data-testid="map-creature-library"><BookOpen className="h-4 w-4 shrink-0" />{t('creature_collection_short')}</button>
            </div>
            {quick && (
                <div className="flex flex-col gap-1.5">
                    <div className="flex gap-1.5">
                        <input value={quick.name} autoFocus maxLength={60} placeholder={t('Name')} aria-label={t('Name')} onChange={e => setQuick({ ...quick, name: e.target.value })} className={field} data-testid="map-quick-name" />
                        <input value={quick.hp} inputMode="numeric" placeholder={t('combat_hp_short')} title={t('Hit points')} aria-label={t('Hit points')} onChange={e => setQuick({ ...quick, hp: e.target.value })} className={`${field} !w-16 text-center`} data-testid="map-quick-hp" />
                    </div>
                    {quickName
                        ? token('quick', quickName, { image: null, icon: creatureIcon(quickName) }, { label: quickName, color: DEFAULT_MONSTER_COLOR, hitPoints: quickHp > 0 ? Math.min(quickHp, 100_000) : null })
                        : <p className="tr-soft">{t('Enter a name, then drag the figure onto the map.')}</p>}
                </div>
            )}
        </div>
    );
}
