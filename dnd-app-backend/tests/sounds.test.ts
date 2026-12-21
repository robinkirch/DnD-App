import { beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { emitterGain, sniffSoundMime, soundStillPlaying } from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

/**
 * Soundboard-API ohne echte DB. Kampagne c1 (Grimoire g1), DM = "dm", Spieler = "player".
 * Karten m1 (sichtbar) und m2 (verborgen). Tabellen als Listen im Speicher.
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

const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const dm = tokenFor('dm', 'dm');
const player = tokenFor('player');
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };
const MAPS = [{ id: 'm1', name: 'Wald', hidden: 0 }, { id: 'm2', name: 'Versteck', hidden: 1 }];

/** Kleinste gültige WAV-Datei (Kopf + 4 Bytes Stille). */
function wavDataUri(): string {
    const data = Buffer.alloc(4);
    const header = Buffer.alloc(44);
    header.write('RIFF', 0); header.writeUInt32LE(36 + data.length, 4); header.write('WAVE', 8);
    header.write('fmt ', 12); header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
    header.writeUInt32LE(8000, 24); header.writeUInt32LE(16000, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
    header.write('data', 36); header.writeUInt32LE(data.length, 40);
    return `data:audio/wav;base64,${Buffer.concat([header, data]).toString('base64')}`;
}

let sounds: any[];
let playbacks: any[];
let emitters: any[];
let main: FakeDb;
let grimoire: FakeDb;

beforeEach(() => {
    sounds = [{ id: 's1', campaignId: 'c1', name: 'Regen', fileKey: 'grimoires/g1/campaigns/c1/s1-abc', mime: 'audio/ogg', sizeBytes: 1000, durationMs: 4000, volume: 0.8, loopDefault: 1 }];
    playbacks = [];
    emitters = [];
    main = fakeDb([
        [/FROM Campaigns c\s+WHERE c\.id = \?/, (p: unknown[]) => (p[0] === 'c1' && ['dm', 'player'].includes(String(p[1])) ? [CAMPAIGN] : [])],
    ]);
    const withSound = (row: any) => {
        const s = sounds.find(x => x.id === row.soundId);
        return { ...row, name: s?.name, soundName: s?.name ?? null, fileKey: s?.fileKey ?? null, mime: s?.mime ?? null, durationMs: s?.durationMs ?? null };
    };
    grimoire = fakeDb([
        [/FROM Users WHERE username = \? AND campaignId = \?/, (p: unknown[]) => [{ id: `u-${p[0]}`, username: p[0], campaignId: p[1] }]],
        [/SELECT COUNT\(\*\) AS n, COALESCE\(SUM\(sizeBytes\), 0\) AS bytes FROM CampaignSounds/, () => [{ n: sounds.length, bytes: sounds.reduce((a, s) => a + s.sizeBytes, 0) }]],
        [/FROM CampaignSounds WHERE id = \? AND campaignId = \?/, (p: unknown[]) => sounds.filter(s => s.id === p[0])],
        [/FROM CampaignSounds WHERE campaignId = \?/, () => sounds],
        [/INSERT INTO CampaignSounds/, (p: unknown[]) => {
            sounds.push({ id: p[0], campaignId: p[1], name: p[2], fileKey: p[3], mime: p[4], sizeBytes: p[5], durationMs: p[6], volume: p[7], loopDefault: p[8] });
            return { affectedRows: 1 };
        }],
        [/DELETE FROM CampaignSounds WHERE id = \?/, (p: unknown[]) => { sounds = sounds.filter(s => s.id !== p[0]); return { affectedRows: 1 }; }],
        [/FROM SoundPlaybacks p JOIN CampaignSounds/, () => playbacks.map(withSound)],
        [/INSERT INTO SoundPlaybacks/, (p: unknown[]) => {
            playbacks.push({ id: p[0], campaignId: p[1], soundId: p[2], looping: p[3], volume: p[4], startedAt: p[5] });
            return { affectedRows: 1 };
        }],
        [/DELETE FROM SoundPlaybacks WHERE campaignId = \? AND id IN/, (p: unknown[]) => { playbacks = playbacks.filter(x => !p.slice(1).includes(x.id)); return { affectedRows: 1 }; }],
        [/DELETE FROM SoundPlaybacks WHERE campaignId = \?$/, () => { playbacks = []; return { affectedRows: 1 }; }],
        [/FROM MapSoundEmitters e JOIN Maps m/, () => emitters.map(e => ({ ...withSound(e), hidden: MAPS.find(m => m.id === e.mapId)!.hidden }))],
        [/SELECT id, name, hidden, locked FROM Maps WHERE id = \?/, (p: unknown[]) => MAPS.filter(m => m.id === p[0])],
        [/SELECT COUNT\(\*\) AS n FROM MapSoundEmitters/, () => [{ n: emitters.length }]],
        [/INSERT INTO MapSoundEmitters/, (p: unknown[]) => {
            const [id, mapId, campaignId, soundId, x, y, label, radius, volume, looping, playing, startedAt, updatedAt] = p;
            emitters.push({ id, mapId, campaignId, soundId, x, y, label, radius, volume, looping, playing, startedAt, updatedAt });
            return { affectedRows: 1 };
        }],
        [/SELECT id, playing, looping, soundId, startedAt FROM MapSoundEmitters WHERE id = \?/, (p: unknown[]) => emitters.filter(e => e.id === p[0] && e.mapId === p[1])],
        [/UPDATE MapSoundEmitters SET/, (p: unknown[], ) => ({ affectedRows: 1 })],
    ]);
    // UPDATE der Geräuschquellen nachbilden (playing/startedAt), damit der Stand stimmt
    grimoire.on(/UPDATE MapSoundEmitters SET (.*) WHERE id = \?/, (p: unknown[]) => {
        const sql = grimoire.calls.at(-1)!.sql;
        const id = p.at(-2);
        const emitter = emitters.find(e => e.id === id);
        if (emitter && /playing = 0/.test(sql)) { emitter.playing = 0; emitter.startedAt = null; }
        if (emitter && /playing = 1/.test(sql)) { emitter.playing = 1; emitter.startedAt = p[p.length - 3]; }
        return { affectedRows: 1 };
    });
    state.main = main;
    state.grimoire = grimoire;
});

describe('Regeln (Shared)', () => {
    it('erkennt Audioformate an den ersten Bytes', () => {
        expect(sniffSoundMime(Buffer.from(wavDataUri().split(',')[1], 'base64'))).toBe('audio/wav');
        expect(sniffSoundMime(Buffer.from('ID3\u0004\u0000\u0000\u0000\u0000\u0000\u0000\u0000\u0000'))).toBe('audio/mpeg');
        expect(sniffSoundMime(Buffer.from('OggS\u0000\u0002\u0000\u0000\u0000\u0000\u0000\u0000'))).toBe('audio/ogg');
        expect(sniffSoundMime(Buffer.from('<html><body>nope</body></html>'))).toBeNull();
    });

    it('Lautstärke fällt mit dem Abstand, Schleifen laufen immer', () => {
        expect(emitterGain(null, 0.2)).toBe(1);
        expect(emitterGain(0.04, 0.2)).toBe(1);
        expect(emitterGain(0.12, 0.2)).toBeGreaterThan(0);
        expect(emitterGain(0.12, 0.2)).toBeLessThan(1);
        expect(emitterGain(0.2, 0.2)).toBe(0);
        expect(soundStillPlaying(1000, true, 10, 1e9)).toBe(true);
        expect(soundStillPlaying(1000, false, 2000, 2500)).toBe(true);
        expect(soundStillPlaying(1000, false, 2000, 5000)).toBe(false);
        expect(soundStillPlaying(null, true, null, 0)).toBe(false);
    });
});

describe('Soundboard', () => {
    it('nur der DM lädt hoch, spielt ab, legt Quellen; Spieler 403', async () => {
        expect((await request(app).post('/api/campaigns/c1/sounds').set('Authorization', player).send({ name: 'X', file: wavDataUri() })).status).toBe(403);
        expect((await request(app).post('/api/campaigns/c1/sounds/s1/play').set('Authorization', player).send({})).status).toBe(403);
        expect((await request(app).post('/api/campaigns/c1/sounds/stop').set('Authorization', player).send({})).status).toBe(403);
        expect((await request(app).post('/api/campaigns/c1/maps/m1/sound-emitters').set('Authorization', player).send({ soundId: 's1', x: 0.5, y: 0.5 })).status).toBe(403);
    });

    it('Upload: WAV wird gespeichert, Datei ist über die signierte URL abrufbar (auch mit Range)', async () => {
        const res = await request(app).post('/api/campaigns/c1/sounds').set('Authorization', dm).send({ name: 'Stille', file: wavDataUri(), durationMs: 1 });
        expect(res.status).toBe(201);
        const added = res.body.sounds.find((s: any) => s.name === 'Stille');
        expect(added).toMatchObject({ mime: 'audio/wav', sizeBytes: 48, durationMs: 1, loop: false });
        const path = new URL(added.url).pathname + new URL(added.url).search;
        const file = await request(app).get(path);
        expect(file.status).toBe(200);
        expect(file.headers['content-type']).toContain('audio/wav');
        const part = await request(app).get(path).set('Range', 'bytes=0-3');
        expect(part.status).toBe(206);
        expect((await request(app).get(path.replace(/sig=[^&]+/, 'sig=falsch'))).status).toBe(403);
    });

    it('Upload: kein Audio → 400', async () => {
        const fake = `data:audio/mpeg;base64,${Buffer.from('<html>keine Musik</html>').toString('base64')}`;
        expect((await request(app).post('/api/campaigns/c1/sounds').set('Authorization', dm).send({ name: 'X', file: fake })).status).toBe(400);
    });

    it('Spieler sehen keine Bibliothek, aber laufende Wiedergaben ohne Namen', async () => {
        const play = await request(app).post('/api/campaigns/c1/sounds/s1/play').set('Authorization', dm).send({});
        expect(play.status).toBe(201);
        expect(play.body.playbacks[0]).toMatchObject({ soundId: 's1', name: 'Regen', loop: true });
        const res = await request(app).get('/api/campaigns/c1/sounds').set('Authorization', player);
        expect(res.status).toBe(200);
        expect(res.body.sounds).toEqual([]);
        expect(res.body.playbacks).toHaveLength(1);
        expect(res.body.playbacks[0].name).toBe('');
        expect(typeof res.body.now).toBe('number');
    });

    it('abgelaufene einmalige Wiedergaben verschwinden beim Lesen', async () => {
        playbacks.push({ id: 'p-alt', campaignId: 'c1', soundId: 's1', looping: 0, volume: 1, startedAt: Date.now() - 60_000 });
        const res = await request(app).get('/api/campaigns/c1/sounds').set('Authorization', dm);
        expect(res.body.playbacks).toEqual([]);
        expect(playbacks).toEqual([]);
    });
});

describe('Geräuschquellen', () => {
    it('Spieler sehen nur laufende Quellen auf sichtbaren Karten', async () => {
        await request(app).post('/api/campaigns/c1/maps/m1/sound-emitters').set('Authorization', dm).send({ soundId: 's1', x: 0.3, y: 0.4, label: 'Bach' });
        await request(app).post('/api/campaigns/c1/maps/m1/sound-emitters').set('Authorization', dm).send({ soundId: 's1', x: 0.6, y: 0.4, playing: true });
        await request(app).post('/api/campaigns/c1/maps/m2/sound-emitters').set('Authorization', dm).send({ soundId: 's1', x: 0.5, y: 0.5, playing: true });
        const dmView = await request(app).get('/api/campaigns/c1/sounds').set('Authorization', dm);
        expect(dmView.body.emitters).toHaveLength(3);
        const playerView = await request(app).get('/api/campaigns/c1/sounds').set('Authorization', player);
        expect(playerView.body.emitters).toHaveLength(1);
        expect(playerView.body.emitters[0]).toMatchObject({ mapId: 'm1', x: 0.6, playing: true, soundName: null });
    });

    it('anschalten, ausschalten und „alles stoppen“', async () => {
        const created = await request(app).post('/api/campaigns/c1/maps/m1/sound-emitters').set('Authorization', dm).send({ soundId: 's1', x: 0.3, y: 0.4 });
        expect(created.status).toBe(201);
        const id = created.body.emitters[0].id;
        expect(created.body.emitters[0]).toMatchObject({ playing: false, loop: true, radius: 0.25 });
        const on = await request(app).patch(`/api/campaigns/c1/maps/m1/sound-emitters/${id}`).set('Authorization', dm).send({ playing: true });
        expect(on.body.emitters[0].playing).toBe(true);
        const stop = await request(app).post('/api/campaigns/c1/sounds/stop').set('Authorization', dm).send({ all: true });
        expect(stop.status).toBe(200);
        expect(grimoire.callsMatching(/UPDATE MapSoundEmitters SET playing = 0, startedAt = NULL/)).toHaveLength(1);
        expect((await request(app).patch('/api/campaigns/c1/maps/m1/sound-emitters/unbekannt').set('Authorization', dm).send({ playing: true })).status).toBe(404);
    });

    it('Schleife aus, während sie läuft: der aktuelle Durchgang spielt zu Ende', async () => {
        const startedAt = Date.now() - 10_500; // Sound 4 s → 2,5 s im dritten Durchgang
        emitters.push({ id: 'e9', mapId: 'm1', campaignId: 'c1', soundId: 's1', x: 0.5, y: 0.5, label: null, radius: 0.25, volume: 0.8, looping: 1, playing: 1, startedAt, updatedAt: 1 });
        const res = await request(app).patch('/api/campaigns/c1/maps/m1/sound-emitters/e9').set('Authorization', dm).send({ loop: false });
        expect(res.status).toBe(200);
        const update = grimoire.callsMatching(/UPDATE MapSoundEmitters SET/).at(-1)!;
        expect(update.sql).toContain('startedAt = ?');
        const newStart = Number(update.params[update.params.length - 3]);
        // Neuer Start = Beginn des laufenden Durchgangs (vor ca. 2,5 s)
        expect(Date.now() - newStart).toBeGreaterThanOrEqual(2_400);
        expect(Date.now() - newStart).toBeLessThan(4_000);
    });

    it('unbekannter Sound oder Karte → 404', async () => {
        expect((await request(app).post('/api/campaigns/c1/maps/m1/sound-emitters').set('Authorization', dm).send({ soundId: 'nix', x: 0.3, y: 0.4 })).status).toBe(404);
        expect((await request(app).post('/api/campaigns/c1/maps/m9/sound-emitters').set('Authorization', dm).send({ soundId: 's1', x: 0.3, y: 0.4 })).status).toBe(404);
    });
});
