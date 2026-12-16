'use client';

import { useEffect, useRef, useState } from 'react';
import { DEFAULT_FOG_STYLE, FOG_DIRECTIONS, type FogStyle } from '@tavern/shared';
import type { MapInfo } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { getMapFog } from '@/lib/data-service';
import { createFogPainter } from './fog-clouds';

/** Nebel für Spieler: Form (Deckkraft = Nebel) und Aussehen. */
export interface PlayerFog { mask: CanvasImageSource; style: FogStyle }

async function loadImage(src: string) {
    const image = new Image();
    image.fetchPriority = 'high';
    image.src = src;
    await image.decode();
    return image;
}

interface Shown { mapId: string; image: string; version: number; sightKey: string; mask: HTMLImageElement | null; dim: string | null }

/**
 * Karte und Nebel eines Spielers. Im Kartenbild ist der Nebel schon grau eingerechnet (Verdecktes kommt nie an), darüber zieht
 * der animierte. Beide wechseln gemeinsam, sonst wäre beim Aufdecken kurz das Grau darunter zu sehen.
 */
/**
 * `dim` = Abdunkelung für Erkundetes (Karte zu sehen, Markierungen nicht) als PNG-Data-URI, Deckkraft = abgedunkelt.
 */
export function usePlayerFog(campaignId: string, map: MapInfo | null, isDm: boolean, reload: () => void): { imageUrl: string | null; playerFog: PlayerFog | null; dim: string | null } {
    const active = !isDm && !!map?.fog && !!map.image;
    const mapId = map?.id ?? '';
    const image = map?.image ?? '';
    const version = map?.fogVersion ?? 0;
    const sightKey = map?.sightKey ?? '';
    const [shown, setShown] = useState<Shown | null>(null);
    const misses = useRef(0);
    const reloadRef = useRef(reload);
    reloadRef.current = reload;

    useEffect(() => {
        if (!active) { setShown(null); return; }
        let cancelled = false;
        (async () => {
            try {
                const [fog] = await Promise.all([getMapFog(campaignId, mapId), loadImage(image)]);
                if (cancelled) return;
                // Der DM hat inzwischen weitergemalt: erst das passende Bild holen (höchstens dreimal, sonst käme nie etwas an)
                if (fog.version > version && misses.current < 3) { misses.current++; reloadRef.current(); return; }
                const mask = await loadImage(fog.image);
                if (cancelled) return;
                misses.current = 0;
                setShown({ mapId, image, version, sightKey, mask, dim: fog.dim ?? null });
            } catch {
                // Ohne Animation bleibt das Bild mit dem eingerechneten Grau
                if (!cancelled) setShown({ mapId, image, version, sightKey, mask: null, dim: null });
            }
        })();
        return () => { cancelled = true; };
    }, [active, campaignId, mapId, image, version, sightKey]);

    if (!active) return { imageUrl: map?.image ?? null, playerFog: null, dim: null };
    if (shown?.mapId !== mapId) return { imageUrl: null, playerFog: null, dim: null };
    return { imageUrl: shown.image, playerFog: shown.mask ? { mask: shown.mask, style: map!.fogStyle } : null, dim: shown.dim };
}

/** Abdunkelung des Erkundeten (Karte sichtbar, Markierungen nicht), liegt unter dem ziehenden Nebel. */
export function PlayerDimLayer({ dim, zIndex }: { dim: string; zIndex?: number }) {
    const mask = `url("${dim}")`;
    return (
        <div aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" data-testid="map-player-dim"
            style={{ zIndex, background: 'rgba(12, 14, 22, 0.55)', maskImage: mask, WebkitMaskImage: mask, maskSize: '100% 100%', WebkitMaskSize: '100% 100%' }} />
    );
}

/** Ziehender Nebel, füllt seinen Rahmen. Steht still, wenn das Gerät weniger Bewegung wünscht. */
export function PlayerFogLayer({ fog, aspect, zIndex }: { fog: PlayerFog; aspect: number; zIndex?: number }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const { mask } = fog;
    const { hue, saturation, lightness, direction, softness } = fog.style;
    useEffect(() => {
        if (!canvas.current) return;
        const draw = createFogPainter(canvas.current, aspect, mask, { hue, saturation, lightness, direction, softness });
        // Uhrzeit statt Startzeit: gleiches Bild bei allen, kein Sprung bei einer neuen Maske
        const seconds = () => (Date.now() / 1000) % 100_000;
        draw(seconds());
        if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        let last = 0;
        let frame = requestAnimationFrame(function loop(now) {
            if (now - last > 32) { last = now; draw(seconds()); }
            frame = requestAnimationFrame(loop);
        });
        return () => cancelAnimationFrame(frame);
    }, [mask, aspect, hue, saturation, lightness, direction, softness]);
    return <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" style={{ zIndex }} data-testid="map-player-fog" />;
}

const SAVE_DELAY_MS = 400;

/** Aussehen des Nebels einstellen (nur DM), mit Vorschau der Spieleransicht. Speichert kurz nach der letzten Änderung. */
export function FogStylePanel({ style, image, onSave }: { style: FogStyle; image: string | null; onSave: (style: FogStyle) => void }) {
    const { t } = useI18n();
    const [draft, setDraft] = useState(style);
    const [mask, setMask] = useState<HTMLCanvasElement | null>(null);
    const pending = useRef<{ timer: ReturnType<typeof setTimeout>; value: FogStyle } | null>(null);
    const save = useRef(onSave);
    save.current = onSave;

    // Vorschau: alles verdeckt bis auf eine Stelle
    useEffect(() => {
        const canvas = document.createElement('canvas');
        canvas.width = 1040;
        canvas.height = 520;
        const ctx = canvas.getContext('2d')!;
        ctx.fillRect(0, 0, 1040, 520);
        ctx.globalCompositeOperation = 'destination-out';
        ctx.beginPath();
        ctx.ellipse(400, 270, 230, 150, 0, 0, Math.PI * 2);
        ctx.fill();
        setMask(canvas);
    }, []);
    const flush = () => {
        if (!pending.current) return;
        clearTimeout(pending.current.timer);
        const { value } = pending.current;
        pending.current = null;
        save.current(value);
    };
    const flushRef = useRef(flush);
    flushRef.current = flush;
    useEffect(() => () => flushRef.current(), []);

    const change = (patch: Partial<FogStyle>) => {
        const value = { ...draft, ...patch };
        setDraft(value);
        if (pending.current) clearTimeout(pending.current.timer);
        pending.current = { value, timer: setTimeout(() => flushRef.current(), SAVE_DELAY_MS) };
    };
    const { hue, saturation: s, lightness: l } = draft;
    const slider = (key: 'hue' | 'saturation' | 'lightness' | 'softness', label: string, min: number, max: number, background?: string) => (
        <label className="flex items-center justify-between gap-3">
            {label}
            <input type="range" min={min} max={max} value={key === 'softness' ? Math.round(draft.softness * 100) : draft[key]} style={{ background }}
                // Farbton soll auch wirken, wenn der Nebel noch grau ist
                onChange={e => { const value = Number(e.target.value); change(key === 'softness' ? { softness: value / 100 } : key === 'hue' && s < 15 ? { hue: value, saturation: 45 } : { [key]: value }); }}
                className={background ? 'h-3 w-40 shrink-0 appearance-none rounded-full border accent-white [&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-black [&::-webkit-slider-thumb]:bg-white' : 'w-40 shrink-0 accent-primary'}
                data-testid={`fog-style-${key}`} />
        </label>
    );

    return (
        <div className="grid w-full gap-3 border-t pt-3 text-sm" data-testid="fog-style-panel">
            <div className="space-y-2">
                {slider('hue', t('Hue'), 0, 360, `linear-gradient(90deg, ${[0, 60, 120, 180, 240, 300, 360].map(h => `hsl(${h}, 70%, 50%)`).join(', ')})`)}
                {slider('saturation', t('Saturation'), 0, 100, `linear-gradient(90deg, hsl(${hue}, 0%, ${l}%), hsl(${hue}, 100%, ${l}%))`)}
                {slider('lightness', t('Lightness'), 8, 85, `linear-gradient(90deg, hsl(${hue}, ${s}%, 8%), hsl(${hue}, ${s}%, 46%), hsl(${hue}, ${s}%, 85%))`)}
                {slider('softness', t('Soft edge'), 20, 100)}
                <label className="flex items-center justify-between gap-3">
                    {t('Drifts')}
                    <select value={draft.direction} onChange={e => change({ direction: Number(e.target.value) as FogStyle['direction'] })} className="h-8 w-40 shrink-0 rounded-md border bg-background px-2" data-testid="fog-style-direction">
                        {FOG_DIRECTIONS.map(d => <option key={d} value={d}>{t(`fog_direction_${d}`)}</option>)}
                    </select>
                </label>
                <button type="button" onClick={() => change(DEFAULT_FOG_STYLE)} className="min-h-8 w-full rounded-md border px-2 py-1 hover:border-primary" data-testid="fog-style-reset">{t('Reset to default grey')}</button>
            </div>
            <figure className="space-y-1">
                <div className="relative aspect-[2/1] w-full overflow-hidden rounded-md bg-[#b9a983] bg-cover bg-center" style={image ? { backgroundImage: `url("${image}")` } : undefined}>
                    {mask && <PlayerFogLayer fog={{ mask, style: draft }} aspect={2} />}
                </div>
                <figcaption className="text-xs text-muted-foreground">{t('This is how players see the fog. Revealed areas stay clear, a softer edge lets the fog fade out further over covered ground.')}</figcaption>
            </figure>
        </div>
    );
}
