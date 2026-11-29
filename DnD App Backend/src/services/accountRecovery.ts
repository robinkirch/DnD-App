import crypto from 'crypto';
import type { MailLanguage, RecoveryMethod } from '@tavern/shared';
import { config } from '../config';
import logger from '../logger';
import { mainPool } from '../grimoirePoolManager';
import type { Queryable } from '../db';
import { resetPasswordMail, sendMail, verifyEmailMail } from './mail';

/**
 * Passwort-Wiederherstellung: Einmal-Links (Hash in `AccountTokens`), Einmal-Passwörter vom DM,
 * Ungültigmachen alter Sitzungen (`Users.passwordChangedAt`).
 */

export type TokenPurpose = 'verify_email' | 'reset_password';

export const nowSeconds = () => Math.floor(Date.now() / 1000);

export const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

/** Wiederherstellungs-Daten aus einer `Users`-Zeile (für Antworten an den Account selbst). */
export function recoveryOf(row: { recoveryMethod?: string | null; email?: string | null; pendingEmail?: string | null }) {
    return {
        method: (row.recoveryMethod === 'email' ? 'email' : 'dm') as RecoveryMethod,
        email: row.email ?? null,
        pendingEmail: row.pendingEmail ?? null,
    };
}

/** Legt einen Einmal-Link an (ersetzt ältere desselben Zwecks) und gibt das Klartext-Token zurück. */
export async function createAccountToken(username: string, purpose: TokenPurpose, email: string, ttlMs: number, db: Queryable = mainPool): Promise<string> {
    const token = crypto.randomBytes(32).toString('base64url');
    const now = Date.now();
    await db.execute('DELETE FROM AccountTokens WHERE username = ? AND purpose = ?', [username, purpose]);
    await db.execute(
        'INSERT INTO AccountTokens (tokenHash, username, purpose, email, expiresAt, createdAt) VALUES (?, ?, ?, ?, ?, ?)',
        [hashToken(token), username, purpose, email, now + ttlMs, now],
    );
    return token;
}

/** Löst einen Einmal-Link ein (danach ist er verbraucht). Ungültig/abgelaufen → null. */
export async function consumeAccountToken(token: string, purpose: TokenPurpose): Promise<{ username: string; email: string | null } | null> {
    const tokenHash = hashToken(token);
    const [rows]: any = await mainPool.execute(
        'SELECT username, email, expiresAt FROM AccountTokens WHERE tokenHash = ? AND purpose = ?', [tokenHash, purpose]);
    const row = rows[0];
    if (!row) return null;
    const [result]: any = await mainPool.execute('DELETE FROM AccountTokens WHERE tokenHash = ?', [tokenHash]);
    if (Number(row.expiresAt) < Date.now() || result?.affectedRows === 0) return null;
    return { username: row.username, email: row.email ?? null };
}

const link = (page: string, token: string) => `${config.frontendUrl}/${page}?token=${encodeURIComponent(token)}`;

/** Bestätigungsmail für eine (neue) Adresse. Fehler beim Versand werden geloggt, nicht geworfen. */
export async function sendVerificationMail(username: string, email: string, lang: MailLanguage = 'de'): Promise<boolean> {
    try {
        const hours = config.recovery.verifyTokenHours;
        const token = await createAccountToken(username, 'verify_email', email, hours * 3_600_000);
        await sendMail(verifyEmailMail(lang, email, username, link('verify-email', token), hours));
        return true;
    } catch (error) {
        logger.error('Could not send verification mail', { error });
        return false;
    }
}

/** Reset-Mail an die bestätigte Adresse. Fehler beim Versand werden geloggt, nicht geworfen. */
export async function sendResetMail(username: string, email: string, lang: MailLanguage = 'de'): Promise<void> {
    try {
        const minutes = config.recovery.resetTokenMinutes;
        const token = await createAccountToken(username, 'reset_password', email, minutes * 60_000);
        await sendMail(resetPasswordMail(lang, email, username, link('reset-password', token), minutes));
    } catch (error) {
        logger.error('Could not send password reset mail', { error });
    }
}

/** Gut lesbares Einmal-Passwort, z. B. "K7QM-X2PD-R9TB" (ohne verwechselbare Zeichen, ~59 Bit). */
export function generateTemporaryPassword(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const chars = Array.from({ length: 12 }, () => alphabet[crypto.randomInt(alphabet.length)]);
    return [chars.slice(0, 4), chars.slice(4, 8), chars.slice(8)].map(group => group.join('')).join('-');
}
