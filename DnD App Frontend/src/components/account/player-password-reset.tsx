'use client';

import { useState } from 'react';
import { Copy, KeyRound, Mail } from 'lucide-react';
import type { TemporaryPasswordResponse } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { createTemporaryPassword } from '@/lib/data-service';
import { queryKeys, useAccountRecovery, useInvalidate } from '@/lib/queries';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';

/**
 * Kampagnen-Einstellungen (nur DM): Einmal-Passwort für Spieler mit der DM-Methode erzeugen.
 * Das Passwort wird nur einmal angezeigt; der Spieler muss danach ein eigenes wählen.
 */
export function PlayerPasswordReset({ campaignId }: { campaignId: string }) {
    const { t, language } = useI18n();
    const invalidate = useInvalidate();
    const { showConfirm, confirmDialog } = useConfirmDialog();
    const { data: players = [], isPending } = useAccountRecovery(campaignId);
    const [issued, setIssued] = useState<{ username: string; result: TemporaryPasswordResponse } | null>(null);

    const formatTime = (ms: number) => new Date(ms).toLocaleString(language === 'de' ? 'de-DE' : 'en-GB', { dateStyle: 'short', timeStyle: 'short' });

    // Fehler zeigt der Bestätigungsdialog als Toast
    const create = async (username: string) => {
        const result = await createTemporaryPassword(campaignId, username);
        setIssued({ username, result });
        await invalidate(queryKeys.accountRecovery(campaignId));
    };

    const askCreate = (username: string, name: string) => showConfirm(
        t('Create one-time password'),
        t('{{name}} can sign in once with it and must then choose a new password. Their current password stays valid.', { name }),
        t('Success'),
        () => create(username),
        t('One-time password could not be created'),
    );

    const copy = async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            toast({ title: t('Copied') });
        } catch {
            // Zwischenablage nicht verfügbar (z. B. ohne HTTPS) – Passwort steht sichtbar da
        }
    };

    return (
        <div className="space-y-3" data-testid="player-password-reset">
            {confirmDialog}
            <Label className="block text-lg font-medium">{t('Reset player passwords')}</Label>
            <p className="text-sm text-muted-foreground">
                {t('Players who chose “Via my DM” can get a one-time password from you if they forget theirs. It is valid for 24 hours and only once.')}
            </p>

            {isPending && <p className="text-sm text-muted-foreground">{t('Loading...')}</p>}
            {!isPending && players.length === 0 && <p className="text-sm text-muted-foreground">{t('Invite players to manage their permissions.')}</p>}

            <ul className="divide-y rounded-lg border">
                {players.map(player => {
                    const name = player.characterName ? `${player.characterName} (${player.username})` : player.username;
                    return (
                        <li key={player.username} className="flex flex-wrap items-center justify-between gap-2 p-3" data-testid="recovery-player" data-username={player.username}>
                            <div className="min-w-0">
                                <p className="truncate font-medium">{name}</p>
                                <p className="flex items-center gap-1 text-xs text-muted-foreground">
                                    {player.method === 'email' ? <><Mail className="h-3 w-3" /> {t('Resets by email')}</> : <><KeyRound className="h-3 w-3" /> {t('Via DM')}</>}
                                    {player.temporaryPasswordExpiresAt && <> · {t('One-time password active until {{time}}', { time: formatTime(player.temporaryPasswordExpiresAt) })}</>}
                                </p>
                            </div>
                            {player.canReset && (
                                <Button type="button" variant="outline" size="sm" onClick={() => askCreate(player.username, name)}>
                                    <KeyRound className="mr-2 h-4 w-4" /> {t('Create one-time password')}
                                </Button>
                            )}
                        </li>
                    );
                })}
            </ul>

            {issued && (
                <div className="space-y-2 rounded-lg border border-amber-600/60 bg-amber-950/30 p-3" role="status" data-testid="temporary-password">
                    <p className="text-sm">{t('One-time password for {{name}}:', { name: issued.username })}</p>
                    <div className="flex items-center gap-2">
                        <code className="rounded bg-background px-3 py-1.5 font-mono text-lg tracking-wider" data-testid="temporary-password-value">{issued.result.password}</code>
                        <Button type="button" variant="ghost" size="icon" onClick={() => copy(issued.result.password)} aria-label={t('Copy')}>
                            <Copy className="h-4 w-4" />
                        </Button>
                    </div>
                    <p className="text-xs text-muted-foreground">
                        {t('Valid until {{time}}. Give it to the player in person – it will not be shown again.', { time: formatTime(issued.result.expiresAt) })}
                    </p>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setIssued(null)}>{t('Hide')}</Button>
                </div>
            )}
        </div>
    );
}
