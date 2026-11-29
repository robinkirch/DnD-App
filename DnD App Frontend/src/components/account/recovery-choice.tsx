'use client';

import type { RecoveryMethod } from '@tavern/shared';
import { Mail, ShieldCheck } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useI18n } from '@/context/i18n-context';
import { cn } from '@/lib/utils';

interface RecoveryChoiceProps {
    method: RecoveryMethod;
    onMethodChange: (method: RecoveryMethod) => void;
    email: string;
    onEmailChange: (email: string) => void;
    /** Accounts mit Rolle DM müssen die E-Mail-Methode nutzen. */
    emailRequired?: boolean;
    /** Präfix für IDs (mehrere Instanzen auf einer Seite). */
    idPrefix?: string;
}

/**
 * Auswahl der Passwort-Wiederherstellung: über den DM (Standard, keine Daten) oder per E-Mail.
 * Mit kurzem Infotext je Methode und dem E-Mail-Feld bei „E-Mail“.
 */
export function RecoveryChoice({ method, onMethodChange, email, onEmailChange, emailRequired = false, idPrefix = 'recovery' }: RecoveryChoiceProps) {
    const { t } = useI18n();
    const options: { value: RecoveryMethod; icon: typeof Mail; title: string; text: string; disabled?: boolean }[] = [
        {
            value: 'dm',
            icon: ShieldCheck,
            title: t('Via my DM'),
            text: emailRequired
                ? t('Not available for Dungeon Masters: nobody could reset your password.')
                : t('No email needed. If you forget your password, the DM of one of your campaigns can create a one-time password for you.'),
            disabled: emailRequired,
        },
        {
            value: 'email',
            icon: Mail,
            title: t('Via email'),
            text: t('You can reset your password yourself with a link. We only use your address for this and you can remove it at any time.'),
        },
    ];

    return (
        <div className="space-y-3" data-testid="recovery-choice">
            <Label>{t('Password recovery')}</Label>
            <RadioGroup value={method} onValueChange={value => onMethodChange(value as RecoveryMethod)} className="gap-2">
                {options.map(({ value, icon: Icon, title, text, disabled }) => (
                    <label
                        key={value}
                        htmlFor={`${idPrefix}-${value}`}
                        className={cn('flex cursor-pointer gap-3 rounded-lg border p-3 transition-colors',
                            method === value ? 'border-primary bg-primary/5' : 'border-border hover:border-muted-foreground',
                            disabled && 'cursor-not-allowed opacity-60')}
                    >
                        <RadioGroupItem value={value} id={`${idPrefix}-${value}`} disabled={disabled} className="mt-1" />
                        <span className="space-y-1">
                            <span className="flex items-center gap-2 font-medium"><Icon className="h-4 w-4" /> {title}</span>
                            <span className="block text-xs text-muted-foreground">{text}</span>
                        </span>
                    </label>
                ))}
            </RadioGroup>
            {method === 'email' && (
                <div className="space-y-2">
                    <Label htmlFor={`${idPrefix}-email`}>{t('Email')}</Label>
                    <Input
                        id={`${idPrefix}-email`}
                        type="email"
                        autoComplete="email"
                        placeholder={t('name@example.org')}
                        value={email}
                        onChange={e => onEmailChange(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">{t('We will send you a link to confirm the address.')}</p>
                </div>
            )}
        </div>
    );
}
