'use client';

import { useState, type FormEvent, type ReactNode } from 'react';
import { MailWarning } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { isPublicPath, useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { CardFooter } from '@/components/ui/card';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { resendVerification, updateRecovery } from '@/lib/authService';
import { PASSWORD_MIN_LENGTH } from '@tavern/shared';
import { AppFooter } from '@/components/legal/app-footer';
import { AuthShell } from './auth-shell';

/**
 * Sperrt die App, bis der Account in Ordnung ist:
 * 1. Anmeldung mit Einmal-Passwort → erst ein neues Passwort setzen.
 * 2. DM-Accounts ohne E-Mail-Adresse → Adresse hinterlegen (Pflicht für DMs).
 * Dazu ein Hinweis, solange eine Adresse auf Bestätigung wartet.
 */
export function AccountGate({ children }: { children: ReactNode }) {
    const { user, mustChangePassword } = useAuth();
    const pathname = usePathname();
    // Öffentliche Seiten (z. B. E-Mail bestätigen) bleiben erreichbar
    if (!user || isPublicPath(pathname)) return <>{children}</>;
    if (mustChangePassword) return <ForcedPasswordChange />;

    const recovery = user.recovery;
    const dmNeedsEmail = user.role === 'dm' && recovery && (recovery.method !== 'email' || (!recovery.email && !recovery.pendingEmail));
    if (dmNeedsEmail) return <DmEmailRequired />;

    return (
        <>
            {recovery?.pendingEmail && <PendingEmailBanner email={recovery.pendingEmail} />}
            {children}
            {/* Die Einladungsseite bringt den Footer der Anmeldeseite mit, die Karte im eigenen Tab füllt das Fenster */}
            {pathname !== '/join' && !/^\/campaigns\/[^/]+\/map$/.test(pathname) && <AppFooter />}
        </>
    );
}

function ForcedPasswordChange() {
    const { t } = useI18n();
    const { completePasswordChange, logout } = useAuth();
    const [password, setPassword] = useState('');
    const [confirm, setConfirm] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [pending, setPending] = useState(false);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        if (password.length < PASSWORD_MIN_LENGTH) return setError(t('The password needs at least {{count}} characters.', { count: PASSWORD_MIN_LENGTH }));
        if (password !== confirm) return setError(t('Passwords do not match'));
        setPending(true);
        try {
            await completePasswordChange(password);
            toast({ title: t('Password saved'), description: t('Welcome back!') });
        } catch (err) {
            setError(errorText(err) ?? t('Something went wrong during this action.'));
        } finally {
            setPending(false);
        }
    };

    return (
        <AuthShell title={t('Choose a new password')} description={t('You signed in with a one-time password from your DM. Please choose your own password now.')}>
            <form onSubmit={submit} className="space-y-4" data-testid="forced-password-change">
                <div className="space-y-2">
                    <Label htmlFor="forced-new-password">{t('New Password')}</Label>
                    <Input id="forced-new-password" type="password" autoComplete="new-password" value={password} onChange={e => setPassword(e.target.value)} />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="forced-confirm-password">{t('Confirm New Password')}</Label>
                    <Input id="forced-confirm-password" type="password" autoComplete="new-password" value={confirm} onChange={e => setConfirm(e.target.value)} />
                </div>
                {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                <Button type="submit" className="w-full" disabled={pending}>{t('Save password')}</Button>
                <Button type="button" variant="ghost" className="w-full" onClick={logout}>{t('Logout')}</Button>
            </form>
        </AuthShell>
    );
}

function DmEmailRequired() {
    const { t, language } = useI18n();
    const { user, setRecovery, logout } = useAuth();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [pending, setPending] = useState(false);

    const submit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        if (!email.trim() || !password) return setError(t('Please enter your email address and your password.'));
        setPending(true);
        try {
            setRecovery(await updateRecovery({ currentPassword: password, method: 'email', email: email.trim(), language }));
            toast({ title: t('Almost done'), description: t('We sent you a link to confirm the address.') });
        } catch (err) {
            setError(errorText(err) ?? t('Something went wrong during this action.'));
        } finally {
            setPending(false);
        }
    };

    return (
        <AuthShell
            title={t('Email address required')}
            description={t('As a Dungeon Master you need an email address so you can reset your password yourself. Nobody else can do it for you.')}
            footer={<CardFooter><Button type="button" variant="ghost" className="w-full" onClick={logout}>{t('Logout')}</Button></CardFooter>}
        >
            <form onSubmit={submit} className="space-y-4" data-testid="dm-email-required">
                <p className="text-sm text-muted-foreground">{t('Signed in as {{name}}', { name: user?.username ?? '' })}</p>
                <div className="space-y-2">
                    <Label htmlFor="dm-email">{t('Email')}</Label>
                    <Input id="dm-email" type="email" autoComplete="email" placeholder={t('name@example.org')} value={email} onChange={e => setEmail(e.target.value)} />
                </div>
                <div className="space-y-2">
                    <Label htmlFor="dm-email-password">{t('Current Password')}</Label>
                    <Input id="dm-email-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
                </div>
                {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                <Button type="submit" className="w-full" disabled={pending}>{t('Save email address')}</Button>
            </form>
        </AuthShell>
    );
}

function PendingEmailBanner({ email }: { email: string }) {
    const { t, language } = useI18n();
    const { setRecovery } = useAuth();
    const [sent, setSent] = useState(false);

    const resend = async () => {
        try {
            setRecovery(await resendVerification(language));
            setSent(true);
            toast({ title: t('Email sent'), description: t('Please check your inbox (and the spam folder).') });
        } catch (err) {
            toast({ title: t('Email could not be sent'), description: errorText(err), variant: 'destructive' });
        }
    };

    return (
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-700/40 bg-amber-900/30 px-4 py-2 text-sm text-amber-100" role="status" data-testid="pending-email-banner">
            <MailWarning className="h-4 w-4 shrink-0" />
            <span>{t('Please confirm your email address {{email}} with the link we sent you.', { email })}</span>
            <Button type="button" variant="link" size="sm" className="h-auto p-0 text-amber-300" onClick={resend} disabled={sent}>
                {sent ? t('Email sent') : t('Send again')}
            </Button>
        </div>
    );
}
