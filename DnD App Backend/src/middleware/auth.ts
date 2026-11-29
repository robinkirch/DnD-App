import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { normalizeRole, type UserRole } from '@tavern/shared';
import { config } from '../config';
import logger from '../logger';
import { mainPool } from '../grimoirePoolManager';

export interface AuthUser {
    username: string;
    role: UserRole;
    /** Angemeldet mit Einmal-Passwort: nur `GET /me` und `POST /me/password` erlaubt. */
    mustChangePassword?: boolean;
}

declare global {
    namespace Express {
        interface Request {
            user?: AuthUser;
        }
    }
}

/**
 * Token mit Username und globaler Rolle (die Main-DB hat keine numerische User-ID).
 * `mustChangePassword` (Claim `pwc`): Sitzung nach Anmeldung mit Einmal-Passwort.
 */
export function signToken(user: { username: string; role: unknown }, options: { mustChangePassword?: boolean } = {}): string {
    const role = normalizeRole(user.role) ?? 'player';
    return jwt.sign({ username: user.username, role, ...(options.mustChangePassword ? { pwc: true } : {}) }, config.jwtSecret, {
        expiresIn: config.jwtExpiresIn as jwt.SignOptions['expiresIn'],
    });
}

/** Routen, die eine Sitzung mit Einmal-Passwort nutzen darf. */
const PASSWORD_CHANGE_ROUTES = [
    { method: 'GET', path: /^\/api\/me\/?$/ },
    { method: 'POST', path: /^\/api\/me\/password\/?$/ },
];

/**
 * Prüft das Bearer-Token. Fehlendes, ungültiges oder abgelaufenes Token → 401,
 * damit der Client sauber zum Login umleiten kann.
 * Zusätzlich: Token, die vor der letzten Passwortänderung ausgestellt wurden (`Users.passwordChangedAt`),
 * und Token gelöschter/umbenannter Accounts sind ungültig.
 */
export async function authenticateToken(req: Request, res: Response, next: NextFunction) {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;

    if (!token) {
        return res.status(401).json({ error: 'Not authenticated.', requestId: req.requestId });
    }

    let payload: jwt.JwtPayload;
    try {
        payload = jwt.verify(token, config.jwtSecret) as jwt.JwtPayload;
    } catch (err) {
        const reason = err instanceof jwt.TokenExpiredError ? 'expired' : 'invalid';
        logger.warn(`Token rejected (${reason})`, { requestId: req.requestId, path: req.originalUrl.split('?')[0] });
        return res.status(401).json({ error: reason === 'expired' ? 'Session expired.' : 'Invalid token.', requestId: req.requestId });
    }

    const role = normalizeRole(payload.role);
    if (!payload.username || !role) {
        return res.status(401).json({ error: 'Invalid token.', requestId: req.requestId });
    }
    const username = String(payload.username);

    try {
        const [rows]: any = await mainPool.execute('SELECT passwordChangedAt FROM Users WHERE username = ?', [username]);
        if (!rows[0]) {
            logger.warn('Token rejected (unknown user)', { requestId: req.requestId });
            return res.status(401).json({ error: 'Invalid token.', requestId: req.requestId });
        }
        const changedAt = Number(rows[0].passwordChangedAt ?? 0);
        if (changedAt > 0 && Number(payload.iat ?? 0) < changedAt) {
            logger.warn('Token rejected (issued before password change)', { requestId: req.requestId });
            return res.status(401).json({ error: 'Session expired.', requestId: req.requestId });
        }
    } catch (error) {
        return next(error);
    }

    const mustChangePassword = payload.pwc === true;
    if (mustChangePassword) {
        const path = req.originalUrl.split('?')[0];
        if (!PASSWORD_CHANGE_ROUTES.some(route => route.method === req.method && route.path.test(path))) {
            return res.status(403).json({ error: 'Please set a new password first.', code: 'password_change_required', requestId: req.requestId });
        }
    }

    req.user = { username, role, mustChangePassword };
    next();
}

/** Nur Accounts mit Rolle "dm" (globale Rolle). */
export function requireDmRole(req: Request, res: Response, next: NextFunction) {
    if (req.user?.role !== 'dm') {
        return res.status(403).json({ error: 'Only DMs can do this.', requestId: req.requestId });
    }
    next();
}
