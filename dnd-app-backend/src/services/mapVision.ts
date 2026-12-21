import { createHash } from 'crypto';
import {
    DEFAULT_DARKVISION, DEFAULT_FACING, DEFAULT_SIGHT, EMPTY_MAP_SCENE, FEET_PER_METER, PLAYER_MARKER, characterDarkvision, characterSight,
    computeSheet, eyeHeight, litAreas, metersToWidth, normalizeMapVision, peekEye, sightRange, sightScene, tokenView,
    type BodySize, type LitArea, type MapScene, type MapUnit, type MapVision, type SightScene, type TokenView,
} from '@tavern/shared';
import { mapSceneSchema } from '@tavern/shared/schemas';
import type { CampaignContext } from '../campaignAccess';
import logger from '../logger';
import { parseJson } from '../util';
import { NOTHING_SEEN, type Seen } from './sightRaster';
import { characterDataOf, loadCampaignTemplate, loadEquipped } from './templates';

/**
 * Automatische Sicht (siehe `MapVision` in `@tavern/shared`): Sichtflächen der Spielerfiguren aus Lage, Blickrichtung,
 * Sichtweite und Dunkelsicht (Spielvorlage), Wänden und Lichtquellen der Szene; dunkle Bereiche stehen im Nebel (Regeln: `mapSight.ts` in Shared). Wände verlassen den Server nie – deshalb rechnet nur er.
 */

/** Gespeicherte Szene lesen; kaputtes JSON = leer, ungültige Teile fallen weg (der Server hat sie beim Speichern schon geprüft). */
export function parseScene(raw: unknown): MapScene {
    const parsed = mapSceneSchema.safeParse(parseJson(raw, null));
    return parsed.success ? parsed.data : { ...EMPTY_MAP_SCENE };
}

/** Sicht einer Figur; die erste ist immer die eigene von ihrem Platz aus (danach ggf. die beim Spähen). */
export interface SightToken { markerId: string; username: string; separated: boolean; views: TokenView[] }
/**
 * `lit` = beleuchtete Flächen (auch ohne automatische Sicht: Spieler sehen das Licht im Dunkeln auch, wenn der DM aufdeckt);
 * `simple` = ohne Höhen, Dunkelsicht und Spähen: die Vielecke sagen alles (dunkle Bereiche kennt erst der Nebel).
 */
export interface MapSight { enabled: boolean; vision: MapVision; tokens: SightToken[]; lit: LitArea[]; aspect: number; simple: boolean; key: string }

/** Karte mit den Feldern, die die Sicht braucht (`aspect` = Breite/Höhe des Bilds, aus der Nebelmaske). */
export interface VisionMap { id: string; fog: number; vision?: unknown }

const OFF: MapSight = { enabled: false, vision: { enabled: false, separated: [] }, tokens: [], lit: [], aspect: 1, simple: true, key: '' };

// Sichtweiten je Kampagne kurz merken: dafür wird je Spieler der Bogen gerechnet
const RANGE_TTL_MS = 15_000;
export interface Distance { distance: number; unit: MapUnit }
/** Was der Bogen über die Sinne sagt: Sichtweite und Dunkelsicht (fehlt = die Vorlage kennt sie nicht), Größe, gerade am Fliegen. */
export interface Senses { sight?: Distance; darkvision?: Distance; size?: BodySize; flying: boolean }
const sensesCache = new Map<string, { at: number; senses: Map<string, Senses> }>();

/** Sichtweite einer Figur: Überschreibung des DM (Meter) vor dem Bogen, sonst Standard. */
export interface TokenSight {
    distance: number; unit: MapUnit; source: 'template' | 'default' | 'override';
    base: { distance: number; unit: MapUnit; source: 'template' | 'default' };
}
/** `overrideMeters` in Metern; das Ergebnis steht dann in der Einheit der Karte (`unit`). */
function overridden(template: Distance | undefined, fallback: Distance, overrideMeters: number | null, unit: MapUnit): TokenSight {
    const base = { ...(template ?? fallback), source: template ? 'template' as const : 'default' as const };
    if (overrideMeters == null) return { distance: base.distance, unit: base.unit, source: base.source, base };
    const distance = unit === 'ft' ? overrideMeters * FEET_PER_METER : overrideMeters;
    return { distance: Math.round(distance * 100) / 100, unit, source: 'override', base };
}
export const tokenSight = (senses: Senses | undefined, overrideMeters: number | null, unit: MapUnit) => overridden(senses?.sight, DEFAULT_SIGHT, overrideMeters, unit);
export const tokenDarkvision = (senses: Senses | undefined, overrideMeters: number | null, unit: MapUnit) => overridden(senses?.darkvision, DEFAULT_DARKVISION, overrideMeters, unit);

/**
 * Sinne aus den Bögen (gemerkt), für die Anzeige an der Figur und für die Sicht.
 * `stale`: Älteres genügt sofort, das Neue kommt im Hintergrund (beim Ziehen darf es nicht stocken).
 */
export async function tokenSenses(ctx: CampaignContext, usernames: string[], stale = false): Promise<Map<string, Senses>> {
    const cacheKey = `${ctx.grimoireId}:${ctx.campaignId}:${[...usernames].sort().join(',')}`;
    const cached = sensesCache.get(cacheKey);
    if (cached && Date.now() - cached.at < RANGE_TTL_MS) return cached.senses;
    if (cached && stale) {
        cached.at = Date.now();
        sensesCache.delete(cacheKey);
        void tokenSenses(ctx, usernames);
        sensesCache.set(cacheKey, cached);
        return cached.senses;
    }
    const senses = new Map<string, Senses>();
    try {
        const t = await loadCampaignTemplate(ctx);
        if (t.template.body && usernames.length > 0) {
            const [users]: any = await ctx.pool.execute(
                `SELECT id, username FROM Users WHERE campaignId = ? AND username IN (${usernames.map(() => '?').join(', ')})`, [ctx.campaignId, ...usernames]);
            for (const user of users as any[]) {
                const { data } = await characterDataOf(ctx.pool, user.id, t.template);
                const equipped = await loadEquipped(ctx.pool, ctx.campaignId, user.id, t.templateId);
                const sheet = computeSheet(t.template, data, equipped, t.template.meta.locale ?? 'de');
                const sight = characterSight(t.template, sheet.values);
                const darkvision = characterDarkvision(t.template, sheet.values);
                senses.set(String(user.username), {
                    ...(sight ? { sight } : {}), ...(darkvision ? { darkvision } : {}), size: sheet.size.size,
                    flying: sheet.movement.some(m => m.mode === 'fly' && m.active),
                });
            }
        }
    } catch (error) {
        logger.warn('Could not compute sight ranges', { campaignId: ctx.campaignId, error });
    }
    sensesCache.set(cacheKey, { at: Date.now(), senses });
    if (sensesCache.size > 200) sensesCache.delete(sensesCache.keys().next().value!);
    return senses;
}

/** Fertig gerechnete Sichtflächen je Eingabe (Lage, Richtung, Weite, Wände). */
const areaCache = new Map<string, Pick<MapSight, 'tokens' | 'simple'>>();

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
/** Wände für die Sicht aufbereitet, Flächen der Lichtquellen und der zuletzt gerechneten Figuren (beim Ziehen bewegt sich nur eine), je Szene einmal. */
const preparedScenes = new WeakMap<MapScene, { aspect: number; scene: SightScene; lit: LitArea[]; views: Map<string, TokenView[]> }>();
export function preparedScene(scene: MapScene, aspect: number) {
    let prepared = preparedScenes.get(scene);
    if (!prepared || prepared.aspect !== aspect) {
        const walls = sightScene(scene, aspect);
        prepared = { aspect, scene: walls, lit: litAreas(scene.lights ?? [], walls), views: new Map() };
        preparedScenes.set(scene, prepared);
    }
    return prepared;
}

/** Schlüssel der Lichtquellen (für `key`). */
const lightsKey = (scene: MapScene) => createHash('sha1').update(JSON.stringify(scene.lights ?? [])).digest('hex').slice(0, 12);

const isSightToken = (row: any) => row.type === PLAYER_MARKER && row.refType === 'user' && row.visibility === 'all';

/** Sicht aller Spielerfiguren einer Karte (nur mit Nebel; ohne eingeschaltete Sicht nur das Licht). */
export async function mapSight(ctx: CampaignContext, map: VisionMap, aspect: number, positions?: SightPositions, source?: SightSource): Promise<MapSight> {
    const vision = normalizeMapVision(parseJson(map.vision, {}));
    if (!map.fog) return { ...OFF, vision };
    const [[sceneRows], [markerRows]]: any = source ? [[[{ scene: source.rawScene }]], [source.markers]] : await Promise.all([
        ctx.pool.execute('SELECT scene FROM Maps WHERE id = ?', [map.id]),
        vision.enabled ? ctx.pool.execute(
            `SELECT id, type, x, y, facing, refType, refId, visibility, size, sightOverride, sightX, sightY, sightFacing, sightOff, darkvision, seesDark, peekWall
             FROM MapMarkers WHERE mapId = ? AND campaignId = ? AND visibility = 'all' AND type = ? AND refType = 'user' ORDER BY id`,
            [map.id, ctx.campaignId, PLAYER_MARKER]) : [[]],
    ]);
    const rawScene = String(sceneRows[0]?.scene ?? '');
    const scene = sceneOf(rawScene);
    const effectiveAspect = scene.scale?.aspect ?? aspect;
    const prepared = preparedScene(scene, effectiveAspect);
    const lightKey = lightsKey(scene);
    if (!vision.enabled) return { ...OFF, vision, lit: prepared.lit, aspect: effectiveAspect, key: lightKey };

    const live = livePositions(map.id);
    const movedTo = (row: any) => positions?.get(String(row.id)) ?? live?.get(String(row.id));
    // Vom DM in den Nebel gestellt: keine Sicht (außer ein laufendes Ziehen des Spielers)
    const tokenRows = (markerRows as any[]).filter(row => isSightToken(row) && (!Number(row.sightOff) || movedTo(row)));
    const senses = await tokenSenses(ctx, [...new Set(tokenRows.map(row => String(row.refId)))], !!source);
    const meters = (value: unknown) => (value == null ? null : Number(value));
    const tokens = tokenRows.map(row => {
        const moved = movedTo(row);
        // Eingefroren (zu schnell gezogen, außerhalb der Sicht losgelassen): Sicht bleibt an `sightX`/`sightY`
        const frozen = row.sightX != null && row.sightY != null;
        const stored = frozen
            ? { x: Number(row.sightX), y: Number(row.sightY), facing: row.sightFacing == null ? null : Number(row.sightFacing) }
            : { x: Number(row.x), y: Number(row.y), facing: row.facing == null ? null : Number(row.facing) };
        const sense = senses.get(String(row.refId));
        const sight = tokenSight(sense, meters(row.sightOverride), 'm');
        const darkvision = tokenDarkvision(sense, meters(row.darkvision), 'm');
        return {
            markerId: String(row.id), username: String(row.refId), x: moved?.x ?? stored.x, y: moved?.y ?? stored.y, facing: moved?.facing ?? stored.facing ?? DEFAULT_FACING,
            range: sightRange(scene.scale, sight.distance, sight.unit),
            darkvision: metersToWidth(scene.scale, darkvision.unit === 'ft' ? darkvision.distance / FEET_PER_METER : darkvision.distance),
            seesDark: !!Number(row.seesDark ?? 0),
            eye: eyeHeight((row.size as BodySize | null) ?? sense?.size, sense?.flying),
            // Beim Ziehen und mit stehen gebliebener Sicht wird nicht gespäht
            peek: moved || frozen || !row.peekWall ? null : String(row.peekWall),
        };
    });
    const hash = createHash('sha1').update(JSON.stringify({ a: effectiveAspect, t: tokens })).update(rawScene).digest('hex');
    let computed = areaCache.get(hash);
    if (!computed) {
        const result = tokens.map(({ markerId, username, peek, ...token }) => {
            const tokenKey = JSON.stringify([token, peek]);
            const known = prepared.views.get(tokenKey);
            if (known) return { markerId, username, separated: false, views: known };
            const views = [tokenView(token, prepared.scene)];
            const wall = peek ? scene.walls.find(w => w.id === peek) : undefined;
            if (wall) views.push(tokenView({ ...token, ...peekEye(wall, [token.x, token.y], token.facing, token.eye, prepared.scene) }, prepared.scene));
            prepared.views.set(tokenKey, views);
            if (prepared.views.size > 60) prepared.views.delete(prepared.views.keys().next().value!);
            return { markerId, username, separated: false, views };
        });
        computed = {
            tokens: result,
            simple: result.every(token => token.views.length === 1 && token.views[0].sight.holes.length === 0 && !token.views[0].darkvision),
        };
        areaCache.set(hash, computed);
        if (areaCache.size > 100) areaCache.delete(areaCache.keys().next().value!);
    }
    const separated = new Set(vision.separated);
    const key = createHash('sha1').update(hash).update(vision.separated.join(',')).digest('hex').slice(0, 16);
    return {
        enabled: true, vision, lit: prepared.lit, simple: computed.simple, aspect: effectiveAspect,
        tokens: computed.tokens.map(token => ({ ...token, separated: separated.has(token.username) })), key,
    };
}

/** Je Stand und Auswahl nur einmal zusammenstellen: die Bilder werden je `Seen` gemerkt. */
const seenCache = new WeakMap<MapSight, Map<string, Seen>>();
function seenOf(sight: MapSight, tokens: SightToken[]): Seen {
    let known = seenCache.get(sight);
    if (!known) { known = new Map(); seenCache.set(sight, known); }
    const id = tokens.map(token => token.markerId).join(',');
    let seen = known.get(id);
    if (!seen) { seen = { views: tokens.flatMap(token => token.views), lit: sight.lit, aspect: sight.aspect }; known.set(id, seen); }
    return seen;
}

/** Alles, was irgendeine Figur sieht (Erkunden, Anzeige für den DM). */
export const allSeen = (sight: MapSight): Seen => seenOf(sight, sight.tokens);

/**
 * Was ein Betrachter sieht: der DM alles, ein abgetrennter Spieler nur durch seine eigenen Figuren, sonst durch alle nicht
 * abgetrennten (gemeinsame Sicht). `group` = gemeinsame Sicht (für das Protokoll, das alle sehen).
 */
export function viewerSight(sight: MapSight, viewer: { username: string; isDm: boolean } | 'group'): Seen {
    if (!sight.enabled) return sight.lit.length ? seenOf(sight, []) : NOTHING_SEEN;
    if (viewer !== 'group') {
        if (viewer.isDm) return allSeen(sight);
        if (sight.vision.separated.includes(viewer.username)) return seenOf(sight, sight.tokens.filter(token => token.username === viewer.username));
    }
    return seenOf(sight, sight.tokens.filter(token => !token.separated));
}
