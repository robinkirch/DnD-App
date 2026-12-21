import {
    PLAYER_MARKER, bodyHeight, campaignDmUsername, doorSamples, isMapClosed, isTokenMarker, normalizeMapVision, tokenScale,
    type BodySize, type LiveMapFog, type LiveTopic,
} from '@tavern/shared';
import type { CampaignContext } from '../campaignAccess';
import { parseJson } from '../util';
import { onSignal, playerViewers, presenceOf, sendToEach, type LiveSignalInput } from './liveBus';
import { dimImage, exploreFog, exploredImage, fogAlpha, fogView, playerFogImage, seenImage, shadeImages, webpUri, type FogMap, type FogView } from './mapFog';
import { parseTiles } from './mapTiles';
import { allSeen, dragPosition, mapSight, sceneOf, viewerSight, type MapSight, type VisionMap } from './mapVision';

/**
 * Wer sieht auf einer Karte gerade was – und wem muss man es sagen?
 * Nach jeder Änderung an Sicht oder Nebel (`refreshView`) bekommt jeder, der die Karte offen hat, den fertigen Nebel direkt über die
 * Live-Verbindung. Markierungen, Zeichnungen und Türen lädt nur neu, wo durch den Nebel etwas dazukommt oder verschwindet.
 */

/** Was die Sicht braucht, einmal geladen: beim Ziehen einer Figur kommt so jeder Schritt ohne Datenbank aus. */
export interface MapContent { rawScene: string; markers: any[]; dmStrokes: { id: string; points: number[] }[]; dmId: string | null }

const CONTENT_TTL_MS = 10_000;
const contents = new Map<string, { campaignId: string; at: number; content: Promise<MapContent> }>();

/** Gemerktes verwerfen (nach jeder Änderung an Karten, Markierungen, Zeichnungen oder Mitgliedern). */
export function dropMapContent(campaignId: string): void {
    for (const [mapId, entry] of contents) if (entry.campaignId === campaignId) contents.delete(mapId);
}
/** Signale aus `refreshView` selbst ändern nichts am Inhalt. */
const VIEW_ONLY = 'view';
const CONTENT_TOPICS: readonly LiveTopic[] = ['maps', 'mapMarkers', 'mapStrokes', 'mapDoors', 'members', 'campaign'];
onSignal((campaignId, signal) => { if (CONTENT_TOPICS.includes(signal.topic) && signal.id !== VIEW_ONLY) dropMapContent(campaignId); });

async function loadContent(ctx: CampaignContext, mapId: string): Promise<MapContent> {
    const dm = campaignDmUsername(ctx.campaign);
    const [[scenes], [markers], [strokes], [users]]: any = await Promise.all([
        ctx.pool.execute('SELECT scene FROM Maps WHERE id = ?', [mapId]),
        ctx.pool.execute(
            `SELECT id, type, x, y, refType, refId, visibility, creatorId, size, facing, sightOverride, sightX, sightY, sightFacing, sightOff, darkvision, seesDark, peekWall
             FROM MapMarkers WHERE mapId = ? AND campaignId = ? ORDER BY id`, [mapId, ctx.campaignId]),
        ctx.pool.execute(
            `SELECT id, points FROM MapStrokes WHERE mapId = ? AND campaignId = ?
             AND (creatorId IS NULL OR creatorId IN (SELECT id FROM Users WHERE username = ? AND campaignId = ?))`, [mapId, ctx.campaignId, dm, ctx.campaignId]),
        ctx.pool.execute('SELECT id FROM Users WHERE username = ? AND campaignId = ?', [dm, ctx.campaignId]),
    ]);
    return {
        rawScene: String(scenes[0]?.scene ?? ''), markers, dmId: users[0]?.id ?? null,
        dmStrokes: (strokes as any[]).map(row => ({ id: String(row.id), points: parseJson<number[]>(row.points, []) })),
    };
}

export function mapContent(ctx: CampaignContext, mapId: string): Promise<MapContent> {
    const known = contents.get(mapId);
    if (known && Date.now() - known.at < CONTENT_TTL_MS) return known.content;
    const entry = { campaignId: ctx.campaignId, at: Date.now(), content: loadContent(ctx, mapId) };
    contents.set(mapId, entry);
    entry.content.catch(() => { if (contents.get(mapId) === entry) contents.delete(mapId); });
    if (contents.size > 50) contents.delete(contents.keys().next().value!);
    return entry.content;
}

// ----------------------------------------------------------------------------- Regeln

/** Halbe Breite einer Spielerfigur ohne eigene Stempelgröße (feste Größe am Bildschirm, daher geschätzt). */
const DEFAULT_TOKEN_RADIUS = 0.025;

/**
 * Was sehen Spieler trotz Nebel? Eigene Markierungen und die von Mitspielern immer (`playerMade`, sie stehen über dem Nebel),
 * die des DM nur im Sichtbaren (vom DM aufgedeckt oder in Sicht einer Figur; nicht im nur Erkundeten), Figuren nur,
 * solange ein Teil der Figur im Sichtbaren steht (hinter einer niedrigen Wand zählt ihre Höhe). Wird eine Figur gerade gezogen, zählt ihre Zwischenlage, nicht die gespeicherte.
 */
export function viewRules(map: { id: string; fog: number; stampSize: number | null }, view: FogView, dmId: string | null) {
    const radius = map.stampSize ? Number(map.stampSize) / 2 : DEFAULT_TOKEN_RADIUS;
    const playerMade = (marker: { type: string; creatorId?: string | null }) =>
        marker.type !== PLAYER_MARKER && !!dmId && !!marker.creatorId && marker.creatorId !== dmId;
    const sees = (marker: { id?: string; type: string; x: number; y: number; creatorId?: string | null; size?: string | null }) => {
        if (!map.fog || playerMade(marker)) return true;
        const at = (marker.id && dragPosition(map.id, marker.id)) || marker;
        const size = marker.size as BodySize | null;
        return isTokenMarker(marker.type)
            ? view.visible(Number(at.x), Number(at.y), radius * tokenScale(size), bodyHeight(size))
            : view.visible(Number(at.x), Number(at.y));
    };
    /** Figur ragt über eine niedrige Wand: der Boden unter ihr ist nicht zu sehen, sie selbst schon (dann steht sie über dem Nebel). */
    const peeksOut = (marker: Parameters<typeof sees>[0]) => {
        if (!map.fog || !isTokenMarker(marker.type)) return false;
        const at = (marker.id && dragPosition(map.id, marker.id)) || marker;
        return !view.visible(Number(at.x), Number(at.y)) && view.visible(Number(at.x), Number(at.y), 0, bodyHeight(marker.size as BodySize | null));
    };
    return { sees, playerMade, peeksOut };
}

/** Strich des DM: Spieler sehen ihn erst, wenn er ganz außerhalb des Nebels liegt (Erkundetes reicht, wie das Kartenbild). */
export const strokeCovered = (view: FogView, points: number[]) => points.some((x, i) => i % 2 === 0 && view.fogged(x, points[i + 1]));

/** Was ein Spieler von Markierungen, Zeichnungen und Türen sieht, als Vergleichswerte. */
function visibleContent(map: ViewMap, content: MapContent, view: FogView, username: string): Record<'mapMarkers' | 'mapStrokes' | 'mapDoors', string> {
    const { sees, peeksOut } = viewRules(map, view, content.dmId);
    const scene = sceneOf(content.rawScene);
    const aspect = scene.scale?.aspect ?? 1;
    const ids = (list: { id: string }[]) => list.map(entry => entry.id).join(',');
    return {
        mapMarkers: content.markers.filter(m => m.visibility === 'all' && ((m.type === PLAYER_MARKER && m.refType === 'user' && m.refId === username) || sees(m)))
            .map(m => (peeksOut(m) ? `${m.id}^` : m.id)).join(','),
        mapStrokes: ids(content.dmStrokes.filter(stroke => !strokeCovered(view, stroke.points))),
        mapDoors: ids(scene.walls.filter(w => w.kind === 'door' && !w.door?.secret && doorSamples(w, aspect).some(([x, y]) => !view.fogged(x, y)))),
    };
}

/** Umrisse der Sichtflächen für den DM. */
export const sightOutlines = (sight: MapSight) => sight.tokens.map(({ markerId, username, separated, views }) => ({ markerId, username, separated, polygon: views[0].sight.polygon }));

// ----------------------------------------------------------------------------- Neuer Stand

export type ViewMap = FogMap & VisionMap & { hidden: number; locked?: number; stampSize: number | null; tiles?: unknown };

interface Told { version: number; sightKey: string; seen: Map<string, ReturnType<typeof visibleContent>> }
/** Zuletzt Gemeldetes je Karte. */
const told = new Map<string, Told>();
const queues = new Map<string, Promise<unknown>>();

export const viewId = (version: number, sightKey: string) => `${version}:${sightKey}`;

/**
 * Sicht und Nebel einer Karte neu rechnen, Gesehenes erkunden und allen schicken, die die Karte offen haben.
 * Liefert die Signale für alles, was danach noch neu zu laden ist. `fresh`: Markierungen oder Szene wurden gerade geändert.
 * Je Karte immer nur einer zur Zeit, damit nie ein älterer Stand nach einem neueren ankommt.
 */
export function refreshView(ctx: CampaignContext, map: ViewMap, fresh = true): Promise<LiveSignalInput[]> {
    if (!map.fog) return Promise.resolve([]);
    if (fresh) dropMapContent(ctx.campaignId);
    const work = (queues.get(map.id) ?? Promise.resolve()).then(() => refresh(ctx, map));
    const tail = work.catch(() => undefined).finally(() => { if (queues.get(map.id) === tail) queues.delete(map.id); });
    queues.set(map.id, tail);
    return work;
}

async function refresh(ctx: CampaignContext, map: ViewMap): Promise<LiveSignalInput[]> {
    const [before, content] = await Promise.all([fogAlpha(ctx.pool, map), mapContent(ctx, map.id)]);
    if (!before) return [];
    const sight = await mapSight(ctx, map, before.width / before.height, undefined, content);
    const explored = sight.enabled ? await exploreFog(ctx.pool, map.id, allSeen(sight)) : null;
    const alpha = explored ?? await fogAlpha(ctx.pool, map) ?? before;

    const last = told.get(map.id);
    const signals: LiveSignalInput[] = [];
    const seenBy = (username: string) => viewerSight(sight, { username, isDm: false });
    const groupOf = (username: string) => (sight.vision.separated.includes(username) ? username : '');
    if (!last || last.version !== alpha.version || last.sightKey !== sight.key) {
        const common = { kind: 'map-fog' as const, mapId: map.id, version: alpha.version, sightKey: sight.key, by: ctx.username };
        // Je Sicht (gemeinsam oder abgetrennt) einmal rechnen
        const watching = isMapClosed(map) ? [] : playerViewers(ctx.campaignId, map.id);
        const messages = new Map<string, LiveMapFog>();
        if (watching.length > 0) {
            const image = last?.version === alpha.version ? undefined : webpUri(await playerFogImage(alpha));
            await Promise.all([...new Map(watching.map(name => [groupOf(name), name]))].map(async ([group, name]) => {
                const seen = seenBy(name);
                const [dim, shade] = await Promise.all([dimImage(alpha, seen), shadeImages(alpha, seen)]);
                messages.set(group, {
                    ...common, ...(image ? { image } : {}), dim: dim ? webpUri(dim) : null,
                    gray: shade.gray ? webpUri(shade.gray) : null, gold: shade.gold ? webpUri(shade.gold) : null,
                });
            }));
        }
        const dmWatching = presenceOf(ctx.campaignId).some(p => p.isDm && p.where.mapId === map.id);
        const layer = explored && dmWatching ? await exploredImage(explored) : null;
        const seen = dmWatching && sight.enabled && (!sight.simple || alpha.dark) ? webpUri(await seenImage(alpha, allSeen(sight))) : null;
        const forDm: LiveMapFog = { ...common, tokens: sightOutlines(sight), seen, ...(layer ? { explored: webpUri(layer) } : {}) };
        sendToEach(ctx.campaignId, c => (c.where.mapId !== map.id ? null : c.isDm ? forDm : messages.get(groupOf(c.username)) ?? null));
        signals.push({ topic: 'mapFog', scope: map.id, id: viewId(alpha.version, sight.key) });
        // Ohne Kacheln steckt der Nebel im Kartenbild, das in der Kartenliste steht
        if (!parseTiles(map.tiles)) signals.push({ topic: 'maps' });
    }

    const seen: Told['seen'] = new Map();
    const changed = new Set<'mapMarkers' | 'mapStrokes' | 'mapDoors'>();
    for (const username of playerViewers(ctx.campaignId)) {
        const now = visibleContent(map, content, fogView(alpha, seenBy(username)), username);
        const prev = last?.seen.get(username);
        for (const topic of ['mapMarkers', 'mapStrokes', 'mapDoors'] as const) if (prev?.[topic] !== now[topic]) changed.add(topic);
        seen.set(username, now);
    }
    for (const topic of changed) signals.push({ topic, scope: map.id, id: VIEW_ONLY });

    told.delete(map.id);
    told.set(map.id, { version: alpha.version, sightKey: sight.key, seen });
    if (told.size > 50) told.delete(told.keys().next().value!);
    return isMapClosed(map) ? signals.map(signal => ({ ...signal, dmOnly: true })) : signals;
}

/** Rechnet die Karte Sicht (Nebel an und automatische Sicht eingeschaltet)? */
export const visionActive = (map: { fog: number; vision?: unknown }) => !!map.fog && normalizeMapVision(parseJson(map.vision, {})).enabled;
