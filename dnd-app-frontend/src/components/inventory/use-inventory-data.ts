'use client';

import { useEffect, useMemo } from 'react';
import { SPECIAL_ITEM_IDS, ammoSlotsFor, labelText, playerBaseSize } from '@tavern/shared';
import type { Campaign, InventoryItem, User } from '@/lib/types';
import { useCampaignTemplate, useGroupInventories, useMoney, useOwnInventory, usePlayerCapacity, usePlayerInventories } from '@/lib/queries';
import { useToast } from '@/hooks/use-toast';
import { useI18n } from '@/context/i18n-context';
import foodImage from '@/images/food.jpg';
import {
    FREE_ITEM_SPACES, KEYRING_ITEM_ID, backpackSlots, categorize, countUsedSlots, isOnAmmoSlot, parseCoins, spreadDuplicateSlots, totalFood,
    type AmmoSlots, type OtherInventory,
} from './inventory-utils';

interface Options {
    campaign: Campaign;
    username: string;
    /** Eigenes Hauptinventar anzeigen (Spieler). Der DM hat keins. */
    hasOwnInventory: boolean;
    /** DM-Ansicht: Spieler, deren Hauptinventar angezeigt wird. */
    playerInventoryAccess: User[] | null;
}

/** Gewichtsmodus: temporär markierte Items (über dem Tragegewicht) als „zu schwer“ am Platz anzeigen. */
function markOverweight(items: InventoryItem[], weightMode: boolean): InventoryItem[] {
    if (!weightMode) return items;
    return items.map(item => (item.isTemporary ? { ...item, isTemporary: false, isOverweight: true } as InventoryItem : item));
}

const foodImageSrc: string | null = (foodImage as any)?.src ?? (foodImage as any) ?? null;

/** Virtuelles Item „Kein Rucksack“ für die Rucksack-Auswahl. */
const noBackpackItem = (isCurrent: boolean): InventoryItem => ({
    id: SPECIAL_ITEM_IDS.StandardBag, name: 'No Backpack', isBackpack: true, isCurrentBackpack: isCurrent, image: null,
    metadata: '{"slots":0}', recipeId: null, description: '', quantity: '0', value: '0', isCustom: true,
    inventoryName: 'default', slotNumber: Number(SPECIAL_ITEM_IDS.StandardBag), isLocked: true, isTemporary: true, isFood: false,
});

/** Rucksäcke eines Inventars samt „Kein Rucksack“. */
const backpackChoices = (items: InventoryItem[]) => [...items.filter(i => i.isBackpack || i.isCurrentBackpack), noBackpackItem(!items.some(i => i.isCurrentBackpack))];

/** Virtueller Sammel-Block für mehrere Essens-Items (zeigt den Nahrungsvorrat). */
const foodSummaryItem = (name: string, food: number, slotNumber: number | null): InventoryItem => ({
    id: SPECIAL_ITEM_IDS.Food, name, isBackpack: false, isCurrentBackpack: false, image: foodImageSrc,
    metadata: JSON.stringify({ isFood: false, food: String(food) }), recipeId: null, description: '',
    quantity: '1', value: '0', isCustom: true, inventoryName: 'default', slotNumber, isLocked: true, isTemporary: false, isFood: false,
});

/** Virtueller Sammel-Block „Schlüsselbund“ für mehrere Schlüssel. */
const keyRingItem = (name: string, count: number, slotNumber: number | null): InventoryItem => ({
    id: KEYRING_ITEM_ID, name, isBackpack: false, isCurrentBackpack: false, image: null,
    metadata: '{}', recipeId: null, description: '',
    quantity: String(count), value: '0', isCustom: true, inventoryName: 'default', slotNumber, isLocked: true, isTemporary: false, isFood: false,
});

/**
 * Lädt alle Inventare des Inventar-Tabs über TanStack Query und bereitet sie für die Anzeige auf.
 * Neu laden nach Änderungen: `invalidate(queryKeys.inventory(campaignId))`.
 */
export function useInventoryData({ campaign, username, hasOwnInventory, playerInventoryAccess }: Options) {
    const { t, language } = useI18n();
    const { toast } = useToast();
    const settings = campaign.inventorySettings;
    // Munition: Name und Standard-Plätze aus der Spielvorlage, Kategorien/Abweichungen aus den Einstellungen
    const template = useCampaignTemplate(campaign.id, !!campaign.grimoireId);
    const ammoDefault = Math.max(0, Number(template.data?.template.ammo?.defaultSlots ?? 0));
    const ammoLabel = labelText(template.data?.template.ammo?.label, language);

    const own = useOwnInventory(campaign.id, hasOwnInventory);
    const money = useMoney(campaign.id, hasOwnInventory);
    const ownCapacity = usePlayerCapacity(campaign.id, username, hasOwnInventory);

    const groupDefs = settings?.additionalInventories ?? [];
    const groups = useGroupInventories(campaign.id, groupDefs.map(g => g.name));

    const playerNames = useMemo(
        () => (playerInventoryAccess ?? []).map(u => u.username).filter(name => hasOwnInventory || name !== username),
        [playerInventoryAccess, hasOwnInventory, username],
    );
    const players = usePlayerInventories(campaign.id, playerNames);

    // Ladefehler einmal melden
    const ownFailed = own.isError;
    const othersFailed = groups.some(q => q.isError) || players.some(q => q.isError);
    useEffect(() => {
        if (ownFailed) toast({ title: t('Error'), description: t('Error while searching the bag'), variant: 'destructive' });
    }, [ownFailed]);
    useEffect(() => {
        if (othersFailed) toast({ title: t('Error'), description: t('Error when scanning other bags'), variant: 'destructive' });
    }, [othersFailed]);

    // Gewichtsmodus: Der Server meldet überladene Items als temporär. Sie bleiben an ihrem Platz und bedienbar
    // (`isOverweight` = Markierung im Raster), statt im Bereich „temporär“ zu landen.
    const ownWeightMode = ownCapacity.data?.mode === 'weight';
    const ownItems = useMemo(() => markOverweight(own.data ?? [], ownWeightMode), [own.data, ownWeightMode]);
    const foodLevel = useMemo(() => totalFood(ownItems), [ownItems]);
    const playerInventory = ownItems;

    const categorized = useMemo(() => categorize(ownItems), [ownItems]);

    /** Einträge im Haupt-Grid: normale Items, einzelnes Essen/einzelner Schlüssel oder deren Sammel-Block. */
    const gridItems = useMemo(() => {
        const { normal, food, keys, foodBagged, keysBagged } = categorized;
        const foodEntry = foodBagged ? [foodSummaryItem(t('Food'), foodLevel, food[0].slotNumber)] : food;
        const keyEntry = keysBagged ? [keyRingItem(t('Key ring'), keys.length, keys[0].slotNumber)] : keys;
        return [...normal, ...foodEntry, ...keyEntry];
    }, [categorized, foodLevel, t]);

    /** Eigene Munitionsplätze (0 = ausgeblendet). Standard und Name kommen aus der Spielvorlage. */
    const ammo = useMemo<AmmoSlots>(
        () => ({ slots: ammoSlotsFor(settings?.ammo, username, ammoDefault), items: ownItems.filter(isOnAmmoSlot) }),
        [settings?.ammo, username, ownItems, ammoDefault],
    );
    const backpacks = useMemo(() => {
        return backpackChoices(ownItems);
    }, [ownItems]);
    const currentBackpack = backpacks.find(b => b.isCurrentBackpack) ?? null;

    // Kapazität vom Backend (eine Berechnung für alle); bis dahin dieselbe Regel lokal.
    const capacity = useMemo(() => {
        if (ownCapacity.data) return ownCapacity.data.capacity ?? FREE_ITEM_SPACES;
        if (settings?.type === 'free') return FREE_ITEM_SPACES;
        return (settings?.type === 'limited' ? playerBaseSize(settings, username) : 0) + backpackSlots(currentBackpack);
    }, [ownCapacity.data, settings, currentBackpack, username]);

    const otherInventories = useMemo<OtherInventory[]>(() => {
        const groupInventories = groupDefs.map((def, index) => ({
            name: def.name,
            size: def.size,
            items: groups[index]?.data ?? [],
            type: 'group' as const,
        }));
        const playerInventories = players.flatMap(query => {
            if (!query.data) return [];
            const weightMode = query.data.capacity?.mode === 'weight';
            const items = spreadDuplicateSlots(markOverweight(query.data.items, weightMode).filter(i => !isOnAmmoSlot(i)));
            const ammo = { slots: ammoSlotsFor(settings?.ammo, query.data.username, ammoDefault), items: query.data.items.filter(isOnAmmoSlot) };
            const maxSlot = items.reduce((max, i) => Math.max(max, Number(i.slotNumber)), 0);
            const limit = query.data.capacity?.capacity;
            // Begrenzt: echte Kapazität (temporäre Items dahinter bleiben sichtbar); "free": belegte Slots plus etwas Platz.
            const size = limit != null ? Math.max(limit, maxSlot + 1) : maxSlot + 3;
            return [{ name: query.data.username, size, items, type: 'player' as const, ammo, weight: query.data.capacity?.weight, backpacks: backpackChoices(query.data.items) }];
        });
        return [...groupInventories, ...playerInventories];
    }, [groupDefs, groups, players, settings?.ammo, ammoDefault]);

    return {
        playerInventory,
        categorized,
        gridItems,
        usedSlots: countUsedSlots(gridItems),
        foodLevel,
        backpacks,
        currentBackpack,
        capacity,
        ammo,
        ammoName: ammoLabel || settings?.ammo?.name || t('Quiver'),
        otherInventories,
        coins: money.data ? parseCoins(money.data.value) : null,
        /** Gewichtsmodus (Spielvorlage): getragenes Gewicht, Limit, Einheit; sonst null. */
        weight: ownCapacity.data?.weight ?? null,
    };
}
