import { generateId } from '../util';
import { baseUrlOf, imageKeyPrefix, imageUrlFactory, processImageField } from '../services/images';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { normalizeRole } from '@tavern/shared';
import {
    forgotPasswordSchema, loginSchema, registerSchema, resetPasswordSchema, usernameQuerySchema, verifyEmailSchema,
} from '@tavern/shared/schemas';
import logger from '../logger';
import { mainPool } from '../grimoirePoolManager';
import { signToken } from '../middleware/auth';
import { authRateLimit, forgotPasswordRateLimits, loginRateLimits, tokenRateLimit } from '../middleware/rateLimit';
import { badRequest, HttpError, unauthorized } from '../httpError';
import { documentedRouter } from '../http/documentedRouter';
import { schemas } from '../docs/openapi';
import { consumeAccountToken, nowSeconds, recoveryOf, sendResetMail, sendVerificationMail } from '../services/accountRecovery';

/** Anmeldung, Registrierung und Passwort-Wiederherstellung (ohne Token). */
const r = documentedRouter('/auth', { tags: ['Auth'], auth: false });

const USER_COLUMNS = 'username, password_hash, role, avatarKey, recoveryMethod, email, pendingEmail, tempPasswordHash, tempPasswordExpiresAt';

r.post('/login', {
    summary: 'Anmelden',
    description: [
        'Liefert Profil und JWT.',
        'Statt des Passworts geht auch ein gültiges **Einmal-Passwort** vom DM: dann ist `mustChangePassword: true`, und das Token',
        'erlaubt nur `GET /me` und `POST /me/password`. Ein Einmal-Passwort gilt nur einmal; ein normaler Login verwirft es.',
        'Rate-Limit (429): nur Fehlversuche zählen, je IP + Username und je IP.',
    ].join(' '),
    body: loginSchema,
    response: { schema: schemas.LoginResponse },
    errors: [401, 429],
    middleware: loginRateLimits,
}, async (req, res) => {
    const { username, password } = req.body as z.output<typeof loginSchema>;

    const [rows]: any = await mainPool.execute(`SELECT ${USER_COLUMNS} FROM Users WHERE username = ?`, [username]);
    const user = rows[0];
    let viaTemporaryPassword = false;
    let ok = !!user && await bcrypt.compare(password, user.password_hash);
    if (!ok && user?.tempPasswordHash && Number(user.tempPasswordExpiresAt) > Date.now()) {
        ok = viaTemporaryPassword = await bcrypt.compare(password, user.tempPasswordHash);
    }
    if (!ok) {
        logger.warn('Login failed', { username, requestId: req.requestId });
        throw unauthorized('Invalid username or password.');
    }
    if (user.tempPasswordHash) {
        // Einmal-Passwort verbrauchen bzw. verwerfen (der Spieler kennt sein Passwort wieder)
        await mainPool.execute(
            'UPDATE Users SET tempPasswordHash = NULL, tempPasswordExpiresAt = NULL, tempPasswordCreatedBy = NULL WHERE username = ?', [user.username]);
    }

    const role = normalizeRole(user.role) ?? 'player';
    logger.info(viaTemporaryPassword ? 'User logged in with one-time password' : 'User logged in', { username: user.username, requestId: req.requestId });
    res.json({
        username: user.username,
        role,
        avatar: imageUrlFactory(baseUrlOf(req))(user.avatarKey),
        recovery: recoveryOf(user),
        token: signToken({ username: user.username, role }, { mustChangePassword: viaTemporaryPassword }),
        ...(viaTemporaryPassword ? { mustChangePassword: true } : {}),
    });
});

r.post('/register', {
    summary: 'Registrieren',
    description: [
        '`role`: "dm" oder "player" (global; erlaubt DMs das Anlegen von Kampagnen und Grimoires).',
        '`recoveryMethod`: "dm" (Standard, Einmal-Passwort vom DM einer gemeinsamen Kampagne) oder "email" (mit `email`;',
        'eine Bestätigungsmail wird verschickt). Accounts mit Rolle "dm" müssen "email" wählen.',
    ].join(' '),
    body: registerSchema,
    response: { status: 201, schema: schemas.UserProfile },
    errors: [409, 429],
    middleware: [authRateLimit],
}, async (req, res) => {
    const { username, password, avatar, recoveryMethod, email, language } = req.body as z.output<typeof registerSchema>;
    const role = normalizeRole(req.body.role);
    if (!role) throw badRequest('Invalid role. Use "dm" or "player".');
    if (role === 'dm' && recoveryMethod !== 'email') throw badRequest('DM accounts need the email recovery method.');

    const [rows]: any = await mainPool.execute('SELECT 1 FROM Users WHERE username = ?', [username]);
    if (rows.length > 0) throw new HttpError(409, 'Username already exists.');

    const pendingEmail = recoveryMethod === 'email' ? email ?? null : null;
    const avatarUpdate = await processImageField(avatar, imageKeyPrefix.avatar(await generateId()), 'avatar');
    const avatarKey = avatarUpdate.action === 'set' ? avatarUpdate.key : null;
    // passwordChangedAt: noch gültige Token eines gelöschten Kontos mit demselben Namen gelten für das neue nicht
    await mainPool.execute(
        'INSERT INTO Users (username, password_hash, role, avatarKey, recoveryMethod, pendingEmail, passwordChangedAt) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [username, await bcrypt.hash(password, 10), role, avatarKey, recoveryMethod, pendingEmail, nowSeconds()],
    );
    if (pendingEmail) await sendVerificationMail(username, pendingEmail, language);

    logger.info('User registered', { username, role, recoveryMethod, requestId: req.requestId });
    res.status(201).json({
        username,
        role,
        avatar: imageUrlFactory(baseUrlOf(req))(avatarKey),
        recovery: recoveryOf({ recoveryMethod, email: null, pendingEmail }),
    });
});

r.get('/username-exists', {
    summary: 'Prüfen, ob ein Username vergeben ist',
    query: usernameQuerySchema,
    response: { schema: z.object({ exists: z.boolean() }) },
}, async (req, res) => {
    const { username } = req.query as unknown as z.output<typeof usernameQuerySchema>;
    const [rows]: any = await mainPool.execute('SELECT 1 FROM Users WHERE username = ?', [username]);
    res.json({ exists: rows.length > 0 });
});

// ----------------------------------------------------------------------------- Passwort-Wiederherstellung

const ACCEPTED = 'If an account with email recovery exists, we have sent an email.';
const INVALID_LINK = 'This link is invalid or has expired.';

r.post('/forgot-password', {
    summary: 'Passwort vergessen: Reset-Link per E-Mail anfordern',
    description: [
        '`identifier` = Username oder E-Mail-Adresse. Nur Accounts mit Methode "email" und **bestätigter** Adresse bekommen eine Mail.',
        'Die Antwort ist immer gleich (202), damit niemand herausfinden kann, welche Accounts oder Adressen es gibt.',
    ].join(' '),
    body: forgotPasswordSchema,
    response: { status: 202, schema: z.object({ message: z.string() }) },
    errors: [429],
    middleware: forgotPasswordRateLimits,
}, async (req, res) => {
    const { identifier, language } = req.body as z.output<typeof forgotPasswordSchema>;
    const [rows]: any = await mainPool.execute(
        `SELECT username, email FROM Users
         WHERE recoveryMethod = 'email' AND email IS NOT NULL AND (username = ? OR email = ?) LIMIT 10`,
        [identifier, identifier.toLowerCase()],
    );
    // Nicht warten: sonst verrät die Antwortzeit, ob es den Account gibt.
    for (const row of rows) void sendResetMail(row.username, row.email, language);
    logger.info('Password reset requested', { accounts: rows.length, requestId: req.requestId });
    res.status(202).json({ message: ACCEPTED });
});

r.post('/reset-password', {
    summary: 'Passwort mit Reset-Link neu setzen',
    description: 'Der Link gilt einmal. Danach sind alle bestehenden Sitzungen des Accounts abgemeldet.',
    body: resetPasswordSchema,
    response: { schema: z.object({ username: z.string() }) },
    errors: [429],
    middleware: [tokenRateLimit],
}, async (req, res) => {
    const { token, password } = req.body as z.output<typeof resetPasswordSchema>;
    const entry = await consumeAccountToken(token, 'reset_password');
    if (!entry) throw badRequest(INVALID_LINK);

    // Nur gültig, solange die Adresse noch dieselbe ist
    const [rows]: any = await mainPool.execute('SELECT username, email, recoveryMethod FROM Users WHERE username = ?', [entry.username]);
    const user = rows[0];
    if (!user || user.recoveryMethod !== 'email' || !user.email || user.email !== entry.email) throw badRequest(INVALID_LINK);

    await mainPool.execute(
        `UPDATE Users SET password_hash = ?, passwordChangedAt = ?,
             tempPasswordHash = NULL, tempPasswordExpiresAt = NULL, tempPasswordCreatedBy = NULL
         WHERE username = ?`,
        [await bcrypt.hash(password, 10), nowSeconds(), user.username],
    );
    await mainPool.execute("DELETE FROM AccountTokens WHERE username = ? AND purpose = 'reset_password'", [user.username]);
    logger.info('Password reset via email link', { username: user.username, requestId: req.requestId });
    res.json({ username: user.username });
});

r.post('/verify-email', {
    summary: 'E-Mail-Adresse bestätigen',
    description: 'Token aus der Bestätigungsmail. Danach kann der Account sein Passwort per E-Mail zurücksetzen.',
    body: verifyEmailSchema,
    response: { schema: z.object({ username: z.string(), email: z.string() }) },
    errors: [429],
    middleware: [tokenRateLimit],
}, async (req, res) => {
    const { token } = req.body as z.output<typeof verifyEmailSchema>;
    const entry = await consumeAccountToken(token, 'verify_email');
    if (!entry?.email) throw badRequest(INVALID_LINK);

    const [rows]: any = await mainPool.execute('SELECT pendingEmail FROM Users WHERE username = ?', [entry.username]);
    if (!rows[0] || rows[0].pendingEmail !== entry.email) throw badRequest(INVALID_LINK);

    await mainPool.execute('UPDATE Users SET email = pendingEmail, pendingEmail = NULL WHERE username = ?', [entry.username]);
    logger.info('Email verified', { username: entry.username, requestId: req.requestId });
    res.json({ username: entry.username, email: entry.email });
});

export default r.router;
