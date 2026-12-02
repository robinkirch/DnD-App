'use client';

import { Eraser, Hand, Pencil, Trash2, Undo2 } from 'lucide-react';
import { MAP_STROKE_COLORS, MAP_STROKE_WIDTH_KEYS, type MapStrokeWidth } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import type { MapTool, PenSettings } from './drawing';

const WIDTH_LABELS = { thin: 'Thin', medium: 'Medium', thick: 'Thick' } as const satisfies Record<MapStrokeWidth, string>;
const WIDTH_DOTS: Record<MapStrokeWidth, number> = { thin: 4, medium: 7, thick: 11 };

/**
 * Werkzeuge über der Karte: Bewegen (Standard), Stift, Radierer; beim Stift Farbe und Stärke.
 * „Rückgängig“ entfernt den letzten eigenen Strich dieser Sitzung, „Alles löschen“ (nur DM) alle Zeichnungen der Karte.
 */
export function DrawToolbar({ tool, onTool, pen, onPen, canUndo, onUndo, isDm, hasStrokes, onClear }: {
    tool: MapTool;
    onTool: (tool: MapTool) => void;
    pen: PenSettings;
    onPen: (pen: PenSettings) => void;
    canUndo: boolean;
    onUndo: () => void;
    isDm: boolean;
    hasStrokes: boolean;
    onClear: () => void;
}) {
    const { t } = useI18n();
    const tools: { key: MapTool; label: string; icon: React.ReactNode }[] = [
        { key: 'move', label: t('Move map'), icon: <Hand className="h-4 w-4" /> },
        { key: 'pen', label: t('Draw'), icon: <Pencil className="h-4 w-4" /> },
        { key: 'eraser', label: t('Eraser'), icon: <Eraser className="h-4 w-4" /> },
    ];

    return (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-2 py-1.5" role="toolbar" aria-label={t('Drawing tools')} data-testid="map-draw-toolbar" data-tour="map-draw">
            <div className="flex gap-1">
                {tools.map(item => (
                    <button key={item.key} type="button" onClick={() => onTool(item.key)} aria-pressed={tool === item.key} title={item.label} aria-label={item.label}
                        data-testid={`map-tool-${item.key}`}
                        className={cn('flex h-8 items-center gap-1.5 rounded-md border px-2 text-sm', tool === item.key ? 'border-primary bg-primary text-primary-foreground' : 'hover:border-primary')}>
                        {item.icon}<span className="hidden sm:inline">{item.label}</span>
                    </button>
                ))}
            </div>

            {tool === 'pen' && (
                <>
                    <span className="h-6 w-px bg-border" aria-hidden />
                    <div className="flex items-center gap-1" role="radiogroup" aria-label={t('Color')}>
                        {MAP_STROKE_COLORS.map(color => (
                            <button key={color} type="button" role="radio" aria-checked={pen.color === color} aria-label={color} title={color}
                                onClick={() => onPen({ ...pen, color })} data-testid={`map-pen-color-${color.slice(1)}`}
                                className={cn('h-6 w-6 rounded-full border-2', pen.color === color ? 'border-primary ring-2 ring-primary/40' : 'border-black/20')}
                                style={{ background: color }} />
                        ))}
                    </div>
                    <span className="h-6 w-px bg-border" aria-hidden />
                    <div className="flex items-center gap-1" role="radiogroup" aria-label={t('Line width')}>
                        {MAP_STROKE_WIDTH_KEYS.map(width => (
                            <button key={width} type="button" role="radio" aria-checked={pen.width === width} aria-label={t(WIDTH_LABELS[width])} title={t(WIDTH_LABELS[width])}
                                onClick={() => onPen({ ...pen, width })} data-testid={`map-pen-width-${width}`}
                                className={cn('flex h-8 w-8 items-center justify-center rounded-md border', pen.width === width ? 'border-primary bg-primary/10' : 'hover:border-primary')}>
                                <span className="rounded-full" style={{ width: WIDTH_DOTS[width], height: WIDTH_DOTS[width], background: pen.color }} />
                            </button>
                        ))}
                    </div>
                </>
            )}

            <div className="ml-auto flex gap-1">
                <button type="button" onClick={onUndo} disabled={!canUndo} title={t('Undo my last line')} aria-label={t('Undo my last line')} data-testid="map-draw-undo"
                    className="flex h-8 items-center gap-1.5 rounded-md border px-2 text-sm hover:border-primary disabled:pointer-events-none disabled:opacity-40">
                    <Undo2 className="h-4 w-4" /><span className="hidden md:inline">{t('Undo')}</span>
                </button>
                {isDm && (
                    <button type="button" onClick={onClear} disabled={!hasStrokes} title={t('Clear all drawings')} aria-label={t('Clear all drawings')} data-testid="map-draw-clear"
                        className="flex h-8 items-center gap-1.5 rounded-md border px-2 text-sm text-destructive hover:border-destructive disabled:pointer-events-none disabled:opacity-40">
                        <Trash2 className="h-4 w-4" /><span className="hidden md:inline">{t('Clear all')}</span>
                    </button>
                )}
            </div>
        </div>
    );
}
