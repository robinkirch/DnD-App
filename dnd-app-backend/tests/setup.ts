import os from 'os';
import path from 'path';

// Test-Umgebung: feste Werte, damit die echte .env (Produktions-DB) nie benutzt wird.
// Bereits gesetzte Variablen haben Vorrang vor der .env (process.loadEnvFile überschreibt nicht).
Object.assign(process.env, {
    NODE_ENV: 'test',
    JWT_SECRET: 'test-secret-for-vitest',
    DB_HOST: '127.0.0.1',
    DB_PORT: '1',
    DB_USER: 'test',
    DB_PASSWORD: 'test',
    DB_DATABASE: 'test',
    LOG_LEVEL: 'error',
    LOG_DIR: path.join(os.tmpdir(), 'tavern-backend-test-logs'),
    UPLOAD_DIR: path.join(os.tmpdir(), 'tavern-backend-test-uploads'),
    PUBLIC_URL: 'http://api.test',
    BODY_LIMIT_DEFAULT: '1kb',
    BODY_LIMIT: '20kb',
    GRIMOIRE_DB_HOSTS: '',
});
