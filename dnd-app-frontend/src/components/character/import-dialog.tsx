'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, Check, FileUp, Info, Loader2 } from 'lucide-react';
import { BODY_SIZE_LABELS } from '@tavern/shared';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { importCharacter, type CharacterImportResult, type CharacterRecord, type ImportUnits } from '@/lib/data-service';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type Preview = CharacterImportResult['preview'];

/** Höchstgröße der Datei (Server nimmt bis ~10 MB als Base64). */
const MAX_FILE_BYTES = 10 * 1024 * 1024;

const readFile = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
});

/** Übersetzte Texte der Hinweise (`code` aus dem Backend). */
const NOTICE_TEXT: Record<string, TranslationKey> = {
    multiclass: 'Multiclassing is not supported: {{classes}} → only {{main}} is imported.',
    speedSkipped: 'Speed "{{speed}}" could not be taken over, the template value applies.',
    sizeMismatch: 'Size in D&D Beyond: {{size}}, in the template: {{current}}.',
    moneyConverted: 'Electrum and platinum were converted into silver and gold.',
    freeItems: '{{n}} items are not in the grimoire and become free items (without system values).',
    unpreparedSpells: 'Only the cantrips and prepared spells were taken over. {{n}} unprepared spells of the class list are left out, you can add them on the sheet.',
    repeatedItems: '{{n}} items are listed twice in the export and are taken over once.',
    acFromGear: 'Armor class in D&D Beyond: {{ac}}. Without the inventory it is not adjusted, it follows from the equipment in the game.',
};

type ImportCheck = Preview['checks'][number];

const CHECK_LABEL: Record<ImportCheck['key'], TranslationKey> = {
    class: 'import_check_class', abilities: 'import_check_abilities', skills: 'import_check_skills', background: 'import_check_background', species: 'import_check_species',
    feats: 'import_check_feats', spells: 'import_check_spells', languages: 'import_check_languages', weapons: 'import_check_weapons', armor: 'import_check_armor', resistances: 'import_check_resistances',
};
/** Reihenfolge = wie sehr es fehlt. */
const CHECK_RESULTS: { key: ImportCheck['issues'][number]['result']; text: TranslationKey }[] = [
    { key: 'missing', text: 'import_result_missing' }, { key: 'created', text: 'import_result_created' }, { key: 'notInExport', text: 'import_result_notInExport' },
    { key: 'text', text: 'import_result_text' }, { key: 'approx', text: 'import_result_approx' },
];

/** Abgleich mit der Spielvorlage: je Bereich, was ankommt und was danach fehlt. */
function ImportChecks({ preview }: { preview: Preview }) {
    const { t } = useI18n();
    const open = preview.checks.reduce((sum, c) => sum + c.issues.length, 0);
    return (
        <section className="flex flex-col gap-2" data-testid="import-checks" data-issues={open}>
            <h4 className="font-semibold">{open ? t('Check before importing: {{n}} entries do not fit completely', { n: String(open) }) : t('Everything from the export fits the game template')}</h4>
            <ul className="divide-y rounded-md border">
                {preview.checks.map(c => (
                    <li key={c.key} className="flex gap-2 px-3 py-2" data-testid={`import-check-${c.key}`} data-ok={c.ok} data-total={c.total}>
                        {c.issues.length ? <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden /> : <Check className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-hidden />}
                        <div className="min-w-0 flex-1">
                            <p className="flex justify-between gap-2 font-medium"><span>{t(CHECK_LABEL[c.key])}</span><span className="shrink-0 font-normal text-muted-foreground">{t('{{ok}} of {{total}}', { ok: String(c.ok), total: String(c.total) })}</span></p>
                            {CHECK_RESULTS.map(result => {
                                const issues = c.issues.filter(i => i.result === result.key);
                                return issues.length > 0 && (
                                    <p key={result.key} className="break-words" data-result={result.key}>
                                        <span className="text-muted-foreground">{t(result.text)}</span> {issues.map(i => (i.match ? `${i.name} → ${i.match}` : i.name)).join(', ')}
                                    </p>
                                );
                            })}
                            {c.key === 'skills' && c.issues.length > 0 && (
                                <p className="mt-1 flex gap-1.5 rounded-md bg-sky-50 px-2 py-1 text-sky-900" data-testid="import-skills-hint">
                                    <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
                                    <span>{t('import_hint_skills')}</span>
                                </p>
                            )}
                        </div>
                    </li>
                ))}
            </ul>
            {preview.openChoices.length > 0 && (
                <div data-testid="import-open-choices">
                    <p className="font-medium">{t('Still to be chosen in the sheet afterwards')}</p>
                    <ul className="list-disc pl-5">{preview.openChoices.map((c, i) => <li key={i}>{c.label} ({c.source}){c.missing > 1 && ` · ${c.missing}×`}</li>)}</ul>
                </div>
            )}
        </section>
    );
}

/**
 * Charakter-Import für den DM: Quelle wählen (vorerst D&D Beyond als PDF), Spieler wählen, Datei hochladen,
 * Abgleich und Vorschau prüfen, dann übernehmen. Übernehmen ersetzt Charakter und Aufstiegs-Historie, das Hauptinventar nur auf Wunsch.
 */
export function CharacterImportDialog({ open, onOpenChange, campaignId, characters, initialUsername, beforeApply, onImported }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    campaignId: string;
    characters: CharacterRecord[];
    initialUsername?: string;
    /** Vor dem Übernehmen (z. B. offenen Entwurf speichern, damit er den Import nicht überschreibt). */
    beforeApply?: () => Promise<unknown> | unknown;
    onImported: (username: string, record: CharacterRecord) => Promise<void> | void;
}) {
    const { t, language } = useI18n();
    const [source, setSource] = useState('dndbeyond-pdf');
    const [units, setUnits] = useState<ImportUnits>('auto');
    const [inventory, setInventory] = useState(true);
    const [username, setUsername] = useState('');
    const [file, setFile] = useState<{ name: string; data: string } | null>(null);
    const [preview, setPreview] = useState<Preview | null>(null);
    const [confirmed, setConfirmed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        setUsername(initialUsername && characters.some(c => c.username === initialUsername) ? initialUsername : characters[0]?.username ?? '');
        setFile(null); setPreview(null); setConfirmed(false); setError(null); setUnits('auto'); setInventory(true);
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    const target = characters.find(c => c.username === username);

    const loadPreview = async (data: string, user = username, unit = units, items = inventory) => {
        if (!user) return;
        setBusy(true); setError(null); setConfirmed(false);
        try {
            setPreview((await importCharacter(campaignId, user, data, false, unit, items)).preview);
        } catch (err) {
            setPreview(null);
            setError(errorText(err) ?? t('Something went wrong'));
        } finally { setBusy(false); }
    };

    const onFile = async (input: File | undefined) => {
        if (!input) return;
        if (input.size > MAX_FILE_BYTES) { setError(t('The file is too large (max. {{n}} MB).', { n: '10' })); return; }
        const data = await readFile(input);
        setFile({ name: input.name, data });
        setPreview(null);
        await loadPreview(data);
    };

    const apply = async () => {
        if (!file || !username) return;
        setBusy(true); setError(null);
        try {
            await beforeApply?.();
            const result = await importCharacter(campaignId, username, file.data, true, units, inventory);
            if (result.character) await onImported(username, result.character);
            toast({ title: t('Character imported') });
            onOpenChange(false);
        } catch (err) {
            setError(errorText(err) ?? t('Something went wrong'));
        } finally { setBusy(false); }
    };

    /** Größen-Schlüssel der Vorlage (`medium` …) als Text. */
    const noticeParams = (params: Record<string, string>) => {
        const size = params.current as keyof typeof BODY_SIZE_LABELS | undefined;
        return size && BODY_SIZE_LABELS[size] ? { ...params, current: BODY_SIZE_LABELS[size][language === 'en' ? 'en' : 'de'] } : params;
    };
    const statusText = (status: string) => ({ approx: t('approximate'), custom: t('own text'), missing: t('not taken over') } as Record<string, string>)[status] ?? '';

    return (
        <Dialog open={open} onOpenChange={value => !busy && onOpenChange(value)}>
            <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl" data-testid="import-dialog">
                <DialogHeader>
                    <DialogTitle>{t('Import character')}</DialogTitle>
                    <DialogDescription>{t('Import a character from another tool and assign it to a player.')}</DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                        <div className="flex flex-col gap-1">
                            <Label>{t('Source')}</Label>
                            <Select value={source} onValueChange={setSource}>
                                <SelectTrigger data-testid="import-source"><SelectValue /></SelectTrigger>
                                <SelectContent><SelectItem value="dndbeyond-pdf">{t('D&D Beyond (PDF export)')}</SelectItem></SelectContent>
                            </Select>
                        </div>
                        <div className="flex flex-col gap-1">
                            <Label>{t('Player')}</Label>
                            <Select value={username} disabled={busy} onValueChange={value => { setUsername(value); if (file) void loadPreview(file.data, value); }}>
                                <SelectTrigger data-testid="import-player"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    {characters.map(c => (
                                        <SelectItem key={c.username} value={c.username}>
                                            {c.characterName || c.username}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="flex flex-col gap-1">
                            <Label>{t('Lengths in the export')}</Label>
                            <Select value={units} disabled={busy} onValueChange={value => { const unit = value as ImportUnits; setUnits(unit); if (file) void loadPreview(file.data, username, unit); }}>
                                <SelectTrigger data-testid="import-units"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="auto">
                                        {preview ? t('Detect automatically ({{unit}})', { unit: preview.units === 'm' ? t('meters') : t('feet') }) : t('Detect automatically')}
                                    </SelectItem>
                                    <SelectItem value="ft">{t('Feet (ft)')}</SelectItem>
                                    <SelectItem value="m">{t('Meters (m)')}</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <p className="-mt-1 text-xs text-muted-foreground">
                        {t('D&D Beyond writes lengths in feet or – with metric settings – in meters, sometimes still labelled "ft.". Check the speed in the preview.')}
                    </p>
                    <fieldset className="flex flex-col gap-1" disabled={busy}>
                        <legend className="mb-1 text-sm font-medium">{t('Inventory')}</legend>
                        <div className="grid gap-2 sm:grid-cols-2">
                            {([
                                [true, t('Take over from the export'), t('Replaces items, money, equipment and quiver.')],
                                [false, t('Keep the current one'), t('Only the sheet is replaced, items and money stay.')],
                            ] as const).map(([value, title, hint]) => (
                                <label key={String(value)} className={cn('flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm', inventory === value && 'border-primary bg-primary/5')}>
                                    <input type="radio" name="import-inventory" className="mt-1 accent-primary" checked={inventory === value} data-testid={value ? 'import-inventory-replace' : 'import-inventory-keep'}
                                        onChange={() => { setInventory(value); if (file) void loadPreview(file.data, username, units, value); }} />
                                    <span><span className="block font-medium">{title}</span><span className="text-xs text-muted-foreground">{hint}</span></span>
                                </label>
                            ))}
                        </div>
                    </fieldset>
                    <div className="flex flex-col gap-1">
                        <Label htmlFor="import-file">{t('File')}</Label>
                        <Input id="import-file" type="file" accept="application/pdf,.pdf" disabled={busy || !username}
                            onChange={e => void onFile(e.target.files?.[0])} data-testid="import-file" />
                        <p className="text-xs text-muted-foreground">
                            {t('In D&D Beyond: open the character → "Export to PDF" → download the PDF and upload it here.')}
                        </p>
                    </div>

                    {busy && !preview && <p className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{t('Reading file …')}</p>}
                    {error && <p className="text-sm text-destructive" role="alert" data-testid="import-error">{error}</p>}

                    {preview && (
                        <div className={cn('flex flex-col gap-3 rounded-md border p-3 text-sm', busy && 'opacity-60')} data-testid="import-preview" data-inventory={preview.inventory}>
                            <h3 className="text-base font-semibold" data-testid="import-preview-name">{preview.characterName || t('(no name)')}</h3>
                            <ImportChecks preview={preview} />
                            <h4 className="font-semibold">{t('Taken over')}</h4>
                            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                                {preview.fields.map(f => (
                                    <div key={f.key} className="contents">
                                        <dt className="text-muted-foreground">{f.label}</dt>
                                        <dd data-testid={`import-field-${f.key}`}>
                                            {f.value || '–'}
                                            {f.original && f.original !== f.value && <span className="text-muted-foreground"> ({f.original})</span>}
                                            {f.status !== 'ok' && <span className="ml-2 rounded bg-muted px-1 text-xs">{statusText(f.status)}</span>}
                                        </dd>
                                    </div>
                                ))}
                                {preview.inventory && <><dt className="text-muted-foreground">{t('Money')}</dt><dd>{preview.money}</dd></>}
                            </dl>
                            {preview.choices.length > 0 && (
                                <section>
                                    <h4 className="font-semibold">{t('Choices')}</h4>
                                    <ul className="list-disc pl-5">{preview.choices.map((c, i) => <li key={i}>{c.label}: {c.value}</li>)}</ul>
                                </section>
                            )}
                            {preview.bonuses.length > 0 && (
                                <section>
                                    <h4 className="font-semibold">{t('Adjustments (bonus "D&D Beyond")')}</h4>
                                    <p className="text-xs text-muted-foreground">{t('D&D Beyond shows other totals than the template calculates. The difference becomes a visible bonus.')}</p>
                                    <ul className="list-disc pl-5">{preview.bonuses.map((b, i) => <li key={i}>{b.label}: {b.value > 0 ? `+${b.value}` : b.value}</li>)}</ul>
                                </section>
                            )}
                            {preview.inventory && <section>
                                <h4 className="font-semibold">{t('Inventory ({{n}})', { n: String(preview.items.length) })}</h4>
                                <ul className="grid gap-x-4 sm:grid-cols-2" data-testid="import-items">
                                    {preview.items.map((item, i) => (
                                        <li key={i}>
                                            {item.quantity > 1 && `${item.quantity}× `}{item.recipeName ?? item.name}
                                            {!item.recipeName && <span className="ml-1 rounded bg-muted px-1 text-xs">{t('free item')}</span>}
                                            {item.equipped && <span className="ml-1 rounded bg-muted px-1 text-xs">{t('equipped')}</span>}
                                        </li>
                                    ))}
                                </ul>
                            </section>}
                            {preview.spells.some(s => s.matched) && (
                                <section>
                                    <h4 className="font-semibold">{t('Spells ({{n}})', { n: String(preview.spells.filter(s => s.matched).length) })}</h4>
                                    <p>{preview.spells.flatMap(s => s.matched ?? []).join(', ')}</p>
                                </section>
                            )}
                            {preview.notices.length > 0 && (
                                <section data-testid="import-notices">
                                    <h4 className="font-semibold">{t('Notes')}</h4>
                                    <ul className="list-disc pl-5">
                                        {preview.notices.map((n, i) => <li key={i}>{NOTICE_TEXT[n.code] ? t(NOTICE_TEXT[n.code], noticeParams(n.params)) : n.code}</li>)}
                                    </ul>
                                </section>
                            )}
                            <p className="text-xs text-muted-foreground">{t('All texts from the export (features, traits, story) and spells that were not found are kept in the notes of the sheet.')}</p>
                            <div className="flex gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-2" data-testid="import-warning">
                                <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
                                <div className="flex flex-col gap-2">
                                    <p>{inventory
                                        ? t('This completely replaces the character of {{player}}: sheet, advancement history and the whole main inventory (including money, equipment and quiver). Group inventories stay.', { player: target?.characterName || username })
                                        : t('This completely replaces the sheet and the advancement history of {{player}}. Inventory, money and equipment stay as they are.', { player: target?.characterName || username })}</p>
                                    <label className="flex items-center gap-2">
                                        <Checkbox checked={confirmed} onCheckedChange={on => setConfirmed(!!on)} data-testid="import-confirm" />
                                        {t('I understand, replace the character')}
                                    </label>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
                <DialogFooter>
                    <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>{t('Cancel')}</Button>
                    <Button onClick={apply} disabled={!preview || !confirmed || busy} data-testid="import-apply">
                        {busy && preview ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileUp className="h-4 w-4" />}{t('Import')}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
