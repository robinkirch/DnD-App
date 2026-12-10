'use client';

import { useMemo, useRef, useState } from 'react';
import { parseIcon, TEMPLATE_EMBLEMS, TEMPLATE_ICON_MAX, type TemplateIcon } from '@tavern/shared';
import { DynamicIcon, iconNames } from 'lucide-react/dynamic';
import { ImagePlus, Search, Trash2 } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

/**
 * Symbole aus Spielvorlagen: `lucide:<name>` (Lucide-Symbol), `emblem:<key>` bzw. nur `<key>` (Klassen-Medaillon)
 * oder ein eigenes Bild als Data-URI (klein, liegt in der Vorlage). Format und Prüfung: `parseIcon` in `@tavern/shared`.
 */

type LucideName = (typeof iconNames)[number];
const LUCIDE = new Set<string>(iconNames);

/** `BookOpen` → `book-open` (Vorlagen dürfen beide Schreibweisen nutzen). */
export function lucideName(name: string): LucideName | null {
    const kebab = name.includes('-') || name === name.toLowerCase()
        ? name.toLowerCase()
        : name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').replace(/([A-Z])([A-Z][a-z])/g, '$1-$2').toLowerCase();
    return LUCIDE.has(kebab) ? (kebab as LucideName) : null;
}

export const emblemSrc = (key: string) => `/classes/${key}.webp`;

/** Ein Vorlagen-Symbol darstellen. Ohne gültiges Symbol: nichts (oder `fallback`). */
export function TemplateIconView({ icon, className, title, fallback = null, testId }: {
    icon: TemplateIcon | null | undefined;
    className?: string;
    title?: string;
    fallback?: React.ReactNode;
    testId?: string;
}) {
    const ref = parseIcon(icon);
    if (!ref) return <>{fallback}</>;
    if (ref.kind === 'lucide') {
        const name = lucideName(ref.name);
        if (!name) return <>{fallback}</>;
        return <DynamicIcon name={name} className={className} aria-label={title} aria-hidden={title ? undefined : true} data-testid={testId} data-icon={icon} />;
    }
    const src = ref.kind === 'emblem' ? emblemSrc(ref.key) : ref.src;
    return <img src={src} alt={title ?? ''} title={title} draggable={false} className={cn('object-cover', ref.kind === 'emblem' && 'rounded-full', className)} data-testid={testId} data-icon={ref.kind === 'emblem' ? `emblem:${ref.key}` : 'image'} />;
}

/** Bild im Browser verkleinern (quadratisch, höchstens `size` px) → WebP/JPEG-Data-URI, die in die Vorlage passt. */
function shrinkImage(file: File, size = 128): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('read'));
        reader.onload = () => {
            const img = new Image();
            img.onerror = () => reject(new Error('image'));
            img.onload = () => {
                const side = Math.min(img.width, img.height);
                const canvas = document.createElement('canvas');
                const target = Math.min(size, side);
                canvas.width = target;
                canvas.height = target;
                const ctx = canvas.getContext('2d');
                if (!ctx) return reject(new Error('canvas'));
                // mittig zuschneiden
                ctx.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, target, target);
                for (const quality of [0.9, 0.75, 0.6, 0.45]) {
                    let url = canvas.toDataURL('image/webp', quality);
                    if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', quality);
                    if (url.length <= TEMPLATE_ICON_MAX) return resolve(url);
                }
                reject(new Error('size'));
            };
            img.src = String(reader.result);
        };
        reader.readAsDataURL(file);
    });
}

/** Knopf mit aktuellem Symbol, öffnet die Auswahl. */
export function IconField({ value, onChange, readOnly, label, testId = 'icon-field', compact }: {
    value: TemplateIcon | undefined;
    onChange: (icon: TemplateIcon | undefined) => void;
    readOnly?: boolean;
    label?: string;
    testId?: string;
    /** Nur das Symbol (quadratischer Knopf), z. B. neben einem Eingabefeld. */
    compact?: boolean;
}) {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    return (
        <>
            <Button type="button" variant="outline" size="sm" className={cn('h-8 gap-2', compact ? 'w-8 shrink-0 p-0' : 'justify-start')} disabled={readOnly} onClick={() => setOpen(true)}
                data-testid={testId} aria-label={label ?? t('Symbol')} title={label ?? t('Symbol')}>
                <span className="grid h-5 w-5 place-items-center">
                    <TemplateIconView icon={value} className="h-5 w-5" fallback={<ImagePlus className="h-4 w-4 text-muted-foreground" />} />
                </span>
                {!compact && <span className="truncate">{value ? t('Change symbol') : t('Choose symbol')}</span>}
            </Button>
            {open && <IconPickerDialog value={value} onClose={() => setOpen(false)} onPick={icon => { onChange(icon); setOpen(false); }} />}
        </>
    );
}

const PAGE = 180;

export function IconPickerDialog({ value, onPick, onClose }: { value: TemplateIcon | undefined; onPick: (icon: TemplateIcon | undefined) => void; onClose: () => void }) {
    const { t } = useI18n();
    const current = parseIcon(value);
    const [tab, setTab] = useState<'lucide' | 'emblem' | 'upload'>(current?.kind === 'emblem' ? 'emblem' : current?.kind === 'image' ? 'upload' : 'lucide');
    const [query, setQuery] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [upload, setUpload] = useState<string | null>(current?.kind === 'image' ? current.src : null);
    const fileRef = useRef<HTMLInputElement>(null);
    const matches = useMemo(() => {
        const q = query.trim().toLowerCase().replace(/\s+/g, '-');
        const list = q ? iconNames.filter(n => n.includes(q)) : iconNames;
        return { total: list.length, shown: list.slice(0, PAGE) };
    }, [query]);
    const selectedLucide = current?.kind === 'lucide' ? lucideName(current.name) : null;

    const onFile = async (file: File | undefined) => {
        if (!file) return;
        setError(null);
        try { setUpload(await shrinkImage(file)); } catch { setError(t('The image could not be used. Please choose a smaller PNG, JPEG or WebP image.')); }
    };

    return (
        <Dialog open onOpenChange={o => { if (!o) onClose(); }}>
            <DialogContent className="max-w-2xl" data-testid="template-icon-picker">
                <DialogHeader>
                    <DialogTitle>{t('Choose symbol')}</DialogTitle>
                    <DialogDescription>{t('A Lucide symbol, a class medallion or your own small image (stored in the template).')}</DialogDescription>
                </DialogHeader>
                <Tabs value={tab} onValueChange={v => setTab(v as typeof tab)}>
                    <TabsList>
                        <TabsTrigger value="lucide" data-testid="icon-tab-lucide">{t('Symbols')}</TabsTrigger>
                        <TabsTrigger value="emblem" data-testid="icon-tab-emblem">{t('Medallions')}</TabsTrigger>
                        <TabsTrigger value="upload" data-testid="icon-tab-upload">{t('Own image')}</TabsTrigger>
                    </TabsList>
                    <TabsContent value="lucide" className="flex flex-col gap-2">
                        <div className="relative">
                            <Search className="absolute left-2 top-2.5 h-4 w-4 text-muted-foreground" />
                            <Input className="pl-8" autoFocus placeholder={t('Search (English names, e.g. sword, shield, flame)')} value={query}
                                onChange={e => setQuery(e.target.value)} data-testid="template-icon-search" />
                        </div>
                        <div className="grid max-h-80 grid-cols-6 gap-1 overflow-y-auto sm:grid-cols-9" role="listbox" aria-label={t('Symbols')}>
                            {matches.shown.map(name => (
                                <button key={name} type="button" role="option" aria-selected={selectedLucide === name} title={name}
                                    className={cn('grid aspect-square place-items-center rounded-md border hover:bg-accent', selectedLucide === name && 'border-primary bg-primary/10')}
                                    onClick={() => onPick(`lucide:${name}`)} data-testid="template-icon-option" data-icon={`lucide:${name}`}>
                                    <DynamicIcon name={name} className="h-5 w-5" />
                                </button>
                            ))}
                        </div>
                        <p className="text-xs text-muted-foreground">
                            {matches.total > PAGE ? t('{{shown}} of {{total}} shown, refine the search.', { shown: String(PAGE), total: String(matches.total) }) : t('{{total}} symbols', { total: String(matches.total) })}
                        </p>
                    </TabsContent>
                    <TabsContent value="emblem">
                        <div className="grid grid-cols-4 gap-2 sm:grid-cols-6">
                            {TEMPLATE_EMBLEMS.map(key => (
                                <button key={key} type="button" title={key}
                                    className={cn('rounded-full border-2 p-0.5', current?.kind === 'emblem' && current.key === key ? 'border-primary' : 'border-transparent hover:border-muted-foreground')}
                                    onClick={() => onPick(`emblem:${key}`)} data-testid="template-icon-option" data-icon={`emblem:${key}`}>
                                    <img src={emblemSrc(key)} alt={key} className="aspect-square w-full rounded-full" draggable={false} />
                                </button>
                            ))}
                        </div>
                    </TabsContent>
                    <TabsContent value="upload" className="flex flex-col items-start gap-3">
                        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => onFile(e.target.files?.[0])} data-testid="template-icon-file" />
                        <div className="flex items-center gap-3">
                            <div className="grid h-20 w-20 place-items-center rounded-md border bg-muted">
                                {upload ? <img src={upload} alt="" className="h-full w-full rounded-md object-cover" /> : <ImagePlus className="h-6 w-6 text-muted-foreground" />}
                            </div>
                            <div className="flex flex-col gap-2">
                                <Button type="button" variant="outline" size="sm" onClick={() => fileRef.current?.click()}>{t('Choose image')}</Button>
                                {upload && <Button type="button" size="sm" onClick={() => onPick(upload)} data-testid="template-icon-use-upload">{t('Use this image')}</Button>}
                            </div>
                        </div>
                        <p className="text-xs text-muted-foreground">{t('Square, at most 128 px; the image is shrunk in the browser.')}</p>
                        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                    </TabsContent>
                </Tabs>
                <DialogFooter className="gap-2 sm:justify-between">
                    <Button type="button" variant="ghost" onClick={() => onPick(undefined)} disabled={!value} data-testid="template-icon-clear"><Trash2 className="mr-1 h-4 w-4" />{t('No symbol')}</Button>
                    <Button type="button" variant="outline" onClick={onClose}>{t('Cancel')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
