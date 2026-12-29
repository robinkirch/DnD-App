'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { EyeOff } from 'lucide-react';
import { MAX_SHOWN_DICE } from '@tavern/shared';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { useInvalidate, queryKeys } from '@/lib/queries';
import { useLive } from '@/lib/live/live-context';
import { appConfig } from '@/lib/config';
import { getRollAnimation, getRollFeed, uploadRollAnimation, type RollRecord } from '@/lib/data-service';
import { thumbnailUrl } from '@/lib/image-url';
import { handleImageError } from '@/lib/image-expiry';
import { logger } from '@/lib/logger';
import { cn } from '@/lib/utils';
import { usePlayerColor } from './dice-faces';
import { useDiceView, type DicePlace, type DiceView } from './dice-view';
import { DiceWindow } from './dice-window';
import type { RollAudience } from './roll-audience';
import { RollBreakdown } from './roll-breakdown';
import { MAX_DICE_LANES, type Dice3D, type DicePool } from './dice-3d';

const log = logger.scope('dice');

/** Abfrage neuer Würfe (bis die Live-Updates per Server-Sent Events kommen). */
const FEED_INTERVAL_MS = 1500;
/** Abruf ohne Signal, solange der Live-Stream steht (Sicherheitsnetz). */
const LIVE_FEED_INTERVAL_MS = appConfig.liveFallback ? 15_000 : 120_000;
/** Erneuter Versuch nach einem fehlgeschlagenen Abruf */
const FEED_RETRY_MS = 2000;
/** Ältere Würfe (z. B. nach längerer Abwesenheit des Tabs) werden nicht mehr abgespielt. */
const MAX_REPLAY_AGE_MS = 60_000;
/** Abgleich mit der Serverzeit spätestens so oft erneuern, auch wenn die Laufzeit länger war. */
const CLOCK_REFRESH_MS = 10 * 60_000;
/** Ab so vielen fehlgeschlagenen Abfragen nacheinander (je ~2 s) sieht der Nutzer einen Hinweis. */
const FEED_FAILURES_SHOWN = 3;
/** So lange warten andere auf die Aufzeichnung des Würfelnden, danach würfeln sie selbst (gleiche Werte). */
const RECORDING_WAIT_MS = 3000;
/** So lange gelten eigene Würfe aus dem Feed nach `claim()` als gerade selbst gewürfelt. */
const CLAIM_MS = 8000;
const HOLD_MS = 3000;
const HOLD_BUSY_MS = 1300;
const FADE_MS = 400;
const CANVAS_ID = 'tk-dice-canvas';

interface DiceOverlayApi {
    /** Eigenen Wurf sofort zeigen (kommt sonst erst mit der nächsten Abfrage). */
    show: (roll: RollRecord) => void;
    /** Würfe, die der Server bei der nächsten Aktion für den Nutzer würfelt (z. B. Initiative), gelten als eigene: hier simulieren und aufzeichnen. */
    claim: () => void;
    place: DicePlace;
    /** 3D-Würfel laufen auf diesem Gerät nicht (WebGL o. Ä.); die Ergebnisse kommen trotzdem. */
    problem: boolean;
    /** Neue Würfe lassen sich gerade nicht laden (mehrere Abfragen nacheinander fehlgeschlagen). */
    feedFailing: boolean;
    /** Wer die eigenen Würfe sieht; gilt für alle Würfe der Seite, nach dem Neuladen wieder „alle“. */
    audience: RollAudience;
    setAudience: (audience: RollAudience) => void;
}

const DiceOverlayContext = createContext<DiceOverlayApi | null>(null);

/** `null` außerhalb der Kampagnenseite – dann zeigt der Aufrufer z. B. einen Toast. */
export const useDiceOverlay = () => useContext(DiceOverlayContext);

type Engine = { status: 'loading' } | { status: 'ready'; pool: DicePool } | { status: 'failed' };

/** Ein gerade rollender (oder liegender) Wurf und seine Würfelfläche. */
interface Active { roll: RollRecord; lane: number; phase: Phase; source: Source }

const laneId = (lane: number) => `${CANVAS_ID}-${lane}`;

/** Kann der Browser WebGL (Babylon braucht WebGL 2 oder 1)? */
function hasWebGl(): boolean {
    try {
        const canvas = document.createElement('canvas');
        return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
    } catch {
        return false;
    }
}

/**
 * Würfel-Ebene der Kampagnenseite: ein Fenster oder eine unsichtbare Fläche über dem ganzen Bildschirm (klickt durch), worin die Würfe
 * **aller** Mitglieder als 3D-Würfel (`@robinkirch/dice-box`) rollen – **gleichzeitig**, jeder Wurf in seiner eigenen Würfelfläche
 * (eigene Physik, Würfel verschiedener Würfe stoßen nicht zusammen; höchstens `MAX_DICE_LANES`, weitere warten). Gestartet wird in
 * der Reihenfolge des Servers. Der Server würfelt; der Würfelnde simuliert die Physik mit den Server-Werten (Symmetrie-Drehung,
 * siehe `dice-3d.ts`) und lädt die Aufzeichnung hoch, alle anderen spielen sie ab (oder würfeln selbst mit denselben Werten, falls sie fehlt).
 * Fenster oder Bildschirm stellt jeder für sich ein (`dice-view.tsx`); wer eine andere Würfelgröße hat als der Würfelnde, würfelt selbst.
 * Das Fenster öffnet sich beim Wurf und zeigt ihn bis zum nächsten; auf schmalen Bildschirmen schließt es sich danach selbst.
 */
export function DiceOverlayProvider({ campaignId, place = 'campaign', deferEngine = false, children }: {
    campaignId: string;
    place?: DicePlace;
    /** true = 3D-Würfel noch nicht laden (Kartentisch: erst die Karte). Würfe warten so lange. */
    deferEngine?: boolean;
    children: ReactNode;
}) {
    const invalidate = useInvalidate();
    // Gewählte Würfelfarbe (Spielerliste der Kampagne); per Ref, damit ein neuer Stand keinen Wurf neu startet
    const colorFor = usePlayerColor(campaignId);
    const colorRef = useRef(colorFor);
    colorRef.current = colorFor;
    const [waiting, setWaiting] = useState<RollRecord[]>([]);
    const [active, setActive] = useState<Active[]>([]);
    // Eigene Würfe. Die Abfrage kann einen Wurf vor der Antwort auf das Würfeln liefern, deshalb nicht in der Warteschlange gemerkt
    const ownRolls = useRef(new Set<string>());
    const claimedUntil = useRef(0);
    const username = useRef<string | undefined>(undefined);
    username.current = useAuth().user?.username;
    const [engine, setEngine] = useState<Engine>({ status: 'loading' });
    const windowed = useDiceView(place) === 'window';
    const viewRef = useRef<DiceView>('window');
    viewRef.current = windowed ? 'window' : 'screen';
    const [audience, setAudience] = useState<RollAudience>('all');
    const [open, setOpen] = useState(false);
    const [last, setLast] = useState<RollRecord | null>(null);
    const [animationFailed, setAnimationFailed] = useState(false);
    const [feedFailing, setFeedFailing] = useState(false);
    /** Serverzeit − Geräteuhr (ms); aus der Abfrage mit der kürzesten Laufzeit, solange sie nicht zu alt ist. */
    const clock = useRef<{ offset: number; roundTrip: number; at: number } | null>(null);
    const seen = useRef(new Set<string>());
    // Genau ein Ablauf je Wurf – per Ref, nicht über Effekt-Aufräumen (StrictMode führt Effekte in der Entwicklung doppelt aus)
    const started = useRef(new Set<string>());
    /** Belegte Würfelflächen; Flächen mit liegenden Würfeln eines fertigen Wurfs (Fenster) werden beim nächsten Wurf geleert. */
    const busyLanes = useRef(new Set<number>());
    const staleLanes = useRef(new Set<number>());

    // 3D-Würfel laden (Babylon erst hier, nur auf der Kampagnenseite)
    useEffect(() => {
        if (deferEngine) return;
        let cancelled = false;
        let created: DicePool | null = null;
        // Ohne WebGL meldet dice-box keinen Fehler, sondern würfelt still ohne Bild – deshalb vorher selbst prüfen
        if (!hasWebGl()) {
            log.warn('3D-Würfel nicht verfügbar – kein WebGL');
            setEngine({ status: 'failed' });
            return;
        }
        import('./dice-3d')
            .then(({ DicePool }) => DicePool.create(lane => `#${laneId(lane)}`, () => viewRef.current))
            .then(pool => {
                created = pool;
                if (cancelled) void pool.destroy();
                else setEngine({ status: 'ready', pool });
            })
            .catch(error => { log.warn('3D-Würfel nicht verfügbar – nur Ergebnis', { error }); if (!cancelled) setEngine({ status: 'failed' }); });
        return () => { cancelled = true; if (created) void created.destroy(); };
    }, [deferEngine]);

    const enqueue = useCallback((rolls: RollRecord[], fresh: (roll: RollRecord) => boolean = () => true) => {
        const next = rolls.filter(roll => !seen.current.has(roll.id));
        if (next.length === 0) return;
        for (const roll of next) {
            seen.current.add(roll.id);
            if (roll.username === username.current && Date.now() < claimedUntil.current) ownRolls.current.add(roll.id);
        }
        const shown = next.filter(fresh);
        // Wartende Würfe in Server-Reihenfolge (alle starten sie in derselben Abfolge)
        if (shown.length > 0) setWaiting(list => [...list, ...shown].sort((a, b) => a.seq - b.seq));
    }, []);

    // Abfrage: zuerst der aktuelle Stand (keine alten Würfe), danach alles Neue
    // Mit Live-Stream: Abruf sofort beim Signal „rolls“, das Intervall ist dann nur ein Sicherheitsnetz
    const live = useLive();
    const liveStatus = useRef(live.status);
    liveStatus.current = live.status;
    useEffect(() => {
        let cursor: number | undefined;
        let stopped = false;
        let running = false;
        let again = false;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let failures = 0;
        const unsubscribe = live.subscribe(signal => {
            if (signal.topic !== 'rolls' || stopped) return;
            if (running) { again = true; return; }
            if (timer) clearTimeout(timer);
            void tick();
        });
        const tick = async () => {
            if (stopped) return;
            running = true;
            let failed = false;
            if (!document.hidden || liveStatus.current === 'live') {
                try {
                    const feed = await getRollFeed(campaignId, cursor);
                    if (stopped) return;
                    if (feed.clockOffset !== null) {
                        const best = clock.current;
                        if (!best || feed.roundTrip <= best.roundTrip || Date.now() - best.at > CLOCK_REFRESH_MS) {
                            clock.current = { offset: feed.clockOffset, roundTrip: feed.roundTrip, at: Date.now() };
                        }
                    }
                    if (cursor !== undefined && feed.rolls.length > 0) {
                        // Alter nach Serverzeit: eine falsch gehende Geräteuhr darf keine Würfe verschlucken
                        const now = Date.now() + (clock.current?.offset ?? 0);
                        enqueue(feed.rolls, roll => now - roll.createdAt < MAX_REPLAY_AGE_MS);
                        void invalidate(queryKeys.rolls(campaignId));
                    }
                    cursor = feed.cursor;
                    failures = 0;
                    setFeedFailing(false);
                } catch (error) {
                    log.debug('Feed nicht erreichbar', { error });
                    failed = true;
                    if (++failures >= FEED_FAILURES_SHOWN) setFeedFailing(true);
                }
            }
            running = false;
            if (again) { again = false; void tick(); return; }
            // Fehlschlag: bald erneut versuchen, sonst ginge ein Wurf nach dem Signal bis zum Sicherheitsnetz verloren
            const delay = failed ? FEED_RETRY_MS : liveStatus.current === 'live' ? LIVE_FEED_INTERVAL_MS : FEED_INTERVAL_MS;
            if (!stopped) timer = setTimeout(tick, delay);
        };
        void tick();
        return () => { stopped = true; unsubscribe(); if (timer) clearTimeout(timer); };
    }, [campaignId, enqueue, invalidate, live.subscribe]);

    // Eigener Wurf: sofort zeigen und „Letzte Würfe“ neu laden (gilt für Bogen, Ausrüstung und den Würfel-Knopf)
    const api = useMemo<DiceOverlayApi>(() => ({
        show: roll => { ownRolls.current.add(roll.id); enqueue([roll]); void invalidate(queryKeys.rolls(campaignId)); },
        claim: () => { claimedUntil.current = Date.now() + CLAIM_MS; },
        place, audience, setAudience,
        problem: engine.status === 'failed' || animationFailed,
        feedFailing,
    }), [enqueue, invalidate, campaignId, place, audience, engine.status, animationFailed, feedFailing]);
    useEffect(() => { if (engine.status === 'ready') void engine.pool.setView(windowed ? 'window' : 'screen').catch(error => log.warn('Würfelgröße nicht geändert', { error })); }, [engine, windowed]);
    const waitingRef = useRef(waiting);
    waitingRef.current = waiting;
    const activeCount = useRef(0);
    activeCount.current = active.length;

    // Freie Würfelflächen mit den nächsten wartenden Würfen belegen
    useEffect(() => {
        if (engine.status === 'loading' || waiting.length === 0) return;
        const pool = engine.status === 'ready' ? engine.pool : null;
        const startable: { roll: RollRecord; lane: number }[] = [];
        for (const roll of waiting) {
            if (started.current.has(roll.id)) continue;
            let lane = 0;
            while (busyLanes.current.has(lane)) lane++;
            if (lane >= MAX_DICE_LANES) break;
            busyLanes.current.add(lane);
            started.current.add(roll.id);
            startable.push({ roll, lane });
        }
        if (startable.length === 0) return;
        const ids = new Set(startable.map(s => s.roll.id));
        setWaiting(list => list.filter(roll => !ids.has(roll.id)));
        setActive(list => [...list, ...startable.map(({ roll, lane }) => ({ roll, lane, phase: 'rolling' as Phase, source: 'none' as Source }))]);
        setLast(startable[startable.length - 1].roll);
        setOpen(true);
        const update = (id: string, patch: Partial<Active>) => setActive(list => list.map(a => (a.roll.id === id ? { ...a, ...patch } : a)));
        for (const { roll, lane } of startable) {
            void (async () => {
                const dice = pool ? await pool.lane(lane) : null;
                // Im Fenster bleiben fertige Würfe liegen, bis ein neuer kommt; dann die alten Flächen leeren
                for (const stale of [...staleLanes.current]) {
                    if (busyLanes.current.has(stale) && stale !== lane) continue;
                    staleLanes.current.delete(stale);
                    if (stale !== lane && pool) void pool.lane(stale).then(d => d?.clear()).catch(() => undefined);
                }
                const source = await playRoll(campaignId, roll, () => ownRolls.current.has(roll.id), dice, colorRef.current(roll.username));
                if (source === 'failed') setAnimationFailed(true);
                update(roll.id, { phase: 'rest', source });
                await wait(waitingRef.current.length > 0 || activeCount.current > 1 ? HOLD_BUSY_MS : HOLD_MS);
                update(roll.id, { phase: 'fade' });
                if (viewRef.current === 'screen') {
                    const canvas = document.getElementById(laneId(lane));
                    if (canvas) canvas.style.opacity = '0';
                    await wait(FADE_MS);
                    await dice?.clear().catch(() => undefined);
                    if (canvas) canvas.style.opacity = '1';
                } else {
                    staleLanes.current.add(lane);
                    if (window.innerWidth < 640 && waitingRef.current.length === 0 && activeCount.current <= 1) setOpen(false);
                }
                busyLanes.current.delete(lane);
                setActive(list => list.filter(a => a.roll.id !== roll.id));
            })();
        }
    }, [waiting, active, engine, campaignId]);

    const newest = active.length > 0 ? active[active.length - 1] : null;
    const shownLast = newest?.roll ?? last;
    return (
        <DiceOverlayContext.Provider value={api}>
            {children}
            <div className="pointer-events-none fixed inset-0 z-[70] overflow-hidden" aria-live="polite" data-testid="dice-overlay"
                data-queue={waiting.length + active.length} data-engine={engine.status}>
                <style>{`#${CANVAS_ID} canvas { pointer-events: none !important; }`}</style>
                <DiceWindow windowed={windowed} open={open} onClose={() => setOpen(false)}
                    bar={shownLast && <WindowBar roll={shownLast} current={newest} color={colorFor(shownLast.username)} />}
                    footer={shownLast && (!newest || newest.phase !== 'rolling') && <RollDetails roll={shownLast} />}>
                    <div id={CANVAS_ID} className="absolute inset-0">
                        {Array.from({ length: MAX_DICE_LANES }, (_, lane) => <div key={lane} id={laneId(lane)} className="absolute inset-0 transition-opacity duration-300" />)}
                    </div>
                    {/* Weitere gleichzeitige Würfe im Fenster: kleine Zeilen über den Würfeln */}
                    {windowed && active.length > 1 && (
                        <div className="absolute left-2 top-2 flex flex-col gap-1">
                            {active.slice(0, -1).map(a => <RollChip key={a.roll.id} active={a} color={colorFor(a.roll.username)} />)}
                        </div>
                    )}
                </DiceWindow>
                {!windowed && active.length > 0 && (
                    <div className="absolute inset-x-0 bottom-24 flex flex-col items-center gap-2 px-4">
                        {active.map(a => <RollPlayback key={a.roll.id} roll={a.roll} phase={a.phase} source={a.source} color={colorFor(a.roll.username)} />)}
                    </div>
                )}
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
type Source = 'own' | 'recording' | 'local' | 'none' | 'failed';

/**
 * Würfel eines Wurfs zeigen: eigener Wurf → mit den Server-Werten simulieren und die Aufzeichnung hochladen;
 * fremder Wurf → Aufzeichnung des Würfelnden abspielen (geprüft), sonst selbst mit denselben Werten würfeln.
 */
async function playRoll(campaignId: string, roll: RollRecord, isOwn: () => boolean, dice: Dice3D | null, color: string): Promise<Source> {
    if (!dice || roll.faces.length === 0) return 'none';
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
        return 'failed';
    }
}

/** Ergebnis unter den Würfeln: erscheint, sobald sie liegen. */
function RollPlayback({ roll, phase, source, color }: { roll: RollRecord; phase: Phase; source: Source; color: string }) {
    return (
        <div className={cn('flex justify-center transition-all duration-300',
            phase === 'rest' ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0')}
            {...rollHooks(roll, phase, source)}>
            <RollResult roll={roll} color={color} />
        </div>
    );
}

/** Merkmale für E2E-Tests; nur am gerade laufenden Wurf. */
const rollHooks = (roll: RollRecord, phase: Phase, source: Source) => ({
    'data-testid': 'dice-roll', 'data-roll-id': roll.id, 'data-roll-total': roll.secret ? '?' : roll.total, 'data-roll-user': roll.username,
    'data-phase': phase, 'data-source': source, 'data-values': roll.secret ? '' : roll.faces.map(f => f.value).join(','),
});

/** Leiste des Würfelfensters: wer, was, Ergebnis (sobald die Würfel liegen). `current` = der Wurf läuft noch (sonst der zuletzt gezeigte). */
function WindowBar({ roll, current, color }: { roll: RollRecord; current: Active | null; color: string }) {
    const running = current?.roll.id === roll.id ? current : null;
    const rolling = running?.phase === 'rolling';
    return (
        <div className="flex items-center gap-2" {...(running ? rollHooks(roll, running.phase, running.source) : {})}>
            <span className="h-3 w-3 shrink-0 rounded-full border border-white/60" style={{ background: color }} />
            <span className="min-w-0 flex-1 truncate text-sm font-semibold">{roll.characterName || roll.username} · {roll.label}</span>
            {!rolling && roll.outcome && !roll.secret && <span className="max-w-[40%] truncate text-sm font-semibold">{roll.outcome.label}</span>}
            {!rolling && <span className="font-headline text-3xl font-bold leading-none text-[#ffcb78] [font-variant-numeric:lining-nums]" data-testid="dice-total">{roll.secret ? '?' : roll.total}</span>}
        </div>
    );
}

/** Weiterer gleichzeitiger Wurf im Fenster: Farbe, Name, Ergebnis sobald er liegt. */
function RollChip({ active: { roll, phase, source }, color }: { active: Active; color: string }) {
    return (
        <div className="flex max-w-[16rem] items-center gap-1.5 rounded-md bg-black/55 px-2 py-0.5 text-xs text-white" {...rollHooks(roll, phase, source)}>
            <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/60" style={{ background: color }} />
            <span className="min-w-0 flex-1 truncate">{roll.characterName || roll.username} · {roll.label}</span>
            {phase !== 'rolling' && <span className="font-bold text-[#ffcb78]" data-testid="dice-total">{roll.secret ? '?' : roll.total}</span>}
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
