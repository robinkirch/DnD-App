import { createHash } from 'crypto';
import {
    DEFAULT_FACING, DEFAULT_SIGHT, EMPTY_MAP_SCENE, FEET_PER_METER, PLAYER_MARKER, characterSight, computeSheet, normalizeMapVision, sightPolygon, sightRange, sightSegments,
    type MapScene, type MapUnit, type MapVision,
} from '@tavern/shared';
import { mapSceneSchema } from '@tavern/shared/schemas';
import type { CampaignContext } from '../campaignAccess';
import logger from '../logger';
import { parseJson } from '../util';
import { characterDataOf, loadCampaignTemplate, loadEquipped } from './templates';

/**
 * Automatische Sicht (siehe `MapVision` in `@tavern/shared`): Sichtflächen der Spielerfiguren aus Lage, Blickrichtung,
 * Sichtweite (Spielvorlage) und Wänden der Szene. Wände verlassen den Server nie – deshalb rechnet nur er.
 */

/** Gespeicherte Szene lesen; kaputtes JSON = leer, ungültige Teile fallen weg (der Server hat sie beim Speichern schon geprüft). */
export function parseScene(raw: unknown): MapScene {
    const parsed = mapSceneSchema.safeParse(parseJson(raw, null));
    return parsed.success ? parsed.data : { ...EMPTY_MAP_SCENE };
}

export interface SightToken { markerId: string; username: string; separated: boolean; polygon: number[] }
export interface MapSight { enabled: boolean; vision: MapVision; tokens: SightToken[]; key: string }

/** Karte mit den Feldern, die die Sicht braucht (`aspect` = Breite/Höhe des Bilds, aus der Nebelmaske). */
export interface VisionMap { id: string; fog: number; vision?: unknown }

const OFF: MapSight = { enabled: false, vision: { enabled: false, separated: [] }, tokens: [], key: '' };

// Sichtweiten je Kampagne kurz merken: dafür wird je Spieler der Bogen gerechnet
const RANGE_TTL_MS = 15_000;
const rangeCache = new Map<string, { at: number; ranges: Map<string, { distance: number; unit: MapUnit }> }>();

/** Sichtweite einer Figur: Überschreibung des DM (Meter) vor dem Bogen, sonst Standard. */
export interface TokenSight {
    distance: number; unit: MapUnit; source: 'template' | 'default' | 'override';
    base: { distance: number; unit: MapUnit; source: 'template' | 'default' };
}
export function tokenSight(ranges: Map<string, { distance: number; unit: MapUnit }>, username: string, overrideMeters: number | null, unit: MapUnit): TokenSight {
    const template = ranges.get(username);
    const base = { ...(template ?? DEFAULT_SIGHT), source: template ? 'template' as const : 'default' as const };
    if (overrideMeters == null) return { distance: base.distance, unit: base.unit, source: base.source, base };
    const distance = unit === 'ft' ? overrideMeters * FEET_PER_METER : overrideMeters;
    return { distance: Math.round(distance * 100) / 100, unit, source: 'override', base };
}

/** Sichtweiten aus den Bögen (gemerkt), für Anzeige am Token und für die Sicht. */
/** `stale`: Älteres genügt sofort, das Neue kommt im Hintergrund (beim Ziehen darf es nicht stocken). */
export async function sightDistances(ctx: CampaignContext, usernames: string[], stale = false): Promise<Map<string, { distance: number; unit: MapUnit }>> {
    const cacheKey = `${ctx.grimoireId}:${ctx.campaignId}:${[...usernames].sort().join(',')}`;
    const cached = rangeCache.get(cacheKey);
    if (cached && Date.now() - cached.at < RANGE_TTL_MS) return cached.ranges;
    if (cached && stale) {
        cached.at = Date.now();
        rangeCache.delete(cacheKey);
        void sightDistances(ctx, usernames);
        rangeCache.set(cacheKey, cached);
        return cached.ranges;
    }
    const ranges = new Map<string, { distance: number; unit: MapUnit }>();
    try {
        const t = await loadCampaignTemplate(ctx);
        if (t.template.body?.sight?.value && usernames.length > 0) {
            const [users]: any = await ctx.pool.execute(
                `SELECT id, username FROM Users WHERE campaignId = ? AND username IN (${usernames.map(() => '?').join(', ')})`, [ctx.campaignId, ...usernames]);
            for (const user of users as any[]) {
                const { data } = await characterDataOf(ctx.pool, user.id, t.template);
                const equipped = await loadEquipped(ctx.pool, ctx.campaignId, user.id, t.templateId);
                const sight = characterSight(t.template, computeSheet(t.template, data, equipped, t.template.meta.locale ?? 'de').values);
                if (sight) ranges.set(String(user.username), sight);
            }
        }
    } catch (error) {
        logger.warn('Could not compute sight ranges', { campaignId: ctx.campaignId, error });
    }
    rangeCache.set(cacheKey, { at: Date.now(), ranges });
    if (rangeCache.size > 200) rangeCache.delete(rangeCache.keys().next().value!);
    return ranges;
}

/** Fertig gerechnete Sichtflächen je Eingabe (Lage, Richtung, Weite, Wände). */
const polygonCache = new Map<string, SightToken[]>();

/** Sicht aller Spielerfiguren einer Karte (nur mit Nebel und eingeschalteter Sicht). */
/** Zwischenstand beim Ziehen: Lage (0–1) und Blickrichtung je Markierung, statt der gespeicherten Werte. */
export type SightPositions = Map<string, { x: number; y: number; facing?: number }>;

/**
 * Spielerfiguren, die gerade gezogen werden (nur im Arbeitsspeicher, ein Prozess): die zuletzt für die Sicht angenommene Lage.
 * `mapSight` nutzt sie statt der gespeicherten, bis die Figur losgelassen wird (oder `DRAG_POSITION_TTL_MS` nichts kam).
 */
const dragPositions = new Map<string, Map<string, { x: number; y: number; facing?: number; at: number }>>();
const DRAG_POSITION_TTL_MS = 5_000;

export function setDragPosition(mapId: string, markerId: string, position: { x: number; y: number; facing?: number | undefined }): void {
    if (!dragPositions.has(mapId)) dragPositions.set(mapId, new Map());
    const positions = dragPositions.get(mapId)!;
    // Ohne neue Blickrichtung bleibt die zuletzt beim Ziehen gesetzte
    const facing = position.facing ?? positions.get(markerId)?.facing;
    positions.set(markerId, { x: position.x, y: position.y, ...(facing !== undefined ? { facing } : {}), at: Date.now() });
}

export function clearDragPositions(mapId: string, markerIds: string[]): void {
    const positions = dragPositions.get(mapId);
    if (!positions) return;
    for (const id of markerIds) positions.delete(id);
    if (positions.size === 0) dragPositions.delete(mapId);
}

/** Zuletzt beim Ziehen angenommene Lage einer Figur (oder undefined). */
export function dragPosition(mapId: string, markerId: string) {
    return livePositions(mapId)?.get(markerId);
}

function livePositions(mapId: string): SightPositions | undefined {
    const positions = dragPositions.get(mapId);
    if (!positions) return undefined;
    const now = Date.now();
    for (const [id, position] of positions) if (now - position.at > DRAG_POSITION_TTL_MS) positions.delete(id);
    if (positions.size === 0) { dragPositions.delete(mapId); return undefined; }
    return positions;
}

/** Entpackte Szenen der zuletzt benutzten Karten (nur lesen). */
const sceneCache = new Map<string, MapScene>();
export function sceneOf(raw: string): MapScene {
    let scene = sceneCache.get(raw);
    if (!scene) {
        scene = parseScene(raw);
        sceneCache.set(raw, scene);
        if (sceneCache.size > 10) sceneCache.delete(sceneCache.keys().next().value!);
    }
    return scene;
}

/** Schon geladene Szene und Markierungen einer Karte (siehe `mapView.ts`); ohne sie fragt `mapSight` die Datenbank. */
export interface SightSource { rawScene: string; markers: any[] }
const isSightToken = (row: any) => row.type === PLAYER_MARKER && row.refType === 'user' && row.visibility === 'all';

export async function mapSight(ctx: CampaignContext, map: VisionMap, aspect: number, positions?: SightPositions, source?: SightSource): Promise<MapSight> {
    const vision = normalizeMapVision(parseJson(map.vision, {}));
    if (!map.fog || !vision.enabled) return { ...OFF, vision };
    const [[sceneRows], [tokenRows]]: any = source ? [[[{ scene: source.rawScene }]], [source.markers.filter(isSightToken)]] : await Promise.all([
        ctx.pool.execute('SELECT scene FROM Maps WHERE id = ?', [map.id]),
        ctx.pool.execute(
            `SELECT id, x, y, facing, refId, sightOverride, sightX, sightY, sightFacing, sightOff FROM MapMarkers WHERE mapId = ? AND campaignId = ? AND type = ? AND refType = 'user' AND visibility = 'all' ORDER BY id`,
            [map.id, ctx.campaignId, PLAYER_MARKER]),
    ]);
    const live = livePositions(map.id);
    const rawScene = String(sceneRows[0]?.scene ?? '');
    const scene = sceneOf(rawScene);
    // Vom DM in den Nebel gestellt: keine Sicht (außer ein laufendes Ziehen des Spielers)
    const tokens = (tokenRows as any[]).filter(row => !Number(row.sightOff) || positions?.has(String(row.id)) || live?.has(String(row.id))).map(row => {
        const moved = positions?.get(String(row.id)) ?? live?.get(String(row.id));
        // Eingefroren (zu schnell gezogen, außerhalb der Sicht losgelassen): Sicht bleibt an `sightX`/`sightY`
        const frozen = row.sightX != null && row.sightY != null;
        const stored = frozen
            ? { x: Number(row.sightX), y: Number(row.sightY), facing: row.sightFacing == null ? null : Number(row.sightFacing) }
            : { x: Number(row.x), y: Number(row.y), facing: row.facing == null ? null : Number(row.facing) };
        const facing = moved?.facing ?? stored.facing ?? DEFAULT_FACING;
        return {
            markerId: String(row.id), username: String(row.refId), x: moved?.x ?? stored.x, y: moved?.y ?? stored.y, facing,
            override: row.sightOverride == null ? null : Number(row.sightOverride),
        };
    });
    const ranges = await sightDistances(ctx, [...new Set(tokens.map(token => token.username))], !!source);
    const rangeOf = (token: { username: string; override: number | null }) => {
        const sight = tokenSight(ranges, token.username, token.override, 'm');
        return sightRange(scene.scale, sight.distance, sight.unit);
    };
    const effectiveAspect = scene.scale?.aspect ?? aspect;
    const input = JSON.stringify({ a: effectiveAspect, t: tokens.map(token => [token.markerId, token.x, token.y, token.facing, rangeOf(token)]) });
    const hash = createHash('sha1').update(input).update(rawScene).digest('hex');
    const separated = new Set(vision.separated);
    let computed = polygonCache.get(hash);
    if (!computed) {
        const segments = sightSegments(scene.walls, effectiveAspect);
        computed = tokens.map(token => ({
            markerId: token.markerId, username: token.username, separated: false,
            polygon: sightPolygon([token.x, token.y], token.facing, rangeOf(token), segments, effectiveAspect).map(n => Math.round(n * 10_000) / 10_000),
        }));
        polygonCache.set(hash, computed);
        if (polygonCache.size > 100) polygonCache.delete(polygonCache.keys().next().value!);
    }
    const key = createHash('sha1').update(hash).update(vision.separated.join(',')).digest('hex').slice(0, 16);
    return { enabled: true, vision, tokens: computed.map(token => ({ ...token, separated: separated.has(token.username) })), key };
}

/**
 * Sichtflächen, die ein Betrachter sieht: der DM alle, ein abgetrennter Spieler nur seine eigenen, sonst alle nicht
 * abgetrennten (gemeinsame Sicht). `group` = gemeinsame Sicht (für das Protokoll, das alle sehen).
 */
export function viewerPolygons(sight: MapSight, viewer: { username: string; isDm: boolean } | 'group'): number[][] {
    if (!sight.enabled) return [];
    if (viewer === 'group') return sight.tokens.filter(token => !token.separated).map(token => token.polygon);
    if (viewer.isDm) return sight.tokens.map(token => token.polygon);
    const own = sight.vision.separated.includes(viewer.username);
    return sight.tokens.filter(token => (own ? token.username === viewer.username : !token.separated)).map(token => token.polygon);
}
