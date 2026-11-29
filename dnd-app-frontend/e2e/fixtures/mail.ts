import fs from 'node:fs';
import path from 'node:path';
import { BACKEND_DIR } from '../env';

/**
 * Postausgang des Test-Backends (MAIL_TRANSPORT=outbox, siehe playwright.config.ts):
 * jede Mail liegt als JSON-Datei in `../dnd-app-backend/mail-outbox-test/`.
 */
export const OUTBOX_DIR = path.join(BACKEND_DIR, 'mail-outbox-test');

export interface OutboxMail {
    to: string;
    subject: string;
    text: string;
    purpose: string;
    link: string;
    /** Token aus dem Link (`?token=`). */
    token: string;
    sentAt: string;
}

function readMails(): OutboxMail[] {
    if (!fs.existsSync(OUTBOX_DIR)) return [];
    return fs.readdirSync(OUTBOX_DIR)
        .filter(file => file.endsWith('.json'))
        .sort()
        .map(file => JSON.parse(fs.readFileSync(path.join(OUTBOX_DIR, file), 'utf8')))
        .map(mail => ({ ...mail, token: new URL(mail.link).searchParams.get('token') ?? '' }));
}

/** Neueste Mail an `to` mit diesem Zweck seit `since` (ms); wartet bis zu `timeoutMs`. */
export async function waitForMail(filter: { to: string; purpose: 'verify_email' | 'reset_password'; since: number }, timeoutMs = 10_000): Promise<OutboxMail> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
        const match = readMails()
            .filter(mail => mail.to === filter.to && mail.purpose === filter.purpose && Date.parse(mail.sentAt) >= filter.since - 1000)
            .at(-1);
        if (match) return match;
        if (Date.now() > deadline) throw new Error(`No ${filter.purpose} mail to ${filter.to} in the outbox`);
        await new Promise(resolve => setTimeout(resolve, 200));
    }
}

/** Anzahl der Mails an `to` seit `since` (für „es wurde keine Mail verschickt“). */
export function countMails(to: string, since: number): number {
    return readMails().filter(mail => mail.to === to && Date.parse(mail.sentAt) >= since - 1000).length;
}
