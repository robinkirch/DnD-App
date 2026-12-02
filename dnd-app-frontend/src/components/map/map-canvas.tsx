'use client';

import { useCallback, useEffect, useImperativeHandle, useRef, useState, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import type { MapMarker } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { handleImageError } from '@/lib/image-expiry';
import { cn } from '@/lib/utils';
import { StampIcon } from './stamps';

/** Von außen (Stempelleiste): Position unter dem Zeiger bzw. in der Mitte der sichtbaren Karte (0–1). */
export interface MapCanvasHandle {
    pointAt: (clientX: number, clientY: number) => { x: number; y: number } | null;
    center: () => { x: number; y: number };
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const clamp01 = (v: number) => Math.min(0.995, Math.max(0.005, v));

/**
 * Karte mit Markierungen: Mausrad/Pinch/Knöpfe zoomen (um den Zeiger), Ziehen auf freier Fläche verschiebt,
 * Ziehen einer Markierung bewegt sie (nur `editable`), Klick wählt sie aus. Positionen sind relativ (0–1);
 * Markierungen bleiben beim Zoomen gleich groß.
 */
export function MapCanvas({ imageUrl, markers, selectedId, onSelect, onMove, ref }: {
    imageUrl: string | null;
    markers: MapMarker[];
    selectedId: string | null;
    onSelect: (markerId: string | null) => void;
    onMove: (markerId: string, x: number, y: number) => void;
    ref?: Ref<MapCanvasHandle>;
}) {
    const { t } = useI18n();
    const viewport = useRef<HTMLDivElement>(null);
    const [aspect, setAspect] = useState(10 / 7);
    const [size, setSize] = useState({ w: 0, h: 0 });
    const [view, setView] = useState({ x: 0, y: 0, z: 1 });
    const [dragPos, setDragPos] = useState<{ id: string; x: number; y: number } | null>(null);
    const pointers = useRef(new Map<number, { x: number; y: number }>());

    // Kartengröße bei Zoom 1: ganz sichtbar (contain)
    const world = (() => {
        if (!size.w || !size.h) return { w: 0, h: 0 };
        return size.w / size.h > aspect ? { w: size.h * aspect, h: size.h } : { w: size.w, h: size.w / aspect };
    })();

    const clampView = useCallback((v: { x: number; y: number; z: number }) => {
        const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.z));
        const fit = (pos: number, worldSize: number, viewSize: number) => {
            const s = worldSize * z;
            return s <= viewSize ? (viewSize - s) / 2 : Math.min(0, Math.max(viewSize - s, pos));
        };
        return { z, x: fit(v.x, world.w, size.w), y: fit(v.y, world.h, size.h) };
    }, [world.w, world.h, size.w, size.h]);

    useEffect(() => {
        const el = viewport.current;
        if (!el) return;
        const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    // Größe/Seitenverhältnis geändert → Ansicht neu einpassen
    useEffect(() => { setView(v => clampView(v)); }, [clampView]);
    // Neue Karte → ganz zeigen
    useEffect(() => { setView(clampView({ x: 0, y: 0, z: 1 })); }, [imageUrl]); // eslint-disable-line react-hooks/exhaustive-deps

    const toMap = useCallback((clientX: number, clientY: number) => {
        const rect = viewport.current!.getBoundingClientRect();
        return { x: (clientX - rect.left - view.x) / (world.w * view.z), y: (clientY - rect.top - view.y) / (world.h * view.z) };
    }, [view, world.w, world.h]);

    useImperativeHandle(ref, () => ({
        pointAt: (clientX, clientY) => {
            const rect = viewport.current?.getBoundingClientRect();
            if (!rect || clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
            const p = toMap(clientX, clientY);
            if (p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return null;
            return { x: clamp01(p.x), y: clamp01(p.y) };
        },
        center: () => {
            const rect = viewport.current!.getBoundingClientRect();
            const p = toMap(rect.left + rect.width / 2, rect.top + rect.height / 2);
            return { x: clamp01(p.x), y: clamp01(p.y) };
        },
    }), [toMap]);

    const zoomAt = useCallback((factor: number, px?: number, py?: number) => {
        setView(v => {
            const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.z * factor));
            const cx = px ?? size.w / 2;
            const cy = py ?? size.h / 2;
            return clampView({ z, x: cx - (cx - v.x) * (z / v.z), y: cy - (cy - v.y) * (z / v.z) });
        });
    }, [clampView, size.w, size.h]);

    // Mausrad: nicht passiv, sonst scrollt die Seite mit
    useEffect(() => {
        const el = viewport.current;
        if (!el) return;
        const onWheel = (event: WheelEvent) => {
            event.preventDefault();
            const rect = el.getBoundingClientRect();
            zoomAt(Math.exp(-event.deltaY * 0.0015), event.clientX - rect.left, event.clientY - rect.top);
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [zoomAt]);

    // Freie Fläche: verschieben (1 Finger/Maus) oder zoomen (2 Finger); Klick ohne Bewegung hebt die Auswahl auf
    const onBackgroundDown = (event: ReactPointerEvent<HTMLDivElement>) => {
        if ((event.target as HTMLElement).closest('[data-map-control],[data-marker]')) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
        const start = { x: event.clientX, y: event.clientY, view };
        let moved = false;
        let pinch: { dist: number; z: number } | null = null;
        const el = event.currentTarget;
        const move = (e: PointerEvent) => {
            if (!pointers.current.has(e.pointerId)) return;
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            const pts = [...pointers.current.values()];
            if (pts.length >= 2) {
                const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
                if (!pinch) pinch = { dist, z: view.z };
                const rect = el.getBoundingClientRect();
                const mid = { x: (pts[0].x + pts[1].x) / 2 - rect.left, y: (pts[0].y + pts[1].y) / 2 - rect.top };
                setView(v => { const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, pinch!.z * dist / pinch!.dist)); return clampView({ z, x: mid.x - (mid.x - v.x) * (z / v.z), y: mid.y - (mid.y - v.y) * (z / v.z) }); });
                moved = true;
                return;
            }
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) moved = true;
            if (moved && !pinch) setView(clampView({ ...start.view, x: start.view.x + e.clientX - start.x, y: start.view.y + e.clientY - start.y }));
        };
        const up = (e: PointerEvent) => {
            pointers.current.delete(e.pointerId);
            if (pointers.current.size > 0) return;
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            if (!moved) onSelect(null);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    // Markierung: Klick wählt aus, Ziehen verschiebt (nur wer darf)
    const onMarkerDown = (event: ReactPointerEvent<HTMLButtonElement>, marker: MapMarker) => {
        event.stopPropagation();
        onSelect(marker.id);
        if (!marker.editable) return;
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const start = { x: event.clientX, y: event.clientY };
        let moved = false;
        let last = { x: marker.x, y: marker.y };
        const move = (e: PointerEvent) => {
            if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 4) moved = true;
            if (!moved) return;
            const p = toMap(e.clientX, e.clientY);
            last = { x: clamp01(p.x), y: clamp01(p.y) };
            setDragPos({ id: marker.id, ...last });
        };
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            if (moved) onMove(marker.id, last.x, last.y);
            setDragPos(null);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    return (
        <div
            ref={viewport}
            className="relative h-[clamp(340px,68vh,820px)] w-full overflow-hidden rounded-lg border bg-[#2b2219] touch-none select-none cursor-grab active:cursor-grabbing"
            onPointerDown={onBackgroundDown}
            data-testid="map-canvas"
        >
            <div className="absolute left-0 top-0 origin-top-left" style={{ width: world.w, height: world.h, transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})` }}>
                {imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                        src={imageUrl}
                        alt=""
                        draggable={false}
                        className="absolute inset-0 h-full w-full pointer-events-none"
                        onLoad={e => { const img = e.currentTarget; if (img.naturalWidth && img.naturalHeight) setAspect(img.naturalWidth / img.naturalHeight); }}
                        onError={handleImageError}
                    />
                )}
                {markers.map(marker => {
                    const pos = dragPos?.id === marker.id ? dragPos : marker;
                    return (
                        <div key={marker.id} className="absolute h-0 w-0 origin-top-left" style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%`, transform: `scale(${1 / view.z})`, zIndex: marker.id === selectedId || dragPos?.id === marker.id ? 5 : 2 }}>
                            <button
                                type="button"
                                data-marker
                                data-testid="map-marker"
                                data-marker-type={marker.type}
                                data-marker-label={marker.label ?? ''}
                                data-visibility={marker.visibility}
                                aria-label={marker.label || t(`stamp_${marker.type}` as 'stamp_flag')}
                                onPointerDown={e => onMarkerDown(e, marker)}
                                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') onSelect(marker.id); }}
                                className={cn(
                                    'absolute bottom-0 left-0 -translate-x-1/2 rounded-full p-0.5 drop-shadow-[1px_2px_1px_rgba(0,0,0,.45)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                                    marker.editable ? 'cursor-grab' : 'cursor-pointer',
                                    marker.id === selectedId && 'ring-2 ring-primary ring-offset-1 ring-offset-transparent',
                                    marker.visibility === 'dm' && 'opacity-80',
                                )}
                            >
                                <StampIcon stamp={marker.type} color={marker.color} size={36} />
                            </button>
                            {marker.label && (
                                <span className={cn(
                                    'pointer-events-none absolute left-0 top-1 -translate-x-1/2 whitespace-nowrap rounded px-1.5 text-[13px] font-semibold italic leading-5 shadow-sm',
                                    marker.visibility === 'dm' ? 'bg-[#3a0b14]/90 text-[#f3d9a8]' : 'bg-[#f4e8cb]/90 text-[#2b1d12]',
                                )}>{marker.label}</span>
                            )}
                        </div>
                    );
                })}
            </div>

            <div className="absolute right-2 top-2 z-10 flex flex-col gap-1" data-map-control>
                <ZoomButton label={t('Zoom in')} onClick={() => zoomAt(1.4)}><Plus className="h-4 w-4" /></ZoomButton>
                <ZoomButton label={t('Zoom out')} onClick={() => zoomAt(1 / 1.4)}><Minus className="h-4 w-4" /></ZoomButton>
                <ZoomButton label={t('Show whole map')} onClick={() => setView(clampView({ x: 0, y: 0, z: 1 }))}><RotateCcw className="h-4 w-4" /></ZoomButton>
            </div>
        </div>
    );
}

function ZoomButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
    return (
        <button type="button" aria-label={label} title={label} onClick={onClick}
            className="flex h-9 w-9 items-center justify-center rounded-md border border-[#6b4426] bg-[#f4e8cb] text-[#2b1d12] shadow hover:bg-white">
            {children}
        </button>
    );
}
