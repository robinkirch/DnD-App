'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link2, Map as MapIcon, Plus, ScrollText, Trash2 } from 'lucide-react';
import type { Quest, Questboard } from '@/lib/types';
import { queryKeys, useInvalidate, useMaps, useQuestboards } from '@/lib/queries';
import { addQuest, addQuestBoard, deleteQuest, deleteQuestboard, updateMap, updateQuest } from '@/lib/data-service';
import { errorText } from '@/lib/api-error';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { cn } from '@/lib/utils';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '../ui/dropdown-menu';
import { QuestNote } from './quest-note';
import { QuestDialog, type QuestDraft } from './quest-dialog';
import { byBoardOrder, type QuestStatus } from './visuals';
import './questboard.css';

interface QuestboardProps {
    campaignId: string;
    /** Kampagne hat ein Grimoire (ohne Grimoire gibt es keine Inhalte-DB). */
    hasGrimoire: boolean;
    /** DM der Kampagne (verknüpft Karten mit Brettern). */
    isDm?: boolean;
    /** Brett (optional Aushang), das geöffnet werden soll (`at` erlaubt dasselbe Ziel erneut). */
    focusBoard?: { id: string; questId?: string; at: number } | null;
    /** Zur Karte springen (optional zur Markierung eines Aushangs). */
    onOpenMap?: (mapId: string, questId?: string) => void;
}

type Filter = 'all' | 'none' | 'accepted' | 'done';
type DialogState = { questId: string | null; editing: boolean } | null;

/** Nur die Felder, die das Backend annimmt (acceptedBy setzt der Server). */
const questPayload = (quest: Quest): Quest => {
    const { acceptedBy: _accepted, ...rest } = quest;
    return rest as Quest;
};

/**
 * Questbrett: ein Brett je Stadt (Reiter), Aushänge als Pergament-Zettel mit Siegel (Typ) und Stempel (Status).
 * Ein Klick öffnet den Aushang groß mit allen Aktionen. Jedes Mitglied darf bearbeiten (gewollt).
 */
export default function QuestBoard({ campaignId, hasGrimoire, isDm = false, focusBoard, onOpenMap }: QuestboardProps) {
    const { t } = useI18n();
    const { user } = useAuth();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const invalidate = useInvalidate();
    const refresh = () => invalidate(queryKeys.questboards(campaignId));

    const boardsQuery = useQuestboards(campaignId, hasGrimoire && !!campaignId);
    const boards = useMemo(() => boardsQuery.data ?? [], [boardsQuery.data]);
    const [boardId, setBoardId] = useState<string | null>(null);
    const [filter, setFilter] = useState<Filter>('all');
    const [dialog, setDialog] = useState<DialogState>(null);
    const [newBoardOpen, setNewBoardOpen] = useState(false);
    const [newBoardName, setNewBoardName] = useState('');

    // Von außen gewähltes Brett/Aushang (z. B. Klick in der Karte)
    useEffect(() => {
        if (!focusBoard) return;
        setBoardId(focusBoard.id);
        if (focusBoard.questId) setDialog({ questId: focusBoard.questId, editing: false });
    }, [focusBoard]);

    // Karten: verknüpfte Karten je Brett, Karten mit Markierung je Aushang (Spieler sehen keine verborgenen Karten)
    const mapsQuery = useMaps(campaignId, hasGrimoire && !!campaignId);
    const maps = useMemo(() => mapsQuery.data?.maps ?? [], [mapsQuery.data]);
    const toggleMapLink = async (mapId: string, linkBoardId: string, on: boolean) => {
        const map = maps.find(m => m.id === mapId);
        if (!map) return;
        const ids = on ? [...map.questBoardIds, linkBoardId] : map.questBoardIds.filter(id => id !== linkBoardId);
        try {
            await updateMap(campaignId, mapId, { questBoardIds: ids });
            await invalidate(queryKeys.maps(campaignId));
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        }
    };

    const board = boards.find(b => b.id === boardId) ?? boards[0];
    const openQuest = dialog?.questId ? boards.flatMap(b => b.quests).find(q => q.id === dialog.questId) ?? null : null;
    const openQuestBoard = openQuest ? boards.find(b => b.id === openQuest.questBoardId) ?? board : board;

    useEffect(() => {
        if (boardsQuery.isError) toast({ title: t('Error'), description: t('Questboard could not be loaded'), variant: 'destructive' });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [boardsQuery.isError]);

    const mine = useMemo(() => boards.flatMap(b => b.quests
        .filter(q => q.status === 'accepted' && q.acceptedBy?.username === user?.username)
        .map(q => ({ quest: q, town: b.cityName }))), [boards, user?.username]);

    // ------------------------------------------------------------------ Aktionen
    const addBoard = async (e: FormEvent) => {
        e.preventDefault();
        const name = newBoardName.trim();
        if (!name) return;
        try {
            const created = await addQuestBoard(campaignId, { cityName: name });
            await refresh();
            setBoardId(created.id);
            setNewBoardName('');
            setNewBoardOpen(false);
            toast({ title: t('Success'), description: t('Questboard ({{0}}) was added', { 0: name }) });
        } catch (error) {
            toast({ title: t('Questboard could not be added'), description: errorText(error), variant: 'destructive' });
        }
    };

    const removeBoard = (target: Questboard) => showConfirm(
        t('Delete Questboard'),
        t('Are you sure you want to remove this board and all quests?'),
        t('Success'),
        async () => { await deleteQuestboard(campaignId, target.id); setBoardId(null); await refresh(); },
        t('Questboard could not be deleted'),
        t('Questboard ({{0}}) was deleted', { 0: target.cityName }),
    );

    const saveQuest = async (draft: QuestDraft): Promise<boolean> => {
        try {
            if (openQuest) {
                await updateQuest(campaignId, openQuest.questBoardId, questPayload({ ...openQuest, ...draft }));
                toast({ title: t('Quest updated'), description: t('Quest was changed successfully') });
            } else if (board) {
                await addQuest(campaignId, board.id, { ...draft, questBoardId: board.id, status: 'none' } as Quest);
                toast({ title: t('Success'), description: t('The quest has been posted on the questboard') });
                setDialog(null);
            }
            await refresh();
            return true;
        } catch (error) {
            toast({ title: openQuest ? t('Status could not be updated') : t('The quest could not be created'), description: errorText(error), variant: 'destructive' });
            return false;
        }
    };

    const setStatus = async (status: QuestStatus) => {
        if (!openQuest) return;
        try {
            await updateQuest(campaignId, openQuest.questBoardId, questPayload({ ...openQuest, status }));
            await refresh();
        } catch (error) {
            toast({ title: t('Status could not be updated'), description: errorText(error), variant: 'destructive' });
        }
    };

    const removeQuest = async () => {
        if (!openQuest) return;
        try {
            await deleteQuest(campaignId, openQuest.questBoardId, openQuest.id);
            setDialog(null);
            await refresh();
            toast({ title: t('Quest deleted'), description: t('The quest was torn from the board.') });
        } catch (error) {
            toast({ title: t('The quest could not be deleted'), description: errorText(error), variant: 'destructive' });
        }
    };

    // ------------------------------------------------------------------ Darstellung
    if (boardsQuery.isPending && boardsQuery.fetchStatus !== 'idle') {
        return <div className="p-20 text-center text-amber-500">{t('Load Quest information')}…</div>;
    }

    const linkedMaps = board && onOpenMap ? maps.filter(m => m.questBoardIds.includes(board.id)) : [];
    const quests = (board?.quests ?? []).filter(q => filter === 'all' || (q.status ?? 'none') === filter).sort(byBoardOrder);
    const count = (f: Filter) => (board?.quests ?? []).filter(q => f === 'all' || (q.status ?? 'none') === f).length;
    const openCount = (b: Questboard) => b.quests.filter(q => q.status === 'none' || q.status === 'accepted' || !q.status).length;

    return (
        <div className="qb-root space-y-5 py-6">
            {confirmDialog}

            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                    <h2 className="font-headline text-3xl text-amber-500">{t('Guild Quests')}</h2>
                    <p className="text-sm italic text-slate-500">{t('Fame and fortune for those who dare.')}</p>
                </div>
            </div>

            {boards.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/60 px-4 py-2.5 text-sm" data-testid="my-quests">
                    <b className="mr-1">{t('My quests')}</b>
                    {mine.length === 0 && <span className="text-slate-500">{t('You have not accepted any quest.')}</span>}
                    {mine.map(({ quest, town }) => (
                        <button key={quest.id} type="button" onClick={() => setDialog({ questId: quest.id, editing: false })}
                            className="rounded-full border border-slate-700 bg-slate-800 px-3 py-0.5 hover:border-amber-500">
                            {quest.name} · {town}
                        </button>
                    ))}
                </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label={t('Questboards')}>
                    {boards.map(b => (
                        <button key={b.id} type="button" role="tab" aria-selected={b.id === board?.id} onClick={() => setBoardId(b.id)}
                            className={cn('rounded-t-md border border-b-0 px-4 py-2 font-headline font-bold transition-colors',
                                b.id === board?.id ? 'border-[hsl(25_38%_30%)] bg-[hsl(25_38%_22%)] text-amber-400' : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200')}>
                            {b.cityName} <span className="ml-1 font-body text-xs text-slate-400">{openCount(b)}</span>
                        </button>
                    ))}
                    {newBoardOpen ? (
                        <form onSubmit={addBoard} className="flex items-center gap-2">
                            <Input autoFocus value={newBoardName} onChange={e => setNewBoardName(e.target.value)} className="h-9 w-56"
                                placeholder={t('Name of the city or region (e.g. Waterdeep)...')} aria-label={t('Name of the city or region (e.g. Waterdeep)...')} />
                            <Button type="submit" size="sm" className="bg-amber-700 hover:bg-amber-600">{t('Create')}</Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => setNewBoardOpen(false)}>{t('Cancel')}</Button>
                        </form>
                    ) : (
                        <button type="button" onClick={() => setNewBoardOpen(true)}
                            className="inline-flex items-center gap-1 rounded-t-md border border-b-0 border-slate-700 bg-slate-900 px-3 py-2 text-slate-400 hover:text-amber-400">
                            <Plus className="h-4 w-4" /> {t('New Board')}
                        </button>
                    )}
                </div>

                {board && (
                    <div className="flex flex-wrap items-center gap-1.5">
                        {([['all', t('All')], ['none', t('Open')], ['accepted', t('Accepted')], ['done', t('Done')]] as [Filter, string][]).map(([key, label]) => (
                            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}
                                className={cn('rounded-full border px-3 py-0.5 text-sm transition-colors',
                                    filter === key ? 'border-amber-500 bg-amber-500/10 text-amber-400' : 'border-slate-700 text-slate-400 hover:text-slate-200')}>
                                {label} <span className="tabular-nums opacity-70">{count(key)}</span>
                            </button>
                        ))}
                        <Button variant="ghost" size="icon" onClick={() => removeBoard(board)} aria-label={`${t('Delete Questboard')}: ${board.cityName}`} title={t('Delete Questboard')}>
                            <Trash2 className="h-4 w-4 text-slate-400 hover:text-red-500" />
                        </Button>
                    </div>
                )}
            </div>

            {board && maps.length > 0 && (linkedMaps.length > 0 || isDm) && (
                <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="qb-maps">
                    <span className="inline-flex items-center gap-1 text-slate-400"><MapIcon className="h-4 w-4" />{t('Maps')}:</span>
                    {linkedMaps.length === 0 && <span className="text-slate-500">{t('No map linked yet.')}</span>}
                    {linkedMaps.map(m => (
                        <button key={m.id} type="button" onClick={() => onOpenMap?.(m.id)} data-testid="qb-map-link" data-map-name={m.name}
                            className="rounded-full border border-slate-700 bg-slate-800 px-3 py-0.5 hover:border-amber-500">
                            {m.name}
                        </button>
                    ))}
                    {isDm && (
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="sm" className="h-7 text-slate-400" data-testid="qb-link-maps"><Link2 className="mr-1 h-4 w-4" />{t('Link maps')}</Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start">
                                <DropdownMenuLabel>{t('Maps for {{name}}', { name: board.cityName })}</DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                {maps.map(m => (
                                    <DropdownMenuCheckboxItem key={m.id} checked={m.questBoardIds.includes(board.id)} data-testid="qb-link-map-option" data-map-name={m.name}
                                        onSelect={e => e.preventDefault()} onCheckedChange={on => void toggleMapLink(m.id, board.id, on === true)}>
                                        {m.name}
                                    </DropdownMenuCheckboxItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                </div>
            )}

            {board ? (
                <section className="qb-board" aria-label={board.cityName}>
                    <h3 className="qb-plate">{board.cityName}</h3>
                    <div className="qb-notes">
                        {quests.map(quest => <QuestNote key={quest.id} quest={quest} onOpen={() => setDialog({ questId: quest.id, editing: false })} />)}
                        {quests.length === 0 && (board.quests.length > 0) && <p className="qb-empty">{t('No notices with this status.')}</p>}
                        <button type="button" className="qb-add" onClick={() => setDialog({ questId: null, editing: true })}>
                            <Plus size={36} />
                            <span>{t('New notice')}</span>
                        </button>
                    </div>
                </section>
            ) : (
                <div className="rounded-3xl border-2 border-dashed border-slate-800 p-16 text-center">
                    <ScrollText className="mx-auto mb-4 text-slate-700" size={56} />
                    <p className="text-xl text-slate-500">{t('No quest boards available')}</p>
                    <Button onClick={() => setNewBoardOpen(true)} variant="link" className="mt-2 italic text-amber-600">{t('Set up the first questboard')}</Button>
                </div>
            )}

            {dialog && (
                <QuestDialog
                    key={`${dialog.questId ?? 'new'}-${dialog.editing}`}
                    quest={openQuest}
                    boardName={openQuestBoard?.cityName ?? ''}
                    editing={dialog.editing}
                    open
                    onOpenChange={o => { if (!o) setDialog(null); }}
                    onSave={saveQuest}
                    onStatus={setStatus}
                    onDelete={removeQuest}
                    maps={openQuest ? maps.filter(m => m.questIds.includes(openQuest.id)).map(m => ({ id: m.id, name: m.name })) : []}
                    onOpenMap={onOpenMap ? mapId => { const questId = openQuest?.id; setDialog(null); onOpenMap(mapId, questId); } : undefined}
                />
            )}
        </div>
    );
}
