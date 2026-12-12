'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { ChevronRight, CircleHelp, EyeOff, ScrollText } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { useRolls } from '@/lib/queries';
import { cn } from '@/lib/utils';
import { toneClass } from '@/components/character/sheet-utils';
import { usePlayerColor } from './dice-faces';
import { RollBreakdown } from './roll-breakdown';

const STORAGE_KEY = 'tavern-dice-log';

/**
 * Würfelprotokoll am rechten Rand für alle Mitglieder, ein- und ausblendbar (gemerkt in diesem Browser). Auf breiten Bildschirmen
 * rückt der Inhalt (`children`) zur Seite, auf schmalen liegt das Protokoll darüber. Welche Würfe jemand sieht, entscheidet
 * der Server: verdeckte nur der Würfelnde und der DM, bei „?“-Würfen bekommen Spieler kein Ergebnis (`total` null).
 */
export function DiceLogLayout({ campaignId, enabled, children }: {
    campaignId: string;
    enabled: boolean;
    children: ReactNode;
}) {
    const { t } = useI18n();
    const [open, setOpen] = useState(false);
    useEffect(() => { try { setOpen(localStorage.getItem(STORAGE_KEY) === 'open'); } catch { /* egal */ } }, []);
    const toggle = () => {
        setOpen(!open);
        try { localStorage.setItem(STORAGE_KEY, open ? 'closed' : 'open'); } catch { /* egal */ }
    };
    const shown = enabled && open;

    return (
        <>
            <div className={cn(shown && 'lg:pr-80')}>{children}</div>
            {enabled && !open && (
                <button type="button" onClick={toggle} aria-expanded={false} data-testid="dice-log-toggle"
                    className="cr-btn cr-logtab fixed right-0 top-1/2 z-40 -translate-y-1/2 [writing-mode:vertical-rl]">
                    <ScrollText className="h-4 w-4" />{t('Dice log')}
                </button>
            )}
            {shown && <DiceLog campaignId={campaignId} onClose={toggle} />}
        </>
    );
}

function DiceLog({ campaignId, onClose }: { campaignId: string; onClose: () => void }) {
    const { t, language } = useI18n();
    const rolls = useRolls(campaignId).data ?? [];
    const colorFor = usePlayerColor(campaignId);
    return (
        <aside className="fixed bottom-32 right-0 top-20 z-40 flex w-80 max-w-[90vw] flex-col rounded-l-lg border border-r-0 bg-card shadow-xl" aria-label={t('Dice log')} data-testid="dice-log">
            <div className="flex items-center justify-between border-b px-3 py-2">
                <h2 className="font-headline text-lg">{t('Dice log')}</h2>
                <button type="button" onClick={onClose} aria-expanded title={t('Hide dice log')} aria-label={t('Hide dice log')} className="rounded p-1 hover:bg-muted" data-testid="dice-log-toggle"><ChevronRight className="h-5 w-5" /></button>
            </div>
            <ul className="flex-1 divide-y overflow-y-auto text-sm">
                {rolls.map(roll => (
                    <li key={roll.id} className="flex items-start gap-3 px-3 py-2" data-testid="dice-log-entry">
                        <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: colorFor(roll.username) }} />
                                <span className="truncate font-semibold">{roll.characterName || roll.username}</span>
                                <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">{new Date(roll.createdAt).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                            <div className="break-words">{roll.label}</div>
                            <RollBreakdown roll={roll} showTotal={false} className="text-xs" />
                            {roll.hidden && <div className="flex items-center gap-1 text-xs text-muted-foreground"><EyeOff className="h-3 w-3" />{t('Hidden roll')}</div>}
                            {roll.secret && <div className="flex items-center gap-1 text-xs text-muted-foreground"><CircleHelp className="h-3 w-3" />{roll.total === null ? t('"?" roll: only the DM') : t('Secret roll, only you see the result')}</div>}
                        </div>
                        <div className="shrink-0 text-right">
                            <div className="font-headline text-2xl font-bold leading-tight tabular-nums">{roll.total ?? '?'}</div>
                            {roll.outcome && <div className={cn('max-w-20 text-xs', toneClass(roll.outcome.tone))}>{roll.outcome.label}</div>}
                        </div>
                    </li>
                ))}
                {rolls.length === 0 && <li className="p-3 text-muted-foreground">{t('No rolls yet.')}</li>}
            </ul>
        </aside>
    );
}
