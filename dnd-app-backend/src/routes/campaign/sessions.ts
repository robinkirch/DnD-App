import { withCreators } from '../../logService';
import { findMarkdownRefs, refKey, type ResolvedRef } from '@tavern/shared';
import { resolveRefs } from '../../services/refs';
import { baseUrlOf } from '../../services/images';
import { sessionNoteSchema, sessionSchema, type z } from '@tavern/shared/schemas';
import { generateId } from '../../util';
import logger from '../../logger';
import { withTransaction, placeholders, type Queryable } from '../../db';
import { HttpError, notFound } from '../../httpError';
import { ctxOf, requireCampaignDm, type CampaignContext } from '../../campaignAccess';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';

/**
 * Sessions, Session-Logs und Session-Notizen.
 * Lesen: alle Mitglieder. Anlegen/Ändern/Löschen und Notizen: DM der Kampagne.
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Sessions'] });

type SessionInput = z.output<typeof sessionSchema>;

/** Datum als YYYY-MM-DD (DB-Spalte DATE). "YYYY-MM-DD…" wird unverändert übernommen (keine Zeitzonenverschiebung). */
const toDateOnly = (value: string | Date) => {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) return value.slice(0, 10);
    const date = value instanceof Date ? value : new Date(value);
    return Number.isNaN(date.getTime()) ? String(value).slice(0, 10) : date.toISOString().slice(0, 10);
};

/**
 * Ordnet noch nicht zugeordnete Logs der Kampagne den Sessions zu
 * (Zeitfenster: Session-Datum bis Ende des Folgetags).
 */
async function combineSessionAndLogs(db: Queryable, campaignId: string): Promise<void> {
    const [sessions]: any = await db.execute('SELECT id, date FROM Sessions WHERE campaignId = ?', [campaignId]);
    for (const session of sessions) {
        const start = new Date(session.date);
        const end = new Date(session.date);
        end.setDate(end.getDate() + 1);
        end.setHours(23, 59, 59, 999);
        await db.execute(
            'UPDATE Logs SET sessionId = ? WHERE sessionId IS NULL AND campaignId = ? AND time >= ? AND time <= ?',
            [session.id, campaignId, start, end],
        );
    }
}

/** Betrachter für die Auflösung von Verweisen. */
const viewerOf = (ctx: CampaignContext, req: Parameters<typeof baseUrlOf>[0]) =>
    ({ baseUrl: baseUrlOf(req), grimoireId: ctx.grimoireId, campaignId: ctx.campaignId, username: ctx.username });

/** Verweise in Session-Notizen (Markdown) für den Betrachter auflösen; Schlüssel `<typ>:<id>`. */
async function withNoteRefs<T extends { note?: string | null }>(ctx: CampaignContext, req: Parameters<typeof baseUrlOf>[0], notes: T[]) {
    const targets = notes.flatMap(note => findMarkdownRefs(note.note));
    const resolved = await resolveRefs({ ...viewerOf(ctx, req), pool: ctx.pool }, targets, 'username');
    return notes.map(note => ({
        ...note,
        refs: Object.fromEntries(findMarkdownRefs(note.note).map(t => [refKey(t), resolved.get(refKey(t))!]).filter(([, r]) => r)) as Record<string, ResolvedRef>,
    }));
}

async function assertSession(ctx: CampaignContext, sessionId: string) {
    const [rows]: any = await ctx.pool.execute('SELECT * FROM Sessions WHERE id = ? AND campaignId = ?', [sessionId, ctx.campaignId]);
    if (!rows[0]) throw notFound('Session not found.');
    return rows[0];
}

r.get('/sessions', {
    summary: 'Sessions inkl. Logs und Notiz',
    response: { schema: schemas.SessionWithDetails.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const [sessions]: any = await ctx.pool.execute('SELECT * FROM Sessions WHERE campaignId = ? ORDER BY date DESC, number DESC', [ctx.campaignId]);
    if (sessions.length === 0) return res.json([]);

    const ids = sessions.map((s: any) => s.id);
    const [rawLogs]: any = await ctx.pool.execute(`SELECT * FROM Logs WHERE sessionId IN (${placeholders(ids)}) ORDER BY time ASC`, ids);
    const logs = await withCreators(ctx.pool, rawLogs as any[], viewerOf(ctx, req));
    const [rawNotes]: any = await ctx.pool.execute(`SELECT * FROM SessionNotes WHERE sessionId IN (${placeholders(ids)})`, ids);
    const notes = await withNoteRefs(ctx, req, rawNotes as any[]);

    const logsBySession = new Map<string, any[]>();
    for (const log of logs) logsBySession.set(log.sessionId, [...(logsBySession.get(log.sessionId) ?? []), log]);
    const noteBySession = new Map<string, any>();
    for (const note of notes) if (!noteBySession.has(note.sessionId)) noteBySession.set(note.sessionId, note);

    res.json(sessions.map((session: any) => ({
        ...session,
        logs: logsBySession.get(session.id) ?? [],
        note: noteBySession.get(session.id) ?? { id: '', sessionId: session.id, note: '', refs: {} },
    })));
});

r.post('/sessions', {
    summary: 'Session anlegen',
    description: 'Nur der DM. Ordnet passende, noch freie Logs automatisch zu.',
    body: sessionSchema,
    response: { status: 201, schema: schemas.Session },
    errors: [403, 409],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const input = req.body as SessionInput;
    const id = input.id || await generateId();
    const [existing]: any = await ctx.pool.execute('SELECT 1 FROM Sessions WHERE id = ?', [id]);
    if (existing.length > 0) throw new HttpError(409, 'Session id already exists.');

    await withTransaction(ctx.pool, async connection => {
        await connection.execute('INSERT INTO Sessions (id, campaignId, number, name, date) VALUES (?, ?, ?, ?, ?)',
            [id, ctx.campaignId, input.number ?? null, input.name, toDateOnly(input.date)]);
        await combineSessionAndLogs(connection, ctx.campaignId);
    });

    logger.info('Session created', { campaignId: ctx.campaignId, sessionId: id, username: ctx.username });
    res.status(201).json(await assertSession(ctx, id));
});

r.put('/sessions/:sessionId', {
    summary: 'Session ändern',
    description: 'Nur der DM.',
    body: sessionSchema,
    response: { schema: schemas.Session },
    errors: [403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { sessionId } = req.params as { sessionId: string };
    await assertSession(ctx, sessionId);
    const input = req.body as SessionInput;
    await ctx.pool.execute('UPDATE Sessions SET name = ?, date = ?, number = ? WHERE id = ? AND campaignId = ?',
        [input.name, toDateOnly(input.date), input.number ?? null, sessionId, ctx.campaignId]);
    res.json(await assertSession(ctx, sessionId));
});

r.delete('/sessions/:sessionId', {
    summary: 'Session löschen',
    description: 'Nur der DM. Die Logs werden wieder freigegeben (nicht gelöscht).',
    response: { status: 204 },
    errors: [403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { sessionId } = req.params as { sessionId: string };
    await assertSession(ctx, sessionId);
    await withTransaction(ctx.pool, async connection => {
        await connection.execute('UPDATE Logs SET sessionId = NULL WHERE sessionId = ?', [sessionId]);
        await connection.execute('DELETE FROM Sessions WHERE id = ? AND campaignId = ?', [sessionId, ctx.campaignId]); // Notizen per Kaskade
    });
    logger.info('Session deleted', { campaignId: ctx.campaignId, sessionId, username: ctx.username });
    res.status(204).end();
});

r.put('/sessions/:sessionId/note', {
    summary: 'Session-Notiz speichern (Markdown)',
    description: 'Nur der DM. Legt die Notiz an oder ersetzt sie.',
    body: sessionNoteSchema,
    response: { schema: schemas.SessionNote },
    errors: [403],
    middleware: [requireCampaignDm],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { sessionId } = req.params as { sessionId: string };
    await assertSession(ctx, sessionId);
    const note = (req.body as z.output<typeof sessionNoteSchema>).note ?? '';

    const saved = await withTransaction(ctx.pool, async connection => {
        const [rows]: any = await connection.execute('SELECT id FROM SessionNotes WHERE sessionId = ? LIMIT 1 FOR UPDATE', [sessionId]);
        const id: string = rows[0]?.id ?? await generateId();
        if (rows[0]) await connection.execute('UPDATE SessionNotes SET note = ? WHERE id = ?', [note, id]);
        else await connection.execute('INSERT INTO SessionNotes (id, sessionId, note) VALUES (?, ?, ?)', [id, sessionId, note]);
        return { id, sessionId, note };
    });
    const [withRefs] = await withNoteRefs(ctx, req, [saved]);
    res.json(withRefs);
});

r.get('/sessions/:sessionId/logs', {
    summary: 'Logs einer Session',
    response: { schema: schemas.SessionLog.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { sessionId } = req.params as { sessionId: string };
    const [rows]: any = await ctx.pool.execute('SELECT * FROM Logs WHERE sessionId = ? AND campaignId = ? ORDER BY time ASC', [sessionId, ctx.campaignId]);
    res.json(await withCreators(ctx.pool, rows, viewerOf(ctx, req)));
});

r.get('/logs/unassigned', {
    summary: 'Logs ohne Session',
    response: { schema: schemas.SessionLog.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const [rows]: any = await ctx.pool.execute(
        `SELECT l.* FROM Logs l JOIN Users u ON u.id = l.creatorId AND u.campaignId = l.campaignId
         WHERE l.sessionId IS NULL AND l.campaignId = ? ORDER BY l.time ASC`,
        [ctx.campaignId],
    );
    res.json(await withCreators(ctx.pool, rows, viewerOf(ctx, req)));
});

export default r.router;
