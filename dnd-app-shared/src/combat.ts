import type { GameTemplate, TemplateValue } from './templates/types';
import { isDiceNotation } from './templates/dice';

/**
 * Kampf auf einer Karte (höchstens einer je Kampagne).
 *
 * - Der DM wählt Markierungen aus, ordnet jede einer Seite zu und startet (`phase: initiative`).
 * - Alle würfeln Initiative (Spieler selbst mit ihrem Bogen, Gegner würfelt der Server verdeckt), dann beginnt Runde 1
 *   (`phase: running`). Höchste Initiative zuerst, bei Gleichstand der höhere Bonus, danach die Reihenfolge des Hinzufügens.
 * - Besiegte werden übersprungen, bleiben aber in der Anzeige.
 * - Systemneutral: Initiative und Trefferpunkte kommen aus der Spielvorlage (`initiativeValueOf`, `healthResourceOf`),
 *   fehlt beides, würfelt der Server `DEFAULT_INITIATIVE_DICE` ohne Bonus, bzw. es gibt keine Trefferpunkte.
 */

export const COMBAT_PHASES = ['initiative', 'running'] as const;
export type CombatPhase = (typeof COMBAT_PHASES)[number];

/** Gruppe, Gegner, Dritte (z. B. Unbeteiligte). */
export const COMBAT_SIDES = ['party', 'foe', 'neutral'] as const;
export type CombatSide = (typeof COMBAT_SIDES)[number];

/** Zustand in Worten (Spieler sehen bei anderen nie Zahlen). */
export const COMBAT_HEALTH = ['unhurt', 'hurt', 'bad', 'down'] as const;
export type CombatHealth = (typeof COMBAT_HEALTH)[number];

export const MAX_COMBAT_PARTICIPANTS = 60;
export const MAX_COMBAT_CONDITIONS = 12;
export const COMBAT_CONDITION_MAX = 40;
export const COMBAT_NAME_MAX = 60;
export const DEFAULT_INITIATIVE_DICE = '1d20';

export function combatHealth(hp: { current: number; max: number } | null | undefined): CombatHealth | null {
    if (!hp || hp.max <= 0) return null;
    if (hp.current <= 0) return 'down';
    if (hp.current >= hp.max) return 'unhurt';
    return hp.current * 2 > hp.max ? 'hurt' : 'bad';
}

/** Schaden (negativ, zuerst von temporären Punkten) oder Heilung (positiv, höchstens bis zum Maximum). */
export function applyHpDelta(hp: { current: number; max: number; temp?: number }, delta: number): { current: number; temp: number } {
    const temp = Math.max(0, hp.temp ?? 0);
    if (delta >= 0) return { current: Math.max(hp.current, Math.min(hp.max, hp.current + delta)), temp };
    const absorbed = Math.min(temp, -delta);
    return { current: Math.max(0, hp.current + delta + absorbed), temp: temp - absorbed };
}

export interface CombatOrderEntry { id: string; initiative: number | null; bonus: number | null; sortOrder: number; defeated: boolean }

/** Zugreihenfolge: höchste Initiative zuerst, ohne Wurf zuletzt. */
export function combatOrder<T extends CombatOrderEntry>(list: readonly T[]): T[] {
    return [...list].sort((a, b) =>
        (b.initiative ?? -Infinity) === (a.initiative ?? -Infinity)
            ? (b.bonus ?? 0) - (a.bonus ?? 0) || a.sortOrder - b.sortOrder
            : (b.initiative ?? -Infinity) - (a.initiative ?? -Infinity));
}

export interface CombatTurn { currentId: string | null; round: number }

/** Wer ist dran? Fehlt der Gespeicherte (entfernt), der erste nicht Besiegte. */
export function currentTurn(order: readonly CombatOrderEntry[], turn: CombatTurn): CombatTurn {
    if (order.some(p => p.id === turn.currentId)) return turn;
    return { currentId: order.find(p => !p.defeated)?.id ?? order[0]?.id ?? null, round: turn.round };
}

/** Nächster bzw. vorheriger Zug; Besiegte werden übersprungen, am Ende der Reihe wechselt die Runde (nie unter 1). */
export function moveTurn(order: readonly CombatOrderEntry[], turn: CombatTurn, direction: 'next' | 'back'): CombatTurn {
    const now = currentTurn(order, turn);
    const index = order.findIndex(p => p.id === now.currentId);
    if (index < 0) return now;
    const step = direction === 'next' ? 1 : -1;
    let round = now.round;
    let i = index;
    for (let n = 0; n < order.length; n++) {
        i += step;
        if (i >= order.length) { i = 0; round++; }
        if (i < 0) {
            if (round <= 1) return now;
            i = order.length - 1;
            round--;
        }
        if (!order[i].defeated) return { currentId: order[i].id, round };
    }
    return now;
}

const labelsOf = (label: TemplateValue['label'] | undefined): string[] => (!label ? [] : typeof label === 'string' ? [label] : Object.values(label));

/** Wert der Vorlage für die Initiative: Schlüssel `ini`/`initiative` oder Beschriftung „Initiative“ (in irgendeiner Sprache). */
export function initiativeValueOf(template: GameTemplate): TemplateValue | null {
    return template.values.find(v => v.key === 'ini' || v.key === 'initiative')
        ?? template.values.find(v => labelsOf(v.label).some(text => text.trim().toLowerCase() === 'initiative')) ?? null;
}

/** Würfel, mit denen Figuren ohne Bogen Initiative würfeln (aus der Probe des Initiative-Werts). */
export function initiativeDiceOf(template: GameTemplate): string {
    const check = initiativeValueOf(template)?.check;
    const dice = check ? template.checks?.find(c => c.key === check)?.dice : undefined;
    return dice && isDiceNotation(dice) ? dice : DEFAULT_INITIATIVE_DICE;
}

/** Trefferpunkte der Vorlage: die erste Ressource vom Typ Balken. */
export const healthResourceOf = (template: GameTemplate): string | null => template.resources?.find(r => r.type === 'bar')?.key ?? null;

// ----------------------------------------------------------------------------- Was im Zug verbraucht ist

/**
 * Verbrauch im laufenden Zug als Liste (`CombatParticipants.spent`): `<aktion>` je genutzte Aktion, `+<aktion>` je zusätzliche
 * (z. B. „Tatendrang“) und `~<aktion>` je Angriff. Mehrere Angriffe einer Aktion („Zusätzlicher Angriff“) verbrauchen sie nur einmal.
 */
export interface TurnUse { key: string; used: number; max: number; attacks: number; attacksMax: number }
export const MAX_EXTRA_TURN_ACTIONS = 3;

const countOf = (spent: readonly string[], entry: string) => spent.filter(s => s === entry).length;
const withoutOne = (spent: readonly string[], entry: string) => { const i = spent.lastIndexOf(entry); return i < 0 ? [...spent] : spent.filter((_, j) => j !== i); };

export function turnUse(spent: readonly string[], key: string, attacksPer = 1): TurnUse {
    const max = 1 + Math.min(MAX_EXTRA_TURN_ACTIONS, countOf(spent, `+${key}`));
    const attacks = countOf(spent, `~${key}`);
    // Angriffe der laufenden Angriffsaktion (nach der letzten angefangenen gezählt)
    return { key, used: Math.min(max, countOf(spent, key)), max, attacks: attacks === 0 ? 0 : ((attacks - 1) % attacksPer) + 1, attacksMax: attacksPer };
}

/** Aktion nutzen (nie mehr als erlaubt; wer mehr tut, wird nicht aufgehalten). */
export function spendTurnAction(spent: readonly string[], key: string): string[] {
    const { used, max } = turnUse(spent, key);
    return used < max ? [...spent, key] : [...spent];
}

/** Angriff: verbraucht die Aktion nur, wenn keine Angriffe der laufenden Angriffsaktion mehr frei sind. */
export function spendTurnAttack(spent: readonly string[], key: string, attacksPer = 1): string[] {
    const open = countOf(spent, `~${key}`) % attacksPer !== 0;
    return [...(open ? spent : spendTurnAction(spent, key)), `~${key}`].slice(-200);
}

/** Aktion (samt ihren Angriffen) wieder frei. */
export const freeTurnAction = (spent: readonly string[], key: string): string[] => spent.filter(s => s !== key && s !== `~${key}`);

/** Zusätzliche Aktion in diesem Zug geben (1) oder wieder nehmen (-1). */
export function changeExtraAction(spent: readonly string[], key: string, change: 1 | -1): string[] {
    if (change > 0) return countOf(spent, `+${key}`) < MAX_EXTRA_TURN_ACTIONS ? [...spent, `+${key}`] : [...spent];
    const next = withoutOne(spent, `+${key}`);
    return countOf(next, key) > 1 + countOf(next, `+${key}`) ? withoutOne(next, key) : next;
}
