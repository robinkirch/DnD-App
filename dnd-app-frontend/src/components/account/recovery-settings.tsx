'use client';

import { useState, type FormEvent } from 'react';
import type { RecoveryMethod } from '@tavern/shared';
import { CheckCircle2, MailWarning } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { ApiError, errorText } from '@/lib/api-error';
import { resendVerification, updateRecovery } from '@/lib/authService';
import { RecoveryChoice } from './recovery-choice';

/**
 * Profil: Passwort-Wiederherstellung ansehen und ändern (eigenes Formular, braucht das aktuelle Passwort).
 * DMs müssen die E-Mail-Methode behalten.
 */
export function RecoverySettings() {
    const { t, language } = useI18n();
    const { user, setRecovery } = useAuth();
    const recovery = user?.recovery ?? { method: 'dm' as RecoveryMethod, email: null, pendingEmail: null };
    const [method, setMethod] = useState<RecoveryMethod>(recovery.method);
    const [email, setEmail] = useState(recovery.pendingEmail ?? recovery.email ?? '');
    const [password, setPassword] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const unchanged = method === recovery.method && (method === 'dm' || email.trim().toLowerCase() === (recovery.pendingEmail ?? recovery.email ?? ''));

    const save = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        if (!password) return setError(t('Required to save any changes'));
        if (method === 'email' && !email.trim()) return setError(t('Please enter your email address.'));
        setPending(true);
        try {
            const next = await updateRecovery({ currentPassword: password, method, email: method === 'email' ? email.trim() : null, language });
            setRecovery(next);
            setPassword('');
            toast({
                title: t('Password recovery saved'),
                description: next.pendingEmail ? t('We sent you a link to confirm the address.') : undefined,
            });
        } catch (err) {
            setError(err instanceof ApiError && err.status === 403 ? t('The password is not correct.') : errorText(err) ?? t('Something went wrong during this action.'));
        } finally {
            setPending(false);
        }
    };

    const resend = async () => {
        try {
            setRecovery(await resendVerification(language));
            toast({ title: t('Email sent'), description: t('Please check your inbox (and the spam folder).') });
        } catch (err) {
            toast({ title: t('Email could not be sent'), description: errorText(err), variant: 'destructive' });
        }
    };

    return (
        <form onSubmit={save} className="space-y-3 rounded-lg border p-3" data-testid="recovery-settings">
            <RecoveryChoice
                idPrefix="profile-recovery"
                method={method}
                onMethodChange={setMethod}
                email={email}
                onEmailChange={setEmail}
                emailRequired={user?.role === 'dm'}
            />

            {recovery.method === 'email' && recovery.email && (
                <p className="flex items-center gap-2 text-xs text-emerald-400" data-testid="recovery-email-confirmed">
                    <CheckCircle2 className="h-4 w-4" /> {t('Confirmed: {{email}}', { email: recovery.email })}
                </p>
            )}
            {recovery.pendingEmail && (
                <p className="flex flex-wrap items-center gap-2 text-xs text-amber-400">
                    <MailWarning className="h-4 w-4" /> {t('Waiting for confirmation: {{email}}', { email: recovery.pendingEmail })}
                    <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={resend}>{t('Send again')}</Button>
                </p>
            )}

            {!unchanged && (
                <div className="space-y-2">
                    <Label htmlFor="recovery-current-password">{t('Current Password')}</Label>
                    <Input id="recovery-current-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
                </div>
            )}
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            {!unchanged && <Button type="submit" variant="secondary" className="w-full" disabled={pending}>{t('Save password recovery')}</Button>}
        </form>
    );
}
