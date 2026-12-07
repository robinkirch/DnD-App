'use client';

import type { User } from '@/lib/types';
import type { Recovery } from '@tavern/shared/schemas';
import { createContext, useContext, useState, useEffect, useCallback, ReactNode } from 'react';
import { useRouter, usePathname } from 'next/navigation';
import { loginUser, registerUser, setPasswordAfterTemporaryLogin, tokenRequiresPasswordChange, type RegisterInput } from '@/lib/authService';
import { getCharacterData, getMe } from '@/lib/data-service';
import { setUnauthorizedHandler } from '@/lib/api';
import { ApiError } from '@/lib/api-error';
import { STORAGE_KEYS } from '@/lib/config';
import { useQueryClient } from '@tanstack/react-query';
import { logger } from '@/lib/logger';
import { rememberInvite } from '@/lib/pending-invite';

const log = logger.scope('auth');

type StoredUser = Omit<User, 'characterData'>;

interface AuthContextType {
    user: User | null;
    loading: boolean;
    /** Angemeldet mit Einmal-Passwort vom DM: erst ein neues Passwort setzen. */
    mustChangePassword: boolean;
    login: (username: string, password: string) => Promise<{ mustChangePassword: boolean }>;
    register: (input: RegisterInput) => Promise<{ mustChangePassword: boolean }>;
    logout: () => void;
    /** Sitzung nach einer Profiländerung übernehmen (neues Token, ggf. neuer Username). */
    updateSession: (profile: StoredUser, token: string) => Promise<void>;
    /** Neues Passwort nach Anmeldung mit Einmal-Passwort. */
    completePasswordChange: (newPassword: string) => Promise<void>;
    /** Geänderte Wiederherstellungs-Daten übernehmen (nach PATCH /me/recovery). */
    setRecovery: (recovery: Recovery) => void;
    /** Charaktere je Kampagne neu laden (nach dem Beitritt zu einer Kampagne). */
    refreshCharacters: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/** Seiten ohne Anmeldung (Login, Passwort vergessen/zurücksetzen, E-Mail bestätigen, rechtliche Seiten). */
const PUBLIC_PATHS = ['/login', '/forgot-password', '/reset-password', '/verify-email'];
export const isPublicPath = (pathname: string) => PUBLIC_PATHS.includes(pathname) || pathname.startsWith('/legal/');

const basicUserOf = (profile: StoredUser): StoredUser => ({
    username: profile.username,
    role: profile.role,
    avatar: profile.avatar ?? null,
    recovery: profile.recovery,
});

export function AuthProvider({ children }: { children: ReactNode }) {
    const [user, setUser] = useState<User | null>(null);
    const [loading, setLoading] = useState(true);
    const [mustChangePassword, setMustChangePassword] = useState(false);

    const router = useRouter();
    const pathname = usePathname();
    const queryClient = useQueryClient();

    const fetchFullUserData = async (basicUser: StoredUser, restricted = false): Promise<User> => {
        // Mit Einmal-Passwort-Sitzung sind nur /me und /me/password erlaubt
        if (restricted) return { ...basicUser, characterData: {} };
        try {
            const characterData = await getCharacterData();
            return { ...basicUser, characterData };
        } catch (error) {
            log.warn('Failed to fetch character data', { error });
            return { ...basicUser, characterData: {} };
        }
    };

    const storeUser = (basicUser: StoredUser) => {
        try {
            localStorage.setItem(STORAGE_KEYS.user, JSON.stringify(basicUser));
        } catch (error) {
            log.warn('Failed to store session in localStorage', { error });
        }
    };

    const logout = useCallback(() => {
        try {
            localStorage.removeItem(STORAGE_KEYS.user);
            localStorage.removeItem(STORAGE_KEYS.token);
        } catch (error) {
            log.warn('Failed to clear session from localStorage', { error });
        }
        setUser(null);
        setMustChangePassword(false);
        // Zwischengespeicherte Daten des vorherigen Users verwerfen
        queryClient.clear();
    }, [queryClient]);

    // Abgelaufene/ungültige Sitzung → abmelden und zum Login
    useEffect(() => {
        setUnauthorizedHandler(() => {
            logout();
            router.push('/login');
        });
        return () => setUnauthorizedHandler(null);
    }, [logout, router]);

    useEffect(() => {
        if (!loading && !user && !isPublicPath(pathname)) {
            // Einladungslink: nach der Anmeldung dort weitermachen
            if (pathname === '/join') rememberInvite(new URLSearchParams(window.location.search).get('token'));
            router.push('/login');
        }
    }, [user, loading, pathname, router]);

    useEffect(() => {
        const initializeAuth = async () => {
            try {
                const storedUser = localStorage.getItem(STORAGE_KEYS.user);
                const token = localStorage.getItem(STORAGE_KEYS.token);
                if (storedUser && token) {
                    let basicUser: StoredUser = JSON.parse(storedUser);
                    const restricted = tokenRequiresPasswordChange(token);
                    // Bild-URLs sind signiert und laufen ab → Profil frisch laden (bei 401 meldet api.ts ab)
                    try {
                        basicUser = basicUserOf(await getMe());
                        storeUser(basicUser);
                    } catch (error) {
                        // Sitzung ungültig (z. B. Passwort geändert): der 401-Handler hat schon abgemeldet
                        if (error instanceof ApiError && error.status === 401) return;
                        log.warn('Could not refresh profile', { error });
                    }
                    setMustChangePassword(restricted);
                    setUser(await fetchFullUserData(basicUser, restricted));
                } else {
                    localStorage.removeItem(STORAGE_KEYS.user);
                }
            } catch {
                localStorage.removeItem(STORAGE_KEYS.user);
            } finally {
                setLoading(false);
            }
        };
        initializeAuth();
    }, []);

    const login = async (username: string, password: string): Promise<{ mustChangePassword: boolean }> => {
        const { token: _token, mustChangePassword: restricted = false, ...profile } = await loginUser({ username, password });
        const basicUser = basicUserOf(profile);
        storeUser(basicUser);
        setMustChangePassword(restricted);
        setUser(await fetchFullUserData(basicUser, restricted));
        return { mustChangePassword: restricted };
    };

    const updateSession = async (profile: StoredUser, token: string): Promise<void> => {
        const basicUser = basicUserOf(profile);
        try {
            localStorage.setItem(STORAGE_KEYS.token, token);
        } catch (error) {
            log.warn('Failed to store session in localStorage', { error });
        }
        storeUser(basicUser);
        setMustChangePassword(false);
        setUser(await fetchFullUserData(basicUser));
    };

    const completePasswordChange = async (newPassword: string): Promise<void> => {
        const { user: profile, token } = await setPasswordAfterTemporaryLogin(newPassword);
        await updateSession(profile, token);
    };

    const setRecovery = (recovery: Recovery) => {
        setUser(current => {
            if (!current) return current;
            const next = { ...current, recovery };
            const { characterData: _characterData, ...basic } = next;
            storeUser(basic);
            return next;
        });
    };

    const refreshCharacters = async () => {
        try {
            const characterData = await getCharacterData();
            setUser(current => current && { ...current, characterData });
        } catch (error) {
            log.warn('Failed to fetch character data', { error });
        }
    };

    const register = async (input: RegisterInput): Promise<{ mustChangePassword: boolean }> => {
        await registerUser(input);
        return login(input.username, input.password);
    };

    return (
        <AuthContext.Provider value={{ user, loading, mustChangePassword, login, register, logout, updateSession, completePasswordChange, setRecovery, refreshCharacters }}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
}
