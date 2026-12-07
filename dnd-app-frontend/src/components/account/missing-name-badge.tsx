'use client';

import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';

export const isNameMissing = (name?: string | null) => !name?.trim();

/** Gelbes Ausrufezeichen: In einer Kampagne fehlt noch der Charaktername (Profilbild, Menüpunkt, Profil). */
export function MissingNameBadge({ className }: { className?: string }) {
    const { t } = useI18n();
    return (
        <span role="img" aria-label={t('Character name missing')} title={t('Character name missing')} data-testid="missing-name"
            className={cn('flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-yellow-500 text-[10px] font-bold text-black shadow-sm', className)}>
            !
        </span>
    );
}
