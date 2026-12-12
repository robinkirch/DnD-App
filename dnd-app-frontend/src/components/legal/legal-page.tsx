'use client';

import Link from 'next/link';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowLeft } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { LEGAL_PAGES, legalPath, type LegalSlug } from '@/lib/legal';
import { Header } from '@/components/header';
import { TavernFloor } from '@/components/tavern/tavern-room';
import { useTavernTheme } from '@/components/tavern/tavern-theme';
import { AppFooter } from './app-footer';
import { legalText } from './legal-texts';
import { LegalScene } from './legal-scenes';

/** Rechtliche Seite im Stil der Taverne, ohne Anmeldung erreichbar: Text links auf Papier, gezeichnete Szene rechts. */
export function LegalPage({ slug }: { slug: LegalSlug }) {
    const { t, language } = useI18n();
    useTavernTheme();
    const page = LEGAL_PAGES.find(entry => entry.slug === slug);
    if (!page) return null;
    return (
        <div className="tv-full flex min-h-screen flex-col">
            <Header tavern />
            <main className="flex flex-1 flex-col" data-testid={`legal-${slug}`}>
                <div className="tv-bar">
                    <div className="tv-wrap">
                        <div className="tv-title">
                            <Link href="/" className="tv-back" aria-label={t('Back to the app')} title={t('Back to the app')}><ArrowLeft className="h-5 w-5" /></Link>
                            <h1>{t(page.title)}</h1>
                        </div>
                    </div>
                </div>
                <div className="tv-area flex-1">
                    <TavernFloor />
                    <div className="tv-wrap lg-grid">
                        <article className="tv-sheet lg-text" data-testid="legal-text">
                            <span className="tv-pin" aria-hidden="true" />
                            <ReactMarkdown remarkPlugins={[remarkGfm]}>{legalText(slug, language)}</ReactMarkdown>
                        </article>
                        <aside className="lg-art">
                            <LegalScene slug={slug} label={t(SCENE_LABEL[slug])} />
                            <nav className="lg-nav" aria-label={t('Legal notice and privacy policy')}>
                                {LEGAL_PAGES.map(entry => (
                                    <Link key={entry.slug} href={legalPath(entry.slug)} aria-current={entry.slug === slug ? 'page' : undefined}>{t(entry.title)}</Link>
                                ))}
                            </nav>
                        </aside>
                    </div>
                </div>
            </main>
            <AppFooter />
        </div>
    );
}

const SCENE_LABEL = {
    imprint: 'A scribe writes a document at his desk',
    privacy: 'A rogue steals a merchant\'s purse from behind',
    licenses: 'A library with books, scrolls and an owl',
    contact: 'A raven flies past the window with a letter',
} as const satisfies Record<LegalSlug, string>;
