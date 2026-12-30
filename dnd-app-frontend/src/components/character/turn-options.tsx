'use client';

import { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { attacksPerAction, type CharacterCustomFeature, type CharacterData, type ComputedSheet, type GameTemplate, type RollSource, type TurnAttack, type TurnGroup } from '@tavern/shared';
import { ChevronRight, Dices, Pencil, Plus, Swords } from 'lucide-react';
import { BlockedHint } from './blocked-hint';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { TemplateIconView } from '@/components/templates/template-icon';
import type { SpellRecord } from '@/lib/data-service';
import type { TurnControl } from '@/components/combat/use-turn-control';
import { EffectBadge } from './choice-picker';
import { SpellRows, type CastHandler } from './spell-rows';
import { signed } from './sheet-utils';
import { UNPROFICIENT_ROW, UnproficientBadge } from './proficiency-badge';
import { CustomFeatureDialog, CustomRolls, RollButtons, removeCustomFeature, upsertCustomFeature } from './custom-feature';

/**
 * Was der Charakter je Aktion des Zugs tun kann (Aktion, Bonusaktion, Reaktion … laut Vorlage): Angriffe der ausgerüsteten
 * Items, Merkmale, Zauber und was jedem offensteht. Sortiert hat die Engine (`turnGroups`), hier Anzeige, Würfe und „Anwenden“.
 * Mit `turn` (laufender Kampf) zeigt jede Aktion, ob sie schon verbraucht ist; Angriffe und Zauber hakt der Server beim Würfeln ab.
 */
export function TurnOptions({ template, sheet, groups, spells, turn, outdated, onRoll, onCast, onShowSpell, isDm, onChange }: {
    template: GameTemplate;
    sheet: ComputedSheet;
    groups: TurnGroup[];
    spells: SpellRecord[];
    turn?: TurnControl | null;
    outdated?: boolean;
    onRoll?: (source: RollSource) => void;
    onCast?: CastHandler;
    onShowSpell?: (spell: SpellRecord) => void;
    /** DM: eigene Aktionen anlegen und bearbeiten (über `onChange`) */
    isDm?: boolean;
    onChange?: (update: (d: CharacterData) => CharacterData) => void;
}) {
    const { t } = useI18n();
    const [open, setOpen] = useState<Set<string>>(() => new Set());
    // Zwischenüberschriften: anfangs auf (Angriffe, Merkmale, Zaubertricks) bzw. zu (Zauber); gemerkt wird nur, was davon abweicht
    const [flipped, setFlipped] = useState<Set<string>>(() => new Set());
    const flip = (key: string) => setFlipped(prev => {
        const next = new Set(prev);
        if (next.has(key)) next.delete(key); else next.add(key);
        return next;
    });
    // Dialog für eigene Aktionen: neu (mit Aktionsart) oder vorhandenes Merkmal
    const [dialog, setDialog] = useState<{ feature?: CharacterCustomFeature; turn?: string } | null>(null);
    const mayEdit = !!isDm && !!onChange;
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
                const cantrips = group.spells.filter(s => s.ready && s.level === 0);
                const ready = group.spells.filter(s => s.ready && s.level !== 0);
                const waiting = group.spells.filter(s => !s.ready);
                const part = (kind: PartKind, count: number, children: React.ReactNode) => {
                    const key = `${group.key}:part:${kind}`;
                    return <Part kind={kind} count={count} open={PART_OPEN[kind] !== flipped.has(key)} onToggle={() => flip(key)}>{children}</Part>;
                };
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
                        : { label: t('Use'), disabled: turn.busy, run: () => turn.spend(group.key) }; // bleibt klickbar, auch wenn verbraucht (Wunsch des Users)
                };
                return (
                    <section key={group.key} aria-label={group.label} data-testid="turn-group" data-action={group.key}>
                        <h4 className="mb-1.5 flex items-center gap-1.5 border-b border-[hsl(var(--border))] pb-1 font-bold">
                            {group.icon && <TemplateIconView icon={group.icon} className="h-4 w-4 shrink-0" />}
                            <span>{group.label}</span>
                            {n === 0 && attacks > 1 && <span className="text-xs font-normal text-muted-foreground">· {t('{{n}} attacks per action', { n: String(attacks) })}</span>}
                            {group.anytime && <span className="text-xs font-normal text-muted-foreground">· {t('also on the turns of others')}</span>}
                            {mayEdit && (
                                <button type="button" className={cn('inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-[hsl(var(--border))] bg-background hover:bg-muted', !use && 'ml-auto')}
                                    onClick={() => setDialog({ turn: group.key })} aria-label={t('Add own {{action}}', { action: group.label })} title={t('Add own {{action}}', { action: group.label })}
                                    data-testid="turn-custom-add" data-action={group.key}><Plus className="h-3.5 w-3.5" aria-hidden="true" /></button>
                            )}
                            {use && (
                                <span className="ml-auto whitespace-nowrap text-xs font-bold" data-testid="turn-group-state" data-used={use.used} data-max={use.max}>
                                    {attacksLeft ? t('{{n}} attack(s) left', { n: String(attacksLeft) }) : spent ? t('used up') : use.max > 1 ? t('{{n}} of {{max}} free', { n: String(use.max - use.used), max: String(use.max) }) : t('still free')}
                                </span>
                            )}
                        </h4>
                        <div className="flex flex-col gap-2">
                            {group.attacks.length > 0 && part('attacks', group.attacks.length,
                                group.attacks.map(a => <AttackRow key={`${a.itemId}-${a.index}`} attack={a} onRoll={onRoll} />))}
                            {group.features.length > 0 && part('features', group.features.length, group.features.map((f, i) => {
                                const key = `${group.key}:${f.source}:${f.key}:${i}`;
                                return (
                                    <Row key={key} label={f.label} hint={f.source} open={open.has(key)} onToggle={() => toggle(key)} testId="turn-feature" dataKey={f.key} apply={apply(f.extraTurn)}
                                        extra={f.custom ? (
                                            <>
                                                <CustomRolls template={template} sheet={sheet} id={f.custom} onRoll={onRoll} />
                                                {mayEdit && (
                                                    <button type="button" className="inline-flex h-7 w-7 items-center justify-center rounded-md hover:bg-muted" aria-label={t('Edit')} data-testid="turn-custom-edit"
                                                        onClick={() => { const feature = sheet.customFeatures.find(c => c.id === f.custom); if (feature) setDialog({ feature }); }}><Pencil className="h-3.5 w-3.5" /></button>
                                                )}
                                            </>
                                        ) : undefined}>
                                        {!f.custom && <EffectBadge effect={f.effect} />}
                                        {f.description
                                            ? <div className="prose prose-sm max-w-none text-sm dark:prose-invert [&_p]:my-1"><ReactMarkdown>{f.description}</ReactMarkdown></div>
                                            : <p className="text-sm text-muted-foreground">{t('No description.')}</p>}
                                    </Row>
                                );
                            }))}
                            {cantrips.length > 0 && part('cantrips', cantrips.length, rowsOf(cantrips))}
                            {ready.length + waiting.length > 0 && part('spells', ready.length, (
                                <>
                                    {ready.length > 0 && rowsOf(ready)}
                                    {waiting.length > 0 && (
                                        <Row label={t('Not prepared ({{count}})', { count: String(waiting.length) })} open={open.has(unprepared)} onToggle={() => toggle(unprepared)} testId="turn-unprepared" quiet>
                                            {rowsOf(waiting)}
                                        </Row>
                                    )}
                                </>
                            ))}
                            {!own && group.options.length === 0 && <p className="text-sm text-muted-foreground">{t('Nothing of your own here.')}</p>}
                            {group.options.length > 0 && (
                                <Row label={t('Anyone can do this ({{count}})', { count: String(group.options.length) })} open={open.has(more)} onToggle={() => toggle(more)} testId="turn-anyone" quiet
                                    tags={[...new Set(group.options.flatMap(o => o.attacks.map(a => a.name)))]}>
                                    <ul className="flex flex-col gap-1.5 text-sm">
                                        {group.options.map(o => (
                                            <li key={o.key} className="flex flex-col gap-1" data-testid="turn-option" data-key={o.key}>
                                                <div className="flex items-start gap-2">
                                                    <span className="min-w-0 flex-1"><b>{o.label}</b>{o.description && `: ${o.description}`}</span>
                                                    <ApplyButton name={o.label} apply={apply()} />
                                                </div>
                                                {o.strike && (
                                                    <StrikeRow name={o.strike.label} bonus={o.strike.bonus} damage={o.strike.damage} damageType={o.strike.damageType} testId="turn-option-strike"
                                                        dataKey={o.key} onRoll={onRoll && (part => onRoll({ type: 'option', action: group.key, option: o.key, part }))} />
                                                )}
                                                {(o.rolls.length > 0 || o.attacks.length > 0) && (
                                                    <div className="flex flex-wrap items-center gap-1">
                                                        {o.attacks.map(a => (
                                                            <span key={a.itemId} className="cr-chip inline-flex items-center gap-1" data-testid="turn-option-attack" data-item={a.itemId}
                                                                title={t('Fitting equipped weapon')}><Swords className="h-3 w-3" aria-hidden="true" />{a.name}</span>
                                                        ))}
                                                        <RollButtons rolls={o.rolls} onRoll={onRoll} testId="turn-option-roll" />
                                                    </div>
                                                )}
                                            </li>
                                        ))}
                                    </ul>
                                </Row>
                            )}
                        </div>
                    </section>
                );
            })}
            {dialog && onChange && (
                <CustomFeatureDialog template={template} sheet={sheet} feature={dialog.feature} defaultTurn={dialog.turn}
                    onSave={f => onChange(upsertCustomFeature(f))} onDelete={id => onChange(removeCustomFeature(id))} onOpenChange={o => { if (!o) setDialog(null); }} />
            )}
        </div>
    );
}

interface Apply { label: string; disabled: boolean; run: () => void }

type PartKind = 'attacks' | 'features' | 'cantrips' | 'spells';
/** Anfangs aufgeklappt? (Wunsch des Users: Angriffe und Zaubertricks auf, Zauber zu) */
const PART_OPEN: Record<PartKind, boolean> = { attacks: true, features: true, cantrips: true, spells: false };
const PART_LABEL = { attacks: 'Attacks', features: 'Features', cantrips: 'Cantrips', spells: 'Spells' } as const satisfies Record<PartKind, string>;

/** Zwischenüberschrift in einer Aktion (Angriffe, Merkmale, Zaubertricks, Zauber), einzeln zuklappbar. */
function Part({ kind, count, open, onToggle, children }: { kind: PartKind; count: number; open: boolean; onToggle: () => void; children: React.ReactNode }) {
    const { t } = useI18n();
    return (
        <div className="flex flex-col gap-1" data-testid="turn-part" data-part={kind} data-open={open}>
            <button type="button" onClick={onToggle} aria-expanded={open} data-testid="turn-part-toggle"
                className="flex items-center gap-1 border-b border-[hsl(var(--border))] pb-0.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground hover:text-foreground">
                <ChevronRight className={cn('h-3.5 w-3.5 shrink-0 transition-transform', open && 'rotate-90')} aria-hidden="true" />
                {t(PART_LABEL[kind])}<span className="font-normal normal-case tracking-normal">({count})</span>
            </button>
            {open && <div className="flex flex-col gap-1">{children}</div>}
        </div>
    );
}

/** „Anwenden“ im laufenden Kampf: hakt die Aktion ab bzw. gibt eine zusätzliche. */
function ApplyButton({ name, apply }: { name: string; apply?: Apply }) {
    if (!apply) return null;
    return (
        <button type="button" disabled={apply.disabled} onClick={apply.run} aria-label={`${apply.label}: ${name}`} data-testid="turn-apply"
            className="inline-flex min-h-8 shrink-0 items-center rounded-md border border-[hsl(var(--border))] bg-background px-2 text-sm font-semibold hover:bg-muted disabled:opacity-50">{apply.label}</button>
    );
}

function Row({ label, hint, open, onToggle, children, testId, dataKey, quiet, apply, extra, tags }: {
    label: string; hint?: string; open: boolean; onToggle: () => void; children: React.ReactNode; testId: string; dataKey?: string; quiet?: boolean; apply?: Apply;
    /** weitere Knöpfe in der Kopfzeile (z. B. Würfe eines eigenen Merkmals) */
    extra?: React.ReactNode;
    /** hervorgehobene Namen im Kopf (passende Waffen), auch zugeklappt sichtbar */
    tags?: string[];
}) {
    return (
        <div className={cn('rounded-md border border-[hsl(var(--border))]', quiet ? 'border-dashed' : 'bg-background/40')} data-testid={testId} data-key={dataKey}>
            <div className="flex flex-wrap items-center gap-1 pr-1">
            <button type="button" className="flex min-w-[9rem] flex-1 items-center gap-1.5 px-2 py-1.5 text-left text-sm" onClick={onToggle} aria-expanded={open}>
                <ChevronRight className={cn('h-4 w-4 shrink-0 transition-transform', open && 'rotate-90')} aria-hidden="true" />
                <span className={cn('min-w-0', quiet ? 'text-muted-foreground' : 'font-semibold')}>{label}</span>
                {hint && <span className="min-w-0 truncate text-xs text-muted-foreground">· {hint}</span>}
                {tags?.map(tag => <span key={tag} className="cr-chip inline-flex shrink-0 items-center gap-1 text-xs" data-testid="turn-anyone-tag"><Swords className="h-3 w-3" aria-hidden="true" />{tag}</span>)}
            </button>
            {extra && <span className="ml-auto flex flex-wrap items-center justify-end gap-1 py-1 pl-2">{extra}</span>}
            <ApplyButton name={label} apply={apply} />
            </div>
            {open && <div className="space-y-2 border-t border-[hsl(var(--border))] px-3 py-2">{children}</div>}
        </div>
    );
}

function AttackRow({ attack: a, onRoll }: { attack: TurnAttack; onRoll?: (source: RollSource) => void }) {
    const { t } = useI18n();
    const blocked = a.blocked
        ? t('Only with a free {{slots}}. There is: {{items}}', { slots: a.blocked.slots.join(', '), items: a.blocked.items.join(', ') })
        : undefined;
    return (
        <StrikeRow name={a.name} label={a.label} bonus={a.bonus} damage={a.damage} damageType={a.damageType} proficient={a.proficient} unproficientNote={a.unproficientNote}
            blocked={blocked} testId="turn-attack" dataItem={a.itemId}
            onRoll={onRoll && (part => onRoll({ type: 'action', itemId: a.itemId, index: a.index, part }))} />
    );
}

/** Ein Angriff mit Treffer- und Schadenswurf (Waffe oder „Kann jeder“, z. B. waffenloser Schlag). */
export function StrikeRow({ name, label, bonus: value, damage: dice, damageType, proficient = true, unproficientNote, blocked, testId, dataItem, dataKey, onRoll }: {
    name: string; label?: string; bonus: number | null; damage?: string; damageType?: string; proficient?: boolean; unproficientNote?: string;
    /** Geht gerade nicht (Text für das „?“), Knöpfe ausgegraut */
    blocked?: string;
    testId: string; dataItem?: string; dataKey?: string;
    onRoll?: (part: 'attack' | 'damage') => void;
}) {
    const { t } = useI18n();
    const bonus = value === null ? '' : signed(value);
    const damage = [dice?.replace(/(\w)[+-]0(?!\d)/g, '$1'), damageType].filter(Boolean).join(' ');
    return (
        <div className={cn('flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border px-2 py-1.5 text-sm', proficient ? 'border-[hsl(var(--border))] bg-background/40' : UNPROFICIENT_ROW)}
            data-testid={testId} data-item={dataItem} data-key={dataKey} data-proficient={proficient} data-blocked={blocked ? 'true' : undefined}>
            <Swords className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span className={cn('min-w-0 flex-1 basis-24', blocked && 'opacity-60')}><b>{name}</b>{label && <span className="text-xs text-muted-foreground"> · {label}</span>}</span>
            {!proficient && <UnproficientBadge note={unproficientNote} />}
            {onRoll ? (
                <span className="flex flex-wrap items-center gap-1">
                    <button type="button" disabled={!!blocked} className="inline-flex min-h-8 items-center gap-1 rounded-md border border-[hsl(var(--border))] bg-background px-2 font-semibold hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50" onClick={() => onRoll('attack')}
                        aria-label={`${t('Attack')}: ${name} ${bonus}`} data-testid="turn-attack-roll"><Dices className="h-3.5 w-3.5" aria-hidden="true" />{bonus || t('Attack')}</button>
                    {damage && (
                        <button type="button" disabled={!!blocked} className="inline-flex min-h-8 items-center rounded-md border border-[hsl(var(--border))] bg-background px-2 hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50" onClick={() => onRoll('damage')}
                            aria-label={`${t('Damage')}: ${name} ${damage}`} data-testid="turn-damage-roll">{damage}</button>
                    )}
                    {blocked && <BlockedHint text={blocked} />}
                </span>
            ) : <span className={cn(blocked && 'opacity-60')}>{[bonus, damage].filter(Boolean).join(' · ')}{blocked && <BlockedHint text={blocked} />}</span>}
        </div>
    );
}
