import type { Request } from 'express';
import {
    DEFAULT_FOG_STYLE, MAX_MAPS_PER_CAMPAIGN, MAX_MARKERS_PER_MAP, MAX_STROKES_PER_MAP, PLAYER_MARKER, ICON_STAMP, campaignDmUsername, canPlaceStamp, isCampaignDm, logRef, normalizeMapSettings, refKey,
    type FogStyle, type MapSettings, type RefTarget, type RefType,
} from '@tavern/shared';
import {
    mapCreateSchema, mapFogSchema, mapMarkerDragSchema, mapMarkerSchema, mapMarkerUpdateSchema, mapSettingsSchema, mapStrokeEraseSchema, mapStrokeSchema, mapUpdateSchema, type z,
} from '@tavern/shared/schemas';
import { generateId, parseJson } from '../../util';
import { placeholders } from '../../db';
import { customLogger, loadPeople, userRef } from '../../logService';
import { badRequest, forbidden, notFound } from '../../httpError';
import { assertCampaignDm, ctxOf, type CampaignContext } from '../../campaignAccess';
import { baseUrlOf, cleanupReplacedImage, imageKeyOf, imageKeyPrefix, imageUrlFactory, processImageField, removeImage } from '../../services/images';
import { applyFogStroke, changeFog, coveredAt, ensureFog, fillFog, foggedImageKey, loadFog, type FogState } from '../../services/mapFog';
import { resolveRefs } from '../../services/refs';
import { documentedRouter } from '../../http/documentedRouter';
import { sendTransient } from '../../services/liveBus';
import { schemas } from '../../docs/openapi';

/**
 * Karten einer Kampagne (Regeln: `@tavern/shared` → `maps.ts`).
 * - Karten anlegen, ändern, verbergen, löschen, hervorheben und Spieler-Stempel festlegen: nur der DM.
 * - Markierungen: DM immer; Spieler mit erlaubtem Stempel, ändern nur eigene, nie „nur DM“-Sichtbarkeit.
 * - Spielerfiguren (`player`): nur der DM, mit Verweis auf einen Spieler der Kampagne (sonst 400).
 * - Verborgene Karten und „nur DM“-Markierungen gibt es für Spieler nicht (404 bzw. nicht in der Liste).
 * - Kriegsnebel (`services/mapFog.ts`): Spieler bekommen das Bild mit eingerechnetem Nebel. Darunter liegende Markierungen und
 *   Zeichnungen des DM fehlen für sie (Markierungen und Zeichnungen von Spielern bleiben sichtbar), ebenso ganz verdeckte Spielerfiguren, und stehen nicht im Protokoll.
 * - Questbretter: eine Karte kann mehrere Bretter haben, ein Brett mehrere Karten (`MapQuestBoards`, setzt der DM).
 * - Protokoll: Änderungen an Karten und Markierungen, aber nichts von verborgenen Karten oder „nur DM“-Markierungen
 *   (das Protokoll sehen alle Mitglieder).
 * - Zeichnungen: jedes Mitglied malt und entfernt beliebige Striche (Wunsch des Users), „Alles löschen“ nur der DM.
 *   Einzelne Striche landen nicht im Protokoll (zu viele), nur „Alles löschen“.
 * - Präsenz (wer auf welcher Karte ist) läuft über die Live-Verbindung (`routes/campaign/live.ts`).
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Maps'] });

const nowSeconds = () => Math.floor(Date.now() / 1000);

async function loadSettings(ctx: CampaignContext): Promise<MapSettings> {
    const [rows]: any = await ctx.pool.execute('SELECT mapSettings FROM Campaigns WHERE id = ?', [ctx.campaignId]);
    return normalizeMapSettings(parseJson(rows[0]?.mapSettings, {}));
}

async function saveSettings(ctx: CampaignContext, settings: MapSettings) {
    await ctx.pool.execute('UPDATE Campaigns SET mapSettings = ? WHERE id = ?', [JSON.stringify(settings), ctx.campaignId]);
}

interface MapRow { id: string; name: string; imageKey: string | null; hidden: number; sortOrder: number; fog: number; fogVersion: number | null; stampSize: number | null }

/** Karte dieser Kampagne; verborgene nur für den DM (sonst 404). */
async function getMap(ctx: CampaignContext, mapId: string): Promise<MapRow> {
    const [rows]: any = await ctx.pool.execute(
        `SELECT m.id, m.name, m.imageKey, m.hidden, m.sortOrder, m.stampSize, m.fog, f.version AS fogVersion
         FROM Maps m LEFT JOIN MapFog f ON f.mapId = m.id WHERE m.id = ? AND m.campaignId = ?`, [mapId, ctx.campaignId]);
    const map = rows[0] as MapRow | undefined;
    if (!map || (map.hidden && !ctx.isDm)) throw notFound('Map not found.');
    return map;
}

/** Halbe Breite einer Spielerfigur ohne eigene Stempelgröße (feste Größe am Bildschirm, daher geschätzt). */
const DEFAULT_TOKEN_RADIUS = 0.025;

/**
 * Was sehen Spieler trotz Nebel? Eigene Markierungen und die von Mitspielern immer (`playerMade`, sie stehen über dem Nebel),
 * die des DM nur auf aufgedeckten Stellen, Spielerfiguren nur, solange ein Teil der Figur im Aufgedeckten steht (den Rest verdeckt der Nebel).
 */
async function fogRules(ctx: CampaignContext, map: Pick<MapRow, 'id' | 'imageKey' | 'fog' | 'fogVersion' | 'stampSize'>) {
    const covered = await coveredAt(ctx.pool, map);
    const [rows]: any = await ctx.pool.execute('SELECT id FROM Users WHERE username = ? AND campaignId = ?', [campaignDmUsername(ctx.campaign), ctx.campaignId]);
    const dmId = rows[0]?.id;
    const radius = map.stampSize ? Number(map.stampSize) / 2 : DEFAULT_TOKEN_RADIUS;
    const playerMade = (marker: { type: string; creatorId?: string | null }) =>
        marker.type !== PLAYER_MARKER && !!dmId && !!marker.creatorId && marker.creatorId !== dmId;
    const sees = (marker: { type: string; x: number; y: number; creatorId?: string | null }) =>
        !map.fog || playerMade(marker) || !covered(Number(marker.x), Number(marker.y), marker.type === PLAYER_MARKER ? radius : 0);
    return { sees, playerMade };
}

/** Darf eine Markierung ins Protokoll (das alle sehen)? Nicht auf verborgenen Karten und nicht unter Nebel. */
const isLoggable = async (ctx: CampaignContext, map: MapRow, marker: { type: string; x: number; y: number; creatorId: string | null }) =>
    !map.hidden && (await fogRules(ctx, map)).sees(marker);

async function listMaps(req: Request, ctx: CampaignContext) {
    const [rows]: any = await ctx.pool.execute(
        `SELECT m.id, m.name, m.imageKey, m.hidden, m.sortOrder, m.stampSize, m.fog, m.fogStyle, f.version AS fogVersion,
                (SELECT COUNT(*) FROM MapMarkers k WHERE k.mapId = m.id AND (k.visibility = 'all' OR ?)) AS markerCount
         FROM Maps m LEFT JOIN MapFog f ON f.mapId = m.id WHERE m.campaignId = ? ORDER BY m.sortOrder, m.createdAt`,
        [ctx.isDm ? 1 : 0, ctx.campaignId],
    );
    const visible = (rows as any[]).filter(row => ctx.isDm || !row.hidden);
    const boards = new Map<string, string[]>();
    const quests = new Map<string, Set<string>>();
    if (visible.length > 0) {
        const ids = visible.map(row => row.id);
        const [linkRows]: any = await ctx.pool.execute(
            `SELECT mapId, questBoardId FROM MapQuestBoards WHERE mapId IN (${placeholders(ids)})`, ids);
        for (const row of linkRows as any[]) boards.set(row.mapId, [...(boards.get(row.mapId) ?? []), String(row.questBoardId)]);
        const [questRows]: any = await ctx.pool.execute(
            `SELECT DISTINCT mapId, refId FROM MapMarkers WHERE campaignId = ? AND refType = 'quest' AND (visibility = 'all' OR ?)`,
            [ctx.campaignId, ctx.isDm ? 1 : 0]);
        for (const row of questRows as any[]) {
            if (!quests.has(row.mapId)) quests.set(row.mapId, new Set());
            quests.get(row.mapId)!.add(String(row.refId));
        }
    }
    // Spieler: Karten mit Nebel zeigen nur Aufgedecktes (Bild, Anzahl, markierte Aufträge)
    const foggedKeys = new Map<string, string | null>();
    const fogged = ctx.isDm ? [] : visible.filter(row => row.fog);
    if (fogged.length > 0) {
        const ids = fogged.map(row => row.id);
        const [markerRows]: any = await ctx.pool.execute(
            `SELECT mapId, type, x, y, refType, refId, creatorId FROM MapMarkers WHERE visibility = 'all' AND mapId IN (${placeholders(ids)})`, ids);
        for (const row of fogged) {
            const { sees } = await fogRules(ctx, row);
            const seen = (markerRows as any[]).filter(marker => marker.mapId === row.id && sees(marker));
            row.markerCount = seen.length;
            quests.set(row.id, new Set(seen.filter(marker => marker.refType === 'quest').map(marker => String(marker.refId))));
            foggedKeys.set(row.id, await foggedImageKey(ctx.pool, row, imageKeyPrefix.map(ctx.grimoireId, row.id)));
        }
    }
    const toUrl = imageUrlFactory(baseUrlOf(req));
    return visible.map(row => ({
        id: row.id, name: row.name, image: toUrl(foggedKeys.has(row.id) ? foggedKeys.get(row.id) : row.imageKey), fog: !!row.fog, fogVersion: Number(row.fogVersion ?? 0), fogStyle: { ...DEFAULT_FOG_STYLE, ...parseJson(row.fogStyle, {}) } as FogStyle, hidden: !!row.hidden, sortOrder: Number(row.sortOrder), stampSize: row.stampSize == null ? null : Number(row.stampSize), markerCount: Number(row.markerCount),
        questBoardIds: boards.get(row.id) ?? [], questIds: [...(quests.get(row.id) ?? [])],
    }));
}

/** Verknüpfte Questbretter ersetzen; nur Bretter dieser Kampagne (sonst 400). Liefert die Namen hinzugefügter/entfernter Bretter. */
async function setQuestBoards(ctx: CampaignContext, mapId: string, boardIds: string[]) {
    const ids = [...new Set(boardIds)];
    const [oldRows]: any = await ctx.pool.execute('SELECT questBoardId FROM MapQuestBoards WHERE mapId = ?', [mapId]);
    const before = new Set((oldRows as any[]).map(row => String(row.questBoardId)));
    const touched = [...new Set([...ids, ...before])];
    const names = new Map<string, string>();
    if (touched.length > 0) {
        const [rows]: any = await ctx.pool.execute(
            `SELECT id, cityName FROM QuestBoards WHERE campaignId = ? AND id IN (${placeholders(touched)})`, [ctx.campaignId, ...touched]);
        for (const row of rows as any[]) names.set(String(row.id), String(row.cityName));
        if (ids.some(id => !names.has(id))) throw badRequest('Unknown questboard.');
    }
    await ctx.pool.execute('DELETE FROM MapQuestBoards WHERE mapId = ?', [mapId]);
    for (const boardId of ids) await ctx.pool.execute('INSERT INTO MapQuestBoards (mapId, questBoardId) VALUES (?, ?)', [mapId, boardId]);
    const nameOf = (id: string) => names.get(id) ?? id;
    return {
        added: ids.filter(id => !before.has(id)).map(nameOf),
        removed: [...before].filter(id => !ids.includes(id) && names.has(id)).map(nameOf),
    };
}

// ----------------------------------------------------------------------------- Protokoll

/** Live-Signal mit Karte als Unterbereich. */
const mapScope = (topic: 'mapMarkers' | 'mapStrokes') => (req: Request) => ({ topic, scope: (req.params as { mapId: string }).mapId });

const mapLog = (ctx: CampaignContext, level: 'info' | 'warn', message: string) =>
    customLogger({ level, message, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });

const quoted = (names: string[]) => names.map(name => `"${name}"`).join(', ');

/** Markierung im Protokoll: Text (sonst Stempel) und Stempel. */
const markerName = (marker: { label?: string | null; type: string }) => `"${marker.label || marker.type}" (${marker.type})`;

/** Verweis einer Markierung als Protokoll-Platzhalter (Rechte prüft der Abruf je Betrachter); Questbretter als Name. */
async function refLogText(ctx: CampaignContext, refType: string | null | undefined, refId: string | null | undefined): Promise<string | null> {
    if (!refType || !refId) return null;
    if (refType === 'questboard') {
        const [rows]: any = await ctx.pool.execute('SELECT cityName FROM QuestBoards WHERE id = ? AND campaignId = ?', [refId, ctx.campaignId]);
        return rows[0] ? `questboard "${rows[0].cityName}"` : null;
    }
    if (refType === 'user') {
        // Karten verweisen per Username, das Protokoll per Users.id
        const [rows]: any = await ctx.pool.execute('SELECT id FROM Users WHERE username = ? AND campaignId = ?', [refId, ctx.campaignId]);
        return rows[0] ? userRef(String(rows[0].id)) : null;
    }
    return logRef(refType as RefType, refId);
}

async function mapsResponse(req: Request, ctx: CampaignContext) {
    const [maps, settings] = await Promise.all([listMaps(req, ctx), loadSettings(ctx)]);
    const highlighted = maps.some(m => m.id === settings.highlightedMapId) ? settings.highlightedMapId : null;
    return { maps, highlightedMapId: highlighted, playerStamps: settings.playerStamps };
}

// ----------------------------------------------------------------------------- Markierungen lesen

async function loadMarkers(req: Request, ctx: CampaignContext, map: MapRow, markerId?: string) {
    const mapId = map.id;
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, mapId, type, x, y, label, color, icon, refType, refId, visibility, creatorId, updatedAt
         FROM MapMarkers WHERE mapId = ? AND campaignId = ? ${markerId ? 'AND id = ?' : ''} ${ctx.isDm ? '' : "AND visibility = 'all'"}
         ORDER BY updatedAt`,
        markerId ? [mapId, ctx.campaignId, markerId] : [mapId, ctx.campaignId],
    );
    const rules = map.fog ? await fogRules(ctx, map) : null;
    const list = (rows as any[]).filter(row => ctx.isDm || !rules || rules.sees(row));
    const baseUrl = baseUrlOf(req);
    const people = await loadPeople(ctx.pool, list.map(row => row.creatorId).filter(Boolean), baseUrl);

    // Verweise: Kampagnen-Inhalte wie im Protokoll (Rechte je Betrachter), Questbretter separat
    const targets: RefTarget[] = list.filter(row => row.refType && row.refType !== 'questboard').map(row => ({ type: row.refType as RefType, id: row.refId }));
    const resolved = await resolveRefs({ pool: ctx.pool, grimoireId: ctx.grimoireId, campaignId: ctx.campaignId, username: ctx.username, baseUrl }, targets, 'username');
    const boardIds = [...new Set(list.filter(row => row.refType === 'questboard').map(row => String(row.refId)))];
    const boards = new Map<string, string>();
    if (boardIds.length > 0) {
        const [boardRows]: any = await ctx.pool.execute(
            `SELECT id, cityName FROM QuestBoards WHERE campaignId = ? AND id IN (${placeholders(boardIds)})`, [ctx.campaignId, ...boardIds]);
        for (const row of boardRows as any[]) boards.set(String(row.id), String(row.cityName));
    }
    const refOf = (row: any) => {
        if (!row.refType || !row.refId) return null;
        if (row.refType === 'questboard') {
            const name = boards.get(String(row.refId));
            return { type: 'questboard' as const, id: String(row.refId), name: name ?? '', exists: name !== undefined, access: name !== undefined };
        }
        return resolved.get(refKey({ type: row.refType, id: row.refId })) ?? null;
    };

    return list.map(row => ({
        id: row.id,
        mapId: row.mapId,
        type: row.type,
        x: Number(row.x),
        y: Number(row.y),
        label: row.label ?? null,
        color: row.color ?? null,
        icon: row.type === ICON_STAMP ? row.icon ?? null : null,
        visibility: row.visibility,
        creatorName: people.get(row.creatorId)?.name ?? '',
        mine: row.creatorId === ctx.user.id,
        editable: ctx.isDm || row.creatorId === ctx.user.id,
        underFog: !!rules && !rules.playerMade(row),
        ref: refOf(row),
        updatedAt: Number(row.updatedAt),
    }));
}

async function findMarker(ctx: CampaignContext, mapId: string, markerId: string) {
    const [rows]: any = await ctx.pool.execute(
        'SELECT id, type, x, y, label, color, icon, refType, refId, visibility, creatorId FROM MapMarkers WHERE id = ? AND mapId = ? AND campaignId = ?', [markerId, mapId, ctx.campaignId]);
    const marker = rows[0] as {
        id: string; type: string; x: number; y: number; label: string | null; color: string | null; icon: string | null;
        refType: string | null; refId: string | null; visibility: string; creatorId: string | null;
    } | undefined;
    // „Nur DM“-Markierungen gibt es für Spieler nicht
    if (!marker || (marker.visibility === 'dm' && !ctx.isDm)) throw notFound('Marker not found.');
    return marker;
}

/** Spielerfigur: Verweis auf einen Spieler dieser Kampagne ist Pflicht. */
async function assertPlayerMarker(ctx: CampaignContext, type: string, refType: string | null | undefined, refId: string | null | undefined) {
    if (type !== PLAYER_MARKER) return;
    const [rows]: any = refType === 'user' && refId
        ? await ctx.pool.execute('SELECT id FROM Users WHERE username = ? AND campaignId = ?', [refId, ctx.campaignId])
        : [[]];
    if (!rows[0]) throw badRequest('A player marker needs a player of this campaign.');
}

/** Eigenes Symbol: ohne Schlüssel kein Stempel dieser Art. */
function assertIconMarker(type: string, icon: string | null | undefined) {
    if (type === ICON_STAMP && !icon) throw badRequest('A custom symbol marker needs an icon.');
}

function assertMayEditMarker(ctx: CampaignContext, marker: { creatorId: string | null }) {
    if (!ctx.isDm && marker.creatorId !== ctx.user.id) throw forbidden('Only the DM or the creator can change this marker.');
}

/**
 * Änderung einer Markierung protokollieren – nur, was Spieler vorher oder nachher sehen.
 * „nur DM“ → alle = aufgedeckt, alle → „nur DM“ = verborgen, sonst die geänderten Angaben (Text, Stempel, Farbe, Verweis). Verschieben wird nicht protokolliert.
 */
async function logMarkerChange(
    ctx: CampaignContext,
    map: MapRow,
    before: { type: string; x: number; y: number; creatorId: string | null; label: string | null; color: string | null; icon: string | null; refType: string | null; refId: string | null; visibility: string },
    input: z.output<typeof mapMarkerUpdateSchema>,
) {
    if (!(await isLoggable(ctx, map, { ...before, x: input.x ?? before.x, y: input.y ?? before.y }))) return;
    const after = {
        type: input.type ?? before.type,
        label: input.label !== undefined ? input.label || null : before.label,
        visibility: input.visibility !== undefined && ctx.isDm ? input.visibility : before.visibility,
    };
    const by = userRef(ctx.user.id);
    const where = `on map "${map.name}"`;
    if (before.visibility !== 'all' && after.visibility !== 'all') return;
    if (before.visibility !== 'all') {
        const ref = await refLogText(ctx, input.ref !== undefined ? input.ref?.type : before.refType, input.ref !== undefined ? input.ref?.id : before.refId);
        await mapLog(ctx, 'info', `Marker ${markerName(after)} ${where} revealed to players by ${by}${ref ? `, linked to ${ref}` : ''}`);
        return;
    }
    if (after.visibility !== 'all') {
        await mapLog(ctx, 'info', `Marker ${markerName(before)} ${where} hidden from players by ${by}`);
        return;
    }
    const changes: string[] = [];
    if ((after.label ?? '') !== (before.label ?? '')) changes.push(`text "${before.label ?? ''}" → "${after.label ?? ''}"`);
    if (after.type !== before.type) changes.push(`stamp ${before.type} → ${after.type}`);
    if (input.color !== undefined && (input.color || null) !== before.color) changes.push(`color ${input.color || 'default'}`);
    if (after.type === ICON_STAMP && input.icon !== undefined && (input.icon || null) !== before.icon) changes.push(`symbol ${input.icon}`);
    if (input.ref !== undefined && (input.ref?.type ?? null) + ':' + (input.ref?.id ?? null) !== before.refType + ':' + before.refId) {
        const ref = await refLogText(ctx, input.ref?.type, input.ref?.id);
        changes.push(ref ? `linked to ${ref}` : 'link removed');
    }
    if (changes.length === 0) return;
    await mapLog(ctx, 'info', `Marker ${markerName(after)} ${where} changed by ${by}: ${changes.join(', ')}`);
}

// ----------------------------------------------------------------------------- Karten

r.get('/maps', {
    summary: 'Karten der Kampagne',
    description: 'Mit hervorgehobener Karte und den Stempeln, die Spieler setzen dürfen. Verborgene Karten nur für den DM.',
    response: { schema: schemas.MapsResponse },
}, async (req, res) => {
    res.json(await mapsResponse(req, ctxOf(req)));
});

r.patch('/maps/settings', {
    live: 'maps',
    summary: 'Karten-Einstellungen ändern',
    description: 'Nur der DM. `highlightedMapId`: Karte für alle hervorheben (null = keine; verborgene Karten → 400). `playerStamps`: Stempel, die Spieler setzen dürfen (leer = keine).',
    body: mapSettingsSchema,
    response: { schema: schemas.MapsResponse },
    errors: [400, 403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const input = req.body as z.output<typeof mapSettingsSchema>;
    const settings = await loadSettings(ctx);
    if (input.highlightedMapId !== undefined && input.highlightedMapId !== settings.highlightedMapId) {
        if (input.highlightedMapId) {
            const map = await getMap(ctx, input.highlightedMapId);
            if (map.hidden) throw badRequest('Hidden maps cannot be highlighted.');
            await mapLog(ctx, 'info', `Map "${map.name}" highlighted for everyone by ${userRef(ctx.user.id)}`);
        } else if (settings.highlightedMapId) {
            const [rows]: any = await ctx.pool.execute('SELECT name, hidden FROM Maps WHERE id = ? AND campaignId = ?', [settings.highlightedMapId, ctx.campaignId]);
            if (rows[0] && !rows[0].hidden) await mapLog(ctx, 'info', `Map "${rows[0].name}" is no longer highlighted (${userRef(ctx.user.id)})`);
        }
        settings.highlightedMapId = input.highlightedMapId;
    }
    if (input.playerStamps) {
        const stamps = [...new Set(input.playerStamps)];
        if (stamps.join() !== settings.playerStamps.join()) {
            await mapLog(ctx, 'info', `Stamps for players set to ${stamps.length ? stamps.join(', ') : 'none'} by ${userRef(ctx.user.id)}`);
        }
        settings.playerStamps = stamps;
    }
    await saveSettings(ctx, settings);
    res.json(await mapsResponse(req, ctx));
});

r.post('/maps', {
    live: 'maps',
    summary: 'Karte anlegen',
    description: 'Nur der DM. Bild als Data-URI (Pflicht), gespeichert als WebP bis 4096 px. Optional verknüpfte Questbretter (`questBoardIds`) und Stempelgröße (`stampSize`, Anteil der Kartenbreite; null oder weggelassen = feste Größe am Bildschirm). `fog`: mit Kriegsnebel anlegen, alles verdeckt.',
    body: mapCreateSchema,
    response: { status: 201, schema: schemas.MapInfo },
    errors: [400, 403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const input = req.body as z.output<typeof mapCreateSchema>;
    const [countRows]: any = await ctx.pool.execute('SELECT COUNT(*) AS n, COALESCE(MAX(sortOrder), -1) AS maxOrder FROM Maps WHERE campaignId = ?', [ctx.campaignId]);
    if (Number(countRows[0]?.n ?? 0) >= MAX_MAPS_PER_CAMPAIGN) throw badRequest(`A campaign can have at most ${MAX_MAPS_PER_CAMPAIGN} maps.`);
    const id = await generateId();
    const image = await processImageField(input.image, imageKeyPrefix.map(ctx.grimoireId, id), 'map');
    if (image.action !== 'set' || !image.key) throw badRequest('Upload an image.');
    await ctx.pool.execute(
        'INSERT INTO Maps (id, campaignId, name, imageKey, hidden, sortOrder, createdAt, stampSize) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [id, ctx.campaignId, input.name, image.key, input.hidden ? 1 : 0, Number(countRows[0]?.maxOrder ?? -1) + 1, Date.now(), input.stampSize ?? null],
    );
    if (input.fog) {
        // Erst die Maske, dann einschalten
        await ensureFog(ctx.pool, id, image.key);
        await ctx.pool.execute('UPDATE Maps SET fog = 1 WHERE id = ?', [id]);
    }
    const links = input.questBoardIds?.length ? await setQuestBoards(ctx, id, input.questBoardIds) : null;
    if (input.hidden) res.locals.liveDmOnly = true;
    if (!input.hidden) await mapLog(ctx, 'info', `Map "${input.name}" added by ${userRef(ctx.user.id)}`);
    if (!input.hidden && links?.added.length) await mapLog(ctx, 'info', `Map "${input.name}" linked to questboard ${quoted(links.added)} by ${userRef(ctx.user.id)}`);
    res.status(201).json((await listMaps(req, ctx)).find(m => m.id === id));
});

r.patch('/maps/:mapId', {
    live: 'maps',
    summary: 'Karte ändern',
    description: 'Nur der DM. Name, Bild (Data-URI ersetzt), verborgen, Reihenfolge, verknüpfte Questbretter (`questBoardIds` ersetzt alle), Stempelgröße (`stampSize`, null = feste Größe), Kriegsnebel an/aus (`fog`, beim ersten Mal alles verdeckt), Aussehen des Nebels für Spieler (`fogStyle`). Verbergen hebt eine Hervorhebung auf.',
    body: mapUpdateSchema,
    response: { schema: schemas.MapInfo },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { mapId } = req.params as { mapId: string };
    const map = await getMap(ctx, mapId);
    const input = req.body as z.output<typeof mapUpdateSchema>;
    const sets: string[] = [];
    const params: any[] = [];
    if (input.name !== undefined) { sets.push('name = ?'); params.push(input.name); }
    if (input.hidden !== undefined) { sets.push('hidden = ?'); params.push(input.hidden ? 1 : 0); }
    if (input.sortOrder !== undefined) { sets.push('sortOrder = ?'); params.push(input.sortOrder); }
    if (input.stampSize !== undefined) { sets.push('stampSize = ?'); params.push(input.stampSize); }
    if (input.fogStyle !== undefined) { sets.push('fogStyle = ?'); params.push(JSON.stringify(input.fogStyle)); }
    if (input.fog !== undefined) {
        if (input.fog) await ensureFog(ctx.pool, mapId, map.imageKey);
        sets.push('fog = ?');
        params.push(input.fog ? 1 : 0);
    }
    const links = input.questBoardIds ? await setQuestBoards(ctx, mapId, input.questBoardIds) : null;
    const image = input.image ? await processImageField(input.image, imageKeyPrefix.map(ctx.grimoireId, mapId), 'map') : { action: 'keep' as const };
    if (image.action === 'set' && image.key) { sets.push('imageKey = ?'); params.push(image.key); }
    if (sets.length > 0) await ctx.pool.execute(`UPDATE Maps SET ${sets.join(', ')} WHERE id = ? AND campaignId = ?`, [...params, mapId, ctx.campaignId]);
    if (image.action === 'set' && image.key) await cleanupReplacedImage(map.imageKey, image);
    if (input.hidden) {
        const settings = await loadSettings(ctx);
        if (settings.highlightedMapId === mapId) await saveSettings(ctx, { ...settings, highlightedMapId: null });
    }

    // Protokoll: nur was Spieler sehen (verborgene Karten nicht; Verbergen/Aufdecken selbst schon)
    const name = input.name ?? map.name;
    const by = userRef(ctx.user.id);
    const wasHidden = !!map.hidden;
    const isHidden = input.hidden ?? wasHidden;
    res.locals.liveDmOnly = wasHidden && isHidden;
    if (wasHidden && !isHidden) await mapLog(ctx, 'info', `Map "${name}" revealed to players by ${by}`);
    if (!isHidden) {
        if (!wasHidden && input.name !== undefined && input.name !== map.name) await mapLog(ctx, 'info', `Map "${map.name}" renamed to "${input.name}" by ${by}`);
        if (!wasHidden && image.action === 'set' && image.key) await mapLog(ctx, 'info', `Map "${name}": image replaced by ${by}`);
        if (links?.added.length) await mapLog(ctx, 'info', `Map "${name}" linked to questboard ${quoted(links.added)} by ${by}`);
        if (links?.removed.length) await mapLog(ctx, 'info', `Map "${name}" unlinked from questboard ${quoted(links.removed)} by ${by}`);
    }
    if (!wasHidden && isHidden) await mapLog(ctx, 'info', `Map "${map.name}" hidden from players by ${by}`);
    res.json((await listMaps(req, ctx)).find(m => m.id === mapId));
});

r.delete('/maps/:mapId', {
    live: 'maps',
    summary: 'Karte löschen',
    description: 'Nur der DM. Löscht auch alle Markierungen und Zeichnungen der Karte.',
    response: { status: 204 },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { mapId } = req.params as { mapId: string };
    const map = await getMap(ctx, mapId);
    const imageKey = await imageKeyOf(ctx.pool, 'Maps', mapId);
    const [fogRows]: any = await ctx.pool.execute('SELECT renderedKey FROM MapFog WHERE mapId = ?', [mapId]);
    await ctx.pool.execute('DELETE FROM MapFog WHERE mapId = ?', [mapId]);
    await ctx.pool.execute('DELETE FROM MapMarkers WHERE mapId = ?', [mapId]);
    await ctx.pool.execute('DELETE FROM MapStrokes WHERE mapId = ?', [mapId]);
    await ctx.pool.execute('DELETE FROM MapQuestBoards WHERE mapId = ?', [mapId]);
    await ctx.pool.execute('DELETE FROM Maps WHERE id = ? AND campaignId = ?', [mapId, ctx.campaignId]);
    await removeImage(imageKey);
    await removeImage(fogRows[0]?.renderedKey);
    const settings = await loadSettings(ctx);
    if (settings.highlightedMapId === mapId) await saveSettings(ctx, { ...settings, highlightedMapId: null });
    res.locals.liveDmOnly = !!map.hidden;
    if (!map.hidden) await mapLog(ctx, 'warn', `Map "${map.name}" deleted by ${userRef(ctx.user.id)}`);
    res.status(204).end();
});

// ----------------------------------------------------------------------------- Markierungen

r.get('/maps/:mapId/markers', {
    summary: 'Markierungen einer Karte',
    description: 'Mit aufgelöstem Verweis (Rechte je Betrachter) und `editable`. „Nur DM“-Markierungen nur für den DM.',
    response: { schema: schemas.MapMarker.array() },
    errors: [404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId } = req.params as { mapId: string };
    res.json(await loadMarkers(req, ctx, await getMap(ctx, mapId)));
});

r.post('/maps/:mapId/markers', {
    live: mapScope('mapMarkers'),
    summary: 'Markierung setzen',
    description: 'DM: alle Stempel und Spielerfiguren (`type: player` mit `ref: { type: user, id: <username> }`, sonst 400). Eigenes Symbol: `type: icon` mit `icon` (Schlüssel aus dem Katalog des Frontends, sonst 400). Spieler: nur erlaubte Stempel (`playerStamps`, sonst 403), Sichtbarkeit immer „alle“.',
    body: mapMarkerSchema,
    response: { status: 201, schema: schemas.MapMarker },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId } = req.params as { mapId: string };
    const map = await getMap(ctx, mapId);
    const input = req.body as z.output<typeof mapMarkerSchema>;
    if (!canPlaceStamp(await loadSettings(ctx), input.type, ctx.isDm)) throw forbidden('You may not place this stamp.');
    await assertPlayerMarker(ctx, input.type, input.ref?.type, input.ref?.id);
    assertIconMarker(input.type, input.icon);
    const [countRows]: any = await ctx.pool.execute('SELECT COUNT(*) AS n FROM MapMarkers WHERE mapId = ?', [mapId]);
    if (Number(countRows[0]?.n ?? 0) >= MAX_MARKERS_PER_MAP) throw badRequest(`A map can have at most ${MAX_MARKERS_PER_MAP} markers.`);
    const id = await generateId();
    await ctx.pool.execute(
        `INSERT INTO MapMarkers (id, mapId, campaignId, type, x, y, label, color, icon, refType, refId, visibility, creatorId, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, mapId, ctx.campaignId, input.type, input.x, input.y, input.label || null, input.color || null, input.type === ICON_STAMP ? input.icon ?? null : null,
            input.ref?.type ?? null, input.ref?.id ?? null, ctx.isDm ? input.visibility ?? 'all' : 'all', ctx.user.id, Date.now()],
    );
    res.locals.liveDmOnly = !!map.hidden || (ctx.isDm && (input.visibility ?? 'all') !== 'all');
    if ((!ctx.isDm || (input.visibility ?? 'all') === 'all') && await isLoggable(ctx, map, { ...input, creatorId: ctx.user.id })) {
        const ref = await refLogText(ctx, input.ref?.type, input.ref?.id);
        await mapLog(ctx, 'info', `Marker ${markerName(input)} placed on map "${map.name}" by ${userRef(ctx.user.id)}${ref ? `, linked to ${ref}` : ''}`);
    }
    res.status(201).json((await loadMarkers(req, ctx, map, id))[0]);
});

r.patch('/maps/:mapId/markers/:markerId', {
    live: mapScope('mapMarkers'),
    summary: 'Markierung ändern oder verschieben',
    description: 'DM oder Ersteller. Nur gesendete Felder ändern sich (`ref: null` entfernt den Verweis). Spieler: nur erlaubte Stempel, keine „nur DM“-Sichtbarkeit.',
    body: mapMarkerUpdateSchema,
    response: { schema: schemas.MapMarker },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId, markerId } = req.params as { mapId: string; markerId: string };
    const map = await getMap(ctx, mapId);
    const marker = await findMarker(ctx, mapId, markerId);
    assertMayEditMarker(ctx, marker);
    const input = req.body as z.output<typeof mapMarkerUpdateSchema>;
    if (input.type && input.type !== marker.type && !canPlaceStamp(await loadSettings(ctx), input.type, ctx.isDm)) throw forbidden('You may not place this stamp.');
    if (input.type !== undefined || input.ref !== undefined) {
        const ref = input.ref !== undefined ? input.ref : { type: marker.refType, id: marker.refId };
        await assertPlayerMarker(ctx, input.type ?? marker.type, ref?.type, ref?.id);
    }
    assertIconMarker(input.type ?? marker.type, input.icon !== undefined ? input.icon : marker.icon);
    const sets: string[] = [];
    const params: any[] = [];
    const set = (column: string, value: unknown) => { sets.push(`${column} = ?`); params.push(value); };
    if (input.type !== undefined) set('type', input.type);
    if (input.x !== undefined) set('x', input.x);
    if (input.y !== undefined) set('y', input.y);
    if (input.label !== undefined) set('label', input.label || null);
    if (input.color !== undefined) set('color', input.color || null);
    if (input.icon !== undefined) set('icon', input.icon || null);
    if (input.ref !== undefined) { set('refType', input.ref?.type ?? null); set('refId', input.ref?.id ?? null); }
    if (input.visibility !== undefined && ctx.isDm) set('visibility', input.visibility);
    set('updatedAt', Date.now());
    await ctx.pool.execute(`UPDATE MapMarkers SET ${sets.join(', ')} WHERE id = ? AND mapId = ?`, [...params, markerId, mapId]);
    res.locals.liveDmOnly = !!map.hidden || (marker.visibility !== 'all' && (ctx.isDm ? input.visibility ?? marker.visibility : marker.visibility) !== 'all');
    await logMarkerChange(ctx, map, marker, input);
    res.json((await loadMarkers(req, ctx, map, markerId))[0]);
});

r.post('/maps/:mapId/markers/:markerId/drag', {
    live: null,
    summary: 'Zwischenstand beim Ziehen einer Markierung',
    description: [
        'Wird nicht gespeichert, nur über die Live-Verbindung an die anderen weitergereicht (`event: transient`, `kind: marker-drag`).',
        'Wer die Markierung ändern darf (DM oder Ersteller). Spieler bekommen nichts von verborgenen Karten, „nur DM“-Markierungen und',
        'Markierungen des DM auf Karten mit Nebel. Zu schnelle Nachrichten werden verworfen. Das Loslassen speichert wie bisher per PATCH.',
    ].join(' '),
    body: mapMarkerDragSchema,
    response: { status: 204 },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId, markerId } = req.params as { mapId: string; markerId: string };
    const input = req.body as z.output<typeof mapMarkerDragSchema>;
    const map = await getMap(ctx, mapId);
    const marker = await findMarker(ctx, mapId, markerId);
    assertMayEditMarker(ctx, marker);
    // Nebel: Markierungen des DM (auch Spielerfiguren) könnten verdeckte Stellen verraten → nur an den DM
    const dmMade = ctx.isDm && marker.creatorId === ctx.user.id;
    const dmOnly = !!map.hidden || marker.visibility !== 'all' || (!!map.fog && dmMade);
    sendTransient(ctx.campaignId, input.connectionId, {
        kind: 'marker-drag', mapId, markerId, x: input.x, y: input.y, ...(input.end ? { end: true } : {}), by: ctx.username,
    }, { dmOnly });
    res.status(204).end();
});

r.delete('/maps/:mapId/markers/:markerId', {
    live: mapScope('mapMarkers'),
    summary: 'Markierung löschen',
    description: 'DM oder Ersteller.',
    response: { status: 204 },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId, markerId } = req.params as { mapId: string; markerId: string };
    const map = await getMap(ctx, mapId);
    const marker = await findMarker(ctx, mapId, markerId);
    assertMayEditMarker(ctx, marker);
    await ctx.pool.execute('DELETE FROM MapMarkers WHERE id = ? AND mapId = ?', [markerId, mapId]);
    res.locals.liveDmOnly = !!map.hidden || marker.visibility !== 'all';
    if (marker.visibility === 'all' && await isLoggable(ctx, map, marker)) await mapLog(ctx, 'warn', `Marker ${markerName(marker)} removed from map "${map.name}" by ${userRef(ctx.user.id)}`);
    res.status(204).end();
});

// ----------------------------------------------------------------------------- Zeichnungen

/** Punkte aus der DB: gerade Anzahl Zahlen; kaputte Einträge werden leer geliefert. */
function parsePoints(raw: unknown): number[] {
    const value = parseJson<unknown>(raw, []);
    if (!Array.isArray(value)) return [];
    const numbers = value.map(Number).filter(n => Number.isFinite(n));
    return numbers.length % 2 === 0 ? numbers : numbers.slice(0, -1);
}

// ----------------------------------------------------------------------------- Kriegsnebel

const fogResponse = (fog: FogState) => ({ version: fog.version, image: `data:image/png;base64,${fog.mask.toString('base64')}` });

r.get('/maps/:mapId/fog', {
    summary: 'Form des Kriegsnebels einer Karte',
    description: 'PNG als Data-URI, Deckkraft = Nebel. Alle Mitglieder: Spieler zeichnen damit den animierten Nebel über das Kartenbild, in dem der Nebel schon eingerechnet ist.',
    response: { schema: schemas.MapFog },
    errors: [404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const map = await getMap(ctx, (req.params as { mapId: string }).mapId);
    const fog = await loadFog(ctx.pool, map.id);
    if (!fog) throw notFound('This map has no fog.');
    res.json(fogResponse(fog));
});

r.post('/maps/:mapId/fog', {
    live: req => [{ topic: 'mapFog', scope: (req.params as { mapId: string }).mapId }, { topic: 'maps' }],
    summary: 'Kriegsnebel malen oder entfernen (nur DM)',
    description: '`mode: cover|reveal` mit Pinselstrich (`width` als Anteil der Kartenbreite, `points` wie bei Zeichnungen) oder `all: true` für die ganze Karte. Nicht im Protokoll.',
    body: mapFogSchema,
    response: { schema: schemas.MapFog },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const map = await getMap(ctx, (req.params as { mapId: string }).mapId);
    res.locals.liveDmOnly = !!map.hidden;
    const input = req.body as z.output<typeof mapFogSchema>;
    const fog = await changeFog(ctx.pool, map.id, mask => (input.all
        ? fillFog(mask, input.mode)
        : applyFogStroke(mask, { mode: input.mode, width: input.width!, points: input.points! })));
    res.json(fogResponse(fog));
    // Bild der Spieler schon jetzt rechnen: sie holen es gleich nach dem Signal (der DM malt stückweise, während er zieht)
    if (!map.hidden) void foggedImageKey(ctx.pool, { ...map, fogVersion: fog.version }, imageKeyPrefix.map(ctx.grimoireId, map.id));
});

async function loadStrokes(req: Request, ctx: CampaignContext, map: MapRow, strokeId?: string) {
    const mapId = map.id;
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, mapId, color, width, points, creatorId, createdAt FROM MapStrokes
         WHERE mapId = ? AND campaignId = ? ${strokeId ? 'AND id = ?' : ''} ORDER BY createdAt, id`,
        strokeId ? [mapId, ctx.campaignId, strokeId] : [mapId, ctx.campaignId],
    );
    const list = rows as any[];
    const people = await loadPeople(ctx.pool, [...new Set(list.map(row => row.creatorId).filter(Boolean))], baseUrlOf(req));
    // Spieler: Striche des DM erst, wenn sie ganz auf aufgedeckten Stellen liegen
    const covered = ctx.isDm ? () => false : await coveredAt(ctx.pool, map);
    const isHiddenStroke = (row: any) => {
        const creator = people.get(row.creatorId);
        if (creator && !isCampaignDm(ctx.campaign, creator.username)) return false;
        const points = parsePoints(row.points);
        return points.some((x, i) => i % 2 === 0 && covered(x, points[i + 1]));
    };
    return list.filter(row => !isHiddenStroke(row)).map(row => ({
        id: row.id,
        mapId: row.mapId,
        color: row.color,
        width: row.width,
        points: parsePoints(row.points),
        creatorName: people.get(row.creatorId)?.name ?? '',
        mine: row.creatorId === ctx.user.id,
        createdAt: Number(row.createdAt),
    }));
}

r.get('/maps/:mapId/strokes', {
    summary: 'Zeichnungen einer Karte',
    description: 'Alle Freihand-Striche in Zeichenreihenfolge. Verborgene Karten nur für den DM.',
    response: { schema: schemas.MapStroke.array() },
    errors: [404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId } = req.params as { mapId: string };
    res.json(await loadStrokes(req, ctx, await getMap(ctx, mapId)));
});

r.post('/maps/:mapId/strokes', {
    live: mapScope('mapStrokes'),
    summary: 'Strich zeichnen',
    description: `Jedes Mitglied. Punkte relativ zur Karte (0–1), werden auf 4 Nachkommastellen gerundet. Höchstens ${MAX_STROKES_PER_MAP} Striche je Karte. Nicht im Protokoll.`,
    body: mapStrokeSchema,
    response: { status: 201, schema: schemas.MapStroke },
    errors: [400, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId } = req.params as { mapId: string };
    const map = await getMap(ctx, mapId);
    res.locals.liveDmOnly = !!map.hidden;
    const input = req.body as z.output<typeof mapStrokeSchema>;
    const [countRows]: any = await ctx.pool.execute('SELECT COUNT(*) AS n FROM MapStrokes WHERE mapId = ?', [mapId]);
    if (Number(countRows[0]?.n ?? 0) >= MAX_STROKES_PER_MAP) throw badRequest(`A map can have at most ${MAX_STROKES_PER_MAP} drawings. Erase some first.`);
    const id = await generateId();
    const points = input.points.map(n => Math.round(n * 10_000) / 10_000);
    await ctx.pool.execute(
        'INSERT INTO MapStrokes (id, mapId, campaignId, color, width, points, creatorId, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [id, mapId, ctx.campaignId, input.color.toLowerCase(), input.width, JSON.stringify(points), ctx.user.id, Date.now()],
    );
    res.status(201).json((await loadStrokes(req, ctx, map, id))[0]);
});

r.post('/maps/:mapId/strokes/erase', {
    live: mapScope('mapStrokes'),
    summary: 'Striche entfernen',
    description: 'Jedes Mitglied, auch fremde Striche (Radierer, Rückgängig). Unbekannte IDs werden ignoriert. Nicht im Protokoll.',
    body: mapStrokeEraseSchema,
    response: { status: 204 },
    errors: [404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId } = req.params as { mapId: string };
    res.locals.liveDmOnly = !!(await getMap(ctx, mapId)).hidden;
    const { ids } = req.body as z.output<typeof mapStrokeEraseSchema>;
    const unique = [...new Set(ids)];
    await ctx.pool.execute(
        `DELETE FROM MapStrokes WHERE mapId = ? AND campaignId = ? AND id IN (${placeholders(unique)})`, [mapId, ctx.campaignId, ...unique]);
    res.status(204).end();
});

r.delete('/maps/:mapId/strokes', {
    live: mapScope('mapStrokes'),
    summary: 'Alle Zeichnungen einer Karte löschen',
    description: 'Nur der DM. Landet im Protokoll (außer bei verborgenen Karten).',
    response: { status: 204 },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { mapId } = req.params as { mapId: string };
    const map = await getMap(ctx, mapId);
    res.locals.liveDmOnly = !!map.hidden;
    const [result]: any = await ctx.pool.execute('DELETE FROM MapStrokes WHERE mapId = ? AND campaignId = ?', [mapId, ctx.campaignId]);
    if (!map.hidden && Number(result?.affectedRows ?? 0) > 0) await mapLog(ctx, 'warn', `All drawings on map "${map.name}" cleared by ${userRef(ctx.user.id)}`);
    res.status(204).end();
});

export default r.router;
