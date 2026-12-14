'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, FileUp, Loader2 } from 'lucide-react';
import { BODY_SIZE_LABELS } from '@tavern/shared';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { importCharacter, type CharacterImportResult, type CharacterRecord, type ImportUnits } from '@/lib/data-service';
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
    unknownClass: 'Class "{{name}}" was not found in the template.',
    approxSpecies: 'Species "{{name}}" was mapped to "{{match}}".',
    customSpecies: 'Species "{{name}}" is not in the template and is kept as text.',
    customLanguage: 'Language "{{name}}" is not in the template and is kept as text.',
    customResistance: 'Resistance "{{name}}" is kept as text.',
    unknownFeat: 'Feat "{{name}}" was not found in the template (see notes).',
    speedSkipped: 'Speed "{{speed}}" could not be taken over, the template value applies.',
    sizeMismatch: 'Size in D&D Beyond: {{size}}, in the template: {{current}}.',
    moneyConverted: 'Electrum and platinum were converted into silver and gold.',
    freeItems: '{{n}} items are not in the grimoire and become free items (without system values).',
    unmatchedSpells: '{{n}} spells were not found in the spell list.',
};

/**
 * Charakter-Import für den DM: Quelle wählen (vorerst D&D Beyond als PDF), Spieler wählen, Datei hochladen,
 * Vorschau prüfen, dann übernehmen. Übernehmen ersetzt Charakter, Aufstiegs-Historie und Hauptinventar vollständig.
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
    const [username, setUsername] = useState('');
    const [file, setFile] = useState<{ name: string; data: string } | null>(null);
    const [preview, setPreview] = useState<Preview | null>(null);
    const [confirmed, setConfirmed] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        if (!open) return;
        setUsername(initialUsername && characters.some(c => c.username === initialUsername) ? initialUsername : characters[0]?.username ?? '');
        setFile(null); setPreview(null); setConfirmed(false); setError(null); setUnits('auto');
    }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

    const target = characters.find(c => c.username === username);

    const loadPreview = async (data: string, user = username, unit = units) => {
        if (!user) return;
        setBusy(true); setError(null); setPreview(null); setConfirmed(false);
        try {
            setPreview((await importCharacter(campaignId, user, data, false, unit)).preview);
        } catch (err) {
            setError(errorText(err) ?? t('Something went wrong'));
        } finally { setBusy(false); }
    };

    const onFile = async (input: File | undefined) => {
        if (!input) return;
        if (input.size > MAX_FILE_BYTES) { setError(t('The file is too large (max. {{n}} MB).', { n: '10' })); return; }
        const data = await readFile(input);
        setFile({ name: input.name, data });
        await loadPreview(data);
    };

    const apply = async () => {
        if (!file || !username) return;
        setBusy(true); setError(null);
        try {
            await beforeApply?.();
            const result = await importCharacter(campaignId, username, file.data, true, units);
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
                            <Select value={username} onValueChange={value => { setUsername(value); if (file) void loadPreview(file.data, value); }}>
                                <SelectTrigger data-testid="import-player"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    {characters.map(c => (
                                        <SelectItem key={c.username} value={c.username}>
                                            {c.characterName ? `${c.characterName} (${c.username})` : c.username}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                        <div className="flex flex-col gap-1">
                            <Label>{t('Lengths in the export')}</Label>
                            <Select value={units} onValueChange={value => { const unit = value as ImportUnits; setUnits(unit); if (file) void loadPreview(file.data, username, unit); }}>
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
                        <div className="flex flex-col gap-3 rounded-md border p-3 text-sm" data-testid="import-preview">
                            <h3 className="text-base font-semibold" data-testid="import-preview-name">{preview.characterName || t('(no name)')}</h3>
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
                                <dt className="text-muted-foreground">{t('Money')}</dt>
                                <dd>{preview.money}</dd>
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
                            <section>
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
                            </section>
                            {preview.spells.length > 0 && (
                                <section>
                                    <h4 className="font-semibold">{t('Spells ({{n}})', { n: String(preview.spells.length) })}</h4>
                                    <p>{preview.spells.map(s => s.matched ?? `${s.name} ✗`).join(', ')}</p>
                                </section>
                            )}
                            {preview.notices.length > 0 && (
                                <section data-testid="import-notices">
                                    <h4 className="font-semibold">{t('Notes')}</h4>
                                    <ul className="list-disc pl-5">
                                        {preview.notices.map((n, i) => <li key={i}>{NOTICE_TEXT[n.code] ? t(NOTICE_TEXT[n.code], noticeParams(n.params)) : n.code}</li>)}
                                    </ul>
                                    <p className="text-xs text-muted-foreground">{t('All texts from the export (features, traits, story) are kept in the notes of the sheet.')}</p>
                                </section>
                            )}
                            <div className="flex gap-2 rounded-md border border-destructive/50 bg-destructive/10 p-2" data-testid="import-warning">
                                <AlertTriangle className="h-5 w-5 shrink-0 text-destructive" />
                                <div className="flex flex-col gap-2">
                                    <p>{t('This completely replaces the character of {{player}}: sheet, advancement history and the whole main inventory (including money, equipment and quiver). Group inventories stay.', { player: target?.characterName || username })}</p>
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
