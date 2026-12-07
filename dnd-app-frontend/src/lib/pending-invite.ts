/**
 * Einladung, die auf die Anmeldung wartet: Wer `/join?token=…` abgemeldet öffnet, landet beim Login und danach wieder hier.
 * Gilt nur für diesen Tab (sessionStorage).
 */
const KEY = 'tavern-invite';

export const joinPath = (token: string) => `/join?token=${encodeURIComponent(token)}`;

export function rememberInvite(token: string | null) {
    try {
        if (token) sessionStorage.setItem(KEY, token);
        else sessionStorage.removeItem(KEY);
    } catch { /* Speicher gesperrt: der Link muss nach dem Login erneut geöffnet werden */ }
}

export function pendingInvite(): string | null {
    try { return sessionStorage.getItem(KEY); } catch { return null; }
}

/** Ziel nach der Anmeldung. */
export const pathAfterLogin = () => {
    const token = pendingInvite();
    return token ? joinPath(token) : '/';
};
