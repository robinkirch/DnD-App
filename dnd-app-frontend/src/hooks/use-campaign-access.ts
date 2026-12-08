'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { isCampaignDm } from '@tavern/shared';
import { useAuth } from '@/context/auth-context';
import { useCampaign } from '@/lib/queries';

/**
 * Kampagne einer Seite laden und den Zugriff prüfen: ohne Anmeldung zum Login, ohne Mitgliedschaft (oder bei Fehler) zur Startseite.
 * `campaign` ist null, solange geladen wird oder kein Zugriff besteht.
 */
export function useCampaignAccess(campaignId: string) {
    const router = useRouter();
    const { user, loading: authLoading } = useAuth();

    // Abgelaufene Tokens fängt der 401-Interceptor in lib/api.ts ab
    useEffect(() => {
        if (!authLoading && !user) router.push('/login');
    }, [user, authLoading, router]);

    const query = useCampaign(campaignId, !!user);
    const loaded = query.data ?? null;
    const hasAccess = !!loaded && !!user && (
        isCampaignDm(loaded, user.username) || (loaded.invitedUsernames ?? []).some(u => u.username === user.username)
    );

    const noAccess = query.isError || (query.isSuccess && !hasAccess);
    useEffect(() => {
        if (noAccess) router.push('/');
    }, [noAccess, router]);

    return { user, campaign: hasAccess ? loaded : null, loading: authLoading || query.isPending };
}
