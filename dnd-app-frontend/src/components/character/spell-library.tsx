'use client';

import { useMemo, useRef, useState } from 'react';
import { labelText, optionKey, type GameTemplate, type TemplateLabel } from '@tavern/shared';
import { ArrowLeft, FileUp, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { JsonHelpButton } from '@/components/json-help';
import { spellFileExample, spellFileRows } from '@/lib/json-examples';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { createSpell, deleteSpell, importSpells, importSpellsPdf, updateSpell, type SpellImportResult, type SpellRecord } from '@/lib/data-service';
import { queryKeys, useInvalidate } from '@/lib/queries';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { IncompleteBadge, SpellFacts } from './character-dialogs';
import { L, type Lang } from './sheet-utils';

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const PAGE = 100;

type Filter = 'all' | 'custom' | 'incomplete';
type Draft = { key: string | null; de: string; en: string; data: Record<string, unknown> };
type FileResult = { file: string; result?: SpellImportResult; error?: string };

const readDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
});

/** Zauberliste einer JSON-Datei: Zauber-Datei, reine Liste oder Export einer Spielvorlage. */
function spellsOf(json: any): { label: TemplateLabel }[] | null {
    const list = Array.isArray(json) ? json : Array.isArray(json?.spells) ? json.spells : json?.spells?.entries ?? json?.entries;
    return Array.isArray(list) && list.length > 0 && list.every(s => s && typeof s === 'object' && s.label) ? list : null;
}

/** Klassen eines Zaubers (`magier, zauberer`). */
const listed = (value: unknown) => String(value ?? '').split(',').map(s => s.trim()).filter(Boolean);

/** Ein Zauber zum Speichern: `key` null = neu. */
export interface SpellDraftSave { key: string | null; label: { de: string; en: string }; data: Record<string, unknown> }

/**
 * Zauberliste mit Suche, Filtern (Grad, Klasse, Herkunft), Ansicht und optional Bearbeiten.
 * Genutzt von der Zauberverwaltung (Kampagne), dem Vorlagen-Builder und dem DM-Unterreiter „Zauber“.
 * `canEdit` entscheidet je Zauber; ohne `onSave` gibt es weder Anlegen noch Bearbeiten.
 */
export function SpellBrowser({ template, spells, canEdit, onSave, onDelete, deleteText, toolbar, busy: outerBusy, onBusy, className }: {
    template: GameTemplate;
    spells: SpellRecord[];
    canEdit?: (spell: SpellRecord) => boolean;
    /** Speichert und liefert den Schlüssel des gespeicherten Zaubers */
    onSave?: (draft: SpellDraftSave) => Promise<string>;
    onDelete?: (key: string) => Promise<void>;
    /** Text der Lösch-Rückfrage */
    deleteText?: (name: string) => string;
    /** weitere Knöpfe über der Liste (z. B. Import) */
    toolbar?: React.ReactNode;
    busy?: boolean;
    onBusy?: (busy: boolean) => void;
    className?: string;
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const [search, setSearch] = useState('');
    const [filter, setFilter] = useState<Filter>('all');
    const [level, setLevel] = useState('all');
    const [group, setGroup] = useState('all');
    const [limit, setLimit] = useState(PAGE);
    const [selected, setSelected] = useState<string | null>(null);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [ownBusy, setOwnBusy] = useState(false);
    const busy = ownBusy || !!outerBusy;
    const setBusy = (value: boolean) => { setOwnBusy(value); onBusy?.(value); };

    const fields = template.spells?.fields ?? [];
    const levelField = fields.find(f => f.type === 'number');
    const groupField = fields.find(f => f.key === (template.lists ?? []).find(l => l.spellAccess)?.spellAccess?.field);
    /** Klassen, die in der Zauberliste vorkommen, mit Namen aus den Katalogen. */
    const groups = useMemo(() => {
        if (!groupField) return [];
        const entries = new Map((template.catalogs ?? []).flatMap(c => c.entries.map(e => [e.key, e.label] as const)));
        return [...new Set(spells.flatMap(s => listed(s.data[groupField.key])))]
            .map(key => ({ key, label: labelText(entries.get(key) as TemplateLabel, lang) || key })).sort((a, b) => a.label.localeCompare(b.label, lang));
    }, [spells, template, groupField, lang]);
    const levels = levelField ? [...new Set(spells.map(s => s.data[levelField.key]).filter(v => v !== undefined && v !== ''))].map(Number).sort((a, b) => a - b) : [];
    const own = spells.filter(s => s.source === 'custom');
    const incomplete = own.filter(s => s.data.incomplete === true);
    const nameOf = (s: SpellRecord) => labelText(s.data.label as TemplateLabel, lang) || s.label;
    const needle = search.trim().toLowerCase();
    const shown = spells
        .filter(s => filter === 'all' || (filter === 'custom' ? s.source === 'custom' : s.data.incomplete === true))
        .filter(s => level === 'all' || Number(s.data[levelField!.key]) === Number(level))
        .filter(s => group === 'all' || listed(s.data[groupField!.key]).includes(group))
        .filter(s => !needle || [s.label, ...Object.values((s.data.label ?? {}) as Record<string, string>)].some(n => String(n).toLowerCase().includes(needle)))
        .sort((a, b) => (levelField ? Number(a.data[levelField.key] ?? 0) - Number(b.data[levelField.key] ?? 0) : 0) || nameOf(a).localeCompare(nameOf(b), lang));
    const current = spells.find(s => s.key === selected) ?? null;
    const editable = (s: SpellRecord) => !!onSave && (canEdit ? canEdit(s) : true);

    const startEdit = (spell: SpellRecord | null) => {
        const label = spell?.data.label ?? spell?.label ?? '';
        const names = typeof label === 'object' ? label as Record<string, string> : { de: String(label), en: '' };
        setDraft({ key: spell?.key ?? null, de: names.de ?? '', en: names.en ?? '', data: spell ? { ...spell.data } : {} });
    };

    const save = async () => {
        if (!draft || !onSave) return;
        setBusy(true);
        try {
            const { incomplete: wasIncomplete, label: _label, ...data } = draft.data;
            // Der Platzhaltertext eines Exports zählt nicht als Beschreibung
            const before = spells.find(s => s.key === draft.key);
            if (wasIncomplete === true && fields.filter(f => f.type === 'longText').every(f => data[f.key] === before?.data[f.key])) data.incomplete = true;
            const label = { de: draft.de.trim() || draft.en.trim(), en: draft.en.trim() || draft.de.trim() };
            const key = await onSave({ key: draft.key, label, data });
            setSelected(key); setDraft(null);
            toast({ title: t('Spell saved') });
        } catch (err) {
            toast({ variant: 'destructive', title: t('Something went wrong'), description: errorText(err) });
        } finally { setBusy(false); }
    };

    const setField = (key: string, value: unknown) => setDraft(d => (d ? { ...d, data: { ...d.data, [key]: value } } : d));

    return (
        <div className={cn('flex min-h-0 flex-1 flex-col gap-3', className)} data-testid="spell-browser" data-total={spells.length} data-own={own.length}>
            {confirmDialog}
            {draft ? (
                <form className="flex min-h-0 flex-1 flex-col gap-3" data-testid="spell-form" onSubmit={e => { e.preventDefault(); void save(); }}>
                    <div className="grid min-h-0 flex-1 gap-3 overflow-y-auto p-1 sm:grid-cols-2">
                        <div className="flex flex-col gap-1"><Label htmlFor="spell-de">{t('Name (German)')}</Label><Input id="spell-de" value={draft.de} maxLength={255} onChange={e => setDraft({ ...draft, de: e.target.value })} /></div>
                        <div className="flex flex-col gap-1"><Label htmlFor="spell-en">{t('Name (English)')}</Label><Input id="spell-en" value={draft.en} maxLength={255} onChange={e => setDraft({ ...draft, en: e.target.value })} /></div>
                        {fields.map(f => {
                            const id = `spell-field-${f.key}`;
                            const label = L(f.label, lang) || f.key;
                            const value = draft.data[f.key];
                            if (f.type === 'flag') return <label key={f.key} className="flex items-center gap-2 text-sm"><Switch id={id} checked={value === true} onCheckedChange={on => setField(f.key, on)} />{label}</label>;
                            if (f === groupField && groups.length) {
                                const chosen = listed(value);
                                return (
                                    <fieldset key={f.key} className="flex flex-col gap-1 sm:col-span-2">
                                        <legend className="mb-1 text-sm font-medium">{label}</legend>
                                        <div className="flex flex-wrap gap-1.5">
                                            {groups.map(g => (
                                                <button key={g.key} type="button" aria-pressed={chosen.includes(g.key)} data-testid={`spell-group-${g.key}`}
                                                    className={cn('rounded-full border px-3 py-1 text-sm', chosen.includes(g.key) ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}
                                                    onClick={() => setField(f.key, (chosen.includes(g.key) ? chosen.filter(k => k !== g.key) : [...chosen, g.key]).join(', '))}>{g.label}</button>
                                            ))}
                                        </div>
                                    </fieldset>
                                );
                            }
                            return (
                                <div key={f.key} className={cn('flex flex-col gap-1', f.type === 'longText' && 'sm:col-span-2')}>
                                    <Label htmlFor={id}>{label}</Label>
                                    {f.type === 'choice' ? (
                                        <Select value={String(value ?? '')} onValueChange={v => setField(f.key, v)}>
                                            <SelectTrigger id={id}><SelectValue placeholder="–" /></SelectTrigger>
                                            <SelectContent>{(f.options ?? []).map(o => <SelectItem key={optionKey(o)} value={optionKey(o)}>{typeof o === 'object' ? labelText(o.label, lang) || o.key : String(o)}</SelectItem>)}</SelectContent>
                                        </Select>
                                    ) : f.type === 'longText' ? (
                                        <Textarea id={id} rows={8} value={String(value ?? '')} onChange={e => setField(f.key, e.target.value)} />
                                    ) : (
                                        <Input id={id} type={f.type === 'number' ? 'number' : 'text'} min={f.min} max={f.max} value={String(value ?? '')}
                                            onChange={e => setField(f.key, f.type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value)} />
                                    )}
                                </div>
                            );
                        })}
                    </div>
                    <div className="flex justify-end gap-2">
                        <Button type="button" variant="outline" disabled={busy} onClick={() => setDraft(null)}>{t('Cancel')}</Button>
                        <Button type="submit" disabled={busy || !(draft.de.trim() || draft.en.trim())} data-testid="spell-save">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t('Save')}</Button>
                    </div>
                </form>
            ) : current ? (
                <div className="flex min-h-0 flex-1 flex-col gap-3" data-testid="spell-entry">
                    <div className="flex flex-wrap items-center gap-2">
                        <Button variant="ghost" size="sm" onClick={() => setSelected(null)} data-testid="spell-back"><ArrowLeft className="h-4 w-4" />{t('Back')}</Button>
                        <h3 className="text-lg font-semibold">{nameOf(current)}</h3>
                        {current.source === 'custom' && <span className="rounded bg-muted px-1 text-xs">{t('own')}</span>}
                        <IncompleteBadge spell={current} />
                        {editable(current) ? (
                            <span className="ml-auto flex gap-2">
                                <Button size="sm" variant="outline" onClick={() => startEdit(current)} data-testid="spell-edit"><Pencil className="h-4 w-4" />{t('Edit')}</Button>
                                {onDelete && (
                                    <Button size="sm" variant="outline" data-testid="spell-delete" onClick={() => showConfirm(
                                        t('Delete spell?'), deleteText?.(nameOf(current)) ?? '', t('Spell deleted'),
                                        async () => { await onDelete(current.key); setSelected(null); },
                                    )}><Trash2 className="h-4 w-4" />{t('Delete')}</Button>
                                )}
                            </span>
                        ) : current.source === 'template' ? <span className="ml-auto text-xs text-muted-foreground">{t('From the game template')}</span> : null}
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto"><SpellFacts spell={current} template={template} /></div>
                </div>
            ) : (
                <>
                    {(onSave || toolbar) && (
                        <div className="flex flex-wrap gap-2">
                            {onSave && <Button size="sm" onClick={() => startEdit(null)} data-testid="spell-new"><Plus className="h-4 w-4" />{t('New spell')}</Button>}
                            {toolbar}
                        </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                        <Input className="min-w-40 flex-1" placeholder={t('Search')} aria-label={t('Search')} value={search} onChange={e => { setSearch(e.target.value); setLimit(PAGE); }} data-testid="spell-library-search" />
                        {levelField && levels.length > 0 && (
                            <Select value={level} onValueChange={v => { setLevel(v); setLimit(PAGE); }}>
                                <SelectTrigger className="w-32" aria-label={L(levelField.label, lang)} data-testid="spell-level-filter"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">{L(levelField.label, lang)}: {t('All')}</SelectItem>
                                    {levels.map(n => <SelectItem key={n} value={String(n)}>{L(levelField.label, lang)} {n}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        )}
                        {groupField && groups.length > 0 && (
                            <Select value={group} onValueChange={v => { setGroup(v); setLimit(PAGE); }}>
                                <SelectTrigger className="w-40" aria-label={L(groupField.label, lang)} data-testid="spell-group-filter"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">{L(groupField.label, lang)}: {t('All')}</SelectItem>
                                    {groups.map(g => <SelectItem key={g.key} value={g.key}>{g.label}</SelectItem>)}
                                </SelectContent>
                            </Select>
                        )}
                        {own.length > 0 && (
                            <Select value={filter} onValueChange={v => { setFilter(v as Filter); setLimit(PAGE); }}>
                                <SelectTrigger className="w-52" aria-label={t('Origin')} data-testid="spell-library-filter"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="all">{t('All spells')}</SelectItem>
                                    <SelectItem value="custom">{t('Own spells')} ({own.length})</SelectItem>
                                    <SelectItem value="incomplete">{t('Without description')} ({incomplete.length})</SelectItem>
                                </SelectContent>
                            </Select>
                        )}
                    </div>
                    <ul className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto" data-testid="spell-library-list" data-count={shown.length}>
                        {shown.slice(0, limit).map(s => (
                            <li key={s.key}>
                                <button type="button" className="flex w-full flex-wrap items-center gap-x-2 rounded border p-2 text-left text-sm hover:bg-muted" onClick={() => setSelected(s.key)} data-testid="spell-row" data-key={s.key} data-source={s.source}>
                                    <span className="font-medium">{nameOf(s)}</span>
                                    {levelField && s.data[levelField.key] !== undefined && <span className="text-xs text-muted-foreground">{L(levelField.label, lang)} {String(s.data[levelField.key])}</span>}
                                    {s.source === 'custom' && <span className="rounded bg-muted px-1 text-xs">{t('own')}</span>}
                                    <IncompleteBadge spell={s} />
                                    {groupField && <span className="ml-auto truncate text-xs text-muted-foreground">{listed(s.data[groupField.key]).map(k => groups.find(g => g.key === k)?.label ?? k).join(', ')}</span>}
                                </button>
                            </li>
                        ))}
                        {shown.length > limit && <li><Button variant="ghost" className="w-full" onClick={() => setLimit(limit + PAGE)}>{t('Show more ({{n}})', { n: String(shown.length - limit) })}</Button></li>}
                        {shown.length === 0 && <li className="text-sm text-muted-foreground">{t('No spells found.')}</li>}
                    </ul>
                </>
            )}
        </div>
    );
}

/**
 * Zauberverwaltung des DM: alle Zauber der Vorlage ansehen, eigene anlegen, ändern und löschen,
 * Zauber aus Dateien (JSON) oder Charakter-PDFs von D&D Beyond übernehmen.
 */
export function SpellLibraryDialog({ open, onOpenChange, campaignId, template, spells }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    campaignId: string;
    template: GameTemplate;
    spells: SpellRecord[];
}) {
    const { t, language } = useI18n();
    const lang = language as Lang;
    const invalidate = useInvalidate();
    const fileInput = useRef<HTMLInputElement>(null);
    const [busy, setBusy] = useState(false);
    const [results, setResults] = useState<FileResult[]>([]);
    const own = spells.filter(s => s.source === 'custom');
    const reload = () => invalidate(queryKeys.spells(campaignId));

    const onFiles = async (files: FileList | null) => {
        if (!files?.length) return;
        setBusy(true); setResults([]);
        // Nacheinander: ein späteres PDF ergänzt die Klassen der Zauber aus dem vorherigen
        for (const file of [...files]) {
            let entry: FileResult;
            try {
                if (file.size > MAX_FILE_BYTES) throw new Error(t('The file is too large (max. {{n}} MB).', { n: '10' }));
                if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
                    entry = { file: file.name, result: await importSpellsPdf(campaignId, await readDataUrl(file)) };
                } else {
                    let list: ReturnType<typeof spellsOf> = null;
                    try { list = spellsOf(JSON.parse(await file.text())); } catch { /* Meldung unten */ }
                    if (!list) throw new Error(t('The file contains no spell list.'));
                    entry = { file: file.name, result: await importSpells(campaignId, list) };
                }
            } catch (err) {
                entry = { file: file.name, error: errorText(err) ?? t('Something went wrong') };
            }
            setResults(prev => [...prev, entry]);
        }
        await reload();
        setBusy(false);
        if (fileInput.current) fileInput.current.value = '';
    };

    const toolbar = (
        <>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => fileInput.current?.click()} data-testid="spell-import">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}{t('Import files')}
            </Button>
            <JsonHelpButton
                title={t('Spell file')}
                intro={t('jsonhelp_spell_intro')}
                rows={spellFileRows(template.spells, lang)}
                example={spellFileExample(template.spells, lang)}
                fileName="beispiel-zauber.json"
                testId="spell-import-help"
                className="self-center"
            />
            <input ref={fileInput} type="file" multiple accept=".json,application/json,.pdf,application/pdf" className="hidden" aria-label={t('Import files')} onChange={e => void onFiles(e.target.files)} data-testid="spell-import-file" />
            <p className="min-w-52 flex-1 text-xs text-muted-foreground">
                {t('Spell file (JSON) or character PDFs from D&D Beyond, several at once. A PDF contains all values but no descriptions. Existing spells stay as they are.')}
            </p>
            {results.length > 0 && (
                <ul className="max-h-32 w-full shrink-0 overflow-y-auto rounded-md border p-2 text-sm" aria-live="polite" data-testid="spell-import-results">
                    {results.map((r, i) => (
                        <li key={i} data-ok={!!r.result}>
                            <span className="font-medium">{r.file}:</span>{' '}
                            {r.result
                                ? <>{t('{{created}} new, {{updated}} completed, {{skipped}} already there', { created: String(r.result.created), updated: String(r.result.updated), skipped: String(r.result.skipped) })}{r.result.incomplete > 0 && ` · ${t('{{n}} without description', { n: String(r.result.incomplete) })}`}</>
                                : <span className="text-destructive" role="alert">{r.error}</span>}
                        </li>
                    ))}
                </ul>
            )}
        </>
    );

    return (
        <Dialog open={open} onOpenChange={value => { if (busy) return; if (!value) setResults([]); onOpenChange(value); }}>
            <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl" data-testid="spell-library" data-total={spells.length} data-own={own.length}>
                <DialogHeader>
                    <DialogTitle>{t('Spells')}</DialogTitle>
                    <DialogDescription>
                        {t('{{n}} spells, {{own}} of them your own. Own spells are available in every campaign of this grimoire with the same game template.', { n: String(spells.length), own: String(own.length) })}
                    </DialogDescription>
                </DialogHeader>
                <SpellBrowser template={template} spells={spells} busy={busy} onBusy={setBusy} toolbar={toolbar}
                    canEdit={s => s.source === 'custom'}
                    onSave={async d => {
                        const saved = d.key ? await updateSpell(campaignId, d.key, d.label, d.data) : await createSpell(campaignId, d.label, d.data);
                        await reload();
                        return saved.key;
                    }}
                    onDelete={async key => { await deleteSpell(campaignId, key); await reload(); }}
                    deleteText={name => t('"{{name}}" disappears from all campaigns of this grimoire. Characters who know it lose its text.', { name })} />
            </DialogContent>
        </Dialog>
    );
}
