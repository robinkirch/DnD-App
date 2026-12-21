import { afterEach, describe, expect, it } from 'vitest';
import type { Response } from 'express';
import { liveEventId } from '@tavern/shared';
import { LIVE_BOOT, LIVE_LIMITS, LiveLimitError, kick, kickUser, liveStats, openConnection, playerViewers, presenceOf, publish, publishGrimoire, resetLiveBus, sendTransient, setPresence } from '../src/services/liveBus';

/** Ersatz für die Express-Antwort: sammelt alles Geschriebene. */
function fakeRes() {
    const res = { text: '', ended: false, write(chunk: string) { res.text += chunk; return true; }, end() { res.ended = true; } };
    return res;
}

const events = (text: string) => text.split('\n\n').filter(block => block.includes('event: ')).map(block => {
    const lines = block.split('\n');
    const event = lines.find(l => l.startsWith('event: '))!.slice(7);
    const data = JSON.parse(lines.find(l => l.startsWith('data: '))!.slice(6));
    const id = lines.find(l => l.startsWith('id: '))?.slice(4);
    return { event, data, id };
});
/** Wie `events`, aber ohne Präsenz-Signale (die beim Öffnen/Schließen von Verbindungen entstehen). */
const plain = (text: string) => events(text).filter(e => !(e.event === 'change' && e.data.topic === 'presence'));
const connectionIdOf = (text: string) => events(text).find(e => e.event === 'hello')!.data.connectionId as string;

const open = (campaignId: string, username: string, isDm = false, lastEventId?: string, grimoireId = 'g1') => {
    const res = fakeRes();
    const close = openConnection({ campaignId, grimoireId, username, isDm, res: res as unknown as Response, lastEventId });
    return { res, close };
};

afterEach(() => resetLiveBus());

describe('liveBus', () => {
    it('schickt hello mit retry und verteilt Signale an alle Verbindungen der Kampagne', () => {
        const a = open('c1', 'dm', true);
        const b = open('c1', 'anna');
        const other = open('c2', 'ben');
        publish('c1', { topic: 'notes', id: 'n1' }, 'dm');

        expect(a.res.text.startsWith('retry: ')).toBe(true);
        const list = plain(b.res.text);
        expect(list[0]).toMatchObject({ event: 'hello', data: { boot: LIVE_BOOT, resumed: false } });
        const seq = list[1].data.seq;
        expect(list[1]).toMatchObject({ event: 'change', data: { topic: 'notes', id: 'n1', by: 'dm' }, id: liveEventId(LIVE_BOOT, seq) });
        expect(list[1].data).not.toHaveProperty('dmOnly');
        expect(plain(a.res.text).map(e => e.event)).toEqual(['hello', 'change']);
        expect(plain(other.res.text).map(e => e.event)).toEqual(['hello']);
    });

    it('gibt allen Verbindungen einer Kampagne dieselbe Sitzungs-ID, anderen Kampagnen eine andere', () => {
        const hello = (text: string) => events(text).find(e => e.event === 'hello')!.data;
        const a = open('c1', 'dm', true);
        const b = open('c1', 'anna');
        const other = open('c2', 'ben');
        expect(hello(a.res.text).sessionId).toMatch(/^[0-9a-f]{8}$/);
        expect(hello(b.res.text).sessionId).toBe(hello(a.res.text).sessionId);
        expect(hello(b.res.text).connectionId).not.toBe(hello(a.res.text).connectionId);
        expect(hello(other.res.text).sessionId).not.toBe(hello(a.res.text).sessionId);
    });

    it('schickt dmOnly-Signale nur an den DM', () => {
        const dm = open('c1', 'dm', true);
        const player = open('c1', 'anna');
        publish('c1', [{ topic: 'mapMarkers', scope: 'm2', dmOnly: true }, { topic: 'maps' }]);
        expect(plain(dm.res.text).filter(e => e.event === 'change').map(e => e.data.topic)).toEqual(['mapMarkers', 'maps']);
        expect(plain(player.res.text).filter(e => e.event === 'change').map(e => e.data.topic)).toEqual(['maps']);
    });

    it('liefert verpasste Signale mit Last-Event-ID nach (ohne fremde dmOnly)', () => {
        const first = open('c1', 'anna');
        publish('c1', { topic: 'notes' });
        const seen = plain(first.res.text).find(e => e.event === 'change')!.data.seq;
        first.close();
        publish('c1', [{ topic: 'monsters' }, { topic: 'maps', dmOnly: true }, { topic: 'rolls', id: 'r1' }]);

        const again = open('c1', 'anna', false, liveEventId(LIVE_BOOT, seen));
        const list = plain(again.res.text);
        expect(list[0]).toMatchObject({ event: 'hello', data: { resumed: true } });
        expect(list.slice(1).map(e => e.data.topic)).toEqual(['monsters', 'rolls']);
    });

    it('meldet resync nach einem Neustart oder wenn die Lücke nicht mehr im Puffer liegt', () => {
        const restart = open('c1', 'anna', false, liveEventId('andererstart', 3));
        expect(plain(restart.res.text).map(e => [e.event, e.data.reason])).toEqual([['hello', undefined], ['resync', 'restart']]);

        for (let i = 0; i < LIVE_LIMITS.buffer + 5; i++) publish('c1', { topic: 'log' });
        const gap = open('c1', 'ben', false, liveEventId(LIVE_BOOT, 1));
        expect(plain(gap.res.text).map(e => e.event)).toEqual(['hello', 'resync']);
    });

    it('verteilt Grimoire-Signale an alle Kampagnen des Grimoires', () => {
        const a = open('c1', 'anna', false, undefined, 'g1');
        const b = open('c2', 'ben', false, undefined, 'g1');
        const c = open('c3', 'carl', false, undefined, 'g2');
        publishGrimoire('g1', { topic: 'grimoire' });
        expect(events(a.res.text).some(e => e.data.topic === 'grimoire')).toBe(true);
        expect(events(b.res.text).some(e => e.data.topic === 'grimoire')).toBe(true);
        expect(events(c.res.text).some(e => e.data.topic === 'grimoire')).toBe(false);
    });

    it('beendet Verbindungen mit bye (einzelner Spieler, ganze Kampagne, Nutzer überall)', () => {
        const dm = open('c1', 'dm', true);
        const anna = open('c1', 'anna');
        kick('c1', 'removed', 'anna');
        expect(anna.res.ended).toBe(true);
        expect(events(anna.res.text).at(-1)).toMatchObject({ event: 'bye', data: { reason: 'removed' } });
        expect(dm.res.ended).toBe(false);

        const ben1 = open('c1', 'ben');
        const ben2 = open('c2', 'ben');
        kickUser('ben', 'signed-out');
        expect(ben1.res.ended && ben2.res.ended).toBe(true);

        kick('c1', 'deleted');
        expect(dm.res.ended).toBe(true);
    });

    it('begrenzt die Verbindungen je Nutzer und zählt geschlossene nicht mit', () => {
        const conns = Array.from({ length: LIVE_LIMITS.perUser }, (_, i) => open(`c${i}`, 'anna'));
        expect(() => open('cx', 'anna')).toThrow(LiveLimitError);
        conns[0].close();
        conns[0].close(); // doppelt schließen schadet nicht
        expect(liveStats().open).toBe(LIVE_LIMITS.perUser - 1);
        expect(() => open('cx', 'anna')).not.toThrow();
    });

    it('Präsenz: online beim Öffnen, Ort je Verbindung, nur Kartenwechsel geht an alle', () => {
        const dm = open('c1', 'dm', true);
        const anna = open('c1', 'anna');
        const presence = (text: string) => events(text).filter(e => e.data.topic === 'presence');
        expect(presence(dm.res.text).map(e => e.data.by)).toEqual(['dm', 'anna']); // beide sind online gegangen

        const id = connectionIdOf(anna.res.text);
        expect(setPresence('c1', id, 'ben', { tab: 'notes' })).toBe(false); // fremde Verbindung
        expect(setPresence('c1', 'gibtsnicht', 'anna', { tab: 'notes' })).toBe(false);

        setPresence('c1', id, 'anna', { tab: 'notes' });             // nur DM sieht Reiter
        expect(presence(dm.res.text)).toHaveLength(3);
        expect(presence(anna.res.text)).toHaveLength(1);              // nur das eigene „online“

        setPresence('c1', id, 'anna', { tab: 'world', mapId: 'm1' }); // Karte → alle
        expect(presence(anna.res.text)).toHaveLength(2);
        setPresence('c1', id, 'anna', { tab: 'world', mapId: 'm1' }); // unverändert → nichts
        expect(presence(dm.res.text)).toHaveLength(4);

        // zweiter Tab: zuletzt geänderter Ort gilt; Schließen des zweiten Tabs → wieder der erste
        const anna2 = open('c1', 'anna');
        setPresence('c1', connectionIdOf(anna2.res.text), 'anna', { tab: 'log' });
        expect(presenceOf('c1').find(p => p.username === 'anna')!.where).toEqual({ tab: 'log' });
        anna2.close();
        expect(presenceOf('c1').find(p => p.username === 'anna')!.where).toEqual({ tab: 'world', mapId: 'm1' });

        anna.close();
        expect(presenceOf('c1').map(p => p.username)).toEqual(['dm']);
        expect(presence(dm.res.text).at(-1)!.data).toMatchObject({ by: 'anna' });
    });

    it('Spielersicht des DMs: zählt nicht als anwesend, sieht aber wie ein Spieler zu', () => {
        const dm = open('c1', 'dm', true);
        setPresence('c1', connectionIdOf(dm.res.text), 'dm', { mapId: 'm1' });
        const view = fakeRes();
        const close = openConnection({ campaignId: 'c1', grimoireId: 'g1', username: 'dm', isDm: false, observer: true, res: view as any });
        const before = events(dm.res.text).length;
        setPresence('c1', connectionIdOf(view.text), 'dm', { mapId: 'm2' });
        expect(events(dm.res.text)).toHaveLength(before); // niemand erfährt davon
        expect(presenceOf('c1')).toEqual([{ username: 'dm', isDm: true, where: { mapId: 'm1' } }]);
        expect(playerViewers('c1', 'm2')).toEqual(['dm']);
        expect(playerViewers('c1', 'm1')).toEqual([]);

        publish('c1', { topic: 'maps', dmOnly: true });
        publish('c1', { topic: 'notes' });
        expect(plain(view.text).map(e => e.data.topic ?? e.event)).toEqual(expect.arrayContaining(['notes']));
        expect(plain(view.text).some(e => e.data.topic === 'maps')).toBe(false);
        close();
        expect(presenceOf('c1').map(p => p.where.mapId)).toEqual(['m1']);
    });

    it('flüchtige Nachrichten: nicht an den Absender, dmOnly nur an den DM, zu schnelle werden verworfen', () => {
        const dm = open('c1', 'dm', true);
        const anna = open('c1', 'anna');
        const ben = open('c1', 'ben');
        const id = connectionIdOf(anna.res.text);
        const drag = (x: number, end?: boolean) => ({ kind: 'marker-drag' as const, mapId: 'm1', markerId: 'k1', x, y: 0.5, by: 'anna', ...(end ? { end } : {}) });
        const transients = (text: string) => events(text).filter(e => e.event === 'transient').map(e => e.data.x);

        expect(sendTransient('c1', id, drag(0.1))).toBe(true);
        expect(sendTransient('c1', id, drag(0.2))).toBe(false); // zu schnell
        expect(sendTransient('c1', id, drag(0.3, true))).toBe(true); // Loslassen kommt immer durch
        sendTransient('c1', connectionIdOf(dm.res.text), { ...drag(0.9), by: 'dm' }, { dmOnly: true });

        expect(transients(anna.res.text)).toEqual([]);
        expect(transients(ben.res.text)).toEqual([0.1, 0.3]);
        expect(transients(dm.res.text)).toEqual([0.1, 0.3]);
        expect(events(ben.res.text).find(e => e.event === 'transient')!.id).toBeUndefined(); // nicht gepuffert
    });
});
