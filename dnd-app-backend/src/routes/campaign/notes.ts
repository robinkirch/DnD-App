import type { Request } from 'express';
import { noteSchema, type z } from '@tavern/shared/schemas';
import { generateId, getUsersByIds, parseJson } from '../../util';
import { customLogger, displayNames, entityRef, userRef } from '../../logService';
import { HttpError, notFound } from '../../httpError';
import { assertCanEditEntry, ctxOf, type CampaignContext } from '../../campaignAccess';
import { baseUrlOf, cleanupReplacedImage, imageKeyOf, imageKeyPrefix, imageUrlFactory, processImageField, removeImage } from '../../services/images';
import { withMarkdownRefs } from '../../services/refs';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';

/**
 * Notizen einer Kampagne. Lesen und Anlegen: alle Mitglieder.
 * Ändern und Löschen: Ersteller der Notiz oder DM der Kampagne.
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Notes'] });

type NoteInput = z.output<typeof noteSchema>;

async function loadNotes(req: Request, ctx: CampaignContext, noteId?: string) {
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, campaignId, title, content, location, tags, creatorId, imageKey
         FROM Notes WHERE campaignId = ? ${noteId ? 'AND id = ?' : ''}`,
        noteId ? [ctx.campaignId, noteId] : [ctx.campaignId],
    );
    const creators = await getUsersByIds(ctx.pool, rows.map((row: any) => row.creatorId));
    const names = await displayNames(ctx.pool, rows.map((row: any) => row.creatorId).filter(Boolean));
    const toUrl = imageUrlFactory(baseUrlOf(req));
    const entries = rows.map(({ imageKey, ...row }: any) => ({
        ...row,
        image: toUrl(imageKey),
        creatorUsername: creators.get(row.creatorId)?.name ?? '',
        creatorName: names.get(row.creatorId) ?? '',
        tags: parseJson(row.tags, []),
    }));
    return withMarkdownRefs({ pool: ctx.pool, baseUrl: baseUrlOf(req), grimoireId: ctx.grimoireId, campaignId: ctx.campaignId, username: ctx.username, isDm: ctx.isDm }, entries as any[], 'content');
}

async function findNote(ctx: CampaignContext, id: string): Promise<{ campaignId: string; creatorId: string } | undefined> {
    const [rows]: any = await ctx.pool.execute('SELECT campaignId, creatorId FROM Notes WHERE id = ?', [id]);
    return rows[0];
}

async function saveNote(ctx: CampaignContext, id: string, input: NoteInput, exists: boolean) {
    const oldKey = exists ? await imageKeyOf(ctx.pool, 'Notes', id) : null;
    const image = await processImageField(input.image, imageKeyPrefix.note(ctx.grimoireId, id), 'note');
    const values = [input.title, input.content || '', input.location || '', JSON.stringify(input.tags || [])];
    if (exists) {
        await ctx.pool.execute(
            `UPDATE Notes SET title = ?, content = ?, location = ?, tags = ?${image.action === 'set' ? ', imageKey = ?, image = NULL' : ''} WHERE id = ? AND campaignId = ?`,
            image.action === 'set' ? [...values, image.key, id, ctx.campaignId] : [...values, id, ctx.campaignId],
        );
    } else {
        await ctx.pool.execute(
            'INSERT INTO Notes (title, content, location, tags, imageKey, id, campaignId, creatorId) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
            [...values, image.action === 'set' ? image.key : null, id, ctx.campaignId, ctx.user.id],
        );
    }
    await cleanupReplacedImage(oldKey, image);
    await customLogger({ level: 'info', message: `Note ${entityRef('note', id, input.title)} ${exists ? 'updated' : 'added'} by ${userRef(ctx.user.id)}`, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });
}

r.get('/notes', {
    summary: 'Notizen der Kampagne',
    response: { schema: schemas.Note.array() },
}, async (req, res) => {
    res.json(await loadNotes(req, ctxOf(req)));
});

r.post('/notes', {
    live: 'notes',
    summary: 'Notiz anlegen',
    description: 'Alle Mitglieder. Optional mit Wunsch-`id` (409, falls vergeben).',
    body: noteSchema,
    response: { status: 201, schema: schemas.Note },
    errors: [409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const input = req.body as NoteInput;
    const id = input.id || await generateId();
    if (input.id && await findNote(ctx, id)) throw new HttpError(409, 'Note id already exists.');
    await saveNote(ctx, id, input, false);
    res.status(201).json((await loadNotes(req, ctx, id))[0]);
});

r.put('/notes/:noteId', {
    live: 'notes',
    summary: 'Notiz speichern (anlegen oder ersetzen)',
    description: 'Existiert die ID, dürfen nur Ersteller oder DM ändern.',
    body: noteSchema,
    response: { schema: schemas.Note },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { noteId } = req.params as { noteId: string };
    const existing = await findNote(ctx, noteId);
    if (existing) assertCanEditEntry(ctx, existing);
    await saveNote(ctx, noteId, req.body as NoteInput, !!existing);
    res.json((await loadNotes(req, ctx, noteId))[0]);
});

r.delete('/notes/:noteId', {
    live: 'notes',
    summary: 'Notiz löschen',
    description: 'Ersteller der Notiz oder DM.',
    response: { status: 204 },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { noteId } = req.params as { noteId: string };
    const existing = await findNote(ctx, noteId);
    if (!existing) throw notFound('Note not found.');
    assertCanEditEntry(ctx, existing);

    const [titleRows]: any = await ctx.pool.execute('SELECT title FROM Notes WHERE id = ?', [noteId]);
    const imageKey = await imageKeyOf(ctx.pool, 'Notes', noteId);
    await ctx.pool.execute('DELETE FROM Notes WHERE id = ? AND campaignId = ?', [noteId, ctx.campaignId]);
    await removeImage(imageKey);
    await customLogger({ level: 'warn', message: `Note ${entityRef('note', noteId, titleRows[0]?.title ?? noteId)} deleted by ${userRef(ctx.user.id)}`, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });
    res.status(204).end();
});

export default r.router;
