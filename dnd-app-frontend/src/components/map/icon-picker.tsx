'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { DEFAULT_MARKER_COLOR, MAP_MARKER_COLORS } from '@tavern/shared';
import { useI18n, type TranslationKey } from '@/context/i18n-context';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';
import { GAME_ICONS, GAME_ICON_CATEGORIES, gameIcon, type GameIconCategory } from './game-icons';
import { GameIconGlyph, IconSeal } from './stamps';

const RECENT_KEY = 'tavern-map-icons-recent';
const RECENT_MAX = 12;

const readRecent = (): string[] => {
    try {
        const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
        return Array.isArray(list) ? list.filter((key): key is string => typeof key === 'string' && !!gameIcon(key)).slice(0, RECENT_MAX) : [];
    } catch { return []; }
};
const remember = (key: string) => {
    try { localStorage.setItem(RECENT_KEY, JSON.stringify([key, ...readRecent().filter(k => k !== key)].slice(0, RECENT_MAX))); } catch { /* egal */ }
};

/** Suchtext ohne Umlaute/Akzente und Groß-/Kleinschreibung. */
const fold = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss');

/**
 * Auswahl eines eigenen Symbols für die Karte: Suche (deutsch und englisch), Kategorien, Farbe, zuletzt benutzte oben.
 * Symbole von game-icons.net (CC BY 3.0), Katalog in `game-icons.ts`.
 */
export function IconPickerDialog({ open, onOpenChange, initialIcon, initialColor, onPick }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    initialIcon?: string | null;
    initialColor?: string | null;
    onPick: (icon: string, color: string) => void;
}) {
    const { t, language } = useI18n();
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState<GameIconCategory | 'all'>('all');
    const [icon, setIcon] = useState<string | null>(null);
    const [color, setColor] = useState<string>(DEFAULT_MARKER_COLOR);
    const [recent, setRecent] = useState<string[]>([]);

    useEffect(() => {
        if (!open) return;
        setQuery('');
        setCategory('all');
        setIcon(gameIcon(initialIcon) ? initialIcon! : null);
        setColor(initialColor || DEFAULT_MARKER_COLOR);
        setRecent(readRecent());
    }, [open, initialIcon, initialColor]);

    const nameOf = (key: string) => { const entry = gameIcon(key); return entry ? (language === 'de' ? entry.de : entry.en) : key; };
    const shown = useMemo(() => {
        const q = fold(query.trim());
        return GAME_ICONS.filter(entry => (category === 'all' || entry.category === category)
            && (!q || fold(entry.de).includes(q) || fold(entry.en).includes(q) || entry.key.includes(q)));
    }, [query, category]);

    const confirm = () => {
        if (!icon) return;
        remember(icon);
        onPick(icon, color);
        onOpenChange(false);
    };

    const tile = (key: string) => (
        <button key={key} type="button" onClick={() => setIcon(key)} onDoubleClick={() => { setIcon(key); remember(key); onPick(key, color); onOpenChange(false); }}
            title={nameOf(key)} aria-label={nameOf(key)} aria-pressed={icon === key} data-testid="icon-option" data-icon={key}
            className={cn('flex aspect-square items-center justify-center rounded-md border bg-card transition hover:border-primary',
                icon === key && 'border-primary bg-primary/10 ring-2 ring-primary/40')}>
            <GameIconGlyph icon={key} color={icon === key ? color : 'currentColor'} size={30} />
        </button>
    );

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[90dvh] max-w-2xl flex-col" data-testid="icon-picker">
                <DialogHeader>
                    <DialogTitle>{t('Choose a symbol')}</DialogTitle>
                    <DialogDescription>{t('Search by name or pick a category, then choose a colour.')}</DialogDescription>
                </DialogHeader>
                <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Search symbols…')} className="pl-8" data-testid="icon-search" autoFocus />
                </div>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Category')}>
                    {(['all', ...GAME_ICON_CATEGORIES] as const).map(key => (
                        <button key={key} type="button" onClick={() => setCategory(key)} aria-pressed={category === key} data-testid={`icon-category-${key}`}
                            className={cn('rounded-full border px-2.5 py-0.5 text-xs font-semibold', category === key ? 'border-primary bg-primary text-primary-foreground' : 'hover:border-primary')}>
                            {t(`icon_cat_${key}` as TranslationKey)}
                        </button>
                    ))}
                </div>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
                    {recent.length > 0 && !query && category === 'all' && (
                        <div>
                            <p className="mb-1 text-xs font-semibold text-muted-foreground">{t('Recently used')}</p>
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5">{recent.map(tile)}</div>
                        </div>
                    )}
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(2.75rem,1fr))] gap-1.5" data-testid="icon-grid">{shown.map(entry => tile(entry.key))}</div>
                    {shown.length === 0 && <p className="text-sm text-muted-foreground">{t('No symbols found.')}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-3 border-t pt-3">
                    <IconSeal icon={icon} color={color} size={44} />
                    <span className="min-w-0 flex-1 truncate font-semibold" data-testid="icon-selected">{icon ? nameOf(icon) : t('No symbol chosen')}</span>
                    <div className="flex gap-1.5" role="group" aria-label={t('Colour')}>
                        {MAP_MARKER_COLORS.map(c => (
                            <button key={c} type="button" onClick={() => setColor(c)} aria-label={c} aria-pressed={color === c} data-testid={`icon-color-${c.slice(1)}`}
                                className={cn('h-7 w-7 rounded-full border-2', color === c ? 'border-foreground' : 'border-transparent')} style={{ background: c }} />
                        ))}
                        <input type="color" value={color} onChange={e => setColor(e.target.value)} aria-label={t('Custom colour')} className="h-7 w-7 cursor-pointer rounded-full border-0 bg-transparent p-0" />
                    </div>
                </div>
                <DialogFooter className="items-center gap-2 sm:justify-between">
                    <a href="https://game-icons.net" target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline-offset-2 hover:underline">{t('Symbols: game-icons.net (CC BY 3.0)')}</a>
                    <Button onClick={confirm} disabled={!icon} data-testid="icon-confirm">{t('Use symbol')}</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    );
}
