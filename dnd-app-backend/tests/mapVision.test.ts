import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import {
    doorSamples, eyeHeight, lightLevel, litAreas, normalizeMapVision, peekEye, peekSpots, pointInPolygon, sightPolygon, sightRange, sightScene, tokenView, viewSees,
    type LitArea, type MapScale, type MapWall, type SightArea, type SightInput, type TokenView,
} from '@tavern/shared';
import { fakeDb } from './fakeDb';

vi.mock('../src/services/images', () => ({ storage: { read: vi.fn(), put: vi.fn() }, removeImage: vi.fn() }));
const { applyFogLayers, dimPng, exploreFog, flushFog, fogVersionOf, fogView, litImage, loadFog, playerFogPng, shadeImages } = await import('../src/services/mapFog');
const { seenLayers } = await import('../src/services/sightRaster');
const { clearDragPositions, mapSight, setDragPosition } = await import('../src/services/mapVision');

const wall = (kind: MapWall['kind'], extra: Partial<MapWall> = {}): MapWall => ({ id: 'w', kind, a: [0.6, 0.3], b: [0.6, 0.7], ...extra });
const sees = (walls: MapWall[], x: number, y: number, facing = 0) =>
    pointInPolygon(x, y, sightPolygon([0.5, 0.5], facing, 0.2, sightScene({ scale: null, walls }, 1).solid, 1));
/** Vielecke als Sicht ohne Schatten und Licht. */
const seenOf = (...polygons: number[][]) => ({
    aspect: 1, lit: [],
    views: polygons.map((polygon): TokenView => ({ sight: { polygon, holes: [], eye: { x: 0, y: 0, height: 1.6 }, obstacles: [] }, darkvision: null, seesDark: false })),
});

describe('Sichtfläche einer Figur', () => {
    it('Kegel nach vorn bis zur Sichtweite, rundum ein Drittel davon', () => {
        expect(sees([], 0.68, 0.5)).toBe(true);      // vorn, fast volle Weite
        expect(sees([], 0.45, 0.5)).toBe(true);      // hinten, innerhalb des Drittels
        expect(sees([], 0.4, 0.5)).toBe(false);      // hinten, außerhalb des Drittels
        expect(sees([], 0.5, 0.68, 90)).toBe(true);  // nach unten gedreht
        expect(sees([], 0.68, 0.5, 90)).toBe(false);
    });

    it('Wände und geschlossene Türen begrenzen die Sichtfläche, Halbwände, Fenster und offene Türen nicht', () => {
        expect(sees([wall('wall')], 0.65, 0.5)).toBe(false);
        expect(sees([wall('door', { door: { state: 'closed', secret: false } })], 0.65, 0.5)).toBe(false);
        expect(sees([wall('door', { door: { state: 'locked', secret: true } })], 0.65, 0.5)).toBe(false);
        expect(sees([wall('door', { door: { state: 'open', secret: false } })], 0.65, 0.5)).toBe(true);
        expect(sees([wall('window')], 0.65, 0.5)).toBe(true);
        expect(sees([wall('low')], 0.65, 0.5)).toBe(true);
        // Vor der Wand bleibt alles sichtbar
        expect(sees([wall('wall')], 0.58, 0.5)).toBe(true);
    });

    it('Sichtweite in Einheiten der Karte, ohne Maßstab ein fester Anteil', () => {
        expect(sightRange({ unit: 'm', widthUnits: 90, aspect: 1 }, 18, 'm')).toBeCloseTo(0.2);
        expect(sightRange({ unit: 'ft', widthUnits: 300, aspect: 1 }, 60, 'ft')).toBeCloseTo(0.2);
        expect(sightRange(null, 18, 'm')).toBe(0.2);
    });

    it('Einstellungen werden bereinigt', () => {
        expect(normalizeMapVision(null)).toEqual({ enabled: false, separated: [] });
        expect(normalizeMapVision({ enabled: true, separated: ['a', 'a', 3, ''] })).toEqual({ enabled: true, separated: ['a'] });
    });
});

/** Nebel-Zeile in einer Fake-DB; Änderungen landen wieder in `row`. */
async function fogRow() {
    const mask = await sharp({ create: { width: 100, height: 100, channels: 4, background: { r: 107, g: 110, b: 116, alpha: 1 } } }).png().toBuffer();
    const row: Record<string, unknown> = { mask: mask.toString('base64'), explored: null, locked: null, version: 1 };
    const db = fakeDb([
        [/FROM MapFog WHERE mapId = \?/, () => [row]],
        [/UPDATE MapFog SET mask = \?, version = \?, explored = \?, locked = \?/, (p: unknown[]) => {
            Object.assign(row, { mask: p[0], version: p[1], explored: p[2], locked: p[3] });
            return { affectedRows: 1 };
        }],
        [/UPDATE MapFog SET explored = \?, version = \?/, (p: unknown[]) => { Object.assign(row, { explored: p[0], version: p[1] }); return { affectedRows: 1 }; }],
    ]);
    return { db, row };
}

const alphaOfState = async (db: any) => {
    const state = (await loadFog(db, 'm1'))!;
    const { data: mask, info } = await sharp(state.mask).ensureAlpha().extractChannel(3).raw().toBuffer({ resolveWithObject: true });
    const layer = async (png: Buffer | null) => (png ? sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer() : null);
    return { state, alpha: { version: state.version, width: info.width, height: info.height, mask, explored: await layer(state.explored), locked: await layer(state.locked) } };
};

describe('Nebel-Ebenen', () => {
    it('Erkundet: Karte zu sehen, Markierungen nicht; sichtbar: alles; gesperrt: Nebel trotz Sicht', async () => {
        const { db } = await fogRow();
        let { state } = await alphaOfState(db);
        let layers = await applyFogLayers(state, { mode: 'explore', width: 0.2, points: [0.2, 0.2] });
        layers = await applyFogLayers(layers, { mode: 'reveal', width: 0.2, points: [0.5, 0.5] });
        layers = await applyFogLayers(layers, { mode: 'lock', width: 0.2, points: [0.8, 0.8] });
        const decoded = async (png: Buffer | null) => (png ? sharp(png).ensureAlpha().extractChannel(3).raw().toBuffer() : null);
        const alpha = { version: 2, width: 100, height: 100, mask: (await decoded(layers.mask))!, explored: await decoded(layers.explored), locked: await decoded(layers.locked) };
        const sightOverLock = [[0.7, 0.7, 0.9, 0.7, 0.9, 0.9, 0.7, 0.9]];
        const view = fogView(alpha, seenOf(...sightOverLock));
        expect([view.fogged(0.2, 0.2), view.visible(0.2, 0.2)]).toEqual([false, false]); // erkundet
        expect([view.fogged(0.5, 0.5), view.visible(0.5, 0.5)]).toEqual([false, true]);  // sichtbar
        expect([view.fogged(0.8, 0.8), view.visible(0.8, 0.8)]).toEqual([true, false]);  // gesperrt, obwohl in Sicht
        expect([view.fogged(0.71, 0.71), view.visible(0.71, 0.71)]).toEqual([false, true]); // in Sicht, nicht gesperrt
        expect([view.fogged(0.2, 0.8), view.visible(0.2, 0.8)]).toEqual([true, false]);  // Nebel

        // Spieler: Nebel nur, wo nie gesehen oder gesperrt; abgedunkelt das nur Erkundete
        state = { ...state, ...layers };
        const fog = await sharp(await playerFogPng(state)).ensureAlpha().extractChannel(3).raw().toBuffer();
        expect([fog[20 * 100 + 20], fog[50 * 100 + 50], fog[80 * 100 + 80], fog[20 * 100 + 80]]).toEqual([0, 0, 255, 255]);
        const dim = await sharp((await dimPng(state, seenOf()))!).ensureAlpha().extractChannel(3).raw().toBuffer();
        expect([dim[20 * 100 + 20], dim[50 * 100 + 50]]).toEqual([255, 0]);
        const dimInSight = await dimPng(state, seenOf([0.05, 0.05, 0.35, 0.05, 0.35, 0.35, 0.05, 0.35]));
        expect(dimInSight).toBeNull();
    });

    it('Gesehenes wird erkundet, nur bei Neuem gespeichert, nie in Gesperrtem', async () => {
        const { db, row } = await fogRow();
        const square = [0.4, 0.4, 0.6, 0.4, 0.6, 0.6, 0.4, 0.6];
        const first = await exploreFog(db as any, 'm1', seenOf(square));
        expect(first?.version).toBe(2);
        expect(await exploreFog(db as any, 'm1', seenOf(square))).toBeNull();
        // Gilt sofort, gespeichert wird kurz danach bzw. auf Wunsch
        expect([row.version, fogVersionOf('m1', row.version as number)]).toEqual([1, 2]);
        await flushFog('m1');
        expect(row.version).toBe(2);
        const { alpha } = await alphaOfState(db);
        const view = fogView(alpha);
        expect(view.fogged(0.5, 0.5)).toBe(false);
        expect(view.visible(0.5, 0.5)).toBe(false); // erkundet, aber ohne Sicht nicht sichtbar
        expect(view.fogged(0.2, 0.2)).toBe(true);
    });
});

describe('Türen am Rand der Sicht', () => {
    it('eine geschlossene Tür begrenzt die Sicht und gilt trotzdem als gesehen (Prüfpunkte neben der Tür)', () => {
        const door = wall('door', { door: { state: 'closed', secret: false } });
        const polygon = sightPolygon([0.5, 0.5], 0, 0.2, sightScene({ scale: null, walls: [door] }, 1).solid, 1);
        const width = 200, height = 200;
        const full = Buffer.alloc(width * height, 255);
        const view = fogView({ version: 1, width, height, mask: full, explored: null, locked: null, dark: null }, seenOf(polygon));
        const samples = doorSamples(door, 1);
        expect(samples).toHaveLength(9);
        expect(samples.some(([x, y]) => !view.fogged(x, y))).toBe(true);
        // Ganz ohne Sicht bleibt sie im Nebel
        const blind = fogView({ version: 1, width, height, mask: full, explored: null, locked: null, dark: null });
        expect(samples.some(([x, y]) => !blind.fogged(x, y))).toBe(false);
    });

    it('Prüfpunkte gebogener Türen liegen auf der Kurve', () => {
        const [mid] = doorSamples({ a: [0, 0], b: [1, 0], c: [0.5, 1] }, 1);
        expect(mid[0]).toBeCloseTo(0.5);
        expect(mid[1]).toBeCloseTo(0.5);
    });
});

const TOKEN = { type: 'player', refType: 'user', visibility: 'all' };
describe('Sicht beim Ziehen', () => {
    it('mapSight nutzt die angenommene Zwischenlage, bis sie gelöscht wird', async () => {
        const db = fakeDb([
            [/SELECT scene FROM Maps/, [{ scene: JSON.stringify({ scale: null, grid: null, walls: [] }) }]],
            [/FROM MapMarkers WHERE mapId = \? AND campaignId = \?/, [{ ...TOKEN, id: 't1', x: 0.1, y: 0.1, facing: 0, refId: 'anna', sightOverride: null }]],
        ]);
        const ctx = { pool: db, campaignId: 'c1', grimoireId: 'g1' } as any;
        const map = { id: 'm-drag', fog: 1, vision: JSON.stringify({ enabled: true }) } as any;
        const center = (polygon: number[]) => pointInPolygon(0.1, 0.1, polygon);
        expect(center((await mapSight(ctx, map, 1)).tokens[0].views[0].sight.polygon)).toBe(true);
        setDragPosition('m-drag', 't1', { x: 0.8, y: 0.8, facing: 180 });
        const moved = (await mapSight(ctx, map, 1)).tokens[0].views[0].sight.polygon;
        expect(center(moved)).toBe(false);
        expect(pointInPolygon(0.7, 0.8, moved)).toBe(true);           // Blick nach links
        setDragPosition('m-drag', 't1', { x: 0.8, y: 0.7 });           // ohne neue Richtung bleibt 180°
        expect(pointInPolygon(0.7, 0.7, (await mapSight(ctx, map, 1)).tokens[0].views[0].sight.polygon)).toBe(true);
        clearDragPositions('m-drag', ['t1']);
        expect(center((await mapSight(ctx, map, 1)).tokens[0].views[0].sight.polygon)).toBe(true);
    });

    it('eingefrorene Sicht (zu schnell gezogen) bleibt an sightX/sightY, ein neues Ziehen geht vor', async () => {
        const db = fakeDb([
            [/SELECT scene FROM Maps/, [{ scene: JSON.stringify({ scale: null, grid: null, walls: [] }) }]],
            [/FROM MapMarkers WHERE mapId = \? AND campaignId = \?/,
                [{ ...TOKEN, id: 't2', x: 0.9, y: 0.9, facing: 0, refId: 'anna', sightOverride: null, sightX: 0.1, sightY: 0.1, sightFacing: 0 }]],
        ]);
        const ctx = { pool: db, campaignId: 'c1', grimoireId: 'g1' } as any;
        const map = { id: 'm-frozen', fog: 1, vision: JSON.stringify({ enabled: true }) } as any;
        const polygon = async () => (await mapSight(ctx, map, 1)).tokens[0].views[0].sight.polygon;
        expect(pointInPolygon(0.15, 0.1, await polygon())).toBe(true);    // Sicht an der eingefrorenen Lage
        expect(pointInPolygon(0.9, 0.9, await polygon())).toBe(false);    // nicht an der echten
        setDragPosition('m-frozen', 't2', { x: 0.5, y: 0.5 });
        expect(pointInPolygon(0.55, 0.5, await polygon())).toBe(true);    // normales Ziehen löst sie
        clearDragPositions('m-frozen', ['t2']);
    });

    it('vom DM in den Nebel gestellte Figur hat keine Sicht, bis sie wieder gezogen wird', async () => {
        const db = fakeDb([
            [/SELECT scene FROM Maps/, [{ scene: JSON.stringify({ scale: null, grid: null, walls: [] }) }]],
            [/FROM MapMarkers WHERE mapId = \? AND campaignId = \?/,
                [{ ...TOKEN, id: 't3', x: 0.5, y: 0.5, facing: 0, refId: 'anna', sightOverride: null, sightX: null, sightY: null, sightFacing: null, sightOff: 1 }]],
        ]);
        const ctx = { pool: db, campaignId: 'c1', grimoireId: 'g1' } as any;
        const map = { id: 'm-off', fog: 1, vision: JSON.stringify({ enabled: true }) } as any;
        expect((await mapSight(ctx, map, 1)).tokens).toHaveLength(0);
        setDragPosition('m-off', 't3', { x: 0.5, y: 0.5 });
        expect((await mapSight(ctx, map, 1)).tokens).toHaveLength(1);
        clearDragPositions('m-off', ['t3']);
    });
});

// ----------------------------------------------------------------------------- Höhen, Dunkelheit, Licht, Spähen

/** Karte 100 m breit: 0,01 = 1 m. */
const SCALE: MapScale = { unit: 'm', widthUnits: 100, aspect: 1 };
const look = (walls: MapWall[], input: Partial<SightInput> = {}) =>
    tokenView({ x: 0.5, y: 0.5, facing: 0, range: 0.3, darkvision: 0, seesDark: false, eye: eyeHeight('medium'), ...input }, sightScene({ scale: SCALE, walls }, 1));
/** Sieht die Figur die Stelle (y = 0,5)? */
const see = (view: TokenView, x: number, height = 0, { dark = false, lit = [] as LitArea[], y = 0.5 } = {}) => viewSees(view, lit, x, y, height, dark, 1);
/** Wand quer zur Blickrichtung, 2 m vor der Figur. */
const across = (kind: MapWall['kind'], extra: Partial<MapWall> = {}): MapWall => ({ id: 'w', kind, a: [0.52, 0.3], b: [0.52, 0.7], ...extra });

describe('Höhe von Wänden', () => {
    it('Halbwand: der Boden dahinter ist ein Stück verdeckt, weiter hinten wieder zu sehen', () => {
        const view = look([across('low')]);                 // Auge 1,62 m, Wand 1 m → Schatten bis zum 2,6-fachen Abstand
        expect([see(view, 0.51), see(view, 0.54), see(view, 0.56)]).toEqual([true, false, true]);
        // Wer dahinter steht, ragt heraus; eine winzige Figur nicht
        expect([see(view, 0.53, 1.8), see(view, 0.53, 0.5)]).toEqual([true, false]);
    });

    it('kleine Figuren sehen nicht über die Wand, fliegende und große weiter', () => {
        expect(see(look([across('low')], { eye: eyeHeight('small') }), 0.7)).toBe(false);
        expect(see(look([across('low')], { eye: eyeHeight('small') }), 0.53, 1.8)).toBe(true);
        expect(see(look([across('low')], { eye: eyeHeight('huge') }), 0.53)).toBe(true);
        expect(see(look([across('low')], { eye: eyeHeight('medium', true) }), 0.53)).toBe(true);
    });

    it('eine Wand mit eingetragener Höhe ist zu überblicken, ohne Höhe nie', () => {
        const giant = { eye: eyeHeight('gargantuan') };
        expect(see(look([across('wall', { height: 3 })], giant), 0.6)).toBe(true);
        expect(see(look([across('wall')], giant), 0.6)).toBe(false);
        expect(see(look([across('wall', { height: 3 })]), 0.6)).toBe(false);
        // Ein Riese dahinter ragt über die Wand
        expect(see(look([across('wall', { height: 2 })]), 0.53, 9)).toBe(true);
    });

    it('Fenster: Brüstung verdeckt den Boden dahinter, der Sturz alles Höhere', () => {
        const view = look([across('window')]);
        expect([see(view, 0.53), see(view, 0.6), see(view, 0.53, 1.8)]).toEqual([false, true, true]);
        // Von weit oben schaut man nur auf den Boden nah am Fenster
        const above = look([across('window')], { eye: 5 });
        expect([see(above, 0.53), see(above, 0.6)]).toEqual([true, false]);
    });

    it('Höhen zählen in der Einheit der Karte', () => {
        const feet = sightScene({ scale: { unit: 'ft', widthUnits: 328, aspect: 1 }, walls: [across('wall', { height: 3 })] }, 1);
        expect(feet.obstacles[0].low).toBeCloseTo(0.914, 2);
    });
});

describe('Dunkelheit, Licht und Dunkelsicht', () => {
    const scene = (walls: MapWall[] = []) => sightScene({ scale: SCALE, walls }, 1);
    // Lichtquelle 20 m vor der Figur: hell 6 m, dämmrig bis 12 m (Radien in Metern = Einheit der Karte)
    const torch = (walls: MapWall[] = [], on = true) => litAreas([{ id: 'l', x: 0.7, y: 0.5, bright: 6, dim: 12, on }], scene(walls));

    it('im Hellen sieht man bis zur Sichtweite, im Dunkeln nur Beleuchtetes in Sichtweite', () => {
        const view = look([]);
        expect([see(view, 0.55), see(view, 0.55, 0, { dark: true })]).toEqual([true, false]);
        expect([see(view, 0.7, 0, { dark: true, lit: torch() }), see(view, 0.6, 0, { dark: true, lit: torch() }), see(view, 0.57, 0, { dark: true, lit: torch() })]).toEqual([true, true, false]);
        // Beleuchtet, aber außerhalb der Sichtweite
        expect(see(look([], { range: 0.15 }), 0.7, 0, { dark: true, lit: torch() })).toBe(false);
        expect(see(view, 0.7, 0, { dark: true, lit: torch([], false) })).toBe(false);
    });

    it('Dunkelsicht reicht nur so weit wie sie selbst und nie weiter als die Sichtweite', () => {
        const view = look([], { darkvision: 0.05 });
        expect([see(view, 0.54, 0, { dark: true }), see(view, 0.56, 0, { dark: true })]).toEqual([true, false]);
        // Beispiel des Users: Dunkelsicht 5 m, Sicht 9 m, Licht ab 7 m → bis 5 m Dunkelsicht, ab 7 m das Licht, dazwischen nichts
        const lamp = litAreas([{ id: 'l', x: 0.6, y: 0.5, bright: 3, dim: 3, on: true }], scene());
        const short = look([], { darkvision: 0.05, range: 0.09 });
        expect([0.54, 0.56, 0.575, 0.585].map(x => see(short, x, 0, { dark: true, lit: lamp }))).toEqual([true, false, true, true]);
        expect(see(short, 0.61, 0, { dark: true, lit: lamp })).toBe(false);
        const far = look([], { darkvision: 0.36 });
        expect(far.darkvision).toBe(far.sight);
    });

    it('„sieht im Dunkeln normal“: wie im Hellen', () => {
        const view = look([], { seesDark: true, darkvision: 0.05 });
        expect(view.darkvision).toBeNull();
        expect(see(view, 0.75, 0, { dark: true })).toBe(true);
    });

    it('dämmriges Licht nimmt nach außen ab, Wände halten Licht auf, Halbwände und Fenster nicht', () => {
        expect(lightLevel(torch(), 0.7, 0.5, 1)).toBe(1);
        expect(lightLevel(torch(), 0.79, 0.5, 1)).toBeCloseTo(0.5, 2);
        expect(lightLevel(torch(), 0.83, 0.5, 1)).toBe(0);
        const at = (kind: MapWall['kind']) => lightLevel(torch([{ id: 'w', kind, a: [0.65, 0.3], b: [0.65, 0.7] }]), 0.62, 0.5, 1) > 0;
        expect([at('wall'), at('low'), at('window')]).toEqual([false, true, true]);
    });
});

describe('Spähen', () => {
    const window = across('window');
    const spots = (walls: MapWall[], at: [number, number], isDm = false) => peekSpots(walls, at, 0.03, isDm, sightScene({ scale: SCALE, walls }, 1)).map(s => s.wallId);

    it('nur in Reichweite, nicht durch Wände und nur mit Erlaubnis', () => {
        expect(spots([window], [0.5, 0.5])).toEqual(['w']);
        expect(spots([window], [0.48, 0.5])).toEqual([]);
        expect(spots([window, { id: 'x', kind: 'wall', a: [0.51, 0.3], b: [0.51, 0.7] }], [0.5, 0.5])).toEqual([]);
        expect(spots([{ ...window, peek: 'dm' }], [0.5, 0.5])).toEqual([]);
        expect(spots([{ ...window, peek: 'dm' }], [0.5, 0.5], true)).toEqual(['w']);
        expect(spots([{ ...window, peek: 'off' }], [0.5, 0.5], true)).toEqual([]);
        expect(spots([across('wall')], [0.5, 0.5], true)).toEqual([]);
    });

    it('vom Fenster aus ist der Boden dahinter zu sehen, auch für kleine Figuren und mit dem Rücken zum Fenster', () => {
        const prepared = sightScene({ scale: SCALE, walls: [window] }, 1);
        const view = look([window], peekEye(window, [0.5, 0.5], 180, eyeHeight('tiny'), prepared));
        expect([see(view, 0.53), see(view, 0.7)]).toEqual([true, true]);
    });
});

describe('Sicht und Licht als Bild', () => {
    const size = 400;
    /** Rechte Hälfte der Karte dunkel. */
    const darkRight = () => {
        const dark = Buffer.alloc(size * size);
        for (let y = 0; y < size; y++) dark.fill(255, y * size + Math.round(size * 0.55), (y + 1) * size);
        return dark;
    };

    it('stimmt mit der Punktprüfung überein (Schatten, Dunkelheit, Licht, Dunkelsicht)', () => {
        const walls = [across('low'), { id: 'x', kind: 'wall' as const, a: [0.6, 0.2] as [number, number], b: [0.6, 0.48] as [number, number] }];
        const prepared = sightScene({ scale: SCALE, walls }, 1);
        const views = [look(walls, { darkvision: 0.08 })];
        const lit = litAreas([{ id: 'l', x: 0.72, y: 0.5, bright: 6, dim: 12, on: true }], prepared);
        const dark = darkRight();
        const { seen } = seenLayers({ views, lit, aspect: 1 }, dark, size, size);
        let differing = 0;
        for (let y = 0; y < size; y += 3) for (let x = 0; x < size; x += 3) {
            const expected = viewSees(views[0], lit, (x + 0.5) / size, (y + 0.5) / size, 0, dark[y * size + x] > 127, 1);
            if ((seen[y * size + x] > 127) !== expected) differing++;
        }
        // Nur Pixel auf den Kanten dürfen abweichen
        expect(differing).toBeLessThan(size * size / 9 * 0.01);
    });

    it('Spieler: im Dunkeln grau, wo nur Dunkelsicht hilft, warm, wo Licht hinfällt; ohne Dunkelheit beides leer', async () => {
        const prepared = sightScene({ scale: SCALE, walls: [] }, 1);
        const lit = litAreas([{ id: 'l', x: 0.75, y: 0.5, bright: 3, dim: 6, on: true }], prepared);
        const views = [look([], { darkvision: 0.2 })];
        const open = Buffer.alloc(size * size);
        const alpha = { version: 1, width: size, height: size, mask: open, explored: null, locked: null, dark: darkRight() };
        const pixel = async (image: Buffer | null, x: number) => (image ? (await sharp(image).ensureAlpha().extractChannel(3).raw().toBuffer())[Math.round(size / 2) * size + Math.round(x * size)] : 0);
        const shade = await shadeImages(alpha, { views, lit, aspect: 1 });
        // Links hell: nichts; rechts in der Dunkelsicht grau; im Licht warm statt grau
        expect([await pixel(shade.gray, 0.4), await pixel(shade.gray, 0.6), await pixel(shade.gray, 0.75)]).toEqual([0, 255, 0]);
        expect([await pixel(shade.gold, 0.6), await pixel(shade.gold, 0.75)]).toEqual([0, 255]);
        // Dämmerlicht: Übergang
        const between = await pixel(shade.gold, 0.795);
        expect(between).toBeGreaterThan(40);
        expect(between).toBeLessThan(215);
        // „Sieht im Dunkeln normal“: kein Grau
        const normal = await shadeImages(alpha, { views: [look([], { seesDark: true })], lit: [], aspect: 1 });
        expect(await pixel(normal.gray, 0.6)).toBe(0);
        expect(await shadeImages({ ...alpha, dark: null }, { views, lit, aspect: 1 })).toEqual({ gray: null, gold: null });
        // Der DM sieht das Licht ohne Rücksicht auf die Sicht
        expect(await pixel(await litImage(alpha, { lit }), 0.75)).toBe(255);
        expect(await litImage({ ...alpha, dark: null }, { lit })).toBeNull();
    });
});

describe('mapSight mit Licht und Spähen', () => {
    const run = async (scene: object, markers: object[], vision = true) => {
        const db = fakeDb([[/SELECT scene FROM Maps/, [{ scene: JSON.stringify({ scale: SCALE, grid: null, walls: [], ...scene }) }]], [/FROM MapMarkers WHERE mapId/, markers]]);
        const sight = await mapSight({ pool: db, campaignId: 'c9', grimoireId: 'g9' } as any, { id: 'm-light', fog: 1, vision: JSON.stringify({ enabled: vision }) } as any, 1);
        return { sight, at: (x: number, dark = true) => sight.tokens.some(t => t.views.some(view => viewSees(view, sight.lit, x, 0.5, 0, dark, sight.aspect))) };
    };
    const token = { ...TOKEN, id: 't', x: 0.5, y: 0.5, facing: 0, refId: 'anna' };
    const lamp = { id: 'l', x: 0.6, y: 0.5, bright: 2, dim: 4 };

    it('Lichtquellen, Dunkelsicht und „sieht im Dunkeln normal“', async () => {
        expect((await run({}, [token])).sight.simple).toBe(true);
        expect((await run({}, [token])).at(0.55)).toBe(false);
        expect((await run({ lights: [{ ...lamp, on: true }] }, [token])).at(0.6)).toBe(true);
        expect((await run({ lights: [{ ...lamp, on: false }] }, [token])).at(0.6)).toBe(false);
        // Dunkelsicht vom DM gesetzt (Meter)
        const darkvision = await run({}, [{ ...token, darkvision: 18 }]);
        expect([darkvision.sight.simple, darkvision.at(0.6)]).toEqual([false, true]);
        expect((await run({}, [{ ...token, seesDark: 1 }])).at(0.65)).toBe(true);
    });

    it('ohne automatische Sicht kommt nur das Licht mit (für die Spieler im Dunkeln)', async () => {
        const off = await run({ lights: [{ ...lamp, on: true }] }, [token], false);
        expect([off.sight.enabled, off.sight.tokens.length, off.sight.lit.length]).toEqual([false, 0, 1]);
        const changed = await run({ lights: [{ ...lamp, on: false }] }, [token], false);
        expect(changed.sight.key).not.toBe(off.sight.key);
    });

    it('gespäht wird nur, solange die Figur steht', async () => {
        const walls = [across('window')];
        expect((await run({ walls }, [token])).at(0.53, false)).toBe(false);
        expect((await run({ walls }, [{ ...token, peekWall: 'w' }])).at(0.53, false)).toBe(true);
        setDragPosition('m-light', 't', { x: 0.5, y: 0.5 });
        expect((await run({ walls }, [{ ...token, peekWall: 'w' }])).at(0.53, false)).toBe(false);
        clearDragPositions('m-light', ['t']);
    });
});
