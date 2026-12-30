import { questBoardPatchSchema, questBoardSchema, questSchema, type z } from '@tavern/shared/schemas';
import { generateId } from '../../util';
import { withTransaction } from '../../db';
import { forbidden, HttpError, notFound } from '../../httpError';
import { customLogger, entityRef, loadPeople, userRef } from '../../logService';
import { baseUrlOf } from '../../services/images';
import type { Request } from 'express';
import { assertCampaignDm, ctxOf, type CampaignContext } from '../../campaignAccess';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';

/**
 * Questboards und Quests einer Kampagne.
 * Rechte: alle Mitglieder dürfen lesen und bearbeiten (bewusst offen, siehe Fehlerliste P1 31).
 * Verbergen (`hidden` an Brett und Auftrag) darf nur der DM. Spieler bekommen Verborgenes nie (404), auch nicht
 * die Aufträge eines verborgenen Bretts; Änderungen daran landen nicht im Protokoll, erst das Aufdecken.
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Questboards'] });

type QuestInput = z.output<typeof questSchema>;

async function assertBoard(ctx: CampaignContext, boardId: string): Promise<{ id: string; cityName: string; hidden: boolean }> {
    const [rows]: any = await ctx.pool.execute('SELECT id, cityName, hidden FROM QuestBoards WHERE id = ? AND campaignId = ?', [boardId, ctx.campaignId]);
    const board = rows[0];
    if (!board || (!ctx.isDm && board.hidden)) throw notFound('QuestBoard not found.');
    return { id: board.id, cityName: board.cityName, hidden: !!board.hidden };
}

async function loadQuest(ctx: CampaignContext, questId: string) {
    const [rows]: any = await ctx.pool.execute('SELECT * FROM Quests WHERE id = ?', [questId]);
    const quest = rows[0];
    if (!quest || (!ctx.isDm && quest.hidden)) return undefined;
    return quest;
}

/** Verbergen darf nur der DM. */
function assertMayHide(ctx: CampaignContext, hidden: boolean | undefined) {
    if (hidden && !ctx.isDm) throw forbidden('Only the DM can hide questboards and quests.');
}

const toBool = (row: any) => ({ ...row, hidden: !!row.hidden });

/** `acceptedBy` (Users.id) → Person (Charakter, sonst Username) für die Antwort. */
async function withAcceptedBy(req: Request, ctx: CampaignContext, quests: any[]) {
    const people = await loadPeople(ctx.pool, quests.map(q => q.acceptedBy).filter(Boolean), baseUrlOf(req));
    return quests.map(q => ({ ...toBool(q), acceptedBy: (q.acceptedBy && people.get(q.acceptedBy)) || null }));
}

/**
 * Wer hat angenommen? angenommen → bisheriger Annehmer bzw. aktueller User; erledigt → bleibt (sonst aktueller User);
 * offen/abgelehnt → niemand.
 */
function acceptedByFor(status: string, previous: string | null | undefined, userId: string): string | null {
    if (status === 'accepted' || status === 'done') return previous || userId;
    return null;
}

const questValues = (quest: QuestInput) => [
    quest.name, quest.description ?? '', quest.type || 'guild', quest.reward ?? '', quest.status || 'none',
];

r.get('/questboards', {
    summary: 'Questboards inkl. Quests',
    response: { schema: schemas.QuestBoard.array() },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const [boards]: any = await ctx.pool.execute(`SELECT * FROM QuestBoards WHERE campaignId = ?${ctx.isDm ? '' : ' AND hidden = 0'}`, [ctx.campaignId]);
    const [quests]: any = await ctx.pool.execute(
        `SELECT q.* FROM Quests q JOIN QuestBoards qb ON q.questBoardId = qb.id WHERE qb.campaignId = ?${ctx.isDm ? '' : ' AND qb.hidden = 0 AND q.hidden = 0'}`, [ctx.campaignId]);
    const byBoard = new Map<string, any[]>();
    for (const quest of quests) byBoard.set(quest.questBoardId, [...(byBoard.get(quest.questBoardId) ?? []), quest]);
    const resolved = await withAcceptedBy(req, ctx, quests);
    const byId = new Map(resolved.map(q => [q.id, q]));
    res.json(boards.map((board: any) => ({ ...toBool(board), quests: (byBoard.get(board.id) ?? []).map(q => byId.get(q.id)) })));
});

r.post('/questboards', {
    live: ['questboards', 'maps'],
    summary: 'Questboard anlegen',
    body: questBoardSchema,
    response: { status: 201, schema: schemas.QuestBoard },
    errors: [409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const board = req.body as z.output<typeof questBoardSchema>;
    assertMayHide(ctx, board.hidden);
    const hidden = !!board.hidden;
    const id = board.id || await generateId();
    const [existing]: any = await ctx.pool.execute('SELECT 1 FROM QuestBoards WHERE id = ?', [id]);
    if (existing.length > 0) throw new HttpError(409, 'QuestBoard id already exists.');

    await withTransaction(ctx.pool, async connection => {
        await connection.execute('INSERT INTO QuestBoards (id, campaignId, cityName, hidden) VALUES (?, ?, ?, ?)', [id, ctx.campaignId, board.cityName, hidden ? 1 : 0]);
        if (!hidden) await customLogger({ level: 'info', message: `Questboard ${board.cityName} added by ${userRef(ctx.user.id)}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
    });
    if (hidden) res.locals.liveDmOnly = true;
    res.status(201).json({ id, campaignId: ctx.campaignId, cityName: board.cityName, hidden, quests: [] });
});

r.patch('/questboards/:boardId', {
    live: ['questboards', 'maps'],
    summary: 'Questboard verbergen oder aufdecken (nur DM)',
    description: 'Aufdecken wird protokolliert, Verbergen nicht.',
    body: questBoardPatchSchema,
    response: { schema: schemas.QuestBoard },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { boardId } = req.params as { boardId: string };
    const board = await assertBoard(ctx, boardId);
    const { hidden } = req.body as z.output<typeof questBoardPatchSchema>;
    if (board.hidden !== hidden) {
        await withTransaction(ctx.pool, async connection => {
            await connection.execute('UPDATE QuestBoards SET hidden = ? WHERE id = ? AND campaignId = ?', [hidden ? 1 : 0, boardId, ctx.campaignId]);
            if (!hidden) await customLogger({ level: 'info', message: `Questboard ${board.cityName} revealed by ${userRef(ctx.user.id)}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
        });
    } else res.locals.liveDmOnly = true;
    const [quests]: any = await ctx.pool.execute('SELECT * FROM Quests WHERE questBoardId = ?', [boardId]);
    res.json({ id: board.id, campaignId: ctx.campaignId, cityName: board.cityName, hidden, quests: await withAcceptedBy(req, ctx, quests) });
});

r.delete('/questboards/:boardId', {
    live: ['questboards', 'maps'],
    summary: 'Questboard samt Quests löschen',
    response: { status: 204 },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { boardId } = req.params as { boardId: string };
    const board = await assertBoard(ctx, boardId);
    await withTransaction(ctx.pool, async connection => {
        await connection.execute('DELETE FROM QuestBoards WHERE id = ? AND campaignId = ?', [boardId, ctx.campaignId]); // Quests per Kaskade
        if (!board.hidden) await customLogger({ level: 'warn', message: `Questboard ${board.cityName} deleted by ${userRef(ctx.user.id)}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
    });
    if (board.hidden) res.locals.liveDmOnly = true;
    res.status(204).end();
});

r.post('/questboards/:boardId/quests', {
    live: ['questboards', 'maps'],
    summary: 'Quest anlegen',
    body: questSchema,
    response: { status: 201, schema: schemas.Quest },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { boardId } = req.params as { boardId: string };
    const board = await assertBoard(ctx, boardId);
    const quest = req.body as QuestInput;
    assertMayHide(ctx, quest.hidden);
    const hidden = !!quest.hidden;
    const id = await generateId();

    await withTransaction(ctx.pool, async connection => {
        await connection.execute(
            'INSERT INTO Quests (name, description, type, reward, status, acceptedBy, hidden, id, questBoardId) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [...questValues(quest), acceptedByFor(quest.status || 'none', null, ctx.user.id), hidden ? 1 : 0, id, boardId],
        );
        if (!hidden && !board.hidden) await customLogger({ level: 'info', message: `Quest ${entityRef('quest', id, quest.name)} added by ${userRef(ctx.user.id)}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
    });
    if (hidden || board.hidden) res.locals.liveDmOnly = true;
    res.status(201).json((await withAcceptedBy(req, ctx, [await loadQuest(ctx, id)]))[0]);
});

r.put('/questboards/:boardId/quests/:questId', {
    live: ['questboards', 'maps'],
    summary: 'Quest ändern',
    description: 'Setzt `acceptedBy` je nach Status: angenommen/erledigt → bisheriger Annehmer oder der aufrufende User, offen/abgelehnt → null. '
        + '`hidden` ändert nur der DM (fehlt = unverändert); Aufdecken wird als Aushang protokolliert, Änderungen an Verborgenem nicht.',
    body: questSchema,
    response: { schema: schemas.Quest },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { boardId, questId } = req.params as { boardId: string; questId: string };
    const board = await assertBoard(ctx, boardId);
    const existing = await loadQuest(ctx, questId);
    if (!existing || existing.questBoardId !== boardId) throw notFound('Quest not found on this board.');
    const quest = req.body as QuestInput;
    const wasHidden = !!existing.hidden;
    if (quest.hidden !== undefined && quest.hidden !== wasHidden) assertCampaignDm(ctx, 'Only the DM can hide questboards and quests.');
    const hidden = quest.hidden ?? wasHidden;

    await withTransaction(ctx.pool, async connection => {
        await connection.execute(
            'UPDATE Quests SET name = ?, description = ?, type = ?, reward = ?, status = ?, acceptedBy = ?, hidden = ? WHERE id = ? AND questBoardId = ?',
            [...questValues(quest), acceptedByFor(quest.status || 'none', existing.status === 'none' || existing.status === 'declined' ? null : existing.acceptedBy, ctx.user.id), hidden ? 1 : 0, questId, boardId],
        );
        if (hidden || board.hidden) return;
        // Aufdecken = neuer Aushang für die Spieler
        const message = wasHidden
            ? `Quest ${entityRef('quest', questId, quest.name)} posted at questboard ${board.cityName} by ${userRef(ctx.user.id)}`
            : `Quest ${entityRef('quest', questId, quest.name)} updated by ${userRef(ctx.user.id)}`;
        await customLogger({ level: 'info', message, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
    });
    if (board.hidden || (wasHidden && hidden)) res.locals.liveDmOnly = true;
    res.json((await withAcceptedBy(req, ctx, [await loadQuest(ctx, questId)]))[0]);
});

r.delete('/questboards/:boardId/quests/:questId', {
    live: ['questboards', 'maps'],
    summary: 'Quest löschen',
    response: { status: 204 },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { boardId, questId } = req.params as { boardId: string; questId: string };
    const board = await assertBoard(ctx, boardId);
    const existing = await loadQuest(ctx, questId);
    if (!existing || existing.questBoardId !== boardId) throw notFound('Quest not found on this board.');
    const quiet = board.hidden || !!existing.hidden;
    await withTransaction(ctx.pool, async connection => {
        const [nameRows]: any = await connection.execute('SELECT name FROM Quests WHERE id = ? AND questBoardId = ?', [questId, boardId]);
        await connection.execute('DELETE FROM Quests WHERE id = ? AND questBoardId = ?', [questId, boardId]);
        if (!quiet) await customLogger({ level: 'warn', message: `Quest ${entityRef('quest', questId, nameRows[0]?.name ?? questId)} removed by ${userRef(ctx.user.id)}`, user: ctx.user, pool: connection, campaignId: ctx.campaignId });
    });
    if (quiet) res.locals.liveDmOnly = true;
    res.status(204).end();
});

export default r.router;
