/**
 * Würfelnotation für Proben und Aufstiegsschritte (Spielvorlagen).
 *
 * Unterstützt: `NdX` (N fehlt = 1), Konstanten, `+`/`-`, `khN`/`klN` (höchste/niedrigste N behalten),
 * `!` (explodieren: bei Höchstwert erneut würfeln), `cs>=N`/`cs>N`/`cs<=N`/`cs<N`/`cs=N` (Erfolge zählen).
 * Beispiele: `1d20`, `2d20kh1`, `5d6`, `6d6cs>=5`, `1d10+2`, `3d6!`.
 *
 * Gewürfelt wird nur auf dem Server (`rollDice` mit `crypto.randomInt`); das Frontend nutzt nur den Parser.
 */

export const DICE_LIMITS = { maxDice: 100, maxSides: 1000, maxExplosions: 20, maxTerms: 20 } as const;

export type SuccessCompare = '>=' | '>' | '<=' | '<' | '=';

export interface DiceTerm {
    kind: 'dice';
    sign: 1 | -1;
    count: number;
    sides: number;
    keepHighest?: number;
    keepLowest?: number;
    explode?: boolean;
    success?: { compare: SuccessCompare; value: number };
}

export interface ConstantTerm {
    kind: 'constant';
    sign: 1 | -1;
    value: number;
}

export type DiceExpressionTerm = DiceTerm | ConstantTerm;

export interface DiceExpression {
    terms: DiceExpressionTerm[];
    /** Normalisierte Schreibweise (für Anzeige und Protokoll). */
    text: string;
}

export class DiceError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'DiceError';
    }
}

const TERM = /^(\d*)d(\d+)(?:(kh|kl)(\d+))?(!)?(?:cs(>=|<=|>|<|=)(\d+))?$/i;

/** Parst eine Würfelnotation. Wirft `DiceError` bei ungültiger Eingabe. */
export function parseDice(input: string): DiceExpression {
    const source = String(input ?? '').replace(/\s+/g, '').toLowerCase();
    if (!source) throw new DiceError('Empty dice expression');
    const parts = source.match(/[+-]?[^+-]+/g);
    if (!parts || parts.join('') !== source) throw new DiceError(`Invalid dice expression "${input}"`);
    if (parts.length > DICE_LIMITS.maxTerms) throw new DiceError('Too many terms');

    let totalDice = 0;
    const terms: DiceExpressionTerm[] = parts.map(part => {
        const sign: 1 | -1 = part.startsWith('-') ? -1 : 1;
        const body = part.replace(/^[+-]/, '');
        if (/^\d+$/.test(body)) return { kind: 'constant', sign, value: Number(body) };
        const m = TERM.exec(body);
        if (!m) throw new DiceError(`Invalid dice term "${part}"`);
        const count = m[1] === '' ? 1 : Number(m[1]);
        const sides = Number(m[2]);
        if (count < 1 || count > DICE_LIMITS.maxDice) throw new DiceError(`Dice count must be 1–${DICE_LIMITS.maxDice}`);
        if (sides < 1 || sides > DICE_LIMITS.maxSides) throw new DiceError(`Dice sides must be 1–${DICE_LIMITS.maxSides}`);
        totalDice += count;
        const term: DiceTerm = { kind: 'dice', sign, count, sides };
        if (m[3]) {
            const keep = Number(m[4]);
            if (keep < 1 || keep > count) throw new DiceError(`Keep must be 1–${count}`);
            if (m[3] === 'kh') term.keepHighest = keep; else term.keepLowest = keep;
        }
        if (m[5]) {
            if (sides < 2) throw new DiceError('Exploding dice need at least 2 sides');
            term.explode = true;
        }
        if (m[6]) term.success = { compare: m[6] as SuccessCompare, value: Number(m[7]) };
        return term;
    });
    if (totalDice > DICE_LIMITS.maxDice) throw new DiceError(`At most ${DICE_LIMITS.maxDice} dice`);
    return { terms, text: formatDice(terms) };
}

/** Ist der Text gültige Würfelnotation? */
export function isDiceNotation(input: string): boolean {
    try {
        parseDice(input);
        return true;
    } catch {
        return false;
    }
}

function formatDice(terms: DiceExpressionTerm[]): string {
    return terms.map((term, index) => {
        const sign = term.sign < 0 ? '-' : index > 0 ? '+' : '';
        if (term.kind === 'constant') return `${sign}${term.value}`;
        let text = `${sign}${term.count}d${term.sides}`;
        if (term.keepHighest) text += `kh${term.keepHighest}`;
        if (term.keepLowest) text += `kl${term.keepLowest}`;
        if (term.explode) text += '!';
        if (term.success) text += `cs${term.success.compare}${term.success.value}`;
        return text;
    }).join('');
}

/** Zufallszahl 1…sides (Server: `crypto.randomInt(1, sides + 1)`). */
export type DiceRng = (sides: number) => number;

export interface RolledTerm {
    notation: string;
    sign: 1 | -1;
    /** Alle Würfe (inkl. Explosionen). */
    rolls: number[];
    /** Gezählte Würfe (nach kh/kl). */
    kept: number[];
    successes?: number;
    /** Beitrag zur Summe. */
    subtotal: number;
}

export interface DiceRoll {
    expression: string;
    terms: RolledTerm[];
    /** Summe (bei Erfolgszählung zählen die Erfolge). */
    total: number;
    /** Erster gezählter Würfel des ersten Würfelterms (für „natürliche 20“ u. ä.). */
    natural: number | null;
    /** Summe aller Erfolge (nur bei `cs`). */
    successes: number | null;
    /** Alle gezählten Würfel. */
    dice: number[];
}

const compareSuccess = (value: number, compare: SuccessCompare, target: number) => {
    switch (compare) {
        case '>=': return value >= target;
        case '>': return value > target;
        case '<=': return value <= target;
        case '<': return value < target;
        default: return value === target;
    }
};

/** Würfelt einen geparsten Ausdruck. */
export function rollDiceExpression(expression: DiceExpression, rng: DiceRng): DiceRoll {
    const terms: RolledTerm[] = [];
    let total = 0;
    let natural: number | null = null;
    let successes: number | null = null;
    const allKept: number[] = [];

    for (const term of expression.terms) {
        if (term.kind === 'constant') {
            terms.push({ notation: String(term.value), sign: term.sign, rolls: [], kept: [], subtotal: term.sign * term.value });
            total += term.sign * term.value;
            continue;
        }
        const rolls: number[] = [];
        for (let i = 0; i < term.count; i++) {
            let roll = rng(term.sides);
            rolls.push(roll);
            let explosions = 0;
            while (term.explode && roll === term.sides && explosions < DICE_LIMITS.maxExplosions) {
                roll = rng(term.sides);
                rolls.push(roll);
                explosions++;
            }
        }
        let kept = [...rolls];
        if (term.keepHighest || term.keepLowest) {
            const sorted = [...rolls].sort((a, b) => (term.keepHighest ? b - a : a - b));
            const keep = sorted.slice(0, term.keepHighest ?? term.keepLowest);
            // Reihenfolge der Würfe erhalten
            const remaining = [...keep];
            kept = rolls.filter(r => {
                const index = remaining.indexOf(r);
                if (index === -1) return false;
                remaining.splice(index, 1);
                return true;
            });
        }
        if (natural === null && kept.length > 0) natural = kept[0];
        allKept.push(...kept);
        let subtotal: number;
        let termSuccesses: number | undefined;
        if (term.success) {
            termSuccesses = kept.filter(r => compareSuccess(r, term.success!.compare, term.success!.value)).length;
            successes = (successes ?? 0) + term.sign * termSuccesses;
            subtotal = term.sign * termSuccesses;
        } else {
            subtotal = term.sign * kept.reduce((sum, r) => sum + r, 0);
        }
        total += subtotal;
        terms.push({ notation: formatDice([{ ...term, sign: 1 }]), sign: term.sign, rolls, kept, successes: termSuccesses, subtotal });
    }
    return { expression: expression.text, terms, total, natural, successes, dice: allKept };
}

/** Ein einzelner Würfel eines Wurfs (für die Anzeige): Seiten, Augenzahl, ob er weggelassen wurde (kh/kl). */
export interface RolledFace {
    sides: number;
    value: number;
    dropped: boolean;
}

/** Höchstzahl Würfel, die die Würfel-Ebene einzeln zeigt (der Rest steht nur im Ergebnis). */
export const MAX_SHOWN_DICE = 30;

/** Einzelwürfel eines Wurfs in Wurfreihenfolge (inkl. Explosionen), Konstanten entfallen. */
export function rollFaces(roll: Pick<DiceRoll, 'terms'> | null | undefined): RolledFace[] {
    const faces: RolledFace[] = [];
    for (const term of roll?.terms ?? []) {
        const match = /d(\d+)/i.exec(term.notation);
        if (!match || term.rolls.length === 0) continue;
        const sides = Number(match[1]);
        const remaining = [...term.kept];
        for (const value of term.rolls) {
            const index = remaining.indexOf(value);
            if (index >= 0) remaining.splice(index, 1);
            faces.push({ sides, value, dropped: index < 0 });
        }
    }
    return faces;
}

/** Würfel eines „?“-Wurfs ohne Ergebnis: nur Art und Anzahl aus der Notation (explodierende Würfel würden sonst etwas verraten). */
export function maskedFaces(roll: Pick<DiceRoll, 'terms'> | null | undefined): RolledFace[] {
    return (roll?.terms ?? []).flatMap(term => {
        const match = /(\d*)d(\d+)/i.exec(term.notation);
        if (!match || term.rolls.length === 0) return [];
        return Array.from({ length: Math.min(Number(match[1] || 1), term.rolls.length) }, () => ({ sides: Number(match[2]), value: 0, dropped: false }));
    });
}

/** Parst und würfelt. */
export const rollDice = (input: string, rng: DiceRng): DiceRoll => rollDiceExpression(parseDice(input), rng);

/** Erwartungswert, aufgerundet (Durchschnitt beim Aufstieg: W10 → 6, W8 → 5). Ohne kh/kl/cs. */
export function averageDice(input: string): number {
    const expression = parseDice(input);
    let total = 0;
    for (const term of expression.terms) {
        if (term.kind === 'constant') total += term.sign * term.value;
        else total += term.sign * term.count * (term.sides + 1) / 2;
    }
    return Math.ceil(total);
}

/** Höchstwert eines einzelnen Würfels im ersten Würfelterm (für „Höchstwert“-Regeln). */
export function maxDieOf(input: string): number | null {
    const term = parseDice(input).terms.find(t => t.kind === 'dice') as DiceTerm | undefined;
    return term?.sides ?? null;
}
