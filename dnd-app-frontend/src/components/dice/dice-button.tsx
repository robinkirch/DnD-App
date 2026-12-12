'use client';

import { useEffect, useRef, useState } from 'react';
import { Dices, EyeOff, X } from 'lucide-react';
import { isDiceNotation } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { rollDice } from '@/lib/data-service';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { DieFace, usePlayerColor } from './dice-faces';
import { useDiceOverlay } from './dice-overlay';
import { DiceViewSettings } from './dice-view';
import { RollAudienceSelect, audienceFlags } from './roll-audience';

const DICE = [4, 6, 8, 10, 12, 20, 100];

/** Würfel in der Notation zusammenzählen: „1d20“ + W20 → „2d20“, sonst anhängen. */
function addDie(notation: string, sides: number): string {
    const text = notation.replace(/\s+/g, '');
    if (!text) return `1d${sides}`;
    const pattern = new RegExp(`(^|[+-])(\\d*)d${sides}(?![0-9khlcs!])`, 'i');
    const match = pattern.exec(text);
    if (match) {
        const count = (Number(match[2]) || 1) + 1;
        return text.replace(pattern, `${match[1]}${count}d${sides}`);
    }
    return `${text}+1d${sides}`;
}

/**
 * Freies Würfeln (unten links auf der Kampagnenseite): Würfel anklicken baut die Notation auf, Eingabe frei (z. B. „2d6+3“,
 * „4d6kh3“), der Server würfelt, das Ergebnis rollt für alle. Hier stellt jeder für sich ein, wer seine Würfe sieht
 * und wo die Würfel rollen. Ein Auge am Knopf erinnert daran, dass gerade nicht alle mitlesen.
 */
export function DiceButton({ campaignId, username, isDm }: { campaignId: string; username: string; isDm: boolean }) {
    const { t } = useI18n();
    const overlay = useDiceOverlay();
    const [open, setOpen] = useState(false);
    const [notation, setNotation] = useState('');
    const audience = overlay?.audience ?? 'all';
    const [busy, setBusy] = useState(false);
    const panel = useRef<HTMLDivElement>(null);
    const color = usePlayerColor(campaignId)(username);
    const valid = isDiceNotation(notation.trim());

    useEffect(() => {
        if (!open) return;
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const roll = async () => {
        if (!valid || busy) return;
        setBusy(true);
        try {
            const result = await rollDice(campaignId, { source: { type: 'dice', dice: notation.trim(), label: t('Free roll') }, ...audienceFlags(audience) });
            if (overlay) overlay.show(result);
            else toast({ title: `${result.label}: ${result.total ?? '?'}`, description: result.dice });
            setNotation('');
        } catch (error) {
            toast({ title: t('Could not roll'), description: errorText(error), variant: 'destructive' });
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="fixed bottom-4 left-4 z-[65]" data-testid="dice-button-area">
            {open && (
                <div ref={panel} className="mb-2 w-72 rounded-lg border bg-card p-3 shadow-xl" role="dialog" aria-label={t('Roll dice')} data-testid="dice-panel">
                    <div className="mb-2 flex items-center justify-between">
                        <span className="font-headline text-lg">{t('Roll dice')}</span>
                        <button type="button" onClick={() => setOpen(false)} aria-label={t('Close')} className="rounded p-1 hover:bg-muted"><X className="h-4 w-4" /></button>
                    </div>
                    <div className="grid grid-cols-7 gap-1">
                        {DICE.map(sides => (
                            <button key={sides} type="button" onClick={() => setNotation(n => addDie(n, sides))} title={`d${sides}`} aria-label={`d${sides}`}
                                data-testid={`dice-add-d${sides}`} className="flex flex-col items-center rounded-md p-0.5 hover:bg-muted">
                                <DieFace sides={sides} value={audience === 'secret' ? '?' : sides} color={color} size={30} />
                                <span className="text-[10px] text-muted-foreground">d{sides}</span>
                            </button>
                        ))}
                    </div>
                    <form className="mt-2 flex gap-2" onSubmit={event => { event.preventDefault(); void roll(); }}>
                        <Input value={notation} onChange={e => setNotation(e.target.value)} placeholder="2d6+3" aria-label={t('Dice notation')}
                            aria-invalid={notation.trim() !== '' && !valid} data-testid="dice-notation" className="font-mono" />
                        <Button type="submit" disabled={!valid || busy} data-testid="dice-submit">{t('Roll')}</Button>
                    </form>
                    {notation.trim() !== '' && !valid && <p className="mt-1 text-xs text-destructive">{t('Examples: 1d20+5, 2d6, 4d6kh3')}</p>}
                    <div className="mt-2 flex items-center justify-between gap-2 text-sm">
                        <span>{t('Visible to')}</span>
                        <RollAudienceSelect isDm={isDm} className="w-48" />
                    </div>
                    {overlay && <div className="mt-2 border-t pt-2"><p className="mb-1 text-xs text-muted-foreground">{t('Where the dice roll')}</p><DiceViewSettings only={overlay.place} /></div>}
                </div>
            )}
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} aria-label={t('Roll dice')} title={t('Roll dice')} data-testid="dice-toggle"
                className="relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-[#6b4426] bg-[#f4e8cb] text-[#2b1d12] shadow-lg hover:bg-white">
                <Dices className="h-6 w-6" />
                {audience !== 'all' && <span className="absolute -right-1 -top-1 rounded-full border border-[#6b4426] bg-[#ffcb78] p-0.5" title={t('Not everyone sees your rolls')} data-testid="dice-audience-badge"><EyeOff className="h-3.5 w-3.5" /></span>}
            </button>
        </div>
    );
}
