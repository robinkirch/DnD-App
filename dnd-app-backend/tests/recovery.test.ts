import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { fakeDb, type FakeDb } from './fakeDb';

/**
 * Passwort-Wiederherstellung: Registrierung mit Methode, Einmal-Passwort vom DM, Reset per E-Mail,
 * Sitzungen nach Passwortwechsel, Login-Rate-Limit.
 * Szenario: Kampagne c1, DM = "dm", Spieler = "player" (Methode dm) und "mailer" (Methode email).
 */
const state = vi.hoisted(() => ({ main: null as any, grimoire: null as any, mails: [] as any[] }));

vi.mock('../src/grimoirePoolManager', () => ({
    get mainPool() { return state.main; },
    getGrimoirePoolUnchecked: vi.fn(async () => state.grimoire),
    invalidateGrimoirePool: vi.fn(async () => undefined),
    closeAllPools: vi.fn(async () => undefined),
}));

vi.mock('../src/services/mail', async importOriginal => ({
    ...(await importOriginal<typeof import('../src/services/mail')>()),
    sendMail: vi.fn(async (message: unknown) => { state.mails.push(message); }),
}));

const { app } = await import('../src/app');
const { signToken } = await import('../src/middleware/auth');
const { ipKey } = await import('../src/middleware/rateLimit');
const { hashToken, generateTemporaryPassword } = await import('../src/services/accountRecovery');

const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: null };

let main: FakeDb;

beforeEach(() => {
    state.mails = [];
    main = fakeDb([
        [/FROM Campaigns WHERE id = \?/, (params: unknown[]) => (params[0] === 'c1' ? [CAMPAIGN] : [])],
        [/FROM CampaignPlayers cp JOIN Users u/, [
            { username: 'player', role: 'player', recoveryMethod: 'dm', tempPasswordExpiresAt: null },
            { username: 'mailer', role: 'player', recoveryMethod: 'email', tempPasswordExpiresAt: null },
            { username: 'dm2', role: 'dm', recoveryMethod: 'dm', tempPasswordExpiresAt: null },
        ]],
    ]);
    state.main = main;
    state.grimoire = fakeDb();
});

const flush = () => new Promise(resolve => setTimeout(resolve, 10));

describe('Registrierung mit Wiederherstellungs-Methode', () => {
    it('DM ohne E-Mail-Methode → 400', async () => {
        const res = await request(app).post('/api/auth/register').send({ username: 'neu', password: 'lang-genug-1', role: 'dm' });
        expect(res.status).toBe(400);
        expect(main.callsMatching(/INSERT INTO Users/)).toHaveLength(0);
    });

    it('E-Mail-Methode ohne Adresse → 400, zu kurzes Passwort → 400', async () => {
        expect((await request(app).post('/api/auth/register').send({ username: 'neu', password: 'lang-genug-1', role: 'player', recoveryMethod: 'email' })).status).toBe(400);
        expect((await request(app).post('/api/auth/register').send({ username: 'neu', password: 'kurz', role: 'player' })).status).toBe(400);
    });

    it('E-Mail-Methode: Adresse wartet auf Bestätigung, Bestätigungsmail geht raus', async () => {
        const res = await request(app).post('/api/auth/register')
            .send({ username: 'neu', password: 'lang-genug-1', role: 'dm', recoveryMethod: 'email', email: ' Neu@Example.org ', language: 'en' });
        expect(res.status).toBe(201);
        expect(res.body.recovery).toEqual({ method: 'email', email: null, pendingEmail: 'neu@example.org' });
        const insert = main.callsMatching(/INSERT INTO Users/)[0];
        expect(insert.params.slice(4, 6)).toEqual(['email', 'neu@example.org']);
        expect(state.mails).toHaveLength(1);
        expect(state.mails[0]).toMatchObject({ to: 'neu@example.org', purpose: 'verify_email' });
        expect(state.mails[0].link).toMatch(/\/verify-email\?token=/);
        expect(state.mails[0].subject).toContain('confirm');
        // Nur der Hash des Tokens liegt in der DB
        const token = decodeURIComponent(state.mails[0].link.split('token=')[1]);
        const stored = main.callsMatching(/INSERT INTO AccountTokens/)[0];
        expect(stored.params[0]).toBe(hashToken(token));
        expect(JSON.stringify(stored.params)).not.toContain(token);
    });

    it('Spieler ohne Angabe → Methode dm, keine Mail', async () => {
        const res = await request(app).post('/api/auth/register').send({ username: 'neu', password: 'lang-genug-1', role: 'player' });
        expect(res.status).toBe(201);
        expect(res.body.recovery).toEqual({ method: 'dm', email: null, pendingEmail: null });
        expect(state.mails).toHaveLength(0);
    });
});

describe('Einmal-Passwort vom DM', () => {
    it('DM erzeugt ein Einmal-Passwort für einen Spieler mit Methode dm', async () => {
        const res = await request(app).post('/api/campaigns/c1/players/player/temporary-password').set('Authorization', tokenFor('dm', 'dm'));
        expect(res.status).toBe(201);
        expect(res.body.password).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
        expect(res.body.expiresAt).toBeGreaterThan(Date.now() + 23 * 3_600_000);
        const update = main.callsMatching(/UPDATE Users SET tempPasswordHash = \?/)[0];
        expect(await bcrypt.compare(res.body.password, String(update.params[0]))).toBe(true);
        expect(update.params.slice(2)).toEqual(['dm', 'player']);
    });

    it('nicht für E-Mail-Methode (409), nicht für DM-Accounts (409), unbekannte Spieler (404)', async () => {
        const dm = tokenFor('dm', 'dm');
        expect((await request(app).post('/api/campaigns/c1/players/mailer/temporary-password').set('Authorization', dm)).status).toBe(409);
        expect((await request(app).post('/api/campaigns/c1/players/dm2/temporary-password').set('Authorization', dm)).status).toBe(409);
        expect((await request(app).post('/api/campaigns/c1/players/fremd/temporary-password').set('Authorization', dm)).status).toBe(404);
    });

    it('nur der DM der Kampagne (Nichtmitglied → 404)', async () => {
        const res = await request(app).post('/api/campaigns/c1/players/player/temporary-password').set('Authorization', tokenFor('player'));
        expect(res.status).toBe(404);
        expect((await request(app).get('/api/campaigns/c1/account-recovery').set('Authorization', tokenFor('player'))).status).toBe(404);
    });

    it('Login-Sperre: nach 5 Fehlversuchen 429, der DM sieht und hebt sie auf (nur er)', async () => {
        const login = () => request(app).post('/api/auth/login').send({ username: 'player', password: 'falsch-falsch' });
        for (let i = 0; i < 5; i++) expect((await login()).status).toBe(401);
        expect((await login()).status).toBe(429);
        const list = async () => (await request(app).get('/api/campaigns/c1/account-recovery').set('Authorization', tokenFor('dm', 'dm'))).body;
        expect((await list()).map((p: any) => [p.username, p.loginLocked])).toEqual([['player', true], ['mailer', false], ['dm2', false]]);
        expect((await request(app).delete('/api/campaigns/c1/players/player/login-lock').set('Authorization', tokenFor('player'))).status).toBe(404);
        expect((await request(app).delete('/api/campaigns/c1/players/fremd/login-lock').set('Authorization', tokenFor('dm', 'dm'))).status).toBe(404);
        expect((await request(app).delete('/api/campaigns/c1/players/player/login-lock').set('Authorization', tokenFor('dm', 'dm'))).status).toBe(204);
        expect((await list())[0].loginLocked).toBe(false);
        expect((await login()).status).toBe(401);
    });

    it('Einmal-Passwort hebt die Login-Sperre mit auf', async () => {
        const login = () => request(app).post('/api/auth/login').send({ username: 'player', password: 'falsch-falsch' });
        for (let i = 0; i < 5; i++) await login();
        expect((await login()).status).toBe(429);
        expect((await request(app).post('/api/campaigns/c1/players/player/temporary-password').set('Authorization', tokenFor('dm', 'dm'))).status).toBe(201);
        expect((await login()).status).toBe(401);
    });

    it('Liste für den DM: Methode und canReset', async () => {
        const res = await request(app).get('/api/campaigns/c1/account-recovery').set('Authorization', tokenFor('dm', 'dm'));
        expect(res.status).toBe(200);
        expect(res.body.map((p: any) => [p.username, p.method, p.canReset])).toEqual([
            ['player', 'dm', true], ['mailer', 'email', false], ['dm2', 'dm', false],
        ]);
    });

    it('Login mit Einmal-Passwort: nur Passwortwechsel erlaubt, danach normales Token', async () => {
        const temp = generateTemporaryPassword();
        state.main = main = fakeDb([
            [/SELECT username, password_hash, role/, [{
                username: 'player', role: 'player', password_hash: await bcrypt.hash('altes-passwort', 4),
                tempPasswordHash: await bcrypt.hash(temp, 4), tempPasswordExpiresAt: Date.now() + 60_000, recoveryMethod: 'dm',
            }]],
            [/SELECT username, role, avatarKey, recoveryMethod/, [{ username: 'player', role: 'player', recoveryMethod: 'dm' }]],
        ]);
        const login = await request(app).post('/api/auth/login').send({ username: 'player', password: temp });
        expect(login.status).toBe(200);
        expect(login.body.mustChangePassword).toBe(true);
        expect(main.callsMatching(/SET tempPasswordHash = NULL/)).toHaveLength(1); // verbraucht

        const restricted = `Bearer ${login.body.token}`;
        const blocked = await request(app).get('/api/campaigns').set('Authorization', restricted);
        expect(blocked.status).toBe(403);
        expect(blocked.body.code).toBe('password_change_required');
        expect((await request(app).get('/api/me').set('Authorization', restricted)).status).toBe(200);

        const changed = await request(app).post('/api/me/password').set('Authorization', restricted).send({ newPassword: 'neues-passwort-1' });
        expect(changed.status).toBe(200);
        expect(jwt.decode(changed.body.token)).not.toHaveProperty('pwc');
        const update = main.callsMatching(/UPDATE Users SET password_hash = \?, passwordChangedAt = \?/)[0];
        expect(await bcrypt.compare('neues-passwort-1', String(update.params[0]))).toBe(true);
    });

    it('POST /me/password ohne Einmal-Passwort-Sitzung → 403', async () => {
        const res = await request(app).post('/api/me/password').set('Authorization', tokenFor('player')).send({ newPassword: 'neues-passwort-1' });
        expect(res.status).toBe(403);
    });

    it('abgelaufenes Einmal-Passwort → 401, normales Passwort verwirft ein offenes Einmal-Passwort', async () => {
        const temp = generateTemporaryPassword();
        state.main = main = fakeDb([[/SELECT username, password_hash, role/, [{
            username: 'player', role: 'player', password_hash: await bcrypt.hash('altes-passwort', 4),
            tempPasswordHash: await bcrypt.hash(temp, 4), tempPasswordExpiresAt: Date.now() - 1000,
        }]]]);
        expect((await request(app).post('/api/auth/login').send({ username: 'player', password: temp })).status).toBe(401);
        const ok = await request(app).post('/api/auth/login').send({ username: 'player', password: 'altes-passwort' });
        expect(ok.status).toBe(200);
        expect(ok.body.mustChangePassword).toBeUndefined();
        expect(main.callsMatching(/SET tempPasswordHash = NULL/)).toHaveLength(1);
    });
});

describe('Sitzungen nach Passwortwechsel', () => {
    it('Token von vor der Passwortänderung → 401, neuere Token gelten', async () => {
        const iat = Math.floor(Date.now() / 1000);
        state.main = fakeDb([[/^SELECT passwordChangedAt FROM Users/, [{ passwordChangedAt: iat + 5 }]]]);
        expect((await request(app).get('/api/me').set('Authorization', tokenFor('player'))).status).toBe(401);
        state.main = fakeDb([
            [/^SELECT passwordChangedAt FROM Users/, [{ passwordChangedAt: iat - 5 }]],
            [/SELECT username, role, avatarKey/, [{ username: 'player', role: 'player' }]],
        ]);
        expect((await request(app).get('/api/me').set('Authorization', tokenFor('player'))).status).toBe(200);
    });

    it('Token eines gelöschten/umbenannten Accounts → 401', async () => {
        state.main = fakeDb([[/^SELECT passwordChangedAt FROM Users/, []]]);
        expect((await request(app).get('/api/me').set('Authorization', tokenFor('weg'))).status).toBe(401);
    });
});

describe('Reset per E-Mail', () => {
    it('Passwort vergessen: immer 202, Mail nur an bestätigte Adressen', async () => {
        state.main = main = fakeDb([[/FROM Users\s+WHERE recoveryMethod = 'email'/, (params: unknown[]) =>
            (params[0] === 'mailer' || params[1] === 'mailer@example.org' ? [{ username: 'mailer', email: 'mailer@example.org' }] : [])]]);
        const unknown = await request(app).post('/api/auth/forgot-password').send({ identifier: 'niemand' });
        const known = await request(app).post('/api/auth/forgot-password').send({ identifier: 'Mailer@Example.org' });
        expect(unknown.status).toBe(202);
        expect(known.status).toBe(202);
        expect(known.body).toEqual(unknown.body);
        await flush();
        expect(state.mails).toHaveLength(1);
        expect(state.mails[0]).toMatchObject({ to: 'mailer@example.org', purpose: 'reset_password' });
        expect(state.mails[0].link).toMatch(/\/reset-password\?token=/);
    });

    it('Reset-Link setzt das Passwort und meldet alle Sitzungen ab', async () => {
        const token = 'x'.repeat(43);
        state.main = main = fakeDb([
            [/SELECT username, email, expiresAt FROM AccountTokens/, (params: unknown[]) =>
                (params[0] === hashToken(token) ? [{ username: 'mailer', email: 'mailer@example.org', expiresAt: Date.now() + 60_000 }] : [])],
            [/SELECT username, email, recoveryMethod FROM Users/, [{ username: 'mailer', email: 'mailer@example.org', recoveryMethod: 'email' }]],
        ]);
        const res = await request(app).post('/api/auth/reset-password').send({ token, password: 'neues-passwort-1' });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ username: 'mailer' });
        const update = main.callsMatching(/UPDATE Users SET password_hash = \?, passwordChangedAt = \?/)[0];
        expect(Number(update.params[1])).toBeGreaterThanOrEqual(Math.floor(Date.now() / 1000) - 1);
        expect(main.callsMatching(/DELETE FROM AccountTokens WHERE tokenHash/)).toHaveLength(1);
    });

    it('ungültiger/abgelaufener Link oder geänderte Adresse → 400', async () => {
        const token = 'y'.repeat(43);
        state.main = fakeDb([[/SELECT username, email, expiresAt FROM AccountTokens/, [{ username: 'mailer', email: 'mailer@example.org', expiresAt: Date.now() - 1 }]]]);
        expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'neues-passwort-1' })).status).toBe(400);

        state.main = fakeDb([
            [/SELECT username, email, expiresAt FROM AccountTokens/, [{ username: 'mailer', email: 'alt@example.org', expiresAt: Date.now() + 60_000 }]],
            [/SELECT username, email, recoveryMethod FROM Users/, [{ username: 'mailer', email: 'neu@example.org', recoveryMethod: 'email' }]],
        ]);
        expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'neues-passwort-1' })).status).toBe(400);
    });

    it('E-Mail bestätigen übernimmt die wartende Adresse', async () => {
        const token = 'z'.repeat(43);
        state.main = main = fakeDb([
            [/SELECT username, email, expiresAt FROM AccountTokens/, [{ username: 'mailer', email: 'mailer@example.org', expiresAt: Date.now() + 60_000 }]],
            [/SELECT pendingEmail FROM Users/, [{ pendingEmail: 'mailer@example.org' }]],
        ]);
        const res = await request(app).post('/api/auth/verify-email').send({ token });
        expect(res.status).toBe(200);
        expect(main.callsMatching(/UPDATE Users SET email = pendingEmail, pendingEmail = NULL/)).toHaveLength(1);
    });
});

describe('Methode im Profil ändern', () => {
    const withUser = async (row: Record<string, unknown>) => {
        state.main = main = fakeDb([[/SELECT username, password_hash, role, recoveryMethod, email, pendingEmail FROM Users/,
            [{ username: 'player', password_hash: await bcrypt.hash('passwort-123', 4), role: 'player', recoveryMethod: 'dm', email: null, pendingEmail: null, ...row }]]]);
    };

    it('falsches Passwort → 403 (401 würde im Frontend abmelden)', async () => {
        await withUser({});
        const res = await request(app).patch('/api/me/recovery').set('Authorization', tokenFor('player')).send({ currentPassword: 'falsch', method: 'dm' });
        expect(res.status).toBe(403);
    });

    it('PATCH /me mit falschem Passwort → 403', async () => {
        state.main = main = fakeDb([[/SELECT username, password_hash, role, avatarKey FROM Users/, [{ username: 'player', password_hash: await bcrypt.hash('passwort-123', 4), role: 'player', avatarKey: null }]]]);
        const res = await request(app).patch('/api/me').set('Authorization', tokenFor('player')).send({ currentPassword: 'falsch' });
        expect(res.status).toBe(403);
    });

    it('DM-Accounts können nicht auf die DM-Methode wechseln', async () => {
        await withUser({ role: 'dm', recoveryMethod: 'email', email: 'dm@example.org' });
        const res = await request(app).patch('/api/me/recovery').set('Authorization', tokenFor('dm', 'dm')).send({ currentPassword: 'passwort-123', method: 'dm' });
        expect(res.status).toBe(400);
    });

    it('Wechsel auf E-Mail: Adresse wartet, Mail geht raus; Wechsel zurück löscht die Adresse', async () => {
        await withUser({});
        const res = await request(app).patch('/api/me/recovery').set('Authorization', tokenFor('player'))
            .send({ currentPassword: 'passwort-123', method: 'email', email: 'player@example.org' });
        expect(res.status).toBe(200);
        expect(res.body).toEqual({ method: 'email', email: null, pendingEmail: 'player@example.org' });
        expect(state.mails).toHaveLength(1);

        await withUser({ recoveryMethod: 'email', email: 'player@example.org' });
        const back = await request(app).patch('/api/me/recovery').set('Authorization', tokenFor('player')).send({ currentPassword: 'passwort-123', method: 'dm' });
        expect(back.body).toEqual({ method: 'dm', email: null, pendingEmail: null });
        expect(main.callsMatching(/SET recoveryMethod = 'dm', email = NULL, pendingEmail = NULL/)).toHaveLength(1);
    });
});

describe('Login-Rate-Limit', () => {
    it('IPv6 wird auf /64 gekürzt, IPv4 bleibt', () => {
        expect(ipKey('203.0.113.7')).toBe('203.0.113.7');
        expect(ipKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
        expect(ipKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64');
        expect(ipKey('2001:0db8:0001:0002:ffff:ffff:ffff:ffff')).toBe('2001:db8:1:2::/64');
    });

    it('nach 5 Fehlversuchen für denselben Username → 429, andere Usernames gehen weiter', async () => {
        state.main = fakeDb([[/SELECT username, password_hash, role/, (params: unknown[]) =>
            [{ username: params[0], role: 'player', password_hash: '$2a$04$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvali' }]]]);
        for (let i = 0; i < 5; i++) {
            expect((await request(app).post('/api/auth/login').send({ username: 'opfer', password: 'falsch' })).status).toBe(401);
        }
        expect((await request(app).post('/api/auth/login').send({ username: 'opfer', password: 'falsch' })).status).toBe(429);
        expect((await request(app).post('/api/auth/login').send({ username: 'Opfer ', password: 'falsch' })).status).toBe(429);
        expect((await request(app).post('/api/auth/login').send({ username: 'anderer', password: 'falsch' })).status).toBe(401);
    });
});

describe('Absender der Mails', () => {
    it('nimmt die Adresse aus MAIL_FROM, auch bei „Name <adresse>“; sonst SMTP_USER', async () => {
        const { senderOf } = await vi.importActual<typeof import('../src/services/mail')>('../src/services/mail');
        const smtp = { user: 'postfach@example.org' };
        expect(senderOf({ from: 'no-reply@example.org', fromName: '', smtp }, 'App')).toEqual({ name: 'App', address: 'no-reply@example.org' });
        expect(senderOf({ from: '"Taverne" <no-reply@example.org>', fromName: '', smtp }, 'App')).toEqual({ name: 'Taverne', address: 'no-reply@example.org' });
        // So kommt "Name" <adresse> aus der .env an: nur der Name → Adresse vom SMTP-User
        expect(senderOf({ from: 'Tavern Keeper', fromName: '', smtp }, 'App')).toEqual({ name: 'App', address: 'postfach@example.org' });
        expect(senderOf({ from: '', fromName: 'Gilde', smtp }, 'App')).toEqual({ name: 'Gilde', address: 'postfach@example.org' });
    });
});
