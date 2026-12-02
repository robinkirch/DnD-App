'use client';

import { ClipboardCheck, Map as MapIcon } from 'lucide-react';
import type { Campaign } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import QuestBoard from '@/components/questboard';
import { MapTab } from '@/components/map/map-tab';

export type WorldView = 'quests' | 'maps';
export interface WorldFocus { id: string; questId?: string; at: number }

interface WorldTabProps {
    campaign: Campaign;
    isDm: boolean;
    view: WorldView;
    onViewChange: (view: WorldView) => void;
    focusBoard: WorldFocus | null;
    focusMap: WorldFocus | null;
    onOpenQuestboard: (boardId: string, questId?: string) => void;
    onOpenMap: (mapId: string, questId?: string) => void;
}

/**
 * Reiter „Welt“ der Kampagnenseite: Questbretter und Karten als Unterreiter.
 * Karten gibt es nur mit Grimoire. Der Unterreiter wird von der Kampagnenseite gehalten,
 * damit Sprünge zwischen Karte und Questbrett ihn umschalten können.
 */
export function WorldTab({ campaign, isDm, view, onViewChange, focusBoard, focusMap, onOpenQuestboard, onOpenMap }: WorldTabProps) {
    const { t } = useI18n();
    const hasMaps = !!campaign.grimoireId;
    const active: WorldView = hasMaps ? view : 'quests';

    return (
        <Tabs value={active} onValueChange={value => onViewChange(value as WorldView)} className="w-full" data-testid="world-tab">
            <TabsList className="mb-4" data-tour="world-sections">
                <TabsTrigger value="quests" data-testid="tab-quest"><ClipboardCheck className="w-4 h-4 mr-2" />{t('Questboards')}</TabsTrigger>
                {hasMaps && <TabsTrigger value="maps" data-testid="tab-map"><MapIcon className="w-4 h-4 mr-2" />{t('Maps')}</TabsTrigger>}
            </TabsList>

            <TabsContent value="quests">
                <QuestBoard campaignId={campaign.id} hasGrimoire={!!campaign.grimoireId} isDm={isDm} focusBoard={focusBoard} onOpenMap={onOpenMap} />
            </TabsContent>
            {hasMaps && (
                <TabsContent value="maps">
                    <MapTab campaign={campaign} onOpenQuestboard={onOpenQuestboard} focus={focusMap} />
                </TabsContent>
            )}
        </Tabs>
    );
}
