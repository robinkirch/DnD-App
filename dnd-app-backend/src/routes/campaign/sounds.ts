import type { Request } from 'express';
import {
    DEFAULT_SOUND_RADIUS, DEFAULT_SOUND_VOLUME, MAX_EMITTERS_PER_MAP, MAX_PLAYBACKS, MAX_SOUNDS_PER_CAMPAIGN, MAX_SOUND_BYTES_PER_CAMPAIGN, isMapClosed, soundStillPlaying,
} from '@tavern/shared';
import {
    soundCreateSchema, soundEmitterSchema, soundEmitterUpdateSchema, soundPlaySchema, soundStopSchema, soundUpdateSchema, type z,
} from '@tavern/shared/schemas';
import { generateId } from '../../util';
import { badRequest, notFound } from '../../httpError';
import { assertCampaignDm, ctxOf, type CampaignContext } from '../../campaignAccess';
import { baseUrlOf } from '../../services/images';
import { removeSound, soundKeyPrefix, soundUrlFactory, storeSound } from '../../services/soundFiles';
import { documentedRouter } from '../../http/documentedRouter';
import { schemas } from '../../docs/openapi';

/**
 * Soundboard und Geräuschquellen (Regeln: `@tavern/shared` → `sounds.ts`).
 * - Hochladen, Abspielen, Stoppen und Geräuschquellen setzen: nur der DM.
 * - Spieler bekommen keine Bibliothek, nur laufende Wiedergaben und laufende Geräuschquellen auf sichtbaren Karten
 *   (Name des Sounds nur für den DM, Spieler sehen `label`).
 * - Abgelaufene einmalige Wiedergaben werden beim Lesen gelöscht, abgelaufene Geräuschquellen gelten als aus.
 * - Kein Eintrag im Protokoll (das sehen alle; Sounds sind Stimmung, keine Spielereignisse).
 */
const r = documentedRouter('/campaigns/:campaignId', { tags: ['Sounds'] });

interface SoundRow { id: string; name: string; fileKey: string; mime: string; sizeBytes: number; durationMs: number | null; volume: number; loopDefault: number }
interface EmitterRow {
    id: string; mapId: string; soundId: string; x: number; y: number; label: string | null; radius: number; volume: number;
    looping: number; playing: number; startedAt: number | null; hidden: number; locked: number;
    soundName: string | null; fileKey: string | null; mime: string | null; durationMs: number | null;
}

const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));

async function getSound(ctx: CampaignContext, soundId: string): Promise<SoundRow> {
    const [rows]: any = await ctx.pool.execute(
        'SELECT id, name, fileKey, mime, sizeBytes, durationMs, volume, loopDefault FROM CampaignSounds WHERE id = ? AND campaignId = ?', [soundId, ctx.campaignId]);
    if (!rows[0]) throw notFound('Sound not found.');
    return rows[0];
}

/** Karte der Kampagne (für Geräuschquellen nur der DM, daher auch verborgene). */
async function getMapForSound(ctx: CampaignContext, mapId: string): Promise<{ id: string; name: string; hidden: number; locked: number }> {
    const [rows]: any = await ctx.pool.execute('SELECT id, name, hidden, locked FROM Maps WHERE id = ? AND campaignId = ?', [mapId, ctx.campaignId]);
    if (!rows[0]) throw notFound('Map not found.');
    return rows[0];
}

async function getEmitter(ctx: CampaignContext, mapId: string, emitterId: string) {
    const [rows]: any = await ctx.pool.execute(
        'SELECT id, playing, looping, soundId, startedAt FROM MapSoundEmitters WHERE id = ? AND mapId = ? AND campaignId = ?', [emitterId, mapId, ctx.campaignId]);
    if (!rows[0]) throw notFound('Sound source not found.');
    return rows[0] as { id: string; playing: number; looping: number; soundId: string; startedAt?: number | null };
}

/** Gesamter Stand für den Betrachter (DM: alles, Spieler: nur Laufendes). */
async function soundState(req: Request, ctx: CampaignContext) {
    const now = Date.now();
    const url = soundUrlFactory(baseUrlOf(req));

    // Abgelaufene einmalige Wiedergaben aufräumen (Schleifen laufen, bis der DM sie stoppt)
    const [playRows]: any = await ctx.pool.execute(
        `SELECT p.id, p.soundId, p.looping, p.volume, p.startedAt, s.name, s.fileKey, s.mime, s.durationMs
         FROM SoundPlaybacks p JOIN CampaignSounds s ON s.id = p.soundId WHERE p.campaignId = ? ORDER BY p.startedAt`, [ctx.campaignId]);
    const expired = (playRows as any[]).filter(p => !soundStillPlaying(Number(p.startedAt), !!p.looping, num(p.durationMs), now)).map(p => p.id);
    if (expired.length) {
        await ctx.pool.execute(`DELETE FROM SoundPlaybacks WHERE campaignId = ? AND id IN (${expired.map(() => '?').join(', ')})`, [ctx.campaignId, ...expired]);
    }
    const playbacks = (playRows as any[]).filter(p => !expired.includes(p.id)).map(p => ({
        id: p.id, soundId: p.soundId, name: ctx.isDm ? p.name : '', url: url(p.fileKey, p.mime),
        loop: !!p.looping, volume: Number(p.volume), durationMs: num(p.durationMs), startedAt: Number(p.startedAt),
    }));

    const [emitterRows]: any = await ctx.pool.execute(
        `SELECT e.id, e.mapId, e.soundId, e.x, e.y, e.label, e.radius, e.volume, e.looping, e.playing, e.startedAt, m.hidden, m.locked,
                s.name AS soundName, s.fileKey, s.mime, s.durationMs
         FROM MapSoundEmitters e JOIN Maps m ON m.id = e.mapId LEFT JOIN CampaignSounds s ON s.id = e.soundId
         WHERE e.campaignId = ? ORDER BY e.updatedAt`, [ctx.campaignId]);
    const emitters = (emitterRows as EmitterRow[])
        .map(e => {
            const startedAt = num(e.startedAt);
            const playing = !!e.playing && !!e.fileKey && soundStillPlaying(startedAt, !!e.looping, num(e.durationMs), now);
            return {
                row: e,
                out: {
                    id: e.id, mapId: e.mapId, soundId: e.soundId, soundName: ctx.isDm ? e.soundName : null,
                    url: e.fileKey && e.mime ? url(e.fileKey, e.mime) : null,
                    x: Number(e.x), y: Number(e.y), label: e.label, radius: Number(e.radius), volume: Number(e.volume),
                    loop: !!e.looping, durationMs: num(e.durationMs), playing, startedAt: playing ? startedAt : null,
                },
            };
        })
        .filter(({ row, out }) => ctx.isDm || (out.playing && !isMapClosed(row)))
        .map(({ out }) => out);

    let sounds: any[] = [];
    let usedBytes = 0;
    if (ctx.isDm) {
        const [soundRows]: any = await ctx.pool.execute(
            'SELECT id, name, fileKey, mime, sizeBytes, durationMs, volume, loopDefault FROM CampaignSounds WHERE campaignId = ? ORDER BY name', [ctx.campaignId]);
        sounds = (soundRows as SoundRow[]).map(s => ({
            id: s.id, name: s.name, url: url(s.fileKey, s.mime), mime: s.mime, sizeBytes: Number(s.sizeBytes),
            durationMs: num(s.durationMs), volume: Number(s.volume), loop: !!s.loopDefault,
        }));
        usedBytes = sounds.reduce((sum, s) => sum + s.sizeBytes, 0);
    }
    return { now, sounds, usedBytes, playbacks, emitters };
}

// ----------------------------------------------------------------------------- Soundboard

r.get('/sounds', {
    summary: 'Soundboard und Geräuschquellen',
    description: 'DM: Bibliothek, laufende Wiedergaben und alle Geräuschquellen. Spieler: keine Bibliothek, nur Laufendes (Geräuschquellen nur auf sichtbaren Karten, ohne Namen des Sounds). `now` = Server-Zeit (ms) zum Ausgleich der Uhr; abspielen ab `now - startedAt`.',
    response: { schema: schemas.SoundState },
}, async (req, res) => {
    res.json(await soundState(req, ctxOf(req)));
});

r.post('/sounds', {
    live: 'sounds',
    summary: 'Sound hochladen',
    description: `Nur der DM. Audiodatei als Data-URI (MP3, OGG, WAV, WebM, M4A, FLAC; höchstens 10 MB, je Kampagne ${MAX_SOUNDS_PER_CAMPAIGN} Sounds und 250 MB). Wird unverändert gespeichert, der Typ an den ersten Bytes erkannt. \`durationMs\` misst der Browser.`,
    body: soundCreateSchema,
    response: { status: 201, schema: schemas.SoundState },
    errors: [400, 403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    res.locals.liveDmOnly = true;
    const input = req.body as z.output<typeof soundCreateSchema>;
    const [countRows]: any = await ctx.pool.execute('SELECT COUNT(*) AS n, COALESCE(SUM(sizeBytes), 0) AS bytes FROM CampaignSounds WHERE campaignId = ?', [ctx.campaignId]);
    if (Number(countRows[0]?.n ?? 0) >= MAX_SOUNDS_PER_CAMPAIGN) throw badRequest(`A campaign can have at most ${MAX_SOUNDS_PER_CAMPAIGN} sounds.`);
    const id = await generateId();
    const stored = await storeSound(input.file, soundKeyPrefix(ctx.grimoireId, ctx.campaignId, id));
    if (Number(countRows[0]?.bytes ?? 0) + stored.sizeBytes > MAX_SOUND_BYTES_PER_CAMPAIGN) {
        await removeSound(stored.key, stored.mime);
        throw badRequest(`The sounds of a campaign can use at most ${Math.round(MAX_SOUND_BYTES_PER_CAMPAIGN / 1024 / 1024)} MB.`);
    }
    await ctx.pool.execute(
        'INSERT INTO CampaignSounds (id, campaignId, name, fileKey, mime, sizeBytes, durationMs, volume, loopDefault, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, ctx.campaignId, input.name, stored.key, stored.mime, stored.sizeBytes, input.durationMs ?? null, input.volume ?? DEFAULT_SOUND_VOLUME, input.loop ? 1 : 0, Date.now()],
    );
    res.status(201).json(await soundState(req, ctx));
});

r.patch('/sounds/:soundId', {
    live: 'sounds',
    summary: 'Sound ändern',
    description: 'Nur der DM. Name, Standard-Lautstärke, Schleife (gilt für neue Wiedergaben).',
    body: soundUpdateSchema,
    response: { schema: schemas.SoundState },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    res.locals.liveDmOnly = true;
    const { soundId } = req.params as { soundId: string };
    await getSound(ctx, soundId);
    const input = req.body as z.output<typeof soundUpdateSchema>;
    const sets: string[] = [];
    const params: any[] = [];
    if (input.name !== undefined) { sets.push('name = ?'); params.push(input.name); }
    if (input.volume !== undefined) { sets.push('volume = ?'); params.push(input.volume); }
    if (input.loop !== undefined) { sets.push('loopDefault = ?'); params.push(input.loop ? 1 : 0); }
    if (sets.length) await ctx.pool.execute(`UPDATE CampaignSounds SET ${sets.join(', ')} WHERE id = ? AND campaignId = ?`, [...params, soundId, ctx.campaignId]);
    res.json(await soundState(req, ctx));
});

r.delete('/sounds/:soundId', {
    live: 'sounds',
    summary: 'Sound löschen',
    description: 'Nur der DM. Beendet seine Wiedergaben und entfernt seine Geräuschquellen von allen Karten.',
    response: { status: 204 },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { soundId } = req.params as { soundId: string };
    const sound = await getSound(ctx, soundId);
    await ctx.pool.execute('DELETE FROM SoundPlaybacks WHERE soundId = ? AND campaignId = ?', [soundId, ctx.campaignId]);
    await ctx.pool.execute('DELETE FROM MapSoundEmitters WHERE soundId = ? AND campaignId = ?', [soundId, ctx.campaignId]);
    await ctx.pool.execute('DELETE FROM CampaignSounds WHERE id = ? AND campaignId = ?', [soundId, ctx.campaignId]);
    await removeSound(sound.fileKey, sound.mime);
    res.status(204).end();
});

r.post('/sounds/stop', {
    live: 'sounds',
    summary: 'Wiedergabe beenden',
    description: 'Nur der DM. `playbackId` beendet eine Wiedergabe, ohne Angabe alle Wiedergaben des Soundboards; `all` schaltet zusätzlich alle Geräuschquellen aus.',
    body: soundStopSchema,
    response: { schema: schemas.SoundState },
    errors: [403],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const input = req.body as z.output<typeof soundStopSchema>;
    if (input.playbackId) await ctx.pool.execute('DELETE FROM SoundPlaybacks WHERE id = ? AND campaignId = ?', [input.playbackId, ctx.campaignId]);
    else await ctx.pool.execute('DELETE FROM SoundPlaybacks WHERE campaignId = ?', [ctx.campaignId]);
    if (input.all) {
        await ctx.pool.execute('UPDATE MapSoundEmitters SET playing = 0, startedAt = NULL, updatedAt = ? WHERE campaignId = ? AND playing = 1', [Date.now(), ctx.campaignId]);
    }
    res.json(await soundState(req, ctx));
});

r.post('/sounds/:soundId/play', {
    live: 'sounds',
    summary: 'Sound für alle abspielen',
    description: `Nur der DM. Ohne Ort (überall gleich laut), einmal oder in Schleife (ohne Angabe: Standard des Sounds). Höchstens ${MAX_PLAYBACKS} gleichzeitig.`,
    body: soundPlaySchema,
    response: { status: 201, schema: schemas.SoundState },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { soundId } = req.params as { soundId: string };
    const sound = await getSound(ctx, soundId);
    const input = req.body as z.output<typeof soundPlaySchema>;
    const state = await soundState(req, ctx); // räumt Abgelaufenes auf
    if (state.playbacks.length >= MAX_PLAYBACKS) throw badRequest(`At most ${MAX_PLAYBACKS} sounds can play at the same time.`);
    await ctx.pool.execute(
        'INSERT INTO SoundPlaybacks (id, campaignId, soundId, looping, volume, startedAt) VALUES (?, ?, ?, ?, ?, ?)',
        [await generateId(), ctx.campaignId, soundId, (input.loop ?? !!sound.loopDefault) ? 1 : 0, input.volume ?? Number(sound.volume), Date.now()],
    );
    res.status(201).json(await soundState(req, ctx));
});

// ----------------------------------------------------------------------------- Geräuschquellen auf Karten

/** Änderungen an Quellen, die Spieler nicht hören (aus oder auf verborgener Karte), nur an den DM melden. */
function markDmOnly(res: { locals: Record<string, unknown> }, map: { hidden: number; locked: number }, playingBefore: boolean, playingAfter: boolean) {
    if (isMapClosed(map) || (!playingBefore && !playingAfter)) res.locals.liveDmOnly = true;
}

r.post('/maps/:mapId/sound-emitters', {
    live: 'sounds',
    summary: 'Geräuschquelle auf die Karte legen',
    description: `Nur der DM. Position 0–1, Reichweite \`radius\` als Anteil der Kartenbreite (Standard ${DEFAULT_SOUND_RADIUS}), Schleife (Standard an). \`playing: true\` startet sofort. Höchstens ${MAX_EMITTERS_PER_MAP} je Karte.`,
    body: soundEmitterSchema,
    response: { status: 201, schema: schemas.SoundState },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { mapId } = req.params as { mapId: string };
    const map = await getMapForSound(ctx, mapId);
    const input = req.body as z.output<typeof soundEmitterSchema>;
    const sound = await getSound(ctx, input.soundId);
    const [countRows]: any = await ctx.pool.execute('SELECT COUNT(*) AS n FROM MapSoundEmitters WHERE mapId = ?', [mapId]);
    if (Number(countRows[0]?.n ?? 0) >= MAX_EMITTERS_PER_MAP) throw badRequest(`A map can have at most ${MAX_EMITTERS_PER_MAP} sound sources.`);
    const now = Date.now();
    await ctx.pool.execute(
        `INSERT INTO MapSoundEmitters (id, mapId, campaignId, soundId, x, y, label, radius, volume, looping, playing, startedAt, updatedAt)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [await generateId(), mapId, ctx.campaignId, sound.id, input.x, input.y, input.label || null, input.radius ?? DEFAULT_SOUND_RADIUS,
            input.volume ?? Number(sound.volume), (input.loop ?? true) ? 1 : 0, input.playing ? 1 : 0, input.playing ? now : null, now],
    );
    markDmOnly(res, map, false, !!input.playing);
    res.status(201).json(await soundState(req, ctx));
});

r.patch('/maps/:mapId/sound-emitters/:emitterId', {
    live: 'sounds',
    summary: 'Geräuschquelle ändern oder schalten',
    description: 'Nur der DM. `playing: true` startet (auch neu, wenn sie schon lief), `false` schaltet aus. Ein anderer Sound (`soundId`) startet eine laufende Quelle neu. `loop: false` bei einer laufenden Schleife: der aktuelle Durchgang spielt zu Ende (Startzeit wird verschoben), danach ist sie aus.',
    body: soundEmitterUpdateSchema,
    response: { schema: schemas.SoundState },
    errors: [400, 403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { mapId, emitterId } = req.params as { mapId: string; emitterId: string };
    const map = await getMapForSound(ctx, mapId);
    const emitter = await getEmitter(ctx, mapId, emitterId);
    const input = req.body as z.output<typeof soundEmitterUpdateSchema>;
    const now = Date.now();
    const sets: string[] = ['updatedAt = ?'];
    const params: any[] = [now];
    if (input.soundId !== undefined && input.soundId !== emitter.soundId) {
        await getSound(ctx, input.soundId);
        sets.push('soundId = ?');
        params.push(input.soundId);
    }
    if (input.x !== undefined) { sets.push('x = ?'); params.push(input.x); }
    if (input.y !== undefined) { sets.push('y = ?'); params.push(input.y); }
    if (input.label !== undefined) { sets.push('label = ?'); params.push(input.label || null); }
    if (input.radius !== undefined) { sets.push('radius = ?'); params.push(input.radius); }
    if (input.volume !== undefined) { sets.push('volume = ?'); params.push(input.volume); }
    if (input.loop !== undefined) { sets.push('looping = ?'); params.push(input.loop ? 1 : 0); }
    const restart = input.playing === true || (input.playing === undefined && !!emitter.playing && input.soundId !== undefined && input.soundId !== emitter.soundId);
    if (input.playing === false) sets.push('playing = 0', 'startedAt = NULL');
    else if (restart) { sets.push('playing = 1', 'startedAt = ?'); params.push(now); }
    else if (input.loop === false && !!emitter.looping && !!emitter.playing && num(emitter.startedAt) !== null) {
        // Schleife aus, während sie läuft: der aktuelle Durchgang spielt zu Ende, dann ist die Quelle aus
        const duration = num((await getSound(ctx, emitter.soundId)).durationMs);
        if (duration) { sets.push('startedAt = ?'); params.push(now - ((now - Number(emitter.startedAt)) % duration)); }
    }
    await ctx.pool.execute(`UPDATE MapSoundEmitters SET ${sets.join(', ')} WHERE id = ? AND campaignId = ?`, [...params, emitterId, ctx.campaignId]);
    markDmOnly(res, map, !!emitter.playing, input.playing ?? !!emitter.playing);
    res.json(await soundState(req, ctx));
});

r.delete('/maps/:mapId/sound-emitters/:emitterId', {
    live: 'sounds',
    summary: 'Geräuschquelle entfernen',
    description: 'Nur der DM.',
    response: { status: 204 },
    errors: [403, 404],
}, async (req, res) => {
    const ctx = ctxOf(req);
    assertCampaignDm(ctx);
    const { mapId, emitterId } = req.params as { mapId: string; emitterId: string };
    const map = await getMapForSound(ctx, mapId);
    const emitter = await getEmitter(ctx, mapId, emitterId);
    await ctx.pool.execute('DELETE FROM MapSoundEmitters WHERE id = ? AND campaignId = ?', [emitterId, ctx.campaignId]);
    markDmOnly(res, map, !!emitter.playing, false);
    res.status(204).end();
});

export default r.router;
