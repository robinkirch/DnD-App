'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULT_FOG_STYLE, FOG_DIRECTIONS, type FogMask, type FogStyle } from '@tavern/shared';
import { useLive } from '@/lib/live/live-context';
import type { MapInfo } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { getMapFog } from '@/lib/data-service';
import { createFade, createFogPainter } from './fog-clouds';

/** Nebel für Spieler: Form (Deckkraft = Nebel) und Aussehen. */
export interface PlayerFog { mask: CanvasImageSource; style: FogStyle }

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Uhrzeit statt Startzeit: gleiches Bild bei allen, kein Sprung bei einer neuen Maske. */
const fogSeconds = () => (Date.now() / 1000) % 100_000;

async function loadImage(src: string) {
    const image = new Image();
    image.fetchPriority = 'high';
    image.src = src;
    await image.decode();
    return image;
}

interface Shown { mapId: string; image: string; version: number; sightKey: string; mask: HTMLImageElement | null; dim: string | null; shade: Shade }

/**
 * Karte und Nebel eines Spielers. Im Kartenbild ist der Nebel schon grau eingerechnet (Verdecktes kommt nie an), darüber zieht
 * der animierte. Beide wechseln gemeinsam, sonst wäre beim Aufdecken kurz das Grau darunter zu sehen.
 */
/**
 * `dim` = Abdunkelung für Erkundetes (Karte zu sehen, Markierungen nicht) als PNG-Data-URI, Deckkraft = abgedunkelt.
 */
export function usePlayerFog(campaignId: string, map: MapInfo | null, isDm: boolean, reload: () => void): PlayerView {
    // Mit Kacheln braucht es das ganze Bild nicht: nur die Form des Nebels, direkt nach dem Live-Signal
    const tiled = useTileFog(campaignId, !isDm && map?.fog && map.tiles ? map : null);
    const active = !isDm && !!map?.fog && !!map.image && !map.tiles;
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
                setShown({ mapId, image, version, sightKey, mask, dim: fog.dim ?? null, shade: shadeOf(fog) });
            } catch {
                // Ohne Animation bleibt das Bild mit dem eingerechneten Grau
                if (!cancelled) setShown({ mapId, image, version, sightKey, mask: null, dim: null, shade: null });
            }
        })();
        return () => { cancelled = true; };
    }, [active, campaignId, mapId, image, version, sightKey]);

    if (tiled) return tiled;
    if (!active) return { imageUrl: map?.image ?? null, playerFog: null, dim: null, shade: null };
    if (shown?.mapId !== mapId) return { imageUrl: null, playerFog: null, dim: null, shade: null };
    return { imageUrl: shown.image, playerFog: shown.mask ? { mask: shown.mask, style: map!.fogStyle } : null, dim: shown.dim, shade: shown.shade };
}

export interface PlayerView {
    imageUrl: string | null;
    playerFog: PlayerFog | null;
    dim: string | null;
    /** Licht: grau (nur Dunkelsicht) und golden (im Licht einer Lichtquelle). */
    shade: Shade;
    /** Nebel für die Kacheln (neuester Stand) und Meldung, dass sie geladen sind. */
    tileFog?: FogMask | null;
    onTilesSettled?: () => void;
}

interface TileFog { mapId: string; version: number; sightKey: string; mask: HTMLImageElement; alpha: FogMask; dim: string | null; shade: Shade }

/** Grau- und Goldbild des Lichts (null = nichts davon zu sehen). */
export type Shade = { gray: string | null; gold: string | null } | null;
const shadeOf = (fog: { gray?: string | null; gold?: string | null }): Shade => (fog.gray || fog.gold ? { gray: fog.gray ?? null, gold: fog.gold ?? null } : null);
/** So lange wartet der Nebel höchstens auf die neuen Kacheln, bevor er trotzdem weicht. */
const SETTLE_MAX_MS = 400;

/** Deckkraft der Maske als Bytes (zum Vergleichen und für den Zustand je Kachel). */
function alphaOf(image: HTMLImageElement): FogMask {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const alpha = new Uint8Array(canvas.width * canvas.height);
    for (let i = 0; i < alpha.length; i++) alpha[i] = data[i * 4 + 3];
    return { width: canvas.width, height: canvas.height, data: alpha };
}

/**
 * Nebel einer Karte mit Kacheln. Jeder neue Stand kommt fertig über die Live-Verbindung (`map-fog`); geholt wird er nur beim Öffnen
 * der Karte oder wenn eine Nachricht fehlt (das Signal `mapFog` nennt den Stand, den man haben müsste). Er geht zuerst an die
 * Kacheln (`tileFog`); erst wenn die sichtbaren da sind, weicht auch der ziehende Nebel darüber – sonst wäre kurz das eingerechnete
 * Grau zu sehen. Solange wartet der nächste Stand; kommen mehrere, zählt nur der neueste.
 */
function useTileFog(campaignId: string, map: MapInfo | null): PlayerView | null {
    const mapId = map?.id ?? null;
    const { subscribe, subscribeTransient } = useLive();
    const [next, setNext] = useState<TileFog | null>(null);
    const [shown, setShown] = useState<TileFog | null>(null);
    const nextRef = useRef(next);
    nextRef.current = next;
    // `latest` = zuletzt übernommen (evtl. noch nicht gezeichnet), `told` = zuletzt angekündigt, `queue` hält die Reihenfolge beim Entpacken
    const state = useRef({ busy: false, again: false, mapId, latest: null as TileFog | null, waiting: null as TileFog | null, target: null as TileFog | null, settled: true, told: '', pushes: 0, queue: Promise.resolve() });
    state.current.mapId = mapId;
    const take = useCallback((fog: TileFog) => {
        const run = state.current;
        run.latest = fog;
        if (!run.settled && nextRef.current?.mapId === fog.mapId) { run.waiting = fog; return; }
        run.waiting = null;
        run.settled = false;
        run.target = fog;
        setNext(fog);
    }, []);

    const load = useCallback(async () => {
        const run = state.current;
        if (!run.mapId) return;
        if (run.busy) { run.again = true; return; }
        run.busy = true;
        try {
            do {
                run.again = false;
                const id: string | null = run.mapId;
                if (!id) break;
                const pushes = run.pushes;
                const fog = await getMapFog(campaignId, id);
                const mask = await loadImage(fog.image);
                if (run.mapId !== id) { run.again = true; continue; }
                // Inzwischen kam Neueres über die Live-Verbindung
                if (run.pushes !== pushes && run.latest?.mapId === id && run.latest.version >= fog.version) continue;
                run.told = `${fog.version}:${fog.sightKey ?? ''}`;
                take({ mapId: id, version: fog.version, sightKey: fog.sightKey ?? '', mask, alpha: alphaOf(mask), dim: fog.dim ?? null, shade: shadeOf(fog) });
            } while (run.again);
        } catch {
            // nächster Versuch mit dem nächsten Signal bzw. der nächsten Kartenliste
        } finally { run.busy = false; }
    }, [campaignId, take]);

    useEffect(() => {
        if (!mapId) return;
        return subscribeTransient(message => {
            if (message.kind !== 'map-fog' || message.mapId !== mapId) return;
            const run = state.current;
            run.told = `${message.version}:${message.sightKey}`;
            const number = ++run.pushes;
            run.queue = run.queue.then(async () => {
                const { version, sightKey, image, dim = null } = message;
                const shade = shadeOf(message);
                // Schon überholt: nur der neueste Nebel wird entpackt
                if (image && run.pushes !== number && run.pushes - number > 2) return;
                if (image) {
                    const mask = await loadImage(image);
                    if (run.mapId === mapId) take({ mapId, version, sightKey, mask, alpha: alphaOf(mask), dim, shade });
                } else if (run.latest?.mapId === mapId && run.latest.version === version) take({ ...run.latest, sightKey, dim, shade });
                else void load();
            }).catch(() => void load());
        });
    }, [mapId, subscribeTransient, take, load]);
    useEffect(() => {
        if (!mapId) return;
        return subscribe(signal => {
            if (signal.topic === 'mapFog' && (!signal.scope || signal.scope === mapId) && signal.id !== state.current.told) void load();
        });
    }, [mapId, subscribe, load]);
    // Kartenliste meldet einen Stand, den wir noch nicht haben (erstes Öffnen, kein Live-Stream)
    const version = map?.fogVersion ?? 0;
    const sightKey = map?.sightKey ?? '';
    useEffect(() => {
        if (!mapId) return;
        const known = state.current.latest;
        if (known?.mapId === mapId && known.version >= version && (known.sightKey === sightKey || known.version > version)) return;
        void load();
    }, [mapId, version, sightKey, load]);

    const settle = useCallback(() => {
        const run = state.current;
        // Meldung zu einem älteren Stand (der neue ist noch nicht gezeichnet)
        if (run.settled || nextRef.current !== run.target) return;
        run.settled = true;
        setShown(nextRef.current);
        const following = run.waiting;
        if (following) take(following);
    }, [take]);
    useEffect(() => {
        if (!next) return;
        // Beim ersten Mal gibt es nichts, worauf man warten könnte
        const timer = setTimeout(settle, SETTLE_MAX_MS);
        return () => clearTimeout(timer);
    }, [next, settle]);

    if (!map) return null;
    const tileFog = next?.mapId === mapId ? next.alpha : null;
    const current = shown?.mapId === mapId ? shown : null;
    return { imageUrl: null, playerFog: current ? { mask: current.mask, style: map.fogStyle } : null, dim: current?.dim ?? null, shade: current?.shade ?? null, tileFog, onTilesSettled: settle };
}

/** Abdunkelung des Erkundeten (Karte sichtbar, Markierungen nicht), liegt unter dem ziehenden Nebel. Blendet wie dieser über. */
export function PlayerDimLayer({ dim, zIndex }: { dim: string | null; zIndex?: number }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const fade = useRef<ReturnType<typeof createFade> | null>(null);
    useEffect(() => {
        let cancelled = false;
        let frame = 0;
        const draw = () => {
            const target = canvas.current;
            const shape = fade.current?.now();
            if (!target || !shape || cancelled) return;
            if (target.width !== shape.width || target.height !== shape.height) { target.width = shape.width; target.height = shape.height; }
            const ctx = target.getContext('2d')!;
            ctx.globalCompositeOperation = 'copy';
            ctx.drawImage(shape, 0, 0);
            ctx.globalCompositeOperation = 'source-in';
            ctx.fillStyle = 'rgba(12, 14, 22, 0.55)';
            ctx.fillRect(0, 0, target.width, target.height);
            if (fade.current!.running) frame = requestAnimationFrame(draw);
        };
        void (async () => {
            const image = dim ? await loadImage(dim).catch(() => null) : null;
            if (cancelled || (!image && !fade.current)) return;
            const last = canvas.current;
            const next = document.createElement('canvas');
            next.width = image?.naturalWidth ?? last?.width ?? 1;
            next.height = image?.naturalHeight ?? last?.height ?? 1;
            if (image) next.getContext('2d')!.drawImage(image, 0, 0);
            const first = !fade.current;
            fade.current ??= createFade();
            fade.current.to(next, !first && !reducedMotion());
            draw();
        })();
        return () => { cancelled = true; cancelAnimationFrame(frame); };
    }, [dim]);
    return <canvas ref={canvas} aria-hidden className="pointer-events-none absolute inset-0 h-full w-full" data-testid="map-player-dim" data-empty={!dim} style={{ zIndex }} />;
}

/** Ziehender Nebel, füllt seinen Rahmen. Steht still, wenn das Gerät weniger Bewegung wünscht. */
export function PlayerFogLayer({ fog, aspect, zIndex }: { fog: PlayerFog; aspect: number; zIndex?: number }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const painter = useRef<ReturnType<typeof createFogPainter> | null>(null);
    const { mask } = fog;
    const maskRef = useRef(mask);
    maskRef.current = mask;
    const { hue, saturation, lightness, direction, softness } = fog.style;
    useEffect(() => {
        if (!canvas.current) return;
        const created = createFogPainter(canvas.current, aspect, { hue, saturation, lightness, direction, softness });
        painter.current = created;
        created.setMask(maskRef.current, false);
        created.draw(fogSeconds());
        if (reducedMotion()) return;
        let last = 0;
        let frame = requestAnimationFrame(function loop(now) {
            if (now - last > 32) { last = now; created.draw(fogSeconds()); }
            frame = requestAnimationFrame(loop);
        });
        return () => cancelAnimationFrame(frame);
    }, [aspect, hue, saturation, lightness, direction, softness]);
    // Neue Form: weich übergehen (beim ersten Mal hat der Effekt oben sie schon gesetzt)
    const drawn = useRef<CanvasImageSource | null>(null);
    useEffect(() => {
        if (drawn.current && drawn.current !== mask) {
            const still = reducedMotion();
            painter.current?.setMask(mask, !still);
            if (still) painter.current?.draw(fogSeconds());
        }
        drawn.current = mask;
    }, [mask]);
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
