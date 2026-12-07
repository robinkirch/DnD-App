'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { AuthShell } from '@/components/account/auth-shell';
import { enterTavern } from '@/components/account/enter-tavern';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { ApiError, errorText } from '@/lib/api-error';
import { acceptInvite, lookupInvite } from '@/lib/data-service';
import { rememberInvite } from '@/lib/pending-invite';
import { queryKeys, useInvalidate } from '@/lib/queries';

/** Einladungslink: zeigt die Kampagne und lässt den angemeldeten User beitreten. Abgemeldet leitet der AuthProvider zum Login. */
function Join() {
    const { t } = useI18n();
    const { user, refreshCharacters, logout } = useAuth();
    const router = useRouter();
    const invalidate = useInvalidate();
    const token = useSearchParams().get('token') ?? '';
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const finishEntering = useRef<() => void>(undefined);
    useEffect(() => () => finishEntering.current?.(), []);

    const username = user?.username;
    useEffect(() => { if (username) rememberInvite(null); }, [username]);

    const { data: invite, error: lookupError } = useQuery({
        queryKey: ['invite', token, username], queryFn: () => lookupInvite(token), enabled: !!username && !!token, retry: false, staleTime: 0,
    });

    if (!user) return null;

    const join = async () => {
        setPending(true);
        setError(null);
        try {
            const { campaignId } = await acceptInvite(token);
            await Promise.all([invalidate(queryKeys.campaigns, queryKeys.campaign(campaignId)), refreshCharacters()]);
            finishEntering.current = await enterTavern();
            router.replace(`/campaigns/${campaignId}`);
        } catch (err) {
            setPending(false);
            setError(err instanceof ApiError && err.status === 404
                ? t('This invitation is invalid or has expired. Ask your Dungeon Master for a new link.')
                : errorText(err) ?? t('Something went wrong during this action.'));
        }
    };

    if (!token || lookupError) {
        const invalid = !token || (lookupError instanceof ApiError && lookupError.status === 404);
        return (
            <AuthShell title={t('Invitation')}>
                <p className="text-sm text-destructive" role="alert">
                    {invalid ? t('This invitation is invalid or has expired. Ask your Dungeon Master for a new link.') : errorText(lookupError) ?? t('Something went wrong during this action.')}
                </p>
                <Button asChild className="w-full"><Link href="/">{t('Back to the tavern')}</Link></Button>
            </AuthShell>
        );
    }
    if (!invite) return <AuthShell title={t('Invitation')}><p className="text-sm text-muted-foreground">{t('Checking link…')}</p></AuthShell>;

    return (
        <AuthShell title={invite.name} description={invite.member ? t('You are already part of this campaign.') : t('{{name}} invites you to this campaign.', { name: invite.dmUsername })}>
            {invite.description && <p className="line-clamp-6 whitespace-pre-line text-sm">{invite.description}</p>}
            {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
            {invite.member
                ? <Button asChild className="w-full"><Link href={`/campaigns/${invite.campaignId}`}>{t('Open campaign')}</Link></Button>
                : <Button type="button" className="w-full" onClick={join} disabled={pending} data-testid="join-campaign">{t('Join campaign')}</Button>}
            {!invite.member && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span>{t('Signed in as {{name}}', { name: user.username })}</span>
                    <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={logout} disabled={pending}>{t('Use another account')}</Button>
                </div>
            )}
        </AuthShell>
    );
}

export default function JoinPage() {
    return <Suspense><Join /></Suspense>;
}
