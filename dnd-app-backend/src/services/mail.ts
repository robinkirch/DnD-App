import fs from 'fs/promises';
import path from 'path';
import crypto from 'crypto';
import nodemailer, { type Transporter } from 'nodemailer';
import type { MailLanguage } from '@tavern/shared';
import { config } from '../config';
import logger from '../logger';

/**
 * E-Mail-Versand (Bestätigung der Adresse, Passwort-Reset).
 * Transport per `.env` (`MAIL_TRANSPORT`): smtp · outbox (JSON-Dateien, für Entwicklung/E2E) · none.
 * Ins Log kommen weder Adressen noch Links (enthalten Einmal-Tokens).
 */

export interface MailMessage {
    to: string;
    subject: string;
    text: string;
    html: string;
    /** Zweck, nur fürs Log (z. B. "verify_email"). */
    purpose: string;
    /** Link in der Mail (nur im Postausgang gespeichert, für Tests). */
    link?: string;
}

let transporter: Transporter | null = null;

function smtpTransporter(): Transporter {
    if (!transporter) {
        const { host, port, secure, user, password } = config.mail.smtp;
        transporter = nodemailer.createTransport({
            host,
            port,
            secure,
            auth: user ? { user, pass: password } : undefined,
        });
    }
    return transporter;
}

const EMAIL = /[^\s<>"@]+@[^\s<>"@]+\.[^\s<>"@]+/;

/**
 * Absender: Adresse aus MAIL_FROM (auch „Name <adresse>“ wird erkannt), sonst SMTP_USER; Name aus MAIL_FROM_NAME,
 * sonst App-Name. Ohne gültige Adresse ginge die Mail mit leerem Envelope-Absender (`from=<>`) raus – Rückläufer
 * kämen nie an und Gmail verwirft solche Mails oft still.
 */
export function senderOf(mail: { from: string; fromName: string; smtp: { user: string } }, appName: string): { name: string; address: string } {
    const address = EMAIL.exec(mail.from)?.[0] ?? EMAIL.exec(mail.smtp.user)?.[0] ?? 'no-reply@localhost';
    const nameInFrom = mail.from.includes('<') ? mail.from.slice(0, mail.from.indexOf('<')).replace(/"/g, '').trim() : '';
    return { name: mail.fromName || nameInFrom || appName, address };
}

const sender = () => senderOf(config.mail, config.appName);

/** Verschickt eine Mail. Wirft bei Fehlern (der Aufrufer entscheidet, ob das sichtbar wird). */
export async function sendMail(message: MailMessage): Promise<void> {
    const { transport } = config.mail;
    if (transport === 'none') {
        logger.warn('Mail not sent: MAIL_TRANSPORT=none (or no SMTP_HOST in production)', { purpose: message.purpose });
        return;
    }
    if (transport === 'outbox') {
        await fs.mkdir(config.mail.outboxDir, { recursive: true });
        const file = path.join(config.mail.outboxDir, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}.json`);
        await fs.writeFile(file, JSON.stringify({ from: sender(), ...message, sentAt: new Date().toISOString() }, null, 2), 'utf8');
        logger.info('Mail written to outbox', { purpose: message.purpose, file: path.basename(file) });
        return;
    }
    const from = sender();
    await smtpTransporter().sendMail({
        from,
        // Envelope ausdrücklich setzen: Rückläufer gehen an das Absender-Postfach
        envelope: { from: from.address, to: message.to },
        to: message.to,
        subject: message.subject,
        text: message.text,
        html: message.html,
    });
    logger.info('Mail sent', { purpose: message.purpose });
}

/** Prüft die SMTP-Verbindung (für die Einrichtung, `npm run mail:test`). */
export async function verifyMailTransport(): Promise<void> {
    if (config.mail.transport !== 'smtp') throw new Error(`MAIL_TRANSPORT is "${config.mail.transport}", not "smtp".`);
    await smtpTransporter().verify();
}

// ----------------------------------------------------------------------------- Vorlagen

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

function layout(title: string, paragraphs: string[], button: { label: string; link: string }, footer: string): string {
    const body = paragraphs.map(p => `<p style="margin:0 0 14px">${escapeHtml(p)}</p>`).join('');
    return `<!doctype html><html><body style="margin:0;background:#f4efe6;font-family:Georgia,serif;color:#2b2118">
<div style="max-width:520px;margin:24px auto;background:#fffaf0;border:1px solid #d8c8a8;border-radius:8px;padding:28px">
<h1 style="margin:0 0 18px;font-size:22px;color:#7a4b12">${escapeHtml(title)}</h1>
${body}
<p style="margin:22px 0"><a href="${escapeHtml(button.link)}" style="background:#9a5b13;color:#fff;text-decoration:none;padding:10px 18px;border-radius:6px;display:inline-block">${escapeHtml(button.label)}</a></p>
<p style="margin:0 0 14px;font-size:13px;color:#6b5a45;word-break:break-all">${escapeHtml(button.link)}</p>
<p style="margin:18px 0 0;font-size:12px;color:#8a7a65">${escapeHtml(footer)}</p>
</div></body></html>`;
}

function build(purpose: string, to: string, link: string, subject: string, title: string, paragraphs: string[], buttonLabel: string, footer: string): MailMessage {
    const text = [title, '', ...paragraphs, '', link, '', footer].join('\n');
    return { purpose, to, link, subject, text, html: layout(title, paragraphs, { label: buttonLabel, link }, footer) };
}

export function verifyEmailMail(lang: MailLanguage, to: string, username: string, link: string, hours: number): MailMessage {
    const app = config.appName;
    return lang === 'en'
        ? build('verify_email', to, link, `${app}: confirm your email address`, 'Confirm your email address', [
            `Hello ${username},`,
            `you entered this email address in ${app} to be able to reset your password yourself. Please confirm it with the button below.`,
            `The link is valid for ${hours} hours.`,
        ], 'Confirm email', 'If you did not request this, you can ignore this email.')
        : build('verify_email', to, link, `${app}: E-Mail-Adresse bestätigen`, 'E-Mail-Adresse bestätigen', [
            `Hallo ${username},`,
            `du hast diese Adresse in ${app} hinterlegt, um dein Passwort selbst zurücksetzen zu können. Bitte bestätige sie über den Button.`,
            `Der Link ist ${hours} Stunden gültig.`,
        ], 'E-Mail bestätigen', 'Falls du das nicht warst, kannst du diese Mail ignorieren.');
}

export function resetPasswordMail(lang: MailLanguage, to: string, username: string, link: string, minutes: number): MailMessage {
    const app = config.appName;
    return lang === 'en'
        ? build('reset_password', to, link, `${app}: reset your password`, 'Reset your password', [
            `Hello ${username},`,
            `someone asked to reset the password of your ${app} account. Choose a new password with the button below.`,
            `The link is valid for ${minutes} minutes and can only be used once.`,
        ], 'Choose new password', 'If you did not request this, ignore this email. Your password stays unchanged.')
        : build('reset_password', to, link, `${app}: Passwort zurücksetzen`, 'Passwort zurücksetzen', [
            `Hallo ${username},`,
            `für deinen Account in ${app} wurde ein neues Passwort angefordert. Über den Button kannst du es festlegen.`,
            `Der Link ist ${minutes} Minuten gültig und funktioniert nur einmal.`,
        ], 'Neues Passwort festlegen', 'Falls du das nicht warst, ignoriere diese Mail. Dein Passwort bleibt unverändert.');
}
