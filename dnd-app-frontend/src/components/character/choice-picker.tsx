'use client';

import { useMemo, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import {
    CHOICE_ADV_PREFIX, CHOICE_FREE_PREFIX, labelText,
    type ComputedChip, type ComputedChoice, type ComputedChoiceOption, type ComputedPick, type ComputedSheet, type FeatureEffect, type GameTemplate,
} from '@tavern/shared';
import { Calculator, ChevronRight, CircleAlert, Hand, ListChecks, Plus, SlidersHorizontal, X } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { TemplateIconView } from '@/components/templates/template-icon';

/**
 * Merkmale & Talente: Wirkung (rechnet die App / teilweise / selbst anwenden), Auswahlen an Merkmalen (Kampfstil,
 * Expertise, Talente …) mit verschachtelten Unterauswahlen, Detailfenster eines Chips und Übersicht aller Auswahlen.
 * Rechnen nur mit der Engine (`sheet.choices`, `sheet.picks`); Änderungen gehen als `onPick(id, keys, removed?)` hinaus.
 */

export type PickHandler = (id: string, keys: string[], removed?: number) => void;

const EFFECT_STYLE: Record<FeatureEffect, string> = {
    auto: 'border-emerald-600/50 bg-emerald-600/10 text-emerald-800 dark:text-emerald-300',
    partial: 'border-sky-600/50 bg-sky-600/10 text-sky-800 dark:text-sky-300',
    manual: 'border-amber-600/60 bg-amber-500/10 text-amber-900 dark:text-amber-300',
};

/** Kennzeichnung, ob die App ein Merkmal rechnet. */
export function EffectBadge({ effect, compact, className }: { effect?: FeatureEffect; compact?: boolean; className?: string }) {
    const { t } = useI18n();
    if (!effect) return null;
    const text = effect === 'auto' ? t('Calculated') : effect === 'partial' ? t('Partly calculated') : t('Apply yourself');
    const hint = effect === 'auto' ? t('The app includes this in your values.') : effect === 'partial'
        ? t('Part of it is included in your values, the rest you apply yourself (see description).')
        : t('The app cannot calculate this (e.g. situational advantage). Keep it in mind during play.');
    const Icon = effect === 'auto' ? Calculator : effect === 'partial' ? SlidersHorizontal : Hand;
    return (
        <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-medium leading-none', EFFECT_STYLE[effect], className)}
            title={hint} data-testid="effect-badge" data-effect={effect}>
            <Icon className="h-3 w-3" aria-hidden="true" />{!compact && text}
            {compact && <span className="sr-only">{text}</span>}
        </span>
    );
}

/** Darf der Betrachter diese Auswahl ändern? Talente aus Aufstieg und frei vergebene nur der DM. */
export const canEditChoice = (id: string, isDm: boolean, readOnly?: boolean) =>
    !readOnly && (isDm || !(id.startsWith(CHOICE_ADV_PREFIX) || id.startsWith(CHOICE_FREE_PREFIX)));

/** Grund, warum eine Option nicht wählbar ist. */
export function useReason() {
    const { t } = useI18n();
    return (option: ComputedChoiceOption) => option.reason === 'taken' ? t('already taken') : option.reason === 'requires' ? t('prerequisite not met') : option.reason === 'max' ? t('already chosen') : '';
}

/** Option mit Beschreibung (für Auswahllisten). */
export function OptionText({ option }: { option: { label: string; description?: string; effect?: FeatureEffect; icon?: string } }) {
    return (
        <span className="flex min-w-0 flex-col py-0.5">
            <span className="flex items-center gap-1.5 font-medium">
                {option.icon && <TemplateIconView icon={option.icon} className="h-4 w-4" />}
                {option.label}
                <EffectBadge effect={option.effect} compact />
            </span>
            {option.description && <span className="line-clamp-2 max-w-md whitespace-normal text-xs text-muted-foreground">{option.description}</span>}
        </span>
    );
}

/**
 * Eine Auswahl (z. B. „Kampfstil wählen“): getroffene Wahlen mit Beschreibung, Auswahlliste für die offenen, Unterauswahlen
 * gewählter Einträge (z. B. Fertigkeiten des Talents „Geschickt“) darunter.
 */
export function ChoicePicker({ choice, all, onPick, editable, required, testId = 'choice', hideFeature, showSource }: {
    choice: ComputedChoice;
    /** alle Auswahlen (für Unterauswahlen) */
    all: ComputedChoice[];
    onPick?: PickHandler;
    editable: boolean;
    /** Pflicht im Aufstieg (Rahmen hervorheben) */
    required?: boolean;
    testId?: string;
    /** Beschreibung des Merkmals steht schon daneben */
    hideFeature?: boolean;
    /** Herkunft (z. B. „Magier“, „Geschickt“) mit anzeigen */
    showSource?: boolean;
}) {
    const { t } = useI18n();
    const reason = useReason();
    const stored = choice.picked.map(p => p.key);
    const canAdd = editable && !!onPick && stored.length < choice.count;
    const options = choice.options;
    const nested = (index: number) => all.filter(c => c.depth === choice.depth + 1 && c.id.startsWith(`${choice.id}#${index}>`));
    return (
        <div className={cn('rounded-md border bg-background/60 p-2', required && choice.missing > 0 && 'border-amber-500 ring-1 ring-amber-500', !choice.active && 'opacity-60')}
            data-testid={testId} data-choice={choice.id} data-missing={choice.missing}>
            <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium">{choice.label}</span>
                {showSource && choice.source && <span className="text-xs text-muted-foreground">· {choice.source}</span>}
                <span className="text-xs text-muted-foreground">{t('{{picked}} of {{count}}', { picked: String(stored.length), count: String(choice.count) })}</span>
                {choice.optional && <span className="text-xs text-muted-foreground">({t('optional')})</span>}
                {choice.active && choice.missing > 0 && !choice.optional && (
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 dark:text-amber-300"><CircleAlert className="h-3.5 w-3.5" />{t('{{n}} open', { n: String(choice.missing) })}</span>
                )}
            </div>
            {choice.featureDescription && choice.depth === 0 && !hideFeature && <p className="mt-1 text-xs text-muted-foreground">{choice.featureDescription}</p>}
            {choice.picked.length > 0 && (
                <ul className="mt-2 flex flex-col gap-1.5">
                    {choice.picked.map(p => (
                        <li key={`${p.key}-${p.index}`} className="rounded border bg-background p-2 text-sm" data-testid={`${testId}-picked`} data-key={p.key}>
                            <div className="flex items-center gap-1.5">
                                {p.icon && <TemplateIconView icon={p.icon} className="h-4 w-4" />}
                                <span className="flex-1 font-medium">{p.label}</span>
                                <EffectBadge effect={p.effect} />
                                {editable && onPick && (
                                    <button type="button" className="rounded p-0.5 hover:bg-muted" aria-label={t('Remove')} data-testid={`${testId}-remove`}
                                        onClick={() => onPick(choice.id, stored.filter((_, i) => i !== p.index), p.index)}><X className="h-3.5 w-3.5" /></button>
                                )}
                            </div>
                            {p.description && <p className="mt-0.5 text-xs text-muted-foreground">{p.description}</p>}
                            <FeatureList features={p.features} />
                            {nested(p.index).map(sub => (
                                <div key={sub.id} className="mt-2"><ChoicePicker choice={sub} all={all} onPick={onPick} editable={editable} required={required} testId={testId} /></div>
                            ))}
                        </li>
                    ))}
                </ul>
            )}
            {canAdd && (
                <Select value="" onValueChange={key => onPick!(choice.id, [...stored, key])}>
                    <SelectTrigger className="mt-2 h-auto min-h-8" data-testid={`${testId}-select`}><SelectValue placeholder={t('Choose…')} /></SelectTrigger>
                    <SelectContent className="max-h-80">
                        {options.map(o => (
                            <SelectItem key={o.key} value={o.key} disabled={!o.available} data-testid={`${testId}-option`} data-key={o.key} data-available={o.available}>
                                <OptionText option={{ ...o, description: o.available ? o.description : `${reason(o)} · ${o.description}` }} />
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            )}
        </div>
    );
}

/** Teilmerkmale eines Talents o. Ä. mit Wirkung. */
function FeatureList({ features }: { features: ComputedPick['features'] }) {
    if (!features.length) return null;
    return (
        <ul className="mt-1.5 flex flex-col gap-1 border-l-2 pl-2">
            {features.map(f => (
                <li key={f.key} className="text-xs" data-testid="pick-feature" data-effect={f.effect}>
                    <span className="inline-flex items-center gap-1.5 font-medium">{f.label}<EffectBadge effect={f.effect} compact /></span>
                    {f.description && <span className="block text-muted-foreground">{f.description}</span>}
                </li>
            ))}
        </ul>
    );
}

/**
 * Ein Merkmal/Talent als aufklappbare Zeile (statt Detailfenster): Kopf mit Name, Quelle, Wirkung und offenen Auswahlen,
 * aufgeklappt Beschreibung, Merkmale des Eintrags und die Auswahlen daran.
 */
export function FeatureRow({ chip, sheet, isDm, readOnly, onPick, open, onToggle, openCount, removeButton, extra }: {
    chip: ComputedChip;
    sheet: ComputedSheet;
    isDm: boolean;
    readOnly?: boolean;
    onPick?: PickHandler;
    open: boolean;
    onToggle: () => void;
    /** offene Auswahlen an diesem Merkmal */
    openCount: number;
    /** im Bearbeiten-Modus: Knopf zum Entfernen (eigene/alte Einträge) */
    removeButton?: ReactNode;
    /** weitere Knöpfe in der Kopfzeile (Würfe und Bearbeiten eigener Merkmale) */
    extra?: ReactNode;
}) {
    const { t } = useI18n();
    const pick = sheet.picks.find(p => p.key === chip.key && p.source === chip.source && p.active);
    const choices = (chip.choiceIds ?? []).map(id => sheet.choices.find(c => c.id === id)).filter((c): c is ComputedChoice => !!c);
    const bodyId = `feature-${chip.key}-${chip.source ?? ''}`.replace(/[^a-zA-Z0-9_-]/g, '_');
    return (
        <div className="rounded-md border border-[hsl(var(--border))] bg-background/40" data-testid="sheet-chip" data-key={chip.key} data-effect={chip.effect}
            data-open={openCount || undefined} data-expanded={open}>
            <div className="flex flex-wrap items-center gap-1">
                <button type="button" className={cn('flex flex-1 items-center gap-1.5 px-2 py-1.5 text-left text-sm', extra ? 'min-w-[9rem]' : 'min-w-0')} onClick={onToggle}
                    aria-expanded={open} aria-controls={bodyId} data-testid="sheet-chip-toggle">
                    <ChevronRight className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-90')} />
                    {pick?.icon && <TemplateIconView icon={pick.icon} className="h-4 w-4 shrink-0" />}
                    <span className="min-w-0 truncate font-semibold">{chip.label}</span>
                    {chip.source && <span className="min-w-0 truncate text-xs text-muted-foreground">· {chip.source}</span>}
                    <span className="ml-auto flex shrink-0 items-center gap-1">
                        {chip.effect && <EffectBadge effect={chip.effect} compact className="px-1 py-0" />}
                        {openCount > 0 && <span className="rounded-full bg-amber-600 px-1.5 text-[10px] font-bold leading-4 text-white" title={t('{{n}} open', { n: String(openCount) })}>{openCount}</span>}
                    </span>
                </button>
                {extra && <span className="ml-auto flex flex-wrap items-center justify-end gap-1 py-1 pl-2 pr-1">{extra}</span>}
                {removeButton && <span className="pr-2">{removeButton}</span>}
            </div>
            {open && (
                <div id={bodyId} className="space-y-2 border-t border-[hsl(var(--border))] px-3 py-2" data-testid="feature-detail" data-key={chip.key}>
                    {chip.effect && <EffectBadge effect={chip.effect} />}
                    {chip.description
                        ? <div className="prose prose-sm max-w-none text-sm dark:prose-invert [&_p]:my-1"><ReactMarkdown>{chip.description}</ReactMarkdown></div>
                        : <p className="text-sm text-muted-foreground">{t('No description.')}</p>}
                    {pick && <FeatureList features={pick.features} />}
                    {choices.map(c => (
                        <ChoicePicker key={c.id} choice={c} all={sheet.choices} onPick={onPick} editable={canEditChoice(c.id, isDm, readOnly)} testId="detail-choice" hideFeature />
                    ))}
                </div>
            )}
        </div>
    );
}

/**
 * Übersicht aller Auswahlen des Charakters (wie im Charakter-Builder von DnD Beyond): offene zuerst, gruppiert nach Quelle.
 * Der DM kann zusätzlich Einträge aus Auswahl-Katalogen frei vergeben (`free:<katalog>`).
 */
export function ChoicesDialog({ template, sheet, isDm, readOnly, onPick, onOpenChange }: {
    template: GameTemplate;
    sheet: ComputedSheet;
    isDm: boolean;
    readOnly?: boolean;
    onPick?: PickHandler;
    onOpenChange: (open: boolean) => void;
}) {
    const { t, language } = useI18n();
    const [showAll, setShowAll] = useState(false);
    const top = sheet.choices.filter(c => c.depth === 0 && c.active && !c.id.startsWith(CHOICE_FREE_PREFIX));
    const shown = showAll ? top : top.filter(c => c.missing > 0 || c.picked.some((_, i) => sheet.choices.some(s => s.id.startsWith(`${c.id}#${i}>`) && s.missing > 0)));
    const groups = useMemo(() => {
        const map = new Map<string, ComputedChoice[]>();
        for (const c of [...shown].sort((a, b) => Number(b.missing > 0) - Number(a.missing > 0))) {
            if (!map.has(c.source)) map.set(c.source, []);
            map.get(c.source)!.push(c);
        }
        return [...map.entries()];
    }, [shown]);
    const pools = (template.catalogs ?? []).filter(c => c.pool && !c.disabled);
    return (
        <Dialog open onOpenChange={onOpenChange}>
            <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto" data-testid="choices-dialog">
                <DialogHeader>
                    <DialogTitle>{t('Features & choices')}</DialogTitle>
                    <DialogDescription>{t('Choices from class, species, background and feats. Effects marked “Calculated” are included in your values.')}</DialogDescription>
                </DialogHeader>
                <div className="flex items-center gap-2">
                    <Button size="sm" variant={showAll ? 'outline' : 'default'} onClick={() => setShowAll(false)} data-testid="choices-open">{t('Open ({{n}})', { n: String(sheet.pendingChoices) })}</Button>
                    <Button size="sm" variant={showAll ? 'default' : 'outline'} onClick={() => setShowAll(true)} data-testid="choices-all">{t('All')}</Button>
                </div>
                {groups.length === 0 && <p className="text-sm text-muted-foreground" data-testid="choices-none">{t('Nothing left to choose.')}</p>}
                {groups.map(([source, list]) => (
                    <section key={source} className="flex flex-col gap-2">
                        <h3 className="text-xs uppercase tracking-wide text-muted-foreground">{source}</h3>
                        {list.map(c => <ChoicePicker key={c.id} choice={c} all={sheet.choices} onPick={onPick} editable={canEditChoice(c.id, isDm, readOnly)} />)}
                    </section>
                ))}
                {isDm && !readOnly && onPick && pools.length > 0 && (
                    <section className="flex flex-col gap-2 border-t pt-3" data-testid="choices-free">
                        <h3 className="text-sm font-semibold">{t('Grant freely (DM)')}</h3>
                        <p className="text-xs text-muted-foreground">{t('Add entries independent of level and prerequisites, e.g. as a reward.')}</p>
                        {pools.map(pool => {
                            const id = `${CHOICE_FREE_PREFIX}${pool.key}`;
                            const stored = sheet.picks.filter(p => p.id === id).sort((a, b) => a.index - b.index);
                            const keys = stored.map(p => p.key);
                            return (
                                <div key={pool.key} className="rounded-md border p-2" data-testid="choices-free-pool" data-catalog={pool.key}>
                                    <p className="text-sm font-medium">{labelText(pool.label, language) || pool.key}</p>
                                    <div className="mt-1 flex flex-wrap gap-1.5">
                                        {stored.map(p => (
                                            <span key={`${p.key}-${p.index}`} className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs">
                                                {p.label}
                                                <button type="button" aria-label={t('Remove')} onClick={() => onPick(id, keys.filter((_, i) => i !== p.index), p.index)}><X className="h-3 w-3" /></button>
                                            </span>
                                        ))}
                                    </div>
                                    <Select value="" onValueChange={key => onPick(id, [...keys, key])}>
                                        <SelectTrigger className="mt-2 h-8 w-64" data-testid="choices-free-select"><Plus className="mr-1 h-3.5 w-3.5" /><SelectValue placeholder={t('Add…')} /></SelectTrigger>
                                        <SelectContent className="max-h-80">
                                            {pool.entries.filter(e => e.repeatable || !sheet.pickCounts[`${pool.key}.${e.key}`]).map(e => (
                                                <SelectItem key={e.key} value={e.key}>{labelText(e.label, language) || e.key}</SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>
                            );
                        })}
                    </section>
                )}
            </DialogContent>
        </Dialog>
    );
}

/** Knopf „Auswahlen“ mit Zahl der offenen (im Kopf des Merkmal-Blocks). */
export function ChoicesButton({ pending, onClick }: { pending: number; onClick: () => void }) {
    const { t } = useI18n();
    return (
        <Button size="sm" variant="outline" className={cn('cr-btn cr-sm h-7 gap-1 px-2', pending > 0 && 'border-amber-600 text-amber-900 dark:text-amber-300')}
            onClick={onClick} data-testid="sheet-choices" data-pending={pending}>
            <ListChecks className="h-3.5 w-3.5" />{t('Choices')}
            {pending > 0 && <span className="rounded-full bg-amber-600 px-1.5 text-[10px] font-bold leading-4 text-white">{pending}</span>}
        </Button>
    );
}
