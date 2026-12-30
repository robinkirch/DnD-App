'use client';

import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import './combat.css';

/**
 * Zustände als runde Abzeichen (Symbol in der Farbe des Zustands): am Rand der Figur auf der Karte, in der Reihenfolge und im Brett.
 * Gespeichert ist nur der Text; bekannte Namen (deutsch oder englisch) bekommen ihr Symbol, selbst eingetippte den Anfangsbuchstaben.
 * Ob ein Zustand positiv oder negativ ist, steht nur hier (Entscheidung des Users): bekannte Namen nach `tone`, selbst eingetippte
 * mit `+` vorn gelten als positiv (`POSITIVE_PREFIX`), alles andere als negativ. Auf der Figur links die negativen, rechts die positiven.
 * Symbole `public/combat/conditions/<icon>.svg` von game-icons.net (Lorc, Delapouite, sbed; CC BY 3.0).
 */
export type ConditionTone = 'negative' | 'positive';
interface ConditionLook { label: TranslationKey; icon: string; color: string; names: string[]; tone: ConditionTone }

const NEG = 'negative' as const;
const POS = 'positive' as const;
export const CONDITIONS: ConditionLook[] = [
    { label: 'condition_prone', icon: 'prone', color: '#7a5230', names: ['liegend', 'prone'], tone: NEG },
    { label: 'condition_poisoned', icon: 'poisoned', color: '#3f7a2a', names: ['vergiftet', 'poisoned'], tone: NEG },
    { label: 'condition_blinded', icon: 'blinded', color: '#3d4658', names: ['blind', 'geblendet', 'blinded'], tone: NEG },
    { label: 'condition_stunned', icon: 'stunned', color: '#a86a08', names: ['betäubt', 'stunned'], tone: NEG },
    { label: 'condition_paralyzed', icon: 'paralyzed', color: '#8a6a00', names: ['gelähmt', 'paralyzed'], tone: NEG },
    { label: 'condition_frightened', icon: 'frightened', color: '#6a3a8c', names: ['verängstigt', 'frightened'], tone: NEG },
    { label: 'condition_charmed', icon: 'charmed', color: '#b03468', names: ['bezaubert', 'charmed'], tone: NEG },
    { label: 'condition_grappled', icon: 'grappled', color: '#a3432a', names: ['gepackt', 'grappled'], tone: NEG },
    { label: 'condition_restrained', icon: 'restrained', color: '#5c5248', names: ['festgesetzt', 'restrained'], tone: NEG },
    // Positive: Grün- und Goldtöne, Rand golden (`is-good`)
    { label: 'condition_invisible', icon: 'invisible', color: '#2f7480', names: ['unsichtbar', 'invisible'], tone: POS },
    { label: 'condition_concentrating', icon: 'concentrating', color: '#2f6a8a', names: ['konzentriert', 'konzentration', 'concentrating', 'concentration'], tone: POS },
    { label: 'condition_blessed', icon: 'blessed', color: '#a07a12', names: ['gesegnet', 'segen', 'blessed', 'bless'], tone: POS },
    { label: 'condition_hasted', icon: 'hasted', color: '#2e7d55', names: ['beschleunigt', 'hast', 'hasted', 'haste'], tone: POS },
    { label: 'condition_inspired', icon: 'inspired', color: '#6b8a16', names: ['inspiriert', 'bardische inspiration', 'inspired', 'bardic inspiration'], tone: POS },
    { label: 'condition_dodging', icon: 'dodging', color: '#3d7d6a', names: ['ausweichend', 'ausweichen', 'dodging', 'dodge'], tone: POS },
    { label: 'condition_hidden', icon: 'hidden', color: '#4c6a32', names: ['versteckt', 'verstecken', 'hidden', 'hide'], tone: POS },
    { label: 'condition_raging', icon: 'raging', color: '#b0601a', names: ['kampfrausch', 'raging', 'rage'], tone: POS },
    { label: 'condition_heroism', icon: 'heroism', color: '#b8901a', names: ['heldenmut', 'heroism'], tone: POS },
    { label: 'condition_shield_of_faith', icon: 'shield-of-faith', color: '#3a7a44', names: ['schild des glaubens', 'shield of faith'], tone: POS },
    { label: 'condition_sanctuary', icon: 'sanctuary', color: '#9a8a2a', names: ['zuflucht', 'heiligtum', 'sanctuary'], tone: POS },
    { label: 'condition_enlarged', icon: 'enlarged', color: '#5c7a1e', names: ['vergrößert', 'vergrössert', 'vergroessert', 'enlarged', 'enlarge'], tone: POS },
    { label: 'condition_flying', icon: 'flying', color: '#2a8270', names: ['fliegend', 'fliegen', 'flying'], tone: POS },
    { label: 'condition_protected', icon: 'protected', color: '#82701a', names: ['schutz vor gut und böse', 'schutz vor gut und boese', 'protection from evil and good'], tone: POS },
];
/** Selbst eingetippte positive Zustände werden mit diesem Zeichen vorn gespeichert. */
export const POSITIVE_PREFIX = '+';
const BY_NAME = new Map(CONDITIONS.flatMap(look => look.names.map(name => [name, look] as const)));
const bare = (name: string) => { const text = name.trim(); return text.startsWith(POSITIVE_PREFIX) ? text.slice(POSITIVE_PREFIX.length).trim() : text; };
// Schlüssel aus Vorlagen schreiben Leerzeichen als „_“ (`schild_des_glaubens`)
const lookOf = (name: string) => { const key = bare(name).toLowerCase(); return BY_NAME.get(key) ?? BY_NAME.get(key.replace(/_/g, ' ')); };

/** Positiv oder negativ: bekannte nach der Liste, eigene nach dem `+` vorn, sonst negativ. */
export function conditionTone(name: string): ConditionTone {
    const look = lookOf(name);
    if (look) return look.tone;
    return name.trim().startsWith(POSITIVE_PREFIX) ? 'positive' : 'negative';
}
/** Bekannter Zustand (Name oder Schlüssel einer Vorlage, z. B. „Gesegnet“, „gesegnet“)? */
export const isKnownCondition = (name: string) => !!lookOf(name);

/** Erst die negativen, dann die positiven (Reihenfolge innerhalb bleibt). */
export function splitConditions(conditions: string[]) {
    const negative: string[] = []; const positive: string[] = [];
    for (const name of conditions) (conditionTone(name) === 'positive' ? positive : negative).push(name);
    return { negative, positive };
}

/** Name eines Zustands in der Sprache des Betrachters; selbst eingetippte bleiben, wie sie sind (ohne `+`). */
export function useConditionName() {
    const { t } = useI18n();
    return (name: string) => { const look = lookOf(name); return look ? t(look.label) : bare(name); };
}

/** Passt nicht alles in `slots` Plätze, steht im letzten „+N“. */
function fit(conditions: string[], slots: number) {
    const shown = conditions.length > slots ? conditions.slice(0, slots - 1) : conditions;
    return { shown, rest: conditions.length - shown.length };
}

export function ConditionBadge({ name, size, className, style }: { name: string; size: number; className?: string; style?: React.CSSProperties }) {
    const label = useConditionName()(name);
    const look = lookOf(name);
    const tone = conditionTone(name);
    const url = look && `url(/combat/conditions/${look.icon}.svg)`;
    return (
        <span role="img" aria-label={label} title={label} className={cn('cb-cond', tone === 'positive' && 'is-good', className)} data-testid="condition-badge" data-condition={look?.icon ?? 'custom'} data-tone={tone}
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

/**
 * Plätze für zwei Gruppen aufteilen: passt alles, bekommt jede so viele, wie sie hat; sonst die positiven höchstens die Hälfte
 * (mindestens einen), den Rest die negativen. Bleibt bei den negativen Platz frei, bekommen ihn die positiven.
 */
function share(negative: number, positive: number, slots: number) {
    if (negative + positive <= slots) return { neg: negative, pos: positive };
    if (!positive) return { neg: slots, pos: 0 };
    if (!negative) return { neg: 0, pos: slots };
    const pos = Math.max(1, Math.min(positive, slots - Math.min(negative, Math.ceil(slots / 2))));
    return { neg: slots - pos, pos };
}

function Group({ conditions, size, slots, tone }: { conditions: string[]; size: number; slots: number; tone: ConditionTone }) {
    const nameOf = useConditionName();
    const { shown, rest } = fit(conditions, slots);
    if (shown.length === 0) return null;
    return (
        <span className="cb-conds" data-testid="condition-group" data-tone={tone}>
            {shown.map(name => <ConditionBadge key={name} name={name} size={size} />)}
            {rest > 0 && <MoreBadge names={conditions.slice(shown.length).map(nameOf)} size={size} />}
        </span>
    );
}

/** Abzeichen nebeneinander (Schilder, Brett): erst die negativen, nach einem Abstand die positiven. */
export function ConditionRow({ conditions, size, slots }: { conditions: string[]; size: number; slots: number }) {
    const { negative, positive } = splitConditions(conditions);
    if (conditions.length === 0) return null;
    const { neg, pos } = share(negative.length, positive.length, slots);
    return (
        <span className="cb-conds cb-cond-groups" data-testid="condition-row">
            <Group conditions={negative} size={size} slots={neg} tone="negative" />
            <Group conditions={positive} size={size} slots={pos} tone="positive" />
        </span>
    );
}

/** Höchstens so viele Abzeichen je Seite einer Figur. */
const TOKEN_SLOTS = 3;
/**
 * Erstes Abzeichen oben links bzw. oben rechts (Grad, 0 = rechts, im Uhrzeigersinn); die Bilder derer, die die Figur ausgewählt
 * haben, sitzen darüber in der Mitte.
 */
const TOKEN_START_LEFT = 215;
const TOKEN_START_RIGHT = 325;

/**
 * Abzeichen am Rand einer Figur mit Durchmesser `size`, von oben nach unten: links die negativen, rechts die positiven.
 * Das Elternelement ist so groß wie die Figur.
 */
export function TokenConditions({ conditions, size }: { conditions: string[]; size: number }) {
    const { negative, positive } = splitConditions(conditions);
    const badge = Math.max(12, Math.min(40, size * 0.42));
    const step = (badge * 1.02) / (size / 2);
    return (
        <>
            <TokenSide conditions={negative} size={size} badge={badge} start={TOKEN_START_LEFT} step={-step} />
            <TokenSide conditions={positive} size={size} badge={badge} start={TOKEN_START_RIGHT} step={step} />
        </>
    );
}

function TokenSide({ conditions, size, badge, start, step }: { conditions: string[]; size: number; badge: number; start: number; step: number }) {
    const nameOf = useConditionName();
    const { shown, rest } = fit(conditions, TOKEN_SLOTS);
    const place = (index: number): React.CSSProperties => {
        const angle = (start * Math.PI) / 180 + index * step;
        return { position: 'absolute', left: size / 2 + (Math.cos(angle) * size) / 2 - badge / 2, top: size / 2 + (Math.sin(angle) * size) / 2 - badge / 2 };
    };
    return (
        <>
            {shown.map((name, i) => <ConditionBadge key={name} name={name} size={badge} style={place(i)} />)}
            {rest > 0 && <MoreBadge names={conditions.slice(shown.length).map(nameOf)} size={badge} style={place(shown.length)} />}
        </>
    );
}
