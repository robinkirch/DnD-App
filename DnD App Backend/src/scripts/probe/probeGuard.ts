import mysql from 'mysql2/promise';
import { probeGrimoireConnectionString, probeMainDb } from './probeEnv';

/**
 * Bricht ab, wenn in der Test-Main-DB noch ein Grimoire auf eine andere als die Test-Grimoire-DB zeigt
 * (z. B. nach einem abgebrochenen Import). Verhindert Migrationen auf Produktions-Grimoires.
 */
export async function assertGrimoiresPointToTestDb(): Promise<void> {
    const conn = await mysql.createConnection({ ...probeMainDb, connectTimeout: 15_000 });
    try {
        const [[row]]: any = await conn.execute(
            'SELECT COUNT(*) AS n FROM Grimoires WHERE connection_string <> ?', [probeGrimoireConnectionString()]);
        if (Number(row.n) > 0) {
            console.error(`[probe] ABBRUCH: ${row.n} Grimoire(s) zeigen nicht auf die Test-Grimoire-DB. Erst "npm run probe:import" vollständig ausführen.`);
            process.exit(1);
        }
    } finally {
        await conn.end().catch(() => undefined);
    }
}
