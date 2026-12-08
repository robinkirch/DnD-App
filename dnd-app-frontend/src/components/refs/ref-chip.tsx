'use client';

import type { ResolvedRef } from '@tavern/shared';
import { BookOpen, Package, ScrollText, Skull } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { thumbnailUrl } from '@/lib/image-url';
import { cn } from '@/lib/utils';
import { useRefOpener } from './ref-context';

/** Symbol und Farbe je Typ (auf Pergament und auf dunklem Grund). */
const STYLE = {
    recipe: { icon: Package, className: 'bg-amber-500/15 text-amber-900 dark:text-amber-200 ring-amber-700/40 dark:ring-amber-400/40 hover:bg-amber-500/25' },
    monster: { icon: Skull, className: 'bg-rose-500/15 text-rose-900 dark:text-rose-200 ring-rose-700/40 dark:ring-rose-400/40 hover:bg-rose-500/25' },
    note: { icon: BookOpen, className: 'bg-emerald-500/15 text-emerald-900 dark:text-emerald-200 ring-emerald-700/40 dark:ring-emerald-400/40 hover:bg-emerald-500/25' },
    quest: { icon: ScrollText, className: 'bg-violet-500/15 text-violet-900 dark:text-violet-200 ring-violet-700/40 dark:ring-violet-400/40 hover:bg-violet-500/25' },
} as const;

const base = 'mx-0.5 inline-flex items-center gap-1 rounded px-1.5 py-px align-baseline text-[0.95em] font-medium ring-1 not-prose';

/**
 * Verweis im Text:
 * - Spieler: hervorgehoben (mit Bild), nicht klickbar.
 * - Kein Recht: nur der Name, rot hinterlegt.
 * - Gelöscht: nur der Name als Text.
 * - Sonst: klickbarer Chip, öffnet das Detail-Fenster.
 */
export function RefChip({ refData }: { refData: ResolvedRef }) {
    const { t } = useI18n();
    const open = useRefOpener();
    const common = { 'data-testid': 'ref-chip', 'data-ref-type': refData.type, 'data-ref-access': String(refData.access) };

    if (!refData.exists) {
        return <span {...common} data-ref-missing="true" title={t('This entry no longer exists.')}>{refData.name}</span>;
    }
    if (refData.type === 'user') {
        return (
            <span {...common} className={cn(base, 'bg-sky-500/20 text-sky-950 dark:text-sky-100 ring-sky-700/40 dark:ring-sky-400/40')}>
                {refData.image && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={thumbnailUrl(refData.image)} alt="" className="h-4 w-4 rounded-full object-cover" />
                )}
                {refData.name}
            </span>
        );
    }
    if (!refData.access) {
        return (
            <span {...common} className={cn(base, 'bg-red-600/30 text-red-100 ring-red-500/50')} title={t('You do not have access to this entry.')}>
                {refData.name}
            </span>
        );
    }
    const { icon: Icon, className } = STYLE[refData.type];
    return (
        <button type="button" {...common} className={cn(base, 'cursor-pointer transition-colors', className)}
            onClick={() => open?.(refData)} disabled={!open}>
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {refData.name}
        </button>
    );
}
