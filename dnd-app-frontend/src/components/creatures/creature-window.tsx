'use client';

import { useCallback, useEffect, useState, type CSSProperties } from 'react';
import { EyeOff, Skull } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { rollDice } from '@/lib/data-service';
import { useCreature } from '@/lib/queries';
import { Skeleton } from '@/components/ui/skeleton';
import { FloatingWindow, fitBox, isBox, type Box } from '@/components/character/floating-window';
import { useDiceOverlay } from '@/components/dice/dice-overlay';
import { StatBlock, type StatRoll } from './stat-block';

const ROLLS_KEY = 'tavern-creature-rolls';
const BOX_KEY = 'tavern-creature-window';
const MIN = { w: 260, h: 220 };
/** Das Fenster ist immer aus Pergament, auch wenn die Seite dunkel ist. */
const PARCHMENT = {
    '--foreground': '25 49% 15%', '--primary': '352 59% 34%', '--primary-foreground': '42 75% 93%', '--muted': '38 55% 80%', '--muted-foreground': '25 35% 30%', '--border': '28 42% 60%',
} as CSSProperties;

/**
 * Würfe aus dem Wertekasten (DM), anfangs verdeckt. `name` steht im Würfelprotokoll – bei offenen Würfen sehen es alle,
 * deshalb immer den Namen für die Spieler übergeben, nie den echten.
 */
export function useCreatureRolls(campaignId: string, name: string) {
    const { t } = useI18n();
    const overlay = useDiceOverlay();
    const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(ROLLS_KEY) !== 'open'; } catch { return true; } });
    const change = (value: boolean) => {
        setHidden(value);
        try { localStorage.setItem(ROLLS_KEY, value ? 'hidden' : 'open'); } catch { /* egal */ }
    };
    const roll: StatRoll = useCallback(async (dice, what) => {
        try {
            const result = await rollDice(campaignId, { source: { type: 'dice', dice, label: `${name}: ${what}`.slice(0, 100) }, hidden });
            if (overlay) overlay.show(result);
            else toast({ title: `${result.label}: ${result.total ?? '?'}`, description: result.dice });
        } catch (error) {
            toast({ title: t('Could not roll'), description: errorText(error), variant: 'destructive' });
        }
    }, [campaignId, name, hidden, overlay, t]);
    const toggle = (
        <label className="flex items-center gap-1.5 text-xs">
            <input type="checkbox" checked={hidden} onChange={e => change(e.target.checked)} className="h-4 w-4 accent-primary" data-testid="creature-rolls-hidden" />
            <EyeOff className="h-3.5 w-3.5" />{t('Roll hidden from the players')}
        </label>
    );
    return { roll, toggle };
}

/** Wertekasten als verschiebbares Fenster neben der Karte (nur DM). `shownAs` = Name der Figur, so heißt auch ein offener Wurf. */
export function CreatureWindow({ campaignId, creatureId, shownAs, onClose }: { campaignId: string; creatureId: string; shownAs: string; onClose: () => void }) {
    const { t } = useI18n();
    const { data: creature, isError } = useCreature(campaignId, creatureId);
    const { roll, toggle } = useCreatureRolls(campaignId, shownAs);
    const [box, setBox] = useState<Box | null>(null);
    const [zoom, setZoom] = useState(1);
    useEffect(() => {
        let stored: unknown = null;
        try { stored = JSON.parse(localStorage.getItem(BOX_KEY) ?? 'null'); } catch { /* egal */ }
        setBox(fitBox(isBox(stored) ? stored : { x: window.innerWidth - 780, y: 110, w: 400, h: Math.min(620, window.innerHeight - 160) }, MIN));
    }, []);
    if (!box) return null;
    const title = creature?.name ?? t('Stat block');
    return (
        <FloatingWindow box={box} min={MIN} z={47} title={title} label={title} icon={<Skull className="h-4 w-4" />} testId="creature-window" zoom={zoom} onZoom={setZoom} onClose={onClose}
            onBox={(next, done) => { setBox(next); if (done) try { localStorage.setItem(BOX_KEY, JSON.stringify(next)); } catch { /* egal */ } }}
            header={<div className="border-b bg-[#f6e3bd] px-3 py-1.5" style={PARCHMENT}>{toggle}</div>}>
            <div className="p-3" style={PARCHMENT}>
                {creature ? <StatBlock creature={creature} onRoll={roll} /> : isError ? <p className="text-sm">{t('This entry no longer exists.')}</p> : <Skeleton className="h-64 w-full" />}
            </div>
        </FloatingWindow>
    );
}
