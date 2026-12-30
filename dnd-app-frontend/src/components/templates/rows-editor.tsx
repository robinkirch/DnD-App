'use client';

import { useEffect, useState } from 'react';
import { labelText, type TemplateLabel } from '@tavern/shared';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

/**
 * Allgemeiner Editor für Listen von Objekten (Werte, Proben, Ressourcen …) im Vorlagen-Builder.
 * Jede Zeile ist eine Karte mit Feldern (auf dem Handy untereinander), Reihenfolge per Pfeilen.
 */
export type ColumnType = 'text' | 'number' | 'select' | 'bool' | 'formula' | 'csv' | 'label' | 'json' | 'map' | 'options';

export interface Column<T> {
    key: string;
    label: string;
    type: ColumnType;
    options?: { value: string; label: string }[];
    /** Feld nur zeigen, wenn … (z. B. abhängig vom Typ). */
    show?: (row: T) => boolean;
    placeholder?: string;
    /** Spaltenbreite im Raster (Standard 1). */
    span?: 1 | 2 | 3;
    readOnly?: boolean;
}

const NONE = '__none__';

export function setLabel(current: TemplateLabel | undefined, text: string, language: string): TemplateLabel {
    if (current && typeof current === 'object') return { ...current, [language]: text };
    return text;
}

function JsonField({ value, onChange, placeholder, readOnly }: { value: unknown; onChange: (v: unknown) => void; placeholder?: string; readOnly?: boolean }) {
    const { t } = useI18n();
    const format = (v: unknown) => (v === undefined ? '' : JSON.stringify(v, null, 1));
    const [text, setText] = useState(format(value));
    const [error, setError] = useState(false);
    useEffect(() => { setText(format(value)); }, [value]);
    return (
        <div>
            <Textarea rows={3} className={cn('font-mono text-xs', error && 'border-destructive')} value={text} placeholder={placeholder} readOnly={readOnly}
                onChange={e => setText(e.target.value)}
                onBlur={() => {
                    if (!text.trim()) { setError(false); onChange(undefined); return; }
                    try { onChange(JSON.parse(text)); setError(false); } catch { setError(true); }
                }} />
            {error && <p className="text-xs text-destructive">{t('Invalid JSON')}</p>}
        </div>
    );
}

/** `key = wert` je Zeile ↔ Objekt (Zahlen werden erkannt). */
const mapToText = (value: unknown) => Object.entries((value ?? {}) as Record<string, unknown>).map(([k, v]) => `${k} = ${v}`).join('\n');
const textToMap = (text: string) => Object.fromEntries(text.split('\n').map(line => line.split('=')).filter(parts => parts.length >= 2 && parts[0].trim())
    .map(([k, ...rest]) => { const v = rest.join('=').trim(); return [k.trim(), v !== '' && !Number.isNaN(Number(v)) ? Number(v) : v]; }));

/** Optionen `key=Label` (kommagetrennt) ↔ `[{ key, label }]`. */
const optionsToText = (value: unknown, language: string) => ((value ?? []) as unknown[]).map(o => (typeof o === 'object' && o
    ? `${(o as any).key}${(o as any).label ? `=${labelText((o as any).label, language)}` : ''}` : String(o))).join(', ');
const textToOptions = (text: string, previous: unknown) => text.split(',').map(s => s.trim()).filter(Boolean).map(part => {
    const [key, label] = part.split('=').map(s => s.trim());
    const old = ((previous ?? []) as any[]).find(o => typeof o === 'object' && o?.key === key);
    // weitere Felder der Option (z. B. Symbol `icon`) bleiben erhalten
    if (label) return { ...(old ?? {}), key, label: old && typeof old.label === 'object' ? { ...old.label, de: label } : label };
    return /^\d+$/.test(key) ? Number(key) : old ?? key;
});

const parseCsv = (text: string) => text.split(',').map(s => s.trim()).filter(Boolean);

/** Kommagetrennte Liste; der Text bleibt beim Tippen stehen (sonst verschwänden Komma und Leerzeichen sofort). */
export function CsvInput({ value, readOnly, label, placeholder, onValue, testId }: { value: string[]; readOnly?: boolean; label: string; placeholder: string; onValue: (v: unknown) => void; testId?: string }) {
    const [text, setText] = useState(value.join(', '));
    useEffect(() => {
        if (parseCsv(text).join('\u0000') !== value.join('\u0000')) setText(value.join(', '));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value.join('\u0000')]);
    return <Input className="h-8" value={text} readOnly={readOnly} aria-label={label} placeholder={placeholder} data-testid={testId}
        onChange={e => { setText(e.target.value); onValue(parseCsv(e.target.value)); }} />;
}

function Field<T>({ column, row, onValue }: { column: Column<T>; row: T; onValue: (v: unknown) => void }) {
    const { t, language } = useI18n();
    const raw = (row as any)[column.key];
    const ro = column.readOnly;
    switch (column.type) {
        case 'bool':
            return <Checkbox checked={raw === true} onCheckedChange={v => onValue(v === true ? true : undefined)} disabled={ro} aria-label={column.label} />;
        case 'select':
            return (
                <Select value={raw === undefined || raw === null || raw === '' ? NONE : String(raw)} onValueChange={v => onValue(v === NONE ? undefined : v)} disabled={ro}>
                    <SelectTrigger className="h-8" aria-label={column.label}><SelectValue /></SelectTrigger>
                    <SelectContent>
                        <SelectItem value={NONE}>–</SelectItem>
                        {(column.options ?? []).map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                    </SelectContent>
                </Select>
            );
        case 'number':
            return <Input className="h-8" type="number" value={raw === undefined || raw === null ? '' : String(raw)} readOnly={ro} aria-label={column.label} placeholder={column.placeholder}
                onChange={e => onValue(e.target.value === '' ? undefined : Number(e.target.value))} />;
        case 'label':
            return <Input className="h-8" value={labelText(raw, language)} readOnly={ro} aria-label={column.label} placeholder={column.placeholder}
                onChange={e => onValue(setLabel(raw, e.target.value, language))} />;
        case 'csv':
            return <CsvInput value={Array.isArray(raw) ? raw : []} readOnly={ro} label={column.label} placeholder={column.placeholder ?? t('comma separated')} onValue={onValue} />;
        case 'options':
            return <Input className="h-8" defaultValue={optionsToText(raw, language)} key={optionsToText(raw, language)} readOnly={ro} aria-label={column.label} placeholder="key=Label, key2=Label"
                onBlur={e => onValue(textToOptions(e.target.value, raw))} />;
        case 'map':
            return <Textarea rows={3} className="font-mono text-xs" defaultValue={mapToText(raw)} key={mapToText(raw)} readOnly={ro} aria-label={column.label} placeholder={column.placeholder ?? 'key = value'}
                onBlur={e => onValue(textToMap(e.target.value))} />;
        case 'json':
            return <JsonField value={raw} onChange={onValue} placeholder={column.placeholder} readOnly={ro} />;
        case 'formula':
            return <Input className="h-8 font-mono" value={raw === undefined || raw === null ? '' : String(raw)} readOnly={ro} aria-label={column.label} placeholder={column.placeholder}
                onChange={e => onValue(e.target.value === '' ? undefined : e.target.value)} />;
        default:
            return <Input className="h-8" value={raw === undefined || raw === null ? '' : String(raw)} readOnly={ro} aria-label={column.label} placeholder={column.placeholder}
                onChange={e => onValue(e.target.value === '' ? undefined : e.target.value)} />;
    }
}

export function RowsEditor<T extends Record<string, any>>({ rows, columns, onChange, newRow, addLabel, readOnly, testId, rowTitle }: {
    rows: T[];
    columns: Column<T>[];
    onChange: (rows: T[]) => void;
    newRow: () => T;
    addLabel?: string;
    readOnly?: boolean;
    testId?: string;
    rowTitle?: (row: T) => string;
}) {
    const { t } = useI18n();
    const update = (index: number, key: string, value: unknown) => onChange(rows.map((row, i) => {
        if (i !== index) return row;
        const next: any = { ...row, [key]: value };
        if (value === undefined) delete next[key];
        return next;
    }));
    const move = (index: number, delta: number) => {
        const target = index + delta;
        if (target < 0 || target >= rows.length) return;
        const next = [...rows];
        [next[index], next[target]] = [next[target], next[index]];
        onChange(next);
    };
    return (
        <div className="flex flex-col gap-2" data-testid={testId}>
            {rows.map((row, index) => (
                <div key={index} className="rounded-md border p-2" data-testid="builder-row">
                    <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-xs font-mono text-muted-foreground truncate">{rowTitle ? rowTitle(row) : String(row.key ?? `#${index + 1}`)}</span>
                        {!readOnly && (
                            <span className="flex gap-0.5">
                                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => move(index, -1)} aria-label={t('Move up')}><ArrowUp className="h-3.5 w-3.5" /></Button>
                                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => move(index, 1)} aria-label={t('Move down')}><ArrowDown className="h-3.5 w-3.5" /></Button>
                                <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => onChange(rows.filter((_, i) => i !== index))} aria-label={t('Remove')}><Trash2 className="h-3.5 w-3.5" /></Button>
                            </span>
                        )}
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-2">
                        {columns.filter(c => !c.show || c.show(row)).map(column => (
                            <label key={column.key} className={cn('flex flex-col gap-1 text-xs text-muted-foreground min-w-0',
                                column.span === 2 && 'col-span-2', column.span === 3 && 'col-span-2 md:col-span-3', (column.type === 'json' || column.type === 'map') && 'col-span-2 md:col-span-4 xl:col-span-6')}>
                                <span className="truncate">{column.label}</span>
                                <Field column={{ ...column, readOnly: readOnly || column.readOnly }} row={row} onValue={v => update(index, column.key, v)} />
                            </label>
                        ))}
                    </div>
                </div>
            ))}
            {rows.length === 0 && <p className="text-sm text-muted-foreground">{t('No entries yet.')}</p>}
            {!readOnly && (
                <Button size="sm" variant="outline" className="self-start" onClick={() => onChange([...rows, newRow()])} data-testid={testId ? `${testId}-add` : undefined}>
                    <Plus className="mr-1 h-4 w-4" />{addLabel ?? t('Add')}
                </Button>
            )}
        </div>
    );
}
