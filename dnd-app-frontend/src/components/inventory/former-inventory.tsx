'use client';

import { useState } from 'react';
import { ArrowRightLeft, CircleHelp, Package, UserIcon } from 'lucide-react';
import type { FormerPlayer } from '@tavern/shared/schemas';
import type { InventoryItem, User } from '@/lib/types';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { moveItem, updateBackPack, type InventoryTarget } from '@/lib/data-service';
import { handleImageError } from '@/lib/image-expiry';
import { thumbnailUrl } from '@/lib/image-url';
import { queryKeys, useInvalidate, usePlayerInventories } from '@/lib/queries';
import { Button } from '../ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { Skeleton } from '../ui/skeleton';
import { parseCoins } from './inventory-utils';

interface Props {
    campaignId: string;
    former: FormerPlayer;
    players: User[];
    groupNames: string[];
}

/**
 * Inventar eines entfernten Spielers (nur DM): einfache Liste aller Items (auch Köcher, Ausrüstung, getragener Rucksack),
 * einzeln oder alle auf einmal an Spieler oder Gruppeninventare verschieben. Geld nur zur Ansicht.
 */
export function FormerInventory({ campaignId, former, players, groupNames }: Props) {
    const { t } = useI18n();
    const { toast } = useToast();
    const invalidate = useInvalidate();
    const [busy, setBusy] = useState(false);
    const [query] = usePlayerInventories(campaignId, [former.username]);
    const items = [...(query.data?.items ?? [])].sort((a, b) => a.name.localeCompare(b.name));
    const coins = parseCoins(former.money);

    const move = async (moving: InventoryItem[], target: InventoryTarget, targetName: string) => {
        setBusy(true);
        let moved = 0;
        let failure: string | null = null;
        for (const item of moving) {
            try {
                // Der Server verschiebt keinen getragenen Rucksack: erst ablegen
                if (item.isCurrentBackpack) await updateBackPack(campaignId, null, former.username);
                await moveItem(campaignId, item.id, target);
                moved++;
            } catch (error) {
                failure ??= `${item.name}: ${errorText(error)}`;
            }
        }
        await invalidate(queryKeys.inventory(campaignId));
        setBusy(false);
        if (failure) toast({ title: t('{{count}} of {{total}} items moved', { count: moved, total: moving.length }), description: failure, variant: 'destructive' });
        else toast({ title: t('{{item}} sent to {{target}}', { item: moving.length === 1 ? moving[0].name : t('{{count}} items', { count: moved }), target: targetName }) });
    };

    const moveMenu = (moving: InventoryItem[], label: string, ariaLabel: string, testId: string) => (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline" size="sm" disabled={busy || players.length + groupNames.length === 0} aria-label={ariaLabel} data-testid={testId}>
                    <ArrowRightLeft className="mr-2 h-4 w-4" />{label}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-80 overflow-y-auto">
                {players.map(p => (
                    <DropdownMenuItem key={p.username} onSelect={() => move(moving, { kind: 'player', username: p.username }, p.characterName || p.username)}>
                        <UserIcon className="mr-2 h-4 w-4" />{p.characterName || p.username}
                    </DropdownMenuItem>
                ))}
                {groupNames.map(name => (
                    <DropdownMenuItem key={`group-${name}`} onSelect={() => move(moving, { kind: 'group', name }, name)}>
                        <Package className="mr-2 h-4 w-4" />{name}
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );

    if (query.isPending) return <Skeleton className="h-64" />;

    return (
        <section className="cr-pan" data-testid="former-inventory"><div className="cr-in space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p>{t('{{name}} is no longer part of this campaign. You can hand their items to others.', { name: former.characterName || former.username })}</p>
                    <p className="text-sm text-muted-foreground" data-testid="former-money">
                        {t('Money')}: {coins.gold} {t('GoldLabel')}, {coins.silver} {t('SilverLabel')}, {coins.copper} {t('CopperLabel')}
                    </p>
                </div>
                {items.length > 1 && moveMenu(items, t('Move all'), t('Move all'), 'former-move-all')}
            </div>
            {query.isError ? <p className="text-destructive">{t('Error when scanning other bags')}</p>
                : items.length === 0 ? <p className="text-muted-foreground">{t('No items left.')}</p> : (
                    <ul className="divide-y rounded-lg border">
                        {items.map(item => (
                            <li key={item.id} className="flex items-center gap-3 p-2" data-testid="former-item" data-item-name={item.name}>
                                <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded border">
                                    {item.image
                                        ? <img src={thumbnailUrl(item.image)} alt="" onError={handleImageError} className="h-full w-full object-contain" />
                                        : <CircleHelp className="h-5 w-5 text-muted-foreground" />}
                                </span>
                                <span className="min-w-0 flex-1 truncate">{item.quantity}× {item.name}</span>
                                {moveMenu([item], t('Move'), `${t('Move')}: ${item.name}`, 'former-move')}
                            </li>
                        ))}
                    </ul>
                )}
        </div></section>
    );
}
