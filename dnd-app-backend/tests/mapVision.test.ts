import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';
import { doorSamples, normalizeMapVision, pointInPolygon, sightPolygon, sightRange, sightSegments, type MapWall } from '@tavern/shared';
import { fakeDb } from './fakeDb';

vi.mock('../src/services/images', () => ({ storage: { read: vi.fn(), put: vi.fn() }, removeImage: vi.fn() }));
const { applyFogLayers, dimPng, exploreFog, flushFog, fogVersionOf, fogView, loadFog, playerFogPng } = await import('../src/services/mapFog');
const { clearDragPositions, mapSight, setDragPosition } = await import('../src/services/mapVision');

const wall = (kind: MapWall['kind'], extra: Partial<MapWall> = {}): MapWall => ({ id: 'w', kind, a: [0.6, 0.3], b: [0.6, 0.7], ...extra });
const sees = (walls: MapWall[], x: number, y: number, facing = 0) =>
    pointInPolygon(x, y, sightPolygon([0.5, 0.5], facing, 0.2, sightSegments(walls, 1), 1));

describe('Sichtfläche einer Figur', () => {
    it('Kegel nach vorn bis zur Sichtweite, rundum ein Drittel davon', () => {
        expect(sees([], 0.68, 0.5)).toBe(true);      // vorn, fast volle Weite
        expect(sees([], 0.45, 0.5)).toBe(true);      // hinten, innerhalb des Drittels
        expect(sees([], 0.4, 0.5)).toBe(false);      // hinten, außerhalb des Drittels
        expect(sees([], 0.5, 0.68, 90)).toBe(true);  // nach unten gedreht
        expect(sees([], 0.68, 0.5, 90)).toBe(false);
    });

    it('Wände und geschlossene Türen halten die Sicht auf, Halbwände, Fenster und offene Türen nicht', () => {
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
        const view = fogView(alpha, sightOverLock);
        expect([view.fogged(0.2, 0.2), view.visible(0.2, 0.2)]).toEqual([false, false]); // erkundet
        expect([view.fogged(0.5, 0.5), view.visible(0.5, 0.5)]).toEqual([false, true]);  // sichtbar
        expect([view.fogged(0.8, 0.8), view.visible(0.8, 0.8)]).toEqual([true, false]);  // gesperrt, obwohl in Sicht
        expect([view.fogged(0.71, 0.71), view.visible(0.71, 0.71)]).toEqual([false, true]); // in Sicht, nicht gesperrt
        expect([view.fogged(0.2, 0.8), view.visible(0.2, 0.8)]).toEqual([true, false]);  // Nebel

        // Spieler: Nebel nur, wo nie gesehen oder gesperrt; abgedunkelt das nur Erkundete
        state = { ...state, ...layers };
        const fog = await sharp(await playerFogPng(state)).ensureAlpha().extractChannel(3).raw().toBuffer();
        expect([fog[20 * 100 + 20], fog[50 * 100 + 50], fog[80 * 100 + 80], fog[20 * 100 + 80]]).toEqual([0, 0, 255, 255]);
        const dim = await sharp((await dimPng(state, []))!).ensureAlpha().extractChannel(3).raw().toBuffer();
        expect([dim[20 * 100 + 20], dim[50 * 100 + 50]]).toEqual([255, 0]);
        const dimInSight = await dimPng(state, [[0.05, 0.05, 0.35, 0.05, 0.35, 0.35, 0.05, 0.35]]);
        expect(dimInSight).toBeNull();
    });

    it('Gesehenes wird erkundet, nur bei Neuem gespeichert, nie in Gesperrtem', async () => {
        const { db, row } = await fogRow();
        const square = [0.4, 0.4, 0.6, 0.4, 0.6, 0.6, 0.4, 0.6];
        const first = await exploreFog(db as any, 'm1', [square]);
        expect(first?.version).toBe(2);
        expect(await exploreFog(db as any, 'm1', [square])).toBeNull();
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
        const polygon = sightPolygon([0.5, 0.5], 0, 0.2, sightSegments([door], 1), 1);
        const width = 200, height = 200;
        const full = Buffer.alloc(width * height, 255);
        const view = fogView({ version: 1, width, height, mask: full, explored: null, locked: null }, [polygon]);
        const samples = doorSamples(door, 1);
        expect(samples).toHaveLength(9);
        expect(samples.some(([x, y]) => !view.fogged(x, y))).toBe(true);
        // Ganz ohne Sicht bleibt sie im Nebel
        const blind = fogView({ version: 1, width, height, mask: full, explored: null, locked: null }, []);
        expect(samples.some(([x, y]) => !blind.fogged(x, y))).toBe(false);
    });

    it('Prüfpunkte gebogener Türen liegen auf der Kurve', () => {
        const [mid] = doorSamples({ a: [0, 0], b: [1, 0], c: [0.5, 1] }, 1);
        expect(mid[0]).toBeCloseTo(0.5);
        expect(mid[1]).toBeCloseTo(0.5);
    });
});

describe('Sicht beim Ziehen', () => {
    it('mapSight nutzt die angenommene Zwischenlage, bis sie gelöscht wird', async () => {
        const db = fakeDb([
            [/SELECT scene FROM Maps/, [{ scene: JSON.stringify({ scale: null, grid: null, walls: [] }) }]],
            [/FROM MapMarkers WHERE mapId = \? AND campaignId = \? AND type = \?/, [{ id: 't1', x: 0.1, y: 0.1, facing: 0, refId: 'anna', sightOverride: null }]],
        ]);
        const ctx = { pool: db, campaignId: 'c1', grimoireId: 'g1' } as any;
        const map = { id: 'm-drag', fog: 1, vision: JSON.stringify({ enabled: true }) } as any;
        const center = (polygon: number[]) => pointInPolygon(0.1, 0.1, polygon);
        expect(center((await mapSight(ctx, map, 1)).tokens[0].polygon)).toBe(true);
        setDragPosition('m-drag', 't1', { x: 0.8, y: 0.8, facing: 180 });
        const moved = (await mapSight(ctx, map, 1)).tokens[0].polygon;
        expect(center(moved)).toBe(false);
        expect(pointInPolygon(0.7, 0.8, moved)).toBe(true);           // Blick nach links
        setDragPosition('m-drag', 't1', { x: 0.8, y: 0.7 });           // ohne neue Richtung bleibt 180°
        expect(pointInPolygon(0.7, 0.7, (await mapSight(ctx, map, 1)).tokens[0].polygon)).toBe(true);
        clearDragPositions('m-drag', ['t1']);
        expect(center((await mapSight(ctx, map, 1)).tokens[0].polygon)).toBe(true);
    });

    it('eingefrorene Sicht (zu schnell gezogen) bleibt an sightX/sightY, ein neues Ziehen geht vor', async () => {
        const db = fakeDb([
            [/SELECT scene FROM Maps/, [{ scene: JSON.stringify({ scale: null, grid: null, walls: [] }) }]],
            [/FROM MapMarkers WHERE mapId = \? AND campaignId = \? AND type = \?/,
                [{ id: 't2', x: 0.9, y: 0.9, facing: 0, refId: 'anna', sightOverride: null, sightX: 0.1, sightY: 0.1, sightFacing: 0 }]],
        ]);
        const ctx = { pool: db, campaignId: 'c1', grimoireId: 'g1' } as any;
        const map = { id: 'm-frozen', fog: 1, vision: JSON.stringify({ enabled: true }) } as any;
        const polygon = async () => (await mapSight(ctx, map, 1)).tokens[0].polygon;
        expect(pointInPolygon(0.15, 0.1, await polygon())).toBe(true);    // Sicht an der eingefrorenen Lage
        expect(pointInPolygon(0.9, 0.9, await polygon())).toBe(false);    // nicht an der echten
        setDragPosition('m-frozen', 't2', { x: 0.5, y: 0.5 });
        expect(pointInPolygon(0.55, 0.5, await polygon())).toBe(true);    // normales Ziehen löst sie
        clearDragPositions('m-frozen', ['t2']);
    });

    it('vom DM in den Nebel gestellte Figur hat keine Sicht, bis sie wieder gezogen wird', async () => {
        const db = fakeDb([
            [/SELECT scene FROM Maps/, [{ scene: JSON.stringify({ scale: null, grid: null, walls: [] }) }]],
            [/FROM MapMarkers WHERE mapId = \? AND campaignId = \? AND type = \?/,
                [{ id: 't3', x: 0.5, y: 0.5, facing: 0, refId: 'anna', sightOverride: null, sightX: null, sightY: null, sightFacing: null, sightOff: 1 }]],
        ]);
        const ctx = { pool: db, campaignId: 'c1', grimoireId: 'g1' } as any;
        const map = { id: 'm-off', fog: 1, vision: JSON.stringify({ enabled: true }) } as any;
        expect((await mapSight(ctx, map, 1)).tokens).toHaveLength(0);
        setDragPosition('m-off', 't3', { x: 0.5, y: 0.5 });
        expect((await mapSight(ctx, map, 1)).tokens).toHaveLength(1);
        clearDragPositions('m-off', ['t3']);
    });
});
