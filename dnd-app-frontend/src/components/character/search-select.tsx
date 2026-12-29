'use client';

import { useMemo, useRef, useState } from 'react';
import { labelText, type GameTemplate, type ModifierOp } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { L, type Lang } from './sheet-utils';

export interface SearchOption { value: string; label: string; group?: string }

/**
 * Eingabefeld mit Suchliste: zeigt beim Tippen passende Optionen (Name oder Schlüssel), Klick übernimmt den Schlüssel.
 * Freier Text bleibt erlaubt (z. B. eigene Sprache oder Formel).
 */
export function SearchSelect({ value, options, onChange, placeholder, className, testId, ariaLabel }: {
    value: string;
    options: SearchOption[];
    onChange: (value: string) => void;
    placeholder?: string;
    className?: string;
    testId?: string;
    ariaLabel?: string;
}) {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState<string | null>(null);
    const blurTimer = useRef<number | null>(null);
    const current = options.find(o => o.value === value);
    const text = query ?? (current ? current.label : value);
    const shown = useMemo(() => {
        const q = (query ?? '').trim().toLowerCase();
        const hits = q ? options.filter(o => o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)) : options;
        return hits.slice(0, 60);
    }, [options, query]);
    const pick = (next: string) => {
        onChange(next);
        setQuery(null);
        setOpen(false);
    };
    return (
        <div className={cn('relative', className)} data-testid={testId}>
            <Input value={text} placeholder={placeholder} aria-label={ariaLabel ?? placeholder} title={current ? current.value : undefined}
                onFocus={() => { setOpen(true); setQuery(''); }}
                onChange={e => { setQuery(e.target.value); setOpen(true); }}
                onBlur={() => {
                    // Klick in die Liste abwarten; getippter Text ohne Treffer bleibt als freier Wert
                    blurTimer.current = window.setTimeout(() => {
                        if (query !== null && query.trim() && query !== (current?.label ?? '')) onChange(query.trim());
                        setQuery(null);
                        setOpen(false);
                    }, 150);
                }}
                onKeyDown={e => {
                    if (e.key === 'Enter' && shown[0]) { e.preventDefault(); pick(shown[0].value); }
                    if (e.key === 'Escape') { setQuery(null); setOpen(false); }
                }} />
            {open && options.length > 0 && (
                <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
                    data-testid={testId ? `${testId}-options` : undefined}
                    onMouseDown={e => { e.preventDefault(); if (blurTimer.current) window.clearTimeout(blurTimer.current); }}>
                    {shown.map((o, i) => (
                        <button key={`${o.value}-${i}`} type="button" className={cn('flex w-full items-baseline gap-2 rounded px-2 py-1 text-left text-sm hover:bg-accent', o.value === value && 'bg-accent')}
                            data-testid="search-option" data-value={o.value} onClick={() => pick(o.value)}>
                            <span className="truncate">{o.label}</span>
                            {o.group && <span className="ml-auto shrink-0 text-xs text-muted-foreground">{o.group}</span>}
                        </button>
                    ))}
                    {shown.length === 0 && <p className="px-2 py-1 text-sm text-muted-foreground">{t('No match – the text is used as is.')}</p>}
                </div>
            )}
        </div>
    );
}

export interface SpellOption { key: string; label: string; data?: Record<string, unknown> }

/** Zauber einer Kampagne oder – ohne Kampagne – die Zauber der Vorlage. */
export function spellOptionsOf(template: GameTemplate, spells: SpellOption[] | undefined, language: Lang): SpellOption[] {
    if (spells?.length) return spells;
    return (template.spells?.entries ?? []).map(({ key, label, ...data }) => ({ key, label: labelText(label, language) || key, data }));
}

/**
 * Auswahl für den Wert eines Modifikators: Varianten (Vorteil/Nachteil), Einträge einer Chips-Liste (Sprachen, Resistenzen,
 * Zustände …), beim Zauberzugang Klassen und einzelne Zauber (`#schlüssel`). Leer = freie Eingabe (Zahl/Formel).
 */
export function modifierValueOptions(template: GameTemplate, target: string, op: ModifierOp, spells: SpellOption[], language: Lang, t: (key: any) => string): SearchOption[] {
    if (op === 'variant') {
        const seen = new Map<string, SearchOption>();
        for (const check of template.checks ?? []) for (const v of check.variants ?? []) if (!seen.has(v.key)) seen.set(v.key, { value: v.key, label: L(v.label, language) || v.key });
        return [...seen.values()];
    }
    if (op !== 'append') return [];
    const list = (template.lists ?? []).find(l => l.key === target && l.type === 'chips');
    if (!list) return [];
    const options: SearchOption[] = (list.entries ?? []).map(e => ({ value: e.key, label: L(e.label, language) || e.key }));
    // Liste, aus der eine Zauberliste ihren Zugang liest
    const access = (template.lists ?? []).find(l => l.spellAccess?.list === list.key)?.spellAccess;
    if (access) {
        const classes = new Set<string>();
        for (const spell of spells) {
            const raw = spell.data?.[access.field];
            for (const c of (Array.isArray(raw) ? raw.map(String) : String(raw ?? '').split(/[,;]/)).map(x => x.trim().toLowerCase()).filter(Boolean)) classes.add(c);
        }
        for (const c of [...classes].sort()) options.push({ value: c, label: c.charAt(0).toUpperCase() + c.slice(1), group: t('Spell list') });
        for (const spell of [...spells].sort((a, b) => a.label.localeCompare(b.label, language))) options.push({ value: `#${spell.key}`, label: spell.label, group: t('Spell') });
    }
    return options;
}
