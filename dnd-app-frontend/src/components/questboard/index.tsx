'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Link2, Map as MapIcon, Plus, ScrollText, Trash2 } from 'lucide-react';
import type { Quest, Questboard } from '@/lib/types';
import { queryKeys, useInvalidate, useMaps, useQuestboards } from '@/lib/queries';
import { addQuest, addQuestBoard, deleteQuest, deleteQuestboard, setQuestBoardHidden, updateMap, updateQuest } from '@/lib/data-service';
import { errorText } from '@/lib/api-error';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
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
    /** DM der Kampagne (verknüpft Karten mit Brettern, verbirgt Bretter und Aushänge). */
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
 * Verbergen darf nur der DM (Auge am Reiter, Schalter im Aushang); Spieler bekommen Verborgenes vom Server gar nicht.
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
    const [newBoardHidden, setNewBoardHidden] = useState(false);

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
            const created = await addQuestBoard(campaignId, { cityName: name, ...(isDm && newBoardHidden ? { hidden: true } : {}) });
            await refresh();
            setBoardId(created.id);
            setNewBoardName('');
            setNewBoardHidden(false);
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

    const toggleBoardHidden = async (target: Questboard) => {
        const hidden = !target.hidden;
        try {
            await setQuestBoardHidden(campaignId, target.id, hidden);
            await refresh();
            toast({ title: t('Success'), description: t(hidden ? 'Questboard ({{0}}) is hidden from players' : 'Questboard ({{0}}) is visible to players', { 0: target.cityName }) });
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        }
    };

    const saveQuest = async (draft: QuestDraft): Promise<boolean> => {
        try {
            if (openQuest) {
                await updateQuest(campaignId, openQuest.questBoardId, questPayload({ ...openQuest, ...draft, hidden: isDm ? draft.hidden : undefined }));
                toast({ title: t('Quest updated'), description: t('Quest was changed successfully') });
            } else if (board) {
                await addQuest(campaignId, board.id, { ...draft, hidden: isDm ? draft.hidden : undefined, questBoardId: board.id, status: 'none' } as Quest);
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

    /** Nur DM: Aushang verbergen oder aufdecken (ohne Formular). */
    const setQuestHidden = async (hidden: boolean) => {
        if (!openQuest) return;
        try {
            await updateQuest(campaignId, openQuest.questBoardId, questPayload({ ...openQuest, hidden }));
            await refresh();
            toast({ title: t('Success'), description: t(hidden ? 'The notice is hidden from players' : 'The notice is now visible to players') });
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
        return <div className="cr-plain text-center">{t('Load Quest information')}…</div>;
    }

    const linkedMaps = board && onOpenMap ? maps.filter(m => m.questBoardIds.includes(board.id)) : [];
    const quests = (board?.quests ?? []).filter(q => filter === 'all' || (q.status ?? 'none') === filter).sort(byBoardOrder);
    const count = (f: Filter) => (board?.quests ?? []).filter(q => f === 'all' || (q.status ?? 'none') === f).length;
    const openCount = (b: Questboard) => b.quests.filter(q => q.status === 'none' || q.status === 'accepted' || !q.status).length;

    return (
        <div className="qb-root">
            {confirmDialog}

            <div className="mb-3 flex flex-wrap items-center gap-2">
                <div className="cr-subs flex-wrap" role="tablist" aria-label={t('Questboards')}>
                    {boards.map(b => (
                        <span key={b.id} className="qb-tabbox" data-hidden={b.hidden ? '' : undefined}>
                            <button type="button" role="tab" aria-selected={b.id === board?.id} data-state={b.id === board?.id ? 'active' : undefined} onClick={() => setBoardId(b.id)}
                                className="cr-tab" data-testid="qb-board-tab" data-board-name={b.cityName} data-hidden={b.hidden ? '' : undefined}>
                                {b.hidden && <EyeOff className="h-4 w-4" aria-label={t('Hidden from players')} />}
                                {b.cityName} <span className="text-sm">{openCount(b)}</span>
                            </button>
                            {isDm && (
                                <button type="button" className="qb-eye" onClick={() => void toggleBoardHidden(b)} data-testid="qb-board-visibility" data-hidden={b.hidden ? '' : undefined}
                                    aria-label={`${b.hidden ? t('Reveal to players') : t('Hide from players')}: ${b.cityName}`} title={b.hidden ? t('Reveal to players') : t('Hide from players')}>
                                    {b.hidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                </button>
                            )}
                        </span>
                    ))}
                </div>
                {newBoardOpen ? (
                    <form onSubmit={addBoard} className="flex flex-wrap items-center gap-2">
                        <Input autoFocus value={newBoardName} onChange={e => setNewBoardName(e.target.value)} className="w-56"
                            placeholder={t('Name of the city or region (e.g. Waterdeep)...')} aria-label={t('Name of the city or region (e.g. Waterdeep)...')} />
                        {isDm && (
                            <label className="flex items-center gap-1.5 text-sm" title={t('Only you see the board until you reveal it.')}>
                                <input type="checkbox" checked={newBoardHidden} onChange={e => setNewBoardHidden(e.target.checked)} data-testid="qb-new-board-hidden" />
                                {t('Create hidden')}
                            </label>
                        )}
                        <Button type="submit" className="cr-btn">{t('Create')}</Button>
                        <Button type="button" className="cr-btn" onClick={() => setNewBoardOpen(false)}>{t('Cancel')}</Button>
                    </form>
                ) : <Button type="button" className="cr-btn" onClick={() => setNewBoardOpen(true)}><Plus className="h-4 w-4" />{t('New Board')}</Button>}
            </div>

            {board ? (<>
                <section className="cr-pan cr-gap"><div className="cr-in flex flex-wrap items-center gap-x-5 gap-y-2">
                    <div className="cr-seg" role="group" aria-label={t('Status')}>
                        {([['all', t('All')], ['none', t('Open')], ['accepted', t('Accepted')], ['done', t('Done')]] as [Filter, string][]).map(([key, label]) => (
                            <button key={key} type="button" aria-pressed={filter === key} onClick={() => setFilter(key)}>{label} <span className="text-sm tabular-nums">{count(key)}</span></button>
                        ))}
                    </div>
                    <div className="flex min-w-0 flex-1 basis-72 flex-wrap items-center gap-2" data-testid="my-quests">
                        <b>{t('My quests')}:</b>
                        {mine.length === 0 && <span>{t('You have not accepted any quest.')}</span>}
                        {mine.map(({ quest, town }) => (
                            <button key={quest.id} type="button" onClick={() => setDialog({ questId: quest.id, editing: false })} className="cr-chip hover:bg-accent">{quest.name} · {town}</button>
                        ))}
                    </div>
                    {maps.length > 0 && (linkedMaps.length > 0 || isDm) && (
                        <div className="flex flex-wrap items-center gap-2" data-testid="qb-maps">
                            <MapIcon className="h-5 w-5" aria-label={t('Maps')} />
                            {linkedMaps.length === 0 && <span>{t('No map linked yet.')}</span>}
                            {linkedMaps.map(m => (
                                <button key={m.id} type="button" onClick={() => onOpenMap?.(m.id)} data-testid="qb-map-link" data-map-name={m.name} className="cr-chip hover:bg-accent">{m.name}</button>
                            ))}
                            {isDm && (
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button variant="outline" size="sm" data-testid="qb-link-maps"><Link2 className="mr-1 h-4 w-4" />{t('Link maps')}</Button>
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
                    <Button variant="outline" size="icon" className="h-9 w-9" onClick={() => removeBoard(board)} aria-label={`${t('Delete Questboard')}: ${board.cityName}`} title={t('Delete Questboard')}><Trash2 className="h-4 w-4" /></Button>
                </div></section>

                {/* Schwarzes Brett: Dach, zwei Pfosten, Bretterwand, das Ortsschild hängt an Ketten */}
                {board.hidden && (
                    <p className="qb-hidden-note" data-testid="qb-board-hidden-note"><EyeOff className="h-4 w-4" />{t('Only you see this board. Players see it once you reveal it.')}</p>
                )}
                <div className="qb-stand" data-hidden={board.hidden ? '' : undefined}>
                    <div className="qb-roof" aria-hidden="true" />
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
                </div>
            </>) : (
                <div className="cr-plain p-16 text-center">
                    <ScrollText className="mx-auto mb-4" size={56} />
                    <p className="text-xl">{t('No quest boards available')}</p>
                    <Button onClick={() => setNewBoardOpen(true)} variant="link" className="mt-2">{t('Set up the first questboard')}</Button>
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
                    isDm={isDm}
                    onHidden={setQuestHidden}
                    maps={openQuest ? maps.filter(m => m.questIds.includes(openQuest.id)).map(m => ({ id: m.id, name: m.name })) : []}
                    onOpenMap={onOpenMap ? mapId => { const questId = openQuest?.id; setDialog(null); onOpenMap(mapId, questId); } : undefined}
                />
            )}
        </div>
    );
}
