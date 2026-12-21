import { z } from 'zod';
import {
    FOG_DIRECTIONS, MAX_SELECTED_MARKERS, MAP_DOOR_STATES, MAP_UNITS, MAP_WALL_KINDS, MAX_MAP_WALLS, MAP_FOG_BRUSH_MAX, MAP_FOG_BRUSH_MIN, MAP_FOG_MODES, MAP_ICON_KEY_PATTERN, MAX_ERASE_STROKES, MAX_QUESTBOARDS_PER_MAP, MAX_STROKE_POINTS, MAP_MARKER_LABEL_MAX, MAP_MARKER_TYPES, MAP_MARKER_VISIBILITY, MAP_REF_TYPES, MAP_STAMPS, MAP_STAMP_SIZE_MAX, MAP_STAMP_SIZE_MIN, MAP_STROKE_WIDTH_MAX, MAP_STROKE_WIDTH_MIN,
    MAP_SHAPES, MAP_SHAPE_BREADTH_MAX, MAP_SHAPE_BREADTH_MIN,
} from './maps';
import { MAP_PEEK_MODES, MAX_MAP_LIGHTS } from './mapSight';
import { MAX_CREATURE_HIT_POINTS } from './creatures';
import { BODY_SIZES } from './templates/types';
import { SOUND_NAME_MAX, SOUND_RADIUS_MAX, SOUND_RADIUS_MIN } from './sounds';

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

/** Automatische Sicht einer Karte: an/aus, abgetrennte Spieler (sehen nur ihre eigene Sicht). */
export const mapVisionSchema = z.object({
    enabled: z.boolean(),
    separated: z.array(z.string().min(1).max(255)).max(100),
});

/** Antwort von `POST /campaigns/:id/maps/upload`: Original liegt bereit und wird über `uploadId` einer Karte zugeordnet. */
export const mapUploadResponseSchema = z.object({ uploadId: z.string(), width: z.number(), height: z.number(), bytes: z.number() });

/** POST /campaigns/:id/maps – Bild als Original (`uploadId`, bevorzugt) oder Data-URI (`image`, bis 4096 px); eins davon ist Pflicht. */
export const mapCreateSchema = z.object({
    name: z.string().trim().min(1).max(100),
    image: z.string().startsWith('data:image', 'Upload an image.').optional(),
    uploadId: z.uuid().optional(),
    hidden: z.boolean().optional(),
    stampSize: stampSize.optional(),
    /** Mit Kriegsnebel anlegen (alles verdeckt). */
    fog: z.boolean().optional(),
    questBoardIds: questBoardIds.optional(),
}).refine(value => !!value.image || !!value.uploadId, { message: 'Upload an image.', path: ['image'] });

/** PATCH /campaigns/:id/maps/:mapId – nur gesendete Felder ändern sich. */
export const mapUpdateSchema = z.object({
    name: z.string().trim().min(1).max(100).optional(),
    image: z.string().startsWith('data:image').optional(),
    /** Neues Bild als Original (siehe `POST …/maps/upload`). */
    uploadId: z.uuid().optional(),
    hidden: z.boolean().optional(),
    /** Kartensicht für Spieler gesperrt (Karte bleibt in der Liste, lässt sich aber nicht öffnen). */
    locked: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
    stampSize: stampSize.optional(),
    /** Kriegsnebel an/aus. Beim ersten Einschalten ist alles verdeckt, danach gilt der letzte Stand. */
    fog: z.boolean().optional(),
    fogStyle: fogStyleSchema.optional(),
    questBoardIds: questBoardIds.optional(),
    /** Automatische Sicht (nur mit Nebel wirksam) und abgetrennte Spieler (Usernames). */
    vision: mapVisionSchema.optional(),
});

/** PATCH /campaigns/:id/maps/settings – nur der DM. */
export const mapSettingsSchema = z.object({
    playerStamps: z.array(z.enum(MAP_STAMPS)).max(MAP_STAMPS.length).optional(),
});

/** POST /campaigns/:id/maps/:mapId/markers */
export const mapMarkerSchema = z.object({
    /** `player` = Spielerfigur (`ref` = Spieler, Pflicht), `monster` = Monsterfigur (`ref` = `creature` aus der Sammlung, `monster` aus dem Bestiarium oder ohne `ref` mit `label`): nur der DM. */
    type: z.enum(MAP_MARKER_TYPES),
    x: coordinate,
    y: coordinate,
    label: z.string().trim().max(MAP_MARKER_LABEL_MAX).nullish(),
    color: hexColor.nullish(),
    ref: mapRef.nullish(),
    visibility: z.enum(MAP_MARKER_VISIBILITY).optional(),
    /** Schlüssel des Symbols bei `type: icon` (Pflicht), sonst ohne Bedeutung. */
    icon: z.string().regex(MAP_ICON_KEY_PATTERN).nullish(),
    /** Nur DM: alle Spieler dürfen die Markierung verschieben (Spielerfiguren sind immer frei). */
    playersMove: z.boolean().optional(),
    /** Blickrichtung in Grad (0 = rechts, 90 = unten), zählt für die automatische Sicht; null = Standard (nach oben). */
    facing: z.number().min(-360).max(360).nullish(),
    /** Nur DM, nur Spielerfiguren: Sichtweite vorübergehend überschreiben (null = wieder aus der Spielvorlage). */
    sightOverride: z.object({ distance: z.number().min(0).max(100_000), unit: z.enum(MAP_UNITS) }).nullish(),
    /** Nur DM, nur Spieler- und Monsterfiguren: Größe (null = mittel). */
    size: z.enum(BODY_SIZES).nullish(),
    /** Nur DM, nur Spielerfiguren: sieht im Dunkeln normal (z. B. Fackel, wahre Sicht). */
    seesDark: z.boolean().optional(),
    /** Nur DM, nur Spielerfiguren: Dunkelsicht überschreiben (0 = keine, null = wieder aus der Spielvorlage). */
    darkvisionOverride: z.object({ distance: z.number().min(0).max(100_000), unit: z.enum(MAP_UNITS) }).nullish(),
    /** Nur DM, nur Monsterfiguren: eigene Trefferpunkte (Vorrang vor Sammlung und Bestiarium, gelten ab Kampfbeginn). */
    hitPoints: z.number().int().min(1).max(MAX_CREATURE_HIT_POINTS).nullish(),
});

/** PATCH /campaigns/:id/maps/:mapId/markers/:markerId – z. B. nur `x`/`y` (und `facing`) beim Verschieben. */
export const mapMarkerUpdateSchema = mapMarkerSchema.partial();

/** POST /campaigns/:id/maps/:mapId/strokes – Freihand-Strich; `points` = [x1, y1, x2, y2, …] relativ zur Karte (0–1). */
export const mapStrokeSchema = z.object({
    color: hexColor,
    /** Anteil der Kartenbreite; die früheren Stufen gelten weiter. */
    width: z.union([z.number().min(MAP_STROKE_WIDTH_MIN).max(MAP_STROKE_WIDTH_MAX), z.enum(['thin', 'medium', 'thick'])]),
    points: z.array(coordinate).min(4).max(MAX_STROKE_POINTS * 2)
        .refine(points => points.length % 2 === 0, 'Expected pairs of coordinates.'),
    /** Fläche statt Freihand: `points` = [Start x, y, Ende x, y] (siehe `MAP_SHAPES`). */
    shape: z.enum(MAP_SHAPES).nullish(),
    /** Breite des Streifens bei `shape: line` (Anteil der Kartenbreite). */
    breadth: z.number().min(MAP_SHAPE_BREADTH_MIN).max(MAP_SHAPE_BREADTH_MAX).nullish(),
}).refine(input => !input.shape || input.points.length === 4, 'A shape needs exactly a start and an end point.');

/**
 * PATCH /campaigns/:id/maps/:mapId/strokes/:strokeId – verschieben (`points` mit gleicher Anzahl Punkte; jedes Mitglied,
 * solange nicht gesperrt) oder sperren/entsperren (`locked`; Ersteller oder DM).
 */
export const mapStrokeUpdateSchema = z.object({
    points: z.array(coordinate).min(4).max(MAX_STROKE_POINTS * 2).refine(points => points.length % 2 === 0, 'Expected pairs of coordinates.').optional(),
    locked: z.boolean().optional(),
}).refine(input => input.points !== undefined || input.locked !== undefined, 'Nothing to change.');

/** POST /campaigns/:id/maps/:mapId/fog – Pinselstrich (`width` + `points`) oder die ganze Karte (`all`). */
export const mapFogSchema = z.object({
    mode: z.enum(MAP_FOG_MODES),
    all: z.boolean().optional(),
    width: z.number().min(MAP_FOG_BRUSH_MIN).max(MAP_FOG_BRUSH_MAX).optional(),
    points: z.array(coordinate).min(2).max(MAX_STROKE_POINTS * 2).refine(points => points.length % 2 === 0, 'Expected pairs of coordinates.').optional(),
}).refine(input => input.all || (input.width !== undefined && input.points !== undefined), 'Expected a brush stroke or "all".');

/** POST /campaigns/:id/maps/:mapId/strokes/erase – Striche entfernen (jedes Mitglied, auch fremde Striche). */
export const mapStrokeEraseSchema = z.object({ ids: z.array(z.string().min(1).max(255)).min(1).max(MAX_ERASE_STROKES) });

/**
 * POST /campaigns/:id/maps/:mapId/markers/:markerId/drag – Zwischenstand beim Ziehen (wird nicht gespeichert, nur an andere
 * weitergereicht). `connectionId` = eigene Live-Verbindung (bekommt die Nachricht nicht zurück).
 */
export const mapMarkerDragSchema = z.object({
    /** Uhrzeit beim Absender (ms): das Tempo zählt nach ihr, damit gebündelt ankommende Anfragen nicht als zu schnell gelten. */
    at: z.number().optional(),
    connectionId: z.string().min(1).max(64),
    x: coordinate,
    y: coordinate,
    end: z.boolean().optional(),
    /** Weitere gleichzeitig gezogene Markierungen (Mehrfachauswahl). */
    others: z.array(z.object({ markerId: z.string().min(1).max(255), x: coordinate, y: coordinate })).max(MAX_SELECTED_MARKERS).optional(),
});

/**
 * POST /campaigns/:id/maps/:mapId/select – „Ich habe diese Markierung gerade ausgewählt“ (null = nichts mehr), nur über die
 * Live-Verbindung an die anderen (kleines Bild am Token). Der Browser wiederholt es, solange die Auswahl besteht.
 */
export const mapSelectSchema = z.object({
    connectionId: z.string().min(1).max(64),
    markerId: z.string().min(1).max(255).nullable(),
    /** Mehrfachauswahl: alle ausgewählten (`markerId` = zuletzt gewählte). */
    markerIds: z.array(z.string().min(1).max(255)).max(MAX_SELECTED_MARKERS).optional(),
});

/** POST /campaigns/:id/maps/:mapId/doors/:wallId – Tür öffnen/schließen (Spieler: in Reichweite der eigenen Figur), DM auch verschließen und geheim. */
export const mapDoorUpdateSchema = z.object({
    state: z.enum(MAP_DOOR_STATES),
    secret: z.boolean().optional(),
});

/** Maßstab: Breite der ganzen Karte in Einheiten, Seitenverhältnis des Bilds (Breite/Höhe). */
export const mapScaleSchema = z.object({
    unit: z.enum(MAP_UNITS),
    widthUnits: z.number().positive().max(1_000_000),
    aspect: z.number().min(0.05).max(20),
});

/** Raster: Feldgröße in Einheiten, Versatz als Anteil eines Felds (0–1). */
export const mapGridSchema = z.object({
    show: z.boolean(),
    size: z.number().positive().max(100_000),
    offsetX: z.number().min(0).max(1),
    offsetY: z.number().min(0).max(1),
    color: hexColor,
    opacity: z.number().min(0.05).max(1),
});

const wallPoint = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);
/** Kontrollpunkt einer Kurve darf neben der Karte liegen. */
const controlPoint = z.tuple([z.number().min(-1).max(2), z.number().min(-1).max(2)]);

export const mapWallSchema = z.object({
    id: z.string().min(1).max(32),
    kind: z.enum(MAP_WALL_KINDS),
    a: wallPoint,
    b: wallPoint,
    c: controlPoint.optional(),
    height: z.number().min(0).max(100_000).optional(),
    sill: z.number().min(0).max(100_000).optional(),
    door: z.object({ state: z.enum(MAP_DOOR_STATES), secret: z.boolean() }).optional(),
    peek: z.enum(MAP_PEEK_MODES).optional(),
});

/** Radien in Einheiten der Karte (ohne Maßstab Meter). */
export const mapLightSchema = z.object({
    id: z.string().min(1).max(32),
    x: coordinate,
    y: coordinate,
    bright: z.number().min(0).max(100_000),
    dim: z.number().min(0).max(100_000),
    on: z.boolean(),
});

/** PUT /campaigns/:id/maps/:mapId/scene – ersetzt Maßstab, Raster, Licht und alle Wände (nur der DM). Raster nur mit Maßstab. */
export const mapSceneSchema = z.object({
    scale: mapScaleSchema.nullable(),
    grid: mapGridSchema.nullable(),
    walls: z.array(mapWallSchema).max(MAX_MAP_WALLS),
    /** Lichtquellen: beim Speichern aus dem Karteneditor ignoriert (sie bleiben, wie sie sind; siehe `PUT …/lights/:lightId`). */
    lights: z.array(mapLightSchema).max(MAX_MAP_LIGHTS).optional(),
}).refine(scene => !scene.grid || !!scene.scale, 'A grid needs a scale.');

/** PUT /campaigns/:id/maps/:mapId/lights/:lightId – Lichtquelle setzen oder ändern (nur der DM); Radien wie `mapLightSchema`. */
export const mapLightInputSchema = mapLightSchema.omit({ id: true }).refine(light => light.dim >= light.bright, 'Dim light must reach at least as far as bright light.');

/** POST /campaigns/:id/maps/:mapId/markers/:markerId/peek – durch ein Fenster oder über eine Halbwand spähen (null = beenden). */
export const mapPeekSchema = z.object({ wallId: z.string().min(1).max(32).nullable() });

// ----------------------------------------------------------------------------- Antworten

export const mapResponseSchema = z.object({
    id: z.string(),
    name: z.string(),
    /** Signierte Bild-URL (Vorschau: `size=thumb`). */
    image: z.string().nullable(),
    /**
     * Kartenbild in Originalgröße als Kacheln (`mapTiles.ts`); null = noch nicht fertig, dann `image` zeigen. Mit `fogged` sind
     * verdeckte Stellen grau eingerechnet und ganz verdeckte Kacheln gibt es nicht; `image` ist dann nur eine Vorschau.
     */
    tiles: z.object({
        width: z.number(), height: z.number(), size: z.number(), levels: z.number(), fogged: z.boolean(),
        url: z.string().describe('Adresse mit {z}, {x}, {y} und {v} (Zustand des Nebels über der Kachel, ohne Nebel „o“)'),
    }).nullable(),
    hidden: z.boolean(),
    /** Kartensicht gesperrt: Spieler sehen nur Name und Questbretter (kein Bild, keine Kacheln, keine Markierungen). */
    locked: z.boolean(),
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
    /** Maßstab und Raster aus dem Karteneditor (alle Mitglieder); Wände nur über `GET …/scene` (DM). */
    scale: mapScaleSchema.nullable(),
    grid: mapGridSchema.nullable(),
    /** Anzahl Wände (für Spieler immer 0). */
    wallCount: z.number(),
    /** Automatische Sicht; Spieler sehen in `separated` höchstens sich selbst. */
    vision: mapVisionSchema,
    /** Ändert sich, sobald sich die Sicht des Betrachters ändert (Figur bewegt, gedreht, Tür …): Nebel dann neu laden. */
    sightKey: z.string(),
});

export const mapsResponseSchema = z.object({
    maps: z.array(mapResponseSchema),
    playerStamps: z.array(z.enum(MAP_STAMPS)),
});

/** Antwort von `POST /campaigns/:id/maps/:mapId/bring`: wer mitgenommen wurde (Charaktername, sonst Username). */
export const mapBringResponseSchema = z.object({ players: z.array(z.string()) });

export const mapMarkerRefSchema = z.object({
    type: z.enum(MAP_REF_TYPES),
    id: z.string(),
    name: z.string(),
    exists: z.boolean(),
    access: z.boolean(),
    image: z.string().nullish(),
});

const sightValueSchema = z.object({
    distance: z.number(),
    unit: z.enum(MAP_UNITS),
    source: z.enum(['template', 'default', 'override']),
    base: z.object({ distance: z.number(), unit: z.enum(MAP_UNITS), source: z.enum(['template', 'default']) }),
});

export const mapMarkerResponseSchema = z.object({
    id: z.string(),
    mapId: z.string(),
    type: z.enum(MAP_MARKER_TYPES),
    x: z.number(),
    y: z.number(),
    label: z.string().nullable(),
    color: z.string().nullable(),
    /** Symbol bei `type: icon`; bei `type: monster` ohne Bild ein passendes aus dem Namen (`creatureIcon`), sonst null. */
    icon: z.string().nullable(),
    visibility: z.enum(MAP_MARKER_VISIBILITY),
    /** Ersteller (Charaktername, sonst Username) und ob es die eigene Markierung ist. */
    creatorName: z.string(),
    mine: z.boolean(),
    /** Darf der Betrachter die Markierung ändern (DM oder Ersteller)? */
    editable: z.boolean(),
    /** Darf der Betrachter sie verschieben: wer sie ändern darf, dazu alle Spieler bei Spielerfiguren und bei vom DM freigegebenen Markierungen (nur die Position). */
    movable: z.boolean(),
    /** Vom DM für alle Spieler zum Verschieben freigegeben. */
    playersMove: z.boolean(),
    /** Liegt für Spieler unter dem Nebel (Spielerfiguren und alles vom DM); Markierungen von Spielern stehen darüber. */
    underFog: z.boolean(),
    /** Blickrichtung in Grad (nur Spielerfiguren, sonst null; null = Standard). */
    facing: z.number().nullable(),
    /** Größe einer Spieler- oder Monsterfigur (null = mittel). */
    size: z.enum(BODY_SIZES).nullable(),
    /** Nur für den DM an Monsterfiguren: eigene Trefferpunkte, sonst null. */
    hitPoints: z.number().nullable(),
    /**
     * Nur für den DM an Spielerfiguren, sonst null: aktuelle Sichtweite (`distance`/`unit`), woher sie kommt
     * (`template` = Bogen, `default` = Standard 18 m, `override` = vom DM überschrieben) und der Wert ohne Überschreibung (`base`).
     */
    sight: sightValueSchema.nullable(),
    /** Wie `sight`, für die Dunkelsicht (0 = keine). */
    darkvision: sightValueSchema.nullable(),
    /** Nur für den DM an Spielerfiguren (sonst false): sieht im Dunkeln normal. */
    seesDark: z.boolean(),
    /** Wo die Figur gerade spähen kann (Stelle am Fenster bzw. an der Halbwand): Spieler nur an der eigenen, DM an allen Spielerfiguren. */
    peeks: z.array(z.object({ wallId: z.string(), x: z.number(), y: z.number(), active: z.boolean() })),
    /** Verweis `creature` (Monstersammlung): Spieler bekommen nur das Bild, `id` ist leer und `name` die Beschriftung. */
    ref: mapMarkerRefSchema.nullable(),
    updatedAt: z.number(),
});

export const mapStrokeResponseSchema = z.object({
    id: z.string(),
    mapId: z.string(),
    color: z.string(),
    width: z.number(),
    points: z.array(z.number()),
    shape: z.enum(MAP_SHAPES).nullable(),
    breadth: z.number().nullable(),
    /** Ersteller (Charaktername, sonst Username) und ob es der eigene Strich ist. */
    creatorName: z.string(),
    mine: z.boolean(),
    /** Gesperrt: lässt sich weder verschieben noch radieren, bis Ersteller oder DM entsperren. */
    locked: z.boolean(),
    createdAt: z.number(),
});

/**
 * Form des Nebels: PNG als Data-URI, Deckkraft = Nebel.
 * - DM: `image` = Nebel bzw. Sichtbar (durchsichtig), dazu die Ebenen `explored` und `locked` (Deckkraft = gesetzt).
 * - Spieler: `image` = was für sie Nebel ist (nie Gesehenes und Gesperrtes); `dim` = erkundet, aber gerade nicht sichtbar
 *   (Markierungen fehlen dort), null = nichts abgedunkelt.
 */
export const mapFogResponseSchema = z.object({
    version: z.number(),
    image: z.string(),
    explored: z.string().nullish(),
    locked: z.string().nullish(),
    dim: z.string().nullish(),
    /** DM: Ebene „dunkel“ (Licht). */
    dark: z.string().nullish(),
    /** Spieler: dunkle Bereiche ohne Farben (nur Dunkelsicht, nicht beleuchtet) und vom Licht warm hervorgehobene. */
    gray: z.string().nullish(),
    gold: z.string().nullish(),
    /** Sicht, für die `dim` gilt (wie `sightKey` der Karte). */
    sightKey: z.string().optional(),
});

/** GET /campaigns/:id/maps/:mapId/vision – Sichtflächen (nur DM): je Spielerfigur ein Vieleck (Kartenkoordinaten, flach). */
export const mapVisionResponseSchema = z.object({
    enabled: z.boolean(),
    tokens: z.array(z.object({ markerId: z.string(), username: z.string(), separated: z.boolean(), polygon: z.array(z.number()) })),
    /** Bild (WebP als Data-URI, Deckkraft = zu sehen), sobald Höhen, Dunkelheit oder Spähen mitspielen; `polygon` ist dann nur der Umriss. */
    seen: z.string().nullish(),
});

/** GET /campaigns/:id/maps/:mapId/lighting – Lichtquellen und wie hell sie die dunklen Bereiche machen (nur DM). */
export const mapLightingResponseSchema = z.object({
    lights: z.array(mapLightSchema),
    /** Bild (WebP als Data-URI): Deckkraft = Licht in dunklen Bereichen; null = nichts beleuchtet. */
    lit: z.string().nullable(),
});
export type MapLighting = z.output<typeof mapLightingResponseSchema>;
export type MapLightInput = z.input<typeof mapLightInputSchema>;

/** GET /campaigns/:id/maps/:mapId/doors – Türen, die der Betrachter sieht (Spieler: keine geheimen, keine im Nebel). */
export const mapDoorResponseSchema = z.object({
    id: z.string(),
    a: z.tuple([z.number(), z.number()]),
    b: z.tuple([z.number(), z.number()]),
    c: z.tuple([z.number(), z.number()]).nullable(),
    state: z.enum(MAP_DOOR_STATES),
    secret: z.boolean(),
});
export type MapDoor = z.output<typeof mapDoorResponseSchema>;

export type MapSceneInput = z.input<typeof mapSceneSchema>;
export type MapFog = z.output<typeof mapFogResponseSchema>;
export type MapFogInput = z.input<typeof mapFogSchema>;
export type MapInfo = z.output<typeof mapResponseSchema>;
export type MapsResponse = z.output<typeof mapsResponseSchema>;
export type MapMarker = z.output<typeof mapMarkerResponseSchema>;
export type MapMarkerInput = z.input<typeof mapMarkerSchema>;
export type MapMarkerUpdate = z.input<typeof mapMarkerUpdateSchema>;
export type MapStroke = z.output<typeof mapStrokeResponseSchema>;
export type MapStrokeInput = z.input<typeof mapStrokeSchema>;
export type MapStrokeUpdate = z.input<typeof mapStrokeUpdateSchema>;
export type MapMarkerSight = NonNullable<MapMarker['sight']>;
export type MapVisionInfo = z.output<typeof mapVisionResponseSchema>;

// ----------------------------------------------------------------------------- Soundboard & Geräuschquellen (sounds.ts)

const soundVolume = z.number().min(0).max(1);
const soundRadius = z.number().min(SOUND_RADIUS_MIN).max(SOUND_RADIUS_MAX);

/** POST /campaigns/:id/sounds – Audiodatei als Data-URI (nur DM). `durationMs` misst der Browser vor dem Hochladen. */
export const soundCreateSchema = z.object({
    name: z.string().trim().min(1).max(SOUND_NAME_MAX),
    file: z.string().startsWith('data:', 'Upload an audio file.'),
    durationMs: z.number().int().min(0).max(24 * 3_600_000).nullish(),
    volume: soundVolume.optional(),
    loop: z.boolean().optional(),
});

/** PATCH /campaigns/:id/sounds/:soundId */
export const soundUpdateSchema = z.object({
    name: z.string().trim().min(1).max(SOUND_NAME_MAX).optional(),
    volume: soundVolume.optional(),
    loop: z.boolean().optional(),
});

/** POST /campaigns/:id/sounds/:soundId/play – für alle abspielen (ohne Ort). Ohne Angaben: Standard des Sounds. */
export const soundPlaySchema = z.object({ volume: soundVolume.optional(), loop: z.boolean().optional() });

/** POST /campaigns/:id/sounds/stop – eine Wiedergabe beenden, sonst alle (`all` beendet auch alle Geräuschquellen). */
export const soundStopSchema = z.object({ playbackId: z.string().max(255).optional(), all: z.boolean().optional() });

/** POST /campaigns/:id/maps/:mapId/sound-emitters */
export const soundEmitterSchema = z.object({
    soundId: z.string().min(1).max(255),
    x: coordinate,
    y: coordinate,
    label: z.string().trim().max(MAP_MARKER_LABEL_MAX).nullish(),
    radius: soundRadius.optional(),
    volume: soundVolume.optional(),
    loop: z.boolean().optional(),
    playing: z.boolean().optional(),
});

/** PATCH …/sound-emitters/:emitterId – `playing: true` startet neu (auch wenn er schon lief). */
export const soundEmitterUpdateSchema = soundEmitterSchema.partial();

export const soundResponseSchema = z.object({
    id: z.string(),
    name: z.string(),
    /** Signierte URL der Datei (gilt wie Bild-URLs 24–48 h). */
    url: z.string(),
    mime: z.string(),
    sizeBytes: z.number(),
    durationMs: z.number().nullable(),
    volume: z.number(),
    loop: z.boolean(),
});

export const soundPlaybackSchema = z.object({
    id: z.string(),
    soundId: z.string(),
    name: z.string(),
    url: z.string(),
    loop: z.boolean(),
    volume: z.number(),
    durationMs: z.number().nullable(),
    startedAt: z.number(),
});

export const soundEmitterResponseSchema = z.object({
    id: z.string(),
    mapId: z.string(),
    soundId: z.string(),
    /** Name des Sounds (Spieler sehen ihn nicht, nur `label`). */
    soundName: z.string().nullable(),
    url: z.string().nullable(),
    x: z.number(),
    y: z.number(),
    label: z.string().nullable(),
    radius: z.number(),
    volume: z.number(),
    loop: z.boolean(),
    durationMs: z.number().nullable(),
    playing: z.boolean(),
    startedAt: z.number().nullable(),
});

/** GET /campaigns/:id/sounds – Bibliothek (nur DM, Spieler: leer), laufende Wiedergaben, Geräuschquellen (Spieler: nur laufende). */
export const soundStateSchema = z.object({
    now: z.number(),
    sounds: z.array(soundResponseSchema),
    usedBytes: z.number(),
    playbacks: z.array(soundPlaybackSchema),
    emitters: z.array(soundEmitterResponseSchema),
});

export type SoundInfo = z.output<typeof soundResponseSchema>;
export type SoundPlayback = z.output<typeof soundPlaybackSchema>;
export type SoundEmitter = z.output<typeof soundEmitterResponseSchema>;
export type SoundState = z.output<typeof soundStateSchema>;
