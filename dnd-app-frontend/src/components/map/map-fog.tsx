'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Brush, CloudFog, Eraser, Palette, Square, SquareDashed } from 'lucide-react';
import { MAX_STROKE_POINTS, type FogStyle } from '@tavern/shared';
import type { MapFog, MapFogInput, MapInfo } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { getMapFog, paintMapFog } from '@/lib/data-service';
import { cn } from '@/lib/utils';
import type { MapTool } from './drawing';
import { FogStylePanel } from './player-fog';

/** Kriegsnebel für die DM-Ansicht: letzter Serverstand und eigene, noch nicht bestätigte Änderungen darüber. */
export interface FogState { image: HTMLImageElement | null; ops: MapFogInput[] }

const FOG_COLOR = 'rgb(107,110,116)';
/** Längste Kante der Nebel-Zeichenfläche (wie die Maske auf dem Server). */
const FOG_EDGE = 1024;
const EDGE_COLOR = '#f4e8cb';
const EDGE_PX = 2;

async function decode(fog: MapFog): Promise<HTMLImageElement> {
    const image = new Image();
    image.src = fog.image;
    await image.decode();
    return image;
}

interface Base { mapId: string; version: number; image: HTMLImageElement }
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
        const image = await decode(fog);
        if (current.current !== id) return;
        setBase(prev => (prev?.mapId === id && prev.version > fog.version ? prev : { mapId: id, version: fog.version, image }));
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
        ? { image: base?.mapId === mapId ? base.image : null, ops: ops.filter(o => o.mapId === mapId).map(o => o.input) }
        : null;
    return { fog, paint };
}

/** Nebel auf der Karte des DM: halb durchsichtig mit klarer Grenzlinie, damit er sieht, was darunter liegt und wo der Nebel endet. */
export function FogLayer({ fog, live, width, height }: { fog: FogState; live: MapFogInput | null; width: number; height: number }) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const buffer = useRef<HTMLCanvasElement | null>(null);
    const scale = FOG_EDGE / Math.max(width, height);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));

    useEffect(() => {
        const target = canvas.current?.getContext('2d');
        const shape = (buffer.current ??= document.createElement('canvas'));
        shape.width = w;
        shape.height = h;
        const ctx = shape.getContext('2d');
        if (!target || !ctx) return;
        if (fog.image) ctx.drawImage(fog.image, 0, 0, w, h);
        ctx.fillStyle = ctx.strokeStyle = FOG_COLOR;
        ctx.lineCap = ctx.lineJoin = 'round';
        for (const op of live ? [...fog.ops, live] : fog.ops) {
            ctx.globalCompositeOperation = op.mode === 'cover' ? 'source-over' : 'destination-out';
            if (op.all) { ctx.fillRect(0, 0, w, h); continue; }
            const points = op.points ?? [];
            ctx.lineWidth = (op.width ?? 0) * w;
            ctx.beginPath();
            ctx.moveTo(points[0] * w, points[1] * h);
            for (let i = 2; i + 1 < points.length; i += 2) ctx.lineTo(points[i] * w, points[i + 1] * h);
            ctx.lineTo(points[points.length - 2] * w + 0.1, points[points.length - 1] * h);
            ctx.stroke();
        }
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
        target.globalCompositeOperation = 'source-over';
        target.globalAlpha = 0.6;
        target.drawImage(shape, 0, 0);
    });

    return <canvas ref={canvas} width={w} height={h} className="pointer-events-none absolute inset-0 h-full w-full" style={{ zIndex: 1 }} data-testid="map-fog" data-ready={!!fog.image} />;
}

/** Werkzeuge für den Kriegsnebel (nur DM). */
export function FogToolbar({ enabled, onToggle, tool, onTool, brush, onBrush, onAll, style, image, onStyle }: {
    enabled: boolean;
    onToggle: () => void;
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
}) {
    const { t } = useI18n();
    const [styling, setStyling] = useState(false);
    const button = 'flex h-8 items-center gap-1.5 rounded-md border px-2 text-sm hover:border-primary';
    const active = 'border-primary bg-primary text-primary-foreground';
    return (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-2 py-1.5" role="toolbar" aria-label={t('Fog of war')} data-testid="map-fog-toolbar">
            <button type="button" onClick={onToggle} aria-pressed={enabled} className={cn(button, enabled && active)} data-testid="map-fog-toggle">
                <CloudFog className="h-4 w-4" />{t('Fog of war')}
            </button>
            {enabled && (
                <>
                    <button type="button" onClick={() => onTool('fogReveal')} aria-pressed={tool === 'fogReveal'} className={cn(button, tool === 'fogReveal' && active)} data-testid="map-fog-reveal">
                        <Eraser className="h-4 w-4" />{t('Reveal')}
                    </button>
                    <button type="button" onClick={() => onTool('fogCover')} aria-pressed={tool === 'fogCover'} className={cn(button, tool === 'fogCover' && active)} data-testid="map-fog-cover">
                        <Brush className="h-4 w-4" />{t('Cover')}
                    </button>
                    <label className="flex items-center gap-2 text-sm">
                        {t('Brush')}
                        <input type="range" min={1} max={40} step={1} value={Math.round(brush * 100)} onChange={e => onBrush(Number(e.target.value) / 100)} className="w-24 accent-primary" data-testid="map-fog-brush" />
                    </label>
                    <button type="button" onClick={() => setStyling(open => !open)} aria-expanded={styling} className={cn(button, styling && 'border-primary')} data-testid="map-fog-style">
                        <Palette className="h-4 w-4" />{t('Appearance')}
                    </button>
                    <div className="ml-auto flex gap-1">
                        <button type="button" onClick={() => onAll('reveal')} className={button} data-testid="map-fog-reveal-all"><SquareDashed className="h-4 w-4" />{t('Reveal all')}</button>
                        <button type="button" onClick={() => onAll('cover')} className={button} data-testid="map-fog-cover-all"><Square className="h-4 w-4 fill-current" />{t('Cover all')}</button>
                    </div>
                    {styling && <FogStylePanel style={style} image={image} onSave={onStyle} />}
                </>
            )}
        </div>
    );
}
