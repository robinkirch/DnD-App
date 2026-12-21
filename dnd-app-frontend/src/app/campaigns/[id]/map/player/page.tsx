'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { ScanEye } from 'lucide-react';
import { isCampaignDm } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { LiveProvider } from '@/lib/live/live-provider';
import { SoundProvider } from '@/components/sound/sound-provider';
import { MapTab } from '@/components/map/map-tab';
import { useTavernTheme } from '@/components/tavern/tavern-theme';
import { Skeleton } from '@/components/ui/skeleton';

/**
 * Spielersicht der Karten für den DM (eigener Browser-Tab, `?map=<id>`): was die Gruppe gemeinsam sieht, live und nur zum Ansehen.
 * Die Daten kommen vom Server wie für einen Spieler (`lib/player-view.ts`), es wird nichts im Browser weggeblendet.
 * Kein Ton (der läuft schon im Tab des DMs), keine Werkzeuge; nimmt der DM die Spieler mit, wechselt auch dieser Tab.
 */
export default function PlayerMapPage() {
    const campaignId = useParams().id as string;
    const router = useRouter();
    const { t } = useI18n();
    useTavernTheme();
    const { user, campaign, loading } = useCampaignAccess(campaignId);
    const [focus, setFocus] = useState<{ id: string; at: number } | null>(null);
    useEffect(() => {
        const id = new URLSearchParams(window.location.search).get('map');
        if (id) setFocus({ id, at: Date.now() });
    }, []);

    const isDm = !!campaign && !!user && isCampaignDm(campaign, user.username);
    const unavailable = !!campaign && (!campaign.grimoireId || !isDm);
    useEffect(() => { if (unavailable) router.replace(`/campaigns/${encodeURIComponent(campaignId)}/map`); }, [unavailable, router, campaignId]);

    if (loading || !campaign || !user || unavailable) return <main className="p-4"><Skeleton className="h-[80dvh] w-full rounded-lg" /></main>;

    return (
        <LiveProvider campaignId={campaignId}>
            <SoundProvider campaignId={campaignId} silent>
                <main className="flex min-h-dvh flex-col lg:h-dvh" data-testid="player-map-page">
                    <MapTab campaign={campaign} focus={focus} standalone playerView
                        lead={
                            <p className="flex min-w-0 items-center gap-2 text-sm" data-testid="player-view-note">
                                <ScanEye className="h-5 w-5 shrink-0" aria-hidden />
                                <span><b>{t('Player view')}</b> · {t('What your group sees. For viewing only.')}</span>
                            </p>
                        } />
                </main>
            </SoundProvider>
        </LiveProvider>
    );
}
