'use client';

import { useEffect, useRef } from 'react';
import { ArrowRight, EyeOff, Flag, Undo2, UserPlus } from 'lucide-react';
import type { Combat, CombatParticipant } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import type { CombatActions } from './use-combat-actions';
import { CombatPortrait, HpBar } from './combat-ui';
import { ConditionRow } from './condition-badges';

/** So viele Zeilen der nächsten Runde stehen unter dem Trenner. */
const PREVIEW_NEXT_ROUND = 3;

/**
 * Laufender Kampf für den DM: Brett an der Wand links mit Trefferpunkten und Zuständen aller, unten die Steuerung.
 * Wer dran ist, steht groß in Gold; ein Trenner leitet die nächste Runde ein. Klick auf eine Zeile wählt die Figur aus (Menü an der Figur).
 */
export function CombatBoard({ combat, actions, onTable, onSelect, onAdd, onEnd, className }: {
    combat: Combat;
    actions: CombatActions;
    /** Am Kartentisch füllt das Brett (ab `lg`) die linke Seite. */
    onTable: boolean;
    onSelect: (participant: CombatParticipant) => void;
    onAdd: () => void;
    onEnd: () => void;
    className?: string;
}) {
    const { t } = useI18n();
    const list = useRef<HTMLOListElement>(null);
    // Wer dran ist, bleibt im Blick (nur die Liste scrollen, nicht die Seite)
    useEffect(() => {
        const box = list.current;
        const now = box?.querySelector<HTMLElement>('[data-turn="current"]');
        if (!box || !now) return;
        const offset = now.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
        box.scrollTo({ top: Math.max(0, offset - box.clientHeight * 0.35), behavior: 'smooth' });
    }, [combat.currentId, combat.round]);

    const alive = combat.participants.filter(p => !p.defeated);
    return (
        <aside aria-label={t('Combat')} className={cn('cb-board', onTable && 'is-table', className)} data-testid="combat-board" data-round={combat.round}>
            <header>
                <h3 className="font-headline font-bold">{t('Combat')}</h3>
                <div className="cb-pill"><span>{t('combat_round')}</span><b className="font-headline" data-testid="combat-round">{combat.round}</b></div>
            </header>
            <ol ref={list}>
                {combat.participants.map(p => <Row key={p.id} p={p} onSelect={onSelect} />)}
                <li role="separator" aria-label={t('Round {{n}} begins', { n: combat.round + 1 })} className="cb-next-round"><span className="font-headline font-bold">{t('combat_round')} {combat.round + 1}</span></li>
                {alive.slice(0, PREVIEW_NEXT_ROUND).map(p => <Row key={`next-${p.id}`} p={p} preview onSelect={onSelect} />)}
            </ol>
            <footer>
                <div className="cb-tools">
                    <button type="button" className="cb-tool" disabled={actions.busy} onClick={() => void actions.turn(combat, 'back')} aria-label={t('One turn back')} title={t('One turn back')} data-testid="combat-back"><Undo2 className="h-5 w-5" /></button>
                    <button type="button" className="cb-tool" onClick={onAdd} aria-label={t('Add participants')} title={t('Add participants')} data-testid="combat-add"><UserPlus className="h-5 w-5" /></button>
                    <button type="button" className="cb-tool" onClick={onEnd} aria-label={t('End combat')} title={t('End combat')} data-testid="combat-end"><Flag className="h-5 w-5" /></button>
                </div>
                <button type="button" className="cb-next" disabled={actions.busy} onClick={() => void actions.turn(combat)} data-testid="combat-next">
                    {t('Next turn')}<ArrowRight className="h-5 w-5" />
                </button>
            </footer>
        </aside>
    );
}

function Row({ p, preview = false, onSelect }: { p: CombatParticipant; preview?: boolean; onSelect: (participant: CombatParticipant) => void }) {
    const { t } = useI18n();
    const now = !preview && p.turn === 'current';
    const past = !preview && p.turn === 'done';
    return (
        <li className={cn('cb-row', past && 'is-past', now && 'is-now')} aria-current={now || undefined}
            {...(preview ? {} : { 'data-testid': 'combat-row', 'data-turn': p.turn, 'data-name': p.name, 'data-defeated': p.defeated })}>
            <button type="button" onClick={() => onSelect(p)} title={t('Show on the map')}>
                <CombatPortrait of={p} width={now ? 84 : 44} className={p.hidden ? 'opacity-60' : undefined} />
                <span className="cb-who">
                    <b className={cn(now && 'font-headline', p.defeated && 'line-through')}>{p.name}</b>
                    {!preview && p.hp && !p.defeated && (
                        <span className={cn('flex gap-x-2', now ? 'flex-col gap-y-1' : 'items-center')}>
                            <HpBar hp={p.hp} width={now ? 120 : 64} height={now ? 9 : 7} />
                            <span className="text-[13px] font-semibold leading-tight">{p.hp.current}{p.hp.temp > 0 && ` + ${p.hp.temp}`} / {p.hp.max}</span>
                        </span>
                    )}
                    {!preview && p.defeated && <small>{t('combat_health_down')}</small>}
                    {!preview && <ConditionRow conditions={p.conditions} size={now ? 26 : 21} slots={5} />}
                </span>
                {p.hidden && <span title={t('Hidden from players')} aria-label={t('Hidden from players')}><EyeOff className="h-4 w-4" /></span>}
                <span className="cb-ini font-headline font-bold">{p.initiative ?? '–'}</span>
            </button>
        </li>
    );
}
