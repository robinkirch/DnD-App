'use client';

import { useCallback, useMemo, type ReactNode } from 'react';
import { computeSheet, type InventoryItem } from '@tavern/shared';
import { Shield } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { equipItem, rollDice } from '@/lib/data-service';
import { useDiceOverlay } from '@/components/dice/dice-overlay';
import { audienceFlags } from '@/components/dice/roll-audience';
import { queryKeys, useCampaignTemplate, useCharacters, useInvalidate, useItemData, useOwnInventory, usePlayerInventories } from '@/lib/queries';
import { EquipmentSlots } from '@/components/character/character-dialogs';

/**
 * Ausrüstung im Inventar: Plätze kommen aus der Spielvorlage der Kampagne, die Systemwerte (Platz, Modifikatoren)
 * aus dem Grimoire bzw. den Ausnahmen der Kampagne. Gleiche Darstellung wie im Charakterbogen.
 * `username` = eigener Charakter oder (DM-Ansicht) ein Spieler.
 */
/**
 * Ablegen eines Items aus dem Inventar auf einem Ausrüstungsplatz (Drag & Drop). Liegt dort schon etwas (nur dieser
 * Platz, kein zweihändig belegter), wird es vorher abgelegt; sonst meldet der Server, warum es nicht geht.
 */
export function useEquipDrop(campaignId: string) {
    const { t } = useI18n();
    const invalidate = useInvalidate();
    const template = useCampaignTemplate(campaignId);
    const characters = useCharacters(campaignId, !!template.data?.template.slots?.length);
    return useCallback(async (username: string, item: InventoryItem, slot: string) => {
        const equipped = (characters.data ?? []).find(c => c.username === username)?.equipped ?? [];
        const count = template.data?.template.slots?.find(s => s.key === slot)?.count ?? 1;
        const inSlot = equipped.filter(e => e.slot === slot && e.id !== item.id);
        try {
            if (inSlot.length >= count) await equipItem(campaignId, inSlot[inSlot.length - 1].id, null);
            await equipItem(campaignId, item.id, slot);
        } catch (error) {
            toast({ title: t('Action failed'), description: errorText(error), variant: 'destructive' });
        } finally {
            await invalidate(queryKeys.characters(campaignId), queryKeys.inventory(campaignId));
        }
    }, [campaignId, characters.data, template.data, invalidate, t]);
}

export function EquipmentPanel({ campaignId, username, backpack, droppable }: {
    campaignId: string; username: string;
    /** Rucksack-Platz, steht vor den Plätzen der Vorlage. */
    backpack?: ReactNode;
    /** Plätze nehmen Items per Drag & Drop (nur innerhalb des `InventoryGrid`, siehe `GridEquipment`). */
    droppable?: boolean;
}) {
    const { t, language } = useI18n();
    const { user } = useAuth();
    const invalidate = useInvalidate();
    const diceOverlay = useDiceOverlay();
    const template = useCampaignTemplate(campaignId);
    const hasSlots = !!template.data?.template.slots?.length;
    const isOwn = username === user?.username;
    const characters = useCharacters(campaignId, hasSlots);
    const itemData = useItemData(campaignId, hasSlots);
    const ownItems = useOwnInventory(campaignId, hasSlots && isOwn);
    const [otherItems] = usePlayerInventories(campaignId, hasSlots && !isOwn ? [username] : []);
    const items = (isOwn ? ownItems.data : otherItems?.data?.items) ?? [];
    const character = (characters.data ?? []).find(c => c.username === username);
    // nur für die Übung mit ausgerüsteten Items
    const sheet = useMemo(() => {
        if (!template.data || !character?.data) return undefined;
        try { return computeSheet(template.data.template, character.data, character.equipped ?? [], language); } catch { return undefined; }
    }, [template.data, character, language]);
    if (!template.data || (!hasSlots && !backpack)) return null;

    return (
        <div className="p-4 rounded-xl border" data-testid="equipment-panel" data-tour="equipment-panel">
            <h4 className="text-xs font-bold uppercase mb-4 flex items-center gap-2">
                <Shield size={14} /> {t('Active Equipment')}
            </h4>
            <EquipmentSlots
                droppable={droppable}
                extra={backpack}
                sheet={sheet}
                template={template.data.template}
                equipped={character?.equipped ?? []}
                items={items}
                itemData={itemData.data ?? {}}
                onEquip={async (itemId, slot) => {
                    try {
                        await equipItem(campaignId, itemId, slot);
                        await invalidate(queryKeys.characters(campaignId), queryKeys.inventory(campaignId));
                    } catch (error) {
                        toast({ title: t('Action failed'), description: errorText(error), variant: 'destructive' });
                    }
                }}
                onRoll={async source => {
                    try {
                        const result = await rollDice(campaignId, { source, username: isOwn ? undefined : username, ...audienceFlags(diceOverlay?.audience) });
                        if (diceOverlay) diceOverlay.show(result);
                        else toast({ title: `${result.label}: ${result.total}`, description: [result.outcome?.label, result.dice].filter(Boolean).join(' · ') });
                        await invalidate(queryKeys.rolls(campaignId));
                    } catch (error) {
                        toast({ title: t('Could not roll'), description: errorText(error), variant: 'destructive' });
                    }
                }}
            />
        </div>
    );
}
