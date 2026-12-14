'use client';

import { BoxSelect, Circle, Eraser, Hand, Minus, Pencil, Ruler, Trash2, Triangle, Undo2 } from 'lucide-react';
import { MAP_SHAPE_BREADTH_MAX, MAP_SHAPE_BREADTH_MIN, MAP_STROKE_COLORS, MAP_STROKE_WIDTH_KEYS, type MapScale, type MapStrokeWidth } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import { shapeOfTool, type MapTool, type PenSettings } from './drawing';

const WIDTH_LABELS = { thin: 'Thin', medium: 'Medium', thick: 'Thick' } as const satisfies Record<MapStrokeWidth, string>;
const WIDTH_DOTS: Record<MapStrokeWidth, number> = { thin: 4, medium: 7, thick: 11 };

/** Kegel als Kreisausschnitt (kein passendes Lucide-Symbol). */
function ConeIcon() {
    return <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" aria-hidden><path d="M4 12 19 5a10 10 0 0 1 0 14Z" /></svg>;
}

/**
 * Werkzeuge über der Karte: Bewegen (Standard), Stift, Radierer und Flächen (Kegel, Kreis, Dreieck, Linie – gefüllt und gestrichelt,
 * z. B. für Wirkungsbereiche; beim Ziehen stehen Länge und Breite daneben); bei Stift und Flächen Farbe und Stärke, bei der Linie ihre Breite.
 * Maßband: Strecke ziehen, Länge (mit Maßstab) und Felder (mit Raster) stehen daneben; nur für einen selbst.
 * „Rückgängig“ entfernt den letzten eigenen Strich dieser Sitzung, „Alles löschen“ (nur DM) alle Zeichnungen der Karte.
 */
export function DrawToolbar({ tool, onTool, pen, onPen, canUndo, onUndo, isDm, hasStrokes, onClear, scale = null }: {
    tool: MapTool;
    onTool: (tool: MapTool) => void;
    pen: PenSettings;
    onPen: (pen: PenSettings) => void;
    canUndo: boolean;
    onUndo: () => void;
    isDm: boolean;
    hasStrokes: boolean;
    onClear: () => void;
    /** Maßstab der Karte: Breite der Linie in Einheiten statt in Prozent. */
    scale?: MapScale | null;
}) {
    const { t } = useI18n();
    const tools: { key: MapTool; label: string; hint?: string; icon: React.ReactNode }[] = [
        { key: 'move', label: t('Move map'), icon: <Hand className="h-4 w-4" /> },
        { key: 'select', label: t('Select'), hint: t('Select several: click markers or drag a frame (also Shift + click / Shift + drag)'), icon: <BoxSelect className="h-4 w-4" /> },
        { key: 'pen', label: t('Draw'), icon: <Pencil className="h-4 w-4" /> },
        { key: 'eraser', label: t('Eraser'), icon: <Eraser className="h-4 w-4" /> },
        { key: 'measure', label: t('Measuring tape'), hint: scale ? undefined : t('Measuring tape (the map has no scale yet: shows grid squares or nothing)'), icon: <Ruler className="h-4 w-4" /> },
    ];
    const shapes: { key: MapTool; label: string; icon: React.ReactNode }[] = [
        { key: 'shapeCone', label: t('Cone'), icon: <ConeIcon /> },
        { key: 'shapeCircle', label: t('Circle'), icon: <Circle className="h-4 w-4" /> },
        { key: 'shapeTriangle', label: t('Triangle'), icon: <Triangle className="h-4 w-4 rotate-90" /> },
        { key: 'shapeLine', label: t('Line'), icon: <Minus className="h-4 w-4 -rotate-45" /> },
    ];
    const shape = shapeOfTool(tool);
    // Kurzer Name auf dem Knopf, ausführliche Erklärung nur beim Überfahren (`hint`)
    const toolButton = (item: { key: MapTool; label: string; hint?: string; icon: React.ReactNode }, labelled: boolean) => (
        <button key={item.key} type="button" onClick={() => onTool(item.key)} aria-pressed={tool === item.key} title={item.hint ?? item.label} aria-label={item.hint ?? item.label}
            data-testid={`map-tool-${item.key}`}
            className={cn('flex h-8 items-center gap-1.5 rounded-md border px-2 text-sm', tool === item.key ? 'border-primary bg-primary text-primary-foreground' : 'hover:border-primary')}>
            {item.icon}{labelled && <span className="hidden sm:inline">{item.label}</span>}
        </button>
    );
    // Breite der Linie: mit Maßstab in Einheiten der Karte, sonst in Prozent der Kartenbreite
    const unitBreadth = scale ? Math.round(pen.breadth * scale.widthUnits * 10) / 10 : null;
    const setBreadth = (value: number) => onPen({ ...pen, breadth: Math.min(MAP_SHAPE_BREADTH_MAX, Math.max(MAP_SHAPE_BREADTH_MIN, value)) });

    return (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-2 py-1.5" role="toolbar" aria-label={t('Drawing tools')} data-testid="map-draw-toolbar" data-tour="map-draw">
            <div className="flex gap-1">
                {tools.map(item => toolButton(item, true))}
            </div>
            <div className="flex gap-1" role="group" aria-label={t('Areas')} data-tour="map-shapes">
                {shapes.map(item => toolButton(item, false))}
            </div>

            {shape === 'line' && (
                <label className="flex items-center gap-1.5 text-sm" title={t('Width of the line')}>
                    {t('Width')}
                    {scale && unitBreadth !== null
                        ? <><input type="number" min={0.1} step={0.5} value={unitBreadth} onChange={e => { const v = Number(e.target.value); if (v > 0) setBreadth(v / scale.widthUnits); }}
                            className="h-8 w-16 rounded-md border bg-background px-1.5" data-testid="map-shape-breadth" />{scale.unit}</>
                        : <input type="range" min={1} max={100} value={Math.round(pen.breadth * 1000)} onChange={e => setBreadth(Number(e.target.value) / 1000)}
                            className="w-24 accent-primary" data-testid="map-shape-breadth" />}
                </label>
            )}

            {(tool === 'pen' || shape) && (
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
