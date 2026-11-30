'use client';

import { Backpack, ChevronDown } from 'lucide-react';
import type { InventoryItem } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { handleImageError } from '@/lib/image-expiry';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { MoneyControl } from './money-control';
import { backpackSlots, type Coins } from './inventory-utils';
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
    /** Gewichtsmodus: Gewicht statt Slots, Rucksack-Auswahl entfällt. */
    weight?: { total: number; limit: number | null; unit: string; overweight: number } | null;
}

/** Kopfzeile des eigenen Inventars: Rucksack, belegte Slots, Geld, Nahrung. */
export function InventoryStatusBar({ campaignId, backpacks, currentBackpack, onSelectBackpack, usedSlots, capacity, coins, foodLevel, weight }: Props) {
    const { t } = useI18n();
    const format = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 });

    return (
        <div className={`grid ${weight ? 'grid-cols-3' : 'grid-cols-4'} items-center gap-4 p-4 rounded-lg border`}>
            {weight ? (
                <div className="text-center border-r border-slate-700" data-tour="inventory-capacity">
                    <div data-testid="inventory-weight" className={`text-xl font-mono font-bold ${weight.overweight > 0 ? 'text-red-500' : 'text-amber-500'}`}>
                        {format(weight.total)} / {weight.limit === null ? '\u221e' : format(weight.limit)} {weight.unit}
                    </div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">
                        {weight.overweight > 0 ? t('Overloaded: {{count}} items too heavy', { count: weight.overweight }) : t('Carried weight')}
                    </p>
                </div>
            ) : (<>
            {/* Rucksack */}
            <div className="flex items-center gap-4 border-r border-slate-700 pr-4" data-tour="inventory-backpack">
                <div className="relative group flex-shrink-0">
                    {currentBackpack?.image ? (
                        <img
                            onError={handleImageError}
                            src={thumbnailUrl(currentBackpack.image)}
                            alt={currentBackpack.name}
                            className="w-14 h-14 rounded-md border-2 border-amber-500/50 bg-slate-800 object-contain"
                        />
                    ) : (
                        <div className="w-14 h-14 rounded-md border-2 border-amber-500/50 flex items-center justify-center">
                            <Backpack size={28} className="text-amber-500/50" />
                        </div>
                    )}

                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button className="absolute -bottom-1 -right-1 bg-amber-500 hover:bg-amber-600 p-1 rounded-full shadow-lg" aria-label={t('Backpack')}>
                                <ChevronDown size={12} className="text-slate-900" />
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent className="bg-slate-800 border-slate-700 text-slate-100">
                            {backpacks
                                .filter(bp => bp.id !== currentBackpack?.id)
                                .map(bp => (
                                    <DropdownMenuItem
                                        key={bp.id || bp.name}
                                        className="flex justify-between gap-4 focus:bg-slate-700 cursor-pointer"
                                        onClick={() => onSelectBackpack(bp)}
                                    >
                                        <span>{bp.name}</span>
                                        <span className="text-xs text-slate-400">{backpackSlots(bp)} {t('Spaces')}</span>
                                    </DropdownMenuItem>
                                ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>

                <div className="min-w-0">
                    <h3 className="font-bold text-sm text-slate-100 truncate">{currentBackpack?.name}</h3>
                    <p className="text-xs text-slate-400">+{backpackSlots(currentBackpack)} {t('Slots')}</p>
                </div>
            </div>

            {/* Belegte Slots */}
            <div className="text-center border-r border-slate-700" data-tour="inventory-capacity">
                <div data-testid="inventory-capacity" className="text-xl font-mono font-bold text-amber-500">{usedSlots} / {capacity}</div>
                <p className="text-[10px] uppercase tracking-wider text-slate-500">{t('Slots occupied')}</p>
            </div>
            </>)}

            <MoneyControl campaignId={campaignId} coins={coins} />

            {/* Nahrung (30 = eine lange Rast) */}
            <div className="text-center" data-tour="inventory-food">
                <div data-testid="inventory-food" className="text-xl font-mono font-bold text-amber-500">
                    {foodLevel} <span className="text-sm text-amber-500/70">({Math.floor(foodLevel / 30)})</span>
                </div>
                <p className="text-[10px] uppercase tracking-wider text-slate-500">{t('Food')} ({t('Long Rests')})</p>
            </div>
        </div>
    );
}
