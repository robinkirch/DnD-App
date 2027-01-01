import type { Request, Response } from 'express';
import {
    DOCUMENT_LIMITS, canCreateDocument, canManageDocument, canUseDocument,
    type DocumentAccess, type DocumentKind, type DocumentViewer, type LiveDocMessage,
} from '@tavern/shared';
import {
    documentAwarenessSchema, documentCreateSchema, documentPatchSchema, documentSyncSchema, refsResolveSchema, type z,
} from '@tavern/shared/schemas';
import { generateId } from '../../util';
import { displayNames } from '../../logService';
import { forbidden, notFound, HttpError } from '../../httpError';
import { ctxOf, type CampaignContext } from '../../campaignAccess';
import { baseUrlOf } from '../../services/images';
import { resolveRefs } from '../../services/refs';
import { sendToEach, type LiveSignalInput } from '../../services/liveBus';
import {
    applyDocumentUpdate, documentDiff, documentStateVector, forgetDocument, openDocument, restoreDocument, useDocument, type DocumentRow,
} from '../../services/documents';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';
import logger from '../../logger';

/**
 * Dokumente der Spieler (Reiter „Chronik“, Regeln in @tavern/shared → documents.ts).
 *
 * - Gemeinsame Dokumente: alle Spieler lesen, schreiben, benennen um, löschen, geben für den DM frei oder verbergen.
 *   Der DM sieht nur freigegebene (auch in der Spielersicht nie andere), schreibt darin mit, legt keine an.
 * - Private Notiz: genau eine je Spieler, nur er selbst.
 * - Inhalt: Yjs-Stand; Änderungen über `…/sync`, verteilt als flüchtige Nachricht an alle, die das Dokument benutzen dürfen.
 * - Kein Eintrag ins Kampagnenprotokoll. Signale `documents` zu verborgenen Dokumenten erreichen den DM nicht (`playersOnly`).
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Documents'] });

type CreateInput = z.output<typeof documentCreateSchema>;
type PatchInput = z.output<typeof documentPatchSchema>;
type SyncInput = z.output<typeof documentSyncSchema>;
type AwarenessInput = z.output<typeof documentAwarenessSchema>;

/** DM der Kampagne, auch in seiner Spielersicht: sieht nie, was Spieler vor ihm verbergen. */
const viewerOf = (ctx: CampaignContext): DocumentViewer => ({ username: ctx.username, isDm: ctx.isDm || !!ctx.playerView });

interface FullRow extends DocumentRow {
    ownerId: string | null;
    title: string;
    createdAt: number;
    createdBy: string | null;
    updatedBy: string | null;
}

const SELECT = `SELECT d.id, d.campaignId, d.kind, d.ownerId, u.username AS ownerUsername, d.title, d.dmVisible, d.generation,
        d.createdAt, d.createdBy, d.updatedAt, d.updatedBy
    FROM Documents d LEFT JOIN Users u ON u.id = d.ownerId`;

const toRow = (row: any): FullRow => ({
    id: row.id, campaignId: row.campaignId, kind: row.kind as DocumentKind, ownerId: row.ownerId ?? null, ownerUsername: row.ownerUsername ?? null,
    title: row.title ?? '', dmVisible: !!row.dmVisible, generation: Number(row.generation ?? 0),
    createdAt: Number(row.createdAt), createdBy: row.createdBy ?? null, updatedAt: Number(row.updatedAt), updatedBy: row.updatedBy ?? null,
});

const accessOf = (row: DocumentAccess): DocumentAccess => ({ kind: row.kind, ownerUsername: row.ownerUsername, dmVisible: row.dmVisible });

/** Dokument der Kampagne, das der Betrachter benutzen darf; sonst 404 (Verborgenes wie gelöscht). */
async function findDocument(ctx: CampaignContext, docId: string): Promise<FullRow> {
    const [rows]: any = await ctx.pool.execute(`${SELECT} WHERE d.id = ? AND d.campaignId = ?`, [docId, ctx.campaignId]);
    const row = rows[0] ? toRow(rows[0]) : null;
    if (!row || !canUseDocument(row, viewerOf(ctx))) throw notFound('Document not found.');
    return row;
}

async function toResponse(ctx: CampaignContext, rows: FullRow[]) {
    const names = await displayNames(ctx.pool, rows.flatMap(row => [row.createdBy, row.updatedBy]).filter((id): id is string => !!id));
    return rows.map(row => ({
        id: row.id, title: row.title, kind: row.kind, dmVisible: row.dmVisible, generation: row.generation,
        createdAt: row.createdAt, createdBy: row.createdBy ? names.get(row.createdBy) ?? '' : '',
        updatedAt: row.updatedAt, updatedBy: row.updatedBy ? names.get(row.updatedBy) ?? '' : '',
    }));
}

/** Nachricht an jede Verbindung, die das Dokument benutzen darf (Spielersicht des DMs zählt als DM). */
function sendToUsers(campaignId: string, access: DocumentAccess, message: LiveDocMessage): void {
    sendToEach(campaignId, connection =>
        (canUseDocument(access, { username: connection.username, isDm: connection.isDm || connection.observer }) ? message : null));
}

/** Signal `documents`: verborgene erreichen den DM nicht. `before` = Freigabe vor einer Änderung (dann müssen beide Seiten es wissen). */
const listSignal = (res: Response, id: string, dmVisible: boolean, before = dmVisible) => {
    res.locals.docSignal = { topic: 'documents', id, ...(!dmVisible && !before ? { playersOnly: true } : {}) } satisfies LiveSignalInput;
};
const docLive = (_req: Request, res: Response) => (res.locals.docSignal as LiveSignalInput | undefined) ?? null;

const decode = (value: string) => new Uint8Array(Buffer.from(value, 'base64'));
const encode = (value: Uint8Array) => Buffer.from(value).toString('base64');

r.get('/documents', {
    summary: 'Gemeinsame Dokumente',
    description: 'Spieler: alle gemeinsamen Dokumente. DM (auch in der Spielersicht): nur die für ihn freigegebenen. Ohne private Notizen.',
    response: { schema: schemas.CampaignDocument.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const [rows]: any = await ctx.pool.execute(
        `${SELECT} WHERE d.campaignId = ? AND d.kind = 'shared' ${viewerOf(ctx).isDm ? 'AND d.dmVisible = 1' : ''} ORDER BY d.title`, [ctx.campaignId]);
    res.json(await toResponse(ctx, (rows as any[]).map(toRow)));
});

r.get('/documents/private', {
    summary: 'Eigene private Notiz',
    description: 'Nur Spieler (DM 404). Wird beim ersten Abruf angelegt. Niemand sonst sieht sie.',
    response: { schema: schemas.CampaignDocument },
}, async (req, res) => {
    const ctx = ctxOf(req);
    if (viewerOf(ctx).isDm) throw notFound('The DM has no private note here.');
    const now = Date.now();
    await ctx.pool.execute(
        `INSERT IGNORE INTO Documents (id, campaignId, kind, ownerId, title, dmVisible, generation, createdBy, createdAt, updatedBy, updatedAt)
         VALUES (?, ?, 'private', ?, '', 0, 0, ?, ?, ?, ?)`,
        [await generateId(), ctx.campaignId, ctx.user.id, ctx.user.id, now, ctx.user.id, now]);
    const [rows]: any = await ctx.pool.execute(`${SELECT} WHERE d.campaignId = ? AND d.kind = 'private' AND d.ownerId = ?`, [ctx.campaignId, ctx.user.id]);
    if (!rows[0]) throw new HttpError(500, 'Private note could not be created.');
    res.json((await toResponse(ctx, [toRow(rows[0])]))[0]);
});

r.post('/documents', {
    live: docLive,
    summary: 'Gemeinsames Dokument anlegen',
    description: `Nur Spieler (DM 403). Höchstens ${DOCUMENT_LIMITS.perCampaign} je Kampagne. \`dmVisible\` (Standard true) gibt es für den DM frei.`,
    body: documentCreateSchema,
    response: { status: 201, schema: schemas.CampaignDocument },
    errors: [403, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    if (!canCreateDocument(viewerOf(ctx))) throw forbidden('Only players create documents.');
    const input = req.body as CreateInput;
    const [[count]]: any = await ctx.pool.execute(`SELECT COUNT(*) AS n FROM Documents WHERE campaignId = ? AND kind = 'shared'`, [ctx.campaignId]);
    if (Number(count?.n ?? 0) >= DOCUMENT_LIMITS.perCampaign) throw new HttpError(409, 'Too many documents in this campaign.');
    const id = await generateId();
    const now = Date.now();
    await ctx.pool.execute(
        `INSERT INTO Documents (id, campaignId, kind, ownerId, title, dmVisible, generation, createdBy, createdAt, updatedBy, updatedAt)
         VALUES (?, ?, 'shared', NULL, ?, ?, 0, ?, ?, ?, ?)`,
        [id, ctx.campaignId, input.title, input.dmVisible ? 1 : 0, ctx.user.id, now, ctx.user.id, now]);
    logger.info('Document created', { campaignId: ctx.campaignId, documentId: id, username: ctx.username });
    listSignal(res, id, input.dmVisible);
    res.status(201).json((await toResponse(ctx, [await findDocument(ctx, id)]))[0]);
});

r.get('/documents/:docId', {
    summary: 'Dokument (ohne Inhalt)',
    response: { schema: schemas.CampaignDocument },
}, async (req, res) => {
    const ctx = ctxOf(req);
    res.json((await toResponse(ctx, [await findDocument(ctx, req.params.docId as string)]))[0]);
});

r.patch('/documents/:docId', {
    live: docLive,
    summary: 'Dokument umbenennen, für den DM freigeben oder verbergen',
    description: 'Nur Spieler, nur gemeinsame Dokumente (sonst 403).',
    body: documentPatchSchema,
    response: { schema: schemas.CampaignDocument },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const row = await findDocument(ctx, req.params.docId as string);
    if (!canManageDocument(row, viewerOf(ctx))) throw forbidden('Only players manage shared documents.');
    const input = req.body as PatchInput;
    const title = input.title ?? row.title;
    const dmVisible = input.dmVisible ?? row.dmVisible;
    await ctx.pool.execute('UPDATE Documents SET title = ?, dmVisible = ? WHERE id = ?', [title, dmVisible ? 1 : 0, row.id]);
    // Verteilen ab jetzt nach der neuen Freigabe (offenes Dokument im Speicher). Verliert der DM das Dokument,
    // verfällt seine Schreibmarke bei den anderen nach Ablauf von selbst.
    const opened = openDocument(row.id);
    if (opened) opened.access = { ...accessOf(row), dmVisible };
    listSignal(res, row.id, dmVisible, row.dmVisible);
    res.json((await toResponse(ctx, [await findDocument(ctx, row.id)]))[0]);
});

r.delete('/documents/:docId', {
    live: docLive,
    summary: 'Gemeinsames Dokument löschen (mit allen Versionen)',
    description: 'Nur Spieler, nur gemeinsame Dokumente (sonst 403).',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const row = await findDocument(ctx, req.params.docId as string);
    if (!canManageDocument(row, viewerOf(ctx))) throw forbidden('Only players manage shared documents.');
    forgetDocument(row.id);
    await ctx.pool.execute('DELETE FROM DocumentVersions WHERE documentId = ?', [row.id]);
    await ctx.pool.execute('DELETE FROM Documents WHERE id = ?', [row.id]);
    logger.info('Document deleted', { campaignId: ctx.campaignId, documentId: row.id, username: ctx.username });
    listSignal(res, row.id, row.dmVisible);
    res.status(204).end();
});

r.post('/documents/:docId/sync', {
    live: null, // Inhalte gehen als flüchtige Nachricht an die Berechtigten
    summary: 'Änderungen senden und/oder Stand abgleichen',
    description: 'Mit `update`: wird übernommen und an alle verteilt, die das Dokument benutzen dürfen. Mit `stateVector`: Antwort enthält, was fehlt. '
        + 'Passt `generation` nicht (alter Stand zurückgeholt), wird `update` verworfen und die neue `generation` gemeldet – der Browser lädt neu.',
    body: documentSyncSchema,
    response: { schema: schemas.DocumentSyncResponse },
    errors: [413],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const docId = req.params.docId as string;
    // Schnellweg beim Tippen: offenes Dokument aus dem Speicher (Rechte dort aktuell gehalten)
    const opened = openDocument(docId);
    const entry = opened && opened.campaignId === ctx.campaignId && canUseDocument(opened.access, viewerOf(ctx))
        ? (opened.lastUsed = Date.now(), opened)
        : await useDocument(ctx.pool, await findDocument(ctx, docId));
    if (!canUseDocument(entry.access, viewerOf(ctx))) throw notFound('Document not found.');
    const input = req.body as SyncInput;
    if (input.generation !== entry.generation) {
        res.json({ generation: entry.generation, update: null, stateVector: encode(documentStateVector(entry)) });
        return;
    }
    if (input.update) {
        const update = decode(input.update);
        if (applyDocumentUpdate(entry, update, ctx.user.id)) {
            sendToUsers(ctx.campaignId, entry.access, {
                kind: 'doc-update', docId, generation: entry.generation, update: input.update, client: input.client ?? 0, by: ctx.username,
            });
        }
    }
    const diff = input.stateVector ? documentDiff(entry, decode(input.stateVector)) : null;
    res.json({ generation: entry.generation, update: diff ? encode(diff) : null, stateVector: encode(documentStateVector(entry)) });
});

r.post('/documents/:docId/awareness', {
    live: null, // flüchtig
    summary: 'Schreibmarke melden',
    description: 'Wird an alle verteilt, die das Dokument benutzen dürfen (nicht gespeichert). `state: null` = Dokument verlassen.',
    body: documentAwarenessSchema,
    response: { status: 204 },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const docId = req.params.docId as string;
    // Schnellweg (kommt beim Tippen mehrmals je Sekunde): Rechte des offenen Dokuments aus dem Speicher
    const opened = openDocument(docId);
    const access = opened && opened.campaignId === ctx.campaignId ? opened.access : accessOf(await findDocument(ctx, docId));
    if (!canUseDocument(access, viewerOf(ctx))) throw notFound('Document not found.');
    const input = req.body as AwarenessInput;
    if (input.state && JSON.stringify(input.state).length > DOCUMENT_LIMITS.awarenessChars) throw new HttpError(413, 'Awareness state too large.');
    sendToUsers(ctx.campaignId, access, {
        kind: 'doc-awareness', docId, generation: input.generation, client: input.client, state: input.state, by: ctx.username,
    });
    res.status(204).end();
});

r.get('/documents/:docId/versions', {
    summary: 'Versionen (die letzten 3 Tage mit Versionen)',
    response: { schema: schemas.DocumentVersion.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const row = await findDocument(ctx, req.params.docId as string);
    const [rows]: any = await ctx.pool.execute(
        'SELECT id, createdAt, authors, beforeRestore FROM DocumentVersions WHERE documentId = ? ORDER BY createdAt DESC', [row.id]);
    const authorIds = (rows as any[]).map(v => parseAuthors(v.authors));
    const names = await displayNames(ctx.pool, authorIds.flat());
    res.json((rows as any[]).map((v, i) => ({
        id: v.id, createdAt: Number(v.createdAt), authors: authorIds[i].map(id => names.get(id) ?? '').filter(Boolean), beforeRestore: !!v.beforeRestore,
    })));
});

const parseAuthors = (raw: unknown): string[] => {
    try {
        const list = JSON.parse(String(raw ?? '[]'));
        return Array.isArray(list) ? list.filter((id): id is string => typeof id === 'string') : [];
    } catch { return []; }
};

async function loadVersion(ctx: CampaignContext, docId: string, versionId: string) {
    const [rows]: any = await ctx.pool.execute(
        'SELECT id, createdAt, state, authors, beforeRestore FROM DocumentVersions WHERE id = ? AND documentId = ?', [versionId, docId]);
    if (!rows[0]) throw notFound('Version not found.');
    return rows[0];
}

r.get('/documents/:docId/versions/:versionId', {
    summary: 'Eine Version mit Inhalt (Yjs-Stand, Base64)',
    response: { schema: schemas.DocumentVersionState },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const row = await findDocument(ctx, req.params.docId as string);
    const version = await loadVersion(ctx, row.id, req.params.versionId as string);
    const authors = parseAuthors(version.authors);
    const names = await displayNames(ctx.pool, authors);
    res.json({
        id: version.id, createdAt: Number(version.createdAt), authors: authors.map(id => names.get(id) ?? '').filter(Boolean),
        beforeRestore: !!version.beforeRestore, state: Buffer.from(version.state).toString('base64'),
    });
});

r.post('/documents/:docId/versions/:versionId/restore', {
    live: docLive,
    summary: 'Alten Stand zurückholen',
    description: 'Jeder, der das Dokument benutzen darf. Der jetzige Stand wird vorher als Version gesichert. Alle Browser laden neu (`doc-reload`).',
    response: { schema: schemas.CampaignDocument },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const row = await findDocument(ctx, req.params.docId as string);
    const version = await loadVersion(ctx, row.id, req.params.versionId as string);
    const entry = await useDocument(ctx.pool, row);
    const generation = await restoreDocument(entry, new Uint8Array(Buffer.from(version.state)), ctx.user.id);
    sendToUsers(ctx.campaignId, entry.access, { kind: 'doc-reload', docId: row.id, generation, by: ctx.username });
    if (row.kind === 'shared') listSignal(res, row.id, row.dmVisible);
    res.json((await toResponse(ctx, [await findDocument(ctx, row.id)]))[0]);
});

r.post('/refs/resolve', {
    live: null, // liest nur
    summary: 'Verweise für den Betrachter auflösen',
    description: 'Für Verweise in Dokumenten. Spieler per Username. Ohne Recht: `access: false` (rot hinterlegt).',
    body: refsResolveSchema,
    response: { schema: schemas.ResolvedRef.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { refs } = req.body as z.output<typeof refsResolveSchema>;
    const resolved = await resolveRefs(
        { pool: ctx.pool, baseUrl: baseUrlOf(req), grimoireId: ctx.grimoireId, campaignId: ctx.campaignId, username: ctx.username, isDm: ctx.isDm },
        refs, 'username');
    res.json([...resolved.values()]);
});

export default r.router;
