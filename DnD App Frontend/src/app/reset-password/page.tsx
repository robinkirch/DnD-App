'use client';

import { Suspense, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { PASSWORD_MIN_LENGTH } from '@tavern/shared';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { AuthShell } from '@/components/account/auth-shell';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { resetPassword } from '@/lib/authService';
import { ApiError } from '@/lib/api-error';

/** Neues Passwort über den Link aus der Reset-Mail. Danach sind alle Sitzungen abgemeldet. */
function ResetPassword() {
    const { t } = useI18n();
    const { user, logout } = useAuth();
    const token = useSearchParams().get('token') ?? '';
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [done, setDone] = useState<string | null>(null);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        if (password.length < PASSWORD_MIN_LENGTH) return setError(t('The password needs at least {{count}} characters.', { count: PASSWORD_MIN_LENGTH }));
        if (password !== confirm) return setError(t('Passwords do not match'));
        setPending(true);
        try {
            const { username } = await resetPassword(token, password);
            // Alle Sitzungen sind jetzt ungültig – auch eine in diesem Browser
            if (user) logout();
            setDone(username);
        } catch (err) {
            setError(err instanceof ApiError && err.status === 429
                ? t('Too many attempts. Please wait a while and try again.')
                : t('This link is invalid or has expired. Please request a new one.'));
        } finally {
            setPending(false);
        }
    };

    if (!token) {
        return (
            <AuthShell title={t('Reset password')}>
                <p className="text-sm text-destructive" role="alert">{t('This link is invalid or has expired. Please request a new one.')}</p>
                <Button asChild className="w-full"><Link href="/forgot-password">{t('Request a new link')}</Link></Button>
            </AuthShell>
        );
    }

    if (done) {
        return (
            <AuthShell title={t('Password saved')} description={t('You can now sign in with your new password. All other sessions have been signed out.')}>
                <Button asChild className="w-full" data-testid="reset-done"><Link href={`/login?username=${encodeURIComponent(done)}`}>{t('Go to login')}</Link></Button>
            </AuthShell>
        );
    }

    return (
        <AuthShell title={t('Reset password')} description={t('Choose a new password for your account.')}>
            <form onSubmit={submit} className="space-y-4">
                <div className="space-y-2">
                    <Label htmlFor="reset-password">{t('New Password')}</Label>
                    <Input id="reset-password" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="reset-confirm">{t('Confirm New Password')}</Label>
                    <Input id="reset-confirm" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />
                </div>
                {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                <Button type="submit" className="w-full" disabled={pending}>{t('Save password')}</Button>
                {error && <Button asChild variant="link" className="w-full"><Link href="/forgot-password">{t('Request a new link')}</Link></Button>}
            </form>
        </AuthShell>
    );
}

export default function ResetPasswordPage() {
    return <Suspense><ResetPassword /></Suspense>;
}
