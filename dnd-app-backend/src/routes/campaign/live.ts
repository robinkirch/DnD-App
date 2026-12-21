import { LIVE_HEARTBEAT_SECONDS, LIVE_TOPICS, isCampaignDm } from '@tavern/shared';
import { livePresenceSchema, type z } from '@tavern/shared/schemas';
import { ctxOf } from '../../campaignAccess';
import { schemas } from '../../docs/openapi';
import { documentedRouter } from '../../http/documentedRouter';
import { HttpError, notFound } from '../../httpError';
import { loadPeople } from '../../logService';
import { baseUrlOf } from '../../services/images';
import { LiveLimitError, openConnection, presenceOf, setPresence } from '../../services/liveBus';

/**
 * Live-Updates einer Kampagne als Server-Sent Events (Plan: docs/live-updates.md).
 * Der Browser liest den Stream per `fetch` mit Bearer-Token (EventSource kann keine Header senden).
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Live'] });

r.get('/live', {
    summary: 'Live-Signale der Kampagne (text/event-stream)',
    description: [
        'Bleibt offen. Ereignisse: `hello` (`boot`, `seq`, `connectionId`, `sessionId` = gleich für alle Verbundenen der Kampagne, `resumed`), `change` (Signal `{ seq, topic, id?, scope?, by?, at }`),',
        '`resync` (Signale verpasst → alles neu laden), `bye` (`reason`; nicht neu verbinden). Lebenszeichen `: ping` alle',
        `${LIVE_HEARTBEAT_SECONDS} s. Wiederaufnahme mit Header \`Last-Event-ID\`. Bereiche: ${LIVE_TOPICS.join(', ')}.`,
        'Signale enthalten keine Inhalte; danach den Bereich über die normale API laden.',
    ].join(' '),
    response: { description: 'text/event-stream' },
    errors: [429],
    live: null,
}, (req, res) => {
    const ctx = ctxOf(req);
    res.status(200).set({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        'X-Accel-Buffering': 'no',
    });
    let close: () => void;
    try {
        close = openConnection({
            campaignId: ctx.campaignId,
            grimoireId: ctx.grimoireId,
            username: ctx.username,
            isDm: ctx.isDm,
            observer: ctx.playerView,
            res,
            lastEventId: req.get('Last-Event-ID') ?? null,
            id: req.requestId,
        });
    } catch (error) {
        if (error instanceof LiveLimitError) throw new HttpError(429, error.message);
        throw error;
    }
    res.flushHeaders();
    req.socket.setNoDelay(true);
    req.on('close', () => close());
});

r.put('/live/presence', {
    live: null,
    summary: 'Eigenen Ort melden (Präsenz)',
    description: [
        'Bei jedem Wechsel von Reiter, Karte, Bogen oder Buch, ohne Takt. Gilt für die Live-Verbindung `connectionId` und endet mit ihr.',
        'Wird nur im Arbeitsspeicher gehalten, nie gespeichert oder protokolliert. 404 = Verbindung unbekannt (neu verbinden, dann erneut melden).',
    ].join(' '),
    body: livePresenceSchema,
    response: { status: 204 },
    errors: [404],
}, (req, res) => {
    const ctx = ctxOf(req);
    const { connectionId, where } = req.body as z.output<typeof livePresenceSchema>;
    if (!setPresence(ctx.campaignId, connectionId, ctx.username, where)) throw notFound('Live connection not found.');
    res.status(204).end();
});

r.get('/live/presence', {
    summary: 'Wer ist gerade online und wo?',
    description: [
        'Alle mit offener Live-Verbindung. Spieler sehen von anderen nur die offene Karte (`mapId`, nie eine verborgene oder gesperrte);',
        'der DM bekommt zusätzlich `where` (Reiter, Unterreiter, offener Bogen, Buch).',
    ].join(' '),
    response: { schema: schemas.LivePresence },
}, async (req, res) => {
    const ctx = ctxOf(req);
    const entries = presenceOf(ctx.campaignId);
    if (entries.length === 0) return void res.json([]);
    const [userRows]: any = await ctx.pool.execute(
        `SELECT id, username FROM Users WHERE campaignId = ? AND username IN (${entries.map(() => '?').join(',')})`,
        [ctx.campaignId, ...entries.map(e => e.username)],
    );
    const idOf = new Map<string, string>((userRows as any[]).map(row => [row.username, row.id]));
    const people = await loadPeople(ctx.pool, [...idOf.values()], baseUrlOf(req));
    const mapIds = [...new Set(entries.map(e => e.where.mapId).filter((id): id is string => !!id))];
    const hidden = new Set<string>();
    if (mapIds.length > 0) {
        const [mapRows]: any = await ctx.pool.execute(
            `SELECT id FROM Maps WHERE campaignId = ? AND (hidden = 1 OR locked = 1) AND id IN (${mapIds.map(() => '?').join(',')})`, [ctx.campaignId, ...mapIds]);
        for (const row of mapRows as any[]) hidden.add(row.id);
    }
    res.json(entries.flatMap(entry => {
        const id = idOf.get(entry.username);
        const person = id ? people.get(id) : undefined;
        if (!person) return [];
        const mapId = entry.where.mapId && (ctx.isDm || !hidden.has(entry.where.mapId)) ? entry.where.mapId : null;
        return [{
            username: entry.username, name: person.name, image: person.image,
            isDm: isCampaignDm(ctx.campaign, entry.username), mapId,
            ...(ctx.isDm ? { where: entry.where } : {}),
        }];
    }));
});

export default r.router;
