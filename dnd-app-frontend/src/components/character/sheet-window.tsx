'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import Link from 'next/link';
import { ScrollText, X } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { thumbnailUrl } from '@/lib/image-url';
import { handleImageError } from '@/lib/image-expiry';
import { cn } from '@/lib/utils';
import type { PreviewValue } from './table-sheet';

const STORAGE_KEY = 'tavern-sheet-window';
const MIN = { w: 240, h: 260 };
const EDGE = 8;

/** Lage von oben links, Größe frei (schmal und hoch als Standard). */
interface Box { x: number; y: number; w: number; h: number }

function fit(box: Box): Box {
    const maxW = window.innerWidth - 2 * EDGE;
    const maxH = window.innerHeight - 2 * EDGE;
    const w = Math.max(Math.min(MIN.w, maxW), Math.min(box.w, maxW));
    const h = Math.max(Math.min(MIN.h, maxH), Math.min(box.h, maxH));
    const limit = (value: number, room: number) => Math.max(EDGE, Math.min(value, EDGE + Math.max(0, room)));
    return { w, h, x: limit(box.x, maxW - w), y: limit(box.y, maxH - h) };
}

const CORNERS = {
    nw: '-left-2 -top-2 cursor-nwse-resize after:rounded-tl-2xl after:border-l-4 after:border-t-4',
    ne: '-right-2 -top-2 cursor-nesw-resize after:rounded-tr-2xl after:border-r-4 after:border-t-4',
    sw: '-bottom-2 -left-2 cursor-nesw-resize after:rounded-bl-2xl after:border-b-4 after:border-l-4',
    se: '-bottom-2 -right-2 cursor-nwse-resize after:rounded-br-2xl after:border-b-4 after:border-r-4',
} as const;
type Corner = keyof typeof CORNERS;

/** Größe ändern: die gegenüberliegende Ecke bleibt stehen. */
function resized(start: Box, corner: Corner, dx: number, dy: number): Box {
    const left = corner === 'nw' || corner === 'sw';
    const top = corner === 'nw' || corner === 'ne';
    const w = Math.max(MIN.w, start.w + (left ? -dx : dx));
    const h = Math.max(MIN.h, start.h + (top ? -dy : dy));
    return { w, h, x: left ? start.x + start.w - w : start.x, y: top ? start.y + start.h - h : start.y };
}

/**
 * Charakterbogen am Kartentisch: schmales Fenster wie das Würfelfenster (Leiste verschiebt, Ecken ändern die Größe,
 * beides in diesem Browser gemerkt). Inhalt vorerst ein Platzhalter, bis das Design steht.
 */
export function SheetWindow({ open, onClose, name, image, campaignId, isDm, values = [] }: {
    open: boolean;
    onClose: () => void;
    name: string;
    image?: string | null;
    campaignId: string;
    isDm: boolean;
    /** Werte der Miniatur (Stufe, Trefferpunkte …). */
    values?: PreviewValue[];
}) {
    const { t } = useI18n();
    const [box, setBox] = useState<Box>({ x: 16, y: 80, w: 320, h: 520 });
    const latest = useRef(box);
    const update = useCallback((next: Box) => { latest.current = fit(next); setBox(latest.current); }, []);
    const save = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(latest.current)); } catch { /* egal */ } };

    useEffect(() => {
        let wanted: Box = { x: 16, y: 80, w: window.innerWidth < 640 ? 280 : 320, h: Math.min(560, window.innerHeight - 120) };
        try {
            const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
            if (stored && [stored.x, stored.y, stored.w, stored.h].every(Number.isFinite)) wanted = stored;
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
    const onCornerKey = (event: KeyboardEvent, corner: Corner) => {
        const step = ({ ArrowUp: [0, -24], ArrowDown: [0, 24], ArrowLeft: [-24, 0], ArrowRight: [24, 0] } as Record<string, [number, number]>)[event.key];
        if (!step) return;
        event.preventDefault();
        update(resized(latest.current, corner, step[0], step[1]));
        save();
    };

    if (!open) return null;
    return (
        <section aria-label={t('Character sheet')} data-testid="sheet-window"
            className="fixed z-40 flex flex-col rounded-2xl border-4 border-[#55301b] bg-[#8d5a34] px-2.5 pb-2.5 text-[#fff3dc] shadow-2xl dark:border-[#2a1528] dark:bg-[#5d3a42]"
            style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
            <div className="flex h-12 shrink-0 cursor-move touch-none select-none items-center gap-2 pl-1.5" data-testid="sheet-window-bar"
                onPointerDown={e => { if (!(e.target as HTMLElement).closest('button,a')) drag(e, (start, dx, dy) => update({ ...start, x: start.x + dx, y: start.y + dy })); }}>
                <ScrollText className="h-5 w-5 shrink-0" />
                <span className="min-w-0 flex-1 truncate font-semibold">{isDm ? t('Character sheets') : name}</span>
                <button type="button" onClick={onClose} aria-label={t('Close')} title={t('Close')} data-testid="sheet-window-close"
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg hover:bg-white/15"><X className="h-5 w-5" /></button>
            </div>
            {/* Platzhalter, bis das Design des Bogens am Tisch steht */}
            <div className="flex min-h-0 flex-1 flex-col items-center gap-3 overflow-y-auto rounded-lg bg-[#f6e3bd] p-4 text-center text-[#3b2414] shadow-[0_0_0_3px_#d9a441] dark:shadow-[0_0_0_3px_#c08a45]" data-testid="sheet-window-placeholder">
                {!isDm && (image
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={thumbnailUrl(image)} alt="" className="h-20 w-20 rounded-full border-2 border-[#8d5a34] object-cover" onError={handleImageError} />
                    : <span className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-[#8d5a34] text-3xl font-bold">{name.slice(0, 1).toUpperCase()}</span>)}
                {!isDm && <p className="text-lg font-bold">{name}</p>}
                {values.length > 0 && (
                    <dl className="w-full space-y-1 text-sm" data-testid="sheet-window-values">
                        {values.map(v => <div key={v.label} className="flex justify-between gap-2 border-b border-[#3b2414]/15 pb-1"><dt>{v.label}</dt><dd className="font-bold tabular-nums">{v.value}</dd></div>)}
                    </dl>
                )}
                <div className="w-full space-y-2" aria-hidden>
                    {[90, 70, 80].map((w, i) => <div key={i} className="mx-auto h-2.5 rounded-full bg-[#3b2414]/15" style={{ width: `${w}%` }} />)}
                </div>
                <p className="text-sm">{t('The character sheet for the map table is coming soon.')}</p>
                <Link href={`/campaigns/${encodeURIComponent(campaignId)}?tab=character`} target={`tavern-campaign-${campaignId}`} className="text-sm font-semibold underline underline-offset-2" data-testid="sheet-window-open-campaign">
                    {t('Open the sheet in the campaign')}
                </Link>
            </div>
            {(Object.keys(CORNERS) as Corner[]).map(corner => (
                <button key={corner} type="button" aria-label={t('Resize the window')} title={t('Resize the window')} data-testid={`sheet-window-${corner}`}
                    onPointerDown={e => drag(e, (start, dx, dy) => update(resized(start, corner, dx, dy)))} onKeyDown={e => onCornerKey(e, corner)}
                    className={cn('absolute h-8 w-8 touch-none after:absolute after:inset-1 after:border-[#ffcb78]', CORNERS[corner])} />
            ))}
        </section>
    );
}
