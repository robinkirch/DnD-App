'use client';

import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, GripVertical, Music, Play, Repeat, Square, Trash2, Upload, Volume2 } from 'lucide-react';
import { DEFAULT_SOUND_RADIUS, MAX_SOUND_BYTES, SOUND_RADIUS_MIN } from '@tavern/shared';
import type { SoundEmitter, SoundState } from '@tavern/shared/schemas';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { errorText } from '@/lib/api-error';
import { queryKeys } from '@/lib/queries';
import {
    createSoundEmitter, deleteSound, deleteSoundEmitter, playSound, stopSounds, updateSound, updateSoundEmitter, uploadSound, type SoundEmitterInput,
} from '@/lib/data-service';
import { cn } from '@/lib/utils';
import { MAP_LAYER, type MapOverlayView } from '@/components/map/map-canvas';
import { useSound, useSoundListener } from './sound-provider';

/**
 * Soundboard (DM) und Geräuschquellen auf der Karte.
 * - Quellen zeigt die Karte als Lautsprecher-Symbol; laufende senden Schallwellen bis zu ihrer Reichweite aus.
 * - Spieler sehen nur laufende Quellen (filtert der Server), der DM alle, mit Reichweite und Steuerung.
 */

/** Größe des Symbols am Bildschirm (px), unabhängig vom Zoom. */
const ICON_PX = 34;

/** Nach einer Änderung den Stand direkt übernehmen (die Antwort enthält alles). */
function useApplySoundState(campaignId: string) {
    const client = useQueryClient();
    return useCallback((state: SoundState) => client.setQueryData(queryKeys.sounds(campaignId), { ...state, receivedAt: Date.now() }), [client, campaignId]);
}

function useSoundAction(campaignId: string) {
    const { t } = useI18n();
    const { toast } = useToast();
    const apply = useApplySoundState(campaignId);
    const client = useQueryClient();
    return useCallback(async (action: () => Promise<SoundState | void>) => {
        try {
            const state = await action();
            if (state) apply(state);
            else await client.invalidateQueries({ queryKey: queryKeys.sounds(campaignId) });
            return true;
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
            return false;
        }
    }, [apply, client, campaignId, t, toast]);
}

// ----------------------------------------------------------------------------- Vorschau beim Ziehen eines Reglers

/** Werte, die der DM gerade am Regler zieht (Reichweite), bis der gespeicherte Stand da ist. */
type EmitterPreview = Record<string, { radius?: number }>;
let previewState: EmitterPreview = {};
const previewListeners = new Set<() => void>();
function setEmitterPreview(emitterId: string, patch: { radius?: number } | null) {
    const { [emitterId]: _old, ...rest } = previewState;
    previewState = patch ? { ...rest, [emitterId]: { ..._old, ...patch } } : rest;
    for (const listener of previewListeners) listener();
}
const subscribePreview = (listener: () => void) => { previewListeners.add(listener); return () => { previewListeners.delete(listener); }; };
const useEmitterPreview = () => useSyncExternalStore(subscribePreview, () => previewState, () => previewState);

/** Abstand zwischen zwei Zwischenständen eines Reglers an den Server (die anderen sehen ihn dann fast sofort). */
const LIVE_SEND_MS = 200;

// ----------------------------------------------------------------------------- Ebene auf der Karte

export function SoundEmitterLayer({ view, mapId, isDm, selectedId, onSelect, onMove, listener }: {
    view: MapOverlayView;
    mapId: string;
    isDm: boolean;
    selectedId: string | null;
    onSelect: (emitterId: string | null) => void;
    onMove: (emitterId: string, x: number, y: number) => void;
    /** Eigene Spielerfigur auf dieser Karte (Lage 0–1), sonst null = volle Lautstärke. */
    listener: { x: number; y: number } | null;
}) {
    const { t } = useI18n();
    const sound = useSound();
    useSoundListener({ mapId, x: listener?.x ?? null, y: listener?.y ?? null, aspect: view.width / Math.max(1, view.height) });
    const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
    const preview = useEmitterPreview();
    // Spieler sehen nur laufende Quellen (ein einmaliger Sound verschwindet nach seinem Ende)
    const emitters = (sound?.state?.emitters ?? []).filter(e => e.mapId === mapId && (isDm || e.playing));
    if (emitters.length === 0) return null;

    const down = (event: ReactPointerEvent<HTMLButtonElement>, emitter: SoundEmitter) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        if (!isDm) return;
        const el = event.currentTarget;
        el.setPointerCapture(event.pointerId);
        const start = { x: event.clientX, y: event.clientY };
        let moved = false;
        let last = { x: emitter.x, y: emitter.y };
        const move = (e: PointerEvent) => {
            if (!moved && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 4) return;
            moved = true;
            const p = view.toMap(e.clientX, e.clientY);
            last = { x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) };
            setDrag({ id: emitter.id, ...last });
        };
        const up = (e: PointerEvent) => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
            if (moved && e.type === 'pointerup') onMove(emitter.id, last.x, last.y);
            else if (!moved) onSelect(emitter.id === selectedId ? null : emitter.id);
            setDrag(null);
        };
        el.addEventListener('pointermove', move);
        el.addEventListener('pointerup', up);
        el.addEventListener('pointercancel', up);
    };

    return (
        // Für Spieler unter dem Nebel: Die Wellen kommen aus dem Nebel heraus, verdeckte Quellen bleiben verborgen
        <div className="pointer-events-none absolute inset-0" style={{ zIndex: view.belowFog ? MAP_LAYER.underFog : MAP_LAYER.overlay }} data-testid="map-sound-layer" data-below-fog={view.belowFog}>
            {emitters.map(emitter => {
                const pos = drag?.id === emitter.id ? drag : emitter;
                const reach = (preview[emitter.id]?.radius ?? emitter.radius) * view.width * 2;
                const selected = emitter.id === selectedId;
                const name = emitter.label || (isDm ? emitter.soundName : null) || t('Sound');
                return (
                    <div key={emitter.id} className="absolute h-0 w-0" style={{ left: `${pos.x * 100}%`, top: `${pos.y * 100}%` }}
                        data-testid="map-sound" data-playing={emitter.playing} data-sound-label={emitter.label ?? ''}>
                        {isDm && (
                            <span aria-hidden className={cn('tk-sound-reach', selected && 'is-selected')} style={{ width: reach, height: reach }} />
                        )}
                        {emitter.playing && (
                            <span aria-hidden className="tk-sound-waves" style={{ width: reach, height: reach }} data-testid="map-sound-waves">
                                <i /><i /><i />
                            </span>
                        )}
                        <div className="absolute left-0 top-0 h-0 w-0" style={{ transform: `scale(${1 / view.zoom})` }}>
                            <button type="button" data-marker title={name} aria-label={name} aria-pressed={isDm ? selected : undefined}
                                onPointerDown={e => down(e, emitter)}
                                onKeyDown={e => { if (isDm && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(emitter.id); } }}
                                tabIndex={isDm ? 0 : -1}
                                className={cn('tk-sound-icon pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2', emitter.playing && 'is-playing', selected && 'is-selected', isDm ? 'cursor-grab' : 'cursor-default')}
                                style={{ width: ICON_PX, height: ICON_PX }} data-testid="map-sound-icon">
                                <Volume2 className="h-[55%] w-[55%]" />
                            </button>
                            {emitter.label && (
                                <span className="pointer-events-none absolute left-0 top-[20px] -translate-x-1/2 whitespace-nowrap rounded bg-[#10202b]/85 px-1.5 text-xs font-semibold text-[#d9f2ff]">{emitter.label}</span>
                            )}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}

// ----------------------------------------------------------------------------- Seitenleiste: gewählte Quelle (DM)

export function SoundEmitterPanel({ campaignId, mapId, emitterId, onClose }: { campaignId: string; mapId: string; emitterId: string; onClose: () => void }) {
    const { t } = useI18n();
    const sound = useSound();
    const act = useSoundAction(campaignId);
    const emitter = sound?.state?.emitters.find(e => e.id === emitterId);
    const sounds = sound?.state?.sounds ?? [];
    const [label, setLabel] = useState<string | null>(null);
    // Zwischenstände beim Ziehen: sofort sichtbar (Vorschau), gedrosselt an den Server, ohne dessen Antwort zu übernehmen
    const liveSend = useRef<{ at: number; timer: ReturnType<typeof setTimeout> | null; input: SoundEmitterInput | null; inflight: Promise<unknown> }>({ at: 0, timer: null, input: null, inflight: Promise.resolve() });
    useEffect(() => () => { if (liveSend.current.timer) clearTimeout(liveSend.current.timer); setEmitterPreview(emitterId, null); }, [emitterId]);
    if (!emitter) return null;
    const change = (input: SoundEmitterInput) => act(() => updateSoundEmitter(campaignId, mapId, emitter.id, input));
    const flushLive = () => {
        const pending = liveSend.current;
        if (pending.timer) clearTimeout(pending.timer);
        pending.timer = null;
        if (!pending.input) return;
        const input = pending.input;
        pending.input = null;
        pending.at = Date.now();
        // Nacheinander, damit kein älterer Zwischenstand nach dem endgültigen Wert ankommt
        pending.inflight = pending.inflight.then(() => updateSoundEmitter(campaignId, mapId, emitter.id, input)).catch(() => undefined);
    };
    const live = (input: SoundEmitterInput) => {
        if (input.radius !== undefined) setEmitterPreview(emitter.id, { radius: input.radius });
        const pending = liveSend.current;
        pending.input = { ...pending.input, ...input };
        const wait = LIVE_SEND_MS - (Date.now() - pending.at);
        if (wait <= 0) flushLive();
        else if (!pending.timer) pending.timer = setTimeout(flushLive, wait);
    };
    const commit = (input: SoundEmitterInput) => {
        const pending = liveSend.current;
        if (pending.timer) clearTimeout(pending.timer);
        pending.timer = null;
        pending.input = null;
        pending.at = 0;
        void pending.inflight.then(() => change(input)).finally(() => setEmitterPreview(emitter.id, null));
    };
    const shownLabel = label ?? emitter.label ?? '';
    return (
        <div className="space-y-3 rounded-lg border bg-card p-3 shadow-sm" data-testid="sound-emitter-panel">
            <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-2 font-semibold"><Volume2 className="h-4 w-4" />{t('Sound source')}</h4>
                <button type="button" className="text-sm text-muted-foreground hover:underline" onClick={onClose}>{t('Close')}</button>
            </div>
            <Button className="w-full" variant={emitter.playing ? 'secondary' : 'default'} onClick={() => void change({ playing: !emitter.playing })} data-testid="sound-emitter-toggle">
                {emitter.playing ? <Square className="mr-2 h-4 w-4" /> : <Play className="mr-2 h-4 w-4" />}{emitter.playing ? t('Stop') : t('Play')}
            </Button>
            <label className="block text-xs font-semibold text-muted-foreground">{t('Label')}
                <Input value={shownLabel} maxLength={80} placeholder={t('Visible to players while it plays')} onChange={e => setLabel(e.target.value)}
                    onBlur={() => { if (label !== null && label !== (emitter.label ?? '')) void change({ label: label.trim() || null }); setLabel(null); }}
                    onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} data-testid="sound-emitter-label" />
            </label>
            <label className="block text-xs font-semibold text-muted-foreground">{t('Sound')}
                <select className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm" value={emitter.soundId} onChange={e => void change({ soundId: e.target.value })} data-testid="sound-emitter-sound">
                    {sounds.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
            </label>
            <RangeField label={t('Reach')} value={emitter.radius} min={SOUND_RADIUS_MIN} max={1} step={0.01} format={v => `${Math.round(v * 100)} %`}
                onLive={radius => live({ radius })} onCommit={radius => commit({ radius })} testId="sound-emitter-radius" />
            <RangeField label={t('Volume')} value={emitter.volume} min={0} max={1} step={0.05} format={v => `${Math.round(v * 100)} %`}
                onLive={volume => live({ volume })} onCommit={volume => commit({ volume })} testId="sound-emitter-volume" />
            <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={emitter.loop} onChange={e => void change({ loop: e.target.checked })} data-testid="sound-emitter-loop" />{t('Loop')}
            </label>
            <p className="text-xs text-muted-foreground">{t('Players hear it louder the closer their figure is. Without a figure on the map they hear it at full volume.')}</p>
            <Button variant="outline" className="w-full text-destructive" data-testid="sound-emitter-delete"
                onClick={() => void act(() => deleteSoundEmitter(campaignId, mapId, emitter.id)).then(ok => ok && onClose())}>
                <Trash2 className="mr-2 h-4 w-4" />{t('Remove from map')}
            </Button>
        </div>
    );
}

/** Schieberegler: `onLive` bei jeder Bewegung, `onCommit` beim Loslassen. */
function RangeField({ label, value, min, max, step, format, onLive, onCommit, testId }: {
    label: string; value: number; min: number; max: number; step: number; format: (v: number) => string;
    onLive?: (v: number) => void; onCommit: (v: number) => void; testId: string;
}) {
    const [draft, setDraft] = useState<number | null>(null);
    const shown = draft ?? value;
    const commit = () => { if (draft !== null && draft !== value) onCommit(draft); setDraft(null); };
    return (
        <label className="block text-xs font-semibold text-muted-foreground">
            <span className="flex justify-between">{label}<span>{format(shown)}</span></span>
            <input type="range" min={min} max={max} step={step} value={shown} onChange={e => { const v = Number(e.target.value); setDraft(v); onLive?.(v); }}
                onPointerUp={commit} onKeyUp={commit} onBlur={commit} className="w-full accent-primary" data-testid={testId} />
        </label>
    );
}

// ----------------------------------------------------------------------------- Soundboard (DM)

/** Dauer einer Audiodatei im Browser messen (null, wenn der Browser sie nicht lesen kann). */
function measureDuration(url: string): Promise<number | null> {
    return new Promise(resolve => {
        const audio = new Audio();
        const done = (value: number | null) => { clearTimeout(timer); audio.removeAttribute('src'); resolve(value); };
        const timer = setTimeout(() => done(null), 8000);
        audio.preload = 'metadata';
        audio.onloadedmetadata = () => done(Number.isFinite(audio.duration) ? Math.round(audio.duration * 1000) : null);
        audio.onerror = () => done(null);
        audio.src = url;
    });
}

const readDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
});

const formatDuration = (ms: number | null) => {
    if (ms === null) return '';
    const s = Math.round(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function Soundboard({ campaignId, mapId, onPlaceStart }: {
    campaignId: string;
    /** Karte, auf die gezogene Sounds gelegt werden. */
    mapId: string;
    /** Ziehen beginnt: `startDrag` aus dem Karten-Reiter (Geist + Abwurf auf der Karte). */
    onPlaceStart: (event: ReactPointerEvent<HTMLButtonElement>, icon: (size: number) => ReactNode, onDrop: (point: { x: number; y: number }) => void) => void;
}) {
    const { t } = useI18n();
    const { toast } = useToast();
    const sound = useSound();
    const act = useSoundAction(campaignId);
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const [open, setOpen] = useState(false);
    const [uploading, setUploading] = useState(false);
    const file = useRef<HTMLInputElement>(null);
    const state = sound?.state;
    const sounds = state?.sounds ?? [];
    const playing = state?.playbacks ?? [];
    const running = (state?.emitters ?? []).filter(e => e.playing).length;

    const upload = async (files: FileList | null) => {
        if (!files?.length) return;
        setUploading(true);
        try {
            for (const f of Array.from(files)) {
                if (f.size > MAX_SOUND_BYTES) {
                    toast({ title: t('File too large'), description: t('An audio file can be at most {{mb}} MB.', { mb: Math.round(MAX_SOUND_BYTES / 1024 / 1024) }), variant: 'destructive' });
                    continue;
                }
                const objectUrl = URL.createObjectURL(f);
                const durationMs = await measureDuration(objectUrl);
                URL.revokeObjectURL(objectUrl);
                const dataUrl = await readDataUrl(f);
                const name = f.name.replace(/\.[^.]+$/, '').slice(0, 80) || t('Sound');
                await act(() => uploadSound(campaignId, { name, file: dataUrl, durationMs }));
            }
        } finally {
            setUploading(false);
            if (file.current) file.current.value = '';
        }
    };

    const place = (soundId: string, point: { x: number; y: number }) =>
        act(() => createSoundEmitter(campaignId, mapId, { soundId, x: point.x, y: point.y, radius: DEFAULT_SOUND_RADIUS, playing: true }));

    const removeSound = (id: string, name: string) => showConfirm(
        t('Delete sound?'),
        t('"{{name}}" will also be removed from all maps.', { name }),
        t('Sound deleted'),
        async () => { await deleteSound(campaignId, id); await act(async () => undefined); },
    );

    const button = 'flex h-8 items-center gap-1.5 rounded-md border px-2 text-sm hover:border-primary';
    return (
        <div className="rounded-lg border bg-card px-2 py-1.5" data-testid="soundboard" data-tour="map-sound">
            <div className="flex flex-wrap items-center gap-2">
                <button type="button" className={cn(button, open && 'border-primary')} onClick={() => setOpen(!open)} aria-expanded={open} data-testid="soundboard-toggle">
                    <Music className="h-4 w-4" />{t('Soundboard')}{open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                {(playing.length > 0 || running > 0) && (
                    <button type="button" className={cn(button, 'text-destructive')} onClick={() => void act(() => stopSounds(campaignId, { all: true }))} data-testid="soundboard-stop-all">
                        <Square className="h-4 w-4" />{t('Stop all')}
                    </button>
                )}
            </div>
            {open && (
                <div className="mt-2 w-72 max-w-full space-y-2">
                    <input ref={file} type="file" accept="audio/*,.mp3,.ogg,.wav,.webm,.m4a,.flac" multiple hidden onChange={e => void upload(e.target.files)} data-testid="soundboard-file" />
                    <Button size="sm" variant="outline" className="w-full" disabled={uploading} onClick={() => file.current?.click()} data-testid="soundboard-upload">
                        <Upload className="mr-2 h-4 w-4" />{uploading ? t('Uploading…') : t('Upload sounds')}
                    </Button>
                    {sounds.length === 0 && <p className="text-sm text-muted-foreground">{t('No sounds yet. Upload MP3, OGG, WAV, M4A or FLAC files (up to 10 MB each).')}</p>}
                    {sounds.length > 0 && <p className="text-xs text-muted-foreground">{t('Play for everyone, or drag a sound onto the map to place a sound source.')}</p>}
                    <ul className="max-h-72 space-y-1 overflow-y-auto">
                        {sounds.map(s => {
                            const live = playing.filter(p => p.soundId === s.id);
                            return (
                                <li key={s.id} className="flex items-center gap-1 rounded-md border px-1 py-0.5" data-testid="soundboard-sound" data-sound-name={s.name}>
                                    <button type="button" title={t('Drag onto the map')} aria-label={t('Drag onto the map')} data-testid="soundboard-drag"
                                        className="flex h-7 w-6 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground hover:text-foreground"
                                        onPointerDown={e => onPlaceStart(e, size => <span className="tk-sound-icon is-playing" style={{ width: Math.max(28, size * 0.8), height: Math.max(28, size * 0.8) }}><Volume2 className="h-[55%] w-[55%]" /></span>, point => void place(s.id, point))}>
                                        <GripVertical className="h-4 w-4" />
                                    </button>
                                    <span className="min-w-0 flex-1 truncate text-sm" title={s.name}>{s.name}</span>
                                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{formatDuration(s.durationMs)}</span>
                                    <button type="button" title={t('Loop')} aria-label={t('Loop')} aria-pressed={s.loop} data-testid="soundboard-loop"
                                        className={cn('flex h-7 w-7 items-center justify-center rounded', s.loop ? 'text-primary' : 'text-muted-foreground')}
                                        onClick={() => void act(() => updateSound(campaignId, s.id, { loop: !s.loop }))}><Repeat className="h-4 w-4" /></button>
                                    {live.length > 0 ? (
                                        <button type="button" title={t('Stop')} aria-label={t('Stop')} data-testid="soundboard-stop"
                                            className="flex h-7 w-7 items-center justify-center rounded bg-primary text-primary-foreground"
                                            onClick={() => void act(async () => { let last: SoundState | undefined; for (const p of live) last = await stopSounds(campaignId, { playbackId: p.id }); return last; })}>
                                            <Square className="h-3.5 w-3.5" />
                                        </button>
                                    ) : (
                                        <button type="button" title={t('Play for everyone')} aria-label={t('Play for everyone')} data-testid="soundboard-play"
                                            className="flex h-7 w-7 items-center justify-center rounded hover:bg-muted"
                                            onClick={() => void act(() => playSound(campaignId, s.id))}><Play className="h-4 w-4" /></button>
                                    )}
                                    <button type="button" title={t('Delete')} aria-label={t('Delete')} data-testid="soundboard-delete"
                                        className="flex h-7 w-7 items-center justify-center rounded text-muted-foreground hover:text-destructive"
                                        onClick={() => removeSound(s.id, s.name)}><Trash2 className="h-4 w-4" /></button>
                                </li>
                            );
                        })}
                    </ul>
                    {state && state.usedBytes > 0 && (
                        <p className="text-right text-xs text-muted-foreground" data-testid="soundboard-usage">{t('{{used}} MB of 250 MB used', { used: (state.usedBytes / 1024 / 1024).toFixed(1) })}</p>
                    )}
                </div>
            )}
            {confirmDialog}
        </div>
    );
}

/** Geräuschquelle verschieben (DM, nach dem Loslassen). */
export function useEmitterMove(campaignId: string, mapId: string) {
    const act = useSoundAction(campaignId);
    return useCallback((emitterId: string, x: number, y: number) => void act(() => updateSoundEmitter(campaignId, mapId, emitterId, { x, y })), [act, campaignId, mapId]);
}
