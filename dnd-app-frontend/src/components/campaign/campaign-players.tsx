'use client';

import { UserMinus } from 'lucide-react';
import { campaignDmUsername } from '@tavern/shared';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';
import { removeCampaignPlayer } from '@/lib/data-service';
import { queryKeys, useInvalidate } from '@/lib/queries';
import type { Campaign } from '@/lib/types';
import { InvitePanel } from './invite-panel';

/** Kampagnen-Einstellungen: Spieler per Link einladen und entfernen. Wirkt sofort, ohne „Speichern“. */
export function CampaignPlayers({ campaign }: { campaign: Campaign }) {
    const { t } = useI18n();
    const invalidate = useInvalidate();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const players = campaign.invitedUsernames.filter(p => p.username !== campaignDmUsername(campaign));

    const askRemove = (username: string, name: string) => showConfirm(
        t('Remove player'),
        t('{{name}} loses access to this campaign at once, and the current invitation link stops working. Character and inventory are kept in case they join again.', { name }),
        t('Player removed'),
        async () => {
            await removeCampaignPlayer(campaign.id, username);
            await invalidate(queryKeys.campaign(campaign.id), queryKeys.campaigns);
        },
        t('The player could not be removed.'),
    );

    return (
        <div className="space-y-6">
            {confirmDialog}
            <div className="space-y-3">
                <Label className="block text-lg font-medium">{t('Invite players')}</Label>
                <p className="text-sm text-muted-foreground">{t('Send this link to your group. New players can create an account with it.')}</p>
                <InvitePanel campaignId={campaign.id} />
            </div>
            <div className="space-y-3">
                <Label className="block text-lg font-medium">{t('Players')}</Label>
                {players.length === 0 ? <p className="text-sm text-muted-foreground">{t('No players have joined yet.')}</p> : (
                    <ul className="divide-y rounded-lg border">
                        {players.map(({ username, characterName }) => {
                            const name = characterName ? `${characterName} (${username})` : username;
                            return (
                                <li key={username} className="flex items-center justify-between gap-2 p-3" data-testid="campaign-player" data-username={username}>
                                    <span className="min-w-0 truncate font-medium">{name}</span>
                                    <Button type="button" variant="outline" size="sm" onClick={() => askRemove(username, name)} aria-label={`${t('Remove')}: ${name}`}>
                                        <UserMinus className="mr-2 h-4 w-4" />{t('Remove')}
                                    </Button>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>
        </div>
    );
}
