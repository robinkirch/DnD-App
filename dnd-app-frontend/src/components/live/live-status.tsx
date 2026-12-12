'use client';

import { Wifi, WifiOff } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { useLive } from '@/lib/live/live-context';
import { TooltipPortal } from '@radix-ui/react-tooltip';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

/**
 * Live-Verbindung als Symbol: grün = verbunden, gelb = verbindet, rot = getrennt.
 * `badge` = kleiner Punkt oben links am Profilbild (Kopfzeile), sonst eigenes Symbol (Kartentisch).
 * Beim Hover: Status und Sitzungs-ID (gleich für alle, die gerade gemeinsam in der Kampagne verbunden sind).
 * Die eigene Verbindungs-ID (= Request-ID des Streams im Backend-Log) steht nur in `data-connection-id`.
 * Nur innerhalb eines aktiven `LiveProvider` sichtbar.
 */
export function LiveStatusIcon({ className, badge = false }: { className?: string; badge?: boolean }) {
    const { t } = useI18n();
    const { active, status, connectionId, sessionId } = useLive();
    if (!active) return null;
    const label = status === 'live' ? t('Live: changes by others appear immediately')
        : status === 'connecting' ? t('Connecting live updates…')
            : t('No live connection: changes by others appear with a delay');
    const Icon = status === 'offline' ? WifiOff : Wifi;
    const shownSession = status === 'live' ? sessionId : null;
    const attrs = {
        role: 'status', 'aria-label': `${label} – ${t('Session ID')}: ${shownSession ?? '–'}`,
        'data-testid': 'live-status', 'data-status': status, 'data-connection-id': connectionId ?? '', 'data-session-id': shownSession ?? '',
    } as const;
    return (
        <TooltipProvider>
            <Tooltip>
                <TooltipTrigger asChild>
                    {badge ? (
                        <span {...attrs}
                            className={cn('inline-flex h-4 w-4 items-center justify-center rounded-full ring-2 ring-background',
                                status === 'live' ? 'bg-emerald-500' : status === 'connecting' ? 'animate-pulse bg-amber-500' : 'bg-red-500', className)}>
                            <Icon className="h-2.5 w-2.5 text-white" strokeWidth={3} />
                        </span>
                    ) : (
                        <span {...attrs} tabIndex={0}
                            className={cn('inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}>
                            <Icon className={cn('h-4 w-4',
                                status === 'live' ? 'text-emerald-500' : status === 'connecting' ? 'animate-pulse text-amber-500' : 'text-red-500')} />
                        </span>
                    )}
                </TooltipTrigger>
                {/* Im Portal: sonst erbt der Tooltip die Hover-Transparenz des Profil-Knopfs */}
                <TooltipPortal>
                    <TooltipContent className="z-[60] w-max max-w-60 px-2.5 py-1.5 text-xs">
                        <p className="font-semibold">{label}</p>
                        <p className="mt-0.5 font-mono" data-testid="live-status-id">{t('Session ID')}: {shownSession ?? '–'}</p>
                        <p className="mt-0.5 text-muted-foreground">{t('Everyone connected to this campaign sees the same session ID.')}</p>
                    </TooltipContent>
                </TooltipPortal>
            </Tooltip>
        </TooltipProvider>
    );
}
