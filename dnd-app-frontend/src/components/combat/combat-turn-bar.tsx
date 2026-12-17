'use client';

import { BookOpenText, Check, Footprints, Minus, Plus, RotateCcw } from 'lucide-react';
import { MAX_EXTRA_TURN_ACTIONS, TURN_MOVE, labelText } from '@tavern/shared';
import type { Combat, CombatParticipant } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { TemplateIconView } from '@/components/templates/template-icon';
import type { CombatActions } from './use-combat-actions';
import { CombatPortrait, useParticipantName } from './combat-ui';

/**
 * Leiste „Dein Zug“ / „Zug: <Name>“ unten über der Karte: gemessener Weg und was in diesem Zug schon verbraucht ist.
 * Waffenangriffe und Zauber hakt der Server beim Würfeln ab, alles andere geht per Klick. Das Symbol daneben öffnet die Seite
 * „Im Kampf“ des Bogens (`onOpenSheet`). Abhaken darf man nur bei sich, der DM bei allen. Ist jemand anderes dran, stehen daneben die eigenen Aktionen,
 * die dann noch gehen (z. B. Reaktion). Bei Gegnern sehen Spieler nur den Namen (`budget` fehlt).
 */
export function CombatTurnBar({ onOpenSheet, combat, actions, onTable, isDm }: { onOpenSheet: (username: string) => void; combat: Combat; actions: CombatActions; onTable: boolean; isDm: boolean }) {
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
                        {current.username && (isDm || current.mine) && <SheetButton name={nameOf(current)} onClick={() => onOpenSheet(current.username!)} />}
                    </div>
                )}
                {showOwn && (
                    <div className="cb-turn-part is-own">
                        <span className="cb-turn-you">{t('You')}</span>
                        {anytime.map(a => <ActionChip key={a.key} action={a} p={own!} actions={actions} editable />)}
                        {own!.username && <SheetButton name={nameOf(own!)} onClick={() => onOpenSheet(own!.username!)} />}
                    </div>
                )}
            </section>
        </div>
    );
}

/** Seite „Im Kampf“ des Charakterbogens öffnen oder schließen. */
function SheetButton({ name, onClick }: { name: string; onClick: () => void }) {
    const { t } = useI18n();
    const label = t('What {{name}} can do', { name });
    return <button type="button" className="cb-action is-icon" onClick={onClick} title={label} aria-label={label} data-testid="combat-turn-options"><BookOpenText className="h-5 w-5" aria-hidden /></button>;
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
            {combat.actions.map(a => <ActionChip key={a.key} action={a} p={p} actions={actions} editable={editable} extras />)}
        </>
    );
}

/** Eine Aktion des Zugs. Klick nutzt sie, ist sie ganz verbraucht, wird sie wieder frei. `extras`: kleine Knöpfe für zusätzliche Aktionen. */
function ActionChip({ action, p, actions, editable, extras }: { action: Combat['actions'][number]; p: CombatParticipant; actions: CombatActions; editable: boolean; extras?: boolean }) {
    const { t, language } = useI18n();
    const used = !!p.budget?.used.includes(action.key);
    const use = p.budget?.uses.find(u => u.key === action.key);
    const max = use?.max ?? 1;
    const attacksLeft = use && use.attacks > 0 && use.attacks < use.attacksMax ? use.attacksMax - use.attacks : 0;
    const label = labelText(action.label, language) || action.key;
    const content = (
        <>
            {used ? <Check className="h-5 w-5 shrink-0" aria-hidden /> : action.key === TURN_MOVE ? <Footprints className="h-5 w-5 shrink-0" aria-hidden /> : <TemplateIconView icon={action.icon} className="h-5 w-5 shrink-0" />}
            <span>{label}</span>
            {use && max > 1 && <b className="cb-count" data-testid="combat-action-count">{max - use.used}/{max}</b>}
            {attacksLeft > 0 && <b className="cb-left" data-testid="combat-attacks-left">{t('{{n}} attack(s) left', { n: String(attacksLeft) })}</b>}
        </>
    );
    const common = { 'data-testid': 'combat-action', 'data-action': action.key, 'data-used': used, title: used ? t('{{name}}: used', { name: label }) : t('{{name}}: still free', { name: label }) };
    if (!editable) return <span className={cn('cb-action', used && 'is-used')} {...common}>{content}</span>;
    const button = (
        <button type="button" aria-pressed={used} disabled={actions.busy} onClick={() => void actions.spend(p.id, { action: action.key, used: !used })} className={cn('cb-action', used && 'is-used')} {...common}>
            {content}
        </button>
    );
    if (!extras || !use) return button;
    const extra = (change: 1 | -1) => void actions.spend(p.id, { action: action.key, extra: change });
    const more = t('One more this turn: {{name}}', { name: label });
    const less = t('One less this turn: {{name}}', { name: label });
    return (
        <span className="cb-group">
            {button}
            <span className="cb-extras">
                {max <= MAX_EXTRA_TURN_ACTIONS && <button type="button" disabled={actions.busy} onClick={() => extra(1)} title={more} aria-label={more} data-testid="combat-extra-add"><Plus aria-hidden /></button>}
                {max > 1 && <button type="button" disabled={actions.busy} onClick={() => extra(-1)} title={less} aria-label={less} data-testid="combat-extra-remove"><Minus aria-hidden /></button>}
            </span>
        </span>
    );
}
