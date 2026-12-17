'use client';

import { useEffect, useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { Minus, Plus, X } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';

/** Lage von oben links und Größe in Pixeln. */
export interface Box { x: number; y: number; w: number; h: number }

const EDGE = 8;
/** Höhe der Leiste + Rand unten + Rahmen (Fenster mit automatischer Höhe). */
const CHROME = 32 + 6 + 4;
/** Zoomstufen des Inhalts; Standard für neue Fenster ist `DEFAULT_ZOOM`. */
export const ZOOM_STEPS = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25] as const;
export const DEFAULT_ZOOM = 0.8;
export const isZoom = (value: unknown): value is number => typeof value === 'number' && value >= ZOOM_STEPS[0] && value <= ZOOM_STEPS[ZOOM_STEPS.length - 1];
const stepZoom = (zoom: number, dir: 1 | -1) => {
    const i = ZOOM_STEPS.findIndex(s => s >= zoom - 0.001);
    const at = i < 0 ? ZOOM_STEPS.length - 1 : i;
    return ZOOM_STEPS[Math.max(0, Math.min(ZOOM_STEPS.length - 1, at + dir))];
};

/** Fenster ganz im Browserfenster halten, Mindestgröße beachten. */
export function fitBox(box: Box, min: { w: number; h: number }): Box {
    const maxW = window.innerWidth - 2 * EDGE;
    const maxH = window.innerHeight - 2 * EDGE;
    const w = Math.max(Math.min(min.w, maxW), Math.min(box.w, maxW));
    const h = Math.max(Math.min(min.h, maxH), Math.min(box.h, maxH));
    const limit = (value: number, room: number) => Math.max(EDGE, Math.min(value, EDGE + Math.max(0, room)));
    return { w, h, x: limit(box.x, maxW - w), y: limit(box.y, maxH - h) };
}

/** Gespeicherte Lage prüfen. */
export const isBox = (value: unknown): value is Box =>
    !!value && typeof value === 'object' && ['x', 'y', 'w', 'h'].every(k => Number.isFinite((value as Record<string, unknown>)[k]));

/** Knopf in der Leiste. */
export const BAR_BUTTON = 'flex h-6 w-6 shrink-0 items-center justify-center rounded-md hover:bg-white/15 disabled:opacity-40';

const CORNERS = {
    nw: '-left-1.5 -top-1.5 cursor-nwse-resize after:rounded-tl-xl after:border-l-2 after:border-t-2',
    ne: '-right-1.5 -top-1.5 cursor-nesw-resize after:rounded-tr-xl after:border-r-2 after:border-t-2',
    sw: '-bottom-1.5 -left-1.5 cursor-nesw-resize after:rounded-bl-xl after:border-b-2 after:border-l-2',
    se: '-bottom-1.5 -right-1.5 cursor-nwse-resize after:rounded-br-xl after:border-b-2 after:border-r-2',
} as const;
type Handle = keyof typeof CORNERS;

/** Größe ändern: die gegenüberliegende Ecke bleibt stehen. */
function resized(start: Box, handle: Handle, dx: number, dy: number, min: { w: number; h: number }): Box {
    const left = handle === 'nw' || handle === 'sw';
    const top = handle === 'nw' || handle === 'ne';
    const w = Math.max(min.w, start.w + (left ? -dx : dx));
    const h = Math.max(min.h, start.h + (top ? -dy : dy));
    return { w, h, x: left ? start.x + start.w - w : start.x, y: top ? start.y + start.h - h : start.y };
}

/**
 * Verschiebbares Fenster im Stil des Würfelfensters (Holzrahmen, Leiste verschiebt, Griffe ändern die Größe).
 * Die Lage hält der Aufrufer (`box`); `onBox(box, done)` meldet jede Änderung, `done` = Ziehen beendet (speichern).
 * `autoHeight`: Höhe folgt dem Inhalt (höchstens das Browserfenster). Alle Fenster lassen sich an den Ecken skalieren;
 * ändert das die Höhe, meldet `onManualHeight` das (der Aufrufer schaltet `autoHeight` dann aus, ist der Inhalt höher, wird gescrollt).
 * `onBarDoubleClick`: Doppelklick auf die Leiste (z. B. Höhe wieder dem Inhalt anpassen).
 * `zoom`/`onZoom`: Größe des Inhalts (CSS `zoom`), Knöpfe − / + in der Leiste oder Strg + Mausrad über dem Fenster.
 */
export function FloatingWindow({
    box, onBox, min, title, icon, actions, onClose, onFocus, autoHeight, maxAutoHeight = Infinity, onManualHeight, onBarDoubleClick, header, zoom = 1, onZoom, z = 40, label, testId, children, bodyClassName,
}: {
    box: Box;
    onBox: (box: Box, done: boolean) => void;
    min: { w: number; h: number };
    title: ReactNode;
    icon?: ReactNode;
    /** Knöpfe in der Leiste vor „Schließen“. */
    actions?: ReactNode;
    onClose: () => void;
    onFocus?: () => void;
    autoHeight?: boolean;
    /** Obergrenze der automatischen Höhe, darüber wird gescrollt. */
    maxAutoHeight?: number;
    onManualHeight?: () => void;
    onBarDoubleClick?: () => void;
    /** Fester Kopf über dem Inhalt (bleibt beim Scrollen oben, zoomt nicht mit). */
    header?: ReactNode;
    zoom?: number;
    onZoom?: (zoom: number) => void;
    z?: number;
    label: string;
    testId: string;
    children: ReactNode;
    bodyClassName?: string;
}) {
    const { t } = useI18n();
    const latest = useRef(box);
    latest.current = box;
    const report = useRef(onBox);
    report.current = onBox;
    const content = useRef<HTMLDivElement>(null);
    const frame = useRef<HTMLElement>(null);
    const zoomRef = useRef({ zoom, onZoom });
    zoomRef.current = { zoom, onZoom };

    // Strg + Mausrad zoomt den Inhalt (nicht die Seite); braucht einen nicht-passiven Listener
    useEffect(() => {
        const el = frame.current;
        if (!el) return;
        const onWheel = (e: WheelEvent) => {
            if (!e.ctrlKey || !zoomRef.current.onZoom) return;
            e.preventDefault();
            zoomRef.current.onZoom(stepZoom(zoomRef.current.zoom, e.deltaY < 0 ? 1 : -1));
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, []);

    // Browserfenster ändert sich → im Bild halten
    useEffect(() => {
        const onResize = () => report.current(fitBox(latest.current, min), true);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [min]);

    // Automatische Höhe: Inhalt messen
    useLayoutEffect(() => {
        if (!autoHeight || !content.current) return;
        const el = content.current;
        const measure = () => {
            const h = Math.min(maxAutoHeight, Math.ceil(el.scrollHeight) + CHROME);
            if (Math.abs(h - latest.current.h) > 1) report.current(fitBox({ ...latest.current, h }, min), false);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => observer.disconnect();
    }, [autoHeight, maxAutoHeight, min]);

    const drag = (event: ReactPointerEvent<HTMLElement>, apply: (start: Box, dx: number, dy: number) => Box) => {
        if (event.button !== 0) return;
        event.preventDefault();
        onFocus?.();
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const start = latest.current;
        const from = { x: event.clientX, y: event.clientY };
        const move = (e: PointerEvent) => onBox(fitBox(apply(start, e.clientX - from.x, e.clientY - from.y), min), false);
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            onBox(latest.current, true);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };
    const onHandleKey = (event: KeyboardEvent, handle: Handle) => {
        const step = ({ ArrowUp: [0, -24], ArrowDown: [0, 24], ArrowLeft: [-24, 0], ArrowRight: [24, 0] } as Record<string, [number, number]>)[event.key];
        if (!step) return;
        event.preventDefault();
        const next = fitBox(resized(latest.current, handle, step[0], step[1], min), min);
        if (next.h !== latest.current.h) onManualHeight?.();
        onBox(next, true);
    };

    const handles: Handle[] = ['nw', 'ne', 'sw', 'se'];
    const style: CSSProperties = { left: box.x, top: box.y, width: box.w, height: box.h, zIndex: z };
    return (
        <section ref={frame} aria-label={label} data-testid={testId} data-zoom={zoom} onPointerDownCapture={onFocus}
            className="fixed flex flex-col rounded-xl border-2 border-[#55301b] bg-[#8d5a34] px-1.5 pb-1.5 text-[#fff3dc] shadow-2xl dark:border-[#2a1528] dark:bg-[#5d3a42]"
            style={style}>
            <div className="flex h-8 shrink-0 cursor-move touch-none select-none items-center gap-0.5 pl-1 pr-3 text-sm [&_svg]:shrink-0" data-testid={`${testId}-bar`} onDoubleClick={e => { if (!(e.target as HTMLElement).closest('button,a,[role="combobox"]')) onBarDoubleClick?.(); }}
                onPointerDown={e => { if (!(e.target as HTMLElement).closest('button,a,[role="combobox"]')) drag(e, (start, dx, dy) => ({ ...start, x: start.x + dx, y: start.y + dy })); }}>
                {icon}
                <span className="min-w-0 flex-1 truncate font-semibold">{title}</span>
                {onZoom && <>
                    <button type="button" onClick={() => onZoom(stepZoom(zoom, -1))} disabled={zoom <= ZOOM_STEPS[0]} aria-label={t('Zoom out')} title={`${t('Zoom out')} (${Math.round(zoom * 100)} %)`}
                        className={BAR_BUTTON} data-testid={`${testId}-zoom-out`}><Minus className="h-3.5 w-3.5" /></button>
                    <button type="button" onClick={() => onZoom(stepZoom(zoom, 1))} disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]} aria-label={t('Zoom in')} title={`${t('Zoom in')} (${Math.round(zoom * 100)} %)`}
                        className={BAR_BUTTON} data-testid={`${testId}-zoom-in`}><Plus className="h-3.5 w-3.5" /></button>
                </>}
                {actions}
                <button type="button" onClick={onClose} aria-label={t('Close')} title={t('Close')} data-testid={`${testId}-close`}
                    className={BAR_BUTTON}><X className="h-4 w-4" /></button>
            </div>
            <div className={cn('cr-paper min-h-0 flex-1 overflow-y-auto rounded-md bg-[#f6e3bd] text-[#3b2414] shadow-[0_0_0_2px_#d9a441] dark:shadow-[0_0_0_2px_#c08a45]', bodyClassName)}>
                <div ref={content}>
                    {header && <div className="sticky top-0 z-10">{header}</div>}
                    <div style={{ zoom }}>{children}</div>
                </div>
            </div>
            {handles.map(handle => (
                <button key={handle} type="button" aria-label={t('Resize the window')} title={t('Resize the window')} data-testid={`${testId}-${handle}`}
                    onPointerDown={e => drag(e, (start, dx, dy) => {
                        const next = resized(start, handle, dx, dy, min);
                        if (dy !== 0 && next.h !== start.h) onManualHeight?.();
                        return next;
                    })} onKeyDown={e => onHandleKey(e, handle)}
                    className={cn('absolute h-6 w-6 touch-none after:absolute after:inset-1 after:border-[#ffcb78]', CORNERS[handle])} />
            ))}
        </section>
    );
}
