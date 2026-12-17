'use client';

import ReactMarkdown from 'react-markdown';
import { indexTemplate, labelText, type ComputedCatalog, type ComputedSheet, type GameTemplate } from '@tavern/shared';
import { Check, Lock, PackagePlus } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { TemplateIconView } from '@/components/templates/template-icon';
import { canEditChoice, ChoicePicker, EffectBadge, type PickHandler } from './choice-picker';

/** Bedingung lesbar machen: `stufe >= 3` → „Stufe 3+“, sonst die Formel. */
export function conditionText(template: GameTemplate, condition: string | undefined, language: string): string | null {
    if (!condition) return null;
    const m = /^\s*([a-z][a-z0-9_]*)\s*>=\s*(\d+)\s*$/.exec(condition);
    if (m) {
        const def = indexTemplate(template).values.get(m[1]);
        return `${labelText(def?.label, language) || m[1]} ${m[2]}+`;
    }
    return condition;
}

/**
 * Details eines gewählten Katalog-Eintrags (Klasse, Spezies, Hintergrund …): Beschreibung, Merkmale (aktiv/noch nicht),
 * Startausrüstung mit Knopf zum Übernehmen (einmal je Eintrag, der Server prüft).
 */
export function CatalogDetailDialog({ template, catalogKey, computed, open, onOpenChange, pendingStartItems, onTakeStartItems, sheet, isDm, onPick }: {
    template: GameTemplate;
    catalogKey: string;
    computed: ComputedCatalog;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Startausrüstung ist für diesen Eintrag noch offen. */
    pendingStartItems: boolean;
    onTakeStartItems?: (id: string) => void;
    /** Für Auswahlen an Merkmalen (Kampfstil, Expertise …). */
    sheet?: ComputedSheet;
    isDm?: boolean;
    onPick?: PickHandler;
}) {
    const { t, language } = useI18n();
    const catalog = (template.catalogs ?? []).find(c => c.key === catalogKey);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto" data-testid="catalog-detail" data-catalog={catalogKey} data-entry={computed.key ?? ''}>
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <TemplateIconView icon={computed.icon} className="h-8 w-8" />
                        {computed.label}
                    </DialogTitle>
                    <DialogDescription>{labelText(catalog?.label, language) || catalogKey}</DialogDescription>
                </DialogHeader>
                {computed.parentMismatch && (
                    <p className="rounded-md border border-amber-500 bg-amber-50 p-2 text-sm text-amber-900 dark:bg-amber-950 dark:text-amber-200" data-testid="catalog-parent-mismatch">
                        {t('This entry does not belong to the current choice above it and has no effect.')}
                    </p>
                )}
                {computed.custom && <p className="text-sm text-muted-foreground">{t('Own entry without values from the template.')}</p>}
                {computed.description && (
                    <div className="prose prose-sm max-w-none dark:prose-invert text-sm [&_p]:my-1">
                        <ReactMarkdown>{computed.description}</ReactMarkdown>
                    </div>
                )}
                {computed.features.length > 0 && (
                    <section className="flex flex-col gap-1.5">
                        <h3 className="font-semibold">{t('Features')}</h3>
                        <ul className="flex flex-col gap-1.5">
                            {computed.features.map(f => {
                                const when = conditionText(template, f.if, language);
                                const choice = f.choiceId && sheet ? sheet.choices.find(c => c.id === f.choiceId) : undefined;
                                return (
                                    <li key={f.key} className={cn('rounded-md border p-2 text-sm', !f.active && 'opacity-60')} data-testid="catalog-feature" data-active={f.active}>
                                        <div className="flex items-center gap-1.5 font-medium">
                                            {f.active ? <Check className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-label={t('Active')} /> : <Lock className="h-4 w-4" aria-label={t('Not yet')} />}
                                            <span className="flex-1">{f.label}</span>
                                            {when && <span className="text-xs font-normal text-muted-foreground">{when}</span>}
                                            <EffectBadge effect={f.effect} />
                                        </div>
                                        {f.description && <div className="prose prose-sm mt-0.5 max-w-none text-sm text-muted-foreground dark:prose-invert [&_p]:my-1"><ReactMarkdown>{f.description}</ReactMarkdown></div>}
                                        {choice && sheet && f.active && (
                                            <div className="mt-2"><ChoicePicker choice={choice} all={sheet.choices} onPick={onPick} editable={!!onPick && canEditChoice(choice.id, !!isDm)} testId="catalog-choice" hideFeature /></div>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                )}
                {computed.items.length > 0 && (
                    <section className="flex flex-col gap-1.5">
                        <h3 className="font-semibold">{t('Starting equipment')}</h3>
                        <ul className="list-disc pl-5 text-sm" data-testid="catalog-items">
                            {computed.items.map((item, i) => <li key={i}>{(item.quantity ?? 1) > 1 ? `${item.quantity}× ` : ''}{item.name}</li>)}
                        </ul>
                        {pendingStartItems && onTakeStartItems && computed.key ? (
                            <Button size="sm" className="self-start" onClick={() => onTakeStartItems(`${catalogKey}:${computed.key}`)} data-testid="catalog-take-items">
                                <PackagePlus className="mr-1 h-4 w-4" />{t('Take starting equipment')}
                            </Button>
                        ) : !pendingStartItems && computed.key && !computed.parentMismatch ? (
                            <p className="text-xs text-muted-foreground" data-testid="catalog-items-taken">{t('Already taken into the inventory.')}</p>
                        ) : null}
                        <p className="text-xs text-muted-foreground">{t('Items with the same name from the grimoire are used, everything else becomes a free item.')}</p>
                    </section>
                )}
            </DialogContent>
        </Dialog>
    );
}
