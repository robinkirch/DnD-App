import type { Request, RequestHandler, Response } from 'express';
import rateLimit, { type Options } from 'express-rate-limit';
import type { ApiErrorBody } from '@tavern/shared';
import { config } from '../config';
import logger from '../logger';

/**
 * Rate-Limits (Speicher im Prozess: ein Neustart setzt die Zähler zurück; für eine Instanz ausreichend).
 * Die Client-IP kommt über `trust proxy` (app.ts) aus dem Proxy-Header – hinter Plesk/nginx prüfen,
 * dass `req.ip` wirklich die Client-IP ist, sonst teilen sich alle Nutzer ein Limit.
 * Antwort im einheitlichen Fehlerformat mit Status 429.
 */

/** IPv4 unverändert, IPv6 auf das /64-Netz gekürzt (sonst rotiert ein Angreifer einfach die Adresse). */
export function ipKey(ip: string | undefined): string {
    if (!ip) return 'unknown';
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip);
    if (mapped) return mapped[1];
    if (!ip.includes(':')) return ip;
    const [head, tail = ''] = ip.split('::');
    const left = head ? head.split(':') : [];
    const right = tail ? tail.split(':') : [];
    const groups = ip.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
    return `${groups.slice(0, 4).map(g => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`;
}

const lower = (value: unknown) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

function limiter(name: string, options: Partial<Options> & { windowMs: number; limit: number }) {
    return rateLimit({
        standardHeaders: 'draft-7',
        legacyHeaders: false,
        keyGenerator: req => ipKey(req.ip),
        // ipKey() kürzt IPv6 selbst auf /64 (getestet) – die Prüfung auf `ipKeyGenerator` (express-rate-limit 8) erkennt das nicht.
        validate: { keyGeneratorIpFallback: false },
        handler: (req: Request, res: Response) => {
            logger.warn('Rate limit reached', { limiter: name, requestId: req.requestId, ip: req.ip, path: req.originalUrl.split('?')[0] });
            const body: ApiErrorBody = { error: 'Too many attempts. Please try again later.', requestId: req.requestId };
            res.status(429).json(body);
        },
        ...options,
    });
}

const minutes = (value: number) => value * 60_000;
const HOUR = 3_600_000;
const limits = config.rateLimit;

/** Registrierung (pro IP). */
export const authRateLimit = limiter('auth', { windowMs: minutes(limits.authWindowMinutes), limit: limits.authMax });

/**
 * Login: es zählen nur Fehlversuche (Antwort ≥ 400).
 * - je IP + Username (Raten eines bestimmten Passworts),
 * - je IP insgesamt (Durchprobieren vieler Usernamen).
 * Kein Sperren des Accounts selbst – sonst könnte jeder fremde Accounts absichtlich sperren.
 * Erfolgreiche Logins zählen nicht: eine Gruppe im selben WLAN (gleiche IP) wird nicht ausgesperrt.
 */
const loginAccount = limiter('login-account', {
        windowMs: minutes(limits.loginWindowMinutes),
        limit: limits.loginPerAccount,
        skipSuccessfulRequests: true,
        keyGenerator: req => `${ipKey(req.ip)}|${lower(req.body?.username)}`,
});
const loginIp = limiter('login-ip', {
    windowMs: minutes(limits.loginWindowMinutes),
    limit: limits.loginPerIp,
    skipSuccessfulRequests: true,
});

/** Von welchen IPs ein Username zuletzt falsch angemeldet wurde (Username → IP-Schlüssel → Zeit), damit der DM eine Sperre aufheben kann. */
const loginFailures = new Map<string, Map<string, number>>();

function recentFailures(username: string): Map<string, number> | undefined {
    const ips = loginFailures.get(username);
    if (!ips) return undefined;
    const since = Date.now() - minutes(limits.loginWindowMinutes);
    for (const [ip, at] of ips) if (at < since) ips.delete(ip);
    if (ips.size === 0) { loginFailures.delete(username); return undefined; }
    return ips;
}

const trackLoginFailures: RequestHandler = (req, res, next) => {
    const username = lower(req.body?.username);
    if (username) res.on('finish', () => {
        if (res.statusCode < 400) return;
        const ips = loginFailures.get(username) ?? new Map<string, number>();
        ips.set(ipKey(req.ip), Date.now());
        loginFailures.set(username, ips);
    });
    next();
};

export const loginRateLimits = [trackLoginFailures, loginAccount, loginIp];

/** Ist dieser Username gerade von mindestens einer IP aus gesperrt (zu viele Fehlversuche)? */
export async function isLoginLocked(username: string): Promise<boolean> {
    const ips = recentFailures(lower(username));
    if (!ips) return false;
    for (const ip of ips.keys()) {
        const [account, total] = await Promise.all([loginAccount.getKey(`${ip}|${lower(username)}`), loginIp.getKey(ip)]);
        if ((account?.totalHits ?? 0) >= limits.loginPerAccount || (total?.totalHits ?? 0) >= limits.loginPerIp) return true;
    }
    return false;
}

/** Sperre aufheben: Zähler für diesen Username und die IPs, von denen er sich zuletzt falsch angemeldet hat. */
export async function resetLoginLock(username: string): Promise<void> {
    const key = lower(username);
    const ips = recentFailures(key);
    if (!ips) return;
    await Promise.all([...ips.keys()].flatMap(ip => [loginAccount.resetKey(`${ip}|${key}`), loginIp.resetKey(ip)]));
    loginFailures.delete(key);
}

/** „Passwort vergessen“: je IP und je eingegebenem Username/E-Mail. */
export const forgotPasswordRateLimits = [
    limiter('forgot-ip', { windowMs: HOUR, limit: limits.recoveryPerHour }),
    limiter('forgot-identifier', {
        windowMs: HOUR,
        limit: Math.max(1, Math.ceil(limits.recoveryPerHour / 2)),
        keyGenerator: req => `id|${lower(req.body?.identifier)}`,
    }),
];

/** Einlösen von Links (Reset, E-Mail bestätigen): gegen Durchprobieren von Tokens. */
export const tokenRateLimit = limiter('token', { windowMs: minutes(15), limit: 20 });

/** Aktionen angemeldeter User (Bestätigungsmail erneut senden, Einmal-Passwort erzeugen): je Account. */
export const accountRateLimit = (name: string, perHour = limits.recoveryPerHour) =>
    limiter(name, { windowMs: HOUR, limit: perHour, keyGenerator: req => `user|${lower(req.user?.username)}` });
