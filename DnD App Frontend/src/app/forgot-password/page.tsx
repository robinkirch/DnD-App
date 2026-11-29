'use client';

import { Suspense, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, MailCheck, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CardFooter } from '@/components/ui/card';
import { AuthShell } from '@/components/account/auth-shell';
import { useI18n } from '@/context/i18n-context';
import { requestPasswordReset } from '@/lib/authService';
import { ApiError } from '@/lib/api-error';

/** Passwort vergessen: Reset-Link per E-Mail anfordern; Hinweis auf den DM für die DM-Methode. */
function ForgotPassword() {
    const { t, language } = useI18n();
    const params = useSearchParams();
    const [identifier, setIdentifier] = useState(params.get('username') ?? '');
    const [sent, setSent] = useState(false);
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        if (!identifier.trim()) return setError(t('Please enter your username or email address.'));
        setPending(true);
        try {
            await requestPasswordReset(identifier.trim(), language);
            setSent(true);
        } catch (err) {
            setError(err instanceof ApiError && err.status === 429
                ? t('Too many attempts. Please wait a while and try again.')
                : t('Something went wrong during this action.'));
        } finally {
            setPending(false);
        }
    };

    return (
        <AuthShell
            title={t('Forgot your password?')}
            description={t('How you get a new password depends on what you chose when you signed up.')}
            footer={(
                <CardFooter>
                    <Button asChild variant="ghost" className="w-full">
                        <Link href="/login"><ArrowLeft className="mr-2 h-4 w-4" />{t('Back to login')}</Link>
                    </Button>
                </CardFooter>
            )}
        >
            <section className="space-y-2 rounded-lg border p-3">
                <p className="flex items-center gap-2 font-medium"><ShieldCheck className="h-4 w-4" />{t('Via my DM')}</p>
                <p className="text-sm text-muted-foreground">
                    {t('Ask the DM of one of your campaigns. In the campaign settings they can create a one-time password for you. Sign in with it and choose a new password.')}
                </p>
            </section>

            <section className="space-y-3 rounded-lg border p-3">
                <p className="flex items-center gap-2 font-medium"><MailCheck className="h-4 w-4" />{t('Via email')}</p>
                {sent ? (
                    <p className="text-sm" role="status" data-testid="reset-requested">
                        {t('If your account uses a confirmed email address, we have sent you a link. It is valid for one hour.')}
                    </p>
                ) : (
                    <form onSubmit={submit} className="space-y-3">
                        <div className="space-y-2">
                            <Label htmlFor="identifier">{t('Username or email')}</Label>
                            <Input id="identifier" autoComplete="username" value={identifier} onChange={e => setIdentifier(e.target.value)} />
                        </div>
                        {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                        <Button type="submit" className="w-full" disabled={pending}>{t('Send reset link')}</Button>
                    </form>
                )}
            </section>
        </AuthShell>
    );
}

export default function ForgotPasswordPage() {
    return <Suspense><ForgotPassword /></Suspense>;
}
