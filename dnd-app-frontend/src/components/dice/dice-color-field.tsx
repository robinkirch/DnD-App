'use client';

import { useEffect, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { setDiceColor } from '@/lib/data-service';
import { queryKeys, useCampaigns, useInvalidate } from '@/lib/queries';
import { colorOf } from './dice-faces';

const SAVE_DELAY_MS = 400;

/**
 * Eigene Würfelfarbe in einer Kampagne wählen (Farbwähler des Browsers). Speichert kurz nach der letzten Änderung, ohne Passwort;
 * „Automatisch“ setzt sie zurück auf die Farbe aus dem Username.
 */
export function DiceColorField({ campaignId, username }: { campaignId: string; username: string }) {
    const { t } = useI18n();
    const { toast } = useToast();
    const invalidate = useInvalidate();
    const players = useCampaigns().data?.find(c => c.id === campaignId)?.invitedUsernames;
    const saved = players?.find(p => p.username === username)?.diceColor ?? null;
    const [draft, setDraft] = useState<string | null | undefined>(undefined);
    const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
    useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

    const value = draft === undefined ? saved : draft;
    const save = (next: string | null) => {
        setDraft(next);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(async () => {
            try {
                await setDiceColor(campaignId, next);
                await Promise.all([invalidate(queryKeys.campaigns), invalidate(queryKeys.campaign(campaignId))]);
            } catch (error) {
                toast({ variant: 'destructive', title: t('Dice color not saved'), description: errorText(error) });
            }
            setDraft(undefined);
        }, SAVE_DELAY_MS);
    };

    return (
        <div className="flex shrink-0 items-center gap-0.5">
            <label className="relative h-8 w-8 cursor-pointer overflow-hidden rounded-md border" title={t('Dice color')}>
                <span className="absolute inset-1 rounded" style={{ background: value ?? colorOf(undefined, username) }} />
                <input type="color" value={value ?? colorOf(undefined, username)} onChange={e => save(e.target.value)}
                    className="absolute inset-0 h-full w-full cursor-pointer opacity-0" aria-label={t('Dice color')} data-testid={`dice-color-${campaignId}`} data-auto={value ? 'false' : 'true'} />
            </label>
            {value && (
                <button type="button" onClick={() => save(null)} title={t('Automatic dice color')} aria-label={t('Automatic dice color')}
                    className="rounded p-1 text-muted-foreground hover:text-foreground" data-testid={`dice-color-reset-${campaignId}`}>
                    <RotateCcw className="h-3.5 w-3.5" />
                </button>
            )}
        </div>
    );
}
