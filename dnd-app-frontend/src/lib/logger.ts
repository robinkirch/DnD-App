/**
 * Kleines Frontend-Logging (nur Browser-Konsole, kein Versand an einen Server).
 *
 * - Level: debug < info < warn < error. Standard: Entwicklung `debug`, Produktion `warn`.
 *   Überschreiben mit `NEXT_PUBLIC_LOG_LEVEL` (debug | info | warn | error | silent).
 * - Format: `[Tavern Keeper][scope] Nachricht {kontext}`. API-Fehler tragen die `requestId`,
 *   damit sie sich im Backend-Log wiederfinden lassen.
 * - Sensible Felder (Passwörter, Tokens, Connection-Strings) werden geschwärzt, Data-URIs gekürzt.
 *
 * Nutzung: `const log = logger.scope('inventory'); log.warn('Kapazität fehlt', { campaignId })`.
 */

import { appConfig } from './config';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';
type Context = Record<string, unknown>;

const LEVELS: Record<LogLevel | 'silent', number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 100 };

function resolveMinLevel(): number {
    const configured = process.env.NEXT_PUBLIC_LOG_LEVEL?.toLowerCase() as keyof typeof LEVELS | undefined;
    if (configured && configured in LEVELS) return LEVELS[configured];
    return process.env.NODE_ENV === 'production' ? LEVELS.warn : LEVELS.debug;
}

const minLevel = resolveMinLevel();

const SENSITIVE_KEY = /pass(word)?|token|authorization|secret|connection_?string|cookie/i;
const MAX_STRING = 300;

/** Kontext für die Ausgabe aufbereiten: sensible Felder schwärzen, lange Strings kürzen, Fehler auflösen. */
function sanitize(value: unknown, depth = 0): unknown {
    if (value == null || typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value === 'string') {
        if (value.startsWith('data:')) return `[data-uri ${value.length} chars]`;
        return value.length > MAX_STRING ? `${value.slice(0, MAX_STRING)}… (${value.length} chars)` : value;
    }
    if (value instanceof Error) {
        const extra = value as Error & { status?: number; requestId?: string };
        return { name: value.name, message: value.message, status: extra.status, requestId: extra.requestId, stack: value.stack };
    }
    if (depth > 3) return '[…]';
    if (Array.isArray(value)) return value.slice(0, 20).map(v => sanitize(v, depth + 1));
    if (typeof value === 'object') {
        return Object.fromEntries(Object.entries(value as Context).map(([key, v]) =>
            [key, SENSITIVE_KEY.test(key) ? '[redacted]' : sanitize(v, depth + 1)]));
    }
    return String(value);
}

function write(level: LogLevel, scope: string | undefined, message: string, context?: Context) {
    if (LEVELS[level] < minLevel || typeof console === 'undefined') return;
    const prefix = `[${appConfig.appName}]${scope ? `[${scope}]` : ''}`;
    const args: unknown[] = [`${prefix} ${message}`];
    if (context && Object.keys(context).length > 0) args.push(sanitize(context));
    // eslint-disable-next-line no-console
    (level === 'debug' ? console.debug : console[level])(...args);
}

export interface Logger {
    debug(message: string, context?: Context): void;
    info(message: string, context?: Context): void;
    warn(message: string, context?: Context): void;
    error(message: string, context?: Context): void;
    /** Logger mit festem Bereich, z. B. `logger.scope('api')`. */
    scope(name: string): Logger;
}

function createLogger(scope?: string): Logger {
    return {
        debug: (m, c) => write('debug', scope, m, c),
        info: (m, c) => write('info', scope, m, c),
        warn: (m, c) => write('warn', scope, m, c),
        error: (m, c) => write('error', scope, m, c),
        scope: name => createLogger(scope ? `${scope}:${name}` : name),
    };
}

export const logger = createLogger();

let globalHandlersInstalled = false;

/** Unbehandelte Fehler und Promise-Rejections im Browser protokollieren (einmalig). */
export function installGlobalErrorHandlers(): void {
    if (globalHandlersInstalled || typeof window === 'undefined') return;
    globalHandlersInstalled = true;
    const log = logger.scope('global');
    window.addEventListener('error', event => {
        log.error('Unhandled error', { message: event.message, source: event.filename, line: event.lineno, error: event.error });
    });
    window.addEventListener('unhandledrejection', event => {
        log.error('Unhandled promise rejection', { reason: event.reason });
    });
}
