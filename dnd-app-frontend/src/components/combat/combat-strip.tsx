'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Dices } from 'lucide-react';
import type { Combat, CombatParticipant } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import type { CombatActions } from './use-combat-actions';
import { ConditionRow, useConditionName } from './condition-badges';
import { Chains, CombatPortrait, HEALTH_LABELS, HpBar, useParticipantName } from './combat-ui';

/** So viele Schilder der nächsten Runde hängen hinter dem Wimpel. */
const PREVIEW_NEXT_ROUND = 4;

/**
 * Kampf für Spieler (beide Phasen): Schilder am Balken über der Karte. Links die Runde, in der Mitte die Reihenfolge (wer dran ist,
 * größer), danach der Wimpel „Runde N+1“ und der Anfang der nächsten Runde. „Zug beenden“ gibt es nur im eigenen Zug.
 * Von anderen gibt es nur Worte statt Zahlen, Gegner im Nebel heißen „Unbekannt“.
 */
export function CombatStrip({ combat, actions, onTable, onSelect }: {
    combat: Combat;
    actions: CombatActions;
    /** Am Kartentisch schwebt der Balken (ab `lg`) über der Karte. */
    onTable: boolean;
    onSelect: (participant: CombatParticipant) => void;
}) {
    const { t } = useI18n();
    const order = useRef<HTMLDivElement>(null);
    const running = combat.phase === 'running';
    // Wer dran ist, bleibt im Blick (nur die Reihe scrollen, nicht die Seite)
    useEffect(() => {
        const box = order.current;
        const now = box?.querySelector<HTMLElement>('[data-turn="current"]');
        if (!box || !now) return;
        const offset = now.getBoundingClientRect().left - box.getBoundingClientRect().left + box.scrollLeft;
        box.scrollTo({ left: Math.max(0, offset - box.clientWidth * 0.25), behavior: 'smooth' });
    }, [combat.currentId, combat.round, combat.participants.length]);

    const soon = running ? combat.participants.filter(p => !p.defeated).slice(0, PREVIEW_NEXT_ROUND) : [];
    const myTurn = running && !!combat.participants.find(p => p.id === combat.currentId)?.mine;
    return (
        <section aria-label={t('Combat')} className={cn('cb-strip col-span-full', onTable && 'is-table')} data-testid="combat-strip" data-phase={combat.phase} data-round={combat.round}>
            <div className="cb-round">
                <Chains width={60} height={14} />
                {running
                    ? <div><span>{t('combat_round')}</span><b className="font-headline" data-testid="combat-round">{combat.round}</b></div>
                    : <div><span>{t('Initiative')}</span><b className="font-headline" style={{ fontSize: 32 }}>{combat.participants.filter(p => p.ready).length}/{combat.participants.length}</b></div>}
            </div>
            <div className="cb-order" ref={order}>
                {combat.participants.map(p => <Sign key={p.id} p={p} running={running} onSelect={onSelect} />)}
                {running && (
                    <div role="separator" aria-label={t('Round {{n}} begins', { n: combat.round + 1 })} className="cb-pennant">
                        <span>{t('combat_round')}</span><b className="font-headline">{combat.round + 1}</b>
                    </div>
                )}
                {soon.map(p => <Sign key={`next-${p.id}`} p={p} running soon onSelect={onSelect} />)}
            </div>
            {myTurn && (
                <div className="cb-controls">
                    <Chains width={190} height={14} />
                    <div>
                        <button type="button" className="cb-next" disabled={actions.busy} onClick={() => void actions.turn(combat)} data-testid="combat-end-turn">
                            {t('End turn')}<ArrowRight className="h-5 w-5" />
                        </button>
                    </div>
                </div>
            )}
        </section>
    );
}

function Sign({ p, running, soon = false, onSelect }: { p: CombatParticipant; running: boolean; soon?: boolean; onSelect: (participant: CombatParticipant) => void }) {
    const { t } = useI18n();
    const name = useParticipantName()(p);
    const conditionName = useConditionName();
    const now = running && !soon && p.turn === 'current';
    const width = now ? 108 : soon ? 62 : 74;
    return (
        <button type="button" onClick={() => onSelect(p)} title={[name, ...p.conditions.map(conditionName)].join(' · ')} aria-current={now || undefined}
            className={cn('cb-sign', now && 'is-now', soon && 'is-soon', p.mine && 'is-mine')}
            {...(soon ? {} : { 'data-testid': 'combat-sign', 'data-turn': p.turn, 'data-name': p.name, 'data-known': p.known, 'data-defeated': p.defeated })}>
            <Chains width={width - 24} />
            <span className="cb-pic">
                <CombatPortrait of={p} width={width} />
                <span className="cb-coin font-headline">{p.initiative ?? (p.ready ? '?' : '–')}</span>
            </span>
            <span className="cb-plate">
                <b className={cn(now && 'font-headline', p.defeated && 'line-through')}>{name}</b>
                {p.mine && !soon && <span className="font-bold leading-none">{t('This is you')}</span>}
                {!running && <span className="text-xs" style={{ whiteSpace: 'normal', lineHeight: 1.1, textAlign: 'center' }}>{p.ready ? t('has rolled') : t('waiting for the roll …')}</span>}
                {running && !soon && (p.defeated ? <small>{t('combat_health_down')}</small>
                    : p.hp ? <HpBar hp={p.hp} width={now ? 88 : 58} />
                    : p.health && <small>{t(HEALTH_LABELS[p.health])}</small>)}
                {now && p.hp && <span className="text-[13px] font-bold leading-none">{p.hp.current}{p.hp.temp > 0 && ` + ${p.hp.temp}`} / {p.hp.max} {t('combat_hp_short')}</span>}
                {!soon && <ConditionRow conditions={p.conditions} size={now ? 26 : 21} slots={now ? 4 : 3} />}
            </span>
        </button>
    );
}

/** Band „Du bist am Zug!“: erscheint einmal zu Beginn des eigenen Zugs und geht von allein. */
export function TurnRibbon({ combat, onTable }: { combat: Combat; onTable: boolean }) {
    const { t } = useI18n();
    const mine = combat.phase === 'running' && !!combat.participants.find(p => p.id === combat.currentId)?.mine;
    const key = mine ? `${combat.id}:${combat.round}:${combat.currentId}` : '';
    const [shown, setShown] = useState('');
    useEffect(() => { if (key) setShown(key); }, [key]);
    if (!key || shown !== key) return null;
    return (
        <div className={cn('cb-float', onTable && 'is-table')} role="status" data-testid="combat-your-turn">
            <div key={key} className="cb-ribbon" onAnimationEnd={() => setShown('')}><b className="font-headline">{t("It's your turn!")}</b></div>
        </div>
    );
}

/** Karte „Ein Kampf beginnt!“ für Spieler, die ihre Initiative noch würfeln müssen. */
export function RollInitiativeCard({ combat, actions, onTable }: { combat: Combat; actions: CombatActions; onTable: boolean }) {
    const { t } = useI18n();
    const mine = combat.participants.find(p => p.mine && !p.ready);
    if (!mine) return null;
    const bonus = mine.bonus === null ? '' : ` (${mine.bonus < 0 ? '−' : '+'}${Math.abs(mine.bonus)})`;
    return (
        <div className={cn('cb-float', onTable && 'is-table')}>
            <section aria-label={t('A fight begins!')} className="cb-paper w-full max-w-[400px] items-center text-center" data-testid="combat-roll-card">
                <CombatPortrait of={mine} width={72} />
                <h3 className="font-headline font-bold">{t('A fight begins!')}</h3>
                <p className="text-[15px] leading-snug">{t('Roll your initiative. Your bonus comes from the character sheet.')}</p>
                <button type="button" className="cb-cta w-full" style={{ minHeight: 56, fontSize: 18 }} disabled={actions.busy} onClick={() => void actions.roll(mine.id)} data-testid="combat-roll-own">
                    <Dices className="h-6 w-6" />{t('Roll initiative')}{bonus}
                </button>
            </section>
        </div>
    );
}
