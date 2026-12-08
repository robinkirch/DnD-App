import type { MailLanguage, RecoveryMethod, UserRole } from '@tavern/shared';
import type { ChangePasswordResponse, LoginResponse, Recovery } from '@tavern/shared/schemas';
import api from './api';
import { STORAGE_KEYS } from './config';
import { toApiError } from './api-error';

/** Antwort von POST /auth/login (seit API 2.0 ohne `id`). */
export type { LoginResponse } from '@tavern/shared/schemas';

export interface RegisterInput {
    username: string;
    password: string;
    role: UserRole;
    avatar: string | null;
    recoveryMethod: RecoveryMethod;
    email?: string | null;
    language?: MailLanguage;
}

export const registerUser = async (userData: RegisterInput) => {
    try {
        const response = await api.post('/auth/register', userData);
        return response.data;
    } catch (error) {
        throw toApiError(error);
    }
};

export const loginUser = async (credentials: { username: string; password: string }): Promise<LoginResponse> => {
    try {
        const response = await api.post<LoginResponse>('/auth/login', credentials);
        if (response.data.token) {
            localStorage.setItem(STORAGE_KEYS.token, response.data.token);
        }
        return response.data;
    } catch (error) {
        throw toApiError(error);
    }
};

export const checkUsernameExists = async (username: string): Promise<{ exists: boolean }> => {
    try {
        const response = await api.get('/auth/username-exists', { params: { username } });
        return response.data;
    } catch (error) {
        throw toApiError(error);
    }
};

// ----------------------------------------------------------------------------- Passwort-Wiederherstellung

/** Reset-Link anfordern (Username oder E-Mail). Antwort ist immer gleich, auch wenn es den Account nicht gibt. */
export async function requestPasswordReset(identifier: string, language: MailLanguage): Promise<void> {
    await api.post('/auth/forgot-password', { identifier, language });
}

/** Neues Passwort mit dem Token aus der Mail setzen. */
export async function resetPassword(token: string, password: string): Promise<{ username: string }> {
    return (await api.post('/auth/reset-password', { token, password })).data;
}

/** E-Mail-Adresse mit dem Token aus der Mail bestätigen. */
export async function verifyEmail(token: string): Promise<{ username: string; email: string }> {
    return (await api.post('/auth/verify-email', { token })).data;
}

/** Methode wechseln oder Adresse ändern (`PATCH /me/recovery`). */
export async function updateRecovery(input: { currentPassword: string; method: RecoveryMethod; email?: string | null; language: MailLanguage }): Promise<Recovery> {
    return (await api.patch('/me/recovery', input)).data;
}

/** Bestätigungsmail erneut senden. */
export async function resendVerification(language: MailLanguage): Promise<Recovery> {
    return (await api.post('/me/recovery/resend', { language })).data;
}

/** Eigenes Konto endgültig löschen. Falsches Passwort → 403, eigene Kampagnen/Grimoires → 409. */
export async function deleteAccount(currentPassword: string): Promise<void> {
    await api.post('/me/delete', { currentPassword });
}

/** Neues Passwort nach Anmeldung mit Einmal-Passwort. */
export async function setPasswordAfterTemporaryLogin(newPassword: string): Promise<ChangePasswordResponse> {
    return (await api.post('/me/password', { newPassword })).data;
}

/** Steckt im Token der Hinweis „erst neues Passwort setzen“ (Anmeldung mit Einmal-Passwort)? */
export function tokenRequiresPasswordChange(token: string | null): boolean {
    if (!token) return false;
    try {
        const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
        return payload?.pwc === true;
    } catch {
        return false;
    }
}
