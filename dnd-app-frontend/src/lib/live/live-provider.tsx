'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import type { LivePresenceWhere, LiveSignal, LiveTransient } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { queryKeys } from '@/lib/queries';
import { reportLivePresence } from '@/lib/data-service';
import { connectLive, type LiveStatus } from './live-client';
import { LiveContext, type LiveApi } from './live-context';
import { createSignalBatcher } from './topic-map';

/**
 * Hält den Live-Stream einer Kampagne offen und lädt geänderte Bereiche nach (Kampagnenseite und Kartentisch).
 * `enabled` = Kampagne hat ein Grimoire (ohne gibt es keine Inhalte und keinen Stream).
 */
export function LiveProvider({ campaignId, enabled = true, children }: { campaignId: string; enabled?: boolean; children: ReactNode }) {
    const queryClient = useQueryClient();
    const router = useRouter();
    const { t } = useI18n();
    const { toast } = useToast();
    const [status, setStatus] = useState<LiveStatus>('offline');
    const [connectionId, setConnectionId] = useState<string | null>(null);
    const [sessionId, setSessionId] = useState<string | null>(null);
    const listeners = useRef(new Set<(signal: LiveSignal) => void>());
    const transientListeners = useRef(new Set<(message: LiveTransient) => void>());
    // Präsenz: Teile je Quelle, zusammengeführt und kurz verzögert gemeldet (nur bei Änderung oder neuer Verbindung)
    const parts = useRef(new Map<string, LivePresenceWhere>());
    const connectionRef = useRef<string | null>(null);
    const lastSent = useRef<string | null>(null);
    const presenceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const sendPresence = useCallback(() => {
        clearTimeout(presenceTimer.current);
        presenceTimer.current = setTimeout(() => {
            const connection = connectionRef.current;
            if (!connection) return;
            const where: LivePresenceWhere = Object.assign({}, ...parts.current.values());
            const key = `${connection}|${JSON.stringify(where)}`;
            if (key === lastSent.current) return;
            lastSent.current = key;
            reportLivePresence(campaignId, connection, where).catch(() => { lastSent.current = null; });
        }, 250);
    }, [campaignId]);
    const texts = useRef({ t, toast, router });
    texts.current = { t, toast, router };

    useEffect(() => {
        if (!enabled || !campaignId) return;
        const batcher = createSignalBatcher(queryClient, campaignId);
        const stop = connectLive(campaignId, {
            onStatus: setStatus,
            onConnected: hello => {
                setConnectionId(hello.connectionId);
                setSessionId(hello.sessionId ?? null);
                connectionRef.current = hello.connectionId;
                sendPresence();
            },
            onTransient: message => { for (const listener of transientListeners.current) listener(message); },
            onSignal: signal => {
                batcher.add(signal);
                for (const listener of listeners.current) listener(signal);
            },
            onResync: () => void queryClient.invalidateQueries({ queryKey: queryKeys.campaign(campaignId) }),
            onBye: reason => {
                const { t: tr, toast: show, router: nav } = texts.current;
                show({
                    title: reason === 'deleted' ? tr('This campaign was deleted.') : tr('You are no longer part of this campaign.'),
                    variant: 'destructive',
                });
                void queryClient.invalidateQueries({ queryKey: queryKeys.campaigns });
                nav.push('/');
            },
        });
        return () => {
            stop();
            batcher.cancel();
            setStatus('offline');
            setConnectionId(null);
            connectionRef.current = null;
            lastSent.current = null;
            clearTimeout(presenceTimer.current);
        };
    }, [campaignId, enabled, queryClient, sendPresence]);

    const subscribe = useCallback<LiveApi['subscribe']>(listener => {
        listeners.current.add(listener);
        return () => { listeners.current.delete(listener); };
    }, []);
    const subscribeTransient = useCallback<LiveApi['subscribeTransient']>(listener => {
        transientListeners.current.add(listener);
        return () => { transientListeners.current.delete(listener); };
    }, []);
    const reportPresence = useCallback<LiveApi['reportPresence']>((part, where) => {
        if (where) parts.current.set(part, where);
        else if (!parts.current.delete(part)) return;
        sendPresence();
    }, [sendPresence]);
    const active = enabled && !!campaignId;
    const api = useMemo<LiveApi>(
        () => ({ active, campaignId: active ? campaignId : null, status, connectionId, sessionId, subscribe, subscribeTransient, reportPresence }),
        [active, campaignId, status, connectionId, sessionId, subscribe, subscribeTransient, reportPresence],
    );

    return <LiveContext.Provider value={api}>{children}</LiveContext.Provider>;
}
