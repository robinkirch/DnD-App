'use client';

import { ClipboardCheck, Map as MapIcon } from 'lucide-react';
import type { TabSection } from '@tavern/shared';
import type { Campaign } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHead } from '@/components/character/sheet-art';
import QuestBoard from '@/components/questboard';
import { MapTab } from '@/components/map/map-tab';

export type WorldView = 'quests' | 'maps';
export interface WorldFocus { id: string; questId?: string; at: number }

interface WorldTabProps {
    campaign: Campaign;
    isDm: boolean;
    /** Bereiche, die der DM für diesen Spieler freigibt (DM: alle). */
    sections: readonly TabSection[];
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
 * damit Sprünge zwischen Karte und Questbrett ihn umschalten können. Ist einer der beiden ausgeblendet, gibt es keine Sprünge dorthin.
 */
export function WorldTab({ campaign, isDm, sections, view, onViewChange, focusBoard, focusMap, onOpenQuestboard, onOpenMap }: WorldTabProps) {
    const { t } = useI18n();
    const hasMaps = !!campaign.grimoireId && sections.includes('maps');
    const hasQuests = sections.includes('quests');
    const active: WorldView = !hasMaps ? 'quests' : !hasQuests ? 'maps' : view;

    return (
        <Tabs value={active} onValueChange={value => onViewChange(value as WorldView)} className="w-full" data-testid="world-tab">
            <PageHead icon={MapIcon} title={t('Quests & Maps')}>
            <TabsList className="cr-subs" data-tour="world-sections">
                {hasQuests && <TabsTrigger className="cr-tab" value="quests" data-testid="tab-quest"><ClipboardCheck className="w-4 h-4 mr-2" />{t('Questboards')}</TabsTrigger>}
                {hasMaps && <TabsTrigger className="cr-tab" value="maps" data-testid="tab-map"><MapIcon className="w-4 h-4 mr-2" />{t('Maps')}</TabsTrigger>}
            </TabsList>
            </PageHead>

            {hasQuests && (
                <TabsContent value="quests" className="mt-0">
                    <QuestBoard campaignId={campaign.id} hasGrimoire={!!campaign.grimoireId} isDm={isDm} focusBoard={focusBoard} onOpenMap={hasMaps ? onOpenMap : undefined} />
                </TabsContent>
            )}
            {hasMaps && (
                <TabsContent value="maps" className="mt-0">
                    <MapTab campaign={campaign} onOpenQuestboard={hasQuests ? onOpenQuestboard : undefined} focus={focusMap} />
                </TabsContent>
            )}
        </Tabs>
    );
}
