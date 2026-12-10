'use client';

import { useState } from 'react';
import { Copy, KeyRound, LockOpen, Mail, ShieldAlert } from 'lucide-react';
import type { TemporaryPasswordResponse } from '@tavern/shared/schemas';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { errorText } from '@/lib/api-error';
import { createTemporaryPassword, resetLoginLock } from '@/lib/data-service';
import { queryKeys, useAccountRecovery, useInvalidate } from '@/lib/queries';
import { useConfirmDialog } from '@/hooks/use-confirm-dialog';

/**
 * Kampagnen-Einstellungen (nur DM): Einmal-Passwort für Spieler mit der DM-Methode erzeugen.
 * Das Passwort erscheint einmal in einem Fenster (unten im Dialog sah man es nicht); der Spieler muss danach ein eigenes wählen.
 * Außerdem: Login-Sperre nach zu vielen Fehlversuchen aufheben (gilt auch für Spieler mit E-Mail-Methode).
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

    const unlock = async (username: string) => {
        try {
            await resetLoginLock(campaignId, username);
            toast({ title: t('Login unlocked') });
            await invalidate(queryKeys.accountRecovery(campaignId));
        } catch (error) {
            toast({ title: t('Could not unlock'), description: errorText(error), variant: 'destructive' });
        }
    };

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
                                {player.loginLocked && (
                                    <p className="flex items-center gap-1 text-xs font-semibold text-destructive" data-testid="login-locked">
                                        <ShieldAlert className="h-3 w-3" />{t('Locked after too many wrong sign-ins')}
                                    </p>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-2">
                            {player.loginLocked && (
                                <Button type="button" variant="outline" size="sm" onClick={() => void unlock(player.username)} data-testid="login-unlock">
                                    <LockOpen className="mr-2 h-4 w-4" /> {t('Lift lock')}
                                </Button>
                            )}
                            {player.canReset && (
                                <Button type="button" variant="outline" size="sm" onClick={() => askCreate(player.username, name)}>
                                    <KeyRound className="mr-2 h-4 w-4" /> {t('Create one-time password')}
                                </Button>
                            )}
                            </div>
                        </li>
                    );
                })}
            </ul>

            <Dialog open={!!issued} onOpenChange={open => { if (!open) setIssued(null); }}>
                <DialogContent className="sm:max-w-md" data-testid="temporary-password">
                    <DialogHeader>
                        <DialogTitle>{t('One-time password for {{name}}:', { name: issued?.username ?? '' })}</DialogTitle>
                        <DialogDescription>
                            {issued && t('Valid until {{time}}. Give it to the player in person – it will not be shown again.', { time: formatTime(issued.result.expiresAt) })}
                        </DialogDescription>
                    </DialogHeader>
                    <div className="flex items-center justify-center gap-2 py-2">
                        <code className="rounded border bg-muted px-4 py-2 font-mono text-2xl tracking-wider" data-testid="temporary-password-value">{issued?.result.password}</code>
                        <Button type="button" variant="ghost" size="icon" onClick={() => issued && void copy(issued.result.password)} aria-label={t('Copy')}>
                            <Copy className="h-4 w-4" />
                        </Button>
                    </div>
                    <DialogFooter><Button type="button" onClick={() => setIssued(null)}>{t('Close')}</Button></DialogFooter>
                </DialogContent>
            </Dialog>
        </div>
    );
}
