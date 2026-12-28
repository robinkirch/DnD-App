'use client';

import { useState } from 'react';
import { Check, CircleHelp, Copy, Download } from 'lucide-react';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import type { JsonHelpRow } from '@/lib/json-examples';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';

/** Datei im Browser speichern (Beispieldatei, eingerückt). */
function download(fileName: string, data: unknown) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
}

/**
 * Kleines „?“ neben einem JSON-Import: öffnet einen Dialog mit Erklärung der Felder, einer Beispieldatei zum Kopieren
 * und zum Herunterladen. Die Beispieldatei ist so, wie sie ist, importierbar (JSON kennt keine Kommentare,
 * deshalb stehen die Erklärungen im Dialog).
 */
export function JsonHelpButton({ title, intro, rows, example, fileName, testId = 'json-help', className = '' }: {
    title: string;
    intro: string;
    rows: JsonHelpRow[];
    example: unknown;
    fileName: string;
    testId?: string;
    className?: string;
}) {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    const [copied, setCopied] = useState(false);
    const text = JSON.stringify(example, null, 2);
    const vars = (row: JsonHelpRow) => Object.fromEntries(Object.entries(row.vars ?? {})
        .map(([k, v]) => [k, v.startsWith('jsonhelp_') ? t(v as TranslationKey) : v]));
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch { /* Zwischenablage gesperrt: Text bleibt markierbar */ }
    };
    return (
        <>
            <button
                type="button"
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full opacity-80 hover:opacity-100 focus-visible:outline focus-visible:outline-2 ${className}`}
                aria-label={t('File format and example')}
                title={t('File format and example')}
                onClick={() => setOpen(true)}
                data-testid={testId}
            >
                <CircleHelp className="h-5 w-5" aria-hidden="true" />
            </button>
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-3xl" data-testid={`${testId}-dialog`}>
                    <DialogHeader>
                        <DialogTitle className="font-headline text-2xl">{title}</DialogTitle>
                        <DialogDescription>{intro}</DialogDescription>
                    </DialogHeader>
                    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto pr-1">
                        <table className="w-full text-sm" data-testid={`${testId}-fields`}>
                            <thead>
                                <tr className="border-b text-left"><th className="p-2 font-medium">{t('Field')}</th><th className="p-2 font-medium">{t('Meaning')}</th></tr>
                            </thead>
                            <tbody>
                                {rows.map(row => (
                                    <tr key={row.field} className="border-b align-top">
                                        <td className="whitespace-nowrap p-2 font-mono text-xs">{row.field}</td>
                                        <td className="p-2">{t(row.text, vars(row))}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                        <div className="space-y-1">
                            <p className="font-medium">{t('Example file')}</p>
                            <p className="text-xs text-muted-foreground">{t('JSON allows no comments, so the explanations are above. The example can be imported as it is.')}</p>
                            <pre className="max-h-80 overflow-auto rounded-md border bg-muted p-3 text-xs" data-testid={`${testId}-example`}>{text}</pre>
                        </div>
                    </div>
                    <DialogFooter className="gap-2">
                        <Button type="button" variant="outline" onClick={copy} data-testid={`${testId}-copy`}>
                            {copied ? <Check className="mr-2 h-4 w-4" /> : <Copy className="mr-2 h-4 w-4" />}{copied ? t('Copied') : t('Copy')}
                        </Button>
                        <Button type="button" onClick={() => download(fileName, example)} data-testid={`${testId}-download`}>
                            <Download className="mr-2 h-4 w-4" />{t('Download example file')}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
