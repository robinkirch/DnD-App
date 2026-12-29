'use client';

import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { attacksPerAction, type ComputedSheet, type GameTemplate, type RollSource, type TurnAttack, type TurnGroup } from '@tavern/shared';
import { ChevronRight, Dices, Swords } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { TemplateIconView } from '@/components/templates/template-icon';
import type { SpellRecord } from '@/lib/data-service';
import type { TurnControl } from '@/components/combat/use-turn-control';
import { EffectBadge } from './choice-picker';
import { SpellRows, type CastHandler } from './spell-rows';
import { signed } from './sheet-utils';
import { UNPROFICIENT_ROW, UnproficientBadge } from './proficiency-badge';

/**
 * Was der Charakter je Aktion des Zugs tun kann (Aktion, Bonusaktion, Reaktion … laut Vorlage): Angriffe der ausgerüsteten
 * Items, Merkmale, Zauber und was jedem offensteht. Sortiert hat die Engine (`turnGroups`), hier Anzeige, Würfe und „Anwenden“.
 * Mit `turn` (laufender Kampf) zeigt jede Aktion, ob sie schon verbraucht ist; Angriffe und Zauber hakt der Server beim Würfeln ab.
 */
export function TurnOptions({ template, sheet, groups, spells, turn, outdated, onRoll, onCast, onShowSpell }: {
    template: GameTemplate;
    sheet: ComputedSheet;
    groups: TurnGroup[];
    spells: SpellRecord[];
    turn?: TurnControl | null;
    outdated?: boolean;
    onRoll?: (source: RollSource) => void;
    onCast?: CastHandler;
    onShowSpell?: (spell: SpellRecord) => void;
}) {
    const { t } = useI18n();
    const [open, setOpen] = useState<Set<string>>(() => new Set());
    const toggle = (key: string) => setOpen(prev => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });
    const attacks = attacksPerAction(template, sheet.values);
    const rowsOf = (list: TurnGroup['spells']) => (
        <SpellRows template={template} sheet={sheet} turnKey={turn?.key} outdated={outdated} onRoll={onRoll} onCast={onCast} onShowSpell={onShowSpell}
            items={list.flatMap(s => { const spell = spells.find(x => x.key === s.key); return spell ? [{ spell, ...(s.item ? { viaItem: s.item } : {}) }] : []; })} />
    );
    return (
        <div className="flex flex-col gap-4" data-testid="turn-options">
            {groups.map((group, n) => {
                const ready = group.spells.filter(s => s.ready);
                const waiting = group.spells.filter(s => !s.ready);
                const own = group.attacks.length + group.features.length + group.spells.length > 0;
                const more = `${group.key}:options`;
                const unprepared = `${group.key}:unprepared`;
                const use = turn?.useOf(group.key);
                const spent = !!use && use.used >= use.max;
                const attacksLeft = use && use.attacks > 0 && use.attacks < use.attacksMax ? use.attacksMax - use.attacks : 0;
                const apply = (extraTurn?: string[]): Apply | undefined => {
                    if (!turn || (!extraTurn?.length && !turn.open(group.key))) return undefined;
                    return extraTurn?.length
                        ? { label: `+1 ${groups.find(g => g.key === extraTurn[0])?.label ?? ''}`.trim(), disabled: turn.busy || !turn.isTurn, run: () => extraTurn.forEach(turn.extra) }
                        : { label: t('Use'), disabled: turn.busy || spent, run: () => turn.spend(group.key) };
                };
                return (
                    <section key={group.key} aria-label={group.label} data-testid="turn-group" data-action={group.key}>
                        <h4 className="mb-1.5 flex items-center gap-1.5 border-b border-[hsl(var(--border))] pb-1 font-bold">
                            {group.icon && <TemplateIconView icon={group.icon} className="h-4 w-4 shrink-0" />}
                            <span className={cn(spent && 'line-through opacity-60')}>{group.label}</span>
                            {n === 0 && attacks > 1 && <span className="text-xs font-normal text-muted-foreground">· {t('{{n}} attacks per action', { n: String(attacks) })}</span>}
                            {group.anytime && <span className="text-xs font-normal text-muted-foreground">· {t('also on the turns of others')}</span>}
                            {use && (
                                <span className="ml-auto whitespace-nowrap text-xs font-bold" data-testid="turn-group-state" data-used={use.used} data-max={use.max}>
                                    {attacksLeft ? t('{{n}} attack(s) left', { n: String(attacksLeft) }) : spent ? t('used up') : use.max > 1 ? t('{{n}} of {{max}} free', { n: String(use.max - use.used), max: String(use.max) }) : t('still free')}
                                </span>
                            )}
                        </h4>
                        <div className="flex flex-col gap-1">
                            {group.attacks.map(a => <AttackRow key={`${a.itemId}-${a.index}`} attack={a} onRoll={onRoll} />)}
                            {group.features.map((f, i) => {
                                const key = `${group.key}:${f.source}:${f.key}:${i}`;
                                return (
                                    <Row key={key} label={f.label} hint={f.source} open={open.has(key)} onToggle={() => toggle(key)} testId="turn-feature" dataKey={f.key} apply={apply(f.extraTurn)}>
                                        <EffectBadge effect={f.effect} />
                                        {f.description
                                            ? <div className="prose prose-sm max-w-none text-sm dark:prose-invert [&_p]:my-1"><ReactMarkdown>{f.description}</ReactMarkdown></div>
                                            : <p className="text-sm text-muted-foreground">{t('No description.')}</p>}
                                    </Row>
                                );
                            })}
                            {ready.length > 0 && rowsOf(ready)}
                            {waiting.length > 0 && (
                                <Row label={t('Not prepared ({{count}})', { count: String(waiting.length) })} open={open.has(unprepared)} onToggle={() => toggle(unprepared)} testId="turn-unprepared" quiet>
                                    {rowsOf(waiting)}
                                </Row>
                            )}
                            {!own && group.options.length === 0 && <p className="text-sm text-muted-foreground">{t('Nothing of your own here.')}</p>}
                            {group.options.length > 0 && (
                                <Row label={t('Anyone can do this ({{count}})', { count: String(group.options.length) })} open={open.has(more)} onToggle={() => toggle(more)} testId="turn-anyone" quiet>
                                    <ul className="flex flex-col gap-1.5 text-sm">
                                        {group.options.map(o => (
                                            <li key={o.key} className="flex items-start gap-2">
                                                <span className="min-w-0 flex-1"><b>{o.label}</b>{o.description && `: ${o.description}`}</span>
                                                <ApplyButton name={o.label} apply={apply()} />
                                            </li>
                                        ))}
                                    </ul>
                                </Row>
                            )}
                        </div>
                    </section>
                );
            })}
        </div>
    );
}

interface Apply { label: string; disabled: boolean; run: () => void }

/** „Anwenden“ im laufenden Kampf: hakt die Aktion ab bzw. gibt eine zusätzliche. */
function ApplyButton({ name, apply }: { name: string; apply?: Apply }) {
    if (!apply) return null;
    return (
        <button type="button" disabled={apply.disabled} onClick={apply.run} aria-label={`${apply.label}: ${name}`} data-testid="turn-apply"
            className="inline-flex min-h-8 shrink-0 items-center rounded-md border border-[hsl(var(--border))] bg-background px-2 text-sm font-semibold hover:bg-muted disabled:opacity-50">{apply.label}</button>
    );
}

function Row({ label, hint, open, onToggle, children, testId, dataKey, quiet, apply }: {
    label: string; hint?: string; open: boolean; onToggle: () => void; children: React.ReactNode; testId: string; dataKey?: string; quiet?: boolean; apply?: Apply;
}) {
    return (
        <div className={cn('rounded-md border border-[hsl(var(--border))]', quiet ? 'border-dashed' : 'bg-background/40')} data-testid={testId} data-key={dataKey}>
            <div className="flex items-center gap-1 pr-1">
            <button type="button" className="flex min-w-0 flex-1 items-center gap-1.5 px-2 py-1.5 text-left text-sm" onClick={onToggle} aria-expanded={open}>
                <ChevronRight className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-90')} aria-hidden="true" />
                <span className={cn('min-w-0', quiet ? 'text-muted-foreground' : 'font-semibold')}>{label}</span>
                {hint && <span className="min-w-0 truncate text-xs text-muted-foreground">· {hint}</span>}
            </button>
            <ApplyButton name={label} apply={apply} />
            </div>
            {open && <div className="space-y-2 border-t border-[hsl(var(--border))] px-3 py-2">{children}</div>}
        </div>
    );
}

function AttackRow({ attack: a, onRoll }: { attack: TurnAttack; onRoll?: (source: RollSource) => void }) {
    const { t } = useI18n();
    const bonus = a.bonus === null ? '' : signed(a.bonus);
    const damage = [a.damage?.replace(/(\w)[+-]0(?!\d)/g, '$1'), a.damageType].filter(Boolean).join(' ');
    const roll = (part: 'attack' | 'damage') => onRoll?.({ type: 'action', itemId: a.itemId, index: a.index, part });
    return (
        <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2 py-1.5 text-sm', a.proficient ? 'border-[hsl(var(--border))] bg-background/40' : UNPROFICIENT_ROW)}
            data-testid="turn-attack" data-item={a.itemId} data-proficient={a.proficient}>
            <Swords className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 basis-24"><b>{a.name}</b>{a.label && <span className="text-xs text-muted-foreground"> · {a.label}</span>}</span>
            {!a.proficient && <UnproficientBadge note={a.unproficientNote} />}
            {onRoll ? (
                <span className="flex flex-wrap gap-1">
                    <button type="button" className="inline-flex min-h-8 items-center gap-1 rounded-md border border-[hsl(var(--border))] bg-background px-2 font-semibold hover:bg-muted" onClick={() => roll('attack')}
                        aria-label={`${t('Attack')}: ${a.name} ${bonus}`} data-testid="turn-attack-roll"><Dices className="h-3.5 w-3.5" aria-hidden="true" />{bonus || t('Attack')}</button>
                    {damage && (
                        <button type="button" className="inline-flex min-h-8 items-center rounded-md border border-[hsl(var(--border))] bg-background px-2 hover:bg-muted" onClick={() => roll('damage')}
                            aria-label={`${t('Damage')}: ${a.name} ${damage}`} data-testid="turn-damage-roll">{damage}</button>
                    )}
                </span>
            ) : <span>{[bonus, damage].filter(Boolean).join(' · ')}</span>}
        </div>
    );
}
