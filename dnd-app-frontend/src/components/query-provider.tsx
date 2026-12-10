'use client';

import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '@/lib/api-error';
import { onImagesExpired } from '@/lib/image-expiry';
import { installGlobalErrorHandlers, logger } from '@/lib/logger';
import { installImageMenuGuard } from '@/lib/image-menu-guard';

const log = logger.scope('query');

/** API-Fehler protokolliert schon der axios-Interceptor; hier nur alles andere (z. B. Fehler beim Aufbereiten). */
const logNonApiError = (message: string, error: unknown, context: Record<string, unknown>) => {
    if (!(error instanceof ApiError)) log.error(message, { ...context, error });
};

function createQueryClient() {
    return new QueryClient({
        queryCache: new QueryCache({
            onError: (error, query) => logNonApiError('Query failed', error, { queryKey: query.queryKey }),
        }),
        mutationCache: new MutationCache({
            onError: (error, _vars, _ctx, mutation) => logNonApiError('Mutation failed', error, { mutationKey: mutation.options.mutationKey }),
        }),
        defaultOptions: {
            queries: {
                // Daten gelten 5 Minuten als frisch; danach beim Fokus des Tabs neu laden
                // (deckt auch abgelaufene Bild-URLs nach langer Inaktivität ab).
                staleTime: 5 * 60 * 1000,
                refetchOnWindowFocus: true,
                // 4xx (keine Rechte, nicht gefunden, ungültig) nicht wiederholen, sonst einmal.
                retry: (failureCount, error) => {
                    if (error instanceof ApiError && error.status && error.status < 500) return false;
                    return failureCount < 1;
                },
            },
        },
    });
}

/** TanStack Query für die ganze App. Cache-Schlüssel und Hooks: `src/lib/queries.ts`. */
export function QueryProvider({ children }: { children: ReactNode }) {
    const [client] = useState(createQueryClient);

    // Unbehandelte Fehler im Browser protokollieren
    useEffect(() => installGlobalErrorHandlers(), []);
    useEffect(() => installImageMenuGuard(), []);

    // Abgelaufene signierte Bild-URLs → aktive Abfragen neu laden (neue URLs)
    useEffect(() => onImagesExpired(() => {
        log.info('Signed image URL expired, reloading data');
        client.invalidateQueries();
    }), [client]);

    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
