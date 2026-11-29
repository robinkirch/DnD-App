import { createLogger, format, transports } from 'winston';
import DailyRotateFile from 'winston-daily-rotate-file';
import { config } from './config';

/**
 * Schlüssel, deren Werte niemals im Log landen dürfen (case-insensitive, auch verschachtelt).
 * Teilwort-Treffer, damit auch Varianten wie `currentPassword`, `confirmPassword`, `refreshToken` erfasst sind.
 */
const SENSITIVE_KEY = /pass(word)?|token|authorization|cookie|connection_?string|jwt|secret/i;
export const isSensitiveKey = (key: string) => SENSITIVE_KEY.test(key);

/** Lange Strings (z. B. Base64-Bilder) werden gekürzt. */
const MAX_STRING_LENGTH = 500;

function sanitize(value: unknown, depth = 0): unknown {
    if (depth > 6) return '[depth limit]';
    if (typeof value === 'string') {
        if (value.startsWith('data:')) return `[data-uri ${value.length} chars]`;
        return value.length > MAX_STRING_LENGTH ? `${value.slice(0, MAX_STRING_LENGTH)}… [${value.length} chars]` : value;
    }
    if (Array.isArray(value)) return value.map(v => sanitize(v, depth + 1));
    if (value instanceof Error) {
        return { name: value.name, message: value.message, stack: value.stack };
    }
    if (value && typeof value === 'object') {
        const out: Record<string, unknown> = {};
        for (const [key, v] of Object.entries(value)) {
            out[key] = isSensitiveKey(key) ? '[redacted]' : sanitize(v, depth + 1);
        }
        return out;
    }
    return value;
}

/** Entfernt sensible Felder aus allen Log-Metadaten. */
const redact = format(info => {
    for (const key of Object.keys(info)) {
        if (key === 'level' || key === 'message' || key === 'timestamp') continue;
        info[key] = isSensitiveKey(key) ? '[redacted]' : sanitize(info[key]);
    }
    return info;
});

const logger = createLogger({
    level: config.log.level,
    defaultMeta: { service: 'backend' },
    format: format.combine(
        format.errors({ stack: true }),
        format.splat(),
        redact(),
        format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
        format.json(),
    ),
    transports: [
        new transports.File({ filename: `${config.log.dir}/error.log`, level: 'error', maxsize: 10 * 1024 * 1024, maxFiles: 5 }),
        new DailyRotateFile({
            dirname: config.log.dir,
            filename: 'app-%DATE%.log',
            datePattern: 'YYYY-MM-DD',
            zippedArchive: true,
            maxSize: '20m',
            maxFiles: '30d',
        }),
    ],
});

if (!config.isProduction) {
    logger.add(new transports.Console({
        format: format.combine(
            format.colorize(),
            format.printf(({ level, message, timestamp, service: _service, ...meta }) => {
                const rest = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
                return `${timestamp} ${level}: ${message}${rest}`;
            }),
        ),
    }));
}

export default logger;
