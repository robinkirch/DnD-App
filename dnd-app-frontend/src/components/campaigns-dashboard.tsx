'use client';

import { useState } from 'react';
import { BookHeart, LayoutTemplate, Plus, Shield } from 'lucide-react';
import * as TabsPrimitive from '@radix-ui/react-tabs';

import { useAuth } from '@/context/auth-context';
import { createCampaign, copyCampaign, deleteCampaign, type NewCampaignData } from '@/lib/data-service';
import { queryKeys, useCampaigns, useGrimoires, useInvalidate } from '@/lib/queries';
import type { Campaign } from '@/lib/types';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { useTourPage } from './tour/tour-provider';
import { CreateCampaignDialog } from './dialogs/create-campaign-dialog';
import { GrimoireGrid } from './grimoire-grid';
import { TemplatesTab } from './templates/templates-tab';
import { InviteDialog } from './campaign/invite-panel';
import { CampaignTable, EmptyTable } from './tavern/campaign-table';
import { TavernFloor, TavernWall } from './tavern/tavern-room';
import { Skeleton } from './ui/skeleton';
import { TooltipProvider } from './ui/tooltip';

const TABS = [
    { value: 'campaigns', label: 'Campaigns', icon: Shield, title: "It's good to have you here, {{name}}", question: 'Which table will you join today?' },
    { value: 'grimoires', label: 'Grimoires', icon: BookHeart, title: 'Your library', question: 'Which book will you open?' },
    { value: 'templates', label: 'Game templates', icon: LayoutTemplate, title: 'The workshop', question: 'Which rules will you play by?' },
] as const satisfies readonly { value: string; label: TranslationKey; icon: typeof Shield; title: TranslationKey; question: TranslationKey }[];
type TabValue = typeof TABS[number]['value'];

/** Ingame-Datum einer Kampagne. `tracking` und `calendarSettings` kommen je nach Kampagne als Objekt, JSON-Text oder verschachtelt. */
function campaignDate(campaign: Campaign) {
    const parse = (raw: any, key: string) => {
        const value = raw && typeof raw[key] === 'string' ? raw[key] : raw;
        return typeof value === 'string' ? JSON.parse(value) : value;
    };
    const { day = 1, month = 1, year = 1000 } = parse(campaign.tracking, 'tracking')?.currentDate ?? {};
    return { day, month, year, yearName: parse(campaign.calendarSettings, 'calendarSettings')?.yearName ?? '' };
}

/** Startseite als Taverne: Kampagnen (Tische), Grimoires (Bücherregal) und Spielvorlagen (Werkstatt), die letzten beiden nur für DMs. */
export default function CampaignsDashboard() {
    const { user } = useAuth();
    const { t } = useI18n();
    const { toast } = useToast();
    const isDm = user?.role === 'dm';
    const [tab, setTab] = useState<TabValue>('campaigns');
    const [isCreateDialogOpen, setCreateDialogOpen] = useState(false);
    const [inviteFor, setInviteFor] = useState<Campaign | null>(null);
    /** Platz in der Theke für die Knöpfe des offenen Reiters (die Reiter setzen sie per Portal ein). */
    const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);

    const campaignsQuery = useCampaigns(!!user);
    const grimoiresQuery = useGrimoires(!!user);
    const campaigns = campaignsQuery.data ?? [];
    const isLoading = campaignsQuery.isPending;
    useTourPage('dashboard', { ready: !isLoading && !!user, isDm });
    const invalidate = useInvalidate();
    const reloadCampaigns = () => invalidate(queryKeys.campaigns);
    const { showConfirm, confirmDialog } = useConfirmDialog();

    /** Fehler gehen an den Dialog (Meldung im Formular, Dialog bleibt offen). */
    const handleCreateCampaign = async (formData: NewCampaignData) => {
        const created = await createCampaign(formData);
        await reloadCampaigns();
        setCreateDialogOpen(false);
        setInviteFor(created);
        toast({ title: t('Campaign Created'), description: t('The new campaign has been successfully created.') });
    };

    const handleCopyCampaign = async (campaignId: string) => {
        try {
            await copyCampaign(campaignId);
            await reloadCampaigns();
            toast({ title: t('Campaign Copied'), description: t('The campaign was successfully copied.') });
        } catch {
            toast({ title: t('Error'), description: t('Failed to copy the campaign.'), variant: 'destructive' });
        }
    };

    const handleDeleteCampaign = (campaignId: string) => showConfirm(
        t('Remove Campaign'),
        t('Are you sure you want to remove this campaign? This does delete the data itself, but doesnt remove the grimoire.'),
        t('Campaign deleted'),
        async () => {
            await deleteCampaign(campaignId);
            await reloadCampaigns();
        },
        t('Failed to delete the campaign.'),
        t('The campaign was successfully deleted.'),
    );

    if (!user) return null;
    const current = TABS.find(x => x.value === tab)!;

    return (
        <TooltipProvider>
            {confirmDialog}
            <InviteDialog campaign={inviteFor} onClose={() => setInviteFor(null)} />
            <CreateCampaignDialog
                isOpen={isCreateDialogOpen}
                onOpenChange={setCreateDialogOpen}
                onCreate={handleCreateCampaign}
                grimoires={grimoiresQuery.data ?? []}
            />

            <TabsPrimitive.Root value={tab} onValueChange={value => setTab(value as TabValue)} className="flex flex-1 flex-col">
                {/* Schmal steht die Begrüßung über dem Bild, sonst links auf der Wand */}
                <div className="tv-hero">
                    <div className="tv-hello">
                        <div className="tv-wrap">
                            <h1 className="font-headline" data-testid="dashboard-title">{t(current.title, { name: user.username })}</h1>
                            <p>{t(current.question)}</p>
                        </div>
                    </div>
                    <TavernWall />
                </div>
                <div className="tv-bar">
                    <div className="tv-wrap">
                        {/* Spieler haben nur die Kampagnen, ohne Reiter */}
                        {isDm && <TabsPrimitive.List className="tv-tabs">
                            {TABS.map(({ value, label, icon: Icon }) => (
                                <TabsPrimitive.Trigger key={value} value={value} className="tv-tab" data-testid={`${value}-tab`} data-tour={`${value}-tab`}>
                                    <Icon className="h-5 w-5" aria-hidden="true" />{t(label)}
                                </TabsPrimitive.Trigger>
                            ))}
                        </TabsPrimitive.List>}
                        <div className="tv-actions" ref={setActionSlot}>
                            {isDm && tab === 'campaigns' && (
                                <button type="button" className="tv-cta" onClick={() => setCreateDialogOpen(true)} data-tour="create-campaign">
                                    <Plus className="h-5 w-5" aria-hidden="true" />{t('Create Campaign')}
                                </button>
                            )}
                        </div>
                    </div>
                </div>

                <TabsPrimitive.Content value="campaigns" className="tv-area flex-1" tabIndex={-1}>
                    <TavernFloor />
                    {isLoading ? (
                        <div className="tv-wrap tv-seats">
                            {[0, 1, 2].map(i => (
                                <div key={i} className="tv-table"><Skeleton className="h-20 w-full opacity-60" /><Skeleton className="aspect-square w-3/4 rounded-full opacity-40" /></div>
                            ))}
                        </div>
                    ) : campaigns.length > 0 ? (
                        <div className="tv-wrap tv-seats" data-tour="campaign-list">
                            {campaigns.map(campaign => {
                                const { day, month, year, yearName } = campaignDate(campaign);
                                return (
                                    <CampaignTable
                                        key={campaign.id}
                                        campaign={campaign}
                                        username={user.username}
                                        date={`${t('Day')} ${day}, ${t('Month')} ${month}, ${year} ${yearName}`.trim()}
                                        onInvite={() => setInviteFor(campaign)}
                                        onCopy={() => handleCopyCampaign(campaign.id)}
                                        onDelete={() => handleDeleteCampaign(campaign.id)}
                                    />
                                );
                            })}
                        </div>
                    ) : (
                        <div className="tv-wrap">
                            <div className="tv-empty">
                                {isDm ? (
                                    <>
                                        <p className="text-lg">{t("You haven't created any campaigns yet.")}</p>
                                        <button type="button" className="tv-cta mt-5" onClick={() => setCreateDialogOpen(true)}><Plus className="h-5 w-5" aria-hidden="true" />{t('Create Your First Campaign')}</button>
                                    </>
                                ) : (
                                    <>
                                        <p className="text-lg">{t('No campaigns found.')}</p>
                                        <p className="text-muted-foreground">{t('Ask your Dungeon Master for an invitation!')}</p>
                                    </>
                                )}
                            </div>
                            <EmptyTable />
                        </div>
                    )}
                </TabsPrimitive.Content>
                {isDm && (
                    <>
                        <TabsPrimitive.Content value="grimoires" className="tv-area flex-1" tabIndex={-1}>
                            <TavernFloor />
                            <GrimoireGrid actionSlot={actionSlot} campaigns={campaigns} />
                        </TabsPrimitive.Content>
                        <TabsPrimitive.Content value="templates" className="tv-area tv-workshop flex-1" tabIndex={-1}>
                            <TavernFloor />
                            <TemplatesTab actionSlot={actionSlot} />
                        </TabsPrimitive.Content>
                    </>
                )}
            </TabsPrimitive.Root>
        </TooltipProvider>
    );
}
