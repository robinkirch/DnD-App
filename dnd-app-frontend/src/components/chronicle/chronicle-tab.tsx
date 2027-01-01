'use client';

import { useEffect, useState } from 'react';
import { BookOpenText, FileText, Lock, ScrollText } from 'lucide-react';
import type { TabSection } from '@tavern/shared';
import type { Campaign } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { PageHead } from '@/components/character/sheet-art';
import SessionNoteBoard from '@/components/SessionNoteBoard';
import { DocumentsPanel, PrivateNotePanel } from '@/components/documents/documents-panel';

type ChronicleView = 'sessions' | 'documents' | 'privateNote';
const VIEW_SECTION: Record<ChronicleView, TabSection> = { sessions: 'log', documents: 'documents', privateNote: 'privateNote' };
const viewKey = (campaignId: string) => `tavern-chronicle:${campaignId}`;

/**
 * Reiter „Chronik“ (Schlüssel bleibt `log`): Sessions des DM, gemeinsame Dokumente der Spieler und die eigene private Notiz.
 * Dokumente gibt es nur mit Grimoire; „Meine Notiz“ nur für Spieler (der DM hat keine).
 */
export function ChronicleTab({ campaign, isDm, sections }: { campaign: Campaign; isDm: boolean; sections: readonly TabSection[] }) {
    const { t } = useI18n();
    const hasGrimoire = !!campaign.grimoireId;
    const views = (['sessions', 'documents', 'privateNote'] as ChronicleView[]).filter(view => {
        if (!sections.includes(VIEW_SECTION[view])) return false;
        if (view === 'sessions') return true;
        if (!hasGrimoire) return false;
        return view !== 'privateNote' || !isDm;
    });
    const [view, setView] = useState<ChronicleView>('sessions');
    useEffect(() => {
        const saved = localStorage.getItem(viewKey(campaign.id)) as ChronicleView | null;
        if (saved) setView(saved);
    }, [campaign.id]);
    const active = views.includes(view) ? view : views[0];
    const change = (next: string) => {
        setView(next as ChronicleView);
        localStorage.setItem(viewKey(campaign.id), next);
    };
    if (!active) return null;

    return (
        <Tabs value={active} onValueChange={change} className="w-full" data-testid="chronicle-tab">
            <PageHead icon={BookOpenText} title={t('Chronicle')}>
                {views.length > 1 && (
                    <TabsList className="cr-subs" data-tour="chronicle-sections">
                        {views.includes('sessions') && <TabsTrigger className="cr-tab" value="sessions" data-testid="subtab-sessions"><ScrollText className="mr-2 h-4 w-4" />{t('Sessions')}</TabsTrigger>}
                        {views.includes('documents') && <TabsTrigger className="cr-tab" value="documents" data-testid="subtab-documents"><FileText className="mr-2 h-4 w-4" />{t('Documents')}</TabsTrigger>}
                        {views.includes('privateNote') && <TabsTrigger className="cr-tab" value="privateNote" data-testid="subtab-private-note"><Lock className="mr-2 h-4 w-4" />{t('My note')}</TabsTrigger>}
                    </TabsList>
                )}
            </PageHead>
            {views.includes('sessions') && (
                <TabsContent value="sessions" className="mt-0">
                    <SessionNoteBoard campaignId={campaign.id} hasGrimoire={hasGrimoire} isDm={isDm} embedded />
                </TabsContent>
            )}
            {views.includes('documents') && (
                <TabsContent value="documents" className="mt-0">
                    <DocumentsPanel campaign={campaign} isDm={isDm} />
                </TabsContent>
            )}
            {views.includes('privateNote') && (
                <TabsContent value="privateNote" className="mt-0">
                    <PrivateNotePanel campaign={campaign} />
                </TabsContent>
            )}
        </Tabs>
    );
}
