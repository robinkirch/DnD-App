'use client';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import Image from 'next/image';

import { useAuth } from '@/context/auth-context';
import { updateCampaignSettings } from '@/lib/data-service';
import { queryKeys, useCampaign, useCampaignGrimoire, useInvalidate } from '@/lib/queries';
import { useQueryClient } from '@tanstack/react-query';
import type { CampaignUpdateData } from '@/lib/types';
import { campaignDmUsername, isCampaignDm } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';

import { Header } from '@/components/header';
import { RecipeGrid } from '@/components/recipe-grid';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Pencil, Backpack, BookHeart, ScrollText, Swords, ClipboardCheck, BookMarked } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CampaignTracker } from '@/components/campaign-tracker';
import { Bestiary } from '@/components/bestiary';
import { NotesSection } from '@/components/notes-section';
import PlayerDashboard from '@/components/inventory/player-dashboard';
import { useTourPage } from '@/components/tour/tour-provider';
import QuestBoard from '@/components/questboard';
import SessionNoteBoard from '@/components/SessionNoteBoard';
import { EditCampaignModernDialog } from '@/components/dialogs/edit-campaign-modern-dialog';
import { RefProvider } from '@/components/refs/ref-context';

export default function CampaignPage() {
	const params = useParams();
	const router = useRouter();
	const { user, loading: authLoading } = useAuth();
	const { t } = useI18n();

	const campaignId = params.id as string;
	const queryClient = useQueryClient();
	const invalidate = useInvalidate();
	const [isEditDialogOpen, setEditDialogOpen] = useState(false);

	// Ohne Login zur Anmeldung. Abgelaufene Tokens fängt der 401-Interceptor in lib/api.ts ab.
	useEffect(() => {
		if (!authLoading && !user) router.push('/login');
	}, [user, authLoading, router]);

	const campaignQuery = useCampaign(campaignId, !!user);
	const loadedCampaign = campaignQuery.data ?? null;
	const hasAccess = !!loadedCampaign && !!user && (
		isCampaignDm(loadedCampaign, user.username) || (loadedCampaign.invitedUsernames ?? []).some(u => u.username === user.username)
	);
	const campaign = hasAccess ? loadedCampaign : null;

	// Rezepte kommen nach den Rechten des Users gefiltert (DM: alles). Ohne Grimoire keine Abfrage.
	const grimoireQuery = useCampaignGrimoire(campaignId, !!campaign?.grimoireId);
	const grimoire = campaign?.grimoireId ? grimoireQuery.data ?? null : null;

	// Kampagne existiert nicht, kein Zugriff oder Fehler → zurück zum Dashboard
	const noAccess = campaignQuery.isError || (campaignQuery.isSuccess && !hasAccess);
	useEffect(() => {
		if (noAccess) router.push('/');
	}, [noAccess, router]);

	const loading = authLoading || campaignQuery.isPending;
	// Tour der Kampagnenseite (DM-Schritte nur für den DM dieser Kampagne)
	useTourPage('campaign', { ready: !!campaign && !!user, isDm: !!campaign && !!user && isCampaignDm(campaign, user.username) });

	if (loading || authLoading || !campaign || !user) {
		return (
			<div className="min-h-screen flex flex-col">
				<Header />
				<main className="flex-grow">
					<div className="w-full h-64 md:h-80 bg-muted animate-pulse" />
					<div className="container -mt-16 md:-mt-24 pb-8">
						<Skeleton className="h-10 w-1/3 mb-2" />
						<Skeleton className="h-6 w-2/3 mb-8" />
						<div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
							<div className="lg:col-span-2 space-y-6">
								<Skeleton className="h-10 w-full" />
								<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
									<Skeleton className="h-96 rounded-lg" />
									<Skeleton className="h-96 rounded-lg" />
									<Skeleton className="h-96 rounded-lg" />
								</div>
							</div>
							<div className="lg:col-span-1">
								<Skeleton className="h-96 rounded-lg" />
							</div>
						</div>
					</div>
				</main>
			</div>
		);
	}

	// DM der Kampagne (nicht die globale Rolle), siehe isCampaignDm in @tavern/shared
	const isCreator = isCampaignDm(campaign, user.username);

	const handleSaveCampaignSettings = async (id: string, data: CampaignUpdateData) => {
		const updatedCampaign = await updateCampaignSettings(id, data);
		queryClient.setQueryData(queryKeys.campaign(id), updatedCampaign);
		// Grimoire, Rechte und Inventar-Einstellungen können sich geändert haben
		await invalidate(queryKeys.campaign(id), queryKeys.campaigns);
	};

	const hasAdditionalInventories = (campaign?.inventorySettings?.additionalInventories?.length || 0) > 0;
	const showInventoryTab = grimoire != null && (!isCreator || (isCreator && (campaign.invitedUsernames.filter(i => i.username != campaignDmUsername(campaign)).length > 0 || hasAdditionalInventories)));

	return (
		<>
			<EditCampaignModernDialog
				isOpen={isEditDialogOpen}
				onOpenChange={setEditDialogOpen}
				onSave={handleSaveCampaignSettings}
				campaign={campaign}
			/>
			<div className="min-h-screen flex flex-col">
				<Header campaign={campaign} />
				<main className="flex-grow">
					<div className="relative w-full h-64 md:h-80">
						{campaign.image && (
							<Image
								src={campaign.image}
								alt={campaign.name}
								fill
								className="object-cover"
								priority
							/>
						)}
						<div className="absolute inset-0 bg-gradient-to-t from-background via-background/80 to-transparent" />
					</div>

					<div className="w-full max-w-7xl mx-auto px-4 md:px-8 relative -mt-16 md:-mt-24 pb-8 z-10">
						<div className="flex justify-between items-start mb-1 w-full">
							<h1 className="font-headline text-4xl lg:text-5xl font-bold" data-tour="campaign-title">{campaign.name}</h1>
							{isCreator && (
								<Button variant="outline" onClick={() => setEditDialogOpen(true)} data-tour="campaign-settings">
									<Pencil className="mr-2 h-4 w-4" />
									{t('Edit Campaign')}
								</Button>
							)}
						</div>

						{grimoire && (
							<p className="text-muted-foreground mb-1">
								{t('From the {{grimoireName}} grimoire', { grimoireName: grimoire.name })}
							</p>
						)}
						<p className="text-muted-foreground mb-8" style={{border: "1px solid #8f8f8f36", padding: "10px 20px",  borderRadius: "10px",  margin: "20px 0px"}}>{campaign.description}</p>

						<div data-tour="campaign-tracker">
							<CampaignTracker campaign={campaign} setCampaign={updated => queryClient.setQueryData(queryKeys.campaign(campaign.id), updated)} />
						</div>

						<RefProvider campaign={campaign} grimoire={grimoire}>
						<Tabs defaultValue="recipes" className="w-full mt-8">
							<TabsList className='w-full'>
								<TabsTrigger value="recipes" className="flex-1" data-tour="tab-recipes">
									<BookHeart className="mr-2 h-4 w-4 shrink-0" />
									<span className="truncate">{t('Grimoires')}</span>
								</TabsTrigger>
								<TabsTrigger value="bestiary" className="flex-1" data-tour="tab-bestiary">
									<Swords className="mr-2 h-4 w-4 shrink-0" />
									<span className="truncate">{t('Bestiary')}</span>
								</TabsTrigger>
								<TabsTrigger value="notes" className="flex-1" data-tour="tab-notes">
									<BookMarked className="mr-2 h-4 w-4 shrink-0" />
									<span className="truncate">{t('Books & Notes')}</span>
								</TabsTrigger>
								<TabsTrigger value="quest" className="flex-1" data-tour="tab-quest">
									<ClipboardCheck className="mr-2 h-4 w-4 shrink-0" />
									<span className="truncate">{t('Questboards')}</span>
								</TabsTrigger>
								<TabsTrigger value="dm-log" className="flex-1" data-tour="tab-log">
									<ScrollText className="mr-2 h-4 w-4 shrink-0" />
									<span className="truncate">{t("DM's Campaign Log")}</span>
								</TabsTrigger>
								{showInventoryTab && 
									<TabsTrigger value="inventories" className="flex-1" data-tour="tab-inventories">
										<Backpack className="mr-2 h-4 w-4 shrink-0" />
										<span className="truncate">{t('Inventories')}</span>
									</TabsTrigger> 
								}
							</TabsList>

							<TabsContent value="recipes" className="mt-6">
								{campaign.grimoireId ? (
									grimoire ? (
										<RecipeGrid
											grimoire={grimoire}
											grimoireId={campaign.grimoireId}
											canEdit={false}
											userPermissions={campaign.userPermissions?.[user.username]}
										/>
									) : (
										<div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
											<Skeleton className="h-96 rounded-lg" />
											<Skeleton className="h-96 rounded-lg" />
											<Skeleton className="h-96 rounded-lg" />
										</div>
									)
								) : (
									<div className="flex flex-col items-center justify-center text-center py-16 border-2 border-dashed rounded-lg">
										<h3 className="font-headline text-2xl">{t('No Grimoire Linked')}</h3>
										<p className="text-muted-foreground">{t('The Dungeon Master has not linked a recipe book to this campaign yet.')}</p>
										{isCreator && (
											<Button variant="secondary" className="mt-4" onClick={() => setEditDialogOpen(true)}>
												{t('Link a Grimoire')}
											</Button>
										)}
									</div>
								)}
							</TabsContent>

							<TabsContent value="bestiary" className="mt-6">
								<Bestiary campaign={campaign} />
							</TabsContent>

							<TabsContent value="notes" className="mt-6">
								<NotesSection campaign={campaign} />
							</TabsContent>

							<TabsContent value="quest" className="mt-6">
								<QuestBoard campaignId={campaign.id} hasGrimoire={!!campaign.grimoireId} />
							</TabsContent>

							<TabsContent value="dm-log" className="mt-6">
								<SessionNoteBoard campaignId={campaign.id} hasGrimoire={!!campaign.grimoireId} isDm={isCreator} />
							</TabsContent>


							{showInventoryTab && (
								<TabsContent value="inventories" className="mt-6">
									{isCreator && (hasAdditionalInventories || campaign.invitedUsernames?.length > 0) ? (
									<PlayerDashboard 
										grimoire={grimoire} 
										campaign={campaign} 
										hasOwnInventory={false}
                                        playerInventoryAccess={campaign.invitedUsernames}
									/>
									) : !isCreator ? (
									<PlayerDashboard 
										grimoire={grimoire} 
										campaign={campaign} 
									/>
									) : (
									/* Fallback */
									<div className="text-center py-10 border-2 border-dashed rounded-lg">
										<p className="text-muted-foreground">{t('No inventories configured for this campaign.')}</p>
									</div>
									)}
								</TabsContent>
							)}
						</Tabs>
						</RefProvider>
					</div>
				</main>
			</div>
		</>
	);
}