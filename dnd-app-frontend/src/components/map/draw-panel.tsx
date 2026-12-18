'use client';

import { Circle, Minus, Trash2, Triangle, Undo2 } from 'lucide-react';
import { MAP_SHAPE_BREADTH_MAX, MAP_SHAPE_BREADTH_MIN, MAP_STROKE_COLORS, MAP_STROKE_WIDTH_MAX, MAP_STROKE_WIDTH_MIN, type MapScale } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';
import type { MapTool, PenSettings } from './drawing';
import { ConeIcon } from './tool-rail';

// Regler 0–100: gleichmäßige Faktoren statt gleicher Abstände, damit sich auch dünne Striche fein einstellen lassen
const RANGE = MAP_STROKE_WIDTH_MAX / MAP_STROKE_WIDTH_MIN;
const sliderToWidth = (value: number) => Math.round(MAP_STROKE_WIDTH_MIN * RANGE ** (value / 100) * 100_000) / 100_000;
const widthToSlider = (width: number) => Math.round(Math.log(width / MAP_STROKE_WIDTH_MIN) / Math.log(RANGE) * 100);

/**
 * Fächer „Malen“, „Flächen“ und „Radierer“ der Werkzeugleiste. Flächen (Kegel, Kreis, Dreieck, Linie – gefüllt und gestrichelt, z. B. für
 * Wirkungsbereiche; beim Ziehen stehen Länge und Breite daneben), dazu Farbe und Stärke, bei der Linie ihre Breite.
 * „Rückgängig“ entfernt den letzten eigenen Strich dieser Sitzung, „Alles löschen“ (nur DM) alle Zeichnungen der Karte.
 */
export function DrawPanel({ mode, tool, onTool, pen, onPen, canUndo, onUndo, isDm, hasStrokes, onClear, scale = null }: {
    mode: 'pen' | 'shapes' | 'eraser';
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
    const { t, language } = useI18n();
    const shapes: { key: MapTool; label: string; icon: React.ReactNode }[] = [
        { key: 'shapeCone', label: t('Cone'), icon: <ConeIcon className="h-5 w-5" /> },
        { key: 'shapeCircle', label: t('Circle'), icon: <Circle className="h-5 w-5" /> },
        { key: 'shapeTriangle', label: t('Triangle'), icon: <Triangle className="h-5 w-5 rotate-90" /> },
        { key: 'shapeLine', label: t('Line'), icon: <Minus className="h-5 w-5 -rotate-45" /> },
    ];
    // Breite der Linie: mit Maßstab in Einheiten der Karte, sonst in Prozent der Kartenbreite
    const unitBreadth = scale ? Math.round(pen.breadth * scale.widthUnits * 10) / 10 : null;
    const setBreadth = (value: number) => onPen({ ...pen, breadth: Math.min(MAP_SHAPE_BREADTH_MAX, Math.max(MAP_SHAPE_BREADTH_MIN, value)) });

    return (
        <div className="flex flex-col gap-3" data-testid="map-draw-toolbar">
            {mode === 'shapes' && (
                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={t('Areas')}>
                    {shapes.map(item => (
                        <button key={item.key} type="button" className="tr-btn" aria-pressed={tool === item.key} onClick={() => onTool(item.key)} data-testid={`map-tool-${item.key}`}>{item.icon}{item.label}</button>
                    ))}
                </div>
            )}
            {mode === 'shapes' && tool === 'shapeLine' && (
                <label className="flex items-center gap-2 font-semibold">
                    {t('Width of the line')}
                    {scale && unitBreadth !== null
                        ? <><input type="number" min={0.1} step={0.5} value={unitBreadth} onChange={e => { const v = Number(e.target.value); if (v > 0) setBreadth(v / scale.widthUnits); }}
                            className="h-9 w-16 rounded-md border bg-background px-1.5" data-testid="map-shape-breadth" />{scale.unit}</>
                        : <input type="range" min={1} max={100} value={Math.round(pen.breadth * 1000)} onChange={e => setBreadth(Number(e.target.value) / 1000)}
                            className="min-w-0 flex-1 accent-primary" data-testid="map-shape-breadth" />}
                </label>
            )}
            {mode === 'eraser' && <p className="tr-soft">{t('Click or drag over drawings. Whole strokes and areas are removed, locked ones stay.')}</p>}

            {mode !== 'eraser' && (
                <>
                    <label className="flex items-center gap-2 font-semibold">
                        {t('Line width')}
                        <input type="range" min={0} max={100} value={widthToSlider(pen.width)} onChange={e => onPen({ ...pen, width: sliderToWidth(Number(e.target.value)) })}
                            className="min-w-0 flex-1 accent-primary" data-testid="map-pen-width" />
                        {scale && <span className="w-14 shrink-0 text-right text-[13px] tabular-nums">{(pen.width * scale.widthUnits).toLocaleString(language, { maximumFractionDigits: pen.width * scale.widthUnits < 1 ? 2 : 1 })} {scale.unit}</span>}
                    </label>
                    {/* Muster in Farbe und Stärke des Stifts */}
                    <div aria-hidden className="flex h-8 items-center px-1">
                        <div className="w-full rounded-full" style={{ height: Math.max(1.5, pen.width / MAP_STROKE_WIDTH_MAX * 30), background: pen.color }} />
                    </div>
                    <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label={t('Color')}>
                        {MAP_STROKE_COLORS.map(color => (
                            <button key={color} type="button" role="radio" aria-checked={pen.color === color} aria-label={color} title={color}
                                onClick={() => onPen({ ...pen, color })} data-testid={`map-pen-color-${color.slice(1)}`}
                                className={cn('h-8 w-8 rounded-full border-2', pen.color === color ? 'border-white ring-[3px] ring-primary' : 'border-black/25')}
                                style={{ background: color }} />
                        ))}
                    </div>
                </>
            )}

            <div className="flex gap-1.5">
                <button type="button" className="tr-btn flex-1" onClick={onUndo} disabled={!canUndo} title={t('Undo my last line')} data-testid="map-draw-undo"><Undo2 className="h-4 w-4" />{t('Undo')}</button>
                {isDm && <button type="button" className="tr-btn is-red flex-1" onClick={onClear} disabled={!hasStrokes} title={t('Clear all drawings')} data-testid="map-draw-clear"><Trash2 className="h-4 w-4" />{t('Clear all')}</button>}
            </div>
        </div>
    );
}
