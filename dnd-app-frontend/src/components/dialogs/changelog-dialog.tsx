'use client';

import { useEffect, useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Badge } from '@/components/ui/badge';
import { fetchChangelog, isNewEntry } from '@/lib/changelog';
import { updateOnboarding } from '@/lib/data-service';
import { queryKeys, useOnboarding } from '@/lib/queries';
import { logger } from '@/lib/logger';

const log = logger.scope('changelog');

/**
 * „Was ist neu?“ in der Kopfzeile: zeigt den Nutzer-Changelog (`public/changelog/<sprache>.md`).
 * Neue Einträge seit dem letzten Öffnen sind markiert; ein Punkt am Symbol zeigt ungelesene an.
 * Beim Öffnen wird die neueste Version am Account als gelesen gespeichert.
 */
export function ChangelogButton() {
    const { user } = useAuth();
    const { t, language } = useI18n();
    const queryClient = useQueryClient();
    const [open, setOpen] = useState(false);
    // Stand beim Öffnen merken, damit die Markierung „Neu“ während des Lesens stehen bleibt
    const [seenWhenOpened, setSeenWhenOpened] = useState<string | null | undefined>(undefined);

    const onboarding = useOnboarding(!!user);
    const changelog = useQuery({ queryKey: ['changelog', language], queryFn: () => fetchChangelog(language), staleTime: 60 * 60 * 1000 });

    const entries = changelog.data ?? [];
    const latest = entries[0]?.version;
    const lastSeen = onboarding.data?.lastSeenChangelog ?? null;
    const hasUnread = !!latest && !!onboarding.data && isNewEntry(latest, lastSeen);

    const markRead = async () => {
        if (!latest || !hasUnread) return;
        try {
            queryClient.setQueryData(queryKeys.onboarding, await updateOnboarding({ lastSeenChangelog: latest }));
        } catch (error) {
            log.warn('Could not save changelog state', { error });
        }
    };

    useEffect(() => {
        if (open && seenWhenOpened === undefined) {
            setSeenWhenOpened(lastSeen);
            void markRead();
        }
        if (!open) setSeenWhenOpened(undefined);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    const marker = seenWhenOpened === undefined ? lastSeen : seenWhenOpened;
    const newCount = useMemo(() => entries.filter(e => isNewEntry(e.version, marker)).length, [entries, marker]);

    if (!user) return null;

    return (
        <>
            <Tooltip>
                <TooltipTrigger asChild>
                    <Button variant="ghost" size="icon" className="relative h-9 w-9" onClick={() => setOpen(true)} data-tour="header-changelog" aria-label={t("What's new")}>
                        <Sparkles className="h-4 w-4" />
                        {hasUnread && <span data-testid="changelog-unread" className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-amber-500" />}
                    </Button>
                </TooltipTrigger>
                <TooltipContent>{t("What's new")}</TooltipContent>
            </Tooltip>

            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2"><Sparkles className="h-5 w-5 text-amber-500" /> {t("What's new")}</DialogTitle>
                        <DialogDescription>
                            {newCount > 0 ? t('{{count}} new version(s) since your last visit.', { count: newCount }) : t('You are up to date.')}
                        </DialogDescription>
                    </DialogHeader>

                    {changelog.isLoading && <p className="text-sm text-muted-foreground">{t('Loading...')}</p>}
                    {!changelog.isLoading && entries.length === 0 && <p className="text-sm text-muted-foreground">{t('No changes recorded yet.')}</p>}

                    <div className="space-y-6">
                        {entries.map(entry => {
                            const isNew = isNewEntry(entry.version, marker);
                            return (
                                <section key={entry.version} data-testid="changelog-entry" data-version={entry.version} className={`rounded-lg border p-4 ${isNew ? 'border-amber-500/60 bg-amber-500/5' : 'opacity-80'}`}>
                                    <h3 className="font-headline text-lg flex items-center gap-2">
                                        {t('Version')} {entry.version}
                                        {entry.label && <span className="text-sm font-normal text-muted-foreground">{entry.label}</span>}
                                        {isNew && <Badge data-testid="changelog-new" className="bg-amber-500 text-black hover:bg-amber-500">{t('New')}</Badge>}
                                    </h3>
                                    <div className="prose dark:prose-invert prose-sm max-w-none mt-2">
                                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{entry.body}</ReactMarkdown>
                                    </div>
                                </section>
                            );
                        })}
                    </div>
                </DialogContent>
            </Dialog>
        </>
    );
}
