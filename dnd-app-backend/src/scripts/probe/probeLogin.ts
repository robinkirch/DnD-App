/**
 * Probelauf Schritt 3: Zugang zum Durchklicken vorbereiten – NUR in der Test-Main-DB.
 *
 * Aufruf: npm run probe:login -- <username> [--email]
 *
 * - Setzt für den Account ein neues, zufälliges Passwort und gibt es aus (gilt nur in der Test-DB).
 * - --email: trägt eine bestätigte Platzhalter-Adresse ein (<username>@probe.invalid, Methode "email").
 *   Ohne das sehen DM-Accounts die Sperrseite "E-Mail eintragen" (das ist das echte Verhalten nach dem Umstieg).
 */
import { probeMainDb } from './probeEnv';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import mysql from 'mysql2/promise';

async function main() {
    const username = process.argv.slice(2).find(a => !a.startsWith('--'));
    const withEmail = process.argv.includes('--email');
    if (!username) {
        console.error('Aufruf: npm run probe:login -- <username> [--email]');
        process.exit(1);
    }

    const conn = await mysql.createConnection({ ...probeMainDb, connectTimeout: 15_000 });
    try {
        const [cols]: any = await conn.query(
            "SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'Users' AND COLUMN_NAME = 'recoveryMethod'");
        if (cols.length === 0) {
            console.error('[probe] Die Main-Migrationen fehlen noch. Erst "npm run probe:migrate" ausführen.');
            process.exit(1);
        }

        const [users]: any = await conn.execute('SELECT username, role FROM Users WHERE username = ?', [username]);
        if (users.length === 0) {
            console.error(`[probe] Account "${username}" gibt es in der Test-DB nicht.`);
            process.exit(1);
        }

        const password = `probe-${crypto.randomBytes(6).toString('hex')}`;
        const nowSeconds = Math.floor(Date.now() / 1000);
        await conn.execute(
            'UPDATE Users SET password_hash = ?, passwordChangedAt = ?, tempPasswordHash = NULL, tempPasswordExpiresAt = NULL WHERE username = ?',
            [await bcrypt.hash(password, 10), nowSeconds - 1, username],
        );
        if (withEmail) {
            await conn.execute(
                "UPDATE Users SET email = ?, pendingEmail = NULL, recoveryMethod = 'email' WHERE username = ?",
                [`${username.toLowerCase().replace(/[^a-z0-9._-]/g, '_')}@probe.invalid`, username],
            );
        }

        console.log(`[probe] Account:  ${users[0].username} (Rolle ${users[0].role})`);
        console.log(`[probe] Passwort: ${password}   (nur Test-DB)`);
        if (withEmail) console.log('[probe] Bestätigte Platzhalter-Adresse eingetragen.');
        console.log('[probe] Weiter mit: npm run probe:start');
    } finally {
        await conn.end().catch(() => undefined);
    }
}

main().then(() => process.exit(0)).catch(error => {
    console.error(`[probe] FEHLER: ${(error as Error).message}`);
    process.exit(1);
});
