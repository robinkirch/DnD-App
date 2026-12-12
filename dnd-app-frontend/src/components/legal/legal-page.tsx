'use client';

import { useLayoutEffect } from 'react';
import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowLeft, Beer } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { appConfig } from '@/lib/config';
import { LEGAL_PAGES, type LegalSlug } from '@/lib/legal';
import { clearTavernTheme } from '@/components/tavern/tavern-theme';
import { EarthFooter } from '@/components/account/earth-footer';
import { legalText } from './legal-texts';
import { LegalScene } from './legal-scenes';
import '@/components/account/camp-scene.css';
import './legal.css';

/** Rechtliche Seite im Stil der Anmeldeseite, ohne Anmeldung erreichbar: Szene im Morgenrot als Hintergrund, Text auf einer breiten Karte darüber. */
export function LegalPage({ slug }: { slug: LegalSlug }) {
    const { t, language } = useI18n();
    // Von der Startseite aus erreichbar: deren Farben (data-tavern) wieder entfernen
    useLayoutEffect(clearTavernTheme, []);
    const page = LEGAL_PAGES.find(entry => entry.slug === slug);
    if (!page) return null;
    return (
        <div className="auth-page legal-page">
            <div className="legal-scene"><LegalScene slug={slug} label={t(SCENE_LABEL[slug])} /></div>
            <main className="legal-main" data-testid={`legal-${slug}`}>
                <div className="legal-card">
                    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                        <Link href="/" className="inline-flex items-center gap-3 text-primary">
                            <Beer className="h-7 w-7" aria-hidden="true" />
                            <span className="font-headline text-2xl font-bold">{appConfig.appName}</span>
                        </Link>
                        <Link href="/" className="inline-flex min-h-11 items-center gap-2 text-sm underline-offset-4 hover:underline">
                            <ArrowLeft className="h-4 w-4 text-primary" aria-hidden="true" />{t('Back to the app')}
                        </Link>
                    </div>
                    <h1 className="mb-6 text-balance font-headline text-3xl font-bold leading-tight sm:text-4xl">{t(page.title)}</h1>
                    <article className="legal-text" data-testid="legal-text">
                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{legalText(slug, language)}</ReactMarkdown>
                    </article>
                </div>
            </main>
            <div className="legal-foot"><EarthFooter /></div>
        </div>
    );
}

const SCENE_LABEL = {
    imprint: 'A scribe writes a document at his desk',
    privacy: 'A rogue steals a merchant\'s purse from behind',
    licenses: 'A book cart with scrolls and an owl',
    contact: 'A raven brings a letter to a messenger',
} as const satisfies Record<LegalSlug, string>;
