'use client';

import { HelpCircle } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

/** „?“ hinter einem gesperrten Angriff mit dem Grund als Tooltip. */
export function BlockedHint({ text }: { text: string }) {
    return (
        <TooltipProvider delayDuration={100}>
            <Tooltip>
                <TooltipTrigger asChild>
                    <button type="button" className="inline-flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground hover:text-foreground" aria-label={text} data-testid="attack-blocked">
                        <HelpCircle className="h-4 w-4" aria-hidden="true" />
                    </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">{text}</TooltipContent>
            </Tooltip>
        </TooltipProvider>
    );
}
