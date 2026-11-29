'use client'; // Error Boundaries müssen Client Components sein

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { logger } from '@/lib/logger';

const log = logger.scope('render');

/**
 * Fehlerseite für Renderfehler unterhalb des Root-Layouts (Header, Provider und Übersetzungen bleiben verfügbar).
 * Next 16: `error` kann ein beliebiger Wert sein, `retry()` lädt das Segment neu.
 */
export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
    const { t } = useI18n();
    const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;

    useEffect(() => {
        log.error('Render error', { error, digest });
    }, [error, digest]);

    return (
        <main className="container flex min-h-[60vh] flex-col items-center justify-center gap-4 py-16 text-center">
            <AlertTriangle className="h-12 w-12 text-destructive" />
            <h1 className="font-headline text-3xl">{t('Something went wrong')}</h1>
            <p className="max-w-md text-muted-foreground">{t('This page could not be displayed. Try again or go back to the overview.')}</p>
            {digest && <p className="text-xs text-muted-foreground">Ref: {digest}</p>}
            <div className="flex gap-2">
                <Button onClick={() => retry()}>{t('Try again')}</Button>
                <Button variant="outline" asChild>
                    <Link href="/">{t('Back to overview')}</Link>
                </Button>
            </div>
        </main>
    );
}
