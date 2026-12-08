'use client';

import { Fragment } from 'react';
import type { RollRecord } from '@/lib/data-service';
import { cn } from '@/lib/utils';

interface Term { notation: string; sign: 1 | -1; rolls: number[]; kept: number[]; successes?: number; subtotal: number }

/** Würfelterme eines Wurfs aus `detail.roll` (Server); `null` bei alten Würfen ohne Details. */
function termsOf(roll: RollRecord): Term[] | null {
    const terms = (roll.detail as { roll?: { terms?: Term[] } } | null)?.roll?.terms;
    return Array.isArray(terms) && terms.length > 0 ? terms : null;
}

/** Welche Würfe eines Terms gezählt wurden (kh/kl): Multimenge `kept` in Wurfreihenfolge abhaken. */
function keptFlags(term: Term): boolean[] {
    const remaining = [...term.kept];
    return term.rolls.map(value => {
        const index = remaining.indexOf(value);
        if (index < 0) return false;
        remaining.splice(index, 1);
        return true;
    });
}

/**
 * Rechenweg eines Wurfs, z. B. „7 (1d12) + 6 (1d10) = 13“ oder „11 (2d6: 5+6) + 3 = 14“.
 * Weggelassene Würfel (Vorteil/Nachteil, kh/kl) sind durchgestrichen. Bei Proben steht der Bonus des Charakters als
 * eigener Summand (Differenz zwischen Würfelsumme und Ergebnis). Ohne Details (alte Würfe): Notation = Ergebnis.
 */
export function RollBreakdown({ roll, className, showTotal = true }: { roll: RollRecord; className?: string; showTotal?: boolean }) {
    const terms = termsOf(roll);
    if (!terms || roll.total === null) {
        return <span className={className} data-testid="roll-breakdown">{roll.dice}{showTotal && <> = <b className="tabular-nums">{roll.total ?? '?'}</b></>}</span>;
    }
    const counting = terms.some(term => term.successes !== undefined);
    const bonus = counting ? 0 : roll.total - terms.reduce((sum, term) => sum + term.subtotal, 0);
    const parts: { sign: 1 | -1; node: React.ReactNode }[] = terms.map((term, index) => {
        if (term.rolls.length === 0) return { sign: term.sign, node: <span key={index} className="tabular-nums">{Math.abs(term.subtotal)}</span> };
        const flags = keptFlags(term);
        const value = term.successes !== undefined ? term.successes : Math.abs(term.subtotal);
        return {
            sign: term.sign,
            node: (
                <span key={index} className="whitespace-nowrap">
                    <span className="tabular-nums font-medium">{value}</span>
                    <span className="text-muted-foreground"> ({term.notation}{term.rolls.length > 1 && <>: {term.rolls.map((r, i) => (
                        <Fragment key={i}>{i > 0 && '+'}<span className={cn('tabular-nums', !flags[i] && 'line-through opacity-60')}>{r}</span></Fragment>
                    ))}</>})</span>
                </span>
            ),
        };
    });
    if (bonus !== 0) parts.push({ sign: bonus < 0 ? -1 : 1, node: <span key="bonus" className="tabular-nums">{Math.abs(bonus)}</span> });
    return (
        <span className={cn('inline-flex flex-wrap items-baseline gap-x-1', className)} data-testid="roll-breakdown">
            {parts.map((part, index) => (
                <Fragment key={index}>
                    {(index > 0 || part.sign < 0) && <span className="text-muted-foreground">{part.sign < 0 ? '−' : '+'}</span>}
                    {part.node}
                </Fragment>
            ))}
            {showTotal && <span>= <b className="tabular-nums">{roll.total}</b></span>}
        </span>
    );
}
