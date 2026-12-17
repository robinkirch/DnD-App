'use client';

import { useState } from 'react';
import { CircleHelp } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/context/i18n-context';

/** Fragezeichen neben „Rolle“ bei der Registrierung. Öffnet beim Zeigen, per Tastatur und – anders als der Standard-Tooltip – auch beim Antippen. */
export function RoleHelp() {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    return (
        <TooltipProvider delayDuration={100}>
            <Tooltip open={open} onOpenChange={setOpen}>
                <TooltipTrigger
                    type="button"
                    className="-m-2 rounded-full p-2 text-muted-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    aria-label={t('Help with the role')}
                    data-testid="role-help"
                    // preventDefault: Radix würde den Tooltip beim Drücken schließen
                    onPointerDown={e => e.preventDefault()}
                    onClick={e => { e.preventDefault(); setOpen(true); }}
                >
                    <CircleHelp className="h-4 w-4" aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent portal={false} side="top" align="start" alignOffset={-40} collisionPadding={12} className="max-w-[300px] space-y-2 p-3 text-sm leading-snug">
                    <p>{t('An account is either a player or a Dungeon Master, not both. If you want to do both, create two accounts with different usernames.')}</p>
                    <p>{t('You can use the same email address for both.')}</p>
                </TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
}
