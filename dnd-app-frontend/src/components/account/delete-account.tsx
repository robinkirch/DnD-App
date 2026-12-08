'use client';

import { useState, type FormEvent } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { useI18n } from '@/context/i18n-context';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from '@/hooks/use-toast';
import { ApiError, errorText } from '@/lib/api-error';
import { deleteAccount } from '@/lib/authService';

/** Profil: eigenes Konto endgültig löschen (Sicherheitsabfrage mit Passwort). */
export function DeleteAccount() {
    const { t } = useI18n();
    const { user, logout } = useAuth();
    const [open, setOpen] = useState(false);
    const [password, setPassword] = useState('');
    const [pending, setPending] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const toggle = (next: boolean) => {
        if (pending) return;
        setOpen(next);
        setPassword('');
        setError(null);
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        setPending(true);
        setError(null);
        try {
            await deleteAccount(password);
            toast({ title: t('Your account has been deleted') });
            logout();
        } catch (err) {
            const status = err instanceof ApiError ? err.status : undefined;
            setError(status === 403 ? t('The password is not correct.')
                // Die Meldung endet mit den Namen der eigenen Kampagnen und Grimoires
                : status === 409 ? t('Delete your campaigns and grimoires first: {{names}}', { names: errorText(err)?.split(': ').slice(1).join(': ') ?? '' })
                : status === 503 ? t('The database of one of your campaigns cannot be reached. Please try again later.')
                : errorText(err) ?? t('Something went wrong during this action.'));
            setPending(false);
        }
    };

    return (
        <div className="border-t pt-4">
            <Button type="button" variant="outline" className="w-full text-destructive hover:border-destructive" onClick={() => toggle(true)} data-testid="delete-account">
                <Trash2 className="mr-2 h-4 w-4" />{t('Delete account')}
            </Button>
            <Dialog open={open} onOpenChange={toggle}>
                <DialogContent className="sm:max-w-[440px]" data-testid="delete-account-dialog">
                    <form onSubmit={submit} className="space-y-4">
                        <DialogHeader>
                            <DialogTitle>{t('Really delete the account "{{name}}"?', { name: user?.username ?? '' })}</DialogTitle>
                            <DialogDescription>{t('This cannot be undone. You leave all campaigns. Your characters, their items and your entries stay with the group, but without your username.')}</DialogDescription>
                        </DialogHeader>
                        {user?.role === 'dm' && <p className="text-sm">{t('Your own game templates are deleted as well. You have to delete your campaigns and grimoires yourself first.')}</p>}
                        <div className="space-y-2">
                            <Label htmlFor="delete-account-password">{t('Enter your password to confirm')}</Label>
                            <Input id="delete-account-password" type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} />
                        </div>
                        {error && <p className="text-sm font-medium text-destructive" role="alert">{error}</p>}
                        <DialogFooter>
                            <Button type="button" variant="outline" onClick={() => toggle(false)} disabled={pending}>{t('Cancel')}</Button>
                            <Button type="submit" variant="destructive" disabled={!password || pending} data-testid="delete-account-confirm">
                                {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t('Delete account permanently')}
                            </Button>
                        </DialogFooter>
                    </form>
                </DialogContent>
            </Dialog>
        </div>
    );
}
