'use client';

import Link from 'next/link';
import { useI18n } from '@/context/i18n-context';
import { appConfig } from '@/lib/config';
import { LEGAL_PAGES, legalPath } from '@/lib/legal';

/** Schlichter Footer für die App und die rechtlichen Seiten (Login und Konto-Seiten: earth-footer.tsx). */
export function AppFooter() {
    const { t } = useI18n();
    return (
        <footer className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 border-t px-4 py-5 text-sm text-muted-foreground" data-testid="app-footer">
            <span>{appConfig.appName}</span>
            {LEGAL_PAGES.map(({ slug, title }) => (
                <Link key={slug} href={legalPath(slug)} className="underline-offset-4 hover:text-foreground hover:underline">{t(title)}</Link>
            ))}
        </footer>
    );
}
