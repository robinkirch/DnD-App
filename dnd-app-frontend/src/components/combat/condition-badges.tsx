'use client';

import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import './combat.css';

/**
 * Zustände als runde Abzeichen (Symbol in der Farbe des Zustands): am Rand der Figur auf der Karte, in der Reihenfolge und im Brett.
 * Gespeichert ist nur der Text; bekannte Namen (deutsch oder englisch) bekommen ihr Symbol, selbst eingetippte den Anfangsbuchstaben.
 * Symbole `public/combat/conditions/<icon>.svg` von game-icons.net (Lorc, Delapouite, sbed; CC BY 3.0).
 */
interface ConditionLook { label: TranslationKey; icon: string; color: string; names: string[] }

export const CONDITIONS: ConditionLook[] = [
    { label: 'condition_prone', icon: 'prone', color: '#7a5230', names: ['liegend', 'prone'] },
    { label: 'condition_poisoned', icon: 'poisoned', color: '#3f7a2a', names: ['vergiftet', 'poisoned'] },
    { label: 'condition_blinded', icon: 'blinded', color: '#3d4658', names: ['blind', 'geblendet', 'blinded'] },
    { label: 'condition_stunned', icon: 'stunned', color: '#a86a08', names: ['betäubt', 'stunned'] },
    { label: 'condition_paralyzed', icon: 'paralyzed', color: '#8a6a00', names: ['gelähmt', 'paralyzed'] },
    { label: 'condition_frightened', icon: 'frightened', color: '#6a3a8c', names: ['verängstigt', 'frightened'] },
    { label: 'condition_charmed', icon: 'charmed', color: '#b03468', names: ['bezaubert', 'charmed'] },
    { label: 'condition_grappled', icon: 'grappled', color: '#a3432a', names: ['gepackt', 'grappled'] },
    { label: 'condition_restrained', icon: 'restrained', color: '#5c5248', names: ['festgesetzt', 'restrained'] },
    { label: 'condition_invisible', icon: 'invisible', color: '#3a7486', names: ['unsichtbar', 'invisible'] },
    { label: 'condition_concentrating', icon: 'concentrating', color: '#2f5fa0', names: ['konzentriert', 'konzentration', 'concentrating', 'concentration'] },
];
const BY_NAME = new Map(CONDITIONS.flatMap(look => look.names.map(name => [name, look] as const)));
const lookOf = (name: string) => BY_NAME.get(name.trim().toLowerCase());

/** Name eines Zustands in der Sprache des Betrachters; selbst eingetippte bleiben, wie sie sind. */
export function useConditionName() {
    const { t } = useI18n();
    return (name: string) => { const look = lookOf(name); return look ? t(look.label) : name; };
}

/** Passt nicht alles in `slots` Plätze, steht im letzten „+N“. */
function fit(conditions: string[], slots: number) {
    const shown = conditions.length > slots ? conditions.slice(0, slots - 1) : conditions;
    return { shown, rest: conditions.length - shown.length };
}

export function ConditionBadge({ name, size, className, style }: { name: string; size: number; className?: string; style?: React.CSSProperties }) {
    const label = useConditionName()(name);
    const look = lookOf(name);
    const url = look && `url(/combat/conditions/${look.icon}.svg)`;
    return (
        <span role="img" aria-label={label} title={label} className={cn('cb-cond', className)} data-testid="condition-badge" data-condition={look?.icon ?? 'custom'}
            style={{ width: size, height: size, fontSize: size * 0.56, borderWidth: Math.max(1, size * 0.07), background: look?.color ?? '#4a3527', ...style }}>
            {url ? <span className="cb-cond-icon" style={{ maskImage: url, WebkitMaskImage: url }} /> : label.slice(0, 1).toUpperCase()}
        </span>
    );
}

function MoreBadge({ names, size, style }: { names: string[]; size: number; style?: React.CSSProperties }) {
    const label = names.join(', ');
    return (
        <span role="img" aria-label={label} title={label} className="cb-cond is-more" data-testid="condition-more"
            style={{ width: size, height: size, fontSize: size * 0.48, borderWidth: Math.max(1, size * 0.07), ...style }}>+{names.length}</span>
    );
}

/** Abzeichen nebeneinander (Schilder, Brett). */
export function ConditionRow({ conditions, size, slots }: { conditions: string[]; size: number; slots: number }) {
    const nameOf = useConditionName();
    const { shown, rest } = fit(conditions, slots);
    if (shown.length === 0) return null;
    return (
        <span className="cb-conds" data-testid="condition-row">
            {shown.map(name => <ConditionBadge key={name} name={name} size={size} />)}
            {rest > 0 && <MoreBadge names={conditions.slice(shown.length).map(nameOf)} size={size} />}
        </span>
    );
}

/** Höchstens so viele Abzeichen am Rand einer Figur. */
const TOKEN_SLOTS = 3;
/** Erstes Abzeichen oben links (Grad, 0 = rechts, im Uhrzeigersinn); rechts oben sitzen die Bilder derer, die die Figur ausgewählt haben. */
const TOKEN_START = 215;

/** Abzeichen am linken Rand einer Figur mit Durchmesser `size`, von oben nach unten. Das Elternelement ist so groß wie die Figur. */
export function TokenConditions({ conditions, size }: { conditions: string[]; size: number }) {
    const nameOf = useConditionName();
    const { shown, rest } = fit(conditions, TOKEN_SLOTS);
    const badge = Math.max(12, Math.min(40, size * 0.42));
    const step = (badge * 1.02) / (size / 2);
    const place = (index: number): React.CSSProperties => {
        const angle = (TOKEN_START * Math.PI) / 180 - index * step;
        return { position: 'absolute', left: size / 2 + (Math.cos(angle) * size) / 2 - badge / 2, top: size / 2 + (Math.sin(angle) * size) / 2 - badge / 2 };
    };
    return (
        <>
            {shown.map((name, i) => <ConditionBadge key={name} name={name} size={badge} style={place(i)} />)}
            {rest > 0 && <MoreBadge names={conditions.slice(shown.length).map(nameOf)} size={badge} style={place(shown.length)} />}
        </>
    );
}
