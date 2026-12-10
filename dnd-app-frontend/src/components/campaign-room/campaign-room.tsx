'use client';

import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { ChevronDown } from 'lucide-react';
import { CAMPAIGN_DESIGNS, campaignDesign, type CampaignDesign } from '@tavern/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { ROOM_STORAGE_PREFIX } from '@/lib/config';
import { setCampaignDesign } from '@/lib/data-service';
import { logger } from '@/lib/logger';
import { queryKeys } from '@/lib/queries';
import type { Campaign } from '@/lib/types';
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTavernMode, useTavernTheme } from '@/components/tavern/tavern-theme';

const log = logger.scope('campaign-room');

/** Name (i18n-Schlüssel) und Beschreibung je Design. */
const DESIGN_TEXT: Record<CampaignDesign, readonly [TranslationKey, TranslationKey]> = {
    tavern: ['Tavern', 'Barrels, books and tankards'],
    barbar: ['Barbarian', 'Fire bowl, axes and skulls'],
    ranger: ['Ranger', 'Ferns, ivy and bow'],
    cleric: ['Cleric', 'Stained glass, lilies and candles'],
    bard: ['Bard', 'Lute banner, books and candles'],
    druid: ['Druid', 'Oak banner, ferns and herbs'],
    warlock: ['Warlock', 'Pentacle, candles and old tomes'],
    fighter: ['Fighter', 'Shield, spears and crossed swords'],
    wizard: ['Wizard', 'Spellbook, maps and potions'],
    monk: ['Monk', 'Lotus, lilies and quiet greenery'],
    paladin: ['Paladin', 'Stained glass, shield and candles'],
    rogue: ['Rogue', 'Hooded banner, maps and barrels'],
    sorcerer: ['Sorcerer', 'Flame banner, candles and books'],
};

/** Teile aus public/campaign: Vorschau in der Auswahl (`por`), Flagge unter dem Charakterbild (`flag`), Wasserzeichen (`wm1`, `wm2`). */
export const designImage = (design: CampaignDesign, part: 'por' | 'flag' | 'wm1' | 'wm2') => `/campaign/${design}-${part}.webp`;

/** Design, das ein Mitglied in dieser Kampagne gewählt hat. */
export const designOf = (campaign: Campaign, username?: string): CampaignDesign =>
    campaignDesign(campaign.invitedUsernames.find(u => u.username === username)?.design);

/**
 * Kampagnenseite im gewählten Design: `data-room` + hell/dunkel auf <html> und die Kulisse dahinter.
 * `design` fehlt, solange die Kampagne lädt: dann gilt das zuletzt gezeigte (das Skript im Layout setzt es vorab).
 */
export function CampaignRoom({ campaignId, design }: { campaignId: string; design?: CampaignDesign }) {
    useTavernTheme({ paper: true });
    const mode = useTavernMode();
    const [shown, setShown] = useState<CampaignDesign | null>(null);
    useLayoutEffect(() => {
        const key = ROOM_STORAGE_PREFIX + campaignId;
        let next = design;
        try {
            if (next) localStorage.setItem(key, next);
            else next = campaignDesign(localStorage.getItem(key));
        } catch { next ??= 'tavern'; }
        document.documentElement.dataset.room = next;
        setShown(next);
    }, [campaignId, design]);

    const [art, setArt] = useState<{ key: string; html: string } | null>(null);
    const key = shown && `${shown}-${mode}`;
    useEffect(() => {
        if (!key) return;
        let active = true;
        // Nur Schmuck: ohne Kulisse bleibt die Bretterwand
        fetch(`/campaign/scene-${key}.html`)
            .then(res => (res.ok ? res.text() : Promise.reject(new Error(String(res.status)))))
            .then(html => { if (active) setArt({ key, html }); })
            .catch(error => { if (active) log.debug('scene not loaded', { key, error: String(error) }); });
        return () => { active = false; };
    }, [key]);

    return (
        <div className="cr-scene" aria-hidden="true" data-testid="campaign-scene">
            {art && art.key === key && <div key={art.key} className="cr-art" dangerouslySetInnerHTML={{ __html: art.html }} />}
        </div>
    );
}

/** Design-Auswahl: gilt für den angemeldeten User in dieser Kampagne. */
export function DesignPicker({ campaign, username }: { campaign: Campaign; username: string }) {
    const { t } = useI18n();
    const queryClient = useQueryClient();
    const design = designOf(campaign, username);
    const apply = (next: CampaignDesign) => queryClient.setQueryData<Campaign>(queryKeys.campaign(campaign.id), current => current && ({
        ...current, invitedUsernames: current.invitedUsernames.map(u => (u.username === username ? { ...u, design: next } : u)),
    }));
    const choose = async (next: CampaignDesign) => {
        if (next === design) return;
        apply(next);
        try {
            await setCampaignDesign(campaign.id, next);
        } catch (error) {
            apply(design);
            toast({ title: t('Could not save'), description: errorText(error), variant: 'destructive' });
        }
    };
    return (
        <div className="cr-pick">
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <button type="button" className="cr-btn" style={{ fontWeight: 400 }} data-testid="design-picker" data-tour="campaign-design">
                        <img className="cr-thumb" src={designImage(design, 'por')} alt="" />
                        <span>{t('Design')}: <b>{t(DESIGN_TEXT[design][0])}</b></span>
                        <ChevronDown className="h-5 w-5" />
                    </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="cr-menu">
                    <DropdownMenuRadioGroup value={design} onValueChange={value => void choose(value as CampaignDesign)}>
                        {CAMPAIGN_DESIGNS.map(key => (
                            <DropdownMenuRadioItem key={key} value={key} className="gap-3" data-testid={`design-${key}`}>
                                <img className="cr-thumb" src={designImage(key, 'por')} alt="" />
                                <span className="text-base leading-tight"><b className="block">{t(DESIGN_TEXT[key][0])}</b><span className="text-sm">{t(DESIGN_TEXT[key][1])}</span></span>
                            </DropdownMenuRadioItem>
                        ))}
                    </DropdownMenuRadioGroup>
                    <DropdownMenuLabel className="text-sm font-normal">{t('Applies to you in this campaign.')}</DropdownMenuLabel>
                </DropdownMenuContent>
            </DropdownMenu>
        </div>
    );
}
