import { config } from './config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { z } from 'zod';
import { VIEW_AS_HEADER } from '@tavern/shared';

import { requestLogger } from './middleware/requestLogger';
import { authenticateToken } from './middleware/auth';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import { mainPool } from './grimoirePoolManager';
import { generateOpenApiDocument, registry } from './docs/openapi';

import authRouter from './routes/auth';
import meRouter from './routes/me';
import campaignsRouter from './routes/campaigns';
import grimoiresRouter from './routes/grimoires';
import imagesRouter from './routes/images';
import soundsRouter from './routes/sounds';
import invitesRouter from './routes/invites';
import templatesRouter from './routes/templates';
import creaturePackagesRouter from './routes/creaturePackages';
import itemPackagesRouter from './routes/itemPackages';
import { healthStream } from './routes/healthStream';

/**
 * Express-App ohne Serverstart (für Tests mit Supertest). Gestartet wird in index.ts.
 *
 * API-Übersicht (Details: /api/docs):
 *   /api/health · /api/auth/* · /api/me · /api/campaigns[/:campaignId/…] · /api/grimoires[/:grimoireId/…] · /api/templates · /api/item-packages · /api/images/*
 */
export const app = express();

// Hinter Plesk/nginx läuft die App hinter einem Proxy → korrekte Client-IP.
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(requestLogger);
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id', 'Last-Event-ID', VIEW_AS_HEADER], // Last-Event-ID: Wiederaufnahme des Live-Streams
    exposedHeaders: ['X-Request-Id'],
}));

// Body-Limits: großes Limit nur für Routen mit Bild-Upload (Base64), sonst klein.
const IMAGE_UPLOAD_ROUTES = [
    /^\/api\/me\/?$/,
    /^\/api\/auth\/register$/,
    /^\/api\/campaigns(\/[^/]+)?\/?$/,
    /^\/api\/campaigns\/[^/]+\/(notes|monsters|maps|creatures)(\/[^/]+)?\/?$/,
    /^\/api\/grimoires\/[^/]+\/recipes(\/[^/]+)?\/?$/,
    // Spielvorlagen (JSON-Import mit Zauberlisten)
    /^\/api\/templates(\/[^/]+(\/draft)?)?\/?$/,
    // Item-Pakete (hochgeladenes JSON)
    /^\/api\/grimoires\/[^/]+\/item-packages\/import$/,
    // Karteneditor (viele Wände)
    /^\/api\/campaigns\/[^/]+\/maps\/[^/]+\/scene$/,
    // Soundboard (Audiodatei als Base64)
    /^\/api\/campaigns\/[^/]+\/sounds\/?$/,
    // Charakter-Import (PDF als Base64)
    /^\/api\/campaigns\/[^/]+\/characters\/[^/]+\/import$/,
    // Zauber aus Datei oder PDF
    /^\/api\/campaigns\/[^/]+\/spells\/import(-pdf)?$/,
];
const largeJson = express.json({ limit: config.bodyLimit });
const smallJson = express.json({ limit: config.bodyLimitDefault });
app.use((req, res, next) => (IMAGE_UPLOAD_ROUTES.some(route => route.test(req.path)) ? largeJson : smallJson)(req, res, next));
app.use(express.urlencoded({ limit: config.bodyLimitDefault, extended: true }));

// ----------------------------------------------------------------------------- ohne Token

registry.registerPath({
    method: 'get',
    path: '/health',
    tags: ['System'],
    summary: 'Health-Check (prüft die Main-DB)',
    responses: {
        200: { description: 'OK', content: { 'application/json': { schema: z.object({ status: z.literal('ok'), app: z.string() }) } } },
        503: { description: 'Main-DB nicht erreichbar', content: { 'application/json': { schema: z.object({ status: z.literal('degraded'), app: z.string() }) } } },
    },
});
app.get('/api/health', async (_req, res) => {
    try {
        await mainPool.query('SELECT 1');
        res.json({ status: 'ok', app: config.appName });
    } catch {
        res.status(503).json({ status: 'degraded', app: config.appName });
    }
});
// Diagnose für Live-Updates (SSE) hinter dem Proxy, siehe routes/healthStream.ts
app.get('/api/health/stream', healthStream);

if (config.apiDocs) {
    const document = generateOpenApiDocument();
    app.get('/api/docs/openapi.json', (_req, res) => res.json(document));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(document, { customSiteTitle: `${config.appName} API` }));
}

app.use('/api/auth', authRouter);
// Bilder: Zugriff über signierte URLs statt Bearer-Token (siehe services/images.ts)
app.use('/api/images', imagesRouter);
// Audiodateien des Soundboards, ebenso signiert (siehe services/soundFiles.ts)
app.use('/api/sounds', soundsRouter);

// ----------------------------------------------------------------------------- mit Token

app.use('/api/me', authenticateToken, meRouter);
app.use('/api/campaigns', authenticateToken, campaignsRouter);
app.use('/api/invites', authenticateToken, invitesRouter);
app.use('/api/grimoires', authenticateToken, grimoiresRouter);
app.use('/api/templates', authenticateToken, templatesRouter);
app.use('/api/item-packages', authenticateToken, itemPackagesRouter);
app.use('/api/creature-packages', authenticateToken, creaturePackagesRouter);

app.use(notFoundHandler);
app.use(errorHandler);
