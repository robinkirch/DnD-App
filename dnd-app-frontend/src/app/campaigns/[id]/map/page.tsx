'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, ScrollText } from 'lucide-react';
import { isCampaignDm, isSectionVisible } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { useCampaign, useCampaignGrimoire } from '@/lib/queries';
import { Skeleton } from '@/components/ui/skeleton';
import { DiceButton } from '@/components/dice/dice-button';
import { DiceLogLayout } from '@/components/dice/dice-log';
import { DiceOverlayProvider } from '@/components/dice/dice-overlay';
import { MapTab } from '@/components/map/map-tab';
import { useTavernTheme } from '@/components/tavern/tavern-theme';
import { RefProvider } from '@/components/refs/ref-context';
import { TrackerNow } from '@/components/campaign-tracker';
import { SheetWindow } from '@/components/character/sheet-window';
import { TableSheetCard, useSheetPreview } from '@/components/character/table-sheet';

/**
 * Karten einer Kampagne im eigenen Browser-Tab (z. B. für einen zweiten Bildschirm): alles wie im Reiter „Karten“,
 * die Karte liegt auf dem Tisch und füllt das Fenster, hell/dunkel wie die Startseite. `?map=<id>` wählt die Karte. Questbretter öffnen sich auf der Kampagnenseite.
 */
export default function MapPage() {
    const campaignId = useParams().id as string;
    const router = useRouter();
    const { t } = useI18n();
    useTavernTheme();
    const { user, campaign, loading } = useCampaignAccess(campaignId);
    const grimoire = useCampaignGrimoire(campaignId, !!campaign?.grimoireId).data ?? null;
    // Tageszeit/Wetter am Tisch aktuell halten
    useCampaign(campaignId, !!user, true);
    const [sheetOpen, setSheetOpen] = useState(false);
    const isMember = !!campaign && !!user && !isCampaignDm(campaign, user.username);
    const preview = useSheetPreview(campaignId, isMember ? user!.username : undefined);
    const [focus, setFocus] = useState<{ id: string; at: number } | null>(null);
    useEffect(() => {
        const id = new URLSearchParams(window.location.search).get('map');
        if (id) setFocus({ id, at: Date.now() });
    }, []);

    const isDm = !!campaign && !!user && isCampaignDm(campaign, user.username);
    const sees = (section: 'maps' | 'quests') => isDm || (!!campaign && !!user && isSectionVisible(campaign.tabSettings, section, user.username));
    const campaignPath = `/campaigns/${encodeURIComponent(campaignId)}`;

    // Ohne Grimoire oder vom DM ausgeblendet: zurück zur Kampagne
    const unavailable = !!campaign && (!campaign.grimoireId || !sees('maps'));
    useEffect(() => { if (unavailable) router.replace(campaignPath); }, [unavailable, router, campaignPath]);

    if (loading || !campaign || !user || unavailable) return <main className="p-4"><Skeleton className="h-[80dvh] w-full rounded-lg" /></main>;

    // Immer derselbe Tab, damit nicht jeder Klick einen neuen öffnet
    const openQuestboard = (boardId: string, questId?: string) => {
        const query = new URLSearchParams({ board: boardId, ...(questId ? { quest: questId } : {}) });
        window.open(`${campaignPath}?${query}`, `tavern-campaign-${campaignId}`);
    };

    // Charakterbogen: eigener Charakter, beim DM vorerst nur der Platzhalter
    const me = campaign.invitedUsernames?.find(p => p.username === user.username);
    const sheetName = isDm ? t('Character sheets') : me?.characterName || user.username;
    const sheetImage = isDm ? null : me?.characterImage || null;

    return (
        <DiceOverlayProvider campaignId={campaignId} place="table">
            <DiceLogLayout campaignId={campaignId} enabled>
            <main className="flex min-h-dvh flex-col lg:h-dvh" data-testid="map-page">
                <RefProvider campaign={campaign} grimoire={grimoire}>
                    <MapTab campaign={campaign} onOpenQuestboard={sees('quests') ? openQuestboard : undefined} focus={focus} standalone
                        sheet={<TableSheetCard name={sheetName} image={sheetImage} preview={preview} open={sheetOpen} onOpen={() => setSheetOpen(true)} />}
                        lead={<>
                            <Link href={campaignPath} title={t('Back to the campaign')} className="inline-flex min-h-9 max-w-52 items-center gap-1 text-sm font-semibold hover:underline">
                                <ArrowLeft className="h-4 w-4 shrink-0" /><span className="truncate">{campaign.name}</span>
                            </Link>
                            <TrackerNow campaign={campaign} />
                            {/* Ohne Tisch (schmale Fenster) gibt es das Blatt nicht */}
                            <button type="button" onClick={() => setSheetOpen(true)} data-testid="sheet-open"
                                className="inline-flex min-h-9 items-center gap-1 rounded-md px-2 text-sm font-semibold hover:bg-black/10 sm:hidden">
                                <ScrollText className="h-4 w-4" />{t('Character sheet')}
                            </button>
                        </>} />
                </RefProvider>
            </main>
            </DiceLogLayout>
            <DiceButton campaignId={campaignId} username={user.username} isDm={isDm} />
            <SheetWindow open={sheetOpen} onClose={() => setSheetOpen(false)} name={sheetName} image={sheetImage} campaignId={campaignId} isDm={isDm} values={preview.values} />
        </DiceOverlayProvider>
    );
}
