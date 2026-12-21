import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AddressInfo } from 'net';
import type { Server } from 'http';
import { fakeDb } from './fakeDb';

/**
 * Live-Stream über HTTP (echter Server, fetch liest den Stream).
 * Kampagne c1 (Grimoire g1), DM = "dm", Spielerin = "anna". Karte m1 mit k1 (für alle) und k2 (nur DM).
 */
const state = vi.hoisted(() => ({ main: null as any, grimoire: null as any }));

vi.mock('../src/grimoirePoolManager', () => ({
    get mainPool() { return state.main; },
    getGrimoirePoolUnchecked: vi.fn(async () => state.grimoire),
    invalidateGrimoirePool: vi.fn(async () => undefined),
    closeAllPools: vi.fn(async () => undefined),
}));

const { app } = await import('../src/app');
const { signToken } = await import('../src/middleware/auth');
const { resetLiveBus, liveStats } = await import('../src/services/liveBus');
const { ROUTE_LIVE } = await import('../src/http/documentedRouter');

const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };
const MAP = { id: 'm1', name: 'Küste', imageKey: null, hidden: 0, sortOrder: 0, stampSize: null, fog: 0, fogVersion: null };
const MARKERS = [
    { id: 'k1', type: 'city', x: 0.1, y: 0.1, label: 'Velmar', color: null, icon: null, refType: null, refId: null, visibility: 'all', creatorId: 'u-dm' },
    { id: 'k2', type: 'battle', x: 0.2, y: 0.2, label: 'Geheim', color: null, icon: null, refType: null, refId: null, visibility: 'dm', creatorId: 'u-dm' },
];

let server: Server;
let base = '';

beforeAll(async () => {
    server = app.listen(0);
    await new Promise(resolve => server.once('listening', resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
});
afterAll(() => new Promise(resolve => server.close(resolve)));

beforeEach(() => {
    state.main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'anna'].includes(String(p[1])) ? [CAMPAIGN] : [])],
    ]);
    state.grimoire = fakeDb([
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/FROM Maps m LEFT JOIN MapFog f ON f\.mapId = m\.id WHERE m\.id = \?/, (p: unknown[]) => (p[0] === 'm1' ? [MAP] : [])],
        [/SELECT id, type, x, y, label, color, icon, refType, refId, visibility, creatorId, playersMove, facing, sightX, sightY, sightFacing, sightOff, size, peekWall FROM MapMarkers WHERE id = \?/, (p: unknown[]) => MARKERS.filter(k => k.id === p[0])],
        [/SELECT id, username FROM Users WHERE campaignId = \? AND username IN/, (p: unknown[]) => (p.slice(1) as string[]).map(u => ({ id: `u-${u}`, username: u }))],
        [/SELECT id, username, characterName, characterImageKey FROM Users WHERE id IN/, (p: unknown[]) => (p as string[]).map(id => ({ id, username: id.slice(2), characterName: null, characterImageKey: null }))],
        [/SELECT id FROM Maps WHERE campaignId = \? AND \(hidden = 1 OR locked = 1\)/, (p: unknown[]) => (p.slice(1).includes('m2') ? [{ id: 'm2' }] : [])],
    ]);
});
afterEach(() => resetLiveBus());

const auth = (username: string, role: 'dm' | 'player' = 'player') => ({ Authorization: `Bearer ${signToken({ username, role })}` });

/** Öffnet den Stream und sammelt den Text; `until` wartet, bis eine Bedingung erfüllt ist. */
async function openStream(username: string, role: 'dm' | 'player' = 'player') {
    const controller = new AbortController();
    const res = await fetch(`${base}/campaigns/c1/live`, { headers: auth(username, role), signal: controller.signal });
    let text = '';
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    void (async () => {
        try {
            for (;;) {
                const { done, value } = await reader.read();
                if (done) break;
                text += decoder.decode(value, { stream: true });
            }
        } catch { /* abgebrochen */ }
    })();
    const until = async (check: (t: string) => boolean, ms = 2000) => {
        const end = Date.now() + ms;
        while (!check(text) && Date.now() < end) await new Promise(r => setTimeout(r, 20));
        return text;
    };
    await until(t => t.includes('event: hello'));
    return { res, get text() { return text; }, until, close: () => controller.abort() };
}

const changes = (text: string) => text.split('\n\n').filter(b => b.includes('event: change')).map(b => JSON.parse(b.split('\n').find(l => l.startsWith('data: '))!.slice(6)));

describe('GET /campaigns/:id/live', () => {
    it('öffnet den Stream nur für Mitglieder', async () => {
        expect((await fetch(`${base}/campaigns/c1/live`)).status).toBe(401);
        expect((await fetch(`${base}/campaigns/c1/live`, { headers: auth('fremd') })).status).toBe(404);

        const stream = await openStream('anna');
        expect(stream.res.status).toBe(200);
        expect(stream.res.headers.get('content-type')).toContain('text/event-stream');
        expect(stream.res.headers.get('x-accel-buffering')).toBe('no');
        expect(stream.text).toMatch(/^retry: \d+/);
        expect(liveStats('c1').campaign).toBe(1);
        stream.close();
        await new Promise(r => setTimeout(r, 100));
        expect(liveStats('c1').campaign).toBe(0);
    });

    it('meldet erfolgreiche Änderungen allen, „nur DM“ nur dem DM, Fehler gar nicht', async () => {
        const dm = await openStream('dm', 'dm');
        const anna = await openStream('anna');

        // nur-DM-Markierung löschen → nur der DM bekommt mapMarkers
        expect((await fetch(`${base}/campaigns/c1/maps/m1/markers/k2`, { method: 'DELETE', headers: auth('dm', 'dm') })).status).toBe(204);
        await dm.until(t => changes(t).some(c => c.topic === 'mapMarkers'));
        // Markierung für alle löschen → beide
        expect((await fetch(`${base}/campaigns/c1/maps/m1/markers/k1`, { method: 'DELETE', headers: auth('dm', 'dm') })).status).toBe(204);
        await anna.until(t => changes(t).some(c => c.topic === 'mapMarkers'));
        // Fehler (unbekannte Markierung) → kein Signal
        expect((await fetch(`${base}/campaigns/c1/maps/m1/markers/k9`, { method: 'DELETE', headers: auth('dm', 'dm') })).status).toBe(404);
        await new Promise(r => setTimeout(r, 150));

        const dmMarkers = changes(dm.text).filter(c => c.topic === 'mapMarkers');
        const annaMarkers = changes(anna.text).filter(c => c.topic === 'mapMarkers');
        expect(dmMarkers).toHaveLength(2);
        expect(annaMarkers).toHaveLength(1);
        expect(annaMarkers[0]).toMatchObject({ scope: 'm1', by: 'dm' });
        dm.close();
        anna.close();
    });
});

const helloId = (text: string) => JSON.parse(text.split('\n\n').find(b => b.includes('event: hello'))!.split('data: ')[1]).connectionId as string;
const put = (username: string, role: 'dm' | 'player', body: unknown) =>
    fetch(`${base}/campaigns/c1/live/presence`, { method: 'PUT', headers: { ...auth(username, role), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const presence = async (username: string, role: 'dm' | 'player' = 'player') =>
    (await fetch(`${base}/campaigns/c1/live/presence`, { headers: auth(username, role) })).json() as Promise<any[]>;

describe('Präsenz', () => {
    it('online solange verbunden; Spieler sehen nur die Karte (nie verborgene), der DM alles', async () => {
        const dm = await openStream('dm', 'dm');
        const anna = await openStream('anna');
        expect((await put('anna', 'player', { connectionId: helloId(dm.text), where: { tab: 'notes' } })).status).toBe(404); // fremde Verbindung
        expect((await put('anna', 'player', { connectionId: helloId(anna.text), where: { tab: 'world', section: 'map', mapId: 'm1' } })).status).toBe(204);
        expect((await put('dm', 'dm', { connectionId: helloId(dm.text), where: { tab: 'character', sheet: 'anna', mapId: 'm2' } })).status).toBe(204);

        const forAnna = await presence('anna');
        expect(forAnna.map(p => [p.username, p.mapId, p.isDm, p.where])).toEqual([['dm', null, true, undefined], ['anna', 'm1', false, undefined]]);
        const forDm = await presence('dm', 'dm');
        expect(forDm.find(p => p.username === 'dm')).toMatchObject({ mapId: 'm2', where: { tab: 'character', sheet: 'anna', mapId: 'm2' } });
        expect(forDm.find(p => p.username === 'anna')).toMatchObject({ name: 'anna', where: { tab: 'world', section: 'map', mapId: 'm1' } });

        anna.close();
        await new Promise(r => setTimeout(r, 150));
        expect((await presence('dm', 'dm')).map(p => p.username)).toEqual(['dm']);
        dm.close();
    });
});

describe('Ziehen über den Stream', () => {
    it('Zwischenstand des DM kommt bei der Spielerin als transient an', async () => {
        const dm = await openStream('dm', 'dm');
        const anna = await openStream('anna');
        const res = await fetch(`${base}/campaigns/c1/maps/m1/markers/k1/drag`, {
            method: 'POST', headers: { ...auth('dm', 'dm'), 'Content-Type': 'application/json' },
            body: JSON.stringify({ connectionId: helloId(dm.text), x: 0.4, y: 0.5 }),
        });
        expect(res.status).toBe(204);
        const text = await anna.until(t => t.includes('event: transient'));
        expect(text).toContain('"markerId":"k1"');
        expect(dm.text).not.toContain('event: transient');
        dm.close();
        anna.close();
    });
});

describe('Abdeckung', () => {
    it('jede schreibende Route einer Kampagne oder eines Grimoires sagt, welches Signal sie schickt', () => {
        const writes = ROUTE_LIVE.filter(r => r.method !== 'get' && /^\/(campaigns\/:campaignId|grimoires\/:grimoireId)(\/|$)/.test(r.path));
        expect(writes.length).toBeGreaterThan(60);
        expect(writes.filter(r => r.live === undefined).map(r => `${r.method.toUpperCase()} ${r.path}`)).toEqual([]);
    });
});
