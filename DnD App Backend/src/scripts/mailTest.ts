/**
 * Prüft die Mail-Konfiguration aus der .env und schickt eine Testmail.
 * Aufruf: npm run mail:test -- empfaenger@example.org [de|en]
 * Die Zugangsdaten werden nicht ausgegeben.
 */
import { config } from '../config';
import { senderOf, sendMail, verifyEmailMail, verifyMailTransport } from '../services/mail';

async function main() {
    const [to, lang = 'de'] = process.argv.slice(2);
    if (!to) {
        console.error('Usage: npm run mail:test -- <recipient> [de|en]');
        process.exit(1);
    }
    console.log(`Transport: ${config.mail.transport}`);
    const from = senderOf(config.mail, config.appName);
    console.log(`From: "${from.name}" <${from.address}>`);
    if (config.mail.transport === 'smtp') {
        console.log(`SMTP: ${config.mail.smtp.host}:${config.mail.smtp.port} (secure=${config.mail.smtp.secure})`);
        await verifyMailTransport();
        console.log('SMTP connection OK');
    }
    const message = verifyEmailMail(lang === 'en' ? 'en' : 'de', to, 'Test', `${config.frontendUrl}/verify-email?token=test-only`, config.recovery.verifyTokenHours);
    await sendMail({ ...message, subject: `[Test] ${message.subject}`, purpose: 'mail_test' });
    console.log(config.mail.transport === 'outbox' ? `Written to ${config.mail.outboxDir}` : 'Mail sent');
}

main().catch(error => {
    console.error('Mail test failed:', error instanceof Error ? error.message : error);
    process.exit(1);
});
