/**
 * Formelsprache der Spielvorlagen. Wird geparst und interpretiert, nie per `eval` ausgeführt.
 * Frontend und Backend nutzen dieselbe Engine, damit beide gleich rechnen.
 *
 * Syntax:
 *   Zahlen (`3`, `0.5`), Texte (`"Feuer"`), Listen (`[4, 8, 12]`), Variablen (`ges`, `fertigkeiten.wahrnehmung`, `tp.max`)
 *   Rechenzeichen `+ - * / %`, Vergleiche `== != < <= > >=`, `in`, `and`, `or`, `not`
 *   Funktionen: floor, ceil, round, abs, min, max, clamp, if, lookup, has, count, sum, concat
 *   sowie eigene Funktionen der Vorlage.
 */

export type FormulaValue = number | string | boolean | null | FormulaValue[];

export class FormulaError extends Error {
    constructor(message: string, public readonly position?: number) {
        super(message);
        this.name = 'FormulaError';
    }
}

// ============================================================================= Tokenizer

type TokenType = 'number' | 'string' | 'ident' | 'op' | 'paren' | 'bracket' | 'comma' | 'eof';
interface Token { type: TokenType; value: string; pos: number }

const OPERATORS = ['==', '!=', '<=', '>=', '<', '>', '+', '-', '*', '/', '%'];

function tokenize(source: string): Token[] {
    const tokens: Token[] = [];
    let i = 0;
    while (i < source.length) {
        const ch = source[i];
        if (/\s/.test(ch)) { i++; continue; }
        if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(source[i + 1] ?? ''))) {
            const start = i;
            while (i < source.length && /[0-9.]/.test(source[i])) i++;
            const text = source.slice(start, i);
            if (!/^\d*\.?\d+$|^\d+\.$/.test(text)) throw new FormulaError(`Invalid number "${text}"`, start);
            tokens.push({ type: 'number', value: text, pos: start });
            continue;
        }
        if (ch === '"' || ch === "'") {
            const start = i;
            i++;
            let text = '';
            while (i < source.length && source[i] !== ch) {
                if (source[i] === '\\' && i + 1 < source.length) i++;
                text += source[i++];
            }
            if (source[i] !== ch) throw new FormulaError('Unterminated string', start);
            i++;
            tokens.push({ type: 'string', value: text, pos: start });
            continue;
        }
        if (/[A-Za-z_À-ɏ]/.test(ch)) {
            const start = i;
            while (i < source.length && /[A-Za-z0-9_.À-ɏ]/.test(source[i])) i++;
            const text = source.slice(start, i);
            if (text.endsWith('.') || text.includes('..')) throw new FormulaError(`Invalid name "${text}"`, start);
            tokens.push({ type: 'ident', value: text, pos: start });
            continue;
        }
        const op = OPERATORS.find(o => source.startsWith(o, i));
        if (op) { tokens.push({ type: 'op', value: op, pos: i }); i += op.length; continue; }
        if (ch === '(' || ch === ')') { tokens.push({ type: 'paren', value: ch, pos: i++ }); continue; }
        if (ch === '[' || ch === ']') { tokens.push({ type: 'bracket', value: ch, pos: i++ }); continue; }
        if (ch === ',') { tokens.push({ type: 'comma', value: ch, pos: i++ }); continue; }
        throw new FormulaError(`Unexpected character "${ch}"`, i);
    }
    tokens.push({ type: 'eof', value: '', pos: source.length });
    return tokens;
}

// ============================================================================= Parser

export type FormulaNode =
    | { type: 'number'; value: number }
    | { type: 'string'; value: string }
    | { type: 'bool'; value: boolean }
    | { type: 'null' }
    | { type: 'var'; name: string; pos: number }
    | { type: 'list'; items: FormulaNode[] }
    | { type: 'unary'; op: '-' | 'not'; arg: FormulaNode }
    | { type: 'binary'; op: string; left: FormulaNode; right: FormulaNode }
    | { type: 'call'; name: string; args: FormulaNode[]; pos: number };

class Parser {
    private index = 0;
    constructor(private readonly tokens: Token[]) {}

    private peek() { return this.tokens[this.index]; }
    private next() { return this.tokens[this.index++]; }
    private isKeyword(word: string) { const t = this.peek(); return t.type === 'ident' && t.value.toLowerCase() === word; }
    private expect(type: TokenType, value?: string) {
        const token = this.next();
        if (token.type !== type || (value !== undefined && token.value !== value)) {
            throw new FormulaError(`Expected ${value ?? type}, got "${token.value || 'end'}"`, token.pos);
        }
        return token;
    }

    parse(): FormulaNode {
        const node = this.or();
        const rest = this.peek();
        if (rest.type !== 'eof') throw new FormulaError(`Unexpected "${rest.value}"`, rest.pos);
        return node;
    }

    private or(): FormulaNode {
        let left = this.and();
        while (this.isKeyword('or')) { this.next(); left = { type: 'binary', op: 'or', left, right: this.and() }; }
        return left;
    }

    private and(): FormulaNode {
        let left = this.not();
        while (this.isKeyword('and')) { this.next(); left = { type: 'binary', op: 'and', left, right: this.not() }; }
        return left;
    }

    private not(): FormulaNode {
        if (this.isKeyword('not')) { this.next(); return { type: 'unary', op: 'not', arg: this.not() }; }
        return this.comparison();
    }

    private comparison(): FormulaNode {
        let left = this.additive();
        for (;;) {
            const t = this.peek();
            if (t.type === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(t.value)) {
                this.next();
                left = { type: 'binary', op: t.value, left, right: this.additive() };
            } else if (this.isKeyword('in')) {
                this.next();
                left = { type: 'binary', op: 'in', left, right: this.additive() };
            } else return left;
        }
    }

    private additive(): FormulaNode {
        let left = this.multiplicative();
        for (;;) {
            const t = this.peek();
            if (t.type === 'op' && (t.value === '+' || t.value === '-')) {
                this.next();
                left = { type: 'binary', op: t.value, left, right: this.multiplicative() };
            } else return left;
        }
    }

    private multiplicative(): FormulaNode {
        let left = this.unary();
        for (;;) {
            const t = this.peek();
            if (t.type === 'op' && ['*', '/', '%'].includes(t.value)) {
                this.next();
                left = { type: 'binary', op: t.value, left, right: this.unary() };
            } else return left;
        }
    }

    private unary(): FormulaNode {
        const t = this.peek();
        if (t.type === 'op' && t.value === '-') { this.next(); return { type: 'unary', op: '-', arg: this.unary() }; }
        if (t.type === 'op' && t.value === '+') { this.next(); return this.unary(); }
        return this.primary();
    }

    private primary(): FormulaNode {
        const t = this.next();
        switch (t.type) {
            case 'number': return { type: 'number', value: Number(t.value) };
            case 'string': return { type: 'string', value: t.value };
            case 'paren': {
                if (t.value !== '(') break;
                const inner = this.or();
                this.expect('paren', ')');
                return inner;
            }
            case 'bracket': {
                if (t.value !== '[') break;
                const items: FormulaNode[] = [];
                if (!(this.peek().type === 'bracket' && this.peek().value === ']')) {
                    items.push(this.or());
                    while (this.peek().type === 'comma') { this.next(); items.push(this.or()); }
                }
                this.expect('bracket', ']');
                return { type: 'list', items };
            }
            case 'ident': {
                const lower = t.value.toLowerCase();
                if (lower === 'true' || lower === 'false') return { type: 'bool', value: lower === 'true' };
                if (lower === 'null') return { type: 'null' };
                if (this.peek().type === 'paren' && this.peek().value === '(') {
                    this.next();
                    const args: FormulaNode[] = [];
                    if (!(this.peek().type === 'paren' && this.peek().value === ')')) {
                        args.push(this.or());
                        while (this.peek().type === 'comma') { this.next(); args.push(this.or()); }
                    }
                    this.expect('paren', ')');
                    return { type: 'call', name: lower, args, pos: t.pos };
                }
                return { type: 'var', name: t.value, pos: t.pos };
            }
            default: break;
        }
        throw new FormulaError(`Unexpected "${t.value || 'end'}"`, t.pos);
    }
}

const parseCache = new Map<string, FormulaNode>();

/** Parst eine Formel (mit Cache). Wirft `FormulaError`. */
export function parseFormula(source: string): FormulaNode {
    const text = String(source ?? '');
    const cached = parseCache.get(text);
    if (cached) return cached;
    if (!text.trim()) throw new FormulaError('Empty formula', 0);
    if (text.length > 2000) throw new FormulaError('Formula too long', 0);
    const node = new Parser(tokenize(text)).parse();
    if (parseCache.size > 5000) parseCache.clear();
    parseCache.set(text, node);
    return node;
}

/** Feste Funktionen der Sprache. */
export const BUILTIN_FUNCTIONS = ['floor', 'ceil', 'round', 'abs', 'min', 'max', 'clamp', 'if', 'lookup', 'has', 'count', 'sum', 'concat'] as const;

/** Alle Variablen und aufgerufenen Funktionen einer Formel (für Prüfung und Abhängigkeiten). */
export function formulaReferences(node: FormulaNode): { vars: { name: string; pos: number }[]; calls: { name: string; pos: number; args: FormulaNode[] }[] } {
    const vars: { name: string; pos: number }[] = [];
    const calls: { name: string; pos: number; args: FormulaNode[] }[] = [];
    const walk = (n: FormulaNode) => {
        switch (n.type) {
            case 'var': vars.push({ name: n.name, pos: n.pos }); break;
            case 'list': n.items.forEach(walk); break;
            case 'unary': walk(n.arg); break;
            case 'binary': walk(n.left); walk(n.right); break;
            case 'call':
                calls.push({ name: n.name, pos: n.pos, args: n.args });
                // erstes Argument von lookup/has/count/sum ist ein Name (Tabelle/Liste), keine Variable
                n.args.forEach((arg, index) => {
                    if (index === 0 && ['lookup', 'has', 'count', 'sum'].includes(n.name) && arg.type === 'var') return;
                    walk(arg);
                });
                break;
            default: break;
        }
    };
    walk(node);
    return { vars, calls };
}

// ============================================================================= Auswertung

export interface FormulaScope {
    /** Variable auflösen; `undefined` = unbekannt (Fehler). */
    resolve(name: string): FormulaValue | undefined;
    /** Eigene Funktion der Vorlage (Parameter + Formel). */
    func?(name: string): { params: string[]; formula: string } | undefined;
    /** Tabelle für `lookup(tabelle, schlüssel)`. */
    table?(name: string): Record<string, number | string> | undefined;
    /** Liste/Chips für `has(liste, "wert")`, `count(liste)`, `sum(liste)`. */
    collection?(name: string): FormulaValue[] | undefined;
}

const toNumber = (value: FormulaValue): number => {
    if (typeof value === 'number') return value;
    if (typeof value === 'boolean') return value ? 1 : 0;
    if (value === null) return 0;
    if (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value))) return Number(value);
    throw new FormulaError(`Expected a number, got "${Array.isArray(value) ? '[…]' : String(value)}"`);
};

const truthy = (value: FormulaValue): boolean =>
    Array.isArray(value) ? value.length > 0 : value !== null && value !== false && value !== 0 && value !== '';

const equals = (a: FormulaValue, b: FormulaValue): boolean => {
    if (typeof a === 'number' || typeof b === 'number') {
        try { return toNumber(a) === toNumber(b); } catch { return false; }
    }
    return a === b;
};

/**
 * Tabellenwert: exakter Schlüssel, sonst Bereich (`"1-4"`, `"17+"`). Bei Zahlen ohne Treffer gilt der
 * nächstkleinere numerische Schlüssel (Schwellen-Tabellen wie EP → Stufe).
 */
export function lookupTable(table: Record<string, number | string>, key: FormulaValue): number | string | null {
    const text = String(key);
    if (Object.prototype.hasOwnProperty.call(table, text)) return table[text];
    const num = Number(key);
    if (Number.isNaN(num)) return null;
    let best: { at: number; value: number | string } | null = null;
    for (const [k, value] of Object.entries(table)) {
        const range = /^(-?\d+(?:\.\d+)?)\s*-\s*(-?\d+(?:\.\d+)?)$/.exec(k);
        if (range && num >= Number(range[1]) && num <= Number(range[2])) return value;
        const plus = /^(-?\d+(?:\.\d+)?)\+$/.exec(k);
        if (plus && num >= Number(plus[1])) return value;
        if (/^-?\d+(?:\.\d+)?$/.test(k)) {
            const at = Number(k);
            if (at <= num && (!best || at > best.at)) best = { at, value };
        }
    }
    return best ? best.value : null;
}

const MAX_DEPTH = 64;

/** Wertet eine Formel aus. Wirft `FormulaError`. */
export function evaluateFormula(source: string | FormulaNode, scope: FormulaScope, depth = 0): FormulaValue {
    if (depth > MAX_DEPTH) throw new FormulaError('Formula nesting too deep');
    const node = typeof source === 'string' ? parseFormula(source) : source;
    const ev = (n: FormulaNode): FormulaValue => evaluateNode(n, scope, depth);
    return ev(node);
}

function evaluateNode(node: FormulaNode, scope: FormulaScope, depth: number): FormulaValue {
    const ev = (n: FormulaNode) => evaluateNode(n, scope, depth);
    switch (node.type) {
        case 'number': return node.value;
        case 'string': return node.value;
        case 'bool': return node.value;
        case 'null': return null;
        case 'list': return node.items.map(ev);
        case 'var': {
            const value = scope.resolve(node.name);
            if (value === undefined) throw new FormulaError(`Unknown name "${node.name}"`, node.pos);
            return value;
        }
        case 'unary': {
            const value = ev(node.arg);
            return node.op === 'not' ? !truthy(value) : -toNumber(value);
        }
        case 'binary': {
            if (node.op === 'and') return truthy(ev(node.left)) && truthy(ev(node.right));
            if (node.op === 'or') return truthy(ev(node.left)) || truthy(ev(node.right));
            const left = ev(node.left);
            const right = ev(node.right);
            switch (node.op) {
                case '+':
                    if (typeof left === 'string' || typeof right === 'string') {
                        if (typeof left === 'string' && typeof right === 'string') return left + right;
                        // Zahl + Zahl-als-Text rechnen, sonst Text verbinden
                        try { return toNumber(left) + toNumber(right); } catch { return String(left ?? '') + String(right ?? ''); }
                    }
                    return toNumber(left) + toNumber(right);
                case '-': return toNumber(left) - toNumber(right);
                case '*': return toNumber(left) * toNumber(right);
                case '/': {
                    const divisor = toNumber(right);
                    if (divisor === 0) throw new FormulaError('Division by zero');
                    return toNumber(left) / divisor;
                }
                case '%': {
                    const divisor = toNumber(right);
                    if (divisor === 0) throw new FormulaError('Division by zero');
                    return toNumber(left) % divisor;
                }
                case '==': return equals(left, right);
                case '!=': return !equals(left, right);
                case '<': return toNumber(left) < toNumber(right);
                case '<=': return toNumber(left) <= toNumber(right);
                case '>': return toNumber(left) > toNumber(right);
                case '>=': return toNumber(left) >= toNumber(right);
                case 'in':
                    if (!Array.isArray(right)) throw new FormulaError('"in" needs a list');
                    return right.some(item => equals(left, item));
                default: throw new FormulaError(`Unknown operator ${node.op}`);
            }
        }
        case 'call': return callFunction(node, scope, depth);
        default: throw new FormulaError('Invalid formula');
    }
}

function nameArg(node: FormulaNode | undefined, fn: string): string {
    if (node?.type === 'var') return node.name;
    if (node?.type === 'string') return node.value;
    throw new FormulaError(`${fn}() needs a name as first argument`);
}

function callFunction(node: Extract<FormulaNode, { type: 'call' }>, scope: FormulaScope, depth: number): FormulaValue {
    const ev = (n: FormulaNode) => evaluateNode(n, scope, depth);
    const args = node.args;
    const need = (min: number, max = min) => {
        if (args.length < min || args.length > max) throw new FormulaError(`${node.name}() expects ${min === max ? min : `${min}–${max}`} arguments`, node.pos);
    };
    const nums = () => args.flatMap(a => {
        const v = ev(a);
        return Array.isArray(v) ? v.map(toNumber) : [toNumber(v)];
    });
    switch (node.name) {
        case 'floor': need(1); return Math.floor(toNumber(ev(args[0])));
        case 'ceil': need(1); return Math.ceil(toNumber(ev(args[0])));
        case 'round': need(1); return Math.round(toNumber(ev(args[0])));
        case 'abs': need(1); return Math.abs(toNumber(ev(args[0])));
        case 'min': { if (args.length < 1) need(1); const n = nums(); return n.length ? Math.min(...n) : 0; }
        case 'max': { if (args.length < 1) need(1); const n = nums(); return n.length ? Math.max(...n) : 0; }
        case 'clamp': {
            need(3);
            const [v, lo, hi] = args.map(a => toNumber(ev(a)));
            return Math.min(Math.max(v, lo), hi);
        }
        case 'if': need(3); return truthy(ev(args[0])) ? ev(args[1]) : ev(args[2]);
        case 'concat': return args.map(a => { const v = ev(a); return v === null ? '' : String(v); }).join('');
        case 'lookup': {
            need(2);
            const name = nameArg(args[0], 'lookup');
            const table = scope.table?.(name);
            if (!table) throw new FormulaError(`Unknown table "${name}"`, node.pos);
            return lookupTable(table, ev(args[1]));
        }
        case 'has': {
            need(2);
            const name = nameArg(args[0], 'has');
            const items = scope.collection?.(name);
            if (!items) throw new FormulaError(`Unknown list "${name}"`, node.pos);
            const wanted = ev(args[1]);
            return items.some(item => equals(item, wanted));
        }
        case 'count': {
            need(1);
            const name = nameArg(args[0], 'count');
            const items = scope.collection?.(name);
            if (!items) throw new FormulaError(`Unknown list "${name}"`, node.pos);
            return items.length;
        }
        case 'sum': {
            need(1);
            const name = nameArg(args[0], 'sum');
            const items = scope.collection?.(name);
            if (!items) throw new FormulaError(`Unknown list "${name}"`, node.pos);
            return items.reduce<number>((total, item) => total + toNumber(item), 0);
        }
        default: {
            const fn = scope.func?.(node.name);
            if (!fn) throw new FormulaError(`Unknown function "${node.name}"`, node.pos);
            if (args.length !== fn.params.length) throw new FormulaError(`${node.name}() expects ${fn.params.length} arguments`, node.pos);
            const values = args.map(ev);
            const params = new Map(fn.params.map((p, i) => [p, values[i]]));
            const inner: FormulaScope = {
                ...scope,
                resolve: name => (params.has(name) ? params.get(name) : scope.resolve(name)),
            };
            return evaluateFormula(fn.formula, inner, depth + 1);
        }
    }
}

/** Zahl aus einem Formelergebnis (null/Fehler → Ersatzwert). */
export function formulaNumber(value: FormulaValue, fallback = 0): number {
    try { return toNumber(value); } catch { return fallback; }
}

export const formulaTruthy = truthy;
