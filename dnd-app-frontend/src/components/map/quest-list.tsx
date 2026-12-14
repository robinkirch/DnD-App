'use client';

import type { PointerEvent as ReactPointerEvent } from 'react';
import { MapPin, ScrollText } from 'lucide-react';
import type { MapMarker } from '@tavern/shared/schemas';
import type { Questboard, Quest } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { useQuestLabels } from '@/components/questboard/quest-note';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

const STATUS_ORDER: Record<string, number> = { accepted: 0, none: 1, done: 2, declined: 3 };

/**
 * Aufträge der mit der Karte verknüpften Questbretter. Noch nicht markierte Aufträge lassen sich auf die Karte ziehen
 * (Klick = Mitte), markierte springen zur Markierung. Jeder Auftrag öffnet auch das Questbrett.
 */
export function MapQuestList({ boards, markers, canPlace, onPlaceDown, onPlaceKey, onSelectMarker, onOpenQuestboard, narrow = false }: {
    /** Nur die verknüpften Bretter. */
    boards: Questboard[];
    markers: MapMarker[];
    /** Darf der Betrachter Markierungen setzen? */
    canPlace: boolean;
    onPlaceDown: (event: ReactPointerEvent<HTMLButtonElement>, quest: Quest) => void;
    onPlaceKey: (quest: Quest) => void;
    onSelectMarker: (markerId: string) => void;
    onOpenQuestboard: (boardId: string, questId?: string) => void;
    /** Schmale Spalte: Bretter untereinander. */
    narrow?: boolean;
}) {
    const { t } = useI18n();
    const labels = useQuestLabels();
    const markerOf = (questId: string) => markers.find(m => m.ref?.type === 'quest' && m.ref.id === questId);

    return (
        <section className="rounded-lg border bg-card p-3" data-testid="map-quests" data-tour="map-quests" aria-label={t('Quests of the linked boards')}>
            <h4 className="mb-2 flex items-center gap-2 font-headline text-lg"><ScrollText className="h-5 w-5" />{t('Quests of the linked boards')}</h4>
            {canPlace && <p className="mb-2 text-xs text-muted-foreground">{t('Drag a quest onto the map to mark where it takes place.')}</p>}
            <div className={cn('grid gap-3', !narrow && 'md:grid-cols-2 xl:grid-cols-3')}>
                {boards.map(board => {
                    const quests = [...board.quests].sort((a, b) => (STATUS_ORDER[a.status ?? 'none'] ?? 9) - (STATUS_ORDER[b.status ?? 'none'] ?? 9));
                    return (
                        <div key={board.id} className="min-w-0 space-y-1">
                            <button type="button" onClick={() => onOpenQuestboard(board.id)} className="text-sm font-bold text-primary hover:underline" data-testid="map-quests-board">
                                {board.cityName}
                            </button>
                            {quests.length === 0 && <p className="text-xs text-muted-foreground">{t('No quests on this board.')}</p>}
                            {quests.map(quest => {
                                const marker = markerOf(quest.id);
                                const status = quest.status ?? 'none';
                                return (
                                    <div key={quest.id} data-testid="map-quest" data-quest-name={quest.name} data-placed={marker ? 'true' : 'false'}
                                        className={cn('flex items-center gap-2 rounded-md border px-2 py-1 text-sm', (status === 'done' || status === 'declined') && 'opacity-60')}>
                                        {marker ? (
                                            <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0 text-primary" onClick={() => onSelectMarker(marker.id)}
                                                aria-label={t('Show marker')} title={t('Show marker')} data-testid="map-quest-show">
                                                <MapPin className="h-4 w-4" />
                                            </Button>
                                        ) : canPlace ? (
                                            <button type="button" onPointerDown={e => onPlaceDown(e, quest)}
                                                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPlaceKey(quest); } }}
                                                aria-label={t('Place on map')} title={t('Place on map')} data-testid="map-quest-place"
                                                className="flex h-7 w-7 shrink-0 touch-none select-none items-center justify-center rounded-md border border-dashed cursor-grab hover:border-primary">
                                                <MapPin className="h-4 w-4 text-muted-foreground" />
                                            </button>
                                        ) : <span className="h-7 w-7 shrink-0" />}
                                        <button type="button" className="min-w-0 flex-1 truncate text-left hover:underline" onClick={() => onOpenQuestboard(board.id, quest.id)} title={t('Open in questboard')}>
                                            {quest.name}
                                        </button>
                                        <span className="shrink-0 rounded bg-muted px-1.5 text-xs text-muted-foreground">{labels.status(status)}</span>
                                    </div>
                                );
                            })}
                        </div>
                    );
                })}
            </div>
        </section>
    );
}
