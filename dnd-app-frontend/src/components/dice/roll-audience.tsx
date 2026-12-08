'use client';

import { useI18n } from '@/context/i18n-context';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import { useDiceOverlay } from './dice-overlay';

/** Wer den Wurf sieht: alle, nur der Würfelnde und der DM, oder als „?“ (alle sehen Würfel, das Ergebnis nur der DM; nur Spieler). */
export type RollAudience = 'all' | 'private' | 'secret';

/** Felder für `rollDice`. */
export const audienceFlags = (audience: RollAudience = 'all') => ({ hidden: audience === 'private', secret: audience === 'secret' });

/** Eine Auswahl für alle eigenen Würfe der Seite (Würfel-Knopf, Bogen, Ausrüstung). */
export function RollAudienceSelect({ isDm, className }: { isDm: boolean; className?: string }) {
    const { t } = useI18n();
    const overlay = useDiceOverlay();
    if (!overlay) return null;
    return (
        <Select value={overlay.audience} onValueChange={value => overlay.setAudience(value as RollAudience)}>
            <SelectTrigger className={cn('h-9', className)} aria-label={t('Who sees your rolls')} data-testid="roll-audience"><SelectValue /></SelectTrigger>
            <SelectContent className="z-[80]">
                <SelectItem value="all" data-testid="audience-all">{t('Everyone sees it')}</SelectItem>
                <SelectItem value="private" data-testid="audience-private">{isDm ? t('Only me') : t('Only me and the DM')}</SelectItem>
                {!isDm && <SelectItem value="secret" data-testid="audience-secret">{t('"?" roll: only the DM')}</SelectItem>}
            </SelectContent>
        </Select>
    );
}
