'use client';

import { useLivePresence } from '@/lib/live/live-context';
import { useEffect, useState } from 'react';
import { Backpack, BookOpen, Hammer, Package, ScrollText, UserIcon, UserX } from 'lucide-react';
import { campaignDmUsername, isCampaignDm, type TabSection } from '@tavern/shared';
import type { Campaign, Grimoire } from '@/lib/types';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { thumbnailUrl } from '@/lib/image-url';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import PlayerDashboard from '@/components/inventory/player-dashboard';
import { FormerInventory } from '@/components/inventory/former-inventory';
import { useCampaignTemplate, useFormerPlayers, useSpells } from '@/lib/queries';
import { SpellBrowser } from './spell-library';
import { CharacterTab } from './character-tab';

/** Auswahl „Gruppeninventare“ in der DM-Spielerauswahl. */
const GROUPS = '__groups__';
type Section = 'sheet' | 'inventory' | 'crafting' | 'spells';
const SECTIONS: Section[] = ['sheet', 'inventory', 'crafting', 'spells'];

interface Stored { section?: Section; subject?: string }
const storageKey = (campaignId: string) => `tavern-character-hub:${campaignId}`;
function readStored(campaignId: string): Stored {
    try { return JSON.parse(localStorage.getItem(storageKey(campaignId)) ?? '{}') as Stored; } catch { return {}; }
}
function writeStored(campaignId: string, value: Stored) {
    try { localStorage.setItem(storageKey(campaignId), JSON.stringify(value)); } catch { /* nur Komfort */ }
}

/**
 * Reiter „Charakter“ der Kampagnenseite mit den Unterreitern Bogen · Inventar · Werkbank.
 * Spieler sehen ihren eigenen Charakter (Inventar inkl. Gruppeninventare). Der DM wählt oben einen Spieler oder
 * „Gruppeninventare“ (bei entfernten Spielern mit Inhalt nur das Inventar); die Auswahl gilt für alle Unterreiter. Unterreiter und Auswahl werden je Kampagne gemerkt.
 * Der DM hat zusätzlich „Zauber“: alle Zauber der Vorlage und eigene, nur zum Nachschlagen.
 * Spieler wählen hier ihr Design; der DM sieht auch die Bögen der Spieler in seinem eigenen.
 * `sections`: Bereiche, die der DM für diesen Spieler freigibt (DM: alle).
 */
export function CharacterHub({ campaign, grimoire, sections }: { campaign: Campaign; grimoire: Grimoire | null; sections: readonly TabSection[] }) {
    const { user } = useAuth();
    const { t } = useI18n();
    const isDm = !!user && isCampaignDm(campaign, user.username);
    const players = campaign.invitedUsernames.filter(u => u.username !== campaignDmUsername(campaign));
    const hasGroups = (campaign.inventorySettings?.additionalInventories?.length ?? 0) > 0;

    const [section, setSection] = useState<Section>('sheet');
    const [subject, setSubject] = useState<string | undefined>(undefined);
    // Gemerkte Auswahl erst im Browser lesen (kein localStorage beim Rendern)
    useEffect(() => {
        const stored = readStored(campaign.id);
        if (stored.section && SECTIONS.includes(stored.section)) setSection(stored.section);
        if (stored.subject) setSubject(stored.subject);
    }, [campaign.id]);

    const formerQuery = useFormerPlayers(campaign.id, isDm);
    const formerPlayers = formerQuery.data ?? [];
    const subjects = [...players.map(p => p.username), ...(hasGroups ? [GROUPS] : []), ...formerPlayers.map(p => p.username)];
    const current = isDm ? (subject && subjects.includes(subject) ? subject : subjects[0]) : user?.username;
    const isGroups = current === GROUPS;
    const former = isDm ? formerPlayers.find(p => p.username === current) : undefined;
    const templateQuery = useCampaignTemplate(campaign.id, isDm);
    const hasSpells = isDm && !!templateQuery.data?.template.spells;
    const available: Section[] = isDm
        ? [...(isGroups || former ? ['inventory' as const] : ['sheet' as const, 'inventory' as const]), ...(hasSpells ? ['spells' as const] : [])]
        : SECTIONS.filter(s => s !== 'spells' && sections.includes(s));
    const active = available.includes(section) ? section : available[0];
    useLivePresence('section', active ? { section: active } : null);

    const choose = (next: { section?: Section; subject?: string }) => {
        if (next.section) setSection(next.section);
        if (next.subject) setSubject(next.subject);
        writeStored(campaign.id, { section: next.section ?? section, subject: next.subject ?? subject });
    };

    const player = players.find(p => p.username === current);

    if (isDm && subjects.length === 0) {
        return <div className="cr-plain text-center">{t('No players in this campaign yet.')}</div>;
    }

    const loadingInventory = <div className="grid gap-4 md:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>;

    return (
        <Tabs value={active} onValueChange={value => choose({ section: value as Section })} className="w-full" data-testid="character-hub">
            <div className="cr-subr">
                {isDm && (
                    <Select value={current} onValueChange={value => choose({ subject: value })}>
                        <SelectTrigger className="cr-btn cr-who" aria-label={t('Player or group')} data-testid="character-subject" data-tour="character-subject">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            {players.map(p => (
                                <SelectItem key={p.username} value={p.username}>
                                    <span className="flex items-center gap-2">
                                        <Avatar className="w-5 h-5">
                                            <AvatarImage src={thumbnailUrl(p.characterImage || p.avatar) || undefined} alt={p.characterName || p.username} />
                                            <AvatarFallback><UserIcon className="w-3 h-3" /></AvatarFallback>
                                        </Avatar>
                                        {p.characterName || p.username}
                                    </span>
                                </SelectItem>
                            ))}
                            {hasGroups && (
                                <SelectItem value={GROUPS}>
                                    <span className="flex items-center gap-2"><Package className="w-4 h-4" />{t('Group inventories')}</span>
                                </SelectItem>
                            )}
                            {formerPlayers.length > 0 && (
                                <SelectGroup>
                                    <SelectLabel>{t('Former players')}</SelectLabel>
                                    {formerPlayers.map(p => (
                                        <SelectItem key={p.username} value={p.username}>
                                            <span className="flex items-center gap-2"><UserX className="w-4 h-4" />{p.characterName || p.username}</span>
                                        </SelectItem>
                                    ))}
                                </SelectGroup>
                            )}
                        </SelectContent>
                    </Select>
                )}
                <TabsList className="cr-subs" data-tour="character-sections">
                    {available.includes('sheet') && (
                        <TabsTrigger className="cr-tab" value="sheet" data-testid="subtab-sheet"><ScrollText className="w-4 h-4 mr-2" />{t('Sheet')}</TabsTrigger>
                    )}
                    {available.includes('inventory') && (
                        <TabsTrigger className="cr-tab" value="inventory" data-testid="subtab-inventory" data-tour="inventory-subtab"><Backpack className="w-4 h-4 mr-2" />{t('Inventory')}</TabsTrigger>
                    )}
                    {available.includes('crafting') && (
                        <TabsTrigger className="cr-tab" value="crafting" data-testid="subtab-crafting" data-tour="crafting-tab"><Hammer className="w-4 h-4 mr-2" />{t('Workbench')}</TabsTrigger>
                    )}
                    {available.includes('spells') && (
                        <TabsTrigger className="cr-tab" value="spells" data-testid="subtab-spells"><BookOpen className="w-4 h-4 mr-2" />{t('Spells')}</TabsTrigger>
                    )}
                </TabsList>
            </div>

            {available.includes('sheet') && (
                <TabsContent value="sheet">
                    <CharacterTab campaign={campaign} username={isDm ? current : undefined} />
                </TabsContent>
            )}

            <TabsContent value="inventory" className="cr-glass">
                {former ? (
                    <FormerInventory
                        key={former.username}
                        campaignId={campaign.id}
                        former={former}
                        players={players}
                        groupNames={(campaign.inventorySettings?.additionalInventories ?? []).map(g => g.name)}
                    />
                ) : !grimoire ? loadingInventory : isDm ? (
                    <PlayerDashboard
                        key={current}
                        grimoire={grimoire}
                        campaign={campaign}
                        hasOwnInventory={false}
                        playerInventoryAccess={player ? [player] : []}
                        showGroups={isGroups}
                    />
                ) : (
                    <PlayerDashboard grimoire={grimoire} campaign={campaign} />
                )}
            </TabsContent>

            {available.includes('crafting') && (
                <TabsContent value="crafting" className="cr-glass">
                    {grimoire ? <PlayerDashboard grimoire={grimoire} campaign={campaign} view="crafting" /> : loadingInventory}
                </TabsContent>
            )}
            {available.includes('spells') && templateQuery.data && (
                <TabsContent value="spells" className="cr-glass">
                    <CampaignSpells campaignId={campaign.id} template={templateQuery.data.template} />
                </TabsContent>
            )}
        </Tabs>
    );
}

/** DM: alle Zauber der Kampagne (Vorlage + eigene) zum Nachschlagen. Bearbeiten nur über „Zauber“ am Bogen. */
function CampaignSpells({ campaignId, template }: { campaignId: string; template: NonNullable<ReturnType<typeof useCampaignTemplate>['data']>['template'] }) {
    const spells = useSpells(campaignId);
    if (!spells.data) return <Skeleton className="h-64" />;
    return (
        <div className="cr-pan"><div className="cr-in flex h-[75vh] flex-col" data-testid="campaign-spells">
            <SpellBrowser template={template} spells={spells.data} />
        </div></div>
    );
}
