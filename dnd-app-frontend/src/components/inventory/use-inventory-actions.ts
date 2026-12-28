'use client';

import { useCallback } from 'react';
import { SPECIAL_ITEM_IDS } from '@tavern/shared';
import type { InventoryItem } from '@/lib/types';
import {
    addItemToInventory, addItemToInventoryToPlayer, changeAmountInventoryItem, craftItem, deleteInventoryItem, moveItem, moveItemToAmmo, renameBag,
    splitInventoryItem, updateBackPack, updateItemInInventory, type InventoryTarget,
} from '@/lib/data-service';
import { queryKeys, useInvalidate } from '@/lib/queries';
import { errorText } from '@/lib/api-error';
import { useToast } from '@/hooks/use-toast';
import { useI18n } from '@/context/i18n-context';
import type { OtherInventory } from './inventory-utils';

interface Options {
    campaignId: string;
    username: string;
    otherInventories: OtherInventory[];
    /** Anzeigename eines Spielers (Charaktername). */
    nameOf?: (username: string) => string | undefined;
}

/**
 * Alle schreibenden Inventar-Aktionen. Jede Aktion zeigt einen Toast (Erfolg bzw. Meldung des Backends)
 * und lädt danach alle Inventare der Kampagne neu. Rückgabe: true bei Erfolg.
 */
export function useInventoryActions({ campaignId, username, otherInventories, nameOf }: Options) {
    const { t } = useI18n();
    const { toast } = useToast();
    const invalidate = useInvalidate();
    const refresh = useCallback(() => invalidate(queryKeys.inventory(campaignId)), [invalidate, campaignId]);

    /** Ziel-Container aus dem Namen im Grid: eigenes Hauptinventar, Spielerinventar (DM-Ansicht) oder Gruppeninventar. */
    const targetFor = (inventoryName: string | null | undefined): InventoryTarget => {
        if (!inventoryName || inventoryName === 'default') return { kind: 'player', username };
        if (otherInventories.some(inv => inv.type === 'player' && inv.name === inventoryName)) return { kind: 'player', username: inventoryName };
        return { kind: 'group', name: inventoryName };
    };

    /** Aktion ausführen, Toast zeigen, Inventare neu laden. */
    const run = async (action: () => Promise<unknown>, success: { title: string; description?: string }, errorTitle = t('Error')) => {
        try {
            await action();
            toast(success);
            return true;
        } catch (error) {
            toast({ title: errorTitle, description: errorText(error), variant: 'destructive' });
            return false;
        } finally {
            await refresh();
        }
    };

    return {
        refresh,
        /** Neues Item im eigenen Inventar bzw. im Gruppeninventar `item.inventoryName`. */
        addItem: (item: InventoryItem) =>
            run(() => addItemToInventory(campaignId, item), { title: t('Item Added') }),

        /** DM: Item direkt ins Hauptinventar eines Spielers. */
        addItemForPlayer: (item: InventoryItem, targetPlayer: string) =>
            run(() => addItemToInventoryToPlayer(campaignId, item, targetPlayer), { title: t('Item Added') }),

        /** `bagId`: Beutel im Hauptinventar; `newSlot` < 0 = erster freier Platz (wählt das Backend). */
        moveItem: async (item: InventoryItem, newSlot: number, inventoryName: string, bagId?: string) => {
            if (item.slotNumber == newSlot && (!bagId || item.bagId === bagId)) return false;
            return run(() => moveItem(campaignId, item.id, targetFor(inventoryName), newSlot < 0 ? null : newSlot, bagId), { title: t('Item moved') }, t('Error while moving'));
        },

        /** Eigener Name eines Beutels (`null` = Name aus den Einstellungen). */
        renameBag: (bagId: string, name: string | null, owner = username) =>
            run(() => renameBag(campaignId, owner, bagId, name), { title: t('Bag renamed') }),

        /** Auf einen Munitionsplatz von `owner` (Standard: eigener) legen; ohne `slot` sucht das Backend den Platz. */
        moveToAmmo: (item: InventoryItem, areaName: string, slot?: number, owner?: string) =>
            run(() => moveItemToAmmo(campaignId, item.id, { slot, username: owner && owner !== username ? owner : undefined }),
                { title: t('{{item}} sent to {{target}}', { item: item.name, target: areaName }) }, t('Error while moving')),

        sendToPlayer: (item: InventoryItem, targetPlayer: string) =>
            run(() => moveItem(campaignId, item.id, { kind: 'player', username: targetPlayer }),
                { title: t('{{item}} sent to {{target}}', { item: item.name, target: nameOf?.(targetPlayer) ?? targetPlayer }) }, t('Error while moving')),

        sendToInventory: (item: InventoryItem, targetInventory: string | null) =>
            run(() => moveItem(campaignId, item.id, targetFor(targetInventory)),
                { title: t('{{item}} sent to {{target}}', { item: item.name, target: nameOf?.(targetInventory ?? '') ?? targetInventory ?? '' }) }, t('Error while moving')),

        /** Der neue Stapel bleibt im selben Container wie das Quell-Item. */
        splitItem: (item: InventoryItem, amount: number) =>
            run(() => splitInventoryItem(campaignId, item.id, amount),
                { title: t('Stack split'), description: t('{{amount}}x {{item}} moved to a new stack.', { amount, item: item.name }) },
                t('Error while splitting')),

        editItem: (item: InventoryItem) =>
            run(() => updateItemInInventory(campaignId, item), { title: t('Item Edited') }),

        changeAmount: (item: InventoryItem, quantity: number) =>
            run(() => changeAmountInventoryItem(campaignId, item.id, quantity),
                { title: t('Quantity changed'), description: t('{{item}}: new quantity {{amount}}.', { item: item.name, amount: quantity }) },
                t('Error while changing the quantity')),

        selectBackpack: (backpack: InventoryItem, owner = username) =>
            run(() => updateBackPack(campaignId, backpack.id, owner),
                { title: t('Backpack updated'), description: backpack.id === SPECIAL_ITEM_IDS.StandardBag ? t('No backpack') : t('{{item}} is now equipped.', { item: backpack.name }) },
                t('Error while updating the backpack')),

        craft: (recipeId: string, quantity = 1, name = '', sources?: Record<string, string>) =>
            run(() => craftItem(campaignId, recipeId, quantity, sources),
                { title: t('Item Crafted'), description: t('+{{amount}} {{item}} in your inventory.', { amount: quantity, item: name }) }),

        /** Nur der API-Aufruf; Bestätigung und Toast übernimmt der Confirm-Dialog. */
        deleteItem: (item: InventoryItem) => deleteInventoryItem(campaignId, item.id),
    };
}
