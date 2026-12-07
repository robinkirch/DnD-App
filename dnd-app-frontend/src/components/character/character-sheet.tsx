'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
    indexTemplate, optionKey, optionLabel, resolveDiceText, scopeFromSheet,
    type CharacterData, type ComputedSheet, type GameTemplate, type LayoutBlock, type ListField, type RollSource, type TemplateList,
    type TemplateValue, type TrackStatus,
} from '@tavern/shared';
import { Check, Minus, Plus, Sparkles, X } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import type { SpellRecord } from '@/lib/data-service';
import { bonusOf, canEditValue, derivationLines, display, edit, L, newEntryKey, signed, valueText, type Lang } from './sheet-utils';

/**
 * Charakterbogen aus dem Layout der Vorlage (Spalten mit Blöcken, auf dem Handy untereinander).
 * Reine Darstellung: Änderungen gehen als Funktion an `onChange`, Würfe als Quelle an `onRoll` (der Server würfelt).
 */
export interface CharacterSheetProps {
    template: GameTemplate;
    data: CharacterData;
    sheet: ComputedSheet;
    tracks: Record<string, TrackStatus>;
    editing: boolean;
    isDm: boolean;
    /** Nur Anzeige (Vorschau im Builder). */
    readOnly?: boolean;
    spells?: SpellRecord[];
    onChange: (update: (d: CharacterData) => CharacterData) => void;
    onRoll?: (source: RollSource) => void;
    onEvent?: (event: string) => void;
    onAdvance?: (track: string) => void;
    onRequestApproval?: (track: string) => void;
    onApprove?: (track: string, approve: boolean) => void;
    onPickSpell?: (list: string) => void;
    onShowSpell?: (spell: SpellRecord) => void;
    renderEquipment?: () => ReactNode;
    /** Immer eine Spalte (Handy-Vorschau im Builder). */
    singleColumn?: boolean;
}

export function CharacterSheet(props: CharacterSheetProps) {
    const { template, isDm } = props;
    const columns = template.layout?.columns ?? [[]];
    return (
        <TooltipProvider delayDuration={150}>
            <div data-tour="character-sheet" className={cn('grid gap-4 grid-cols-1', !props.singleColumn && (columns.length >= 3 ? 'lg:grid-cols-3' : columns.length === 2 ? 'lg:grid-cols-2' : ''))} data-testid="character-sheet">
                {columns.map((column, c) => (
                    <div key={c} className="flex flex-col gap-4 min-w-0">
                        {column.filter(block => !block.dmOnly || isDm).map((block, b) => (
                            <Block key={`${c}-${b}`} block={block} {...props} />
                        ))}
                    </div>
                ))}
            </div>
        </TooltipProvider>
    );
}

const sources = (block: LayoutBlock): string[] => (block.source === undefined ? [] : Array.isArray(block.source) ? block.source : [block.source]);

function Card({ title, children, testId, tour }: { title?: string; children: ReactNode; testId?: string; tour?: string }) {
    return (
        <section className="rounded-lg border bg-card p-3 min-w-0" data-testid={testId} data-tour={tour}>
            {title && <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>}
            {children}
        </section>
    );
}

/** Wert mit Herleitung im Tooltip (nur wenn Modifikatoren wirken). */
function Derived({ parts, children }: { parts?: { op: string }[]; children: ReactNode }) {
    const { t } = useI18n();
    if (!parts || parts.length <= 1) return <>{children}</>;
    const lines = derivationLines(parts as any, t);
    return (
        <Tooltip>
            <TooltipTrigger asChild>
                <span className="underline decoration-dotted decoration-amber-500 underline-offset-4 cursor-help">{children}</span>
            </TooltipTrigger>
            <TooltipContent className="max-w-xs">
                <p className="font-semibold mb-1">{t('How this value is made up')}</p>
                {lines.map((line, i) => (
                    <div key={i} className="flex justify-between gap-4 text-xs"><span>{line.label}</span><span className="font-mono">{line.value}</span></div>
                ))}
            </TooltipContent>
        </Tooltip>
    );
}

function Block(props: CharacterSheetProps & { block: LayoutBlock }) {
    const { block, template } = props;
    const { language } = useI18n();
    const lang = language as Lang;
    const idx = indexTemplate(template);
    const title = L(block.title, lang);
    switch (block.block) {
        case 'grid': return <GridBlock {...props} title={title} lang={lang} />;
        case 'valueList': return <ValueListBlock {...props} title={title} lang={lang} />;
        case 'list': {
            const list = idx.lists.get(sources(block)[0] ?? '');
            return list ? <ListBlock {...props} list={list} title={title || L(list.label, lang)} lang={lang} /> : null;
        }
        case 'pairs': {
            const list = idx.lists.get(sources(block)[0] ?? '');
            return list ? <PairsBlock {...props} list={list} title={title || L(list.label, lang)} lang={lang} /> : null;
        }
        case 'table': {
            const list = idx.lists.get(sources(block)[0] ?? '');
            return list ? <TableBlock {...props} list={list} title={title || L(list.label, lang)} lang={lang} /> : null;
        }
        case 'chips': return <ChipsBlock {...props} title={title} lang={lang} />;
        case 'counters': return <CountersBlock {...props} title={title} lang={lang} />;
        case 'bar': return <BarBlock {...props} title={title} lang={lang} />;
        case 'progress': return <ProgressBlock {...props} title={title} lang={lang} />;
        case 'equipment': return <Card title={title} testId="sheet-equipment" tour="sheet-equipment">{props.renderEquipment?.() ?? null}</Card>;
        case 'text': return <TextBlock {...props} title={title} lang={lang} />;
        default: return null;
    }
}

type BlockProps = CharacterSheetProps & { block: LayoutBlock; title: string; lang: Lang };

/** Eingabefeld für einen Eingabewert. */
function ValueInput({ def, value, onValue, lang, disabled }: { def: TemplateValue; value: unknown; onValue: (v: unknown) => void; lang: Lang; disabled?: boolean }) {
    const type = def.type ?? 'number';
    if (type === 'choice') {
        return (
            <Select value={String(value ?? '')} onValueChange={onValue} disabled={disabled}>
                <SelectTrigger className="h-8" aria-label={L(def.label, lang)}><SelectValue /></SelectTrigger>
                <SelectContent>
                    {(def.options ?? []).map(o => <SelectItem key={optionKey(o)} value={optionKey(o)}>{optionLabel(o, lang)}</SelectItem>)}
                </SelectContent>
            </Select>
        );
    }
    if (type === 'flag') return <Checkbox checked={value === true} onCheckedChange={v => onValue(v === true)} disabled={disabled} aria-label={L(def.label, lang)} />;
    return (
        <Input
            className="h-8"
            aria-label={L(def.label, lang)}
            type={type === 'number' ? 'number' : 'text'}
            value={value === null || value === undefined ? '' : String(value)}
            min={def.min}
            max={def.max}
            disabled={disabled}
            onChange={e => onValue(type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value)}
        />
    );
}

function GridBlock({ block, template, sheet, data, editing, isDm, readOnly, onChange, onRoll, title, lang }: BlockProps) {
    const idx = indexTemplate(template);
    const defs = sources(block).map(key => idx.values.get(key)).filter((d): d is TemplateValue => !!d);
    return (
        <Card title={title}>
            <div className={cn('grid gap-2', defs.length > 4 ? 'grid-cols-3 sm:grid-cols-6 lg:grid-cols-3' : 'grid-cols-2')}>
                {defs.map(def => {
                    const computed = sheet.values[def.key];
                    const big = block.show === 'mod' ? signed(bonusOf(template, sheet, def)) : display(computed?.value);
                    const rollable = !!def.check && !!onRoll && !readOnly;
                    const content = (
                        <>
                            <span className="text-[11px] uppercase tracking-wide text-muted-foreground">{def.short || L(def.label, lang)}</span>
                            <span className="text-2xl font-semibold leading-tight"><Derived parts={computed?.parts}>{big}</Derived></span>
                            {block.show === 'mod' && <span className="text-xs text-muted-foreground">{display(computed?.value)}</span>}
                        </>
                    );
                    return (
                        <div key={def.key} className="flex flex-col items-center gap-1 rounded-md bg-muted/40 p-2 text-center" data-testid={`sheet-value-${def.key}`}>
                            {rollable ? (
                                <button type="button" className="flex flex-col items-center w-full rounded hover:bg-muted" onClick={() => onRoll!({ type: 'value', key: def.key })} title={L(def.label, lang)}>
                                    {content}
                                </button>
                            ) : <div className="flex flex-col items-center">{content}</div>}
                            {editing && def.kind === 'input' && (
                                <ValueInput def={def} value={data.values?.[def.key]} lang={lang} disabled={!canEditValue(template, def, isDm)} onValue={v => onChange(edit.value(def.key, v))} />
                            )}
                        </div>
                    );
                })}
            </div>
        </Card>
    );
}

function ValueListBlock({ block, template, sheet, data, editing, isDm, readOnly, onChange, onRoll, title, lang }: BlockProps) {
    const idx = indexTemplate(template);
    const defs = sources(block).map(key => idx.values.get(key)).filter((d): d is TemplateValue => !!d);
    if (block.style === 'tiles') {
        return (
            <Card title={title}>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {defs.map(def => {
                        const computed = sheet.values[def.key];
                        const rollable = !!def.check && !!onRoll && !readOnly;
                        // Abgeleiteter Wert, mit dem direkt gewürfelt wird (Initiative, Zauberangriff), ist ein Bonus → mit Vorzeichen
                        const value = def.check && !def.checkBonus && def.kind === 'derived' && typeof computed?.value === 'number' ? signed(computed.value) : valueText(def, computed?.value, lang);
                        const inner = (
                            <>
                                <span className="text-[11px] uppercase tracking-wide text-muted-foreground line-clamp-1">{def.short || L(def.label, lang)}</span>
                                <span className="text-xl font-semibold"><Derived parts={computed?.parts}>{value}</Derived></span>
                            </>
                        );
                        return (
                            <div key={def.key} className="rounded-md border p-2 text-center" data-testid={`sheet-value-${def.key}`} title={L(def.label, lang)}>
                                {rollable ? <button type="button" className="w-full flex flex-col items-center hover:bg-muted rounded" onClick={() => onRoll!({ type: 'value', key: def.key })}>{inner}</button> : <div className="flex flex-col items-center">{inner}</div>}
                                {editing && def.kind === 'input' && <div className="mt-1"><ValueInput def={def} value={data.values?.[def.key]} lang={lang} disabled={!canEditValue(template, def, isDm)} onValue={v => onChange(edit.value(def.key, v))} /></div>}
                            </div>
                        );
                    })}
                </div>
            </Card>
        );
    }
    return (
        <Card title={title}>
            <dl className="flex flex-col gap-1.5">
                {defs.map(def => {
                    const computed = sheet.values[def.key];
                    return (
                        <div key={def.key} className="flex items-center justify-between gap-3 text-sm" data-testid={`sheet-value-${def.key}`}>
                            <dt className="text-muted-foreground">
                                {def.check && onRoll && !readOnly
                                    ? <button type="button" className="hover:underline" onClick={() => onRoll({ type: 'value', key: def.key })}>{L(def.label, lang)}</button>
                                    : L(def.label, lang)}
                            </dt>
                            <dd className="font-medium text-right min-w-0">
                                {editing && def.kind === 'input'
                                    ? <div className="w-40"><ValueInput def={def} value={data.values?.[def.key]} lang={lang} disabled={!canEditValue(template, def, isDm)} onValue={v => onChange(edit.value(def.key, v))} /></div>
                                    : <Derived parts={computed?.parts}>{valueText(def, computed?.value, lang)}</Derived>}
                            </dd>
                        </div>
                    );
                })}
            </dl>
        </Card>
    );
}

/** Punkte-Anzeige für Auswahlfelder (●○, z. B. Übung/Expertise). */
function Dots({ field, value, onValue, disabled }: { field: ListField; value: unknown; onValue: (v: unknown) => void; disabled: boolean }) {
    const options = (field.options ?? []).map(o => (typeof o === 'number' ? o : optionKey(o)));
    const index = Math.max(0, options.findIndex(o => String(o) === String(value)));
    const max = options.length - 1;
    const next = () => onValue(options[(index + 1) % options.length]);
    return (
        <button type="button" disabled={disabled} onClick={next} className={cn('font-mono text-xs tracking-tighter w-6 text-left', disabled ? 'cursor-default' : 'hover:text-amber-600')}
            aria-label={String(value ?? '')}>
            {max > 0 ? '●'.repeat(index) + '○'.repeat(Math.max(0, max - index)) : ''}
        </button>
    );
}

function ListBlock({ list, block, template, sheet, editing, isDm, readOnly, spells, onChange, onRoll, onPickSpell, onShowSpell, title, lang }: BlockProps & { list: TemplateList }) {
    const { t } = useI18n();
    const [newLabel, setNewLabel] = useState('');
    const entries = sheet.entries[list.key] ?? [];
    const locked = readOnly || (list.editableBy === 'dm' && !isDm);
    const spellField = (list.fields ?? []).find(f => f.type === 'spellRef');
    const dotFields = (list.fields ?? []).filter(f => f.display === 'dots');
    const flagFields = (list.fields ?? []).filter(f => f.type === 'flag' && !f.fixed);
    const numberFields = (list.fields ?? []).filter(f => f.type === 'number' && !f.fixed);
    const textFields = (list.fields ?? []).filter(f => (f.type === 'text' || f.type === 'dice') && !f.fixed);
    const showSigned = (list.fields ?? []).some(f => f.type === 'valueRef');
    const spellMap = useMemo(() => new Map((spells ?? []).map(s => [s.key, s])), [spells]);

    const addCustom = () => {
        if (!newLabel.trim()) return;
        onChange(edit.entryField(list.key, newEntryKey(), 'label', newLabel.trim()));
        setNewLabel('');
    };

    return (
        <Card title={title} testId={`sheet-list-${list.key}`}>
            <div className={cn('grid gap-1', block.columns === 2 ? 'sm:grid-cols-2 gap-x-4' : '')}>
                {entries.map(entry => {
                    const spell = spellField ? spellMap.get(String(entry.fields[spellField.key] ?? '')) : undefined;
                    const label = spell ? spell.label : entry.label;
                    const highlight = list.highlightFrom !== undefined && typeof entry.value === 'number' && entry.value >= list.highlightFrom;
                    return (
                        <div key={entry.key} className="flex items-center gap-2 min-h-8 text-sm" data-testid="sheet-entry" data-entry={entry.key}>
                            {list.checkmarks && (
                                <button type="button" disabled={readOnly} onClick={() => onChange(edit.entryField(list.key, entry.key, 'check', entry.check ? undefined : true))}
                                    className={cn('h-5 w-5 shrink-0 rounded border flex items-center justify-center', entry.check ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-muted-foreground/40')}
                                    aria-label={t('Experience check')} aria-pressed={entry.check}>
                                    {entry.check && <Check className="h-3.5 w-3.5" />}
                                </button>
                            )}
                            {dotFields.map(f => (
                                <Dots key={f.key} field={f} value={entry.fields[f.key]} disabled={locked || !editing} onValue={v => onChange(edit.entryField(list.key, entry.key, f.key, v))} />
                            ))}
                            <span className="flex-1 min-w-0 truncate">
                                {spell && onShowSpell ? (
                                    <button type="button" className="hover:underline text-left" onClick={() => onShowSpell(spell)}>
                                        {label}{spell.data.grad !== undefined && <span className="ml-1 text-xs text-muted-foreground">({String(spell.data.grad)})</span>}
                                    </button>
                                ) : list.check && onRoll && !readOnly ? (
                                    <button type="button" className={cn('hover:underline text-left', highlight && 'font-semibold text-amber-800 dark:text-amber-400')} onClick={() => onRoll({ type: 'entry', list: list.key, entry: entry.key })}>
                                        {label}
                                    </button>
                                ) : <span className={cn(highlight && 'font-semibold text-amber-800 dark:text-amber-400')}>{label}</span>}
                            </span>
                            {flagFields.map(f => (
                                <label key={f.key} className="flex items-center gap-1 text-xs text-muted-foreground">
                                    <Checkbox checked={entry.fields[f.key] === true} disabled={locked} onCheckedChange={v => onChange(edit.entryField(list.key, entry.key, f.key, v === true))} />
                                    {L(f.label, lang)}
                                </label>
                            ))}
                            {editing && !locked && textFields.map(f => (
                                <Input key={f.key} className="h-7 w-24" aria-label={L(f.label, lang)} value={String(entry.fields[f.key] ?? '')}
                                    onChange={e => onChange(edit.entryField(list.key, entry.key, f.key, e.target.value))} />
                            ))}
                            {editing && !locked && numberFields.length > 0 ? numberFields.map(f => (
                                <Input key={f.key} type="number" className="h-7 w-16" aria-label={L(f.label, lang)} value={entry.fields[f.key] === null || entry.fields[f.key] === undefined ? '' : String(entry.fields[f.key])}
                                    min={f.min} max={f.max} onChange={e => onChange(edit.entryField(list.key, entry.key, f.key, e.target.value === '' ? null : Number(e.target.value)))} />
                            )) : entry.value !== null && !spellField && (
                                <span className={cn('font-semibold tabular-nums', highlight && 'text-amber-800 dark:text-amber-400')}>
                                    <Derived parts={entry.parts}>{showSigned ? signed(entry.value) : display(entry.value)}</Derived>
                                </span>
                            )}
                            {(entry.custom && (editing || spellField) && !locked) && (
                                <button type="button" onClick={() => onChange(edit.removeEntry(list.key, entry.key))} aria-label={t('Remove')} className="text-muted-foreground hover:text-destructive">
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                    );
                })}
                {entries.length === 0 && <p className="text-sm text-muted-foreground">{t('No entries yet.')}</p>}
            </div>
            {spellField && onPickSpell && !locked && (
                <Button variant="outline" size="sm" className="mt-2" onClick={() => onPickSpell(list.key)} data-testid="add-spell"><Plus className="mr-1 h-4 w-4" />{t('Add spell')}</Button>
            )}
            {list.allowCustom && editing && !locked && !spellField && (
                <div className="mt-2 flex gap-2">
                    <Input className="h-8" placeholder={t('New entry')} value={newLabel} onChange={e => setNewLabel(e.target.value)} onKeyDown={e => e.key === 'Enter' && addCustom()} />
                    <Button size="sm" variant="outline" onClick={addCustom} aria-label={t('Add')}><Plus className="h-4 w-4" /></Button>
                </div>
            )}
        </Card>
    );
}

function PairsBlock({ list, sheet, editing, isDm, readOnly, onChange, onRoll, title }: BlockProps & { list: TemplateList }) {
    const { t } = useI18n();
    const sum = list.sum ?? 20;
    const locked = readOnly || (list.editableBy === 'dm' && !isDm);
    const CheckBox = ({ on, onToggle }: { on: boolean; onToggle: () => void }) => list.checkmarks ? (
        <button type="button" disabled={readOnly} onClick={onToggle} aria-pressed={on} aria-label={t('Experience check')}
            className={cn('h-5 w-5 shrink-0 rounded border flex items-center justify-center', on ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-muted-foreground/40')}>
            {on && <Check className="h-3.5 w-3.5" />}
        </button>
    ) : null;
    return (
        <Card title={title} testId={`sheet-pairs-${list.key}`}>
            <div className="flex flex-col gap-1.5">
                {(sheet.pairs[list.key] ?? []).map(pair => {
                    const hl = (v: number) => list.highlightFrom !== undefined && v >= list.highlightFrom;
                    const roll = (side: 'left' | 'right') => onRoll && !readOnly && onRoll({ type: 'entry', list: list.key, entry: pair.key, side });
                    return (
                        <div key={pair.key} className="grid grid-cols-[20px_minmax(0,1fr)_36px_minmax(40px,90px)_36px_minmax(0,1fr)_20px] items-center gap-1.5 text-sm" data-testid="sheet-pair" data-entry={pair.key}>
                            <CheckBox on={pair.check} onToggle={() => onChange(edit.pair(list.key, pair.key, { check: !pair.check || undefined }))} />
                            <button type="button" className={cn('text-left truncate hover:underline', hl(pair.left) && 'font-semibold text-amber-800 dark:text-amber-400')} onClick={() => roll('left')}>{pair.leftLabel}</button>
                            {editing && !locked
                                ? <Input type="number" className="h-7 px-1 text-right" min={0} max={sum} value={pair.left} aria-label={pair.leftLabel}
                                    onChange={e => onChange(edit.pair(list.key, pair.key, { left: Math.max(0, Math.min(sum, Number(e.target.value) || 0)) }))} />
                                : <span className="text-right font-semibold tabular-nums"><Derived parts={pair.parts}>{pair.left}</Derived></span>}
                            <div className="h-2 rounded-full bg-muted overflow-hidden"><div className="h-full bg-amber-500" style={{ width: `${(pair.left / sum) * 100}%` }} /></div>
                            <span className="font-semibold tabular-nums">{pair.right}</span>
                            <button type="button" className={cn('text-right truncate hover:underline', hl(pair.right) && 'font-semibold text-amber-800 dark:text-amber-400')} onClick={() => roll('right')}>{pair.rightLabel}</button>
                            <CheckBox on={pair.checkRight} onToggle={() => onChange(edit.pair(list.key, pair.key, { checkRight: !pair.checkRight || undefined }))} />
                        </div>
                    );
                })}
            </div>
        </Card>
    );
}

function TableBlock({ list, sheet, editing, isDm, readOnly, onChange, title, lang }: BlockProps & { list: TemplateList }) {
    const { t } = useI18n();
    const rows = sheet.tables[list.key] ?? [];
    const columns = list.columns ?? [];
    const locked = readOnly || (list.editableBy === 'dm' && !isDm);
    const setRows = (next: Record<string, unknown>[]) => onChange(edit.listArray(list.key, next));
    return (
        <Card title={title} testId={`sheet-table-${list.key}`}>
            <div className="overflow-x-auto">
                <table className="w-full text-sm">
                    <thead><tr className="text-left text-xs text-muted-foreground">{columns.map(c => <th key={c.key} className="font-medium pb-1 pr-2">{L(c.label, lang) || c.key}</th>)}{editing && !locked && <th />}</tr></thead>
                    <tbody>
                        {rows.map((row, i) => (
                            <tr key={i} className="border-t">
                                {columns.map(c => (
                                    <td key={c.key} className="py-1 pr-2">
                                        {editing && !locked ? (
                                            <Input className="h-7" type={c.type === 'number' ? 'number' : 'text'} aria-label={L(c.label, lang) || c.key} value={row[c.key] === null || row[c.key] === undefined ? '' : String(row[c.key])}
                                                onChange={e => setRows(rows.map((r, j) => (j === i ? { ...r, [c.key]: c.type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value } : r)))} />
                                        ) : display(row[c.key])}
                                    </td>
                                ))}
                                {editing && !locked && (
                                    <td><button type="button" aria-label={t('Remove')} onClick={() => setRows(rows.filter((_, j) => j !== i))} className="text-muted-foreground hover:text-destructive"><X className="h-4 w-4" /></button></td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
                {rows.length === 0 && !editing && <p className="text-sm text-muted-foreground">{t('No entries yet.')}</p>}
            </div>
            {editing && !locked && <Button size="sm" variant="outline" className="mt-2" onClick={() => setRows([...rows, {}])}><Plus className="mr-1 h-4 w-4" />{t('Add row')}</Button>}
        </Card>
    );
}

function ChipsBlock({ block, template, sheet, data, editing, isDm, readOnly, onChange, title, lang }: BlockProps) {
    const { t } = useI18n();
    const [free, setFree] = useState<Record<string, string>>({});
    const idx = indexTemplate(template);
    const lists = sources(block).map(key => idx.lists.get(key)).filter((l): l is TemplateList => !!l && l.type === 'chips');
    return (
        <Card title={title}>
            <div className="flex flex-col gap-3">
                {lists.map(list => {
                    const own = Array.isArray(data.lists?.[list.key]) ? (data.lists[list.key] as string[]) : [];
                    const chips = sheet.chips[list.key] ?? [];
                    const locked = readOnly || (list.editableBy === 'dm' && !isDm);
                    const available = (list.entries ?? []).filter(e => !own.includes(e.key));
                    return (
                        <div key={list.key} data-testid={`sheet-chips-${list.key}`}>
                            {lists.length > 1 && <p className="text-xs text-muted-foreground mb-1">{L(list.label, lang)}</p>}
                            <div className="flex flex-wrap gap-1.5">
                                {chips.map((chip, i) => (
                                    <span key={`${chip.key}-${i}`} className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs', chip.source ? 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200' : 'bg-muted')}>
                                        {chip.label}{chip.source && <span className="opacity-70">· {chip.source}</span>}
                                        {!chip.source && editing && !locked && (
                                            <button type="button" aria-label={t('Remove')} onClick={() => onChange(edit.listArray(list.key, own.filter(o => o !== chip.key)))}><X className="h-3 w-3" /></button>
                                        )}
                                    </span>
                                ))}
                                {chips.length === 0 && !editing && <span className="text-sm text-muted-foreground">–</span>}
                            </div>
                            {editing && !locked && (
                                <div className="mt-2 flex flex-wrap gap-2">
                                    {available.length > 0 && (
                                        <Select value="" onValueChange={v => onChange(edit.listArray(list.key, [...own, v]))}>
                                            <SelectTrigger className="h-8 w-44" aria-label={t('Add')}><SelectValue placeholder={t('Add…')} /></SelectTrigger>
                                            <SelectContent>{available.map(e => <SelectItem key={e.key} value={e.key}>{L(e.label, lang) || e.key}</SelectItem>)}</SelectContent>
                                        </Select>
                                    )}
                                    {list.allowCustom && (
                                        <div className="flex gap-1">
                                            <Input className="h-8 w-36" placeholder={t('Free text')} value={free[list.key] ?? ''} onChange={e => setFree({ ...free, [list.key]: e.target.value })}
                                                onKeyDown={e => { if (e.key === 'Enter' && free[list.key]?.trim()) { onChange(edit.listArray(list.key, [...own, free[list.key].trim()])); setFree({ ...free, [list.key]: '' }); } }} />
                                            <Button size="sm" variant="outline" aria-label={t('Add')} onClick={() => { if (free[list.key]?.trim()) { onChange(edit.listArray(list.key, [...own, free[list.key].trim()])); setFree({ ...free, [list.key]: '' }); } }}><Plus className="h-4 w-4" /></Button>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        </Card>
    );
}

function EventButtons({ events, template, onEvent, readOnly, lang }: { events?: string[]; template: GameTemplate; onEvent?: (e: string) => void; readOnly?: boolean; lang: Lang }) {
    const defs = (events ?? []).map(key => (template.events ?? []).find(e => e.key === key)).filter(Boolean) as NonNullable<GameTemplate['events']>;
    if (!defs.length || !onEvent || readOnly) return null;
    return (
        <div className="mt-3 flex flex-wrap gap-2">
            {defs.map(e => <Button key={e.key} size="sm" variant="outline" className="flex-1" onClick={() => onEvent(e.key)} data-testid={`event-${e.key}`}>{L(e.label, lang)}</Button>)}
        </div>
    );
}

function CountersBlock({ block, template, sheet, readOnly, onChange, onEvent, title, lang }: BlockProps) {
    const idx = indexTemplate(template);
    const resources = sources(block).map(key => idx.resources.get(key)).filter((r): r is NonNullable<typeof r> => !!r);
    const visible = resources.filter(r => (sheet.resources[r.key]?.max ?? 0) > 0);
    if (!visible.length && !(block.events ?? []).length) return null;
    return (
        <Card title={title}>
            <div className="flex flex-col gap-2">
                {visible.map(r => {
                    const state = sheet.resources[r.key];
                    const set = (current: number) => onChange(edit.resource(r.key, { current: Math.max(0, Math.min(state.max, current)) }));
                    return (
                        <div key={r.key} className="flex items-center justify-between gap-2 text-sm" data-testid={`sheet-resource-${r.key}`}>
                            <span className="min-w-0 truncate">{L(r.label, lang)}{r.type === 'pool' && r.dice && <span className="ml-1 text-xs text-muted-foreground">({diceText(r.dice, template, sheet)})</span>}</span>
                            {r.type === 'counter' && state.max <= 12 ? (
                                <span className="flex gap-0.5" role="group" aria-label={L(r.label, lang)}>
                                    {Array.from({ length: state.max }, (_, i) => (
                                        <button key={i} type="button" disabled={readOnly} onClick={() => set(i < state.current ? i : i + 1)}
                                            className={cn('h-4 w-4 rounded-full border-2', i < state.current ? 'bg-amber-500 border-amber-500' : 'border-muted-foreground/40')}
                                            aria-label={`${i + 1}`} />
                                    ))}
                                </span>
                            ) : (
                                <span className="flex items-center gap-1">
                                    {!readOnly && <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => set(state.current - 1)} aria-label="−"><Minus className="h-3.5 w-3.5" /></Button>}
                                    <span className="tabular-nums font-medium">{state.current} / {state.max}</span>
                                    {!readOnly && <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => set(state.current + 1)} aria-label="+"><Plus className="h-3.5 w-3.5" /></Button>}
                                </span>
                            )}
                        </div>
                    );
                })}
            </div>
            <EventButtons events={block.events} template={template} onEvent={onEvent} readOnly={readOnly} lang={lang} />
        </Card>
    );
}

/** Würfel eines Pools als Text (Formel wie `lookup(trefferwuerfel, klasse)` aufgelöst). */
function diceText(dice: string, template: GameTemplate, sheet: ComputedSheet): string {
    try { return resolveDiceText(dice, scopeFromSheet(template, sheet)); } catch { return '?'; }
}

function BarBlock({ block, template, sheet, readOnly, onChange, onEvent, title, lang }: BlockProps) {
    const { t } = useI18n();
    const [amount, setAmount] = useState('1');
    const resource = indexTemplate(template).resources.get(sources(block)[0] ?? '');
    if (!resource) return null;
    const state = sheet.resources[resource.key] ?? { current: 0, max: 0, temp: 0 };
    const pct = state.max > 0 ? Math.min(100, (state.current / state.max) * 100) : 0;
    const n = Math.max(1, Math.floor(Number(amount) || 1));
    const damage = () => {
        let rest = n;
        const temp = Math.max(0, state.temp - rest);
        rest = Math.max(0, rest - state.temp);
        onChange(edit.resource(resource.key, { current: Math.max(0, state.current - rest), ...(resource.temp ? { temp } : {}) }));
    };
    const heal = () => onChange(edit.resource(resource.key, { current: Math.min(state.max, state.current + n) }));
    const markers = (resource.markers ?? []).map(m => {
        const at = m.at === '0' ? 0 : Number((sheet.values as any)[m.at]?.value ?? m.at);
        return { label: L(m.label, lang), at };
    }).filter(m => Number.isFinite(m.at));
    return (
        <Card title={title || L(resource.label, lang)} testId={`sheet-bar-${resource.key}`}>
            <div className="flex items-baseline justify-between text-sm">
                <span className="text-2xl font-semibold tabular-nums" data-testid="bar-value">{state.current} / {state.max}</span>
                {resource.temp && state.temp > 0 && <span className="text-sky-600 dark:text-sky-400">+{state.temp} {t('temporary')}</span>}
            </div>
            <div className="mt-1 h-3 rounded-full bg-muted overflow-hidden relative">
                <div className={cn('h-full', pct > 50 ? 'bg-emerald-500' : pct > 25 ? 'bg-amber-500' : 'bg-red-500')} style={{ width: `${pct}%` }} />
            </div>
            {markers.length > 0 && <p className="mt-1 text-xs text-muted-foreground">{markers.map(m => `${m.label}: ${m.at}`).join(' · ')}</p>}
            {!readOnly && (
                <div className="mt-2 flex items-center gap-2">
                    <Button size="sm" variant="outline" onClick={damage} className="text-red-700 dark:text-red-400" aria-label={t('Damage')}><Minus className="h-4 w-4" /></Button>
                    <Input type="number" min={1} className="h-8 w-16 text-center" value={amount} onChange={e => setAmount(e.target.value)} aria-label={t('Amount')} />
                    <Button size="sm" variant="outline" onClick={heal} className="text-emerald-700 dark:text-emerald-400" aria-label={t('Heal')}><Plus className="h-4 w-4" /></Button>
                    {resource.temp && (
                        <Button size="sm" variant="ghost" onClick={() => onChange(edit.resource(resource.key, { temp: n }))} title={t('Set temporary hit points')}>
                            {t('Temp.')}
                        </Button>
                    )}
                </div>
            )}
            <EventButtons events={block.events} template={template} onEvent={onEvent} readOnly={readOnly} lang={lang} />
        </Card>
    );
}

function ProgressBlock({ block, template, sheet, tracks, isDm, readOnly, onAdvance, onRequestApproval, onApprove, data, title, lang }: BlockProps) {
    const { t } = useI18n();
    const idx = indexTemplate(template);
    const key = sources(block)[0] ?? '';
    const track = idx.tracks.get(key);
    if (!track) {
        const def = idx.values.get(key);
        return def ? <Card title={title || L(def.label, lang)}><p className="text-xl font-semibold">{display(sheet.values[key]?.value)}</p></Card> : null;
    }
    const status = tracks[key];
    const valueLabel = track.value ? L(idx.values.get(track.value)?.label, lang) : '';
    const levelLabel = track.level ? L(idx.values.get(track.level)?.label, lang) : '';
    const prev = status?.prevThreshold ?? 0;
    const next = status?.nextThreshold;
    const pct = status?.points !== null && status?.points !== undefined && next ? Math.min(100, Math.max(0, ((status.points - prev) / Math.max(1, next - prev)) * 100)) : status?.available ? 100 : 0;
    const requested = !!data.progression?.[key]?.requested;
    return (
        <Card title={title || L(track.label, lang)} testId={`sheet-progress-${key}`} tour="sheet-progress">
            {track.mode === 'checkmarks' ? (
                <p className="text-sm text-muted-foreground">{t('Experience checks are rolled in the phase started by the DM.')}</p>
            ) : (
                <>
                    <div className="flex items-baseline justify-between gap-2 text-sm">
                        {status?.level !== null && status?.level !== undefined && <span className="font-semibold">{levelLabel} {status.level}</span>}
                        {status?.points !== null && status?.points !== undefined && (
                            <span className="text-muted-foreground tabular-nums">{valueLabel} {status.points.toLocaleString(lang)}{next ? ` / ${next.toLocaleString(lang)}` : ''}</span>
                        )}
                    </div>
                    {(track.mode === 'xp' || track.mode === 'thresholds') && (
                        <div className="mt-1 h-2.5 rounded-full bg-muted overflow-hidden"><div className={cn('h-full', status?.available ? 'bg-emerald-500' : 'bg-amber-500')} style={{ width: `${pct}%` }} /></div>
                    )}
                    {!readOnly && status?.available ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                            {status.canAdvance && onAdvance && (
                                <Button size="sm" onClick={() => onAdvance(key)} className="bg-emerald-600 hover:bg-emerald-700 text-white" data-testid="advance-button">
                                    <Sparkles className="mr-1 h-4 w-4" />{t('Advance')}
                                </Button>
                            )}
                            {status.awaitingApproval && !isDm && (
                                requested
                                    ? <span className="text-sm text-muted-foreground">{t('Waiting for the DM')}</span>
                                    : <Button size="sm" variant="outline" onClick={() => onRequestApproval?.(key)}>{t('Ask for approval')}</Button>
                            )}
                            {status.awaitingApproval && isDm && onApprove && (
                                <>
                                    <span className="text-sm text-muted-foreground">{requested ? t('Player asks for approval') : t('Advancement possible')}</span>
                                    <Button size="sm" variant="outline" onClick={() => onApprove(key, false)}>{t('Later')}</Button>
                                    <Button size="sm" onClick={() => onApprove(key, true)} data-testid="approve-advance">{t('Approve')}</Button>
                                </>
                            )}
                        </div>
                    ) : null}
                </>
            )}
        </Card>
    );
}

function TextBlock({ block, data, editing, readOnly, onChange, title }: BlockProps) {
    const { t } = useI18n();
    const key = sources(block)[0] || 'notes';
    const value = data.notes?.[key] ?? '';
    const extra = Object.entries(data.notes ?? {}).filter(([k, v]) => key === 'notes' && k.startsWith('advancement_') && v);
    return (
        <Card title={title}>
            {editing && !readOnly
                ? <Textarea rows={5} value={value} onChange={e => onChange(edit.note(key, e.target.value))} aria-label={title || t('Notes')} />
                : <p className="text-sm whitespace-pre-wrap">{value || <span className="text-muted-foreground">–</span>}</p>}
            {extra.map(([k, v]) => (
                <div key={k} className="mt-2 rounded bg-muted/50 p-2 text-xs whitespace-pre-wrap"><span className="font-semibold">{t('Advancement notes')}</span>{'\n'}{v}</div>
            ))}
        </Card>
    );
}

