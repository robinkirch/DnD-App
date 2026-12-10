import { z } from 'zod';
import {
    FOG_DIRECTIONS, MAP_FOG_BRUSH_MAX, MAP_FOG_BRUSH_MIN, MAP_FOG_MODES, MAP_ICON_KEY_PATTERN, MAX_ERASE_STROKES, MAX_QUESTBOARDS_PER_MAP, MAX_STROKE_POINTS, MAP_MARKER_LABEL_MAX, MAP_MARKER_TYPES, MAP_MARKER_VISIBILITY, MAP_REF_TYPES, MAP_STAMPS, MAP_STAMP_SIZE_MAX, MAP_STAMP_SIZE_MIN, MAP_STROKE_WIDTH_KEYS, type MapStrokeWidth,
} from './maps';

/** API-Schemas der Karten (über `@tavern/shared/schemas`). Fachliche Regeln: `maps.ts`. */

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'Expected a color like #8a1c2b.');
const coordinate = z.number().min(0).max(1);
const mapRef = z.object({ type: z.enum(MAP_REF_TYPES), id: z.string().min(1).max(255) });
/** Verknüpfte Questbretter einer Karte (ersetzt die bisherigen; leer = keine). */
const questBoardIds = z.array(z.string().min(1).max(255)).max(MAX_QUESTBOARDS_PER_MAP);

/** Stempelgröße als Anteil der Kartenbreite; null = feste Größe am Bildschirm. */
const stampSize = z.number().min(MAP_STAMP_SIZE_MIN).max(MAP_STAMP_SIZE_MAX).nullable();

/** Aussehen des Nebels für Spieler. */
export const fogStyleSchema = z.object({
    hue: z.number().min(0).max(360),
    saturation: z.number().min(0).max(100),
    lightness: z.number().min(8).max(85),
    direction: z.literal(FOG_DIRECTIONS),
    softness: z.number().min(0.2).max(1),
});

/** POST /campaigns/:id/maps – Bild als Data-URI (Pflicht). */
export const mapCreateSchema = z.object({
    name: z.string().trim().min(1).max(100),
    image: z.string().startsWith('data:image', 'Upload an image.'),
    hidden: z.boolean().optional(),
    stampSize: stampSize.optional(),
    /** Mit Kriegsnebel anlegen (alles verdeckt). */
    fog: z.boolean().optional(),
    questBoardIds: questBoardIds.optional(),
});

/** PATCH /campaigns/:id/maps/:mapId – nur gesendete Felder ändern sich. */
export const mapUpdateSchema = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    image: z.string().startsWith('data:image').optional(),
    hidden: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
    stampSize: stampSize.optional(),
    /** Kriegsnebel an/aus. Beim ersten Einschalten ist alles verdeckt, danach gilt der letzte Stand. */
    fog: z.boolean().optional(),
    fogStyle: fogStyleSchema.optional(),
    questBoardIds: questBoardIds.optional(),
});

/** PATCH /campaigns/:id/maps/settings – nur der DM. */
export const mapSettingsSchema = z.object({
    highlightedMapId: z.string().max(255).nullable().optional(),
    playerStamps: z.array(z.enum(MAP_STAMPS)).max(MAP_STAMPS.length).optional(),
});

/** POST /campaigns/:id/maps/:mapId/markers */
export const mapMarkerSchema = z.object({
    /** `player` = Spielerfigur: nur der DM, `ref` muss auf einen Spieler zeigen. */
    type: z.enum(MAP_MARKER_TYPES),
    x: coordinate,
    y: coordinate,
    label: z.string().trim().max(MAP_MARKER_LABEL_MAX).nullish(),
    color: hexColor.nullish(),
    ref: mapRef.nullish(),
    visibility: z.enum(MAP_MARKER_VISIBILITY).optional(),
    /** Schlüssel des Symbols bei `type: icon` (Pflicht), sonst ohne Bedeutung. */
    icon: z.string().regex(MAP_ICON_KEY_PATTERN).nullish(),
});

/** PATCH /campaigns/:id/maps/:mapId/markers/:markerId – z. B. nur `x`/`y` beim Verschieben. */
export const mapMarkerUpdateSchema = mapMarkerSchema.partial();

/** POST /campaigns/:id/maps/:mapId/strokes – Freihand-Strich; `points` = [x1, y1, x2, y2, …] relativ zur Karte (0–1). */
export const mapStrokeSchema = z.object({
    color: hexColor,
    width: z.enum(MAP_STROKE_WIDTH_KEYS as [MapStrokeWidth, ...MapStrokeWidth[]]),
    points: z.array(coordinate).min(4).max(MAX_STROKE_POINTS * 2)
        .refine(points => points.length % 2 === 0, 'Expected pairs of coordinates.'),
});

/** POST /campaigns/:id/maps/:mapId/fog – Pinselstrich (`width` + `points`) oder die ganze Karte (`all`). */
export const mapFogSchema = z.object({
    mode: z.enum(MAP_FOG_MODES),
    all: z.boolean().optional(),
    width: z.number().min(MAP_FOG_BRUSH_MIN).max(MAP_FOG_BRUSH_MAX).optional(),
    points: z.array(coordinate).min(2).max(MAX_STROKE_POINTS * 2).refine(points => points.length % 2 === 0, 'Expected pairs of coordinates.').optional(),
}).refine(input => input.all || (input.width !== undefined && input.points !== undefined), 'Expected a brush stroke or "all".');

/** POST /campaigns/:id/maps/:mapId/strokes/erase – Striche entfernen (jedes Mitglied, auch fremde Striche). */
export const mapStrokeEraseSchema = z.object({ ids: z.array(z.string().min(1).max(255)).min(1).max(MAX_ERASE_STROKES) });

/** PUT /campaigns/:id/maps/presence – welche Karte der Nutzer gerade ansieht (null = keine). */
export const mapPresenceSchema = z.object({ mapId: z.string().max(255).nullable() });

// ----------------------------------------------------------------------------- Antworten

export const mapResponseSchema = z.object({
    id: z.string(),
    name: z.string(),
    /** Signierte Bild-URL (Vorschau: `size=thumb`). */
    image: z.string().nullable(),
    hidden: z.boolean(),
    sortOrder: z.number(),
    /** Stempelgröße als Anteil der Kartenbreite; null = feste Größe am Bildschirm. */
    stampSize: z.number().nullable(),
    /** Kriegsnebel an; `fogVersion` steigt mit jeder Änderung. Für Spieler ist der Nebel schon in `image` eingerechnet. */
    fog: z.boolean(),
    fogVersion: z.number(),
    fogStyle: fogStyleSchema,
    markerCount: z.number(),
    /** Verknüpfte Questbretter (Aufträge daraus lassen sich auf der Karte markieren). */
    questBoardIds: z.array(z.string()),
    /** Quests, die auf dieser Karte markiert sind (nur für den Betrachter sichtbare Markierungen). */
    questIds: z.array(z.string()),
});

export const mapsResponseSchema = z.object({
    maps: z.array(mapResponseSchema),
    highlightedMapId: z.string().nullable(),
    playerStamps: z.array(z.enum(MAP_STAMPS)),
});

export const mapMarkerRefSchema = z.object({
    type: z.enum(MAP_REF_TYPES),
    id: z.string(),
    name: z.string(),
    exists: z.boolean(),
    access: z.boolean(),
    image: z.string().nullish(),
});

export const mapMarkerResponseSchema = z.object({
    id: z.string(),
    mapId: z.string(),
    type: z.enum(MAP_MARKER_TYPES),
    x: z.number(),
    y: z.number(),
    label: z.string().nullable(),
    color: z.string().nullable(),
    /** Symbol bei `type: icon`, sonst null. */
    icon: z.string().nullable(),
    visibility: z.enum(MAP_MARKER_VISIBILITY),
    /** Ersteller (Charaktername, sonst Username) und ob es die eigene Markierung ist. */
    creatorName: z.string(),
    mine: z.boolean(),
    /** Darf der Betrachter die Markierung ändern (DM oder Ersteller)? */
    editable: z.boolean(),
    /** Liegt für Spieler unter dem Nebel (Spielerfiguren und alles vom DM); Markierungen von Spielern stehen darüber. */
    underFog: z.boolean(),
    ref: mapMarkerRefSchema.nullable(),
    updatedAt: z.number(),
});

export const mapStrokeResponseSchema = z.object({
    id: z.string(),
    mapId: z.string(),
    color: z.string(),
    width: z.enum(MAP_STROKE_WIDTH_KEYS as [MapStrokeWidth, ...MapStrokeWidth[]]),
    points: z.array(z.number()),
    /** Ersteller (Charaktername, sonst Username) und ob es der eigene Strich ist. */
    creatorName: z.string(),
    mine: z.boolean(),
    createdAt: z.number(),
});

export const mapPresenceResponseSchema = z.array(z.object({
    username: z.string(),
    name: z.string(),
    image: z.string().nullable(),
    mapId: z.string(),
    isDm: z.boolean(),
}));

/** Form des Nebels: PNG als Data-URI, Deckkraft = Nebel. */
export const mapFogResponseSchema = z.object({ version: z.number(), image: z.string() });

export type MapFog = z.output<typeof mapFogResponseSchema>;
export type MapFogInput = z.input<typeof mapFogSchema>;
export type MapInfo = z.output<typeof mapResponseSchema>;
export type MapsResponse = z.output<typeof mapsResponseSchema>;
export type MapMarker = z.output<typeof mapMarkerResponseSchema>;
export type MapMarkerInput = z.input<typeof mapMarkerSchema>;
export type MapMarkerUpdate = z.input<typeof mapMarkerUpdateSchema>;
export type MapStroke = z.output<typeof mapStrokeResponseSchema>;
export type MapStrokeInput = z.input<typeof mapStrokeSchema>;
export type MapPresenceEntry = z.output<typeof mapPresenceResponseSchema>[number];
