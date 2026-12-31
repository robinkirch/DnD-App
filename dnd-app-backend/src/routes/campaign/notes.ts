import type { Request } from 'express';
import { noteSchema, type z } from '@tavern/shared/schemas';
import { generateId, getUsersByIds, parseJson } from '../../util';
import { customLogger, displayNames, entityRef, userRef } from '../../logService';
import { HttpError, forbidden, notFound } from '../../httpError';
import { assertCanEditEntry, ctxOf, type CampaignContext } from '../../campaignAccess';
import { baseUrlOf, cleanupReplacedImage, imageKeyOf, imageKeyPrefix, imageUrlFactory, processImageField, removeImage } from '../../services/images';
import { withMarkdownRefs } from '../../services/refs';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';

/**
 * Notizen einer Kampagne. Lesen und Anlegen: alle Mitglieder.
 * Ändern und Löschen: Ersteller der Notiz oder DM der Kampagne.
 * Verbergen (`hidden`) nur der DM: Spieler bekommen verborgene Notizen nie (auch nicht über Verweise oder Karten),
 * ins Protokoll kommt nur das Aufdecken, Live-Signale zu Verborgenem gehen nur an den DM.
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Notes'] });

type NoteInput = z.output<typeof noteSchema>;

async function loadNotes(req: Request, ctx: CampaignContext, noteId?: string) {
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, campaignId, title, content, location, tags, creatorId, imageKey, hidden
         FROM Notes WHERE campaignId = ? ${ctx.isDm ? '' : 'AND hidden = 0'} ${noteId ? 'AND id = ?' : ''}`,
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
        hidden: !!row.hidden,
    }));
    return withMarkdownRefs({ pool: ctx.pool, baseUrl: baseUrlOf(req), grimoireId: ctx.grimoireId, campaignId: ctx.campaignId, username: ctx.username, isDm: ctx.isDm }, entries as any[], 'content');
}

/** Spieler finden verborgene Notizen nicht (wie gelöscht). */
async function findNote(ctx: CampaignContext, id: string): Promise<{ campaignId: string; creatorId: string; hidden: boolean } | undefined> {
    const [rows]: any = await ctx.pool.execute('SELECT campaignId, creatorId, hidden FROM Notes WHERE id = ?', [id]);
    const row = rows[0];
    if (!row || (row.hidden && !ctx.isDm)) return undefined;
    return { ...row, hidden: !!row.hidden };
}

const noteIdTaken = async (ctx: CampaignContext, id: string) => {
    const [rows]: any = await ctx.pool.execute('SELECT id FROM Notes WHERE id = ?', [id]);
    return !!rows[0];
};

/** `existing` = Notiz vor dem Speichern (undefined = neu). Gibt zurück, ob sie danach verborgen ist. */
async function saveNote(ctx: CampaignContext, id: string, input: NoteInput, existing: { hidden: boolean } | undefined): Promise<boolean> {
    const exists = !!existing;
    const wasHidden = existing?.hidden ?? false;
    if (input.hidden != null && input.hidden !== wasHidden && !ctx.isDm) throw forbidden('Only the DM can hide notes.');
    const hidden = input.hidden ?? wasHidden;
    const oldKey = exists ? await imageKeyOf(ctx.pool, 'Notes', id) : null;
    const image = await processImageField(input.image, imageKeyPrefix.note(ctx.grimoireId, id), 'note');
    const values = [input.title, input.content || '', input.location || '', JSON.stringify(input.tags || []), hidden ? 1 : 0];
    if (exists) {
        await ctx.pool.execute(
            `UPDATE Notes SET title = ?, content = ?, location = ?, tags = ?, hidden = ?${image.action === 'set' ? ', imageKey = ?, image = NULL' : ''} WHERE id = ? AND campaignId = ?`,
            image.action === 'set' ? [...values, image.key, id, ctx.campaignId] : [...values, id, ctx.campaignId],
        );
    } else {
        await ctx.pool.execute(
            'INSERT INTO Notes (title, content, location, tags, hidden, imageKey, id, campaignId, creatorId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [...values, image.action === 'set' ? image.key : null, id, ctx.campaignId, ctx.user.id],
        );
    }
    await cleanupReplacedImage(oldKey, image);
    // Verborgenes nie ins Protokoll; Aufdecken = für die Spieler neu
    if (!hidden) {
        const action = wasHidden ? 'revealed' : exists ? 'updated' : 'added';
        await customLogger({ level: 'info', message: `Note ${entityRef('note', id, input.title)} ${action} by ${userRef(ctx.user.id)}`, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });
    }
    return hidden;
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
    description: 'Alle Mitglieder. Optional mit Wunsch-`id` (409, falls vergeben). `hidden: true` nur der DM (sonst 403); verborgene Notizen sehen Spieler nicht.',
    body: noteSchema,
    response: { status: 201, schema: schemas.Note },
    errors: [409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const input = req.body as NoteInput;
    const id = input.id || await generateId();
    if (input.id && await noteIdTaken(ctx, id)) throw new HttpError(409, 'Note id already exists.');
    if (await saveNote(ctx, id, input, undefined)) res.locals.liveDmOnly = true;
    res.status(201).json((await loadNotes(req, ctx, id))[0]);
});

r.put('/notes/:noteId', {
    live: 'notes',
    summary: 'Notiz speichern (anlegen oder ersetzen)',
    description: 'Existiert die ID, dürfen nur Ersteller oder DM ändern. `hidden` ändert nur der DM (Spieler 403), fehlt es, bleibt der Wert. Verborgene Notizen sind für Spieler 404.',
    body: noteSchema,
    response: { schema: schemas.Note },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { noteId } = req.params as { noteId: string };
    const existing = await findNote(ctx, noteId);
    if (existing) assertCanEditEntry(ctx, existing);
    else if (await noteIdTaken(ctx, noteId)) throw notFound('Note not found.'); // verborgen = für Spieler wie gelöscht
    const hidden = await saveNote(ctx, noteId, req.body as NoteInput, existing);
    // Gerade verborgen: Spieler müssen sie aus der Liste nehmen → Signal an alle; sonst bleibt Verborgenes beim DM
    if (hidden && (!existing || existing.hidden)) res.locals.liveDmOnly = true;
    // Verbergen/Aufdecken ändert, welche Kartenmarkierungen Spieler sehen
    if (existing && existing.hidden !== hidden) res.locals.live = [{ topic: 'maps' }];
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
    if (existing.hidden) res.locals.liveDmOnly = true;
    else await customLogger({ level: 'warn', message: `Note ${entityRef('note', noteId, titleRows[0]?.title ?? noteId)} deleted by ${userRef(ctx.user.id)}`, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });
    res.status(204).end();
});

export default r.router;
