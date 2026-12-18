import path from 'path';

// .env aus dem Projektverzeichnis laden (Node >= 20.12). Bereits gesetzte Variablen haben Vorrang.
try {
    process.loadEnvFile(path.resolve(__dirname, '../.env'));
} catch {
    // Keine .env vorhanden – dann müssen die Variablen aus der Umgebung kommen (z. B. Plesk).
}

function required(name: string): string {
    const value = process.env[name];
    if (value === undefined || value.trim() === '') {
        throw new Error(`Missing required environment variable: ${name} (see .env.example)`);
    }
    return value;
}

function optional(name: string, fallback: string): string {
    const value = process.env[name];
    return value === undefined || value.trim() === '' ? fallback : value;
}

function list(name: string, fallback: string[]): string[] {
    const value = process.env[name];
    if (!value) return fallback;
    return value.split(',').map(v => v.trim()).filter(Boolean);
}

const corsOrigins = list('CORS_ORIGINS', ['http://localhost:9002']);
const smtpHost = optional('SMTP_HOST', '');
const isProduction = optional('NODE_ENV', 'development') === 'production';

export type MailTransport = 'smtp' | 'outbox' | 'none';
function mailTransport(): MailTransport {
    const value = optional('MAIL_TRANSPORT', '').toLowerCase();
    if (value === 'smtp' || value === 'outbox' || value === 'none') return value;
    // Standard: SMTP, wenn konfiguriert; sonst in Entwicklung Dateien im Postausgang, in Produktion nichts.
    return smtpHost ? 'smtp' : isProduction ? 'none' : 'outbox';
}

export const config = {
    appName: optional('APP_NAME', 'Tavern Keeper'),
    nodeEnv: optional('NODE_ENV', 'development'),
    isProduction,
    port: Number(optional('PORT', '5001')),

    jwtSecret: required('JWT_SECRET'),
    jwtExpiresIn: optional('JWT_EXPIRES_IN', '24h'),

    corsOrigins,
    /** Öffentliche URL des Frontends (für Links in E-Mails). Standard: erster CORS-Origin. */
    frontendUrl: optional('FRONTEND_URL', corsOrigins[0] ?? 'http://localhost:9002').replace(/\/+$/, ''),
    /** Max. JSON-Body für Routen mit Bild-Upload (Base64). */
    bodyLimit: optional('BODY_LIMIT', '20mb'),
    /** Max. JSON-Body für alle anderen Routen. */
    bodyLimitDefault: optional('BODY_LIMIT_DEFAULT', '1mb'),
    /** Größte Kartendatei (Original) in MB. Der Webserver davor muss mindestens so viel durchlassen (nginx `client_max_body_size`). */
    mapUploadMb: Number(optional('MAP_UPLOAD_MB', '100')),
    /** Öffentliche Basis-URL des Backends (für Bild-URLs). Leer = aus dem Request (Host-Header). */
    publicUrl: optional('PUBLIC_URL', '').replace(/\/+$/, ''),
    /**
     * Ordner für hochgeladene Bilder (relativ zum Backend-Ordner oder absolut).
     * In Produktion AUSSERHALB des Deploy-Ordners ablegen, damit Updates ihn nicht löschen – und mitsichern.
     */
    uploadDir: path.resolve(__dirname, '..', optional('UPLOAD_DIR', 'uploads')),

    log: {
        level: optional('LOG_LEVEL', 'info'),
        dir: path.resolve(__dirname, '..', optional('LOG_DIR', 'logs')),
    },

    mainDb: {
        host: required('DB_HOST'),
        port: Number(optional('DB_PORT', '3306')),
        user: required('DB_USER'),
        password: required('DB_PASSWORD'),
        database: required('DB_DATABASE'),
        poolSize: Number(optional('DB_POOL_SIZE', '10')),
    },

    grimoireDb: {
        /** Verbindungen je Grimoire-Pool (jedes Grimoire hat einen eigenen Pool). */
        poolSize: Number(optional('GRIMOIRE_POOL_SIZE', '5')),
        /** Optional: erlaubte Hosts für Grimoire-Datenbanken (kommagetrennt). Leer = alle. */
        allowedHosts: list('GRIMOIRE_DB_HOSTS', []).map(h => h.toLowerCase()),
    },

    /** Swagger UI unter /api/docs (und /api/docs/openapi.json). */
    apiDocs: optional('API_DOCS', 'true') !== 'false',
    /** Main-DB-Migrationen beim Start automatisch ausführen. */
    migrateOnStart: optional('DB_MIGRATE_ON_START', 'true') !== 'false',

    rateLimit: {
        /** Max. Registrierungen (und sonstige Auth-Aufrufe) pro IP und Zeitfenster. */
        authMax: Number(optional('AUTH_RATE_LIMIT', '30')),
        authWindowMinutes: Number(optional('AUTH_RATE_WINDOW_MINUTES', '15')),
        /** Login: max. FEHLGESCHLAGENE Versuche je IP + Username bzw. je IP insgesamt im Zeitfenster. */
        loginPerAccount: Number(optional('LOGIN_RATE_LIMIT_PER_ACCOUNT', '5')),
        loginPerIp: Number(optional('LOGIN_RATE_LIMIT_PER_IP', '20')),
        loginWindowMinutes: Number(optional('LOGIN_RATE_WINDOW_MINUTES', '15')),
        /** „Passwort vergessen“, Bestätigungsmail erneut senden, Einmal-Passwort: max. je Stunde. */
        recoveryPerHour: Number(optional('RECOVERY_RATE_LIMIT_PER_HOUR', '5')),
    },

    recovery: {
        /** Gültigkeit des Reset-Links (Minuten). */
        resetTokenMinutes: Number(optional('RESET_TOKEN_MINUTES', '60')),
        /** Gültigkeit des Bestätigungslinks für E-Mail-Adressen (Stunden). */
        verifyTokenHours: Number(optional('VERIFY_TOKEN_HOURS', '48')),
        /** Gültigkeit des Einmal-Passworts vom DM (Stunden). */
        temporaryPasswordHours: Number(optional('TEMP_PASSWORD_HOURS', '24')),
    },

    mail: {
        /** smtp = versenden · outbox = als JSON-Datei in MAIL_OUTBOX_DIR (Entwicklung/Tests) · none = nicht senden. */
        transport: mailTransport(),
        /** Absenderadresse (nur die Adresse, z. B. no-reply@example.org). Leer = SMTP_USER. */
        from: optional('MAIL_FROM', ''),
        /** Anzeigename des Absenders. Leer = APP_NAME. */
        fromName: optional('MAIL_FROM_NAME', ''),
        smtp: {
            host: smtpHost,
            port: Number(optional('SMTP_PORT', '587')),
            /** true = TLS ab Verbindungsbeginn (Port 465), false = STARTTLS. */
            secure: optional('SMTP_SECURE', 'false') === 'true',
            user: optional('SMTP_USER', ''),
            password: optional('SMTP_PASSWORD', ''),
        },
        outboxDir: path.resolve(__dirname, '..', optional('MAIL_OUTBOX_DIR', 'mail-outbox')),
    },
} as const;

/** Verbindungsdaten der Main-DB (ohne Pool-Einstellungen). */
export const mainDbConfig = {
    host: config.mainDb.host,
    port: config.mainDb.port,
    user: config.mainDb.user,
    password: config.mainDb.password,
    database: config.mainDb.database,
};
