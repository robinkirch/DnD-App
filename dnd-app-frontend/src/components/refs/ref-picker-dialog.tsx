'use client';

import { useMemo, useState } from 'react';
import type { RefType } from '@tavern/shared';
import { BookOpen, Package, ScrollText, Skull, User as UserIcon } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { useMonsters, useNotes, useQuestboards } from '@/lib/queries';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { useRefContext } from './ref-context';

interface Entry {
    type: RefType;
    id: string;
    name: string;
    /** Zusatz in der Liste (z. B. Stadt der Quest). */
    hint?: string;
}

const TYPES: { type: RefType; label: TranslationKey; icon: typeof Package }[] = [
    { type: 'recipe', label: 'Items', icon: Package },
    { type: 'monster', label: 'Creatures & NPCs', icon: Skull },
    { type: 'note', label: 'Documents', icon: BookOpen },
    { type: 'quest', label: 'Quests', icon: ScrollText },
    { type: 'user', label: 'Players', icon: UserIcon },
];
const ICONS = Object.fromEntries(TYPES.map(t => [t.type, t.icon])) as Record<RefType, typeof Package>;

const MAX_RESULTS = 50;

/**
 * Verweis auswählen: Suchfeld (Name) und Filter nach Art.
 * Items = Rezepte des Grimoires, die der Nutzer sehen darf. Freie Items (nicht aus dem Grimoire) gibt es hier nicht.
 */
export function RefPickerDialog({ open, onOpenChange, onPick }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onPick: (entry: Entry) => void;
}) {
    const { t } = useI18n();
    const ctx = useRefContext();
    const campaignId = ctx?.campaign.id ?? '';
    const enabled = open && !!ctx?.campaign.grimoireId;
    const monsters = useMonsters(campaignId, enabled);
    const notes = useNotes(campaignId, enabled);
    const boards = useQuestboards(campaignId, enabled);
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState<RefType | 'all'>('all');

    const entries = useMemo<Entry[]>(() => {
        if (!ctx) return [];
        const list: Entry[] = [
            ...(ctx.grimoire?.recipes ?? [])
                .filter(r => (r.permissionLevel ?? 'full') !== 'none')
                .map(r => ({ type: 'recipe' as const, id: r.id, name: r.name })),
            ...(monsters.data ?? []).map(m => ({ type: 'monster' as const, id: m.id, name: m.name, hint: m.isNPC ? t('NPC') : t('Monster') })),
            ...(notes.data ?? []).map(n => ({ type: 'note' as const, id: n.id, name: n.title })),
            ...(boards.data ?? []).flatMap(b => b.quests.map(q => ({ type: 'quest' as const, id: q.id, name: q.name, hint: b.cityName }))),
            ...(ctx.campaign.invitedUsernames ?? []).map(u => ({
                type: 'user' as const, id: u.username, name: u.characterName?.trim() || u.username,
                hint: u.characterName?.trim() ? u.username : undefined,
            })),
        ];
        return list.filter(e => e.name);
    }, [ctx, monsters.data, notes.data, boards.data, t]);

    const results = useMemo(() => {
        const q = query.trim().toLowerCase();
        return entries
            .filter(e => filter === 'all' || e.type === filter)
            .filter(e => !q || e.name.toLowerCase().includes(q) || e.hint?.toLowerCase().includes(q))
            .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    }, [entries, query, filter]);

    const loading = enabled && (monsters.isPending || notes.isPending || boards.isPending);

    const pick = (entry: Entry) => {
        onPick(entry);
        onOpenChange(false);
        setQuery('');
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-lg" data-testid="ref-picker">
                <DialogHeader>
                    <DialogTitle>{t('Insert reference')}</DialogTitle>
                    <DialogDescription>{t('Link an item, creature, document, quest or player.')}</DialogDescription>
                </DialogHeader>
                <Input autoFocus placeholder={t('Search by name...')} value={query} onChange={e => setQuery(e.target.value)}
                    aria-label={t('Search by name...')} data-testid="ref-picker-search"
                    onKeyDown={e => { if (e.key === 'Enter' && results[0]) { e.preventDefault(); pick(results[0]); } }} />
                <div className="flex flex-wrap gap-1" role="group" aria-label={t('Filter')}>
                    <Button type="button" size="sm" variant={filter === 'all' ? 'default' : 'outline'} onClick={() => setFilter('all')}>{t('All')}</Button>
                    {TYPES.map(({ type, label, icon: Icon }) => (
                        <Button key={type} type="button" size="sm" variant={filter === type ? 'default' : 'outline'} onClick={() => setFilter(type)} data-testid={`ref-filter-${type}`}>
                            <Icon className="mr-1 h-3.5 w-3.5" />{t(label)}
                        </Button>
                    ))}
                </div>
                <ul className="max-h-80 overflow-y-auto rounded-md border divide-y" data-testid="ref-picker-results">
                    {results.slice(0, MAX_RESULTS).map(entry => {
                        const Icon = ICONS[entry.type];
                        return (
                            <li key={`${entry.type}:${entry.id}`}>
                                <button type="button" onClick={() => pick(entry)} data-ref-type={entry.type}
                                    className={cn('flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-accent focus:bg-accent focus:outline-none')}>
                                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                                    <span className="flex-1 truncate">{entry.name}</span>
                                    {entry.hint && <span className="truncate text-xs text-muted-foreground">{entry.hint}</span>}
                                </button>
                            </li>
                        );
                    })}
                    {results.length === 0 && (
                        <li className="px-3 py-6 text-center text-sm text-muted-foreground">
                            {loading ? t('Loading data...') : t('No matches.')}
                        </li>
                    )}
                </ul>
                {results.length > MAX_RESULTS && (
                    <p className="text-xs text-muted-foreground">{t('Showing {{count}} of {{total}} – refine your search.', { count: MAX_RESULTS, total: results.length })}</p>
                )}
            </DialogContent>
        </Dialog>
    );
}
