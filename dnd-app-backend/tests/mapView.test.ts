import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { strokeWidthOf } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

vi.mock('../src/services/images', () => ({ storage: { read: vi.fn(), put: vi.fn() }, removeImage: vi.fn() }));
const { flushFog, forgetFog, loadFog } = await import('../src/services/mapFog');
const { clearDragPositions, setDragPosition } = await import('../src/services/mapVision');
const { refreshView } = await import('../src/services/mapView');
const { openConnection, resetLiveBus, setPresence } = await import('../src/services/liveBus');

/** Karte 100 × 100, alles Nebel; Annas Figur links, rechts eine Stadt des DM mit Zeichnung und Tür. */
let db: FakeDb;
let row: Record<string, unknown>;
let mapId = '';
let number = 0;
const MAP = () => ({ id: mapId, imageKey: 'k', fog: 1, fogVersion: 1, hidden: 0, stampSize: 0.02, vision: JSON.stringify({ enabled: true, separated: [] }), tiles: JSON.stringify({ v: 1, width: 100, height: 100, size: 512, levels: 1 }) });
const ctx = () => ({ pool: db, campaignId: 'c1', grimoireId: 'g1', username: 'anna', isDm: false, campaign: { creatorUsername: 'dm' }, user: { id: 'u-anna' } }) as any;

function connect(username: string, isDm: boolean, at: string | null) {
    const events: any[] = [];
    openConnection({
        campaignId: 'c1', grimoireId: 'g1', username, isDm, id: `x-${username}`,
        res: { write: (text: string) => { const match = /event: transient\ndata: (.*)/.exec(text); if (match) events.push(JSON.parse(match[1])); }, end: () => undefined } as any,
    });
    if (at) setPresence('c1', `x-${username}`, username, { mapId: at });
    return events;
}

beforeEach(async () => {
    mapId = `view-${++number}`;
    const mask = await sharp({ create: { width: 100, height: 100, channels: 4, background: { r: 107, g: 110, b: 116, alpha: 1 } } }).png().toBuffer();
    row = { mask: mask.toString('base64'), explored: null, locked: null, version: 1 };
    const scene = { scale: null, grid: null, walls: [{ id: 'd1', kind: 'door', a: [0.8, 0.45], b: [0.8, 0.55], door: { state: 'open', secret: false } }] };
    db = fakeDb([
        [/SELECT scene FROM Maps/, [{ scene: JSON.stringify(scene) }]],
        [/^SELECT id FROM Users WHERE username/, [{ id: 'u-dm' }]],
        [/FROM MapStrokes/, [{ id: 's1', points: JSON.stringify([0.7, 0.5, 0.72, 0.5]) }]],
        [/FROM MapMarkers WHERE mapId/, [
            { id: 't1', type: 'player', x: 0.1, y: 0.5, facing: 0, refType: 'user', refId: 'anna', visibility: 'all', creatorId: 'u-dm' },
            { id: 'k1', type: 'city', x: 0.7, y: 0.5, visibility: 'all', creatorId: 'u-dm' },
        ]],
        [/FROM MapFog WHERE mapId = \?/, () => [row]],
        [/UPDATE MapFog SET explored/, (p: unknown[]) => { if (row.version !== p[3]) return { affectedRows: 0 }; Object.assign(row, { explored: p[0], version: p[1] }); return { affectedRows: 1 }; }],
    ]);
});
afterEach(() => { resetLiveBus(); clearDragPositions(mapId, ['t1']); forgetFog(mapId); });

describe('Sicht beim Ziehen', () => {
    it('schickt den fertigen Nebel an alle auf der Karte, rechnet ohne Datenbank und meldet nur, was sich ändert', async () => {
        const anna = connect('anna', false, mapId);
        const dm = connect('dm', true, mapId);
        const ben = connect('ben', false, 'andere-karte');
        await refreshView(ctx(), MAP());
        expect(anna.filter(e => e.kind === 'map-fog')).toHaveLength(1);
        expect(anna.at(-1)).toMatchObject({ version: 2, image: expect.stringContaining('data:image/webp'), dim: null });
        expect(anna.at(-1).tokens).toBeUndefined();      // Sichtflächen nur für den DM
        expect(dm.at(-1)).toMatchObject({ version: 2, explored: expect.stringContaining('data:image/webp'), tokens: [{ markerId: 't1' }] });
        expect(dm.at(-1).image).toBeUndefined();
        expect(ben).toHaveLength(0);

        // Ein Stück weiter: Nebel ja, aber nichts Neues zu laden – und keine einzige Datenbankabfrage
        const queries = db.calls.length;
        setDragPosition(mapId, 't1', { x: 0.2, y: 0.5 });
        const near = await refreshView(ctx(), MAP(), false);
        expect(near.map(s => s.topic)).toEqual(['mapFog']);
        expect(near[0].id).toBe(`${anna.at(-1).version}:${anna.at(-1).sightKey}`);
        expect(db.calls.length).toBe(queries);
        expect(anna.at(-1).version).toBe(3);
        expect(anna.at(-1).dim).toContain('data:image/webp'); // dort war die Figur eben noch

        // Gleiche Stelle noch einmal: gar nichts
        expect(await refreshView(ctx(), MAP(), false)).toEqual([]);

        // Stadt, Zeichnung und Tür kommen in Sicht
        setDragPosition(mapId, 't1', { x: 0.65, y: 0.5 });
        expect((await refreshView(ctx(), MAP(), false)).map(s => s.topic).sort()).toEqual(['mapDoors', 'mapFog', 'mapMarkers', 'mapStrokes']);
        // Wieder weg: die Stadt verschwindet, das Erkundete (Zeichnung, Tür) bleibt. Nebel gleich → nur die Abdunkelung
        setDragPosition(mapId, 't1', { x: 0.2, y: 0.5 });
        expect((await refreshView(ctx(), MAP(), false)).map(s => s.topic).sort()).toEqual(['mapFog', 'mapMarkers']);
        expect(anna.at(-1).image).toBeUndefined();

        // Gespeichert wird gesammelt
        expect(row.version).toBe(1);
        await flushFog(mapId);
        expect(row.version).toBe(anna.at(-1).version);
        expect(db.callsMatching(/UPDATE MapFog/)).toHaveLength(1);
        expect((await loadFog(db as any, mapId))?.explored).toBeTruthy();
    });

    it('abgetrennte Spieler bekommen nur ihre eigene Sicht, verborgene Karten nur der DM', async () => {
        const anna = connect('anna', false, mapId);
        const ben = connect('ben', false, mapId);
        const dm = connect('dm', true, mapId);
        await refreshView(ctx(), { ...MAP(), vision: JSON.stringify({ enabled: true, separated: ['ben'] }) });
        expect(anna.at(-1).dim).toBeNull();                      // sieht alles Erkundete gerade selbst
        expect(ben.at(-1).dim).toContain('data:image/webp');      // für Ben nur erkundet
        const before = [anna.length, ben.length, dm.length];
        setDragPosition(mapId, 't1', { x: 0.3, y: 0.5 });
        const signals = await refreshView(ctx(), { ...MAP(), hidden: 1 });
        expect([anna.length, ben.length, dm.length]).toEqual([before[0], before[1], before[2] + 1]);
        expect(signals.every(s => s.dmOnly)).toBe(true);
    });

    it('hat jemand anderes den Nebel geändert, gilt die Datenbank', async () => {
        await refreshView(ctx(), MAP());
        row.version = 7;
        await flushFog(mapId);
        expect([row.version, row.explored]).toEqual([7, null]);
    });
});

describe('Strichstärke', () => {
    it('stufenlos, frühere Stufen gelten weiter', () => {
        expect(['thin', 'medium', 'thick'].map(strokeWidthOf)).toEqual([0.0025, 0.005, 0.01]);
        expect([strokeWidthOf('0.0123'), strokeWidthOf(0.02), strokeWidthOf(9), strokeWidthOf('kaputt')]).toEqual([0.0123, 0.02, 0.04, 0.005]);
    });
});
