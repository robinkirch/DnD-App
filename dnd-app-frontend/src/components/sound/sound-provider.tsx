'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { emitterGain, soundStillPlaying } from '@tavern/shared';
import type { SoundEmitter, SoundPlayback } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { useSoundState } from '@/lib/queries';
import type { SoundStateWithClock } from '@/lib/data-service';
import { logger } from '@/lib/logger';
import { cn } from '@/lib/utils';

/**
 * Wiedergabe von Soundboard und Geräuschquellen für alle (Regeln: `@tavern/shared` → `sounds.ts`).
 * - Soundboard-Wiedergaben hört man überall, wo der Provider steht (Kampagnenseite, Kartentisch).
 * - Geräuschquellen nur, solange man die Karte ansieht (`useSoundListener` aus der Karten-Ebene). Lautstärke nach dem
 *   Abstand der eigenen Spielerfigur (`emitterGain`), ohne eigene Figur (oder als DM) volle Lautstärke.
 * - Gleichlauf: Startzeit vom Server, eigene Uhr über `now`/`receivedAt` ausgeglichen; Schleifen springen an die passende Stelle.
 * - Browser blockieren Ton ohne vorherigen Klick: dann zeigt der Knopf „Ton aktivieren“, jeder Klick auf der Seite holt es nach.
 * - Lautstärke und Stumm je Person in `localStorage` (`tavern-sound`).
 * - Einmalige Sounds enden von selbst: Nach ihrer Länge gelten Quellen als aus und Wiedergaben als beendet (`soundStillPlaying`,
 *   wie der Server beim nächsten Lesen), ohne auf eine neue Abfrage zu warten.
 */
const log = logger.scope('sound');
const STORAGE_KEY = 'tavern-sound';

export interface SoundListener { mapId: string; x: number | null; y: number | null; aspect: number }

interface SoundContextValue {
    state: SoundStateWithClock | undefined;
    /** Server-Zeit jetzt (ms). */
    serverNow: () => number;
    setListener: (owner: string, listener: SoundListener | null) => void;
    volume: number;
    muted: boolean;
    setVolume: (volume: number) => void;
    setMuted: (muted: boolean) => void;
    blocked: boolean;
    unlock: () => void;
    /** Läuft gerade etwas, das man hört? */
    audible: boolean;
}

const SoundContext = createContext<SoundContextValue | null>(null);
export const useSound = () => useContext(SoundContext);

/** Meldet die Lage des Hörers auf einer Karte (null = keine Karte offen). */
export function useSoundListener(listener: SoundListener | null) {
    const ctx = useSound();
    const owner = useRef(`l${Math.random().toString(36).slice(2)}`).current;
    const set = ctx?.setListener;
    const key = listener ? `${listener.mapId}|${listener.x}|${listener.y}|${listener.aspect.toFixed(3)}` : '';
    useEffect(() => {
        if (!set) return;
        set(owner, listener);
        return () => set(owner, null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [set, owner, key]);
}

interface Source { key: string; url: string; loop: boolean; durationMs: number | null; startedAt: number; volume: number }

function readSettings(): { volume: number; muted: boolean } {
    try {
        const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
        return { volume: typeof raw.volume === 'number' ? Math.min(1, Math.max(0, raw.volume)) : 0.8, muted: raw.muted === true };
    } catch {
        return { volume: 0.8, muted: false };
    }
}

/** Was gerade zu hören ist: alle Soundboard-Wiedergaben und die laufenden Quellen der angesehenen Karte. */
function activeSources(state: SoundStateWithClock | undefined, listeners: SoundListener[]): Source[] {
    if (!state) return [];
    const sources: Source[] = state.playbacks.map((p: SoundPlayback) => ({
        key: `p:${p.id}`, url: p.url, loop: p.loop, durationMs: p.durationMs, startedAt: p.startedAt, volume: p.volume,
    }));
    for (const e of state.emitters as SoundEmitter[]) {
        if (!e.playing || !e.url || e.startedAt === null) continue;
        let gain = 0;
        for (const l of listeners) {
            if (l.mapId !== e.mapId) continue;
            // Abstand in Kartenbreiten (y ist ein Anteil der Höhe)
            const distance = l.x === null || l.y === null ? null : Math.hypot(e.x - l.x, (e.y - l.y) / (l.aspect || 1));
            gain = Math.max(gain, emitterGain(distance, e.radius));
        }
        if (gain > 0) sources.push({ key: `e:${e.id}:${e.startedAt}`, url: e.url, loop: e.loop, durationMs: e.durationMs, startedAt: e.startedAt, volume: e.volume * gain });
    }
    return sources;
}

/** `silent`: Stand für die Karte (Wellen der Geräuschquellen), aber keine Wiedergabe (Spielersicht des DMs). */
export function SoundProvider({ campaignId, enabled = true, silent = false, children }: { campaignId: string; enabled?: boolean; silent?: boolean; children: ReactNode }) {
    const { data: loaded } = useSoundState(campaignId, enabled);
    const [listeners, setListeners] = useState<Record<string, SoundListener>>({});
    const [settings, setSettings] = useState(() => (typeof window === 'undefined' ? { volume: 0.8, muted: false } : readSettings()));
    const [blocked, setBlocked] = useState(false);
    const audios = useRef(new Map<string, HTMLAudioElement>());

    const offset = loaded ? loaded.now - loaded.receivedAt : 0;
    const serverNow = useCallback(() => Date.now() + offset, [offset]);

    // Abgelaufene einmalige Sounds beenden (neu rechnen, sobald der nächste abläuft)
    const [tick, setTick] = useState(0);
    const state = useMemo(() => {
        if (!loaded) return loaded;
        const now = Date.now() + offset;
        return {
            ...loaded,
            playbacks: loaded.playbacks.filter(p => soundStillPlaying(p.startedAt, p.loop, p.durationMs, now)),
            emitters: loaded.emitters.map(e => (e.playing && !soundStillPlaying(e.startedAt, e.loop, e.durationMs, now) ? { ...e, playing: false } : e)),
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [loaded, offset, tick]);
    useEffect(() => {
        if (!state) return;
        const ends = [...state.playbacks, ...state.emitters.filter(e => e.playing)]
            .filter(s => !s.loop && s.startedAt !== null && s.durationMs !== null)
            .map(s => s.startedAt! + s.durationMs! + 1_000);
        if (ends.length === 0) return;
        const wait = Math.max(50, Math.min(...ends) - (Date.now() + offset) + 50);
        const timer = setTimeout(() => setTick(n => n + 1), Math.min(wait, 2_147_000_000));
        return () => clearTimeout(timer);
    }, [state, offset]);

    const setListener = useCallback((owner: string, listener: SoundListener | null) => {
        setListeners(current => {
            if (!listener) {
                if (!(owner in current)) return current;
                const { [owner]: _, ...rest } = current;
                return rest;
            }
            return { ...current, [owner]: listener };
        });
    }, []);

    const saveSettings = useCallback((next: { volume: number; muted: boolean }) => {
        setSettings(next);
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* privat: egal */ }
    }, []);

    const sources = useMemo(() => (silent ? [] : activeSources(state, Object.values(listeners))), [silent, state, listeners]);

    const start = useCallback((audio: HTMLAudioElement) => {
        audio.play().then(() => setBlocked(false)).catch((error: unknown) => {
            if ((error as { name?: string })?.name === 'NotAllowedError') setBlocked(true);
            else if ((error as { name?: string })?.name !== 'AbortError') log.warn('Wiedergabe fehlgeschlagen', { error: String(error) });
        });
    }, []);

    // Quellen anlegen, an die richtige Stelle springen, Beendete entfernen
    useEffect(() => {
        const wanted = new Map(sources.map(s => [s.key, s]));
        for (const [key, audio] of audios.current) {
            if (wanted.has(key)) continue;
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
            audios.current.delete(key);
        }
        for (const source of sources) {
            if (audios.current.has(source.key)) continue;
            const elapsed = Math.max(0, serverNow() - source.startedAt) / 1000;
            if (!source.loop && source.durationMs !== null && elapsed * 1000 > source.durationMs) continue; // schon vorbei
            const audio = new Audio();
            audio.preload = 'auto';
            audio.loop = source.loop;
            audio.src = source.url;
            const seek = () => {
                const now = Math.max(0, serverNow() - source.startedAt) / 1000;
                const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null;
                if (duration === null) return;
                if (!source.loop && now >= duration) { audio.pause(); return; }
                const target = source.loop ? now % duration : now;
                if (target > 0.25) audio.currentTime = target;
            };
            audio.addEventListener('loadedmetadata', seek, { once: true });
            audio.addEventListener('error', () => log.warn('Sound nicht ladbar', { key: source.key }), { once: true });
            audios.current.set(source.key, audio);
            start(audio);
        }
    }, [sources, serverNow, start]);

    // Nichts mehr zu hören → auch nichts mehr freizuschalten
    useEffect(() => { if (sources.length === 0) setBlocked(false); }, [sources.length]);

    // Lautstärke laufend anpassen (Abstand, eigener Regler)
    useEffect(() => {
        for (const source of sources) {
            const audio = audios.current.get(source.key);
            if (audio) audio.volume = settings.muted ? 0 : Math.min(1, Math.max(0, source.volume * settings.volume));
        }
    }, [sources, settings]);

    // Beim Verlassen alles anhalten
    useEffect(() => () => {
        for (const audio of audios.current.values()) audio.pause();
        audios.current.clear();
    }, []);

    const unlock = useCallback(() => {
        for (const audio of audios.current.values()) if (audio.paused) start(audio);
    }, [start]);

    // Jeder Klick auf der Seite holt blockierten Ton nach
    useEffect(() => {
        if (!blocked) return;
        const retry = () => unlock();
        document.addEventListener('pointerdown', retry, { capture: true });
        document.addEventListener('keydown', retry, { capture: true });
        return () => {
            document.removeEventListener('pointerdown', retry, { capture: true });
            document.removeEventListener('keydown', retry, { capture: true });
        };
    }, [blocked, unlock]);

    const value = useMemo<SoundContextValue>(() => ({
        state, serverNow, setListener,
        volume: settings.volume, muted: settings.muted,
        setVolume: volume => saveSettings({ ...settings, volume, muted: volume > 0 ? false : settings.muted }),
        setMuted: muted => saveSettings({ ...settings, muted }),
        blocked, unlock, audible: sources.length > 0,
    }), [state, serverNow, setListener, settings, saveSettings, blocked, unlock, sources.length]);

    return <SoundContext.Provider value={value}>{children}</SoundContext.Provider>;
}

/** Lautstärke, Stumm und „Ton aktivieren“ (für alle). `floating` = unten neben dem Würfelknopf, nur solange etwas läuft. */
export function SoundControl({ floating = false, className }: { floating?: boolean; className?: string }) {
    const { t } = useI18n();
    const sound = useSound();
    const [open, setOpen] = useState(false);
    const box = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (!open) return;
        const close = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
        document.addEventListener('pointerdown', close);
        return () => document.removeEventListener('pointerdown', close);
    }, [open]);
    if (!sound || (floating && !sound.audible && !sound.blocked)) return null;
    const silent = sound.muted || sound.volume === 0;
    const label = sound.blocked ? t('Enable sound') : t('Volume');
    return (
        <div ref={box} className={cn('relative', floating && 'fixed bottom-4 left-20 z-[64]', className)} data-testid="sound-control" data-blocked={sound.blocked} data-audible={sound.audible}>
            <button type="button" onClick={() => { if (sound.blocked) sound.unlock(); setOpen(!open); }} aria-label={label} title={label} aria-expanded={open}
                className={cn('relative flex h-9 min-w-9 items-center justify-center gap-1 text-sm font-semibold',
                    floating ? 'rounded-full border bg-card px-2.5 text-foreground shadow hover:border-primary' : 'rounded-md px-2 hover:bg-black/10',
                    sound.blocked && 'rounded-full border border-amber-500 bg-amber-100 text-amber-900')}>
                {silent ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
                {sound.blocked && <span>{t('Enable sound')}</span>}
                {sound.audible && !silent && !sound.blocked && <span className="tk-sound-dot" aria-hidden />}
            </button>
            {open && (
                <div className={cn('absolute z-50 w-56 rounded-lg border border-[#a67b49] bg-[#f6e3bd] p-3 text-[#3b2414] shadow-xl', floating ? 'bottom-11 left-0' : 'right-0 top-11')} data-testid="sound-control-panel">
                    <label className="mb-1 block text-sm font-semibold" htmlFor="sound-volume">{t('Volume')}</label>
                    <input id="sound-volume" type="range" min={0} max={1} step={0.05} value={sound.muted ? 0 : sound.volume}
                        onChange={e => sound.setVolume(Number(e.target.value))} className="w-full accent-[#8a2433]" data-testid="sound-volume" />
                    <button type="button" aria-pressed={sound.muted} onClick={() => sound.setMuted(!sound.muted)} data-testid="sound-mute"
                        className="mt-2 flex w-full items-center justify-center gap-2 rounded-md border border-[#a67b49] px-2 py-1.5 text-sm font-semibold hover:bg-black/10">
                        {sound.muted ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}{sound.muted ? t('Turn sound on') : t('Turn sound off')}
                    </button>
                </div>
            )}
        </div>
    );
}
