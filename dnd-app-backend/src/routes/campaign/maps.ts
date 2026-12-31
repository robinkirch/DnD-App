import type { Request } from 'express';
import {
    creatureIcon, creatureIconForPlayers, DEFAULT_FOG_STYLE, DOOR_REACH_FALLBACK, DOOR_REACH_M, FEET_PER_METER, MAX_MARKERS_PER_MAP, MAX_STROKES_PER_MAP, PLAYER_MARKER, MONSTER_MARKER, ICON_STAMP, isTokenMarker, campaignDmUsername, canPlaceStamp, canBePeeked, isCampaignDm, isMapClosed, logRef, normalizeMapSettings, normalizeMapVision, refKey, segmentDistance, doorSamples, peekReach, peekSpots, tokenScale, SIGHT_DRAG_INTERVAL_MS, SIGHT_DRAG_MAX_SPEED_FALLBACK, SIGHT_DRAG_MAX_SPEED_M,
    MAX_MAP_LIGHTS, type BodySize, type FogStyle, type MapLight, type MapScene, type MapSettings, type RefTarget, type RefType,
    strokeWidthOf,
} from '@tavern/shared';
import {
    mapCreateSchema, mapDoorUpdateSchema, mapFogSchema, mapLightInputSchema, mapPeekSchema, mapMarkerDragSchema, mapSelectSchema, mapMarkerSchema, mapMarkerUpdateSchema, mapSceneSchema, mapSettingsSchema, mapStrokeEraseSchema, mapStrokeSchema, mapStrokeUpdateSchema, mapUpdateSchema, type z,
} from '@tavern/shared/schemas';
import { generateId, parseJson } from '../../util';
import { placeholders, withTransaction } from '../../db';
import { customLogger, loadPeople, userRef } from '../../logService';
import { HttpError, badRequest, forbidden, notFound } from '../../httpError';
import { assertCampaignDm, ctxOf, type CampaignContext } from '../../campaignAccess';
import { loadCreature, loadCreatures } from '../../services/creatures';
import { baseUrlOf, cleanupReplacedImage, imageKeyOf, imageKeyPrefix, imageUrlFactory, processImageField, removeImage } from '../../services/images';
import {
    applyFogLayers, changeFog, dimImage, ensureFog, fillFogLayers, flushFog, fogAlpha, fogVersionOf, fogView, forgetFog, foggedImageKey, foggedPreviewKey, litImage, loadFog, playerFogImage, seenImage, shadeImages, webpUri, type FogAlpha, type FogState,
} from '../../services/mapFog';
import { adoptUpload, parseTiles, queueTiles, receiveUpload, tileInfo } from '../../services/mapTiles';
import { NOTHING_SEEN } from '../../services/sightRaster';
import { allSeen, clearDragPositions, dragPosition, mapSight, parseScene, preparedScene, sceneOf, setDragPosition, tokenDarkvision, tokenSenses, tokenSight, viewerSight } from '../../services/mapVision';
import { mapContent, refreshView, sightOutlines, strokeCovered, viewRules, visionActive } from '../../services/mapView';
import { resolveRefs } from '../../services/refs';
import { countCombatMove, removeMarkerFromCombat } from '../../services/combat';
import { documentedRouter } from '../../http/documentedRouter';
import { publish, sendToEach, sendTransient } from '../../services/liveBus';
import logger from '../../logger';
import type { LiveSignalInput } from '../../services/liveBus';
import { schemas } from '../../docs/openapi';

/**
 * Karten einer Kampagne (Regeln: `@tavern/shared` → `maps.ts`).
 * - Karten anlegen, ändern, verbergen, sperren, löschen, Spieler mitnehmen und Spieler-Stempel festlegen: nur der DM.
 * - Markierungen: DM immer; Spieler mit erlaubtem Stempel, ändern nur eigene, nie „nur DM“-Sichtbarkeit.
 * - Spielerfiguren (`player`): nur der DM, mit Verweis auf einen Spieler der Kampagne (sonst 400).
 * - Monsterfiguren (`monster`): nur der DM, mit Verweis auf einen Eintrag im Bestiarium der Kampagne (sonst 400).
 * - Verborgene Karten und „nur DM“-Markierungen gibt es für Spieler nicht (404 bzw. nicht in der Liste).
 * - Gesperrte Karten (`locked`) stehen bei Spielern nur mit Namen und Questbrettern in der Liste; alles andere wie bei verborgenen.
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

export interface MapRow { id: string; name: string; imageKey: string | null; hidden: number; locked: number; sortOrder: number; fog: number; fogVersion: number | null; stampSize: number | null; vision?: unknown; tiles?: unknown }

/** Karte dieser Kampagne; verborgene und gesperrte nur für den DM (sonst 404). */
export async function getMap(ctx: CampaignContext, mapId: string): Promise<MapRow> {
    const [rows]: any = await ctx.pool.execute(
        `SELECT m.id, m.name, m.imageKey, m.hidden, m.locked, m.sortOrder, m.stampSize, m.fog, m.vision, m.tiles, f.version AS fogVersion
         FROM Maps m LEFT JOIN MapFog f ON f.mapId = m.id WHERE m.id = ? AND m.campaignId = ?`, [mapId, ctx.campaignId]);
    const map = rows[0] as MapRow | undefined;
    if (!map || (isMapClosed(map) && !ctx.isDm)) throw notFound('Map not found.');
    if (map.fogVersion != null) map.fogVersion = fogVersionOf(map.id, map.fogVersion);
    return map;
}

/** Sicht eines Betrachters auf eine Karte (Regeln: `viewRules`). `viewer: 'group'` = gemeinsame Sicht (für das Protokoll, das alle sehen). */
export async function fogRules(ctx: CampaignContext, map: Pick<MapRow, 'id' | 'imageKey' | 'fog' | 'fogVersion' | 'stampSize' | 'vision'>, viewer: 'self' | 'group' = 'self') {
    const [alpha, [rows]]: [FogAlpha | null, any] = await Promise.all([
        map.fog ? fogAlpha(ctx.pool, map) : null,
        ctx.pool.execute('SELECT id FROM Users WHERE username = ? AND campaignId = ?', [campaignDmUsername(ctx.campaign), ctx.campaignId]),
    ]);
    const sight = alpha ? await mapSight(ctx, map, alpha.width / alpha.height) : null;
    const seen = sight ? viewerSight(sight, viewer === 'group' ? 'group' : { username: ctx.username, isDm: ctx.isDm }) : NOTHING_SEEN;
    const view = fogView(alpha, seen);
    return { ...viewRules(map, view, rows[0]?.id ?? null), view, sight, seen };
}

/** Darf eine Markierung ins Protokoll (das alle sehen)? Nicht auf verborgenen Karten und nicht außerhalb der gemeinsamen Sicht. */
const isLoggable = async (ctx: CampaignContext, map: MapRow, marker: { type: string; x: number; y: number; creatorId: string | null }) =>
    !isMapClosed(map) && (await fogRules(ctx, map, 'group')).sees(marker);

/**
 * Nach einer Änderung, die Sicht oder Nebel betrifft (Spielerfigur, Wände, Sicht an): neu rechnen, an alle mit offener Karte
 * schicken und die übrigen Signale anhängen. Ältere Karten ohne Kacheln: Bild der Spieler gleich mitrechnen.
 */
async function updateSight(ctx: CampaignContext, mapId: string, locals: Record<string, any>) {
    const signals = await refreshView(ctx, await getMap(ctx, mapId));
    prerender(ctx, mapId, signals);
    locals.live = [...(locals.live ?? []), ...signals];
}

/**
 * Figur an eine Stelle zurücksetzen (Kampf: Bewegung zurücksetzen). Wie ein Verschieben durch den DM ohne Wegzählung:
 * Spähen endet, eine eingefrorene oder abgeschaltete Sicht gilt wieder normal von der Stelle aus, die Sicht wird neu gerechnet.
 * Hängt das Signal der Markierungen an `locals.live`.
 */
export async function returnMarker(ctx: CampaignContext, mapId: string, markerId: string, x: number, y: number, locals: Record<string, any>) {
    const map = await getMap(ctx, mapId);
    const marker = await findMarker(ctx, mapId, markerId);
    const player = marker.type === PLAYER_MARKER;
    await ctx.pool.execute(
        `UPDATE MapMarkers SET x = ?, y = ?, updatedAt = ?${player ? ', peekWall = NULL, sightX = NULL, sightY = NULL, sightFacing = NULL, sightOff = 0' : ''} WHERE id = ? AND mapId = ?`,
        [x, y, Date.now(), markerId, mapId]);
    clearDragPositions(mapId, [markerId]);
    const hidden = isMapClosed(map) || marker.visibility !== 'all';
    locals.live = [...(locals.live ?? []), { topic: 'mapMarkers', scope: mapId, ...(hidden ? { dmOnly: true } : {}) }];
    if (player) await updateSight(ctx, mapId, locals);
}

/** Verborgene Questbretter und Aufträge (auch die auf verborgenen Brettern); null für den DM. */
async function hiddenQuestRefs(ctx: CampaignContext): Promise<{ boards: Set<string>; quests: Set<string>; notes: Set<string> } | null> {
    if (ctx.isDm) return null;
    const [boardRows]: any = await ctx.pool.execute('SELECT id FROM QuestBoards WHERE campaignId = ? AND hidden = 1', [ctx.campaignId]);
    const [questRows]: any = await ctx.pool.execute(
        'SELECT q.id FROM Quests q JOIN QuestBoards qb ON qb.id = q.questBoardId WHERE qb.campaignId = ? AND (q.hidden = 1 OR qb.hidden = 1)', [ctx.campaignId]);
    const [noteRows]: any = await ctx.pool.execute('SELECT id FROM Notes WHERE campaignId = ? AND hidden = 1', [ctx.campaignId]);
    const ids = (rows: any[]) => new Set(rows.map(row => String(row.id)));
    return { boards: ids(boardRows), quests: ids(questRows), notes: ids(noteRows) };
}

/** Markierung verweist auf Verborgenes (Questbrett, Auftrag, Notiz) → für Spieler unsichtbar. */
function pointsAtHidden(hidden: Awaited<ReturnType<typeof hiddenQuestRefs>>, row: { refType?: string | null; refId?: unknown }) {
    if (!hidden || !row.refId) return false;
    if (row.refType === 'questboard') return hidden.boards.has(String(row.refId));
    if (row.refType === 'quest') return hidden.quests.has(String(row.refId));
    if (row.refType === 'note') return hidden.notes.has(String(row.refId));
    return false;
}

/** `maps` in den Signalen = Karte ohne Kacheln mit neuem Nebel. */
function prerender(ctx: CampaignContext, mapId: string, signals: LiveSignalInput[]) {
    if (!signals.some(signal => signal.topic === 'maps' && !signal.dmOnly)) return;
    void getMap(ctx, mapId).then(map => foggedImageKey(ctx.pool, map, imageKeyPrefix.map(ctx.grimoireId, map.id))).catch(() => undefined);
}

async function listMaps(req: Request, ctx: CampaignContext) {
    const [rows]: any = await ctx.pool.execute(
        `SELECT m.id, m.name, m.imageKey, m.hidden, m.locked, m.sortOrder, m.stampSize, m.fog, m.fogStyle, m.scene, m.vision, m.tiles, f.version AS fogVersion,
                (SELECT COUNT(*) FROM MapMarkers k WHERE k.mapId = m.id AND (k.visibility = 'all' OR ?)) AS markerCount
         FROM Maps m LEFT JOIN MapFog f ON f.mapId = m.id WHERE m.campaignId = ? ORDER BY m.sortOrder, m.createdAt`,
        [ctx.isDm ? 1 : 0, ctx.campaignId],
    );
    const visible = (rows as any[]).filter(row => ctx.isDm || !row.hidden);
    // Gesperrt: Spieler bekommen nur Name und Questbretter
    const shut = (row: any) => !ctx.isDm && !!row.locked;
    for (const row of visible) if (row.fogVersion != null) row.fogVersion = fogVersionOf(row.id, row.fogVersion);
    const boards = new Map<string, string[]>();
    const quests = new Map<string, Set<string>>();
    const hiddenRefs = await hiddenQuestRefs(ctx);
    if (visible.length > 0) {
        const ids = visible.map(row => row.id);
        const [linkRows]: any = await ctx.pool.execute(
            `SELECT mapId, questBoardId FROM MapQuestBoards WHERE mapId IN (${placeholders(ids)})`, ids);
        for (const row of linkRows as any[]) {
            if (hiddenRefs?.boards.has(String(row.questBoardId))) continue;
            boards.set(row.mapId, [...(boards.get(row.mapId) ?? []), String(row.questBoardId)]);
        }
        const [questRows]: any = await ctx.pool.execute(
            `SELECT DISTINCT mapId, refId FROM MapMarkers WHERE campaignId = ? AND refType = 'quest' AND (visibility = 'all' OR ?)`,
            [ctx.campaignId, ctx.isDm ? 1 : 0]);
        for (const row of questRows as any[]) {
            if (hiddenRefs?.quests.has(String(row.refId))) continue;
            if (!quests.has(row.mapId)) quests.set(row.mapId, new Set());
            quests.get(row.mapId)!.add(String(row.refId));
        }
        // Spieler: Markierungen mit Verweis auf Verborgenes zählen nicht
        if (hiddenRefs && (hiddenRefs.boards.size > 0 || hiddenRefs.quests.size > 0 || hiddenRefs.notes.size > 0)) {
            const [refRows]: any = await ctx.pool.execute(
                `SELECT mapId, refType, refId FROM MapMarkers WHERE campaignId = ? AND visibility = 'all' AND refType IN ('quest', 'questboard', 'note')`, [ctx.campaignId]);
            const byId = new Map(visible.map(row => [row.id, row]));
            for (const marker of refRows as any[]) {
                const row = byId.get(marker.mapId);
                if (row && pointsAtHidden(hiddenRefs, marker)) row.markerCount = Math.max(0, Number(row.markerCount) - 1);
            }
        }
    }
    // Spieler: Karten mit Nebel zeigen nur Aufgedecktes (Bild, Anzahl, markierte Aufträge)
    const foggedKeys = new Map<string, string | null>();
    const sightKeys = new Map<string, string>();
    const fogged = ctx.isDm ? [] : visible.filter(row => row.fog && !shut(row));
    // DM: Sicht nur für den Schlüssel (Anzeige der Sichtflächen)
    if (ctx.isDm) {
        for (const row of visible.filter(row => row.fog && normalizeMapVision(parseJson(row.vision, {})).enabled)) {
            const alpha = await fogAlpha(ctx.pool, row);
            if (alpha) sightKeys.set(row.id, (await mapSight(ctx, row, alpha.width / alpha.height)).key);
        }
    }
    if (fogged.length > 0) {
        const ids = fogged.map(row => row.id);
        const [markerRows]: any = await ctx.pool.execute(
            `SELECT mapId, type, x, y, refType, refId, creatorId, size FROM MapMarkers WHERE visibility = 'all' AND mapId IN (${placeholders(ids)})`, ids);
        for (const row of fogged) {
            const { sees, sight } = await fogRules(ctx, row);
            if (sight?.key) sightKeys.set(row.id, sight.key);
            const seen = (markerRows as any[]).filter(marker => marker.mapId === row.id && sees(marker) && !pointsAtHidden(hiddenRefs, marker));
            row.markerCount = seen.length;
            quests.set(row.id, new Set(seen.filter(marker => marker.refType === 'quest').map(marker => String(marker.refId))));
            const prefix = imageKeyPrefix.map(ctx.grimoireId, row.id);
            foggedKeys.set(row.id, parseTiles(row.tiles)
                ? await foggedPreviewKey(ctx.pool, row, prefix, () => publish(ctx.campaignId, [{ topic: 'maps' }]))
                : await foggedImageKey(ctx.pool, row, prefix));
        }
    }
    const baseUrl = baseUrlOf(req);
    const toUrl = imageUrlFactory(baseUrl);
    return visible.map(row => {
        if (shut(row)) {
            return {
                tiles: null, id: row.id, name: row.name, image: null, fog: false, fogVersion: 0, fogStyle: DEFAULT_FOG_STYLE as FogStyle, hidden: false, locked: true,
                sortOrder: Number(row.sortOrder), stampSize: null, markerCount: 0, questBoardIds: boards.get(row.id) ?? [], questIds: [],
                scale: null, grid: null, wallCount: 0, vision: { enabled: false, separated: [] }, sightKey: '',
            };
        }
        const scene = parseScene(row.scene);
        const tiles = parseTiles(row.tiles);
        // Ältere Karten: Kacheln einmalig nachholen
        if (!tiles && row.imageKey) void queueTiles(ctx.pool, row, ctx.campaignId, !!row.hidden);
        return {
        tiles: tiles && row.imageKey ? tileInfo(baseUrl, tiles, row, ctx.grimoireId, !ctx.isDm && row.fog ? 'f' : 'a') : null,
        id: row.id, name: row.name, image: toUrl(foggedKeys.has(row.id) ? foggedKeys.get(row.id) : row.imageKey), fog: !!row.fog, fogVersion: Number(row.fogVersion ?? 0), fogStyle: { ...DEFAULT_FOG_STYLE, ...parseJson(row.fogStyle, {}) } as FogStyle, hidden: !!row.hidden, locked: !!row.locked, sortOrder: Number(row.sortOrder), stampSize: row.stampSize == null ? null : Number(row.stampSize), markerCount: Number(row.markerCount),
        questBoardIds: boards.get(row.id) ?? [], questIds: [...(quests.get(row.id) ?? [])],
        scale: scene.scale, grid: scene.grid, wallCount: ctx.isDm ? scene.walls.length : 0,
        vision: visionFor(ctx, row.vision), sightKey: sightKeys.get(row.id) ?? '',
        };
    });
}

/** Sicht-Einstellungen für den Betrachter: Spieler sehen in `separated` höchstens sich selbst. */
function visionFor(ctx: CampaignContext, raw: unknown) {
    const vision = normalizeMapVision(parseJson(raw, {}));
    return ctx.isDm ? vision : { enabled: vision.enabled, separated: vision.separated.filter(name => name === ctx.username) };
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
const mapScope = (topic: 'mapMarkers' | 'mapStrokes' | 'mapDoors') => (req: Request) => ({ topic, scope: (req.params as { mapId: string }).mapId });

const mapLog = (ctx: CampaignContext, level: 'info' | 'warn', message: string) =>
    customLogger({ level, message, user: ctx.user, pool: ctx.pool, campaignId: ctx.campaignId });

const quoted = (names: string[]) => names.map(name => `"${name}"`).join(', ');

/** Markierung im Protokoll: Text (sonst Stempel) und Stempel. */
const markerName = (marker: { label?: string | null; type: string }) => `"${marker.label || marker.type}" (${marker.type})`;

/** Verweis einer Markierung als Protokoll-Platzhalter (Rechte prüft der Abruf je Betrachter); Questbretter als Name. */
async function refLogText(ctx: CampaignContext, refType: string | null | undefined, refId: string | null | undefined): Promise<string | null> {
    // Monstersammlung: Das Protokoll sehen alle, der echte Name bleibt beim DM
    if (!refType || !refId || refType === 'creature') return null;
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
    return { maps, playerStamps: settings.playerStamps };
}

// ----------------------------------------------------------------------------- Markierungen lesen

/** Spielerfigur des Betrachters (Verweis auf den eigenen Username): Er sieht sie auch unter Nebel. */
function isOwnToken(ctx: CampaignContext, marker: { type: string; refType?: string | null; refId?: string | null }) {
    return marker.type === PLAYER_MARKER && marker.refType === 'user' && marker.refId === ctx.username;
}

/** Für alle Spieler zum Verschieben frei: Spielerfiguren immer, andere Markierungen nur nach Freigabe durch den DM. */
function freeToMove(marker: { type: string; playersMove?: number | boolean | null }) {
    return marker.type === PLAYER_MARKER || !!Number(marker.playersMove ?? 0);
}

async function loadMarkers(req: Request, ctx: CampaignContext, map: MapRow, markerId?: string) {
    const mapId = map.id;
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, mapId, type, x, y, label, color, icon, refType, refId, visibility, creatorId, playersMove, facing, size, hitPoints, sightOverride, sightX, sightOff, darkvision, seesDark, peekWall, updatedAt
         FROM MapMarkers WHERE mapId = ? AND campaignId = ? ${markerId ? 'AND id = ?' : ''} ${ctx.isDm ? '' : "AND visibility = 'all'"}
         ORDER BY updatedAt`,
        markerId ? [mapId, ctx.campaignId, markerId] : [mapId, ctx.campaignId],
    );
    const rules = map.fog ? await fogRules(ctx, map) : null;
    const hiddenRefs = await hiddenQuestRefs(ctx);
    const list = (rows as any[]).filter(row => (ctx.isDm || !rules || rules.sees(row) || isOwnToken(ctx, row)) && !pointsAtHidden(hiddenRefs, row));
    const baseUrl = baseUrlOf(req);
    const people = await loadPeople(ctx.pool, list.map(row => row.creatorId).filter(Boolean), baseUrl);

    // Verweise: Kampagnen-Inhalte wie im Protokoll (Rechte je Betrachter), Questbretter separat
    const targets: RefTarget[] = list.filter(row => row.refType && row.refType !== 'questboard' && row.refType !== 'creature').map(row => ({ type: row.refType as RefType, id: row.refId }));
    const resolved = await resolveRefs({ pool: ctx.pool, grimoireId: ctx.grimoireId, campaignId: ctx.campaignId, username: ctx.username, baseUrl, isDm: ctx.isDm }, targets, 'username');
    const boardIds = [...new Set(list.filter(row => row.refType === 'questboard').map(row => String(row.refId)))];
    const boards = new Map<string, string>();
    if (boardIds.length > 0) {
        const [boardRows]: any = await ctx.pool.execute(
            `SELECT id, cityName FROM QuestBoards WHERE campaignId = ? AND id IN (${placeholders(boardIds)})`, [ctx.campaignId, ...boardIds]);
        for (const row of boardRows as any[]) boards.set(String(row.id), String(row.cityName));
    }
    // Sichtweite und Dunkelsicht der Spielerfiguren (nur DM): Bogen, Standard oder Überschreibung, in der Einheit der Karte
    const tokens = ctx.isDm ? list.filter(row => row.type === PLAYER_MARKER && row.refType === 'user' && row.refId) : [];
    let sensesOf: (row: any) => { sight: ReturnType<typeof tokenSight> | null; darkvision: ReturnType<typeof tokenSight> | null } = () => ({ sight: null, darkvision: null });
    // Spähen: Spieler nur mit der eigenen Figur
    const peekers = visionActive(map) ? (ctx.isDm ? tokens : list.filter(row => isOwnToken(ctx, row))) : [];
    let peeksOf: (row: any) => { wallId: string; x: number; y: number; active: boolean }[] = () => [];
    if (tokens.length > 0 || peekers.length > 0) {
        const [scene, senses] = await Promise.all([
            loadScene(ctx, mapId), tokens.length > 0 ? tokenSenses(ctx, [...new Set(tokens.map(row => String(row.refId)))]) : null,
        ]);
        const unit = scene.scale?.unit ?? 'm';
        const meters = (value: unknown) => (value == null ? null : Number(value));
        sensesOf = row => ({
            sight: tokenSight(senses?.get(String(row.refId)), meters(row.sightOverride), unit),
            darkvision: tokenDarkvision(senses?.get(String(row.refId)), meters(row.darkvision), unit),
        });
        peeksOf = row => peekSpotsOf(ctx, map, scene, row).map(spot => ({ wallId: spot.wallId, x: spot.x, y: spot.y, active: spot.wallId === row.peekWall }));
    }
    // Monsterfiguren zeigen das Bild aus der Sammlung bzw. dem Bestiarium
    const creatures = await loadCreatures(ctx.pool, list.filter(row => row.refType === 'creature' && row.refId).map(row => String(row.refId)));
    const monsterIds = [...new Set(list.filter(row => row.type === MONSTER_MARKER && row.refType === 'monster' && row.refId).map(row => String(row.refId)))];
    const monsterImages = new Map<string, string | null>();
    if (monsterIds.length > 0) {
        const toUrl = imageUrlFactory(baseUrl);
        const [monsterRows]: any = await ctx.pool.execute(
            `SELECT id, imageKey FROM Monsters WHERE campaignId = ? AND id IN (${placeholders(monsterIds)})`, [ctx.campaignId, ...monsterIds]);
        for (const row of monsterRows as any[]) monsterImages.set(String(row.id), toUrl(row.imageKey) ?? null);
    }
    const refOf = (row: any) => {
        if (!row.refType || !row.refId) return null;
        if (row.refType === 'questboard') {
            const name = boards.get(String(row.refId));
            return { type: 'questboard' as const, id: String(row.refId), name: name ?? '', exists: name !== undefined, access: name !== undefined };
        }
        if (row.refType === 'creature') {
            // Spieler bekommen nur das Bild: weder ID noch echten Namen
            const creature = creatures.get(String(row.refId));
            const image = imageUrlFactory(baseUrl)(creature?.imageKey);
            return ctx.isDm
                ? { type: 'creature' as const, id: String(row.refId), name: creature?.name ?? '', exists: !!creature, access: !!creature, image }
                : { type: 'creature' as const, id: '', name: row.label ?? '', exists: true, access: false, image };
        }
        const ref = resolved.get(refKey({ type: row.refType, id: row.refId })) ?? null;
        return ref && row.type === MONSTER_MARKER ? { ...ref, image: monsterImages.get(String(row.refId)) ?? null } : ref;
    };

    // Monster ohne Bild: Symbol aus dem Namen. Spieler bekommen eins, das zur Beschriftung passt (nicht zum echten Monster)
    const iconOf = (row: any, ref: { image?: string | null; name?: string } | null): string | null => {
        if (row.type === ICON_STAMP) return row.icon ?? null;
        if (row.type !== MONSTER_MARKER || ref?.image) return null;
        const creature = row.refType === 'creature' ? creatures.get(String(row.refId)) : undefined;
        return ctx.isDm ? creatureIcon(creature?.name || ref?.name || row.label, creature?.kind) : creatureIconForPlayers(row.label || (creature ? null : ref?.name), creature);
    };

    return list.map(row => { const ref = refOf(row); const senses = tokens.includes(row) ? sensesOf(row) : null; return {
        id: row.id,
        mapId: row.mapId,
        type: row.type,
        x: Number(row.x),
        y: Number(row.y),
        label: row.label ?? null,
        color: row.color ?? null,
        icon: iconOf(row, ref),
        visibility: row.visibility,
        creatorName: people.get(row.creatorId)?.name ?? '',
        mine: row.creatorId === ctx.user.id,
        editable: ctx.isDm || row.creatorId === ctx.user.id,
        movable: ctx.isDm || row.creatorId === ctx.user.id || freeToMove(row),
        playersMove: freeToMove(row),
        underFog: !!rules && !rules.playerMade(row) && (ctx.isDm || !rules.peeksOut(row)),
        facing: row.type === PLAYER_MARKER && row.facing != null ? Number(row.facing) : null,
        size: isTokenMarker(row.type) ? row.size ?? null : null,
        hitPoints: ctx.isDm && row.type === MONSTER_MARKER && row.hitPoints != null ? Number(row.hitPoints) : null,
        sight: senses?.sight ?? null,
        darkvision: senses?.darkvision ?? null,
        seesDark: tokens.includes(row) && !!Number(row.seesDark ?? 0),
        peeks: peekers.includes(row) ? peeksOf(row) : [],
        ref,
        updatedAt: Number(row.updatedAt),
    }; });
}

/** Szene einer Karte aus der Datenbank (nur lesen). */
async function loadScene(ctx: CampaignContext, mapId: string): Promise<MapScene> {
    const [rows]: any = await ctx.pool.execute('SELECT scene FROM Maps WHERE id = ?', [mapId]);
    return sceneOf(String(rows[0]?.scene ?? ''));
}

/** Wo kann diese Spielerfigur spähen? Nicht mit stehen gebliebener oder ausgeschalteter Sicht, sonst zeigte es, was sie übersprungen hat. */
function peekSpotsOf(ctx: CampaignContext, map: MapRow, scene: MapScene, token: { x: number; y: number; size?: string | null; sightX?: number | null; sightOff?: number | null }) {
    if (token.sightX != null || Number(token.sightOff)) return [];
    const radius = (Number(map.stampSize) || 0) / 2 * tokenScale((token.size ?? null) as BodySize | null);
    return peekSpots(scene.walls, [Number(token.x), Number(token.y)], peekReach(scene.scale, radius), ctx.isDm, preparedScene(scene, scene.scale?.aspect ?? 1).scene);
}

async function findMarker(ctx: CampaignContext, mapId: string, markerId: string) {
    const [rows]: any = await ctx.pool.execute(
        'SELECT id, type, x, y, label, color, icon, refType, refId, visibility, creatorId, playersMove, facing, sightX, sightY, sightFacing, sightOff, size, peekWall FROM MapMarkers WHERE id = ? AND mapId = ? AND campaignId = ?', [markerId, mapId, ctx.campaignId]);
    const marker = rows[0] as {
        id: string; type: string; x: number; y: number; label: string | null; color: string | null; icon: string | null;
        refType: string | null; refId: string | null; visibility: string; creatorId: string | null; playersMove?: number | null;
        facing?: number | null; sightX?: number | null; sightY?: number | null; sightFacing?: number | null; sightOff?: number | null;
        size?: string | null; peekWall?: string | null;
    } | undefined;
    // „Nur DM“-Markierungen gibt es für Spieler nicht
    if (!marker || (marker.visibility === 'dm' && !ctx.isDm)) throw notFound('Marker not found.');
    return marker;
}

/** Mehrere Markierungen der Karte (für Auswahl und gemeinsames Ziehen); „nur DM“ fehlt für Spieler, Unbekanntes wird ignoriert. */
async function findMarkers(ctx: CampaignContext, mapId: string, ids: string[]) {
    if (ids.length === 0) return [];
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, type, x, y, label, color, icon, refType, refId, visibility, creatorId, playersMove
         FROM MapMarkers WHERE mapId = ? AND campaignId = ? AND id IN (${placeholders(ids)})`, [mapId, ctx.campaignId, ...ids]);
    return (rows as Awaited<ReturnType<typeof findMarker>>[]).filter(row => ctx.isDm || row.visibility !== 'dm');
}

/**
 * Figuren: Spielerfigur braucht einen Spieler dieser Kampagne. Monsterfigur: Eintrag der Monstersammlung, des Bestiariums
 * oder (schnelle Figur) nur eine Beschriftung. Auf die Sammlung verweisen nur Monsterfiguren.
 */
async function assertTokenRef(ctx: CampaignContext, type: string, refType: string | null | undefined, refId: string | null | undefined, label: string | null | undefined) {
    if (refType === 'creature' && type !== MONSTER_MARKER) throw badRequest('Only monster markers can link to the creature collection.');
    if (type === MONSTER_MARKER) {
        if (!refType) {
            if (!label) throw badRequest('A monster marker without a link needs a label.');
            return;
        }
        if (refType === 'creature') {
            if (!refId || !(await loadCreature(ctx.pool, refId))) throw badRequest('Unknown creature.');
            return;
        }
        const [rows]: any = refType === 'monster' && refId
            ? await ctx.pool.execute('SELECT id FROM Monsters WHERE id = ? AND campaignId = ?', [refId, ctx.campaignId])
            : [[]];
        if (!rows[0]) throw badRequest('A monster marker needs a bestiary entry of this campaign.');
        return;
    }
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

/** Verschieben: wer ändern darf, dazu alle bei Spielerfiguren und vom DM freigegebenen Markierungen. */
function assertMayMoveMarker(ctx: CampaignContext, marker: { type: string; creatorId: string | null; playersMove?: number | null }) {
    if (!freeToMove(marker)) assertMayEditMarker(ctx, marker);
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
    if (input.ref !== undefined && input.ref?.type !== 'creature' && before.refType !== 'creature' && (input.ref?.type ?? null) + ':' + (input.ref?.id ?? null) !== before.refType + ':' + before.refId) {
        const ref = await refLogText(ctx, input.ref?.type, input.ref?.id);
        changes.push(ref ? `linked to ${ref}` : 'link removed');
    }
    if (changes.length === 0) return;
    await mapLog(ctx, 'info', `Marker ${markerName(after)} ${where} changed by ${by}: ${changes.join(', ')}`);
}

// ----------------------------------------------------------------------------- Karten

r.get('/maps', {
    summary: 'Karten der Kampagne',
    description: 'Mit den Stempeln, die Spieler setzen dürfen. Verborgene Karten nur für den DM; gesperrte (`locked`) sehen Spieler nur mit Namen und Questbrettern.',
    response: { schema: schemas.MapsResponse },
}, async (req, res) => {
    res.json(await mapsResponse(req, ctxOf(req)));
});

r.patch('/maps/settings', {
    live: 'maps',
    summary: 'Karten-Einstellungen ändern',
    description: 'Nur der DM. `playerStamps`: Stempel, die Spieler setzen dürfen (leer = keine).',
    body: mapSettingsSchema,
    response: { schema: schemas.MapsResponse },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const input = req.body as z.output<typeof mapSettingsSchema>;
    const settings = await loadSettings(ctx);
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

r.post('/maps/upload', {
    live: null, // erst die Karte, die es benutzt, ändert etwas
    summary: 'Kartenbild in Originalgröße hochladen',
    description: 'Nur der DM. Body = die Bilddatei selbst (kein JSON), JPEG, PNG, WebP, AVIF, TIFF oder GIF, höchstens `MAP_UPLOAD_MB` (Standard 100). Danach `uploadId` bei `POST /maps` oder `PATCH /maps/:mapId` mitgeben; nach einer Stunde verfällt sie.',
    response: { status: 201, schema: schemas.MapUpload },
    errors: [400, 403, 413],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    res.status(201).json(await receiveUpload(req, Number(req.headers['content-length'] ?? 0), { username: ctx.username, campaignId: ctx.campaignId }));
});

/** Neues Kartenbild aus dem Request: Original (`uploadId`) oder Data-URI; null = keins mitgeschickt. */
async function mapImageKey(ctx: CampaignContext, mapId: string, input: { image?: string; uploadId?: string }): Promise<string | null> {
    const prefix = imageKeyPrefix.map(ctx.grimoireId, mapId);
    if (input.uploadId) return adoptUpload(input.uploadId, { username: ctx.username, campaignId: ctx.campaignId }, prefix);
    if (!input.image) return null;
    const image = await processImageField(input.image, prefix, 'map');
    return image.action === 'set' ? image.key : null;
}

r.post('/maps', {
    live: 'maps',
    summary: 'Karte anlegen',
    description: 'Nur der DM. Bild als Original (`uploadId` aus `POST /maps/upload`) oder als Data-URI (`image`, dann WebP bis 4096 px). Die Kacheln (`tiles`) entstehen danach im Hintergrund. Optional verknüpfte Questbretter (`questBoardIds`) und Stempelgröße (`stampSize`, Anteil der Kartenbreite; null oder weggelassen = feste Größe am Bildschirm). `fog`: mit Kriegsnebel anlegen, alles verdeckt.',
    body: mapCreateSchema,
    response: { status: 201, schema: schemas.MapInfo },
    errors: [400, 403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const input = req.body as z.output<typeof mapCreateSchema>;
    const [orderRows]: any = await ctx.pool.execute('SELECT COALESCE(MAX(sortOrder), -1) AS maxOrder FROM Maps WHERE campaignId = ?', [ctx.campaignId]);
    const id = await generateId();
    const imageKey = await mapImageKey(ctx, id, input);
    if (!imageKey) throw badRequest('Upload an image.');
    await ctx.pool.execute(
        'INSERT INTO Maps (id, campaignId, name, imageKey, hidden, sortOrder, createdAt, stampSize) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [id, ctx.campaignId, input.name, imageKey, input.hidden ? 1 : 0, Number(orderRows[0]?.maxOrder ?? -1) + 1, Date.now(), input.stampSize ?? null],
    );
    if (input.fog) {
        // Erst die Maske, dann einschalten
        await ensureFog(ctx.pool, id, imageKey);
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
    description: 'Nur der DM. Name, Bild (`uploadId` oder Data-URI ersetzt), verborgen, gesperrt (`locked`: Spieler können die Karte nicht öffnen, sie bleibt mit Namen in ihrer Liste), Reihenfolge, verknüpfte Questbretter (`questBoardIds` ersetzt alle), Stempelgröße (`stampSize`, null = feste Größe), Kriegsnebel an/aus (`fog`, beim ersten Mal alles verdeckt), Aussehen des Nebels für Spieler (`fogStyle`).',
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
    if (input.locked !== undefined) { sets.push('locked = ?'); params.push(input.locked ? 1 : 0); }
    if (input.sortOrder !== undefined) { sets.push('sortOrder = ?'); params.push(input.sortOrder); }
    if (input.stampSize !== undefined) { sets.push('stampSize = ?'); params.push(input.stampSize); }
    if (input.fogStyle !== undefined) { sets.push('fogStyle = ?'); params.push(JSON.stringify(input.fogStyle)); }
    if (input.vision !== undefined) { sets.push('vision = ?'); params.push(JSON.stringify(normalizeMapVision(input.vision))); }
    if (input.fog !== undefined) {
        if (input.fog) await ensureFog(ctx.pool, mapId, map.imageKey);
        sets.push('fog = ?');
        params.push(input.fog ? 1 : 0);
    }
    const links = input.questBoardIds ? await setQuestBoards(ctx, mapId, input.questBoardIds) : null;
    const newKey = await mapImageKey(ctx, mapId, input);
    if (newKey && newKey !== map.imageKey) { sets.push('imageKey = ?', 'tiles = NULL'); params.push(newKey); }
    if (sets.length > 0) await ctx.pool.execute(`UPDATE Maps SET ${sets.join(', ')} WHERE id = ? AND campaignId = ?`, [...params, mapId, ctx.campaignId]);
    if (newKey && newKey !== map.imageKey) await removeImage(map.imageKey);

    // Protokoll: nur was Spieler sehen (verborgene Karten nicht; Verbergen/Aufdecken selbst schon)
    const name = input.name ?? map.name;
    const by = userRef(ctx.user.id);
    const wasHidden = !!map.hidden;
    const isHidden = input.hidden ?? wasHidden;
    res.locals.liveDmOnly = wasHidden && isHidden;
    if (wasHidden && !isHidden) await mapLog(ctx, 'info', `Map "${name}" revealed to players by ${by}`);
    // Gesperrt und wieder frei steht nicht im Protokoll (reine Vorbereitung), Änderungen an einer gesperrten Karte auch nicht
    const wasClosed = isMapClosed(map);
    const isClosed = isHidden || (input.locked ?? !!map.locked);
    if (!isHidden) {
        if (!wasHidden && input.name !== undefined && input.name !== map.name) await mapLog(ctx, 'info', `Map "${map.name}" renamed to "${input.name}" by ${by}`);
        if (!wasClosed && !isClosed && newKey) await mapLog(ctx, 'info', `Map "${name}": image replaced by ${by}`);
        if (links?.added.length) await mapLog(ctx, 'info', `Map "${name}" linked to questboard ${quoted(links.added)} by ${by}`);
        if (links?.removed.length) await mapLog(ctx, 'info', `Map "${name}" unlinked from questboard ${quoted(links.removed)} by ${by}`);
    }
    if (!wasHidden && isHidden) await mapLog(ctx, 'info', `Map "${map.name}" hidden from players by ${by}`);
    if (input.vision !== undefined || input.fog !== undefined) {
        await updateSight(ctx, mapId, res.locals);
        // Sicht an/aus ändert, was Spieler im Nebel sehen
        res.locals.live = [...(res.locals.live ?? []), ...(['mapMarkers', 'mapStrokes', 'mapDoors'] as const).map(topic => ({ topic, scope: mapId }))];
    }
    if (wasClosed !== isClosed) {
        // Kampf, Geräusche und „wer ist wo“ hängen daran, ob Spieler die Karte sehen; beim Öffnen auch ihr Inhalt
        res.locals.live = [
            ...(res.locals.live ?? []), { topic: 'combat' }, { topic: 'sounds' }, { topic: 'presence' },
            ...(isClosed ? [] : (['mapMarkers', 'mapStrokes', 'mapDoors'] as const).map(topic => ({ topic, scope: mapId }))),
        ];
    }
    res.json((await listMaps(req, ctx)).find(m => m.id === mapId));
});

r.post('/maps/:mapId/bring', {
    live: null, // geht als flüchtige Nachricht direkt an die Spieler
    summary: 'Spieler auf diese Karte mitnehmen',
    description: 'Nur der DM. Wer gerade eine andere Karte offen hat, wechselt ohne Rückfrage hierher (`event: transient` mit `kind: map-bring`); alle anderen bleiben, wo sie sind. Antwort: Namen der Mitgenommenen. Verborgene und gesperrte Karten → 400.',
    response: { schema: schemas.MapBring },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const map = await getMap(ctx, (req.params as { mapId: string }).mapId);
    if (isMapClosed(map)) throw badRequest('Players cannot open this map.');
    const message = { kind: 'map-bring' as const, mapId: map.id, by: ctx.username };
    const brought = new Set<string>();
    sendToEach(ctx.campaignId, c => {
        if (c.isDm || !c.where.mapId || c.where.mapId === map.id) return null;
        if (!c.observer) brought.add(c.username); // die Spielersicht des DMs folgt, zählt aber nicht
        return message;
    });
    if (brought.size === 0) return void res.json({ players: [] });
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, username FROM Users WHERE campaignId = ? AND username IN (${placeholders([...brought])})`, [ctx.campaignId, ...brought]);
    const people = await loadPeople(ctx.pool, (rows as any[]).map(row => String(row.id)), baseUrlOf(req));
    const refs = (rows as any[]).map(row => userRef(String(row.id)));
    if (refs.length > 0) await mapLog(ctx, 'info', `${refs.join(', ')} taken to map "${map.name}" by ${userRef(ctx.user.id)}`);
    res.json({ players: (rows as any[]).map(row => people.get(String(row.id))?.name ?? String(row.username)) });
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
    await ctx.pool.execute('DELETE FROM Combats WHERE mapId = ? AND campaignId = ?', [mapId, ctx.campaignId]);
    await ctx.pool.execute('DELETE FROM MapFog WHERE mapId = ?', [mapId]);
    forgetFog(mapId);
    await ctx.pool.execute('DELETE FROM MapMarkers WHERE mapId = ?', [mapId]);
    await ctx.pool.execute('DELETE FROM MapStrokes WHERE mapId = ?', [mapId]);
    await ctx.pool.execute('DELETE FROM MapQuestBoards WHERE mapId = ?', [mapId]);
    await ctx.pool.execute('DELETE FROM MapSoundEmitters WHERE mapId = ?', [mapId]);
    await ctx.pool.execute('DELETE FROM Maps WHERE id = ? AND campaignId = ?', [mapId, ctx.campaignId]);
    await removeImage(imageKey);
    await removeImage(fogRows[0]?.renderedKey);
    res.locals.liveDmOnly = isMapClosed(map);
    res.locals.live = [{ topic: 'sounds' }, { topic: 'combat' }];
    if (!isMapClosed(map)) await mapLog(ctx, 'warn', `Map "${map.name}" deleted by ${userRef(ctx.user.id)}`);
    res.status(204).end();
});

// ----------------------------------------------------------------------------- Karteneditor

r.get('/maps/:mapId/scene', {
    summary: 'Szene einer Karte (Maßstab, Raster, Wände, Lichtquellen)',
    description: 'Nur der DM. Maßstab und Raster stehen für alle auch in der Kartenliste; die Wände bekommen Spieler nicht.',
    response: { schema: schemas.MapScene },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const map = await getMap(ctx, (req.params as { mapId: string }).mapId);
    const [rows]: any = await ctx.pool.execute('SELECT scene FROM Maps WHERE id = ? AND campaignId = ?', [map.id, ctx.campaignId]);
    res.json(parseScene(rows[0]?.scene));
});

r.put('/maps/:mapId/scene', {
    live: 'maps',
    summary: 'Szene einer Karte speichern (Karteneditor)',
    description: 'Nur der DM. Ersetzt Maßstab, Raster und alle Wände; Lichtquellen bleiben, wie sie sind (`lights` wird ignoriert, siehe `PUT …/lights/:lightId`). Wände und Türen ohne `height` reichen bis zur Decke, über alles andere kann man mit genug Augenhöhe schauen. Ein Raster braucht einen Maßstab (sonst 400). Nicht im Protokoll.',
    body: mapSceneSchema,
    response: { schema: schemas.MapScene },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const map = await getMap(ctx, (req.params as { mapId: string }).mapId);
    const input = req.body as z.output<typeof mapSceneSchema>;
    // Doppelte IDs würden das spätere Bearbeiten verwirren
    if (new Set(input.walls.map(w => w.id)).size !== input.walls.length) throw badRequest('Wall ids must be unique.');
    const round = (n: number) => Math.round(n * 100_000) / 100_000;
    const point = (p: [number, number]): [number, number] => [round(p[0]), round(p[1])];
    // Lichtquellen setzt der DM auf der Karte: die gespeicherten bleiben
    const lights = (await loadScene(ctx, map.id)).lights ?? [];
    const scene: MapScene = {
        scale: input.scale,
        grid: input.grid ? { ...input.grid, color: input.grid.color.toLowerCase() } : null,
        walls: input.walls.map(w => ({
            id: w.id, kind: w.kind, a: point(w.a), b: point(w.b),
            ...(w.c ? { c: point(w.c) } : {}),
            ...(w.height !== undefined ? { height: w.height } : {}),
            ...(w.kind === 'window' && w.sill !== undefined ? { sill: w.sill } : {}),
            ...(w.kind === 'door' ? { door: w.door ?? { state: 'closed' as const, secret: false } } : {}),
            ...(canBePeeked(w) && w.peek && w.peek !== 'players' ? { peek: w.peek } : {}),
        })),
        ...(lights.length > 0 ? { lights } : {}),
    };
    await ctx.pool.execute('UPDATE Maps SET scene = ? WHERE id = ? AND campaignId = ?', [JSON.stringify(scene), map.id, ctx.campaignId]);
    res.locals.liveDmOnly = isMapClosed(map);
    await updateSight(ctx, map.id, res.locals);
    // Spähen hängt an der Szene
    res.locals.live = [...res.locals.live, { topic: 'mapMarkers', scope: map.id }];
    res.json(scene);
});

/** Lichtquellen und ihr Licht in dunklen Bereichen (für den DM). */
async function lightingOut(ctx: CampaignContext, map: MapRow) {
    const lights = (await loadScene(ctx, map.id)).lights ?? [];
    const alpha = map.fog ? await fogAlpha(ctx.pool, map) : null;
    const sight = alpha ? await mapSight(ctx, map, alpha.width / alpha.height) : null;
    const lit = alpha && sight ? await litImage(alpha, sight) : null;
    return { lights, lit: lit ? webpUri(lit) : null };
}

/** Lichtquellen der Szene ändern (Zeile gesperrt, damit gleichzeitige Änderungen nicht verloren gehen). */
async function changeLights(ctx: CampaignContext, mapId: string, change: (lights: MapLight[]) => MapLight[]) {
    await withTransaction(ctx.pool, async conn => {
        const [rows]: any = await conn.execute('SELECT scene FROM Maps WHERE id = ? AND campaignId = ? FOR UPDATE', [mapId, ctx.campaignId]);
        const scene = parseScene(rows[0]?.scene);
        const lights = change(scene.lights ?? []);
        const { lights: _old, ...rest } = scene;
        await conn.execute('UPDATE Maps SET scene = ? WHERE id = ?', [JSON.stringify(lights.length > 0 ? { ...rest, lights } : rest), mapId]);
    });
}

r.get('/maps/:mapId/lighting', {
    summary: 'Lichtquellen einer Karte',
    description: 'Nur der DM: Lichtquellen (Radien in Einheiten der Karte, ohne Maßstab Meter) und `lit` = Bild, wie hell sie die dunklen Bereiche machen (Wände werfen Schatten). Dunkle Bereiche malt der DM mit dem Nebelpinsel (`mode: dark|bright`). Spieler sehen die Lichtquellen nie.',
    response: { schema: schemas.MapLighting },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const map = await getMap(ctx, (req.params as { mapId: string }).mapId);
    res.json(await lightingOut(ctx, map));
});

r.put('/maps/:mapId/lights/:lightId', {
    live: req => ({ topic: 'maps', scope: (req.params as { mapId: string }).mapId, dmOnly: true }),
    summary: 'Lichtquelle setzen oder ändern',
    description: `Nur der DM. Neue ID = neue Lichtquelle (höchstens ${MAX_MAP_LIGHTS} je Karte). \`bright\`/\`dim\` = Radius des hellen bzw. dämmrigen Lichts in Einheiten der Karte (\`dim\` ≥ \`bright\`), \`on\` = brennt. Wirkt nur in dunklen Bereichen; die Sicht rechnet danach neu. Nicht im Protokoll.`,
    body: mapLightInputSchema,
    response: { schema: schemas.MapLighting },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { mapId, lightId } = req.params as { mapId: string; lightId: string };
    if (!/^[\w-]{1,32}$/.test(lightId)) throw badRequest('Invalid light id.');
    const map = await getMap(ctx, mapId);
    const input = req.body as z.output<typeof mapLightInputSchema>;
    const round = (n: number) => Math.round(n * 100_000) / 100_000;
    const light: MapLight = { id: lightId, x: round(input.x), y: round(input.y), bright: input.bright, dim: input.dim, on: input.on };
    await changeLights(ctx, mapId, lights => {
        const known = lights.some(l => l.id === lightId);
        if (!known && lights.length >= MAX_MAP_LIGHTS) throw badRequest(`A map can have at most ${MAX_MAP_LIGHTS} lights.`);
        return known ? lights.map(l => (l.id === lightId ? light : l)) : [...lights, light];
    });
    res.locals.liveDmOnly = true;
    await updateSight(ctx, mapId, res.locals);
    res.json(await lightingOut(ctx, map));
});

r.delete('/maps/:mapId/lights/:lightId', {
    live: req => ({ topic: 'maps', scope: (req.params as { mapId: string }).mapId, dmOnly: true }),
    summary: 'Lichtquelle entfernen',
    description: 'Nur der DM. Nicht im Protokoll.',
    response: { schema: schemas.MapLighting },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { mapId, lightId } = req.params as { mapId: string; lightId: string };
    const map = await getMap(ctx, mapId);
    let found = false;
    await changeLights(ctx, mapId, lights => { found = lights.some(l => l.id === lightId); return lights.filter(l => l.id !== lightId); });
    if (!found) throw notFound('Light not found.');
    res.locals.liveDmOnly = true;
    await updateSight(ctx, mapId, res.locals);
    res.json(await lightingOut(ctx, map));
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
    description: 'DM: alle Stempel, Spielerfiguren (`type: player` mit `ref: { type: user, id: <username> }`, sonst 400) und Monsterfiguren (`type: monster` mit `ref: { type: creature, id }` aus der Monstersammlung, `{ type: monster, id }` aus dem Bestiarium oder als schnelle Figur ohne `ref` mit `label`, sonst 400; Bild in `ref.image`; `hitPoints` = eigene Trefferpunkte). Spieler bekommen bei `creature` nur Beschriftung und Bild. `size`: Körpergröße einer Figur. Eigenes Symbol: `type: icon` mit `icon` (Schlüssel aus dem Katalog des Frontends, sonst 400). Spieler: nur erlaubte Stempel (`playerStamps`, sonst 403), Sichtbarkeit immer „alle“.',
    body: mapMarkerSchema,
    response: { status: 201, schema: schemas.MapMarker },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId } = req.params as { mapId: string };
    const map = await getMap(ctx, mapId);
    const input = req.body as z.output<typeof mapMarkerSchema>;
    if (!canPlaceStamp(await loadSettings(ctx), input.type, ctx.isDm)) throw forbidden('You may not place this stamp.');
    await assertTokenRef(ctx, input.type, input.ref?.type, input.ref?.id, input.label);
    assertIconMarker(input.type, input.icon);
    const [countRows]: any = await ctx.pool.execute('SELECT COUNT(*) AS n FROM MapMarkers WHERE mapId = ?', [mapId]);
    if (Number(countRows[0]?.n ?? 0) >= MAX_MARKERS_PER_MAP) throw badRequest(`A map can have at most ${MAX_MARKERS_PER_MAP} markers.`);
    const id = await generateId();
    await ctx.pool.execute(
        `INSERT INTO MapMarkers (id, mapId, campaignId, type, x, y, label, color, icon, refType, refId, visibility, creatorId, updatedAt, playersMove, size, hitPoints)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, mapId, ctx.campaignId, input.type, input.x, input.y, input.label || null, input.color || null, input.type === ICON_STAMP ? input.icon ?? null : null,
            input.ref?.type ?? null, input.ref?.id ?? null, ctx.isDm ? input.visibility ?? 'all' : 'all', ctx.user.id, Date.now(),
            ctx.isDm && input.playersMove ? 1 : 0, ctx.isDm && isTokenMarker(input.type) ? input.size ?? null : null,
            ctx.isDm && input.type === MONSTER_MARKER ? input.hitPoints ?? null : null],
    );
    res.locals.liveDmOnly = isMapClosed(map) || (ctx.isDm && (input.visibility ?? 'all') !== 'all');
    if ((!ctx.isDm || (input.visibility ?? 'all') === 'all') && await isLoggable(ctx, map, { ...input, creatorId: ctx.user.id })) {
        const ref = await refLogText(ctx, input.ref?.type, input.ref?.id);
        await mapLog(ctx, 'info', `Marker ${markerName(input)} placed on map "${map.name}" by ${userRef(ctx.user.id)}${ref ? `, linked to ${ref}` : ''}`);
    }
    if (input.type === PLAYER_MARKER) await updateSight(ctx, mapId, res.locals);
    res.status(201).json((await loadMarkers(req, ctx, map, id))[0]);
});

r.patch('/maps/:mapId/markers/:markerId', {
    live: mapScope('mapMarkers'),
    summary: 'Markierung ändern oder verschieben',
    description: 'DM oder Ersteller. Nur gesendete Felder ändern sich (`ref: null` entfernt den Verweis). `sightOverride`, `darkvisionOverride` (null = wieder aus der Spielvorlage) und `seesDark` (sieht im Dunkeln normal) nur DM und nur an Spielerfiguren. Verschieben beendet das Spähen. Spieler: nur erlaubte Stempel, keine „nur DM“-Sichtbarkeit. Spielerfiguren und vom DM freigegebene Markierungen (`playersMove`, setzt nur der DM) dürfen alle Spieler verschieben (nur `x`/`y`, sonst 403).',
    body: mapMarkerUpdateSchema,
    response: { schema: schemas.MapMarker },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId, markerId } = req.params as { mapId: string; markerId: string };
    const map = await getMap(ctx, mapId);
    const marker = await findMarker(ctx, mapId, markerId);
    const input = req.body as z.output<typeof mapMarkerUpdateSchema>;
    const moveOnly = Object.keys(input).every(key => key === 'x' || key === 'y' || key === 'facing');
    if (input.sightOverride !== undefined || input.darkvisionOverride !== undefined || input.seesDark !== undefined) {
        assertCampaignDm(ctx);
        if ((input.type ?? marker.type) !== PLAYER_MARKER) throw badRequest('Only player tokens have a sight range.');
    }
    if (moveOnly) assertMayMoveMarker(ctx, marker); else assertMayEditMarker(ctx, marker);
    if (input.type && input.type !== marker.type && !canPlaceStamp(await loadSettings(ctx), input.type, ctx.isDm)) throw forbidden('You may not place this stamp.');
    if (input.type !== undefined || input.ref !== undefined || (marker.type === MONSTER_MARKER && input.label !== undefined)) {
        const ref = input.ref !== undefined ? input.ref : { type: marker.refType, id: marker.refId };
        await assertTokenRef(ctx, input.type ?? marker.type, ref?.type, ref?.id, input.label !== undefined ? input.label : marker.label);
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
    if (input.playersMove !== undefined && ctx.isDm) set('playersMove', input.playersMove ? 1 : 0);
    if (input.size !== undefined && ctx.isDm) set('size', input.size);
    if (input.hitPoints !== undefined && ctx.isDm) set('hitPoints', input.hitPoints);
    if (input.sightOverride !== undefined) {
        const o = input.sightOverride;
        set('sightOverride', o == null ? null : Math.round((o.unit === 'ft' ? o.distance / FEET_PER_METER : o.distance) * 1000) / 1000);
    }
    if (input.darkvisionOverride !== undefined) {
        const o = input.darkvisionOverride;
        set('darkvision', o == null ? null : Math.round((o.unit === 'ft' ? o.distance / FEET_PER_METER : o.distance) * 1000) / 1000);
    }
    if (input.seesDark !== undefined) set('seesDark', input.seesDark ? 1 : 0);
    if (input.facing !== undefined) set('facing', input.facing == null ? null : Math.round(((input.facing % 360) + 360) % 360 * 10) / 10);
    // Spielerfigur verschoben: zu schnell gezogen und außerhalb der Sicht losgelassen → Sicht bleibt stehen (eingefroren)
    const moved = input.x !== undefined || input.y !== undefined;
    if (moved && marker.type === PLAYER_MARKER) {
        set('peekWall', null);
        const frozen = await frozenSightAfterMove(ctx, map, marker, input.x ?? Number(marker.x), input.y ?? Number(marker.y));
        const fixed = frozen && frozen !== 'off' ? frozen : null;
        set('sightX', fixed?.x ?? null);
        set('sightY', fixed?.y ?? null);
        set('sightFacing', fixed?.facing ?? null);
        set('sightOff', frozen === 'off' ? 1 : 0);
    }
    set('updatedAt', Date.now());
    await ctx.pool.execute(`UPDATE MapMarkers SET ${sets.join(', ')} WHERE id = ? AND mapId = ?`, [...params, markerId, mapId]);
    res.locals.liveDmOnly = isMapClosed(map) || (marker.visibility !== 'all' && (ctx.isDm ? input.visibility ?? marker.visibility : marker.visibility) !== 'all');
    if (moved) clearDragPositions(mapId, [markerId]);
    // Unabhängig voneinander, deshalb gleichzeitig: die Spieler warten auf die neue Sicht
    await Promise.all([
        logMarkerChange(ctx, map, marker, input),
        moved ? countCombatMove(ctx, mapId, markerId, [Number(marker.x), Number(marker.y)], [input.x ?? Number(marker.x), input.y ?? Number(marker.y)]) : null,
        marker.type === PLAYER_MARKER || input.type === PLAYER_MARKER ? updateSight(ctx, mapId, res.locals) : null,
    ]);
    res.json((await loadMarkers(req, ctx, map, markerId))[0]);
});

r.post('/maps/:mapId/markers/:markerId/drag', {
    live: null,
    summary: 'Zwischenstand beim Ziehen einer Markierung',
    description: [
        'Wird nicht gespeichert, nur über die Live-Verbindung an die anderen weitergereicht (`event: transient`, `kind: marker-drag`).',
        'Wer die Markierung verschieben darf (DM, Ersteller, Spielerfiguren, freigegebene Markierungen). Alle sehen das Ziehen live (Wunsch des Users),',
        'Spieler aber nichts von verborgenen Karten und „nur DM“-Markierungen; Markierungen, die ein Spieler nicht kennt, zeigt sein Browser nicht. Zu schnelle Nachrichten werden verworfen. Das Loslassen speichert wie bisher per PATCH.',
        `Spielerfiguren mit automatischer Sicht: die Sicht wandert im Hintergrund mit (höchstens alle ${SIGHT_DRAG_INTERVAL_MS} ms, der neue Nebel kommt direkt über die Live-Verbindung, \`kind: map-fog\`), aber nicht mehr, sobald eine Figur in diesem Ziehen schneller als ${SIGHT_DRAG_MAX_SPEED_M} m/s war. Wird sie dann außerhalb der Sicht ihres Spielers losgelassen, bleibt die Sicht beim PATCH stehen (\`sightX\`/\`sightY\`), bis sie wieder normal gezogen wird. Zieht der DM, rechnet nichts mit; beim Loslassen im Nebel (für den Spieler der Figur) verliert sie ihre Sicht (\`sightOff\`), auf Erkundetem/Sichtbarem sieht sie von der neuen Stelle.`,
    ].join(' '),
    body: mapMarkerDragSchema,
    response: { status: 204 },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId, markerId } = req.params as { mapId: string; markerId: string };
    const input = req.body as z.output<typeof mapMarkerDragSchema>;
    const others = input.others?.filter(o => o.markerId !== markerId) ?? [];
    const [map, marker, otherRows] = await Promise.all([getMap(ctx, mapId), findMarker(ctx, mapId, markerId), findMarkers(ctx, mapId, others.map(o => o.markerId))]);
    assertMayMoveMarker(ctx, marker);
    for (const row of otherRows) assertMayMoveMarker(ctx, row);
    const known = new Set(otherRows.map(row => row.id));
    const dmOnly = isMapClosed(map) || marker.visibility !== 'all' || otherRows.some(row => row.visibility !== 'all');
    sendTransient(ctx.campaignId, input.connectionId, {
        kind: 'marker-drag', mapId, markerId, x: input.x, y: input.y, ...(input.end ? { end: true } : {}),
        ...(others.length > 0 ? { others: others.filter(o => known.has(o.markerId)) } : {}), by: ctx.username,
    }, { dmOnly });
    res.status(204).end();
    // Sicht wandert beim Ziehen mit (im Hintergrund, die Antwort wartet nicht)
    const tokens = [
        ...(marker.type === PLAYER_MARKER && marker.visibility === 'all' ? [{ markerId, x: input.x, y: input.y }] : []),
        ...otherRows.filter(row => row.type === PLAYER_MARKER && row.visibility === 'all')
            .map(row => others.find(o => o.markerId === row.id)!),
    ];
    // Der DM zieht Figuren ohne Live-Sicht; erst das Speichern beim Loslassen entscheidet (`frozenSightAfterMove`)
    if (tokens.length > 0 && !ctx.isDm) void dragSightStep(ctx, map, tokens, !!input.end, input.at).catch(error =>
        logger.warn('Could not update sight while dragging', { mapId, error }));
});

/**
 * Letzte Zwischenstände je gezogener Spielerfigur (Tempo; `fast` = in diesem Ziehen schon zu schnell, `ended` = losgelassen)
 * und letzter Sicht-Lauf je Karte (Takt). Das PATCH beim Loslassen liest den Eintrag und entfernt ihn.
 */
const dragTrack = new Map<string, { x: number; y: number; at: number; sent?: number | undefined; fx: number; fy: number; fast: boolean; ended: boolean }>();
const sightRuns = new Map<string, { at: number; running: boolean }>();
const DRAG_TRACK_TTL_MS = 30_000;
/**
 * Gerade gespeicherte Figuren: Zwischenmeldungen laufen als eigene Anfragen und können nach dem PATCH ankommen –
 * sie würden die alte Zwischenlage wieder setzen (Sicht einen Schritt hinterher). Solange werden sie ignoriert.
 */
const savedAt = new Map<string, number>();
const SAVED_QUIET_MS = 1_500;
const justSaved = (key: string) => {
    const at = savedAt.get(key);
    if (at === undefined) return false;
    if (Date.now() - at <= SAVED_QUIET_MS) return true;
    savedAt.delete(key);
    return false;
};

/** Höchsttempo beim Ziehen in Kartenbreiten je Sekunde. */
function dragSpeedLimit(scale: MapScene['scale']) {
    return scale ? (scale.unit === 'ft' ? SIGHT_DRAG_MAX_SPEED_M * FEET_PER_METER : SIGHT_DRAG_MAX_SPEED_M) / scale.widthUnits : SIGHT_DRAG_MAX_SPEED_FALLBACK;
}
/** Zeit zwischen zwei Meldungen: die längere von eigener Uhr und Uhr des Absenders (stockt die Verbindung, kommen mehrere auf einmal an). */
const tooFastBetween = (from: { x: number; y: number; at: number; sent?: number | undefined }, x: number, y: number, now: number, aspect: number, limit: number, sent?: number) =>
    Math.hypot(x - from.x, (y - from.y) / aspect) / Math.max(0.05, (now - from.at) / 1000, sent && from.sent ? (sent - from.sent) / 1000 : 0) > limit;

const sceneScale = async (ctx: CampaignContext, mapId: string) => sceneOf((await mapContent(ctx, mapId)).rawScene).scale;

/**
 * Sicht beim Ziehen: nur solange keine der Figuren in diesem Ziehen zu schnell war (`SIGHT_DRAG_MAX_SPEED_M`) und der letzte Lauf
 * `SIGHT_DRAG_INTERVAL_MS` her ist. Angenommene Zwischenstände gelten für `mapSight` (Kartenliste, Nebel, Markierungen),
 * bis das Loslassen sie per PATCH speichert. Blickrichtung = Richtung seit dem letzten angenommenen Stand.
 */
async function dragSightStep(ctx: CampaignContext, map: MapRow, tokens: { markerId: string; x: number; y: number }[], end: boolean, sent?: number) {
    if (!visionActive(map)) return;
    const now = Date.now();
    const scale = await sceneScale(ctx, map.id);
    const aspect = scale?.aspect ?? 1;
    const limit = dragSpeedLimit(scale);
    let blocked = false;
    for (const token of tokens) {
        const key = `${map.id}:${token.markerId}`;
        let last = dragTrack.get(key);
        if (justSaved(key)) return;
        if (end) {
            // Losgelassen: Tempo bis hier noch werten, Eintrag für das PATCH stehen lassen (kommt evtl. schon vorher an → dann fehlt er)
            if (last && !last.ended) Object.assign(last, { fast: last.fast || tooFastBetween(last, token.x, token.y, now, aspect, limit, sent), x: token.x, y: token.y, at: now, ended: true });
            continue;
        }
        if (last && (last.ended || now - last.at > DRAG_TRACK_TTL_MS)) last = undefined; // neues Ziehen
        // Überholt: eine spätere Meldung war schneller hier
        if (sent && last?.sent && sent < last.sent) return;
        const fast = !!last && (last.fast || tooFastBetween(last, token.x, token.y, now, aspect, limit, sent));
        dragTrack.set(key, { x: token.x, y: token.y, at: now, sent, fx: last?.fx ?? token.x, fy: last?.fy ?? token.y, fast, ended: false });
        if (fast) blocked = true;
    }
    if (dragTrack.size > 500) dragTrack.delete(dragTrack.keys().next().value!);
    if (end || blocked) return;
    const run = sightRuns.get(map.id);
    if (run?.running || (run && now - run.at < SIGHT_DRAG_INTERVAL_MS)) return;
    sightRuns.set(map.id, { at: now, running: true });
    try {
        // Inzwischen losgelassen und gespeichert? Dann keine Zwischenlage mehr setzen
        if (tokens.some(token => justSaved(`${map.id}:${token.markerId}`))) return;
        for (const token of tokens) {
            const track = dragTrack.get(`${map.id}:${token.markerId}`)!;
            const dx = token.x - track.fx, dy = (token.y - track.fy) / aspect;
            // Blickrichtung erst ab einem kleinen Stück Weg (0,5 % der Breite), sonst bleibt sie
            const facing = Math.hypot(dx, dy) >= 0.005 ? Math.round(Math.atan2(dy, dx) * 1800 / Math.PI) / 10 : undefined;
            if (facing !== undefined) { track.fx = token.x; track.fy = token.y; }
            setDragPosition(map.id, token.markerId, { x: token.x, y: token.y, facing });
        }
        const signals = await refreshView(ctx, map, false);
        prerender(ctx, map.id, signals);
        if (signals.length > 0) publish(ctx.campaignId, signals, ctx.username);
    } finally {
        sightRuns.set(map.id, { at: now, running: false });
    }
}

/**
 * Beim Speichern einer neuen Lage: War das Ziehen zu schnell (auch das letzte Stück bis zum Loslassen) und liegt die neue Lage
 * für den Spieler der Figur nicht im Sichtbaren, bleibt die Sicht, wo sie war (zuletzt angenommener Zwischenstand, sonst bisherige
 * Sicht-Lage) – bis zum nächsten normalen Ziehen. Sonst null = Sicht folgt der Figur.
 */
async function frozenSightAfterMove(ctx: CampaignContext, map: MapRow, marker: Awaited<ReturnType<typeof findMarker>>, x: number, y: number) {
    const key = `${map.id}:${marker.id}`;
    const track = dragTrack.get(key);
    dragTrack.delete(key);
    savedAt.set(key, Date.now());
    if (savedAt.size > 500) savedAt.delete(savedAt.keys().next().value!);
    if (!visionActive(map)) return null;
    // DM (Wunsch des Users): ins Nebel gestellt = keine Sicht ('off', die Figur ist dort nicht zu sehen);
    // auf Erkundetes oder Sichtbares gestellt = Sicht an der neuen Stelle
    if (ctx.isDm) {
        const alpha = await fogAlpha(ctx.pool, map);
        if (!alpha) return null;
        const sight = await mapSight(ctx, map, alpha.width / alpha.height);
        return fogView(alpha, viewerSight(sight, { username: String(marker.refId), isDm: false })).fogged(x, y) ? 'off' as const : null;
    }
    {
        if (!track || Date.now() - track.at > DRAG_TRACK_TTL_MS) return null;
        const scale = await sceneScale(ctx, map.id);
        const fast = track.fast || (!track.ended && tooFastBetween(track, x, y, Date.now(), scale?.aspect ?? 1, dragSpeedLimit(scale)));
        if (!fast) return null;
        const alpha = await fogAlpha(ctx.pool, map);
        if (!alpha) return null;
        const sight = await mapSight(ctx, map, alpha.width / alpha.height);
        if (fogView(alpha, viewerSight(sight, { username: String(marker.refId), isDm: false })).visible(x, y)) return null;
    }
    const live = dragPosition(map.id, marker.id);
    if (!live && Number(marker.sightOff)) return 'off' as const; // vom DM in den Nebel gestellt: bleibt ohne Sicht
    if (live) return { x: live.x, y: live.y, facing: live.facing ?? marker.sightFacing ?? marker.facing ?? null };
    if (marker.sightX != null && marker.sightY != null) return { x: Number(marker.sightX), y: Number(marker.sightY), facing: marker.sightFacing ?? null };
    return { x: Number(marker.x), y: Number(marker.y), facing: marker.facing ?? null };
}

r.post('/maps/:mapId/select', {
    live: null,
    summary: 'Ausgewählte Markierung melden',
    description: [
        'Wird nicht gespeichert: geht über die Live-Verbindung an die anderen (`event: transient`, `kind: marker-select`), die am Token das kleine Bild',
        'des Auswählenden zeigen. `markerId: null` = Auswahl aufgehoben. Der Browser wiederholt es, solange die Auswahl besteht (sonst verfällt sie).',
        'Spieler bekommen nichts von verborgenen Karten und „nur DM“-Markierungen.',
    ].join(' '),
    body: mapSelectSchema,
    response: { status: 204 },
    errors: [404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId } = req.params as { mapId: string };
    const input = req.body as z.output<typeof mapSelectSchema>;
    const map = await getMap(ctx, mapId);
    const ids = [...new Set([...(input.markerIds ?? []), ...(input.markerId ? [input.markerId] : [])])];
    const markers = await findMarkers(ctx, mapId, ids);
    const markerIds = input.markerIds ? markers.map(m => m.id) : undefined;
    sendTransient(ctx.campaignId, input.connectionId, {
        kind: 'marker-select', mapId, markerId: input.markerId && markers.some(m => m.id === input.markerId) ? input.markerId : markers.at(-1)?.id ?? null,
        ...(markerIds ? { markerIds } : {}), by: ctx.username,
    }, { dmOnly: isMapClosed(map) || markers.some(m => m.visibility !== 'all') });
    res.status(204).end();
});

r.post('/maps/:mapId/markers/:markerId/peek', {
    live: mapScope('mapMarkers'),
    summary: 'Durch ein Fenster oder über eine Halbwand spähen',
    description: [
        '`wallId` = eine Stelle aus `peeks` der Markierung, null = beenden. Die Figur sieht zusätzlich, was man von dort aus sieht, bis sie sich bewegt.',
        'Spieler nur mit der eigenen Spielerfigur, nur in Reichweite, nicht durch Wände und nur, wo der DM es erlaubt (sonst 403); der DM mit jeder Spielerfigur.',
        'Nur mit automatischer Sicht. Nicht im Protokoll.',
    ].join(' '),
    body: mapPeekSchema,
    response: { schema: schemas.MapMarker },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId, markerId } = req.params as { mapId: string; markerId: string };
    const { wallId } = req.body as z.output<typeof mapPeekSchema>;
    const map = await getMap(ctx, mapId);
    const marker = await findMarker(ctx, mapId, markerId);
    if (marker.type !== PLAYER_MARKER) throw badRequest('Only player tokens can peek.');
    if (!ctx.isDm && !isOwnToken(ctx, marker)) throw forbidden('You can only peek with your own token.');
    if (wallId) {
        if (!visionActive(map)) throw badRequest('This map has no automatic sight.');
        if (!peekSpotsOf(ctx, map, await loadScene(ctx, mapId), marker).some(spot => spot.wallId === wallId)) throw forbidden('Your token cannot peek there.');
    }
    await ctx.pool.execute('UPDATE MapMarkers SET peekWall = ?, updatedAt = ? WHERE id = ? AND mapId = ?', [wallId, Date.now(), markerId, mapId]);
    res.locals.liveDmOnly = isMapClosed(map) || marker.visibility !== 'all';
    await updateSight(ctx, mapId, res.locals);
    res.json((await loadMarkers(req, ctx, map, markerId))[0]);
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
    if (await removeMarkerFromCombat(ctx, markerId)) res.locals.live = [{ topic: 'combat' }];
    await ctx.pool.execute('DELETE FROM MapMarkers WHERE id = ? AND mapId = ?', [markerId, mapId]);
    res.locals.liveDmOnly = isMapClosed(map) || marker.visibility !== 'all';
    if (marker.type === PLAYER_MARKER) await updateSight(ctx, mapId, res.locals);
    if (marker.visibility === 'all' && await isLoggable(ctx, map, marker)) await mapLog(ctx, 'warn', `Marker ${markerName(marker)} removed from map "${map.name}" by ${userRef(ctx.user.id)}`);
    res.status(204).end();
});

// ----------------------------------------------------------------------------- Türen

/** Türen der Szene, die der Betrachter sieht: DM alle, Spieler keine geheimen und keine im Nebel (Mitte der Tür). */
async function visibleDoors(ctx: CampaignContext, map: MapRow, scene: MapScene) {
    const doors = scene.walls.filter(w => w.kind === 'door');
    if (ctx.isDm) return doors;
    const view = map.fog ? (await fogRules(ctx, map)).view : null;
    const aspect = scene.scale?.aspect ?? 1;
    return doors.filter(door => {
        if (door.door?.secret) return false;
        return !view || doorSamples(door, aspect).some(([x, y]) => !view.fogged(x, y));
    });
}
const doorOut = (door: MapScene['walls'][number]) => ({
    id: door.id, a: door.a, b: door.b, c: door.c ?? null, state: door.door?.state ?? 'closed', secret: !!door.door?.secret,
});

r.get('/maps/:mapId/doors', {
    summary: 'Türen einer Karte',
    description: 'Türen aus dem Karteneditor mit Zustand. DM: alle (auch geheime). Spieler: keine geheimen und keine, die ganz im Nebel liegen (geprüft an Punkten auf und neben der Tür, `doorSamples`; Erkundetes zählt als sichtbar). Andere Wände bekommen Spieler nie.',
    response: { schema: schemas.MapDoor.array() },
    errors: [404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const map = await getMap(ctx, (req.params as { mapId: string }).mapId);
    const [rows]: any = await ctx.pool.execute('SELECT scene FROM Maps WHERE id = ?', [map.id]);
    res.json((await visibleDoors(ctx, map, parseScene(rows[0]?.scene))).map(doorOut));
});

r.post('/maps/:mapId/doors/:wallId', {
    live: mapScope('mapDoors'),
    summary: 'Tür öffnen, schließen, verschließen',
    description: [
        'DM: jeder Zustand (`open`, `closed`, `locked`) und `secret`. Spieler: nur `open`/`closed`, nur sichtbare, nicht verschlossene Türen (sonst 403)',
        `und nur, wenn eine eigene Spielerfigur höchstens ${DOOR_REACH_M} m entfernt steht (ohne Maßstab ${DOOR_REACH_FALLBACK} der Kartenbreite; sonst 403).`,
        'Die automatische Sicht rechnet danach neu. Nicht im Protokoll.',
    ].join(' '),
    body: mapDoorUpdateSchema,
    response: { schema: schemas.MapDoor },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId, wallId } = req.params as { mapId: string; wallId: string };
    const map = await getMap(ctx, mapId);
    const input = req.body as z.output<typeof mapDoorUpdateSchema>;
    res.locals.liveDmOnly = isMapClosed(map);
    // Spieler: Sichtbarkeit und Reichweite vorher prüfen (außerhalb der Transaktion, braucht den Nebel)
    if (!ctx.isDm) {
        if (input.state === 'locked' || input.secret !== undefined) throw forbidden('Only the DM can lock doors or make them secret.');
        const [rows]: any = await ctx.pool.execute('SELECT scene FROM Maps WHERE id = ?', [map.id]);
        const scene = parseScene(rows[0]?.scene);
        const door = (await visibleDoors(ctx, map, scene)).find(d => d.id === wallId);
        if (!door) throw notFound('Door not found.');
        if (door.door?.state === 'locked') throw forbidden('The door is locked.');
        const aspect = scene.scale?.aspect ?? 1;
        const reach = scene.scale ? (scene.scale.unit === 'ft' ? DOOR_REACH_M * FEET_PER_METER : DOOR_REACH_M) / scene.scale.widthUnits : DOOR_REACH_FALLBACK;
        const [tokens]: any = await ctx.pool.execute(
            `SELECT x, y FROM MapMarkers WHERE mapId = ? AND campaignId = ? AND type = ? AND refType = 'user' AND refId = ?`, [map.id, ctx.campaignId, PLAYER_MARKER, ctx.username]);
        // Etwas Spielraum für die halbe Figur
        const near = (tokens as any[]).some(t => segmentDistance([Number(t.x), Number(t.y)], door.a, door.b, aspect) <= reach + (Number(map.stampSize) || 0) / 2);
        if (!near) throw forbidden('Your token is too far away from the door.');
    }
    const updated = await withTransaction(ctx.pool, async conn => {
        const [rows]: any = await conn.execute('SELECT scene FROM Maps WHERE id = ? AND campaignId = ? FOR UPDATE', [map.id, ctx.campaignId]);
        const scene = parseScene(rows[0]?.scene);
        const door = scene.walls.find(w => w.id === wallId && w.kind === 'door');
        if (!door) throw notFound('Door not found.');
        door.door = { state: input.state, secret: ctx.isDm && input.secret !== undefined ? input.secret : !!door.door?.secret };
        await conn.execute('UPDATE Maps SET scene = ? WHERE id = ?', [JSON.stringify(scene), map.id]);
        return door;
    });
    await updateSight(ctx, map.id, res.locals);
    res.json(doorOut(updated));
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

const pngUri = (png: Buffer) => `data:image/png;base64,${png.toString('base64')}`;
/** Antwort für den DM: alle Ebenen. */
const fogResponse = (fog: FogState) => ({
    version: fog.version, image: pngUri(fog.mask), explored: fog.explored ? pngUri(fog.explored) : null, locked: fog.locked ? pngUri(fog.locked) : null,
    dark: fog.dark ? pngUri(fog.dark) : null,
});

r.get('/maps/:mapId/fog', {
    summary: 'Form des Kriegsnebels einer Karte',
    description: [
        'Bild als Data-URI (DM: PNG, Spieler: WebP), Deckkraft = gesetzt. DM: `image` = Nebel (durchsichtig = sichtbar), dazu `explored` und `locked`.',
        'Spieler: `image` = was für sie Nebel ist (nie Gesehenes, Gesperrtes) – damit zeichnen sie den animierten Nebel über das Kartenbild, in dem er schon',
        'eingerechnet ist; `dim` = erkundet, aber gerade nicht sichtbar (abgedunkelt, Markierungen fehlen dort).',
    ].join(' '),
    response: { schema: schemas.MapFog },
    errors: [404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const map = await getMap(ctx, (req.params as { mapId: string }).mapId);
    if (ctx.isDm) {
        await flushFog(map.id);
        const fog = await loadFog(ctx.pool, map.id);
        if (!fog) throw notFound('This map has no fog.');
        res.json(fogResponse(fog));
        return;
    }
    const alpha = map.fogVersion == null ? null : await fogAlpha(ctx.pool, map);
    if (!alpha) throw notFound('This map has no fog.');
    const { seen, sight } = await fogRules(ctx, { ...map, fogVersion: alpha.version });
    const [image, dim, shade] = await Promise.all([playerFogImage(alpha), alpha.explored || seen.views.length ? dimImage(alpha, seen) : null, shadeImages(alpha, seen)]);
    res.json({
        version: alpha.version, image: webpUri(image), dim: dim ? webpUri(dim) : null, sightKey: sight?.key ?? '',
        gray: shade.gray ? webpUri(shade.gray) : null, gold: shade.gold ? webpUri(shade.gold) : null,
    });
});

r.get('/maps/:mapId/vision', {
    summary: 'Sichtflächen der Spielerfiguren (nur DM)',
    description: 'Je Spielerfigur ein Vieleck (Kartenkoordinaten, flach) und ob der Spieler abgetrennt ist; `seen` = Bild mit Höhen, Licht und Spähen, wenn es davon abweicht. Ohne Nebel oder ohne automatische Sicht leer.',
    response: { schema: schemas.MapVision },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const map = await getMap(ctx, (req.params as { mapId: string }).mapId);
    const alpha = map.fog ? await fogAlpha(ctx.pool, map) : null;
    const sight = alpha ? await mapSight(ctx, map, alpha.width / alpha.height) : null;
    res.json({
        enabled: !!sight?.enabled, tokens: sight ? sightOutlines(sight) : [],
        seen: alpha && sight?.enabled && (!sight.simple || alpha.dark) ? webpUri(await seenImage(alpha, allSeen(sight))) : null,
    });
});

r.post('/maps/:mapId/fog', {
    live: null, // die Signale folgen nach dem Rechnen (unten)
    summary: 'Kriegsnebel malen (nur DM)',
    description: [
        '`mode`: `cover` = Nebel, `explore` = erkundet (Karte sichtbar, Markierungen nicht), `reveal` = sichtbar, `lock` = gesperrt (bleibt Nebel, auch in Sicht einer Figur);',
        '`dark` bzw. `bright` malen nur die Ebene „dunkel“ (Licht): Im Dunkeln sehen Figuren nur mit Dunkelsicht (ohne Farben) und was eine Lichtquelle erhellt.',
        'Mit Pinselstrich (`width` als Anteil der Kartenbreite, `points` wie bei Zeichnungen) oder `all: true` für die ganze Karte. Nicht im Protokoll.',
    ].join(' '),
    body: mapFogSchema,
    response: { schema: schemas.MapFog },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const map = await getMap(ctx, (req.params as { mapId: string }).mapId);
    const input = req.body as z.output<typeof mapFogSchema>;
    const fog = await changeFog(ctx.pool, map.id, layers => (input.all
        ? fillFogLayers(layers, input.mode)
        : applyFogLayers(layers, { mode: input.mode, width: input.width!, points: input.points! })));
    res.json(fogResponse(fog));
    // Der DM malt stückweise weiter und wartet auf die Antwort: an die anderen geht es danach
    void refreshView(ctx, map, false).then(signals => {
        prerender(ctx, map.id, signals);
        if (signals.length > 0) publish(ctx.campaignId, signals, ctx.username);
    }).catch(error => logger.warn('Could not send the new fog', { mapId: map.id, error }));
});

async function loadStrokes(req: Request, ctx: CampaignContext, map: MapRow, strokeId?: string) {
    const mapId = map.id;
    const [rows]: any = await ctx.pool.execute(
        `SELECT id, mapId, color, width, points, shape, breadth, locked, creatorId, createdAt FROM MapStrokes
         WHERE mapId = ? AND campaignId = ? ${strokeId ? 'AND id = ?' : ''} ORDER BY createdAt, id`,
        strokeId ? [mapId, ctx.campaignId, strokeId] : [mapId, ctx.campaignId],
    );
    const list = rows as any[];
    const people = await loadPeople(ctx.pool, [...new Set(list.map(row => row.creatorId).filter(Boolean))], baseUrlOf(req));
    // Spieler: Striche des DM erst, wenn sie ganz außerhalb des Nebels liegen (Erkundetes reicht, wie das Kartenbild)
    const view = ctx.isDm || !map.fog ? null : (await fogRules(ctx, map)).view;
    const isHiddenStroke = (row: any) => {
        const creator = people.get(row.creatorId);
        if (creator && !isCampaignDm(ctx.campaign, creator.username)) return false;
        return !!view && strokeCovered(view, parsePoints(row.points));
    };
    return list.filter(row => !isHiddenStroke(row)).map(row => ({
        id: row.id,
        mapId: row.mapId,
        color: row.color,
        width: strokeWidthOf(row.width),
        points: parsePoints(row.points),
        shape: row.shape ?? null,
        breadth: row.breadth == null ? null : Number(row.breadth),
        creatorName: people.get(row.creatorId)?.name ?? '',
        mine: row.creatorId === ctx.user.id,
        locked: !!Number(row.locked ?? 0),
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
    description: `Jedes Mitglied. Punkte relativ zur Karte (0–1), werden auf 4 Nachkommastellen gerundet. Fläche statt Freihand: \`shape\` (cone, circle, triangle, line) mit Start und Ende, bei \`line\` die Breite \`breadth\`. Höchstens ${MAX_STROKES_PER_MAP} Striche je Karte. Nicht im Protokoll.`,
    body: mapStrokeSchema,
    response: { status: 201, schema: schemas.MapStroke },
    errors: [400, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId } = req.params as { mapId: string };
    const map = await getMap(ctx, mapId);
    res.locals.liveDmOnly = isMapClosed(map);
    const input = req.body as z.output<typeof mapStrokeSchema>;
    const [countRows]: any = await ctx.pool.execute('SELECT COUNT(*) AS n FROM MapStrokes WHERE mapId = ?', [mapId]);
    if (Number(countRows[0]?.n ?? 0) >= MAX_STROKES_PER_MAP) throw badRequest(`A map can have at most ${MAX_STROKES_PER_MAP} drawings. Erase some first.`);
    const id = await generateId();
    const points = input.points.map(n => Math.round(n * 10_000) / 10_000);
    await ctx.pool.execute(
        'INSERT INTO MapStrokes (id, mapId, campaignId, color, width, points, creatorId, createdAt, shape, breadth) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, mapId, ctx.campaignId, input.color.toLowerCase(), String(Math.round(strokeWidthOf(input.width) * 100_000) / 100_000), JSON.stringify(points), ctx.user.id, Date.now(),
            input.shape ?? null, input.shape === 'line' ? input.breadth ?? null : null],
    );
    res.status(201).json((await loadStrokes(req, ctx, map, id))[0]);
});

r.patch('/maps/:mapId/strokes/:strokeId', {
    live: mapScope('mapStrokes'),
    summary: 'Strich verschieben oder sperren',
    description: '`points` = neue Lage mit gleicher Anzahl Punkte (jedes Mitglied, nur wenn nicht gesperrt, sonst 409). `locked` sperrt/entsperrt (Ersteller oder DM, sonst 403). Gesperrte Striche lassen sich weder verschieben noch radieren; „Alles löschen“ des DM entfernt auch sie. Nicht im Protokoll.',
    body: mapStrokeUpdateSchema,
    response: { schema: schemas.MapStroke },
    errors: [400, 403, 404, 409],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId, strokeId } = req.params as { mapId: string; strokeId: string };
    const map = await getMap(ctx, mapId);
    res.locals.liveDmOnly = isMapClosed(map);
    const input = req.body as z.output<typeof mapStrokeUpdateSchema>;
    // Nur Striche, die der Betrachter überhaupt sieht
    const current = (await loadStrokes(req, ctx, map, strokeId))[0];
    if (!current) throw notFound('Drawing not found.');
    const [rows]: any = await ctx.pool.execute('SELECT creatorId FROM MapStrokes WHERE id = ? AND mapId = ?', [strokeId, mapId]);
    const sets: string[] = [];
    const params: any[] = [];
    if (input.locked !== undefined && input.locked !== current.locked) {
        if (!ctx.isDm && rows[0]?.creatorId !== ctx.user.id) throw forbidden('Only whoever drew it or the DM may lock or unlock it.');
        sets.push('locked = ?');
        params.push(input.locked ? 1 : 0);
    }
    if (input.points !== undefined) {
        if (current.locked && input.locked !== false) throw new HttpError(409, 'The drawing is locked.');
        if (input.points.length !== current.points.length) throw badRequest('Moving keeps the number of points.');
        sets.push('points = ?');
        params.push(JSON.stringify(input.points.map(n => Math.round(n * 10_000) / 10_000)));
    }
    if (sets.length > 0) await ctx.pool.execute(`UPDATE MapStrokes SET ${sets.join(', ')} WHERE id = ? AND mapId = ? AND campaignId = ?`, [...params, strokeId, mapId, ctx.campaignId]);
    res.json((await loadStrokes(req, ctx, map, strokeId))[0]);
});

r.post('/maps/:mapId/strokes/erase', {
    live: mapScope('mapStrokes'),
    summary: 'Striche entfernen',
    description: 'Jedes Mitglied, auch fremde Striche (Radierer, Rückgängig). Unbekannte und gesperrte IDs werden ignoriert. Nicht im Protokoll.',
    body: mapStrokeEraseSchema,
    response: { status: 204 },
    errors: [404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    const { mapId } = req.params as { mapId: string };
    res.locals.liveDmOnly = isMapClosed(await getMap(ctx, mapId));
    const { ids } = req.body as z.output<typeof mapStrokeEraseSchema>;
    const unique = [...new Set(ids)];
    await ctx.pool.execute(
        `DELETE FROM MapStrokes WHERE mapId = ? AND campaignId = ? AND locked = 0 AND id IN (${placeholders(unique)})`, [mapId, ctx.campaignId, ...unique]);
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
    res.locals.liveDmOnly = isMapClosed(map);
    const [result]: any = await ctx.pool.execute('DELETE FROM MapStrokes WHERE mapId = ? AND campaignId = ?', [mapId, ctx.campaignId]);
    if (!isMapClosed(map) && Number(result?.affectedRows ?? 0) > 0) await mapLog(ctx, 'warn', `All drawings on map "${map.name}" cleared by ${userRef(ctx.user.id)}`);
    res.status(204).end();
});

export default r.router;
