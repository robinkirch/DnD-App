'use client';

import { SPECIAL_ITEM_IDS } from '@tavern/shared';
import type { InventoryItem } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { DropdownMenuContent, DropdownMenuItem, DropdownMenu, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { backpackCarryWeight, backpackSlots } from './inventory-utils';

/** Was ein Rucksack bringt: zusätzliches Tragegewicht (Gewichtsmodus, `unit`) oder Plätze. */
export function useBackpackBonus(unit: string | undefined) {
    const { t } = useI18n();
    return (item: InventoryItem | null | undefined) => unit ? `+${backpackCarryWeight(item).toLocaleString()} ${unit}` : `+${backpackSlots(item)} ${t('Slots')}`;
}

const isNone = (item: InventoryItem) => item.id === SPECIAL_ITEM_IDS.StandardBag;

/** Auswahl der anderen Rucksäcke (samt „Kein Rucksack“). */
export function BackpackMenu({ backpacks, unit, onSelect }: { backpacks: InventoryItem[]; unit?: string; onSelect: (backpack: InventoryItem) => void }) {
    const { t } = useI18n();
    const bonus = useBackpackBonus(unit);
    const others = backpacks.filter(b => !b.isCurrentBackpack);
    return (
        <DropdownMenuContent>
            {others.map(b => (
                <DropdownMenuItem key={b.id} className="flex cursor-pointer justify-between gap-4" onClick={() => onSelect(b)}>
                    <span>{isNone(b) ? t('No backpack') : b.name}</span>
                    {!isNone(b) && <span className="text-xs opacity-70">{bonus(b)}</span>}
                </DropdownMenuItem>
            ))}
            {others.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">{t('No backpack in the inventory.')}</p>}
        </DropdownMenuContent>
    );
}

/** Rucksack als Ausrüstungsplatz (gleiche Form wie `EquipmentSlots`). */
export function BackpackSlot({ backpacks, unit, onSelect }: { backpacks: InventoryItem[]; unit?: string; onSelect: (backpack: InventoryItem) => void }) {
    const { t } = useI18n();
    const bonus = useBackpackBonus(unit);
    const worn = backpacks.find(b => b.isCurrentBackpack && !isNone(b));
    return (
        <div className={cn('min-h-14 rounded-md border p-2 text-sm', worn ? 'bg-muted/40' : 'border-dashed')} data-testid="equip-slot-backpack">
            <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{t('Backpack')}</p>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <button type="button" className={cn('flex w-full items-baseline justify-between gap-2 text-left hover:underline', !worn && 'text-muted-foreground')}>
                        <span className="truncate">{worn ? worn.name : t('Equip…')}</span>
                        {worn && <span className="shrink-0 text-xs text-muted-foreground">{bonus(worn)}</span>}
                    </button>
                </DropdownMenuTrigger>
                <BackpackMenu backpacks={backpacks} unit={unit} onSelect={onSelect} />
            </DropdownMenu>
        </div>
    );
}
