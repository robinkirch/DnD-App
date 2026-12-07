'use client';

import { Suspense, useState, FormEvent, useEffect, ChangeEvent, useRef } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/context/auth-context';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { User as UserIcon, Upload, ArrowLeft } from 'lucide-react';
import { useI18n } from '@/context/i18n-context';
import { resizeImage } from '@/lib/utils'
import { AuthShell } from '@/components/account/auth-shell';

import { checkUsernameExists } from '@/lib/authService';
import { ApiError } from '@/lib/api-error';
import { PASSWORD_MIN_LENGTH, type RecoveryMethod } from '@tavern/shared';
import { enterTavern } from '@/components/account/enter-tavern';
import { RoleHelp } from '@/components/account/role-help';
import { RecoveryChoice } from '@/components/account/recovery-choice';
import { toast } from '@/hooks/use-toast';
import { logger } from '@/lib/logger';
import { pathAfterLogin, pendingInvite } from '@/lib/pending-invite';

const log = logger.scope('login');

export default function LoginPage() {
    return <Suspense><Login /></Suspense>;
}

function Login() {
    const params = useSearchParams();
    const [formState, setFormState] = useState<'initial' | 'login' | 'register'>('initial');
    const [username, setUsername] = useState(params.get('username') ?? '');
    const [password, setPassword] = useState('');
    const [role, setRole] = useState<'player' | 'dm'>('player');
    const [recoveryMethod, setRecoveryMethod] = useState<RecoveryMethod>('dm');
    const [email, setEmail] = useState('');
    const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const router = useRouter();
    // Use both login and register functions from the auth context
    const { login, register, user, loading } = useAuth();
    const { t, language } = useI18n();
    const fileInputRef = useRef<HTMLInputElement>(null);

    // Läuft gerade eine Anmeldung? Dann erst nach dem Gang in die Taverne weiterleiten.
    const submitting = useRef(false);
    const [pending, setPending] = useState(false);
    const [invited, setInvited] = useState(false);
    useEffect(() => setInvited(!!pendingInvite()), []);
    const finishEntering = useRef<() => void>(undefined);
    useEffect(() => () => finishEntering.current?.(), []);

    // Bereits angemeldet → Dashboard. Ist das Token abgelaufen, meldet der 401-Interceptor dort ab.
    useEffect(() => {
        if (!loading && user && !submitting.current) router.push(pathAfterLogin());
    }, [user, loading, router]);

    const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            try {
                const resizedImage = await resizeImage(file, 128, 128);
                setAvatarPreview(resizedImage);
            } catch (err) {
                log.warn('Failed to resize avatar image', { error: err });
                const reader = new FileReader();
                reader.onloadend = () => {
                    setAvatarPreview(reader.result as string);
                };
                reader.readAsDataURL(file);
            }
        }
    };

    const handleInitialSubmit = async (e: FormEvent) => {
        e.preventDefault();
        setError(null);
        if (!username.trim()) {
            setError(t('Username is required.'));
            return;
        }
        try {
            const { exists } = await checkUsernameExists(username.trim());
            if (exists) {
                setFormState('login');
            } else {
                setFormState('register');
            }
        } catch (err) {
            const error = err instanceof Error ? err.message : String(err);
            setError(t('Error {{Error}}', { Error: error }));
        }
    };

    const handleAuthSubmit = async (e: FormEvent) => {
        e.preventDefault();
        if (submitting.current) return;
        setError(null);
        if (!username.trim() || !password.trim()) {
            setError(t('Username and password are required.'));
            return;
        }

        if (formState === 'register') {
            if (password.trim().length < PASSWORD_MIN_LENGTH) {
                setError(t('The password needs at least {{count}} characters.', { count: PASSWORD_MIN_LENGTH }));
                return;
            }
            if (recoveryMethod === 'email' && !email.trim()) {
                setError(t('Please enter your email address.'));
                return;
            }
        }

        submitting.current = true;
        setPending(true);
        try {
            let result: { mustChangePassword: boolean };
            if (formState === 'login') {
                result = await login(username.trim(), password.trim());
            } else {
                result = await register({
                    username: username.trim(),
                    password: password.trim(),
                    role,
                    avatar: avatarPreview,
                    recoveryMethod,
                    email: recoveryMethod === 'email' ? email.trim() : null,
                    language,
                });
            }
            // Mit Einmal-Passwort zeigt das AccountGate zuerst „neues Passwort wählen“ – dann noch nicht in die Taverne
            // Mit einer Einladung geht die Tür erst beim Beitritt auf (app/join)
            if (!result.mustChangePassword && !pendingInvite()) finishEntering.current = await enterTavern();
            router.push(pathAfterLogin());
        } catch (err: any) {
            submitting.current = false;
            setPending(false);
            if (err instanceof ApiError && err.status === 429) {
                setError(t('Too many attempts. Please wait a while and try again.'));
            } else if (formState === 'register' && err instanceof ApiError && err.status === 400) {
                setError(t('Please check your details: {{error}}', { error: err.message }));
            } else {
                setError(t('Failed to log in or create account. Please try a different username or check your credentials.'));
            }
        }
    };

    const renderFormContent = () => {
        if (formState === 'initial') {
            return (
                <>
                    <div className="space-y-2">
                        <Label htmlFor="username">{t('Username')}</Label>
                        <Input
                            id="username"
                            type="text"
                            placeholder={t('e.g. Elminster')}
                            value={username}
                            onChange={(e) => setUsername(e.target.value)}
                            required
                            autoComplete="username"
                            className="text-base"
                        />
                        <p className="text-sm text-muted-foreground">{t('New here? Just enter the name you would like to have.')}</p>
                    </div>
                </>
            );
        } else {
            return (
                <>
                    <div className="space-y-2">
                        <Label htmlFor="username">{t('Username')}</Label>
                        <Input
                            id="username"
                            type="text"
                            value={username}
                            readOnly
                            className="text-base font-bold"
                        />
                    </div>
                    <div className="space-y-2">
                        <Label htmlFor="password">{t('Password')}</Label>
                        <Input
                            id="password"
                            type="password"
                            placeholder={t('Secure Password')}
                            autoComplete={formState === 'login' ? 'current-password' : 'new-password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                            className="text-base"
                        />
                    </div>
                    {formState === 'register' && (
                        <>
                            <div className="space-y-2">
                                <Label>{t('Profile Picture')}</Label>
                                <div className="flex items-center gap-4">
                                    <Avatar className="h-16 w-16">
                                        <AvatarImage src={avatarPreview ?? undefined} alt="Avatar Preview" />
                                        <AvatarFallback className='bg-muted'>
                                            <UserIcon className="h-8 w-8 text-muted-foreground" />
                                        </AvatarFallback>
                                    </Avatar>
                                    <Button type="button" variant="outline" onClick={() => fileInputRef.current?.click()}>
                                        <Upload className="mr-2 h-4 w-4" />
                                        {t('Upload Image')}
                                    </Button>
                                    <input
                                        type="file"
                                        ref={fileInputRef}
                                        onChange={handleAvatarChange}
                                        className="hidden"
                                        accept="image/*"
                                    />
                                </div>
                            </div>
                            <div className="space-y-2">
                                <div className="flex items-center gap-2">
                                    <Label>{t('Role')}</Label>
                                    <RoleHelp />
                                </div>
                                <RadioGroup defaultValue="player" value={role} onValueChange={(value: 'player' | 'dm') => { setRole(value); if (value === 'dm') setRecoveryMethod('email'); }} className="flex gap-4 pt-1">
                                    <div className="flex items-center space-x-2">
                                        <RadioGroupItem value="player" id="player" />
                                        <Label htmlFor="player" className="font-normal">{t('Player')}</Label>
                                    </div>
                                    <div className="flex items-center space-x-2">
                                        <RadioGroupItem value="dm" id="dm" />
                                        <Label htmlFor="dm" className="font-normal">{t('Dungeon Master')}</Label>
                                    </div>
                                </RadioGroup>
                            </div>
                            <RecoveryChoice
                                method={recoveryMethod}
                                onMethodChange={setRecoveryMethod}
                                email={email}
                                onEmailChange={setEmail}
                                emailRequired={role === 'dm'}
                            />
                        </>
                    )}
                    {formState === 'login' && (
                        <div className="text-right">
                            <Link href={`/forgot-password?username=${encodeURIComponent(username.trim())}`} className="text-sm text-muted-foreground underline-offset-4 hover:text-primary hover:underline">
                                {t('Forgot your password?')}
                            </Link>
                        </div>
                    )}
                </>
            );
        }
    };

    return (
        <AuthShell
            title={formState === 'initial' ? t('Welcome, Traveler') : formState === 'login' ? t('Welcome Back') : t('New Traveler')}
            description={formState === 'initial'
                ? t('What name do you go by in these parts?')
                : formState === 'login' ? t('Please enter your password to log in.') : t('A new journey awaits! Please fill in your details.')}
        >
            <form onSubmit={formState === 'initial' ? handleInitialSubmit : handleAuthSubmit} className="space-y-4">
                {invited && <p className="rounded-lg border border-primary/50 px-3 py-2 text-sm" role="status" data-testid="invite-hint">{t('You have been invited to a campaign. Sign in or create an account to join.')}</p>}
                {renderFormContent()}
                {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                <div className="space-y-2 pt-2">
                    <Button type="submit" className="w-full" disabled={pending}>
                        {formState === 'initial' && t('Continue')}
                        {formState === 'login' && t('Enter the Tavern')}
                        {formState === 'register' && t('Join the Journey')}
                    </Button>
                    {formState !== 'initial' && (
                        <Button type="button" variant="ghost" disabled={pending} onClick={() => { setError(null); setFormState('initial'); }} className="w-full">
                            <ArrowLeft className="h-4 w-4 mr-2" />
                            {t('Back')}
                        </Button>
                    )}
                </div>
            </form>
        </AuthShell>
    );
}
