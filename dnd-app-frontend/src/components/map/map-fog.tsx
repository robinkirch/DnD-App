'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Brush, CloudFog, Eye, Flame, Footprints, Lock, Map as MapIcon, Moon, Palette, ScanEye, Square, SquareDashed, Sun, Unlink } from 'lucide-react';
import { MAX_STROKE_POINTS, type FogStyle, type MapFogMode, type MapVision } from '@tavern/shared';
import type { MapFog, MapFogInput, MapInfo, MapVisionInfo, MapsResponse } from '@tavern/shared/schemas';
import { useQueryClient } from '@tanstack/react-query';
import { useI18n } from '@/context/i18n-context';
import { useLive } from '@/lib/live/live-context';
import { queryKeys, useMapVision } from '@/lib/queries';
import { getMapFog, paintMapFog } from '@/lib/data-service';
import { cn } from '@/lib/utils';
import type { MapTool } from './drawing';
import { FogStylePanel } from './player-fog';

/**
 * Kriegsnebel für die DM-Ansicht: letzter Serverstand (vier Ebenen) und eigene, noch nicht bestätigte Änderungen darüber.
 * `dark` = dunkle Bereiche (Licht), unabhängig vom Nebel; nicht Bemaltes ist hell.
 */
export interface FogState { image: HTMLImageElement | null; explored: HTMLImageElement | null; locked: HTMLImageElement | null; dark: HTMLImageElement | null; ops: MapFogInput[] }

type LayerOp = 'set' | 'clear' | null;
/** Wie auf dem Server (`services/mapFog.ts`): was ein Pinsel mit den Ebenen macht. */
const LAYER_OPS: Record<MapFogMode, { mask: LayerOp; explored: LayerOp; locked: LayerOp; dark: LayerOp }> = {
    cover: { mask: 'set', explored: 'clear', locked: 'clear', dark: null },
    reveal: { mask: 'clear', explored: null, locked: 'clear', dark: null },
    explore: { mask: 'set', explored: 'set', locked: 'clear', dark: null },
    lock: { mask: 'set', explored: 'clear', locked: 'set', dark: null },
    dark: { mask: null, explored: null, locked: null, dark: 'set' },
    bright: { mask: null, explored: null, locked: null, dark: 'clear' },
};
const EXPLORED_COLOR = '#6f9fc4';
const LOCKED_COLOR = '#5b1420';
/** Dunkle Bereiche für den DM: nachtblau abgedunkelt (die Spieler sehen dort nur mit Dunkelsicht oder Licht). */
const DARK_COLOR = '#0a1430';

const FOG_COLOR = 'rgb(107,110,116)';
/** Längste Kante der Nebel-Zeichenfläche (wie die Maske auf dem Server). */
const FOG_EDGE = 1024;
const EDGE_COLOR = '#f4e8cb';
const EDGE_PX = 2;

async function decodeUri(src: string): Promise<HTMLImageElement> {
    const image = new Image();
    image.src = src;
    await image.decode();
    return image;
}
const decode = async (fog: MapFog) => ({
    image: await decodeUri(fog.image),
    explored: fog.explored ? await decodeUri(fog.explored) : null,
    locked: fog.locked ? await decodeUri(fog.locked) : null,
    dark: fog.dark ? await decodeUri(fog.dark) : null,
});

interface Base { mapId: string; version: number; image: HTMLImageElement; explored: HTMLImageElement | null; locked: HTMLImageElement | null; dark: HTMLImageElement | null }
interface Op { id: number; mapId: string; input: MapFogInput }

/** Gleiche Art und Breite, beides Striche: das neue Stück kann an das wartende angehängt werden. */
const extendable = (a: MapFogInput, b: MapFogInput) =>
    !a.all && !b.all && a.mode === b.mode && a.width === b.width && !!a.points?.length && !!b.points?.length && a.points.length + b.points.length <= MAX_STROKE_POINTS * 2;

/**
 * Nebel einer Karte laden und malen (nur DM; Spieler bekommen ein Bild mit eingerechnetem Nebel).
 * Änderungen gehen nacheinander an den Server. Jede Antwort enthält damit alles bis zu dieser Änderung,
 * erst dann verschwindet die lokale Kopie – der Nebel flackert beim Malen nicht.
 */
export function useMapFog(campaignId: string, map: MapInfo | null, isDm: boolean, onError: (error: unknown) => void) {
    const mapId = isDm && map?.fog ? map.id : null;
    const [base, setBase] = useState<Base | null>(null);
    const [ops, setOps] = useState<Op[]>([]);
    const nextId = useRef(0);
    const queue = useRef<Promise<void>>(Promise.resolve());

    const current = useRef(mapId);
    current.current = mapId;
    const apply = useCallback(async (id: string, fog: MapFog) => {
        const layers = await decode(fog);
        if (current.current !== id) return;
        setBase(prev => (prev?.mapId === id && prev.version > fog.version ? prev : { mapId: id, version: fog.version, ...layers }));
    }, []);

    // Neuer Stand auf dem Server (erstes Öffnen oder Änderung in einem anderen Tab)
    const known = base?.mapId === mapId ? base?.version ?? 0 : 0;
    const serverVersion = map?.fogVersion ?? 0;
    useEffect(() => {
        if (!mapId || known >= serverVersion) return;
        let active = true;
        getMapFog(campaignId, mapId).then(fog => (active ? apply(mapId, fog) : undefined)).catch(() => { /* nächster Versuch mit der nächsten Änderung */ });
        return () => { active = false; };
    }, [campaignId, mapId, known, serverVersion, apply]);

    // Änderungen anderer (Figuren erkunden, anderer Tab): Erkundetes kommt über die Live-Verbindung, alles andere wird geholt
    const { subscribe, subscribeTransient } = useLive();
    const baseRef = useRef(base);
    baseRef.current = base;
    useEffect(() => {
        if (!mapId) return;
        let announced = 0;
        let latest = baseRef.current;
        let chain = Promise.resolve();
        const fetchFog = () => getMapFog(campaignId, mapId).then(fog => apply(mapId, fog)).catch(() => undefined);
        const stopPush = subscribeTransient(message => {
            if (message.kind !== 'map-fog' || message.mapId !== mapId || !message.explored) return;
            announced = message.version;
            chain = chain.then(async () => {
                if ((baseRef.current?.version ?? 0) > (latest?.version ?? 0)) latest = baseRef.current;
                if (!latest || latest.mapId !== mapId || latest.version !== message.version - 1) { await fetchFog(); latest = null; return; }
                const explored = await decodeUri(message.explored!);
                if (current.current !== mapId) return;
                const next: Base = { ...latest, version: message.version, explored };
                latest = next;
                setBase(prev => (prev?.mapId === mapId && prev.version > next.version ? prev : next));
            }).catch(() => undefined);
        });
        const stopSignal = subscribe(signal => {
            if (signal.topic !== 'mapFog' || (signal.scope && signal.scope !== mapId)) return;
            const version = Number(signal.id?.split(':')[0] ?? Infinity);
            if (version > announced && version > (baseRef.current?.version ?? 0)) void fetchFog();
        });
        return () => { stopPush(); stopSignal(); };
    }, [campaignId, mapId, subscribe, subscribeTransient, apply]);

    // Noch nicht gestartete Änderung: weitere Stücke desselben Pinselstrichs werden angehängt (eine Anfrage statt vieler)
    const waiting = useRef<{ op: Op; done: Promise<void> } | null>(null);
    const paint = (input: MapFogInput): Promise<void> => {
        if (!mapId) return Promise.resolve();
        const open = waiting.current;
        if (open && open.op.mapId === mapId && extendable(open.op.input, input)) {
            const points = open.op.input.points!;
            const more = input.points!;
            const joined = points[points.length - 2] === more[0] && points[points.length - 1] === more[1] ? more.slice(2) : more;
            open.op.input = { ...open.op.input, points: [...points, ...joined] };
            setOps(list => list.map(o => (o.id === open.op.id ? { ...open.op } : o)));
            return open.done;
        }
        const op: Op = { id: nextId.current++, mapId, input };
        setOps(list => [...list, op]);
        const done = queue.current.then(async () => {
            if (waiting.current?.op === op) waiting.current = null;
            try {
                await apply(op.mapId, await paintMapFog(campaignId, op.mapId, op.input));
            } catch (error) {
                onError(error);
            }
            setOps(list => list.filter(o => o.id !== op.id));
        });
        waiting.current = { op, done };
        queue.current = done;
        return done;
    };

    const fog: FogState | null = mapId
        ? {
            image: base?.mapId === mapId ? base.image : null,
            explored: base?.mapId === mapId ? base.explored : null,
            locked: base?.mapId === mapId ? base.locked : null,
            dark: base?.mapId === mapId ? base.dark : null,
            ops: ops.filter(o => o.mapId === mapId).map(o => o.input),
        }
        : null;
    return { fog, paint };
}

/** Sichtflächen der Figuren für den DM: beim Ziehen direkt über die Live-Verbindung, sonst per Abruf. */
export function useLiveSight(campaignId: string, map: MapInfo | null, enabled: boolean, show: boolean): LiveSight | undefined {
    const mapId = map?.id ?? null;
    const queryClient = useQueryClient();
    const { subscribe, subscribeTransient } = useLive();
    const [pushed, setPushed] = useState<{ mapId: string; sightKey: string; tokens: SightTokens; seen: string | null } | null>(null);
    const told = useRef('');
    useEffect(() => {
        if (!mapId || !enabled) return;
        const stopPush = subscribeTransient(message => {
            if (message.kind !== 'map-fog' || message.mapId !== mapId || !message.tokens) return;
            told.current = message.sightKey;
            setPushed({ mapId, sightKey: message.sightKey, tokens: message.tokens, seen: message.seen ?? null });
        });
        const stopSignal = subscribe(signal => {
            if (signal.topic !== 'mapFog' || (signal.scope && signal.scope !== mapId) || !signal.id) return;
            const sightKey = signal.id.slice(signal.id.indexOf(':') + 1);
            if (sightKey === told.current) return;
            // Nachricht verpasst: neuen Schlüssel in die Kartenliste eintragen, damit die Abfrage unten ihn holt
            told.current = sightKey;
            setPushed(null);
            queryClient.setQueryData<MapsResponse>(queryKeys.maps(campaignId), list => list && { ...list, maps: list.maps.map(m => (m.id === mapId ? { ...m, sightKey } : m)) });
        });
        return () => { stopPush(); stopSignal(); told.current = ''; setPushed(null); };
    }, [campaignId, mapId, enabled, queryClient, subscribe, subscribeTransient]);
    const live = enabled && pushed?.mapId === mapId ? pushed : null;
    const query = useMapVision(campaignId, mapId, map?.sightKey ?? '', enabled && show && !live);
    return enabled && show ? live ?? query.data : undefined;
}
type SightTokens = MapVisionInfo['tokens'];
/** `seen` = Bild dessen, was bei Licht, Wandhöhen und Spähen wirklich zu sehen ist (null = die Flächen genügen). */
interface LiveSight { tokens: SightTokens; seen?: string | null }

/** Pinselstrich bzw. ganze Fläche auf eine Ebene anwenden. */
function applyOp(ctx: CanvasRenderingContext2D, op: MapFogInput, how: LayerOp, w: number, h: number) {
    if (!how) return;
    ctx.globalCompositeOperation = how === 'set' ? 'source-over' : 'destination-out';
    if (op.all) { ctx.fillRect(0, 0, w, h); return; }
    const points = op.points ?? [];
    ctx.lineWidth = (op.width ?? 0) * w;
    ctx.beginPath();
    ctx.moveTo(points[0] * w, points[1] * h);
    for (let i = 2; i + 1 < points.length; i += 2) ctx.lineTo(points[i] * w, points[i + 1] * h);
    ctx.lineTo(points[points.length - 2] * w + 0.1, points[points.length - 1] * h);
    ctx.stroke();
}

const canvasOf = (ref: { current: HTMLCanvasElement | null }, w: number, h: number) => {
    const canvas = (ref.current ??= document.createElement('canvas'));
    canvas.width = w;
    canvas.height = h;
    return canvas;
};

/**
 * Nebel auf der Karte des DM: halb durchsichtig mit klarer Grenzlinie, damit er sieht, was darunter liegt und wo der Nebel endet.
 * Erkundetes bläulich, Gesperrtes dunkelrot; Sichtbares bleibt frei.
 */
export function FogLayer({ fog, live, width, height }: { fog: FogState; live: MapFogInput | null; width: number; height: number }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const maskBuf = useRef<HTMLCanvasElement | null>(null);
    const exploredBuf = useRef<HTMLCanvasElement | null>(null);
    const lockedBuf = useRef<HTMLCanvasElement | null>(null);
    const darkBuf = useRef<HTMLCanvasElement | null>(null);
    const tintBuf = useRef<HTMLCanvasElement | null>(null);
    const scale = FOG_EDGE / Math.max(width, height);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));

    useEffect(() => {
        const target = canvas.current?.getContext('2d');
        const layers = { mask: canvasOf(maskBuf, w, h), explored: canvasOf(exploredBuf, w, h), locked: canvasOf(lockedBuf, w, h), dark: canvasOf(darkBuf, w, h) };
        const contexts = { mask: layers.mask.getContext('2d'), explored: layers.explored.getContext('2d'), locked: layers.locked.getContext('2d'), dark: layers.dark.getContext('2d') };
        if (!target || !contexts.mask || !contexts.explored || !contexts.locked || !contexts.dark) return;
        if (fog.image) contexts.mask.drawImage(fog.image, 0, 0, w, h);
        if (fog.explored) contexts.explored.drawImage(fog.explored, 0, 0, w, h);
        if (fog.locked) contexts.locked.drawImage(fog.locked, 0, 0, w, h);
        if (fog.dark) contexts.dark.drawImage(fog.dark, 0, 0, w, h);
        for (const ctx of Object.values(contexts)) {
            ctx!.fillStyle = ctx!.strokeStyle = FOG_COLOR;
            ctx!.lineCap = ctx!.lineJoin = 'round';
        }
        for (const op of live ? [...fog.ops, live] : fog.ops) {
            const how = LAYER_OPS[op.mode];
            applyOp(contexts.mask, op, how.mask, w, h);
            applyOp(contexts.explored, op, how.explored, w, h);
            applyOp(contexts.locked, op, how.locked, w, h);
            applyOp(contexts.dark, op, how.dark, w, h);
        }
        const shape = layers.mask;
        // Grenzlinie: Nebelform ringsum versetzt, einfärben, Form selbst ausstanzen
        target.globalAlpha = 1;
        target.globalCompositeOperation = 'source-over';
        target.clearRect(0, 0, w, h);
        for (let i = 0; i < 8; i++) target.drawImage(shape, Math.cos(i * Math.PI / 4) * EDGE_PX, Math.sin(i * Math.PI / 4) * EDGE_PX);
        target.globalCompositeOperation = 'source-in';
        target.fillStyle = EDGE_COLOR;
        target.fillRect(0, 0, w, h);
        target.globalCompositeOperation = 'destination-out';
        target.drawImage(shape, 0, 0);
        // Reiner Nebel (ohne Erkundetes und Gesperrtes) grau, die beiden anderen eingefärbt
        const tint = canvasOf(tintBuf, w, h);
        const tctx = tint.getContext('2d')!;
        const paintLayer = (source: HTMLCanvasElement, color: string | null, alpha: number, cut: HTMLCanvasElement[] = []) => {
            tctx.globalCompositeOperation = 'source-over';
            tctx.clearRect(0, 0, w, h);
            tctx.drawImage(source, 0, 0);
            tctx.globalCompositeOperation = 'destination-out';
            for (const c of cut) tctx.drawImage(c, 0, 0);
            if (color) {
                tctx.globalCompositeOperation = 'source-in';
                tctx.fillStyle = color;
                tctx.fillRect(0, 0, w, h);
            }
            target.globalCompositeOperation = 'source-over';
            target.globalAlpha = alpha;
            target.drawImage(tint, 0, 0);
        };
        paintLayer(layers.mask, null, 0.6, [layers.explored, layers.locked]);
        paintLayer(layers.explored, EXPLORED_COLOR, 0.38);
        paintLayer(layers.locked, LOCKED_COLOR, 0.62);
        paintLayer(layers.dark, DARK_COLOR, 0.42);
        target.globalAlpha = 1;
    });

    return <canvas ref={canvas} width={w} height={h} className="pointer-events-none absolute inset-0 h-full w-full" style={{ zIndex: 1 }} data-testid="map-fog" data-ready={!!fog.image} />;
}

/** Spieler für das Abtrennen der Sicht (Username, Anzeige). */
export interface VisionPlayer { username: string; name: string }

/** Wer deckt die Karte auf: niemand (kein Nebel), der DM mit dem Pinsel oder die Spieler mit ihren Figuren (automatische Sicht). */
export type FogMode = 'off' | 'dm' | 'players';

/**
 * Werkzeuge für den Kriegsnebel (nur DM): oben die Wahl, wer aufdeckt; darunter Pinsel „Sichtbar“, „Erkundet“, „Nebel“, „Gesperrt“ (nur mit automatischer Sicht nötig),
 * ganze Karte aufdecken/verdecken, Aussehen; erkunden die Spieler selbst, Sichtflächen zeigen, Spieler abtrennen.
 */
export function FogToolbar({ mode, onMode, tool, onTool, brush, onBrush, onAll, style, image, onStyle, vision, onVision, players = [], showSight = false, onShowSight }: {
    mode: FogMode;
    onMode: (mode: FogMode) => void;
    tool: MapTool;
    onTool: (tool: MapTool) => void;
    /** Pinselbreite als Anteil der Kartenbreite. */
    brush: number;
    onBrush: (brush: number) => void;
    onAll: (mode: 'cover' | 'reveal') => void;
    /** Aussehen für Spieler; Kartenbild für die Vorschau. */
    style: FogStyle;
    image: string | null;
    onStyle: (style: FogStyle) => void;
    vision: MapVision;
    onVision: (vision: MapVision) => void;
    players?: VisionPlayer[];
    showSight?: boolean;
    onShowSight?: (show: boolean) => void;
}) {
    const { t } = useI18n();
    const [styling, setStyling] = useState(false);
    const button = 'tr-btn !px-2 !text-[13px]';
    const modes: { key: FogMode; label: string; hint: string; icon: React.ReactNode }[] = [
        { key: 'off', label: t('No fog'), hint: t('Players see the whole map'), icon: <MapIcon className="h-4 w-4 shrink-0" /> },
        { key: 'dm', label: t('I reveal the map'), hint: t('Tokens see nothing on their own, you paint'), icon: <Brush className="h-4 w-4 shrink-0" /> },
        { key: 'players', label: t('Players explore'), hint: t('Tokens reveal what they see'), icon: <Eye className="h-4 w-4 shrink-0" /> },
    ];
    const brushes: { key: MapTool; label: string; hint: string; icon: React.ReactNode; testId: string }[] = [
        { key: 'fogReveal', label: t('Visible'), hint: t('Players see everything here, even without a token looking'), icon: <Sun className="h-4 w-4" />, testId: 'map-fog-reveal' },
        { key: 'fogCover', label: t('Fog'), hint: mode === 'players' ? t('Hidden again until a token sees it') : t('Hidden from the players again'), icon: <CloudFog className="h-4 w-4" />, testId: 'map-fog-cover' },
        { key: 'fogExplore', label: t('Explored'), hint: t('Players see the map here, but no markers'), icon: <Footprints className="h-4 w-4" />, testId: 'map-fog-explore' },
        { key: 'fogLock', label: t('Locked area'), hint: t('Stays fog, even when a token looks at it'), icon: <Lock className="h-4 w-4" />, testId: 'map-fog-lock' },
    ];
    return (
        <div className="flex flex-col gap-2.5" data-testid="map-fog-toolbar">
            <div className="flex flex-col gap-1.5" role="radiogroup" aria-label={t('Who reveals the map?')}>
                {modes.map(m => (
                    <button key={m.key} type="button" role="radio" aria-checked={mode === m.key} onClick={() => { if (mode !== m.key) onMode(m.key); }} className="tr-btn !justify-start !px-2 !py-1.5 text-left" data-testid={`map-fog-mode-${m.key}`}>
                        {m.icon}<span className="min-w-0"><span className="block text-[13px] leading-tight">{m.label}</span><span className="block text-xs font-normal leading-tight">{m.hint}</span></span>
                    </button>
                ))}
            </div>
            {mode !== 'off' && (
                <>
                    <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={t('Brush')}>
                    {brushes.filter(b => mode === 'players' || b.key !== 'fogLock' || tool === 'fogLock').map(b => (
                        <button key={b.key} type="button" onClick={() => onTool(b.key)} aria-pressed={tool === b.key} className={button} data-testid={b.testId} title={b.hint}>
                            {b.icon}{b.label}
                        </button>
                    ))}
                    </div>
                    <label className="flex items-center gap-2 font-semibold">
                        {t('Brush size')}
                        <input type="range" min={1} max={40} step={1} value={Math.round(brush * 100)} onChange={e => onBrush(Number(e.target.value) / 100)} className="min-w-0 flex-1 accent-primary" data-testid="map-fog-brush" />
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                        <button type="button" onClick={() => onAll('reveal')} className={button} data-testid="map-fog-reveal-all"><SquareDashed className="h-4 w-4" />{t('Reveal all')}</button>
                        <button type="button" onClick={() => onAll('cover')} className={button} data-testid="map-fog-cover-all"><Square className="h-4 w-4 fill-current" />{t('Cover all')}</button>
                    </div>
                    {mode === 'players' && (
                        <div className="flex w-full flex-wrap items-center gap-1.5 border-t pt-2.5" data-testid="map-vision">
                            <button type="button" onClick={() => onShowSight?.(!showSight)} aria-pressed={showSight} className={cn(button, 'flex-1')} data-testid="map-vision-show">
                                <ScanEye className="h-4 w-4" />{t('Show sight')}
                            </button>
                            {players.length > 0 && <span className="text-xs text-muted-foreground">{t('Separate:')}</span>}
                            {players.map(player => {
                                const separated = vision.separated.includes(player.username);
                                return (
                                    <button key={player.username} type="button" aria-pressed={separated} data-testid="map-vision-separate" data-username={player.username}
                                        title={separated ? t('{{name}} only sees their own sight. Click to share the view again.', { name: player.name }) : t('{{name}} shares the view with the group. Click to separate.', { name: player.name })}
                                        onClick={() => onVision({ ...vision, separated: separated ? vision.separated.filter(u => u !== player.username) : [...vision.separated, player.username] })}
                                        className={cn('flex h-7 items-center gap-1 rounded-full border px-2 text-xs', separated ? 'border-amber-600 bg-amber-500/20' : 'hover:border-primary')}>
                                        {separated && <Unlink className="h-3 w-3" />}{player.name}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                    <button type="button" onClick={() => setStyling(open => !open)} aria-expanded={styling} className={button} data-testid="map-fog-style">
                        <Palette className="h-4 w-4" />{t('Appearance')}
                    </button>
                    {styling && <FogStylePanel style={style} image={image} onSave={onStyle} />}
                </>
            )}
        </div>
    );
}

/**
 * Licht (nur DM): Bereiche hell oder dunkel malen wie den Nebel (nicht Bemaltes ist hell) und Lichtquellen setzen.
 * Im Dunkeln sehen Figuren nur mit Dunkelsicht (grau) oder im Licht einer Lichtquelle (warm hervorgehoben).
 * Wirkt nur mit Nebel (auch wenn der DM selbst aufdeckt).
 */
export function LightToolbar({ fogOn, tool, onTool, brush, onBrush, onAll, lights }: {
    fogOn: boolean;
    tool: MapTool;
    onTool: (tool: MapTool) => void;
    brush: number;
    onBrush: (brush: number) => void;
    onAll: (mode: 'dark' | 'bright') => void;
    /** Anzahl der Lichtquellen auf der Karte. */
    lights: number;
}) {
    const { t } = useI18n();
    const button = 'tr-btn !px-2 !text-[13px]';
    if (!fogOn) return <p className="text-xs text-muted-foreground" data-testid="map-light-needs-fog">{t('Light only works with fog. Choose in the fog panel who reveals the map.')}</p>;
    return (
        <div className="flex flex-col gap-2.5" data-testid="map-light-toolbar">
            <div className="grid grid-cols-2 gap-1.5" role="group" aria-label={t('Brush')}>
                <button type="button" onClick={() => onTool('fogDark')} aria-pressed={tool === 'fogDark'} className={button} data-testid="map-light-dark" title={t('Players only see here with darkvision or in the light of a light source')}>
                    <Moon className="h-4 w-4" />{t('Dark')}
                </button>
                <button type="button" onClick={() => onTool('fogBright')} aria-pressed={tool === 'fogBright'} className={button} data-testid="map-light-bright" title={t('Bright again (everything not painted is bright)')}>
                    <Sun className="h-4 w-4" />{t('Bright')}
                </button>
            </div>
            <label className="flex items-center gap-2 font-semibold">
                {t('Brush size')}
                <input type="range" min={1} max={40} step={1} value={Math.round(brush * 100)} onChange={e => onBrush(Number(e.target.value) / 100)} className="min-w-0 flex-1 accent-primary" data-testid="map-light-brush" />
            </label>
            <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={() => onAll('dark')} className={button} data-testid="map-light-dark-all"><Moon className="h-4 w-4 fill-current" />{t('All dark')}</button>
                <button type="button" onClick={() => onAll('bright')} className={button} data-testid="map-light-bright-all"><Sun className="h-4 w-4 fill-current" />{t('All bright')}</button>
            </div>
            <div className="flex flex-col gap-1 border-t pt-2.5">
                <button type="button" onClick={() => onTool(tool === 'lightPlace' ? 'move' : 'lightPlace')} aria-pressed={tool === 'lightPlace'} className={button} data-testid="map-light-place"
                    title={t('Click on the map to place a light source. Players do not see light sources.')}>
                    <Flame className="h-4 w-4" />{t('Place light source')}
                </button>
                <span className="text-xs text-muted-foreground">
                    {lights > 0 ? t('{{count}} light sources. Click one to switch it, change its radii or drag it.', { count: lights }) : t('Light sources only help in dark areas, within the sight range of a token.')}
                </span>
            </div>
        </div>
    );
}
