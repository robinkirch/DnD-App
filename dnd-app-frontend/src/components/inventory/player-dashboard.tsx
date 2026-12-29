'use client';

import { useState } from 'react';
import { Backpack, Package, UserIcon } from 'lucide-react';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { campaignDmUsername, inventoryRuleOf, isAmmoRecipe, isCampaignDm } from '@tavern/shared';
import type { Campaign, Grimoire, InventoryItem, User } from '@/lib/types';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../ui/tabs';
import { Button } from '../ui/button';
import { InventoryGrid, type GridAmmo, type GridBags } from '../InventoryGrid';
import { AddAdminInventoryItemDialog, AddInventoryItemDialog } from '../dialogs/add-inventory-item-dialog';
import { SplitItemDialog } from '../dialogs/split-item-dialog';
import { ChangeAmountItemDialog } from '../dialogs/change-amount-dialog';
import { EditItemDialog } from '../dialogs/edit-item-dialog';
import { useInventoryData } from './use-inventory-data';
import { useInventoryActions } from './use-inventory-actions';
import { InventoryStatusBar } from './inventory-status-bar';
import { CraftingPanel } from './crafting-panel';
import { EquipmentPanel, useEquipDrop } from './equipment-panel';
import { BackpackSlot } from './backpack-slot';
import type { AmmoSlots, BagInfo } from './inventory-utils';
import { thumbnailUrl } from '@/lib/image-url';
import { useCampaignTemplate, useItemData } from '@/lib/queries';
import { useTourPage } from '../tour/tour-provider';

interface PlayerDashboardProps {
    grimoire: Grimoire;
    campaign: Campaign;
    /** Eigenes Hauptinventar anzeigen (Spieler). Der DM hat keins. */
    hasOwnInventory?: boolean;
    /** DM-Ansicht: Spieler, deren Hauptinventar angezeigt wird. */
    playerInventoryAccess?: User[] | null;
    /** Gruppeninventare als Reiter zeigen (Spieler immer; DM nur bei Auswahl „Gruppeninventare“). */
    showGroups?: boolean;
    /** `crafting` = nur die Werkbank (Unterreiter im Charakter-Reiter). */
    view?: 'inventory' | 'crafting';
}

type Preset = 'food' | 'key' | 'normal';
/** Offener Dialog samt Item bzw. Ziel-Slot. */
type DialogState =
    /** `owner`: DM-Ansicht, Hauptinventar dieses Spielers (statt Gruppeninventar `inventoryName`); `bagId`: Beutel im Hauptinventar. */
    | { kind: 'add'; inventoryName: string | null; owner?: string; slotNumber: number | null; preset: Preset; bagId?: string }
    | { kind: 'adminAdd' }
    | { kind: 'split'; item: InventoryItem }
    | { kind: 'amount'; item: InventoryItem }
    | { kind: 'edit'; item: InventoryItem }
    | null;

/** Vorbelegung des Dialogs „Item hinzufügen“ nach dem Beutel (Nahrung/Schlüssel). */
const presetOf = (bags: BagInfo[] | null | undefined, bagId?: string): Preset => {
    const accepts = bags?.find(b => b.id === bagId)?.accepts;
    return accepts === 'food' ? 'food' : accepts === 'key' ? 'key' : 'normal';
};

/**
 * Inventar (Unterreiter im Charakter-Reiter): eigenes Inventar (Spieler), Gruppeninventare, Spielerinventar (DM) bzw. die Werkbank.
 * Daten: `useInventoryData` (TanStack Query), Aktionen: `useInventoryActions`.
 */
export function PlayerDashboard({ grimoire, campaign, hasOwnInventory = true, playerInventoryAccess = null, showGroups = true, view = 'inventory' }: PlayerDashboardProps) {
    const { user } = useAuth();
    const username = user!.username;
    const backpackEnabled = campaign.inventorySettings?.backpack !== false;
    const { t } = useI18n();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const isDm = isCampaignDm(campaign, username);

    const data = useInventoryData({ campaign, username, hasOwnInventory, playerInventoryAccess });
    const actions = useInventoryActions({ campaignId: campaign.id, username, otherInventories: data.otherInventories,
        nameOf: name => campaign.invitedUsernames.find(p => p.username === name)?.characterName || undefined });
    useTourPage('inventory', { isDm, ready: view === 'inventory' });
    const equipDrop = useEquipDrop(campaign.id);

    // Gewicht je Stapel für die Tabellenansicht der Beutel (nur im Gewichtsmodus)
    const anyWeight = !!data.weightMode || data.otherInventories.some(inv => inv.weightMode);
    const weightField = inventoryRuleOf(useCampaignTemplate(campaign.id, anyWeight).data?.template).weightField;
    const itemData = useItemData(campaign.id, anyWeight && !!weightField).data;
    const weightOf = (item: InventoryItem): number | null => {
        if (!weightField || !item.recipeId) return null;
        const each = Number(itemData?.[item.recipeId]?.fields?.[weightField]);
        return Number.isFinite(each) ? Math.round(each * Math.max(0, Number(item.quantity) || 0) * 100) / 100 : null;
    };

    const [dialog, setDialog] = useState<DialogState>(null);
    const closeDialog = (open: boolean) => { if (!open) setDialog(null); };
    // Item des zuletzt geöffneten Dialogs, damit es beim Schließen nicht verschwindet
    const [lastItem, setLastItem] = useState<InventoryItem | null>(null);
    const open = (next: Exclude<DialogState, null>) => {
        if ('item' in next) setLastItem(next.item);
        setDialog(next);
    };

    const otherPlayers = campaign.invitedUsernames.filter(u => u.username !== campaignDmUsername(campaign) && u.username !== username);
    const groupInventories = data.otherInventories.filter(inv => inv.type === 'group');
    /** Als Reiter gezeigte Inventare (Ziele für „senden an“ bleiben alle Gruppeninventare). */
    const shownInventories = data.otherInventories.filter(inv => inv.type === 'player' || showGroups);
    // Gewählter Reiter; fehlt er (anderer Spieler oben gewählt, Daten noch nicht da), gilt der erste vorhandene
    const [tab, setTab] = useState<string | null>(null);
    const addTarget = dialog?.kind === 'add' ? dialog : null;

    /** Munitionsplätze für ein Raster: eigene (`owner` fehlt) oder die eines Spielers (DM-Ansicht). */
    const ammoFor = (slots: AmmoSlots | undefined, owner?: string): GridAmmo | undefined => slots && slots.slots > 0 ? {
        name: data.ammoName,
        slots: slots.slots,
        items: slots.items,
        accepts: item => isAmmoRecipe(grimoire?.recipes.find(r => r.id === item.recipeId), campaign.inventorySettings?.ammo),
        onPlace: (item, slot) => { actions.moveToAmmo(item, data.ammoName, slot, owner); },
    } : undefined;

    const handleDeleteItem = (item: InventoryItem) => {
        showConfirm(
            t('Delete Item'),
            t('Are you sure you want to throw this item away?'),
            t('Item deleted'),
            () => actions.deleteItem(item),
            null,
            t('Item {{0}} was removed', { 0: item.name }),
            actions.refresh,
        );
    };

    /** Name eines Beutels ohne eigenen Namen: nach Art bzw. den Kategorien aus dem Grimoire. */
    const bagTitle = (bag: BagInfo) => {
        if (bag.name) return bag.name;
        if (bag.accepts === 'food') return t('Food');
        if (bag.accepts === 'key') return t('Keys');
        if (bag.accepts === 'categories') {
            const names = bag.categoryIds.map(id => grimoire?.categories?.find(c => c.id === id)?.name).filter(Boolean);
            return names.length > 0 ? names.join(', ') : t('Bag');
        }
        return t('General');
    };
    /** Beutel für ein Raster (eigenes Hauptinventar oder DM-Ansicht eines Spielers). */
    const gridBags = (bags: BagInfo[] | null | undefined, weight: boolean, owner?: string): GridBags | undefined => bags ? {
        list: bags.map(info => ({ info, title: bagTitle(info) })),
        weight,
        unit: data.weight?.unit,
        onRename: (bagId, name) => { actions.renameBag(bagId, name, owner); },
        weightOf: weight ? weightOf : undefined,
    } : undefined;

    /** Gemeinsame Props aller Inventar-Grids. */
    const gridProps = {
        onChangeAmount: (item: InventoryItem) => open({ kind: 'amount', item }),
        onEditItem: (item: InventoryItem) => open({ kind: 'edit', item }),
        onSplitClick: (item: InventoryItem) => open({ kind: 'split', item }),
        onMoveItem: actions.moveItem,
        onDeleteItem: handleDeleteItem,
        onSendToPlayer: actions.sendToPlayer,
        onSendToInventory: actions.sendToInventory,
        otherInventories: groupInventories,
        grimoire,
    };

    const firstTab = hasOwnInventory ? 'main' : shownInventories[0]?.name ?? '';
    const activeTab = tab && (tab === 'main' ? hasOwnInventory : shownInventories.some(inv => inv.name === tab)) ? tab : firstTab;

    if (view === 'crafting') {
        return (
            <div className="w-full">
                <CraftingPanel grimoire={grimoire} inventory={data.playerInventory} groupInventories={groupInventories} onCraft={actions.craft} />
            </div>
        );
    }

    return (
        <>
            {confirmDialog}

            <AddInventoryItemDialog
                isOpen={dialog?.kind === 'add'}
                onOpenChange={closeDialog}
                onSave={async (item) => {
                    const slotNumber = addTarget?.slotNumber ?? null;
                    const ok = addTarget?.owner
                        // DM fügt direkt in das Hauptinventar eines Spielers ein
                        ? await actions.addItemForPlayer({ ...item, inventoryName: null, slotNumber, bagId: addTarget.bagId }, addTarget.owner)
                        : await actions.addItem({ ...item, inventoryName: addTarget?.inventoryName ?? null, slotNumber, bagId: addTarget?.bagId });
                    if (ok) setDialog(null);
                }}
                grimoire={grimoire}
                preset={addTarget?.preset}
            />

            {isDm && (
                <AddAdminInventoryItemDialog
                    isOpen={dialog?.kind === 'adminAdd'}
                    onOpenChange={closeDialog}
                    onSave={async (item, targetPlayer) => {
                        // Ohne Wunsch-Slot: das Backend nimmt den nächsten freien
                        if (await actions.addItemForPlayer({ ...item, inventoryName: null, slotNumber: null }, targetPlayer)) setDialog(null);
                    }}
                    grimoire={grimoire}
                    users={playerInventoryAccess ?? []}
                />
            )}

            <SplitItemDialog
                isOpen={dialog?.kind === 'split'}
                onOpenChange={closeDialog}
                item={lastItem}
                onConfirm={async (amount: number) => { if (lastItem) await actions.splitItem(lastItem, amount); }}
            />

            <ChangeAmountItemDialog
                isOpen={dialog?.kind === 'amount'}
                onOpenChange={closeDialog}
                item={lastItem}
                onConfirm={async (amount: number) => { if (lastItem) await actions.changeAmount(lastItem, amount); }}
            />

            <EditItemDialog
                isOpen={dialog?.kind === 'edit'}
                onOpenChange={closeDialog}
                item={lastItem}
                onSave={async (item: InventoryItem) => { if (await actions.editItem(item)) setDialog(null); }}
            />

            <div className="w-full">
                {isDm && (
                    <div className="flex justify-end">
                        <Button className="cr-btn mb-3" onClick={() => open({ kind: 'adminAdd' })}>
                            {t('Add Item')}
                        </Button>
                    </div>
                )}

                <Tabs value={activeTab} onValueChange={setTab} className="w-full">
                    <TabsList data-tour="inventory-tabs" className="cr-tabs cr-invtabs">
                        {hasOwnInventory && <TabsTrigger value="main" className="cr-tab"><Backpack className="w-4 h-4 mr-2" /> {t('Inventory')}</TabsTrigger>}
                        {shownInventories.map(inv => {
                            // Spielerinventar (DM-Ansicht): Charakterbild und -name dieser Kampagne
                            const player = inv.type === 'player' ? campaign.invitedUsernames.find(p => p.username === inv.name) : undefined;
                            return (
                                <TabsTrigger key={inv.name} className="cr-tab" value={inv.name} title={player?.characterName || inv.name}>
                                    {player ? (
                                        <Avatar className="w-5 h-5 mr-2">
                                            <AvatarImage src={thumbnailUrl(player.characterImage || player.avatar) || undefined} alt={player.characterName || inv.name} />
                                            <AvatarFallback><UserIcon className="w-3 h-3" /></AvatarFallback>
                                        </Avatar>
                                    ) : <Package className="w-4 h-4 mr-2" />}
                                    {player?.characterName || inv.name}
                                </TabsTrigger>
                            );
                        })}
                    </TabsList>

                    {hasOwnInventory && (
                        <TabsContent value="main" className="space-y-6">
                            <InventoryStatusBar
                                campaignId={campaign.id}
                                backpacks={data.backpacks}
                                currentBackpack={data.currentBackpack}
                                onSelectBackpack={actions.selectBackpack}
                                usedSlots={data.usedSlots}
                                capacity={data.capacity}
                                coins={data.coins}
                                foodLevel={data.foodLevel}
                                weight={data.weight}
                                backpackEnabled={backpackEnabled}
                            />
                            <section className="cr-pan" data-tour="inventory-grid"><div className="cr-in">
                                <InventoryGrid
                                    {...gridProps}
                                    capacity={data.capacity}
                                    items={data.gridItems}
                                    onAddClick={(slot, bagId) => open({ kind: 'add', inventoryName: null, slotNumber: slot, preset: presetOf(data.bags, bagId), bagId })}
                                    campaignPlayers={otherPlayers}
                                    inventoryType="normal"
                                    hasDraggableItems
                                    ammo={ammoFor(data.ammo)}
                                    bags={gridBags(data.bags, data.weightMode)}
                                    // Ausrüstung im selben Drag-&-Drop-Bereich: Items aus dem Inventar auf einen Platz ziehen
                                    equipment={{
                                        onEquip: (item, slot) => void equipDrop(username, item, slot),
                                        node: <div className="mt-6"><EquipmentPanel campaignId={campaign.id} username={username} droppable
                                            backpack={backpackEnabled && <BackpackSlot backpacks={data.backpacks} unit={data.weight?.unit} onSelect={actions.selectBackpack} />} /></div>,
                                    }}
                                />
                            </div></section>
                        </TabsContent>
                    )}

                    {shownInventories.map(inv => (
                        <TabsContent key={inv.name} value={inv.name} data-tour="inventory-grid"><section className="cr-pan"><div className="cr-in space-y-6">
                            {inv.weight && (
                                <p className={`text-sm font-mono ${inv.weight.overweight > 0 ? 'text-destructive' : 'text-muted-foreground'}`} data-testid="player-inventory-weight">
                                    {t('Carried weight')}: {inv.weight.total.toLocaleString()} / {inv.weight.limit === null ? '\u221e' : inv.weight.limit.toLocaleString()} {inv.weight.unit}
                                </p>
                            )}
                            <InventoryGrid
                                {...gridProps}
                                capacity={inv.size}
                                items={inv.items}
                                onAddClick={(slot, bagId) => open(inv.type === 'player'
                                    // Spielerinventar (DM-Ansicht): Hauptinventar des Spielers, kein Gruppeninventar
                                    ? { kind: 'add', inventoryName: null, owner: inv.name, slotNumber: slot, preset: presetOf(inv.bags, bagId), bagId }
                                    : { kind: 'add', inventoryName: inv.name, slotNumber: slot, preset: 'normal' })}
                                campaignPlayers={[...(isDm ? [] : [campaign.invitedUsernames.find(p => p.username === user!.username) ?? user!]), ...otherPlayers]}
                                currentInventory={inv.name}
                                hasDraggableItems
                                ammo={inv.type === 'player' ? ammoFor(inv.ammo, inv.name) : undefined}
                                bags={inv.type === 'player' ? gridBags(inv.bags, !!inv.weightMode, inv.name) : undefined}
                                // DM-Ansicht eines Spielers: dessen Ausrüstung, Items lassen sich auf die Plätze ziehen
                                equipment={inv.type === 'player' ? {
                                    onEquip: (item, slot) => void equipDrop(inv.name, item, slot),
                                    node: <div className="mt-6"><EquipmentPanel campaignId={campaign.id} username={inv.name} droppable
                                        backpack={backpackEnabled && <BackpackSlot backpacks={inv.backpacks ?? []} unit={inv.weight?.unit} onSelect={b => actions.selectBackpack(b, inv.name)} />} /></div>,
                                } : undefined}
                            />
                        </div></section></TabsContent>
                    ))}
                </Tabs>
            </div>
        </>
    );
}

export default PlayerDashboard;
