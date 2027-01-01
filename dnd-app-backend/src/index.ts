import type { Server } from 'http';
import { config, mainDbConfig } from './config';
import logger from './logger';
import { app } from './app';
import { closeAllPools, mainPool } from './grimoirePoolManager';
import { MAIN_MIGRATIONS, migrateDatabase } from './MigrationManager';
import { migrateMainImages } from './services/imageMigration';
import { flushAllFog } from './services/mapFog';
import { flushAllDocuments } from './services/documents';
import { seedBuiltinTemplates } from './services/templates';

process.on('unhandledRejection', reason => {
    logger.error('Unhandled promise rejection', { error: reason instanceof Error ? reason : String(reason) });
});

process.on('uncaughtException', err => {
    logger.error('Uncaught exception – shutting down', { error: err });
    process.exit(1);
});

let server: Server | undefined;

const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    const done = () => Promise.all([flushAllFog(), flushAllDocuments()]).then(closeAllPools).finally(() => process.exit(0));
    if (server) server.close(done);
    else void done();
    setTimeout(() => process.exit(1), 10_000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

/**
 * Start: zuerst die Main-DB migrieren (falls aktiviert), dann den Server starten.
 * Scheitert eine Migration, startet das Backend nicht – lieber kein Dienst als ein falsches Schema.
 */
async function start() {
    if (config.migrateOnStart) {
        const applied = await migrateDatabase(mainDbConfig, MAIN_MIGRATIONS, 'main');
        logger.info(applied.length > 0 ? `Main DB migrated: ${applied.join(', ')}` : 'Main DB schema is up to date');
        // Alte Base64-Bilder (Benutzer, Kampagnen ohne Grimoire) einmalig in Dateien umziehen
        await migrateMainImages(mainPool);
    }
    // Mitgelieferte Spielvorlagen einspielen/aktualisieren (Fehler nur loggen: z. B. Migrationen lokal abgeschaltet)
    await seedBuiltinTemplates().catch(error => logger.warn('Could not seed built-in templates', { error }));

    server = app.listen(config.port, () => {
        logger.info(`${config.appName} backend listening on port ${config.port}`, { env: config.nodeEnv });
    });
    server.on('error', (err: NodeJS.ErrnoException) => {
        logger.error(err.code === 'EADDRINUSE' ? `Port ${config.port} is already in use.` : 'Server error', { error: err });
        process.exit(1);
    });
}

start().catch(error => {
    logger.error('Startup failed (main DB migration)', { error });
    process.exit(1);
});
