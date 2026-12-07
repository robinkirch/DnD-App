'use client';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import Image from 'next/image';

import { useAuth } from '@/context/auth-context';
import { updateCampaignSettings } from '@/lib/data-service';
import { queryKeys, useCampaign, useCampaignGrimoire, useInvalidate } from '@/lib/queries';
import { useQueryClient } from '@tanstack/react-query';
import type { CampaignUpdateData } from '@/lib/types';
import { isCampaignDm, isSectionVisible, isTabVisible, SECTIONS_OF_TAB, TAB_SECTIONS, type CampaignTab } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';

import { Header } from '@/components/header';
import { RecipeGrid } from '@/components/recipe-grid';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Pencil, BookHeart, ScrollText, Swords, BookMarked, UserRound, Map as MapIcon, EyeOff } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CampaignTracker } from '@/components/campaign-tracker';
import { Bestiary } from '@/components/bestiary';
import { NotesSection } from '@/components/notes-section';
import { useTourPage } from '@/components/tour/tour-provider';
import SessionNoteBoard from '@/components/SessionNoteBoard';
import { EditCampaignModernDialog } from '@/components/dialogs/edit-campaign-modern-dialog';
import { RefProvider } from '@/components/refs/ref-context';
import { CharacterHub } from '@/components/character/character-hub';
import { WorldTab, type WorldFocus, type WorldView } from '@/components/world/world-tab';
import { DiceOverlayProvider } from '@/components/dice/dice-overlay';
import { DiceButton } from '@/components/dice/dice-button';

/** Reihenfolge der Reiter. */
const CAMPAIGN_TAB_ORDER: CampaignTab[] = ['recipes', 'character', 'world', 'bestiary', 'notes', 'log'];

export default function CampaignPage() {
	const params = useParams();
	const router = useRouter();
	const { user, loading: authLoading } = useAuth();
	const { t } = useI18n();

	const campaignId = params.id as string;
	const queryClient = useQueryClient();
	const invalidate = useInvalidate();
	const [isEditDialogOpen, setEditDialogOpen] = useState(false);
	const [tab, setTab] = useState<CampaignTab>('recipes');
	// Reiter „Quests & Karten“: Unterreiter Questbretter/Karten
	const [worldView, setWorldView] = useState<WorldView>('quests');
	// Karte ↔ Questbrett: Unterreiter wechseln und Brett/Aushang bzw. Karte/Markierung öffnen (`at` erlaubt dasselbe Ziel erneut)
	const [focusBoard, setFocusBoard] = useState<WorldFocus | null>(null);
	const [focusMap, setFocusMap] = useState<WorldFocus | null>(null);
	const openQuestboard = (boardId: string, questId?: string) => { setFocusBoard({ id: boardId, questId, at: Date.now() }); setTab('world'); setWorldView('quests'); };
	const openMap = (mapId: string, questId?: string) => { setFocusMap({ id: mapId, questId, at: Date.now() }); setTab('world'); setWorldView('maps'); };
	const clearFocus = () => { setFocusBoard(null); setFocusMap(null); };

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

	// Reiter: Charakter braucht ein Grimoire; Spieler sehen nur, was der DM freigibt (der DM sieht immer alle)
	const tabSettings = campaign.tabSettings;
	const players = campaign.invitedUsernames.map(u => u.username).filter(name => !isCampaignDm(campaign, name));
	const availableTabs = CAMPAIGN_TAB_ORDER.filter(key => key !== 'character' || !!campaign.grimoireId);
	const shownTabs = isCreator ? availableTabs : availableTabs.filter(key => isTabVisible(tabSettings, key, user.username));
	const activeTab: CampaignTab | undefined = shownTabs.includes(tab) ? tab : shownTabs[0];
	// Unterreiter (Charakter, Quests & Karten) blendet der DM einzeln aus
	const sections = TAB_SECTIONS.filter(key => isCreator || isSectionVisible(tabSettings, key, user.username));
	// DM: Hinweis am Reiter, wenn er oder einer seiner Unterreiter für mindestens einen Spieler ausgeblendet ist
	const hiddenHint = (key: CampaignTab): string | null => {
		if (!isCreator || !players.some(name => SECTIONS_OF_TAB[key].some(section => !isSectionVisible(tabSettings, section, name)))) return null;
		if (players.every(name => !isTabVisible(tabSettings, key, name))) return t('Hidden for all players');
		return SECTIONS_OF_TAB[key].length > 1 ? t('Partly hidden for players') : t('Hidden for some players');
	};
	const tabMeta: Record<CampaignTab, { icon: React.ReactNode; label: string }> = {
		recipes: { icon: <BookHeart className="mr-2 h-4 w-4 shrink-0" />, label: t('Grimoires') },
		character: { icon: <UserRound className="mr-2 h-4 w-4 shrink-0" />, label: t('Character') },
		world: { icon: <MapIcon className="mr-2 h-4 w-4 shrink-0" />, label: t('Quests & Maps') },
		bestiary: { icon: <Swords className="mr-2 h-4 w-4 shrink-0" />, label: t('Bestiary') },
		notes: { icon: <BookMarked className="mr-2 h-4 w-4 shrink-0" />, label: t('Books & Notes') },
		log: { icon: <ScrollText className="mr-2 h-4 w-4 shrink-0" />, label: t("DM's Campaign Log") },
	};

	const handleSaveCampaignSettings = async (id: string, data: CampaignUpdateData) => {
		const updatedCampaign = await updateCampaignSettings(id, data);
		queryClient.setQueryData(queryKeys.campaign(id), updatedCampaign);
		// Grimoire, Rechte und Inventar-Einstellungen können sich geändert haben
		await invalidate(queryKeys.campaign(id), queryKeys.campaigns);
	};


	return (
		<>
			<EditCampaignModernDialog
				isOpen={isEditDialogOpen}
				onOpenChange={setEditDialogOpen}
				onSave={handleSaveCampaignSettings}
				campaign={campaign}
			/>
			<DiceOverlayProvider campaignId={campaign.id}>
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
						{!activeTab ? (
							<div className="mt-8 text-center py-16 border-2 border-dashed rounded-lg text-muted-foreground" data-testid="no-tabs">
								{t('The DM has not shared any sections with you yet.')}
							</div>
						) : (
						<Tabs value={activeTab} onValueChange={v => { setTab(v as CampaignTab); clearFocus(); }} className="w-full mt-8">
							<TabsList className='w-full'>
								{shownTabs.map(key => {
									const hint = hiddenHint(key);
									return (
										<TabsTrigger key={key} value={key} className="flex-1" data-tour={`tab-${key}`} data-testid={`tab-${key}`}>
											{tabMeta[key].icon}
											<span className="truncate">{tabMeta[key].label}</span>
											{hint && (
												<span title={hint} aria-label={hint} data-testid="tab-hidden-indicator" className="ml-2 shrink-0 text-muted-foreground">
													<EyeOff className="h-3.5 w-3.5" />
												</span>
											)}
										</TabsTrigger>
									);
								})}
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

							{campaign.grimoireId && (
								<TabsContent value="character" className="mt-6">
									<CharacterHub campaign={campaign} grimoire={grimoire} sections={sections} />
								</TabsContent>
							)}

							<TabsContent value="world" className="mt-6">
								<WorldTab
									campaign={campaign}
									isDm={isCreator}
									sections={sections}
									view={worldView}
									onViewChange={view => { setWorldView(view); clearFocus(); }}
									focusBoard={focusBoard}
									focusMap={focusMap}
									onOpenQuestboard={openQuestboard}
									onOpenMap={openMap}
								/>
							</TabsContent>

							<TabsContent value="bestiary" className="mt-6">
								<Bestiary campaign={campaign} />
							</TabsContent>

							<TabsContent value="notes" className="mt-6">
								<NotesSection campaign={campaign} />
							</TabsContent>

							<TabsContent value="log" className="mt-6">
								<SessionNoteBoard campaignId={campaign.id} hasGrimoire={!!campaign.grimoireId} isDm={isCreator} />
							</TabsContent>
						</Tabs>
						)}
						</RefProvider>
					</div>
				</main>
			</div>
			{campaign.grimoireId && <DiceButton campaignId={campaign.id} username={user.username} isDm={isCreator} />}
			</DiceOverlayProvider>
		</>
	);
}