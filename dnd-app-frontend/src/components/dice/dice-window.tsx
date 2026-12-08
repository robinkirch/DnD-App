'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';

const STORAGE_KEY = 'tavern-dice-window';
const MIN_WIDTH = 220;
const DEFAULT_WIDTH = 380;
const EDGE = 8;
/** Höhe ohne Filz: Leiste, Rechenweg, Rahmen; Filz 16:9 wie der Würfelbereich (`ARENA_ASPECT`). */
const CHROME_HEIGHT = 48 + 32 + 8;
const SIDE = 28;
const heightOf = (width: number) => CHROME_HEIGHT + (width - SIDE) * 9 / 16;

/** Breite und Abstand zur rechten unteren Ecke, damit das Fenster dort bleibt, wenn der Browser größer wird. */
interface Box { width: number; right: number; bottom: number }

function fit(box: Box): Box {
    const w = window.innerWidth - 2 * EDGE;
    const h = window.innerHeight - 2 * EDGE;
    const width = Math.max(MIN_WIDTH, Math.min(box.width, w, (h - CHROME_HEIGHT) * 16 / 9 + SIDE));
    const limit = (value: number, room: number) => Math.max(EDGE, Math.min(value, EDGE + Math.max(0, room)));
    return { width, right: limit(box.right, w - width), bottom: limit(box.bottom, h - heightOf(width)) };
}

const CORNERS = {
    nw: '-left-2 -top-2 cursor-nwse-resize after:rounded-tl-2xl after:border-l-4 after:border-t-4',
    sw: '-bottom-2 -left-2 cursor-nesw-resize after:rounded-bl-2xl after:border-b-4 after:border-l-4',
    se: '-bottom-2 -right-2 cursor-nwse-resize after:rounded-br-2xl after:border-b-4 after:border-r-4',
} as const;

/**
 * Rahmen der 3D-Würfel: als Fenster (Leiste verschiebt, drei Ecken ändern die Größe, beides in diesem Browser gemerkt)
 * oder über den ganzen Bildschirm (`windowed` aus). Der Würfelbereich (`children`) bleibt dabei dasselbe Element,
 * sonst verlöre das Würfel-Paket sein Canvas.
 */
export function DiceWindow({ windowed, open, onClose, bar, footer, children }: {
    windowed: boolean;
    open: boolean;
    onClose: () => void;
    bar: ReactNode;
    footer: ReactNode;
    children: ReactNode;
}) {
    const { t } = useI18n();
    const [box, setBox] = useState<Box>({ width: DEFAULT_WIDTH, right: 16, bottom: 16 });
    const latest = useRef(box);
    const update = useCallback((next: Box) => { latest.current = fit(next); setBox(latest.current); }, []);
    const save = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(latest.current)); } catch { /* egal */ } };

    useEffect(() => {
        let wanted: Box = { width: window.innerWidth < 640 ? 260 : DEFAULT_WIDTH, right: 16, bottom: 16 };
        try {
            const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
            if (stored && [stored.width, stored.right, stored.bottom].every(Number.isFinite)) wanted = stored;
        } catch { /* Standard */ }
        update(wanted);
        const onResize = () => update(latest.current);
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [update]);

    const drag = (event: ReactPointerEvent<HTMLElement>, apply: (start: Box, dx: number, dy: number) => void) => {
        if (event.button !== 0) return;
        event.preventDefault();
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const start = latest.current;
        const from = { x: event.clientX, y: event.clientY };
        const move = (e: PointerEvent) => apply(start, e.clientX - from.x, e.clientY - from.y);
        const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            save();
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    /** Größe ändern, die gegenüberliegende Ecke bleibt stehen. */
    const resize = (corner: keyof typeof CORNERS, start: Box, width: number) => {
        const right = corner === 'se' ? start.right + start.width : window.innerWidth - start.right;
        const top = window.innerHeight - start.bottom - heightOf(start.width);
        const roomX = right - EDGE;
        const roomY = corner === 'nw' ? window.innerHeight - start.bottom - EDGE : window.innerHeight - top - EDGE;
        const next = Math.max(MIN_WIDTH, Math.min(width, roomX, (roomY - CHROME_HEIGHT) * 16 / 9 + SIDE));
        update({
            width: next,
            right: corner === 'se' ? start.right + start.width - next : start.right,
            bottom: corner === 'nw' ? start.bottom : start.bottom + heightOf(start.width) - heightOf(next),
        });
    };
    const onCorner = (event: ReactPointerEvent<HTMLElement>, corner: keyof typeof CORNERS) => drag(event, (start, dx, dy) => {
        const x = corner === 'se' ? dx : -dx;
        const y = (corner === 'nw' ? -dy : dy) * 16 / 9;
        resize(corner, start, start.width + (Math.abs(x) > Math.abs(y) ? x : y));
    });
    const onCornerKey = (event: KeyboardEvent, corner: keyof typeof CORNERS) => {
        const step = { ArrowUp: 24, ArrowRight: 24, ArrowDown: -24, ArrowLeft: -24 }[event.key];
        if (!step) return;
        event.preventDefault();
        resize(corner, latest.current, latest.current.width + step);
        save();
    };

    return (
        <section
            aria-label={windowed ? t('Dice window') : undefined}
            className={cn('absolute', !windowed ? 'inset-0' : cn(
                'rounded-2xl border-4 border-[#55301b] bg-[#8d5a34] px-2.5 text-[#fff3dc] shadow-2xl transition-opacity duration-200 dark:border-[#2a1528] dark:bg-[#5d3a42]',
                // Geschlossen nur unsichtbar: das Canvas braucht weiter eine Größe
                open ? 'pointer-events-auto' : 'invisible opacity-0',
            ))}
            style={windowed ? { width: box.width, height: heightOf(box.width), right: box.right, bottom: box.bottom } : undefined}
            data-testid="dice-window" data-view={windowed ? 'window' : 'screen'} data-open={windowed && open}
        >
            {windowed && (
                <div className="flex h-12 cursor-move touch-none select-none items-center gap-2 pl-1.5" data-testid="dice-window-bar"
                    onPointerDown={e => { if (!(e.target as HTMLElement).closest('button')) drag(e, (start, dx, dy) => update({ ...start, right: start.right - dx, bottom: start.bottom - dy })); }}>
                    <div className="min-w-0 flex-1">{bar}</div>
                    <button type="button" onClick={onClose} aria-label={t('Close')} title={t('Close')} data-testid="dice-window-close"
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-white/15"><X className="h-5 w-5" /></button>
                </div>
            )}
            <div key="felt" className={windowed ? 'relative aspect-video overflow-hidden rounded-lg bg-[#27695e] shadow-[0_0_0_3px_#d9a441] dark:shadow-[0_0_0_3px_#c08a45]' : 'absolute inset-0'}>{children}</div>
            {windowed && <div className="h-8 truncate px-1.5 pt-1.5 text-sm leading-6">{footer}</div>}
            {windowed && (Object.keys(CORNERS) as (keyof typeof CORNERS)[]).map(corner => (
                <button key={corner} type="button" aria-label={t('Resize the dice window')} title={t('Resize the dice window')} data-testid={`dice-window-${corner}`}
                    onPointerDown={e => onCorner(e, corner)} onKeyDown={e => onCornerKey(e, corner)}
                    className={cn('absolute h-8 w-8 touch-none after:absolute after:inset-1 after:border-[#ffcb78]', CORNERS[corner])} />
            ))}
        </section>
    );
}
