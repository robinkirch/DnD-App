'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { EyeOff } from 'lucide-react';
import { MAX_SHOWN_DICE } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { useInvalidate, queryKeys } from '@/lib/queries';
import { getRollAnimation, getRollFeed, uploadRollAnimation, type RollRecord } from '@/lib/data-service';
import { thumbnailUrl } from '@/lib/image-url';
import { handleImageError } from '@/lib/image-expiry';
import { logger } from '@/lib/logger';
import { cn } from '@/lib/utils';
import { playerColor } from './dice-faces';
import { useDiceView, type DicePlace, type DiceView } from './dice-view';
import { DiceWindow } from './dice-window';
import type { RollAudience } from './roll-audience';
import { RollBreakdown } from './roll-breakdown';
import type { Dice3D } from './dice-3d';

const log = logger.scope('dice');

/** Abfrage neuer Würfe (bis die Live-Updates per Server-Sent Events kommen). */
const FEED_INTERVAL_MS = 1500;
/** Ältere Würfe (z. B. nach längerer Abwesenheit des Tabs) werden nicht mehr abgespielt. */
const MAX_REPLAY_AGE_MS = 60_000;
/** So lange warten andere auf die Aufzeichnung des Würfelnden, danach würfeln sie selbst (gleiche Werte). */
const RECORDING_WAIT_MS = 3000;
const HOLD_MS = 3000;
const HOLD_BUSY_MS = 1300;
const FADE_MS = 400;
const CANVAS_ID = 'tk-dice-canvas';

interface DiceOverlayApi {
    /** Eigenen Wurf sofort zeigen (kommt sonst erst mit der nächsten Abfrage). */
    show: (roll: RollRecord) => void;
    place: DicePlace;
    /** Wer die eigenen Würfe sieht; gilt für alle Würfe der Seite, nach dem Neuladen wieder „alle“. */
    audience: RollAudience;
    setAudience: (audience: RollAudience) => void;
}

const DiceOverlayContext = createContext<DiceOverlayApi | null>(null);

/** `null` außerhalb der Kampagnenseite – dann zeigt der Aufrufer z. B. einen Toast. */
export const useDiceOverlay = () => useContext(DiceOverlayContext);

type Engine = { status: 'loading' } | { status: 'ready'; dice: Dice3D } | { status: 'failed' };

/**
 * Würfel-Ebene der Kampagnenseite: ein Fenster oder eine unsichtbare Fläche über dem ganzen Bildschirm (klickt durch), worin die Würfe
 * **aller** Mitglieder als 3D-Würfel (`@robinkirch/dice-box`) nacheinander rollen – in der Reihenfolge des Servers.
 * Der Server würfelt; der Würfelnde simuliert die Physik mit den Server-Werten (Symmetrie-Drehung, siehe `dice-3d.ts`) und
 * lädt die Aufzeichnung hoch, alle anderen spielen sie ab (oder würfeln selbst mit denselben Werten, falls sie fehlt).
 * Fenster oder Bildschirm stellt jeder für sich ein (`dice-view.tsx`); wer eine andere Würfelgröße hat als der Würfelnde, würfelt selbst.
 * Das Fenster öffnet sich beim Wurf und zeigt ihn bis zum nächsten; auf schmalen Bildschirmen schließt es sich danach selbst.
 */
export function DiceOverlayProvider({ campaignId, place = 'campaign', children }: { campaignId: string; place?: DicePlace; children: ReactNode }) {
    const invalidate = useInvalidate();
    const [queue, setQueue] = useState<{ roll: RollRecord }[]>([]);
    // Eigene Würfe. Die Abfrage kann einen Wurf vor der Antwort auf das Würfeln liefern, deshalb nicht in der Warteschlange gemerkt
    const ownRolls = useRef(new Set<string>());
    const [engine, setEngine] = useState<Engine>({ status: 'loading' });
    const windowed = useDiceView(place) === 'window';
    const viewRef = useRef<DiceView>('window');
    viewRef.current = windowed ? 'window' : 'screen';
    const [audience, setAudience] = useState<RollAudience>('all');
    const [open, setOpen] = useState(false);
    const [last, setLast] = useState<RollRecord | null>(null);
    const seen = useRef(new Set<string>());
    // Genau ein Ablauf je Wurf – per Ref, nicht über Effekt-Aufräumen (StrictMode führt Effekte in der Entwicklung doppelt aus)
    const playing = useRef<string | null>(null);

    // 3D-Würfel laden (Babylon erst hier, nur auf der Kampagnenseite)
    useEffect(() => {
        let cancelled = false;
        let created: Dice3D | null = null;
        import('./dice-3d')
            .then(({ Dice3D }) => Dice3D.create(`#${CANVAS_ID}`, viewRef.current))
            .then(dice => {
                created = dice;
                if (cancelled) void dice.destroy();
                else setEngine({ status: 'ready', dice });
            })
            .catch(error => { log.warn('3D-Würfel nicht verfügbar – nur Ergebnis', { error }); if (!cancelled) setEngine({ status: 'failed' }); });
        return () => { cancelled = true; if (created) void created.destroy(); };
    }, []);

    const enqueue = useCallback((rolls: RollRecord[], fresh: (roll: RollRecord) => boolean = () => true) => {
        const next = rolls.filter(roll => !seen.current.has(roll.id));
        if (next.length === 0) return;
        for (const roll of next) seen.current.add(roll.id);
        const shown = next.filter(fresh);
        // Wartende Würfe in Server-Reihenfolge (alle sehen dieselbe Abfolge); ein bereits rollender Wurf bleibt vorne
        if (shown.length > 0) setQueue(list => {
            const [playingNow, ...waiting] = list;
            const merged = [...waiting, ...shown.map(roll => ({ roll }))].sort((a, b) => a.roll.seq - b.roll.seq);
            return playingNow && playing.current === playingNow.roll.id ? [playingNow, ...merged] : [...(playingNow ? [playingNow] : []), ...merged].sort((a, b) => a.roll.seq - b.roll.seq);
        });
    }, []);

    // Abfrage: zuerst der aktuelle Stand (keine alten Würfe), danach alles Neue
    useEffect(() => {
        let cursor: number | undefined;
        let stopped = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const tick = async () => {
            if (stopped) return;
            if (!document.hidden) {
                try {
                    const feed = await getRollFeed(campaignId, cursor);
                    if (stopped) return;
                    if (cursor !== undefined && feed.rolls.length > 0) {
                        const now = Date.now();
                        enqueue(feed.rolls, roll => now - roll.createdAt < MAX_REPLAY_AGE_MS);
                        void invalidate(queryKeys.rolls(campaignId));
                    }
                    cursor = feed.cursor;
                } catch (error) {
                    log.debug('Feed nicht erreichbar', { error });
                }
            }
            if (!stopped) timer = setTimeout(tick, FEED_INTERVAL_MS);
        };
        void tick();
        return () => { stopped = true; if (timer) clearTimeout(timer); };
    }, [campaignId, enqueue, invalidate]);

    // Eigener Wurf: sofort zeigen und „Letzte Würfe“ neu laden (gilt für Bogen, Ausrüstung und den Würfel-Knopf)
    const api = useMemo<DiceOverlayApi>(() => ({
        show: roll => { ownRolls.current.add(roll.id); enqueue([roll]); void invalidate(queryKeys.rolls(campaignId)); },
        place, audience, setAudience,
    }), [enqueue, invalidate, campaignId, place, audience]);
    useEffect(() => { if (engine.status === 'ready') void engine.dice.setView(windowed ? 'window' : 'screen').catch(error => log.warn('Würfelgröße nicht geändert', { error })); }, [engine, windowed]);
    const current = queue[0] ?? null;
    const [playback, setPlayback] = useState<{ id: string; phase: Phase; source: Source }>({ id: '', phase: 'rolling', source: 'none' });
    const queueRef = useRef(queue);
    queueRef.current = queue;

    useEffect(() => {
        if (!current || engine.status === 'loading' || playing.current === current.roll.id) return;
        const { roll } = current;
        const dice = engine.status === 'ready' ? engine.dice : null;
        playing.current = roll.id;
        setLast(roll);
        setOpen(true);
        setPlayback({ id: roll.id, phase: 'rolling', source: 'none' });
        void (async () => {
            const source = await playRoll(campaignId, roll, () => ownRolls.current.has(roll.id), dice);
            setPlayback({ id: roll.id, phase: 'rest', source });
            await wait(queueRef.current.length > 1 ? HOLD_BUSY_MS : HOLD_MS);
            setPlayback({ id: roll.id, phase: 'fade', source });
            if (viewRef.current === 'screen') {
                const canvas = document.getElementById(CANVAS_ID);
                if (canvas) canvas.style.opacity = '0';
                await wait(FADE_MS);
                await dice?.clear().catch(() => undefined);
                if (canvas) canvas.style.opacity = '1';
            } else if (window.innerWidth < 640 && queueRef.current.length <= 1) setOpen(false);
            playing.current = null;
            setQueue(list => (list[0]?.roll.id === roll.id ? list.slice(1) : list));
        })();
    }, [current, engine, campaignId]);

    return (
        <DiceOverlayContext.Provider value={api}>
            {children}
            <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden" aria-live="polite" data-testid="dice-overlay"
                data-queue={queue.length} data-engine={engine.status}>
                <style>{`#${CANVAS_ID} canvas { pointer-events: none !important; }`}</style>
                <DiceWindow windowed={windowed} open={open} onClose={() => setOpen(false)}
                    bar={last && <WindowBar roll={last} current={current?.roll.id === last.id} phase={playback.phase} source={playback.source} />}
                    footer={last && (playback.id !== last.id || playback.phase !== 'rolling') && <RollDetails roll={last} />}>
                    <div id={CANVAS_ID} className="absolute inset-0 transition-opacity duration-300" />
                </DiceWindow>
                {!windowed && current && playback.id === current.roll.id && <RollPlayback roll={current.roll} phase={playback.phase} source={playback.source} />}
            </div>
        </DiceOverlayContext.Provider>
    );
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Aufzeichnung des Würfelnden holen (kommt meist wenige hundert Millisekunden nach dem Wurf). */
async function fetchRecording(campaignId: string, rollId: string, isOwn: () => boolean): Promise<string | null> {
    const until = Date.now() + RECORDING_WAIT_MS;
    while (Date.now() < until && !isOwn()) {
        try {
            const recording = await getRollAnimation(campaignId, rollId);
            if (recording) return recording;
        } catch { /* nächster Versuch */ }
        await wait(400);
    }
    return null;
}

type Phase = 'rolling' | 'rest' | 'fade';
type Source = 'own' | 'recording' | 'local' | 'none';

/**
 * Würfel eines Wurfs zeigen: eigener Wurf → mit den Server-Werten simulieren und die Aufzeichnung hochladen;
 * fremder Wurf → Aufzeichnung des Würfelnden abspielen (geprüft), sonst selbst mit denselben Werten würfeln.
 */
async function playRoll(campaignId: string, roll: RollRecord, isOwn: () => boolean, dice: Dice3D | null): Promise<Source> {
    if (!dice || roll.faces.length === 0) return 'none';
    const color = playerColor(roll.username);
    try {
        const recording = isOwn() ? null : await fetchRecording(campaignId, roll.id, isOwn);
        const upload = (data: string) => { uploadRollAnimation(campaignId, roll.id, data).catch(error => log.debug('Aufzeichnung nicht hochgeladen', { error })); };
        if (roll.secret) {
            if (recording && await dice.playSecret(recording)) return 'recording';
            const own = isOwn();
            await dice.rollSecret(roll.faces, color, own ? upload : undefined);
            return own ? 'own' : 'local';
        }
        if (!recording && isOwn()) {
            await dice.rollForced(roll.faces, roll.seed ?? roll.seq, color, upload);
            return 'own';
        }
        if (recording && await dice.playRecording(recording, roll.faces)) return 'recording';
        await dice.rollForced(roll.faces, roll.seed ?? roll.seq, color);
        return 'local';
    } catch (error) {
        log.warn('Würfel-Animation fehlgeschlagen', { error });
        return 'none';
    }
}

/** Ergebnis unter den Würfeln: erscheint, sobald sie liegen. */
function RollPlayback({ roll, phase, source }: { roll: RollRecord; phase: Phase; source: Source }) {
    return (
        <div className={cn('absolute inset-x-0 bottom-24 flex justify-center px-4 transition-all duration-300',
            phase === 'rest' ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0')}
            {...rollHooks(roll, phase, source)}>
            <RollResult roll={roll} color={playerColor(roll.username)} />
        </div>
    );
}

/** Merkmale für E2E-Tests; nur am gerade laufenden Wurf. */
const rollHooks = (roll: RollRecord, phase: Phase, source: Source) => ({
    'data-testid': 'dice-roll', 'data-roll-id': roll.id, 'data-roll-total': roll.secret ? '?' : roll.total, 'data-roll-user': roll.username,
    'data-phase': phase, 'data-source': source, 'data-values': roll.secret ? '' : roll.faces.map(f => f.value).join(','),
});

/** Leiste des Würfelfensters: wer, was, Ergebnis (sobald die Würfel liegen). */
function WindowBar({ roll, current, phase, source }: { roll: RollRecord; current: boolean; phase: Phase; source: Source }) {
    const rolling = current && phase === 'rolling';
    return (
        <div className="flex items-center gap-2" {...(current ? rollHooks(roll, phase, source) : {})}>
            <span className="h-3 w-3 shrink-0 rounded-full border border-white/60" style={{ background: playerColor(roll.username) }} />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{roll.characterName || roll.username} · {roll.label}</span>
            {!rolling && roll.outcome && !roll.secret && <span className="max-w-[40%] truncate text-sm font-semibold">{roll.outcome.label}</span>}
            {!rolling && <span className="font-headline text-3xl font-bold leading-none text-[#ffcb78] [font-variant-numeric:lining-nums]" data-testid="dice-total">{roll.secret ? '?' : roll.total}</span>}
        </div>
    );
}

/** Rechenweg, weitere Würfel, verdeckt. */
function RollDetails({ roll }: { roll: RollRecord }) {
    const { t } = useI18n();
    const hiddenCount = roll.faces.length - Math.min(roll.faces.length, MAX_SHOWN_DICE);
    return (
        <span className="[&_.text-muted-foreground]:text-inherit">
            {roll.secret ? `${roll.dice} · ${t('Only the DM sees the result, in the dice log.')}` : <RollBreakdown roll={roll} showTotal={false} />}
            {hiddenCount > 0 && ` · ${t('+{{count}} more dice', { count: hiddenCount })}`}
            {roll.hidden && <span className="ml-2 inline-flex items-center gap-1 font-semibold"><EyeOff className="h-3 w-3" />{t('Hidden roll')}</span>}
        </span>
    );
}

const toneClass = (tone: string) => (tone === 'great' ? 'text-emerald-700' : tone === 'good' ? 'text-green-700' : tone === 'bad' ? 'text-red-700' : 'text-[#5b4630]');

function RollResult({ roll, color }: { roll: RollRecord; color: string }) {
    return (
        <div className="w-max max-w-[min(90vw,30rem)] rounded-lg border-2 bg-[#f4e8cb]/95 px-4 py-2 text-[#2b1d12] shadow-xl" style={{ borderColor: color }} data-testid="dice-result">
            <div className="flex items-center gap-3">
                {roll.image
                    // eslint-disable-next-line @next/next/no-img-element
                    ? <img src={thumbnailUrl(roll.image)} alt="" className="h-9 w-9 rounded-full border-2 object-cover" style={{ borderColor: color }} onError={handleImageError} />
                    : <span className="flex h-9 w-9 items-center justify-center rounded-full text-sm font-bold text-white" style={{ background: color }}>{(roll.characterName || roll.username).slice(0, 1).toUpperCase()}</span>}
                <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{roll.characterName || roll.username} · {roll.label}</div>
                    <div className="text-xs text-[#5b4630]">
                        <RollDetails roll={roll} />
                    </div>
                </div>
                <div className="ml-2 text-right">
                    <div className="font-headline text-3xl font-bold leading-none" data-testid="dice-total">{roll.secret ? '?' : roll.total}</div>
                    {roll.outcome && !roll.secret && <div className={cn('text-xs font-bold', toneClass(roll.outcome.tone))}>{roll.outcome.label}</div>}
                </div>
            </div>
        </div>
    );
}
