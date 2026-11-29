'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { AuthShell } from '@/components/account/auth-shell';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { verifyEmail } from '@/lib/authService';
import { getMe } from '@/lib/data-service';

type State = { status: 'pending' } | { status: 'done'; email: string } | { status: 'error' };

/** Bestätigt die E-Mail-Adresse über den Link aus der Mail (funktioniert angemeldet und abgemeldet). */
function VerifyEmail() {
    const { t } = useI18n();
    const { user, loading, setRecovery } = useAuth();
    const token = useSearchParams().get('token') ?? '';
    const [state, setState] = useState<State>(token ? { status: 'pending' } : { status: 'error' });
    // Der Link gilt nur einmal: im Strict Mode nicht doppelt einlösen
    const started = useRef(false);

    useEffect(() => {
        if (!token || started.current) return;
        started.current = true;
        verifyEmail(token)
            .then(({ email }) => setState({ status: 'done', email }))
            .catch(() => setState({ status: 'error' }));
    }, [token]);

    // Angemeldet: neue Daten übernehmen (Hinweis „bitte bestätigen“ verschwindet)
    useEffect(() => {
        if (state.status !== 'done' || loading || !user) return;
        getMe().then(me => me.recovery && setRecovery(me.recovery)).catch(() => undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [state.status, loading, !!user]);

    const target = user ? '/' : '/login';
    const label = user ? t('Back to the tavern') : t('Go to login');

    return (
        <AuthShell title={t('Confirm email address')}>
            {state.status === 'pending' && <p className="text-sm text-muted-foreground">{t('Checking link…')}</p>}
            {state.status === 'done' && (
                <p className="text-sm" role="status" data-testid="email-verified">
                    {t('Thank you! {{email}} is confirmed. You can now reset your password yourself if you ever forget it.', { email: state.email })}
                </p>
            )}
            {state.status === 'error' && (
                <p className="text-sm text-destructive" role="alert">
                    {t('This link is invalid or has expired. You can request a new one in your profile.')}
                </p>
            )}
            {state.status !== 'pending' && <Button asChild className="w-full"><Link href={target}>{label}</Link></Button>}
        </AuthShell>
    );
}

export default function VerifyEmailPage() {
    return <Suspense><VerifyEmail /></Suspense>;
}
