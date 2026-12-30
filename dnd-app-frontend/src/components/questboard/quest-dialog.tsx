'use client';

import { useState, type CSSProperties, type FormEvent } from 'react';
import { Ban, CircleCheck, Coins, EyeOff, Hand, MapPin, Pencil, Pin, Save, Trash2, Undo2 } from 'lucide-react';
import type { Quest } from '@/lib/types';
import { QUEST_TYPES } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { SEAL_COLOR, type QuestStatus, type QuestType } from './visuals';
import { SEAL_ICON, TakerAvatar, useQuestLabels } from './quest-note';

export type QuestDraft = Pick<Quest, 'name' | 'description' | 'reward' | 'type' | 'hidden'>;

interface Props {
    /** Quest zum Ansehen/Bearbeiten; null = neuer Aushang. */
    quest: Quest | null;
    boardName: string;
    /** Startet direkt im Formular (neu oder „Bearbeiten“). */
    editing: boolean;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSave: (draft: QuestDraft) => Promise<boolean>;
    onStatus: (status: QuestStatus) => Promise<void>;
    onDelete: () => Promise<void>;
    /** Karten, auf denen der Aushang markiert ist. */
    maps?: { id: string; name: string }[];
    onOpenMap?: (mapId: string) => void;
    /** DM: darf den Aushang für Spieler verbergen. */
    isDm?: boolean;
    /** DM: Aushang sofort verbergen oder aufdecken (Ansicht ohne Formular). */
    onHidden?: (hidden: boolean) => Promise<void>;
}

/** Schalter „Für Spieler sichtbar“ (nur DM), oben im Aushang. */
function VisibilityBar({ visible, busy, onChange }: { visible: boolean; busy?: boolean; onChange: (visible: boolean) => void }) {
    const { t } = useI18n();
    return (
        <div className="qb-visibility" data-visible={visible ? '' : undefined} data-testid="quest-visibility">
            <span className="flex items-center gap-2">
                {!visible && <EyeOff className="h-4 w-4" />}
                <span>
                    <b>{t('Visible to players')}</b>
                    {!visible && <small className="block">{t('Only you see this notice.')}</small>}
                </span>
            </span>
            <button type="button" role="switch" aria-checked={visible} aria-label={t('Visible to players')} disabled={busy}
                className="qb-switch" data-testid="quest-visible-switch" onClick={() => onChange(!visible)} />
        </div>
    );
}

const BTN = 'inline-flex items-center gap-1.5 rounded px-3.5 py-2 text-sm font-bold text-white transition-opacity disabled:opacity-50';

/** Großer Pergament-Dialog: kompletter Aushang mit allen Aktionen (auch auf Touch-Geräten) bzw. Formular. */
export function QuestDialog({ quest, boardName, editing, open, onOpenChange, onSave, onStatus, onDelete, maps = [], onOpenMap, isDm = false, onHidden }: Props) {
    const { t } = useI18n();
    const labels = useQuestLabels();
    const [mode, setMode] = useState<'view' | 'edit'>(editing || !quest ? 'edit' : 'view');
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [busy, setBusy] = useState(false);
    const [draft, setDraft] = useState<QuestDraft>({
        name: quest?.name ?? '', description: quest?.description ?? '', reward: quest?.reward ?? '', type: quest?.type ?? 'guild', hidden: quest?.hidden ?? false,
    });

    const type = (mode === 'edit' ? draft.type : quest?.type) ?? 'guild';
    const status = quest?.status ?? 'none';
    const Icon = SEAL_ICON[type];

    const act = async (fn: () => Promise<unknown>) => {
        setBusy(true);
        try { await fn(); } finally { setBusy(false); }
    };

    const submit = async (e: FormEvent, override?: Partial<QuestDraft>) => {
        e.preventDefault();
        if (!draft.name.trim()) return;
        setBusy(true);
        const next = { ...draft, ...override, name: draft.name.trim() };
        if (override) setDraft(next);
        const ok = await onSave(next);
        setBusy(false);
        if (ok && quest) setMode('view');
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="qb-scroll qb-paper block">
                <span className="qb-seal absolute" style={{ '--seal': SEAL_COLOR[type] } as CSSProperties} aria-hidden="true">
                    <Icon size={20} strokeWidth={2} />
                </span>

                {mode === 'view' && quest ? (
                    <>
                        {isDm && onHidden && <VisibilityBar visible={!quest.hidden} busy={busy} onChange={visible => act(() => onHidden(!visible))} />}
                        <span className="qb-kind">{labels.type(type)} · {boardName}</span>
                        <DialogTitle className="font-headline text-2xl md:text-3xl pr-14 mt-1">{quest.name}</DialogTitle>
                        <DialogDescription asChild>
                            <div className="my-4 whitespace-pre-line text-[15.5px] leading-relaxed text-[color:var(--qb-ink)]">
                                {quest.description || <i>{t('No description.')}</i>}
                            </div>
                        </DialogDescription>
                        {quest.reward && (
                            <div className="flex items-center gap-2.5 border-y border-dashed border-[hsl(25_30%_40%/.5)] py-2.5 font-bold">
                                <Coins className="h-5 w-5 shrink-0" /> <span>{quest.reward} <small className="font-normal text-[color:var(--qb-ink-soft)]">{t('Reward')}</small></span>
                            </div>
                        )}
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" data-testid="quest-status">
                            {t('Status')}: <b>{labels.status(status)}</b>
                            {quest.acceptedBy && (status === 'accepted' || status === 'done') && (
                                <span className="inline-flex items-center gap-1.5">· <TakerAvatar person={quest.acceptedBy} /> {quest.acceptedBy.name}</span>
                            )}
                        </div>

                        {onOpenMap && maps.length > 0 && (
                            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" data-testid="quest-maps">
                                {maps.map(m => (
                                    <button key={m.id} type="button" onClick={() => onOpenMap(m.id)} data-testid="quest-show-on-map"
                                        className="inline-flex items-center gap-1.5 rounded-full border border-current px-3 py-0.5 font-bold hover:bg-[hsl(25_30%_40%/.12)]">
                                        <MapPin className="h-4 w-4" />{t('Show on map: {{name}}', { name: m.name })}
                                    </button>
                                ))}
                            </div>
                        )}

                        <div className="mt-5 flex flex-wrap gap-2">
                            {status === 'none' && <>
                                <button className={cn(BTN, 'bg-[var(--qb-stamp-green)]')} disabled={busy} onClick={() => act(() => onStatus('accepted'))}><Hand className="h-4 w-4" />{t('Accept')}</button>
                                <button className={cn(BTN, 'bg-[var(--qb-stamp-red)]')} disabled={busy} onClick={() => act(() => onStatus('declined'))}><Ban className="h-4 w-4" />{t('Decline')}</button>
                            </>}
                            {status === 'accepted' && <>
                                <button className={cn(BTN, 'bg-[hsl(150_55%_22%)]')} disabled={busy} onClick={() => act(() => onStatus('done'))}><CircleCheck className="h-4 w-4" />{t('Mark as done')}</button>
                                <button className={cn(BTN, 'bg-[hsl(25_20%_35%)]')} disabled={busy} onClick={() => act(() => onStatus('none'))}><Undo2 className="h-4 w-4" />{t('Give back')}</button>
                            </>}
                            {status === 'done' && <button className={cn(BTN, 'bg-[hsl(214_40%_38%)]')} disabled={busy} onClick={() => act(() => onStatus('accepted'))}><Undo2 className="h-4 w-4" />{t('Reopen')}</button>}
                            {status === 'declined' && <button className={cn(BTN, 'bg-[hsl(214_40%_38%)]')} disabled={busy} onClick={() => act(() => onStatus('none'))}><Undo2 className="h-4 w-4" />{t('Post again')}</button>}
                            <button className={cn(BTN, 'bg-[hsl(25_20%_35%)]')} disabled={busy} onClick={() => setMode('edit')}><Pencil className="h-4 w-4" />{t('Edit')}</button>
                            <button className={cn(BTN, 'ml-auto border border-current bg-transparent text-[color:var(--qb-stamp-red)]')} disabled={busy} onClick={() => setConfirmDelete(true)}>
                                <Trash2 className="h-4 w-4" />{t('Delete')}
                            </button>
                        </div>
                        {confirmDelete && (
                            <div className="mt-3 flex flex-wrap items-center gap-2 text-sm" role="alert">
                                {t('Tear down this notice?')}
                                <button className={cn(BTN, 'bg-[var(--qb-stamp-red)]')} disabled={busy} onClick={() => act(onDelete)}>{t('Yes, delete')}</button>
                                <button className={cn(BTN, 'bg-[hsl(25_20%_35%)]')} onClick={() => setConfirmDelete(false)}>{t('Keep')}</button>
                            </div>
                        )}
                    </>
                ) : (
                    <form onSubmit={submit} className="grid gap-3">
                        <DialogTitle className="font-headline text-2xl pr-14">{quest ? t('Edit notice') : t('New notice')}</DialogTitle>
                        <DialogDescription className="sr-only">{boardName}</DialogDescription>
                        {isDm && <VisibilityBar visible={!draft.hidden} onChange={visible => setDraft({ ...draft, hidden: !visible })} />}
                        <div className="qb-field grid gap-1">
                            <label htmlFor="qb-name" className="text-xs font-bold uppercase tracking-wider text-[color:var(--qb-ink-soft)]">{t('Title')}</label>
                            <input id="qb-name" required maxLength={255} value={draft.name} onChange={e => setDraft({ ...draft, name: e.target.value })}
                                placeholder={t('e.g. The rats in the cellar...')} className="rounded px-3 py-2" />
                        </div>
                        <div className="grid gap-1">
                            <span className="text-xs font-bold uppercase tracking-wider text-[color:var(--qb-ink-soft)]">{t('Type')}</span>
                            <div className="qb-typepick flex flex-wrap gap-2" role="group" aria-label={t('Type')}>
                                {QUEST_TYPES.map(k => (
                                    <button key={k} type="button" aria-pressed={draft.type === k} onClick={() => setDraft({ ...draft, type: k as QuestType })}
                                        className="inline-flex items-center gap-1.5 rounded-full py-1 pl-1.5 pr-3 text-[13px]">
                                        <span className="inline-block h-3.5 w-3.5 rounded-full" style={{ background: SEAL_COLOR[k as QuestType] }} />{labels.type(k as QuestType)}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="qb-field grid gap-1">
                            <label htmlFor="qb-desc" className="text-xs font-bold uppercase tracking-wider text-[color:var(--qb-ink-soft)]">{t('Description')}</label>
                            <textarea id="qb-desc" rows={4} value={draft.description ?? ''} onChange={e => setDraft({ ...draft, description: e.target.value })}
                                placeholder={t('What needs to be done? Who is the client?')} className="rounded px-3 py-2 resize-y" />
                        </div>
                        <div className="qb-field grid gap-1">
                            <label htmlFor="qb-reward" className="text-xs font-bold uppercase tracking-wider text-[color:var(--qb-ink-soft)]">{t('Reward')}</label>
                            <input id="qb-reward" maxLength={150} value={draft.reward ?? ''} onChange={e => setDraft({ ...draft, reward: e.target.value })}
                                placeholder={t('Gold, items or fame...')} className="rounded px-3 py-2" />
                        </div>
                        <div className="mt-2 flex flex-wrap gap-2">
                            {isDm && draft.hidden ? <>
                                <button type="button" className={cn(BTN, 'bg-[var(--qb-stamp-green)]')} disabled={busy || !draft.name.trim()} data-testid="quest-post-now"
                                    onClick={e => void submit(e, { hidden: false })}><Pin className="h-4 w-4" />{t('Post now')}</button>
                                <button type="submit" className={cn(BTN, 'bg-[hsl(25_20%_35%)]')} disabled={busy || !draft.name.trim()} data-testid="quest-save-hidden"><Save className="h-4 w-4" />{t('Save')}</button>
                            </> : <button type="submit" className={cn(BTN, 'bg-[var(--qb-stamp-green)]')} disabled={busy || !draft.name.trim()}><Pin className="h-4 w-4" />{t('Pin to board')}</button>}
                            <button type="button" className={cn(BTN, 'bg-[hsl(25_20%_35%)]')} onClick={() => quest ? setMode('view') : onOpenChange(false)}>{t('Cancel')}</button>
                        </div>
                    </form>
                )}
            </DialogContent>
        </Dialog>
    );
}
