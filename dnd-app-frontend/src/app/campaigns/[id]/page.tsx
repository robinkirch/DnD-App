'use client';
import { SoundControl, SoundProvider } from '@/components/sound/sound-provider';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import Image from 'next/image';

import { useCampaignAccess } from '@/hooks/use-campaign-access';
import { updateCampaignSettings } from '@/lib/data-service';
import { queryKeys, useCampaignGrimoire, useInvalidate } from '@/lib/queries';
import { useQueryClient } from '@tanstack/react-query';
import type { CampaignUpdateData } from '@/lib/types';
import { isCampaignDm, isSectionVisible, isTabVisible, SECTIONS_OF_TAB, TAB_SECTIONS, type CampaignTab } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';

import { Header } from '@/components/header';
import { RecipeGrid } from '@/components/recipe-grid';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Pencil, BookHeart, BookOpenText, Swords, BookMarked, UserRound, Map as MapIcon, EyeOff } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { CampaignRoom, DesignPicker, designOf } from '@/components/campaign-room/campaign-room';
import { CampaignTracker } from '@/components/campaign-tracker';
import { Bestiary } from '@/components/bestiary';
import { NotesSection } from '@/components/notes-section';
import { useTourPage } from '@/components/tour/tour-provider';
import { ChronicleTab } from '@/components/chronicle/chronicle-tab';
import { EditCampaignModernDialog } from '@/components/dialogs/edit-campaign-modern-dialog';
import { RefProvider } from '@/components/refs/ref-context';
import { CharacterHub } from '@/components/character/character-hub';
import { WorldTab, type WorldFocus, type WorldView } from '@/components/world/world-tab';
import { DiceOverlayProvider } from '@/components/dice/dice-overlay';
import { LiveProvider } from '@/lib/live/live-provider';
import { LivePresenceReport } from '@/components/live/presence-bar';
import { DiceLogLayout } from '@/components/dice/dice-log';
import { DiceButton } from '@/components/dice/dice-button';
import { CampaignCombatNotice } from '@/components/combat/combat-notice';

/** Reihenfolge der Reiter. */
const CAMPAIGN_TAB_ORDER: CampaignTab[] = ['recipes', 'character', 'world', 'bestiary', 'notes', 'log'];

export default function CampaignPage() {
	const params = useParams();
	const { t } = useI18n();

	const campaignId = params.id as string;
	const { user, campaign, loading } = useCampaignAccess(campaignId);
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

	// Sprung aus der Karte im eigenen Tab: `?board=…&quest=…` öffnet das Questbrett
	useEffect(() => {
		const query = new URLSearchParams(window.location.search);
		const board = query.get('board');
		if (board) openQuestboard(board, query.get('quest') ?? undefined);
		// Aus dem Bogen-Fenster am Kartentisch: `?tab=character`
		else if (query.get('tab') === 'character') setTab('character');
		// Aus den Büchern am Kartentisch: `?tab=notes|bestiary`
		else if (query.get('tab') === 'notes' || query.get('tab') === 'bestiary') setTab(query.get('tab') as 'notes' | 'bestiary');
		// Aus dem Dokumentenfenster am Kartentisch: `?tab=log` (Chronik)
		else if (query.get('tab') === 'log') setTab('log');
	}, []);

	// Rezepte kommen nach den Rechten des Users gefiltert (DM: alles). Ohne Grimoire keine Abfrage.
	const grimoireQuery = useCampaignGrimoire(campaignId, !!campaign?.grimoireId);
	const grimoire = campaign?.grimoireId ? grimoireQuery.data ?? null : null;

	// Tour der Kampagnenseite (DM-Schritte nur für den DM dieser Kampagne)
	useTourPage('campaign', { ready: !!campaign && !!user, isDm: !!campaign && !!user && isCampaignDm(campaign, user.username) });

	if (loading || !campaign || !user) {
		return (
			<div className="min-h-screen flex flex-col">
				<CampaignRoom campaignId={campaignId} />
				<Header tavern />
				<main className="cr-main flex-grow space-y-4">
					<Skeleton className="h-36 w-full" />
					<Skeleton className="h-12 w-full" />
					<Skeleton className="h-96 w-full" />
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
		recipes: { icon: <BookHeart className="shrink-0" />, label: t('Grimoires') },
		character: { icon: <UserRound className="shrink-0" />, label: t('Character') },
		world: { icon: <MapIcon className="shrink-0" />, label: t('Quests & Maps') },
		bestiary: { icon: <Swords className="shrink-0" />, label: t('Bestiary') },
		notes: { icon: <BookMarked className="shrink-0" />, label: t('Books & Notes') },
		log: { icon: <BookOpenText className="shrink-0" />, label: t('Chronicle') },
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
			<LiveProvider campaignId={campaign.id} enabled={!!campaign.grimoireId}>
			<SoundProvider campaignId={campaign.id} enabled={!!campaign.grimoireId}>
			<DiceOverlayProvider campaignId={campaign.id}>
			<DiceLogLayout campaignId={campaign.id} enabled={!!campaign.grimoireId}>
			<div className="min-h-screen flex flex-col">
				<CampaignRoom campaignId={campaign.id} design={designOf(campaign, user.username)} />
				<Header campaign={campaign} tavern />
				<LivePresenceReport part="page" where={activeTab ? { tab: activeTab, ...(activeTab === 'world' ? { section: worldView } : {}) } : null} />
				<main className="cr-main flex-grow">
						<section className="cr-pan"><div className="cr-in cr-camp">
							{campaign.image && (
								<div className="cr-pic"><Image src={campaign.image} alt={campaign.name} fill sizes="(max-width: 700px) 100vw, 320px" className="object-cover" priority /></div>
							)}
							<div className="cr-about">
								<h1 data-tour="campaign-title">{campaign.name}</h1>
								{grimoire && <span className="cr-soft">{t('From the {{grimoireName}} grimoire', { grimoireName: grimoire.name })}</span>}
								{campaign.description && <p>{campaign.description}</p>}
							</div>
							<div className="cr-side">
								<div data-tour="campaign-tracker">
									<CampaignTracker campaign={campaign} setCampaign={updated => queryClient.setQueryData(queryKeys.campaign(campaign.id), updated)} />
								</div>
								<div className="cr-row empty:hidden">
									{!!campaign.grimoireId && <DesignPicker campaign={campaign} username={user.username} />}
									{isCreator && (
										<Button className="cr-btn" onClick={() => setEditDialogOpen(true)} data-tour="campaign-settings"><Pencil className="h-4 w-4" />{t('Edit Campaign')}</Button>
									)}
								</div>
							</div>
						</div></section>

						<RefProvider campaign={campaign} grimoire={grimoire}>
						{!activeTab ? (
							<div className="cr-plain mt-4 text-center" data-testid="no-tabs">
								{t('The DM has not shared any sections with you yet.')}
							</div>
						) : (
						<Tabs value={activeTab} onValueChange={v => { setTab(v as CampaignTab); clearFocus(); }} className="w-full">
							<TabsList className="cr-tabs">
								{shownTabs.map(key => {
									const hint = hiddenHint(key);
									return (
										<TabsTrigger key={key} value={key} className="cr-tab" data-tour={`tab-${key}`} data-testid={`tab-${key}`}>
											{tabMeta[key].icon}
											<span className="truncate">{tabMeta[key].label}</span>
											{hint && (
												<span title={hint} aria-label={hint} data-testid="tab-hidden-indicator" className="shrink-0">
													<EyeOff className="h-3.5 w-3.5" />
												</span>
											)}
										</TabsTrigger>
									);
								})}
							</TabsList>

							<TabsContent value="recipes" className="cr-glass mt-0">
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
									<div className="cr-plain flex flex-col items-center justify-center text-center py-16">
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
								<TabsContent value="character" className="mt-0">
									<CharacterHub campaign={campaign} grimoire={grimoire} sections={sections} />
								</TabsContent>
							)}

							<TabsContent value="world" className="cr-glass mt-0">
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

							<TabsContent value="bestiary" className="cr-glass mt-0">
								<Bestiary campaign={campaign} />
							</TabsContent>

							<TabsContent value="notes" className="cr-glass mt-0">
								<NotesSection campaign={campaign} />
							</TabsContent>

							<TabsContent value="log" className="cr-glass mt-0">
								<ChronicleTab campaign={campaign} isDm={isCreator} sections={sections} />
							</TabsContent>
						</Tabs>
						)}
						</RefProvider>
				</main>
			</div>
			</DiceLogLayout>
			{campaign.grimoireId && <DiceButton campaignId={campaign.id} username={user.username} isDm={isCreator} />}
			<SoundControl floating />
			<CampaignCombatNotice campaignId={campaign.id} onOpen={openMap}
				enabled={!!campaign.grimoireId && sections.includes('maps') && !(activeTab === 'world' && (worldView === 'maps' || !sections.includes('quests')))} />
			</DiceOverlayProvider>
			</SoundProvider>
			</LiveProvider>
		</>
	);
}