import { baseUrlOf, cleanupReplacedImage, imageKeyPrefix, imageUrlFactory, processImageField } from '../services/images';
import { generateId, parseJson } from '../util';
import bcrypt from 'bcryptjs';
import { normalizeRole } from '@tavern/shared';
import { changePasswordSchema, deleteAccountSchema, resendVerificationSchema, updateOnboardingSchema, updateProfileSchema, updateRecoverySchema, type z } from '@tavern/shared/schemas';
import { diceColorOf } from '../services/characters';
import logger from '../logger';
import { deleteAccount, ownedContent, renamePlayerInCampaign } from '../services/accountDeletion';
import { getGrimoirePoolUnchecked, mainPool } from '../grimoirePoolManager';
import { withTransaction } from '../db';
import { badRequest, forbidden, HttpError, notFound } from '../httpError';
import { requireDmRole, signToken } from '../middleware/auth';
import { storageStats } from '../services/storageStats';
import { documentedRouter } from '../http/documentedRouter';
import { schemas } from '../docs/openapi';
import { accountRateLimit } from '../middleware/rateLimit';
import { kickUser, publish } from '../services/liveBus';
import { nowSeconds, recoveryOf, sendVerificationMail } from '../services/accountRecovery';

/** Eigener Account: Profil, Username, Passwort, Charakternamen, Einführung (Touren/Changelog). */
const r = documentedRouter('/me', { tags: ['Account'] });

/** Kampagnen des Users mit Grimoire (für Grimoire-seitige Daten). */
async function campaignsOf(username: string): Promise<{ id: string; name: string; grimoireId: string }[]> {
    const [rows]: any = await mainPool.execute(
        `SELECT c.id, c.name, c.grimoireId FROM CampaignPlayers cp JOIN Campaigns c ON c.id = cp.campaignId
         WHERE cp.username = ? AND c.grimoireId IS NOT NULL`,
        [username],
    );
    return rows;
}

r.get('/', {
    summary: 'Eigenes Profil',
    response: { schema: schemas.UserProfile },
}, async (req, res) => {
    const [rows]: any = await mainPool.execute(
        'SELECT username, role, avatarKey, recoveryMethod, email, pendingEmail FROM Users WHERE username = ?', [req.user!.username]);
    if (!rows[0]) throw notFound('User not found.');
    res.json({
        username: rows[0].username,
        role: normalizeRole(rows[0].role) ?? 'player',
        avatar: imageUrlFactory(baseUrlOf(req))(rows[0].avatarKey),
        recovery: recoveryOf(rows[0]),
    });
});

r.patch('/', {
    summary: 'Profil ändern',
    description: [
        'Ändert Username, Passwort, Avatar und/oder Charakternamen (je Kampagne). `currentPassword` ist immer nötig.',
        'Ein neuer Username wird in der Main-DB (per Fremdschlüssel-Kaskade) und in allen Grimoire-DBs nachgezogen.',
        'Die Antwort enthält ein **neues Token**. Das alte enthält noch den alten Username und ist danach ungültig;',
        'ein neues Passwort meldet außerdem alle anderen Sitzungen ab.',
    ].join(' '),
    body: updateProfileSchema,
    response: { schema: schemas.UpdateProfileResponse },
    errors: [403, 409],
}, async (req, res) => {
    const input = req.body as z.output<typeof updateProfileSchema>;
    const oldUsername = req.user!.username;
    const newUsername = input.username?.trim() || oldUsername;

    // Neues Benutzerbild vorab als Datei ablegen (zufällige ID, kein Username im Dateinamen)
    const avatarUpdate = await processImageField(input.avatar, imageKeyPrefix.avatar(await generateId()), 'avatar');
    let oldAvatarKey: string | null = null;

    const user = await withTransaction(mainPool, async connection => {
        const [rows]: any = await connection.execute('SELECT username, password_hash, role, avatarKey FROM Users WHERE username = ? FOR UPDATE', [oldUsername]);
        const dbUser = rows[0];
        if (!dbUser || !(await bcrypt.compare(input.currentPassword, dbUser.password_hash))) {
            throw forbidden('Invalid current password');
        }
        if (newUsername !== oldUsername) {
            const [existing]: any = await connection.execute('SELECT 1 FROM Users WHERE username = ?', [newUsername]);
            if (existing.length > 0) throw new HttpError(409, 'Username already taken');
        }

        const passwordChanged = !!input.newPassword?.trim();
        const passwordHash = passwordChanged ? await bcrypt.hash(input.newPassword!, 10) : dbUser.password_hash;
        oldAvatarKey = dbUser.avatarKey ?? null;
        const avatarKey = avatarUpdate.action === 'set' ? avatarUpdate.key : dbUser.avatarKey ?? null;

        // Referenzen (Campaigns, CampaignPlayers, Grimoires) folgen per ON UPDATE CASCADE (Migration main/001).
        await connection.execute(
            `UPDATE Users SET username = ?, avatarKey = ?, password_hash = ?${avatarUpdate.action === 'set' ? ', avatar = NULL' : ''}${passwordChanged ? ', passwordChangedAt = ?' : ''} WHERE username = ?`,
            passwordChanged ? [newUsername, avatarKey, passwordHash, nowSeconds(), oldUsername] : [newUsername, avatarKey, passwordHash, oldUsername]);
        return { username: newUsername, role: normalizeRole(dbUser.role) ?? 'player', avatar: imageUrlFactory(baseUrlOf(req))(avatarKey) };
    });

    // Grimoire-DBs nachziehen (keine verteilte Transaktion möglich – Fehler werden gesammelt).
    const failedGrimoires = new Set<string>();
    const campaigns = await campaignsOf(newUsername);
    for (const campaign of campaigns) {
        try {
            const pool = await getGrimoirePoolUnchecked(campaign.grimoireId);
            if (newUsername !== oldUsername) await renamePlayerInCampaign(pool, campaign.id, oldUsername, newUsername);
            const characterName = input.characterNames?.[campaign.id];
            if (typeof characterName === 'string') {
                await pool.execute('UPDATE Users SET characterName = ? WHERE username = ? AND campaignId = ?', [characterName, newUsername, campaign.id]);
            }
            // Charakterbild: Data-URI = neu (Datei), null/"" = entfernen, URL/fehlt = unverändert
            if (input.characterImages && campaign.id in input.characterImages) {
                const [userRows]: any = await pool.execute('SELECT id, characterImageKey FROM Users WHERE username = ? AND campaignId = ?', [newUsername, campaign.id]);
                if (userRows[0]) {
                    const update = await processImageField(input.characterImages[campaign.id], imageKeyPrefix.character(campaign.grimoireId, userRows[0].id), 'character');
                    if (update.action === 'set') {
                        await pool.execute('UPDATE Users SET characterImageKey = ?, characterImage = NULL WHERE id = ?', [update.key, userRows[0].id]);
                        await cleanupReplacedImage(userRows[0].characterImageKey, update);
                    }
                }
            }
        } catch (error) {
            failedGrimoires.add(campaign.grimoireId);
            logger.error('Failed to update user in grimoire', { grimoireId: campaign.grimoireId, campaignId: campaign.id, error, requestId: req.requestId });
        }
    }

    await cleanupReplacedImage(oldAvatarKey, avatarUpdate);
    // Live: Namen/Bilder sind in jeder Kampagne sichtbar; neues Token → alte Streams neu aufbauen lassen
    for (const campaign of campaigns) publish(campaign.id, { topic: 'members' }, newUsername);
    if (newUsername !== oldUsername || input.newPassword?.trim()) kickUser(oldUsername, 'signed-out');
    logger.info('User profile updated', { oldUsername, newUsername, failedGrimoires: failedGrimoires.size });
    res.json({ user, token: signToken(user), failedGrimoires: [...failedGrimoires] });
});

// ----------------------------------------------------------------------------- Passwort-Wiederherstellung

r.patch('/recovery', {
    summary: 'Passwort-Wiederherstellung ändern',
    description: [
        '`method: "dm"` löscht die E-Mail-Adresse (nicht erlaubt für Accounts mit Rolle "dm").',
        '`method: "email"`: eine neue Adresse wird erst nach Bestätigung per Link aktiv (bis dahin gilt die alte, falls vorhanden).',
        '`currentPassword` ist immer nötig.',
    ].join(' '),
    body: updateRecoverySchema,
    response: { schema: schemas.Recovery },
    errors: [403],
}, async (req, res) => {
    const input = req.body as z.output<typeof updateRecoverySchema>;
    const username = req.user!.username;
    const [rows]: any = await mainPool.execute(
        'SELECT username, password_hash, role, recoveryMethod, email, pendingEmail FROM Users WHERE username = ?', [username]);
    const user = rows[0];
    if (!user || !(await bcrypt.compare(input.currentPassword, user.password_hash))) throw forbidden('Invalid current password');

    if (input.method === 'dm') {
        if (normalizeRole(user.role) === 'dm') throw badRequest('DM accounts must use the email recovery method.');
        await mainPool.execute("UPDATE Users SET recoveryMethod = 'dm', email = NULL, pendingEmail = NULL WHERE username = ?", [username]);
        await mainPool.execute('DELETE FROM AccountTokens WHERE username = ?', [username]);
        logger.info('Recovery method changed', { username, method: 'dm', requestId: req.requestId });
        return res.json(recoveryOf({ recoveryMethod: 'dm' }));
    }

    const email = input.email ?? null;
    if (!email && !user.email && !user.pendingEmail) throw badRequest('Email is required for the email recovery method.');
    let pendingEmail: string | null = user.pendingEmail ?? null;
    if (email && email === user.email) {
        pendingEmail = null; // offene Änderung verwerfen, bestätigte Adresse bleibt
    } else if (email && email !== user.pendingEmail) {
        pendingEmail = email;
    }
    await mainPool.execute("UPDATE Users SET recoveryMethod = 'email', pendingEmail = ? WHERE username = ?", [pendingEmail, username]);
    if (!pendingEmail) await mainPool.execute("DELETE FROM AccountTokens WHERE username = ? AND purpose = 'verify_email'", [username]);
    if (pendingEmail && pendingEmail !== user.pendingEmail) await sendVerificationMail(username, pendingEmail, input.language);

    logger.info('Recovery method changed', { username, method: 'email', pending: !!pendingEmail, requestId: req.requestId });
    res.json(recoveryOf({ recoveryMethod: 'email', email: user.email, pendingEmail }));
});

r.post('/recovery/resend', {
    summary: 'Bestätigungsmail erneut senden',
    body: resendVerificationSchema,
    response: { status: 202, schema: schemas.Recovery },
    errors: [429],
    middleware: [accountRateLimit('resend-verification', 3)],
}, async (req, res) => {
    const { language } = req.body as z.output<typeof resendVerificationSchema>;
    const username = req.user!.username;
    const [rows]: any = await mainPool.execute('SELECT recoveryMethod, email, pendingEmail FROM Users WHERE username = ?', [username]);
    if (!rows[0]?.pendingEmail) throw badRequest('There is no email address waiting for confirmation.');
    await sendVerificationMail(username, rows[0].pendingEmail, language);
    res.status(202).json(recoveryOf(rows[0]));
});

r.post('/password', {
    summary: 'Neues Passwort nach Anmeldung mit Einmal-Passwort',
    description: 'Nur mit einem Token aus einer Anmeldung mit Einmal-Passwort (`mustChangePassword`). Sonst `PATCH /me` verwenden.',
    body: changePasswordSchema,
    response: { schema: schemas.ChangePasswordResponse },
    errors: [403],
}, async (req, res) => {
    if (!req.user!.mustChangePassword) throw forbidden('Use PATCH /me to change your password.');
    const { newPassword } = req.body as z.output<typeof changePasswordSchema>;
    const username = req.user!.username;
    await mainPool.execute(
        `UPDATE Users SET password_hash = ?, passwordChangedAt = ?,
             tempPasswordHash = NULL, tempPasswordExpiresAt = NULL, tempPasswordCreatedBy = NULL
         WHERE username = ?`,
        [await bcrypt.hash(newPassword, 10), nowSeconds(), username]);
    const [rows]: any = await mainPool.execute(
        'SELECT username, role, avatarKey, recoveryMethod, email, pendingEmail FROM Users WHERE username = ?', [username]);
    const user = {
        username,
        role: normalizeRole(rows[0]?.role) ?? 'player',
        avatar: imageUrlFactory(baseUrlOf(req))(rows[0]?.avatarKey),
        recovery: recoveryOf(rows[0] ?? {}),
    };
    logger.info('Password set after one-time password login', { username, requestId: req.requestId });
    kickUser(username, 'signed-out');
    res.json({ user, token: signToken(user) });
});

// ----------------------------------------------------------------------------- Konto löschen

r.post('/delete', {
    summary: 'Eigenes Konto endgültig löschen',
    description: [
        'Falsches Passwort → 403. Eigene Kampagnen oder Grimoires müssen vorher gelöscht sein (409, Namen in der Meldung).',
        'Account, Mitgliedschaften, eigene Spielvorlagen und Benutzerbilder werden gelöscht. Charakter, Inventar und Beiträge bleiben',
        'der Gruppe erhalten, aber ohne Benutzernamen. 503, wenn die Datenbank einer aktuellen Kampagne nicht erreichbar ist.',
    ].join(' '),
    body: deleteAccountSchema,
    response: { status: 204 },
    errors: [403, 409, 429, 503],
    middleware: [accountRateLimit('delete-account', 10)],
}, async (req, res) => {
    const { currentPassword } = req.body as z.output<typeof deleteAccountSchema>;
    // Schreibweise aus der DB (Usernames sind dort unabhängig von Groß-/Kleinschreibung)
    const [rows]: any = await mainPool.execute('SELECT username, password_hash FROM Users WHERE username = ?', [req.user!.username]);
    if (!rows[0] || !(await bcrypt.compare(currentPassword, rows[0].password_hash))) throw forbidden('Invalid current password');
    const owned = await ownedContent(rows[0].username);
    const names = [...owned.campaigns, ...owned.grimoires];
    if (names.length > 0) throw new HttpError(409, `Delete your campaigns and grimoires first: ${names.join(', ')}`);
    await deleteAccount(rows[0].username);
    kickUser(rows[0].username, 'signed-out');
    res.status(204).end();
});

// ----------------------------------------------------------------------------- Einführung

type Onboarding = { completedTours: string[]; lastSeenChangelog: string | null };

async function loadOnboarding(username: string): Promise<Onboarding> {
    const [rows]: any = await mainPool.execute('SELECT onboarding FROM Users WHERE username = ?', [username]);
    if (!rows[0]) throw notFound('User not found.');
    const data = parseJson<Partial<Onboarding>>(rows[0].onboarding, {});
    return {
        completedTours: Array.isArray(data.completedTours) ? data.completedTours.filter(t => typeof t === 'string') : [],
        lastSeenChangelog: typeof data.lastSeenChangelog === 'string' ? data.lastSeenChangelog : null,
    };
}

r.get('/onboarding', {
    summary: 'Einführung: gesehene Touren und gelesener Changelog',
    response: { schema: schemas.Onboarding },
}, async (req, res) => {
    res.json(await loadOnboarding(req.user!.username));
});

r.patch('/onboarding', {
    summary: 'Einführung aktualisieren',
    description: '`completedTours` werden zur Liste hinzugefügt, `resetTours` leert sie vorher. `lastSeenChangelog` ersetzt den Wert.',
    body: updateOnboardingSchema,
    response: { schema: schemas.Onboarding },
}, async (req, res) => {
    const input = req.body as z.output<typeof updateOnboardingSchema>;
    const username = req.user!.username;
    const current = await loadOnboarding(username);
    const tours = new Set(input.resetTours ? [] : current.completedTours);
    for (const tour of input.completedTours ?? []) tours.add(tour);
    const next: Onboarding = { completedTours: [...tours], lastSeenChangelog: input.lastSeenChangelog ?? current.lastSeenChangelog };
    await mainPool.execute('UPDATE Users SET onboarding = ? WHERE username = ?', [JSON.stringify(next), username]);
    res.json(next);
});

r.get('/storage', {
    summary: 'Speicherstatistik',
    description: 'Nur DMs: belegter Speicher (Bytes) der eigenen Kampagnen und Grimoires nach Art, dazu Anzahlen und die größten Dateien. Bei jedem Abruf neu gemessen.',
    middleware: [requireDmRole],
    response: { schema: schemas.StorageStats },
    errors: [403],
}, async (req, res) => {
    res.json(await storageStats(req.user!.username));
});

r.get('/characters', {
    summary: 'Charakternamen und -bilder je Kampagne',
    response: { schema: schemas.CharacterData },
}, async (req, res) => {
    const username = req.user!.username;
    const result: Record<string, { campaignName: string; characterName: string; characterImage: string | null; diceColor: string | null }> = {};

    for (const campaign of await campaignsOf(username)) {
        try {
            const pool = await getGrimoirePoolUnchecked(campaign.grimoireId);
            const [rows]: any = await pool.execute(
                'SELECT characterName, characterImageKey, diceColor FROM Users WHERE username = ? AND campaignId = ? LIMIT 1',
                [username, campaign.id]);
            result[campaign.id] = {
                campaignName: campaign.name,
                characterName: rows[0]?.characterName ?? '',
                characterImage: imageUrlFactory(baseUrlOf(req))(rows[0]?.characterImageKey),
                diceColor: diceColorOf(rows[0]?.diceColor),
            };
        } catch (error) {
            // Eine nicht erreichbare Grimoire-DB soll das Profil nicht blockieren.
            logger.warn('Could not load character data for campaign', { campaignId: campaign.id, error, requestId: req.requestId });
        }
    }
    res.json(result);
});

export default r.router;
