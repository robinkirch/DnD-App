'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AtSign, Eye, SquarePen } from 'lucide-react';
import type { MDXEditorMethods } from '@mdxeditor/editor';
import { refMarkdown, type ResolvedRef } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { ForwardRefEditor } from '../editor/ForwardRefEditor';
import { RefMarkdown } from './ref-text';
import { RefPickerDialog } from './ref-picker-dialog';

/** Ältere Einträge sind einfacher Text: ein „<“, das kein Tag beginnt (z. B. „<3“), kann der Editor sonst nicht lesen. */
const toEditorMarkdown = (text: string) => text.replace(/(^|[^\\])<(?!\/?[a-zA-Z][^<>]*>)/g, '$1\\<');

/**
 * Text mit Formatierung und Verweisen bearbeiten (Session-Notizen, Bestiarium, Bücher & Notizen): Editor, „Verweis einfügen“ und Vorschau.
 * `initial` gilt nur beim Einhängen. Kann der Editor einen alten Text nicht lesen, gibt es stattdessen ein einfaches Textfeld – so geht nichts verloren.
 */
export function RefEditor({ initial, refs, onChange, emptyText, className, label }: {
    initial: string;
    refs?: Record<string, ResolvedRef>;
    onChange: (markdown: string) => void;
    emptyText: string;
    /** Höhe des Editors. */
    className?: string;
    label?: string;
}) {
    const { t } = useI18n();
    const [markdown, setMarkdown] = useState(initial);
    const [mode, setMode] = useState<'edit' | 'preview'>('edit');
    const [plain, setPlain] = useState(false);
    const [pickerOpen, setPickerOpen] = useState(false);
    const editor = useRef<MDXEditorMethods>(null);
    // Menüs des Editors: in einem Dialog müssen sie in diesem liegen, sonst sind sie dort nicht bedienbar
    const [overlay, setOverlay] = useState<HTMLElement | null>(null);
    const findOverlay = useCallback((el: HTMLDivElement | null) => { if (el) setOverlay(el.closest<HTMLElement>('[role="dialog"]') ?? document.body); }, []);

    const change = (next: string) => { setMarkdown(next); onChange(next); };
    const insert = (text: string) => { if (plain) change(`${markdown}${text}`); else editor.current?.insertMarkdown(text); };

    return (
        // Formulare in den Menüs des Editors (z. B. Link) dürfen das Formular darum nicht abschicken
        <div ref={findOverlay} role="group" aria-label={label} onSubmit={event => event.stopPropagation()}
            className="glass-container rounded-xl overflow-hidden border border-input bg-card/60" data-testid="ref-editor">
            <div className="flex flex-wrap items-center gap-1 p-1 border-b border-input">
                <Button type="button" size="sm" variant="outline" onClick={() => setPickerOpen(true)} disabled={mode !== 'edit'} title={t('Insert reference')} data-testid="insert-ref">
                    <AtSign className="mr-1 h-3.5 w-3.5" />{t('Insert reference')}
                </Button>
                <div className="flex-1" />
                <Button type="button" size="sm" variant={mode === 'edit' ? 'secondary' : 'ghost'} onClick={() => setMode('edit')} data-testid="note-mode-edit">
                    <SquarePen className="mr-1 h-3.5 w-3.5" />{t('Edit')}
                </Button>
                <Button type="button" size="sm" variant={mode === 'preview' ? 'secondary' : 'ghost'} onClick={() => setMode('preview')} data-testid="note-mode-preview">
                    <Eye className="mr-1 h-3.5 w-3.5" />{t('Preview')}
                </Button>
            </div>
            {mode === 'preview' ? (
                <div className={cn('prose prose-invert max-w-none overflow-y-auto p-6', className)} data-testid="note-preview">
                    {markdown.trim() ? <RefMarkdown markdown={markdown} refs={refs} assumeAccess /> : <p className="text-muted-foreground italic">{emptyText}</p>}
                </div>
            ) : plain ? (
                <Textarea value={markdown} onChange={event => change(event.target.value)} aria-label={label} className="min-h-40" />
            ) : overlay && (
                <ForwardRefEditor ref={editor} markdown={toEditorMarkdown(markdown)} overlayContainer={overlay} className={className}
                    onChange={(next, isNormalization) => { if (!isNormalization) change(next); }} onError={() => setPlain(true)} />
            )}
            <RefPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} onPick={entry => insert(refMarkdown(entry.type, entry.id, entry.name))} />
        </div>
    );
}

/** Formatierter Text auf einer Karte; mit `clamp` auf wenige Zeilen gekürzt und ausklappbar. */
export function RichText({ markdown, refs, clamp = false }: { markdown: string; refs?: Record<string, ResolvedRef>; clamp?: boolean }) {
    return (
        <Clamped enabled={clamp}>
            <div className="prose prose-sm prose-invert max-w-none break-words text-muted-foreground [&>:first-child]:mt-0 [&>:last-child]:mb-0" data-testid="rich-text">
                <RefMarkdown markdown={markdown} refs={refs} />
            </div>
        </Clamped>
    );
}

function Clamped({ enabled, children }: { enabled: boolean; children: ReactNode }) {
    const { t } = useI18n();
    const box = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(false);
    const [long, setLong] = useState(false);
    useEffect(() => {
        const el = box.current;
        if (!enabled || !el) return;
        const observer = new ResizeObserver(() => setLong(el.scrollHeight > 100));
        observer.observe(el);
        if (el.firstElementChild) observer.observe(el.firstElementChild);
        return () => observer.disconnect();
    }, [enabled]);
    if (!enabled) return <>{children}</>;
    return (
        <div>
            <div ref={box} className={cn(!open && 'max-h-24 overflow-hidden', !open && long && '[mask-image:linear-gradient(#000_60%,transparent)]')}>{children}</div>
            {long && <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="mt-1 text-sm font-semibold underline underline-offset-2">{open ? t('Show less') : t('Show more')}</button>}
        </div>
    );
}
