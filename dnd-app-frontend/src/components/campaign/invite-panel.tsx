'use client';

import { useState } from 'react';
import { Copy, Link2, Link2Off, RefreshCw } from 'lucide-react';
import { DEFAULT_INVITE_DAYS, INVITE_DAYS } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { createCampaignInvite, deleteCampaignInvite } from '@/lib/data-service';
import { queryKeys, useCampaignInvite, useInvalidate } from '@/lib/queries';

/** Einladungslink einer Kampagne (nur DM): erzeugen, kopieren, ersetzen, zurückziehen. Wirkt sofort, ohne Speichern. */
export function InvitePanel({ campaignId }: { campaignId: string }) {
    const { t, language } = useI18n();
    const invalidate = useInvalidate();
    const { data: invite, isPending, isError } = useCampaignInvite(campaignId);
    const [days, setDays] = useState<number>(DEFAULT_INVITE_DAYS);
    const [busy, setBusy] = useState(false);

    const run = async (action: () => Promise<unknown>) => {
        setBusy(true);
        try {
            await action();
            await invalidate(queryKeys.campaignInvite(campaignId));
        } catch (error) {
            toast({ title: t('Error'), description: errorText(error), variant: 'destructive' });
        } finally {
            setBusy(false);
        }
    };

    const url = invite ? `${window.location.origin}/join?token=${encodeURIComponent(invite.token)}` : '';
    const copy = async () => {
        try {
            await navigator.clipboard.writeText(url);
            toast({ title: t('Copied') });
        } catch {
            // Zwischenablage nicht verfügbar (z. B. ohne HTTPS): der Link steht sichtbar da
            toast({ title: t('Please select the link and copy it yourself.') });
        }
    };

    if (isPending) return <p className="text-sm text-muted-foreground">{t('Loading...')}</p>;
    if (isError) return <p className="text-sm text-destructive" role="alert">{t('The invitation link could not be loaded.')}</p>;

    return (
        <div className="min-w-0 space-y-3" data-testid="invite-panel">
            {invite && (
                <div className="space-y-2 rounded-lg border p-3">
                    <div className="flex items-center gap-2">
                        <code className="min-w-0 flex-1 select-all break-all rounded bg-muted px-2 py-1.5 text-sm" data-testid="invite-link">{url}</code>
                        <Button type="button" onClick={copy}><Copy className="mr-2 h-4 w-4" />{t('Copy')}</Button>
                    </div>
                    <p className="text-sm text-muted-foreground">
                        {t('Valid until {{time}}. Anyone with this link can join.', { time: new Date(invite.expiresAt).toLocaleString(language === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }) })}
                    </p>
                </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
                <Select value={String(days)} onValueChange={value => setDays(Number(value))}>
                    <SelectTrigger className="w-40" aria-label={t('Link is valid for')} data-testid="invite-days"><SelectValue /></SelectTrigger>
                    <SelectContent>
                        {INVITE_DAYS.map(n => <SelectItem key={n} value={String(n)}>{n === 1 ? t('1 day') : t('{{count}} days', { count: n })}</SelectItem>)}
                    </SelectContent>
                </Select>
                <Button type="button" variant={invite ? 'outline' : 'default'} disabled={busy} onClick={() => run(() => createCampaignInvite(campaignId, days))} data-testid="invite-create">
                    {invite ? <><RefreshCw className="mr-2 h-4 w-4" />{t('Replace link')}</> : <><Link2 className="mr-2 h-4 w-4" />{t('Create invitation link')}</>}
                </Button>
                {invite && (
                    <Button type="button" variant="ghost" disabled={busy} onClick={() => run(() => deleteCampaignInvite(campaignId))} data-testid="invite-revoke">
                        <Link2Off className="mr-2 h-4 w-4" />{t('Deactivate link')}
                    </Button>
                )}
            </div>
        </div>
    );
}

export function InviteDialog({ campaign, onClose }: { campaign: { id: string; name: string } | null; onClose: () => void }) {
    const { t } = useI18n();
    return (
        <Dialog open={!!campaign} onOpenChange={open => !open && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle className="font-headline">{t('Invite players')}{campaign && `: ${campaign.name}`}</DialogTitle>
                    <DialogDescription>{t('Send this link to your group. New players can create an account with it.')}</DialogDescription>
                </DialogHeader>
                {campaign && <InvitePanel campaignId={campaign.id} />}
            </DialogContent>
        </Dialog>
    );
}
