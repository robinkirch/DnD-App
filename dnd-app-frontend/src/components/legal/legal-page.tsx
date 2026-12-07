'use client';

import Link from 'next/link';
import { ArrowLeft, Beer } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { appConfig } from '@/lib/config';
import { LEGAL_PAGES, type LegalSlug } from '@/lib/legal';
import { AppFooter } from './app-footer';

/** Rechtliche Seite, ohne Anmeldung erreichbar. Die Inhalte fehlen noch (siehe lib/legal.ts). */
export function LegalPage({ slug }: { slug: LegalSlug }) {
    const { t } = useI18n();
    const page = LEGAL_PAGES.find(entry => entry.slug === slug);
    if (!page) return null;
    return (
        <div className="flex min-h-screen flex-col">
            <header className="border-b px-4 py-4 sm:px-8">
                <Link href="/" className="inline-flex items-center gap-3 font-headline text-xl font-bold">
                    <Beer className="h-6 w-6" aria-hidden="true" />{appConfig.appName}
                </Link>
            </header>
            <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-8" data-testid={`legal-${slug}`}>
                <h1 className="mb-6 font-headline text-3xl font-bold">{t(page.title)}</h1>
                <p className="text-muted-foreground">{t('This page will be filled in soon.')}</p>
                <Link href="/" className="mt-10 inline-flex items-center gap-2 text-sm underline-offset-4 hover:underline">
                    <ArrowLeft className="h-4 w-4" />{t('Back to the app')}
                </Link>
            </main>
            <AppFooter />
        </div>
    );
}
