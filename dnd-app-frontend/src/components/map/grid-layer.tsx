'use client';

import { useId } from 'react';
import type { MapGrid, MapScale } from '@tavern/shared';
import { gridPx } from './editor/geometry';

/**
 * Raster über der Karte (Karteneditor und Kartenansicht für alle). Liegt in der skalierten Ebene der Karte;
 * die Linien bleiben dank `zoom` am Bildschirm gleich dünn.
 */
export function GridLayer({ scale, grid, width, height, zoom, zIndex = 1, force = false }: {
    scale: MapScale | null;
    grid: MapGrid | null;
    width: number;
    height: number;
    zoom: number;
    zIndex?: number;
    /** Auch zeigen, wenn `grid.show` aus ist (Editor). */
    force?: boolean;
}) {
    const id = useId().replace(/:/g, '');
    const cell = gridPx(scale, grid, width, height);
    if (!cell || !grid || (!grid.show && !force) || width <= 0) return null;
    // Bei sehr kleinen Feldern (weit herausgezoomt) nicht tausende Linien zeichnen
    if (cell.cw * zoom < 4) return null;
    return (
        <svg className="pointer-events-none absolute inset-0" width={width} height={height} viewBox={`0 0 ${width} ${height}`} style={{ zIndex }}
            data-testid="map-grid" data-cell={cell.cw.toFixed(2)} aria-hidden>
            <defs>
                <pattern id={`grid-${id}`} patternUnits="userSpaceOnUse" x={cell.ox} y={cell.oy} width={cell.cw} height={cell.ch}>
                    <path d={`M${cell.cw} 0H0V${cell.ch}`} fill="none" stroke={grid.color} strokeWidth={1 / zoom} />
                </pattern>
            </defs>
            <rect width={width} height={height} fill={`url(#grid-${id})`} opacity={grid.show ? grid.opacity : grid.opacity * 0.5} />
        </svg>
    );
}
