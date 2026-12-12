'use client';

import type { LivePresenceWhere } from '@tavern/shared';
import type { LivePresenceEntry } from '@tavern/shared/schemas';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { handleImageError } from '@/lib/image-expiry';
import { thumbnailUrl } from '@/lib/image-url';
import { useLive, useLivePresence } from '@/lib/live/live-context';
import { useLivePresenceList, useMaps } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

/** Meldet den Ort einer Seite (Komponente, damit sie innerhalb des `LiveProvider` steht). */
export function LivePresenceReport({ part, where }: { part: string; where: LivePresenceWhere | null }) {
    useLivePresence(part, where);
    return null;
}

const TAB_KEYS = {
    recipes: 'Grimoires', character: 'Character', world: 'Quests & Maps', bestiary: 'Bestiary', notes: 'Books & Notes', log: "DM's Campaign Log",
    table: 'Map table',
} as const;
const SECTION_KEYS = { sheet: 'Sheet', inventory: 'Inventory', crafting: 'Workbench', quests: 'Questboards', maps: 'Maps' } as const;
const BOOK_KEYS = { notes: 'Books & Notes', bestiary: 'Bestiary' } as const;

/**
 * Wer gerade in der Kampagne ist (Kopfzeile, Kartentisch): Avatare der anderen, im Tooltip der Ort.
 * Spieler sehen nur, auf welcher Karte jemand ist; der DM auch Reiter, offenen Bogen und Buch (filtert der Server).
 */
export function PresenceBar({ className }: { className?: string }) {
    const { t } = useI18n();
    const { user } = useAuth();
    const { campaignId, status } = useLive();
    const list = useLivePresenceList(campaignId ?? '', !!campaignId && status === 'live');
    const others = (list.data ?? []).filter(p => p.username !== user?.username);
    const needsMaps = others.some(p => p.mapId);
    const maps = useMaps(campaignId ?? '', !!campaignId && needsMaps).data?.maps ?? [];
    if (!campaignId || status !== 'live' || others.length === 0) return null;

    const nameOf = (username: string) => (list.data ?? []).find(p => p.username === username)?.name ?? username;
    const describe = (p: LivePresenceEntry): string[] => {
        const lines: string[] = [];
        const w = p.where;
        if (w?.tab) {
            const tab = TAB_KEYS[w.tab as keyof typeof TAB_KEYS];
            const section = w.section ? SECTION_KEYS[w.section as keyof typeof SECTION_KEYS] : undefined;
            lines.push([tab ? t(tab) : w.tab, section ? t(section) : null].filter(Boolean).join(' › '));
        }
        if (p.mapId) lines.push(t('Map: {{name}}', { name: maps.find(m => m.id === p.mapId)?.name ?? '…' }));
        if (w?.sheet) lines.push(t('Sheet of {{name}}', { name: nameOf(w.sheet) }));
        if (w?.book) {
            const book = BOOK_KEYS[w.book as keyof typeof BOOK_KEYS];
            lines.push(t('Book: {{name}}', { name: book ? t(book) : w.book }));
        }
        return lines.length > 0 ? lines : [t('Online')];
    };

    return (
        <TooltipProvider>
        <span className={cn('flex items-center -space-x-1.5', className)} data-testid="presence-bar">
            {others.slice(0, 8).map(p => (
                <Tooltip key={p.username}>
                    <TooltipTrigger asChild>
                        <span tabIndex={0} data-testid="presence-avatar" data-username={p.username} data-map={p.mapId ?? ''}
                            className={cn('relative flex h-7 w-7 items-center justify-center overflow-hidden rounded-full border-2 bg-muted text-[11px] font-bold outline-none focus-visible:ring-2 focus-visible:ring-ring',
                                p.isDm ? 'border-amber-500' : 'border-background')}>
                            {p.image
                                // eslint-disable-next-line @next/next/no-img-element
                                ? <img src={thumbnailUrl(p.image)} alt="" className="h-full w-full object-cover" onError={handleImageError} />
                                : p.name.slice(0, 1).toUpperCase()}
                        </span>
                    </TooltipTrigger>
                    <TooltipContent data-testid="presence-tooltip">
                        <p className="font-semibold">{p.name}{p.isDm ? ` · ${t('DM')}` : ''}</p>
                        {describe(p).map(line => <p key={line} className="text-xs">{line}</p>)}
                    </TooltipContent>
                </Tooltip>
            ))}
            {others.length > 8 && <span className="pl-3 text-xs">+{others.length - 8}</span>}
        </span>
        </TooltipProvider>
    );
}
