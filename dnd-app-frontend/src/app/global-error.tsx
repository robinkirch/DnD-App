'use client'; // Error Boundaries müssen Client Components sein

import { useEffect, useState } from 'react';
import './globals.css';
import { appConfig, STORAGE_KEYS } from '@/lib/config';
import { logger } from '@/lib/logger';

const log = logger.scope('render');

/** Ohne Provider verfügbar: feste Texte, Sprache aus der gespeicherten Auswahl bzw. dem Browser. */
const TEXTS = {
    de: { title: 'Etwas ist schiefgelaufen', body: 'Die Anwendung konnte nicht geladen werden.', retry: 'Erneut versuchen' },
    en: { title: 'Something went wrong', body: 'The application could not be loaded.', retry: 'Try again' },
} as const;

function detectLanguage(): keyof typeof TEXTS {
    try {
        const stored = localStorage.getItem(STORAGE_KEYS.language);
        if (stored === 'de' || stored === 'en') return stored;
    } catch {
        // localStorage nicht verfügbar
    }
    return typeof navigator !== 'undefined' && navigator.language.startsWith('de') ? 'de' : 'en';
}

/** Fehler im Root-Layout selbst (ersetzt das Layout, daher eigenes html/body). */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
    const [lang, setLang] = useState<keyof typeof TEXTS>('en');
    const text = TEXTS[lang];
    const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;

    useEffect(() => {
        setLang(detectLanguage());
        log.error('Fatal render error (root layout)', { error, digest });
    }, [error, digest]);

    return (
        <html lang={lang} className="dark">
            <body className="font-body antialiased bg-background min-h-screen">
                <title>{appConfig.appName}</title>
                <main className="flex min-h-screen flex-col items-center justify-center gap-4 p-8 text-center text-foreground">
                    <h1 className="text-3xl font-bold">{text.title}</h1>
                    <p className="text-muted-foreground">{text.body}</p>
                    {digest && <p className="text-xs text-muted-foreground">Ref: {digest}</p>}
                    <button
                        onClick={() => retry()}
                        className="rounded-md bg-primary px-4 py-2 text-primary-foreground hover:opacity-90"
                    >
                        {text.retry}
                    </button>
                </main>
            </body>
        </html>
    );
}
