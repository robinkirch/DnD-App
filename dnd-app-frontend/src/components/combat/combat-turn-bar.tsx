'use client';

import { Check, Footprints, RotateCcw } from 'lucide-react';
import { TURN_MOVE, labelText } from '@tavern/shared';
import type { Combat, CombatParticipant } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { TemplateIconView } from '@/components/templates/template-icon';
import type { CombatActions } from './use-combat-actions';
import { CombatPortrait, useParticipantName } from './combat-ui';

/**
 * Leiste „Dein Zug“ / „Zug: <Name>“ unten über der Karte: gemessener Weg und was in diesem Zug schon verbraucht ist.
 * Abhaken darf man nur bei sich, der DM bei allen. Ist jemand anderes dran, stehen daneben die eigenen Aktionen,
 * die dann noch gehen (z. B. Reaktion). Bei Gegnern sehen Spieler nur den Namen (`budget` fehlt).
 */
export function CombatTurnBar({ combat, actions, onTable, isDm }: { combat: Combat; actions: CombatActions; onTable: boolean; isDm: boolean }) {
    const { t } = useI18n();
    const nameOf = useParticipantName();
    const current = combat.participants.find(p => p.id === combat.currentId);
    const own = isDm ? undefined : combat.participants.find(p => p.mine && p.id !== combat.currentId && !p.defeated);
    const anytime = combat.actions.filter(a => a.anytime);
    const showOwn = !!own?.budget && anytime.length > 0;
    if (!current && !showOwn) return null;
    return (
        <div className={cn('cb-turn', onTable && 'is-table')}>
            <section aria-label={t('Turn')} className={cn('cb-turnbar', current?.mine && 'is-mine')} data-testid="combat-turn-bar" data-mine={!!current?.mine}>
                {current && (
                    <div className="cb-turn-part">
                        <CombatPortrait of={current} width={40} />
                        <b className="cb-turn-name font-headline">{current.mine ? t('Your turn') : t('Turn: {{name}}', { name: nameOf(current) })}</b>
                        {current.budget && <Budget combat={combat} p={current} actions={actions} editable={isDm || current.mine} />}
                    </div>
                )}
                {showOwn && (
                    <div className="cb-turn-part is-own">
                        <span className="cb-turn-you">{t('You')}</span>
                        {anytime.map(a => <ActionChip key={a.key} action={a} p={own!} actions={actions} editable />)}
                    </div>
                )}
            </section>
        </div>
    );
}

function Budget({ combat, p, actions, editable }: { combat: Combat; p: CombatParticipant; actions: CombatActions; editable: boolean }) {
    const { t, language } = useI18n();
    const { moved, speed, unit } = p.budget!;
    const meters = (value: number) => value.toLocaleString(language === 'en' ? 'en' : 'de', { maximumFractionDigits: 1 });
    return (
        <>
            {moved === null
                // Karte ohne Maßstab: Weg lässt sich nicht messen, also abhaken wie eine Aktion
                ? <ActionChip action={{ key: TURN_MOVE, label: t('Movement'), icon: null, anytime: false }} p={p} actions={actions} editable={editable} />
                : (
                    <span className={cn('cb-move', speed !== null && moved > speed && 'is-over')} data-testid="combat-move" data-moved={moved} data-speed={speed ?? ''}
                        title={t('Counted automatically when the figure is moved during its turn.')}>
                        <Footprints className="h-5 w-5 shrink-0" aria-hidden />
                        <span className="cb-move-text">
                            <span>{t('Movement')}</span>
                            <b>{meters(moved)}{speed !== null && ` / ${meters(speed)}`} {unit}</b>
                            {speed !== null && speed > 0 && <span aria-hidden className="cb-move-bar"><span style={{ width: `${Math.min(1, moved / speed) * 100}%` }} /></span>}
                        </span>
                        {editable && moved > 0 && (
                            <button type="button" disabled={actions.busy} onClick={() => void actions.spend(p.id, { resetMovement: true })} aria-label={t('Reset movement')} title={t('Reset movement')} data-testid="combat-move-reset">
                                <RotateCcw className="h-4 w-4" />
                            </button>
                        )}
                    </span>
                )}
            {combat.actions.map(a => <ActionChip key={a.key} action={a} p={p} actions={actions} editable={editable} />)}
        </>
    );
}

function ActionChip({ action, p, actions, editable }: { action: Combat['actions'][number]; p: CombatParticipant; actions: CombatActions; editable: boolean }) {
    const { t, language } = useI18n();
    const used = !!p.budget?.used.includes(action.key);
    const label = labelText(action.label, language) || action.key;
    const content = (
        <>
            {used ? <Check className="h-5 w-5 shrink-0" aria-hidden /> : action.key === TURN_MOVE ? <Footprints className="h-5 w-5 shrink-0" aria-hidden /> : <TemplateIconView icon={action.icon} className="h-5 w-5 shrink-0" />}
            <span>{label}</span>
        </>
    );
    const common = { 'data-testid': 'combat-action', 'data-action': action.key, 'data-used': used, title: used ? t('{{name}}: used', { name: label }) : t('{{name}}: still free', { name: label }) };
    if (!editable) return <span className={cn('cb-action', used && 'is-used')} {...common}>{content}</span>;
    return (
        <button type="button" aria-pressed={used} disabled={actions.busy} onClick={() => void actions.spend(p.id, { action: action.key, used: !used })} className={cn('cb-action', used && 'is-used')} {...common}>
            {content}
        </button>
    );
}
