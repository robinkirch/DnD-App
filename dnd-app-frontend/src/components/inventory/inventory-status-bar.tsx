'use client';

import { Backpack, ChevronDown } from 'lucide-react';
import { SPECIAL_ITEM_IDS } from '@tavern/shared';
import type { InventoryItem } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { handleImageError } from '@/lib/image-expiry';
import { DropdownMenu, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { MoneyControl } from './money-control';
import type { Coins } from './inventory-utils';
import { BackpackMenu, useBackpackBonus } from './backpack-slot';
import { thumbnailUrl } from '@/lib/image-url';

interface Props {
    campaignId: string;
    backpacks: InventoryItem[];
    currentBackpack: InventoryItem | null;
    onSelectBackpack: (backpack: InventoryItem) => void;
    usedSlots: number;
    capacity: number;
    coins: Coins | null;
    foodLevel: number;
    /** Der DM kann Rucksäcke für alle abschalten. */
    backpackEnabled: boolean;
    /** Gewichtsmodus: Gewicht statt Slots. */
    weight?: { total: number; limit: number | null; unit: string; overweight: number } | null;
}

/** Kopfzeile des eigenen Inventars: Rucksack, belegte Slots, Geld, Nahrung. */
export function InventoryStatusBar({ campaignId, backpacks, currentBackpack, onSelectBackpack, usedSlots, capacity, coins, foodLevel, backpackEnabled, weight }: Props) {
    const { t } = useI18n();
    const bonus = useBackpackBonus(weight?.unit);
    const format = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

    return (
        <section className="cr-pan cr-gap"><div className={`cr-in grid ${backpackEnabled ? 'grid-cols-2 md:grid-cols-4' : 'grid-cols-3'} items-center gap-4`}>
            {backpackEnabled && (
            <div className="flex items-center gap-4 border-r border-input pr-4" data-tour="inventory-backpack">
                <div className="relative group flex-shrink-0">
                    {currentBackpack?.image ? (
                        <img
                            onError={handleImageError}
                            src={thumbnailUrl(currentBackpack.image)}
                            alt={currentBackpack.name}
                            className="w-14 h-14 rounded-md border-2 border-primary/50 bg-card object-contain"
                        />
                    ) : (
                        <div className="w-14 h-14 rounded-md border-2 border-primary/50 flex items-center justify-center">
                            <Backpack size={28} className="text-primary/50" />
                        </div>
                    )}

                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button className="absolute -bottom-1 -right-1 bg-primary hover:bg-primary/90 p-1 rounded-full shadow-lg" aria-label={t('Backpack')}>
                                <ChevronDown size={12} className="text-primary-foreground" />
                            </button>
                        </DropdownMenuTrigger>
                        <BackpackMenu backpacks={backpacks} unit={weight?.unit} onSelect={onSelectBackpack} />
                    </DropdownMenu>
                </div>

                <div className="min-w-0">
                    <h3 className="font-bold text-sm text-foreground truncate">{!currentBackpack || currentBackpack.id === SPECIAL_ITEM_IDS.StandardBag ? t('No backpack') : currentBackpack.name}</h3>
                    <p className="text-xs text-muted-foreground">{currentBackpack && currentBackpack.id !== SPECIAL_ITEM_IDS.StandardBag && bonus(currentBackpack)}</p>
                </div>
            </div>
            )}
            {weight ? (
                <div className="text-center border-r border-input" data-tour="inventory-capacity">
                    <div data-testid="inventory-weight" className={`text-xl font-mono font-bold ${weight.overweight > 0 ? 'text-destructive' : 'text-primary'}`}>
                        {format(weight.total)} / {weight.limit === null ? '\u221e' : format(weight.limit)} {weight.unit}
                    </div>
                    <p className="text-xs uppercase tracking-wider text-muted-foreground">
                        {weight.overweight > 0 ? t('Overloaded: {{count}} items too heavy', { count: weight.overweight }) : t('Carried weight')}
                    </p>
                </div>
            ) : (
            <div className="text-center border-r border-input" data-tour="inventory-capacity">
                <div data-testid="inventory-capacity" className="text-xl font-mono font-bold text-primary">{usedSlots} / {capacity}</div>
                <p className="text-xs uppercase tracking-wider text-muted-foreground">{t('Slots occupied')}</p>
            </div>
            )}

            <MoneyControl campaignId={campaignId} coins={coins} />

            {/* Nahrung (30 = eine lange Rast) */}
            <div className="text-center" data-tour="inventory-food">
                <div data-testid="inventory-food" className="text-xl font-mono font-bold text-primary">
                    {foodLevel} <span className="text-sm text-primary/70">({Math.floor(foodLevel / 30)})</span>
                </div>
                <p className="text-xs uppercase tracking-wider text-muted-foreground">{t('Food')} ({t('Long Rests')})</p>
            </div>
        </div></section>
    );
}
