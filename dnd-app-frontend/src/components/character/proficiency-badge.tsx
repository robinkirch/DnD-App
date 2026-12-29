'use client';

import { CircleAlert } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

/** Farbe einer Zeile/eines Platzes ohne Übung (auf Pergament, deshalb feste Töne statt `dark:`). */
export const UNPROFICIENT_ROW = 'border-amber-600/70 bg-amber-100/60';

/** Abzeichen „Nicht geübt“ mit dem Hinweis des Items als Tooltip. */
export function UnproficientBadge({ note }: { note?: string }) {
    const { t } = useI18n();
    return (
        <TooltipProvider delayDuration={150}>
            <Tooltip>
                <TooltipTrigger asChild>
                    <span tabIndex={0} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-700/60 bg-amber-200/80 px-1.5 py-0.5 text-[0.7rem] font-semibold leading-none text-amber-900"
                        data-testid="unproficient">
                        <CircleAlert className="h-3 w-3" aria-hidden="true" />{t('Not proficient')}
                    </span>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">{note || t('Without proficiency the item does not work fully.')}</TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
}
