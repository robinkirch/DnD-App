import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Response } from 'express';
import * as Y from 'yjs';
import {
    canCreateDocument, canManageDocument, canUseDocument, DOCUMENT_VERSION_RULES, documentDay, documentVersionsToDrop, shouldSnapshotDocument,
} from '@tavern/shared';
import { fakeDb, type FakeDb } from './fakeDb';

/**
 * Gemeinsame Dokumente: Rechte, Versionsregel, Abgleich über Yjs, Live-Verteilung.
 * Szenario der API-Tests: Kampagne c1 (Grimoire g1), DM = "dm", Spieler "player" und "anna".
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
const { openConnection, resetLiveBus, publish } = await import('../src/services/liveBus');
const docs = await import('../src/services/documents');

const tokenFor = (username: string, role: 'dm' | 'player' = 'player') => `Bearer ${signToken({ username, role })}`;
const CAMPAIGN = { id: 'c1', name: 'Kampagne', description: '', creatorUsername: 'dm', imageKey: null, grimoireId: 'g1' };
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

describe('Dokumente: Regeln', () => {
    const shared = (dmVisible: boolean) => ({ kind: 'shared' as const, ownerUsername: null, dmVisible });
    const privateOf = (owner: string) => ({ kind: 'private' as const, ownerUsername: owner, dmVisible: false });
    const player = { username: 'anna', isDm: false };
    const dm = { username: 'dm', isDm: true };

    it('gemeinsame: alle Spieler, der DM nur freigegebene', () => {
        expect(canUseDocument(shared(false), player)).toBe(true);
        expect(canUseDocument(shared(true), dm)).toBe(true);
        expect(canUseDocument(shared(false), dm)).toBe(false);
    });

    it('private Notiz: nur der Besitzer, nie der DM', () => {
        expect(canUseDocument(privateOf('anna'), player)).toBe(true);
        expect(canUseDocument(privateOf('ben'), player)).toBe(false);
        expect(canUseDocument(privateOf('dm'), dm)).toBe(false);
    });

    it('anlegen und verwalten nur Spieler, nur gemeinsame', () => {
        expect(canCreateDocument(player)).toBe(true);
        expect(canCreateDocument(dm)).toBe(false);
        expect(canManageDocument(shared(true), player)).toBe(true);
        expect(canManageDocument(shared(true), dm)).toBe(false);
        expect(canManageDocument(privateOf('anna'), player)).toBe(false);
    });

    it('Version nach 10 Minuten Schreiben oder 10 Minuten Ruhe, nie ohne Änderung', () => {
        const t0 = 1_000_000;
        expect(shouldSnapshotDocument({ dirtySince: null, lastChangeAt: t0 }, t0 + 3_600_000)).toBe(false);
        // ständig geschrieben: nach 10 Minuten
        expect(shouldSnapshotDocument({ dirtySince: t0, lastChangeAt: t0 + DOCUMENT_VERSION_RULES.writeMs - 1 }, t0 + DOCUMENT_VERSION_RULES.writeMs - 1)).toBe(false);
        expect(shouldSnapshotDocument({ dirtySince: t0, lastChangeAt: t0 + DOCUMENT_VERSION_RULES.writeMs }, t0 + DOCUMENT_VERSION_RULES.writeMs)).toBe(true);
        // kurz geschrieben, dann Ruhe (vor Ablauf der Ruhezeit keine Version)
        expect(shouldSnapshotDocument({ dirtySince: t0, lastChangeAt: t0 + 1000 }, t0 + 60_000)).toBe(false);
        expect(shouldSnapshotDocument({ dirtySince: t0, lastChangeAt: t0 + 1000 }, t0 + 1000 + DOCUMENT_VERSION_RULES.idleMs)).toBe(true);
    });

    it('behält die Versionen der letzten drei Tage mit Versionen (Beispiel des Users)', () => {
        const at = (day: string, hour = 12) => Date.parse(`2026-10-${day}T${String(hour).padStart(2, '0')}:00:00+02:00`);
        const versions = [
            { id: 'a', createdAt: at('01', 9) }, { id: 'b', createdAt: at('01', 18) },
            { id: 'c', createdAt: at('10') }, { id: 'd', createdAt: at('11') }, { id: 'e', createdAt: at('15') },
        ];
        // 01., 10., 11., 15. → der 01. fällt weg (beide Versionen des Tages)
        expect(documentVersionsToDrop(versions).map(v => v.id)).toEqual(['a', 'b']);
        // kommt der 24. dazu, fällt auch der 10. weg
        expect(documentVersionsToDrop([...versions, { id: 'f', createdAt: at('24') }]).map(v => v.id)).toEqual(['a', 'b', 'c']);
    });

    it('Tage zählen in deutscher Zeit (kurz nach Mitternacht)', () => {
        expect(documentDay(Date.parse('2026-10-10T22:30:00Z'))).toBe('2026-10-11');
    });
});

describe('Dokumente: Dienst (Speicher, Versionen, Zurückholen)', () => {
    afterEach(() => docs.resetDocuments());

    const row = { id: 'd1', campaignId: 'c1', kind: 'shared' as const, ownerUsername: null, dmVisible: true, generation: 0, updatedAt: 1 };
    const edit = (text: string) => {
        const doc = new Y.Doc();
        doc.getText('t').insert(0, text);
        return Y.encodeStateAsUpdate(doc);
    };

    it('übernimmt Änderungen, erkennt Wiederholungen und speichert gesammelt', async () => {
        const db = fakeDb([[/SELECT state, generation, updatedAt FROM Documents/, [{ state: null, generation: 0, updatedAt: 1 }]]]);
        const entry = await docs.useDocument(db as any, row);
        const update = edit('Hallo');
        expect(docs.applyDocumentUpdate(entry, update, 'u1')).toBe(true);
        expect(docs.applyDocumentUpdate(entry, update, 'u1')).toBe(false);
        expect(entry.dirtySince).not.toBeNull();
        await docs.flushDocument('d1');
        const saves = db.callsMatching(/UPDATE Documents SET state = \?, updatedAt/);
        expect(saves).toHaveLength(1);
        expect(saves[0].params[2]).toBe('u1');
        // Abgleich: wer nichts hat, bekommt alles
        const other = new Y.Doc();
        Y.applyUpdate(other, docs.documentDiff(entry, Y.encodeStateVector(new Y.Doc())));
        expect(other.getText('t').toString()).toBe('Hallo');
    });

    it('legt nach der Regel eine Version an und räumt alte Tage auf', async () => {
        const old = Date.now() - 10 * 86_400_000;
        const db = fakeDb([
            [/SELECT state, generation, updatedAt FROM Documents/, [{ state: null, generation: 0, updatedAt: 1 }]],
            [/SELECT id, createdAt FROM DocumentVersions/, [
                { id: 'v1', createdAt: old }, { id: 'v2', createdAt: old + 86_400_000 }, { id: 'v3', createdAt: old + 2 * 86_400_000 },
                { id: 'v4', createdAt: Date.now() },
            ]],
        ]);
        const entry = await docs.useDocument(db as any, row);
        docs.applyDocumentUpdate(entry, edit('Text'), 'u1');
        await docs.tick(Date.now() + 1000);
        expect(db.callsMatching(/INSERT INTO DocumentVersions/)).toHaveLength(0);
        await docs.tick(Date.now() + DOCUMENT_VERSION_RULES.idleMs + 1000);
        const inserted = db.callsMatching(/INSERT INTO DocumentVersions/);
        expect(inserted).toHaveLength(1);
        expect(inserted[0].params[4]).toBe('["u1"]');
        expect(db.callsMatching(/DELETE FROM DocumentVersions WHERE id IN/)[0].params).toEqual(['v1']);
        expect(entry.dirtySince).toBeNull();
    });

    it('Zurückholen sichert den jetzigen Stand und erhöht die Generation', async () => {
        const db = fakeDb([[/SELECT state, generation, updatedAt FROM Documents/, [{ state: null, generation: 0, updatedAt: 1 }]]]);
        const entry = await docs.useDocument(db as any, row);
        docs.applyDocumentUpdate(entry, edit('neu'), 'u1');
        const generation = await docs.restoreDocument(entry, edit('alt'), 'u2');
        expect(generation).toBe(1);
        expect(db.callsMatching(/INSERT INTO DocumentVersions/)[0].params[5]).toBe(1);
        expect(entry.doc.getText('t').toString()).toBe('alt');
        expect(db.callsMatching(/UPDATE Documents SET state = \?, generation = \?/)[0].params[1]).toBe(1);
    });
});

describe('Dokumente: Live (nur an Berechtigte)', () => {
    afterEach(() => resetLiveBus());

    const conn = (username: string, isDm = false, observer = false) => {
        const res = { text: '', write(chunk: string) { res.text += chunk; return true; }, end() { /* */ } };
        openConnection({ campaignId: 'c1', grimoireId: 'g1', username, isDm, observer, res: res as unknown as Response });
        return res;
    };
    const changes = (text: string) => text.split('\n\n').filter(b => b.includes('event: change')).map(b => JSON.parse(b.split('data: ')[1]));

    it('playersOnly erreicht weder den DM noch seine Spielersicht', () => {
        const dm = conn('dm', true);
        const view = conn('dm', true, true);
        const anna = conn('anna');
        publish('c1', { topic: 'documents', id: 'd1', playersOnly: true }, 'anna');
        expect(changes(anna.text).filter(c => c.topic === 'documents')).toHaveLength(1);
        expect(changes(dm.text).filter(c => c.topic === 'documents')).toHaveLength(0);
        expect(changes(view.text).filter(c => c.topic === 'documents')).toHaveLength(0);
        expect(changes(anna.text)[0]).not.toHaveProperty('playersOnly');
    });
});

describe('Dokumente: API', () => {
    let main: FakeDb;
    let grimoire: FakeDb;
    let documents: Record<string, any>;

    const users: Record<string, string> = { 'u-dm': 'dm', 'u-player': 'player', 'u-anna': 'anna' };
    const withOwner = (d: any) => ({ ...d, ownerUsername: d.ownerId ? users[d.ownerId] ?? null : null });

    beforeEach(() => {
        docs.resetDocuments();
        documents = {};
        main = fakeDb([
            [/FROM Campaigns c\s+WHERE c\.id = \?/, (params: unknown[]) => (params[0] === 'c1' && ['dm', 'player', 'anna'].includes(String(params[1])) ? [CAMPAIGN] : [])],
            [/^SELECT 1$/, [{ 1: 1 }]],
        ]);
        grimoire = fakeDb([
            [/FROM Users WHERE username = \? AND campaignId = \?/, (params: unknown[]) => [{ id: `u-${params[0]}`, username: params[0], campaignId: params[1] }]],
            [/INSERT INTO Documents/, (params: unknown[]) => {
                documents[String(params[0])] = { id: params[0], campaignId: params[1], kind: 'shared', ownerId: null, title: params[2], dmVisible: params[3], generation: 0, createdAt: 1, createdBy: params[4], updatedAt: 1, updatedBy: params[4], state: null };
                return { affectedRows: 1 };
            }],
            [/INSERT IGNORE INTO Documents/, (params: unknown[]) => {
                const owner = String(params[2]);
                if (!Object.values(documents).some(d => d.kind === 'private' && d.ownerId === owner)) {
                    documents[String(params[0])] = { id: params[0], campaignId: params[1], kind: 'private', ownerId: owner, title: '', dmVisible: 0, generation: 0, createdAt: 1, createdBy: owner, updatedAt: 1, updatedBy: owner, state: null };
                }
                return { affectedRows: 1 };
            }],
            [/WHERE d\.id = \? AND d\.campaignId = \?/, (params: unknown[]) => (documents[String(params[0])] ? [withOwner(documents[String(params[0])])] : [])],
            [/WHERE d\.campaignId = \? AND d\.kind = 'private' AND d\.ownerId = \?/, (params: unknown[]) =>
                Object.values(documents).filter(d => d.kind === 'private' && d.ownerId === params[1]).map(withOwner)],
            [/WHERE d\.campaignId = \? AND d\.kind = 'shared'/, () => Object.values(documents).filter(d => d.kind === 'shared').map(withOwner)],
            [/SELECT COUNT\(\*\) AS n FROM Documents/, () => [{ n: Object.values(documents).filter(d => d.kind === 'shared').length }]],
            [/UPDATE Documents SET title = \?, dmVisible = \?/, (params: unknown[]) => {
                Object.assign(documents[String(params[2])], { title: params[0], dmVisible: params[1] });
                return { affectedRows: 1 };
            }],
            [/SELECT state, generation, updatedAt FROM Documents/, (params: unknown[]) => [documents[String(params[0])]]],
        ]);
        state.main = main;
        state.grimoire = grimoire;
    });
    afterEach(() => { docs.resetDocuments(); resetLiveBus(); });

    const as = (who: string) => tokenFor(who, who === 'dm' ? 'dm' : 'player');
    const create = (who: string, body: object) => request(app).post('/api/campaigns/c1/documents').set('Authorization', as(who)).send(body);

    it('Spieler legt an (Standard: für den DM sichtbar), der DM nicht', async () => {
        expect((await create('dm', { title: 'X' })).status).toBe(403);
        const res = await create('player', { title: 'Mitschrift' });
        expect(res.status).toBe(201);
        expect(res.body).toMatchObject({ title: 'Mitschrift', kind: 'shared', dmVisible: true });
    });

    it('verborgene Dokumente sieht der DM nicht, auch nicht in der Spielersicht', async () => {
        const hidden = (await create('player', { title: 'Geheim', dmVisible: false })).body;
        await create('player', { title: 'Offen' });
        await request(app).get('/api/campaigns/c1/documents').set('Authorization', as('dm'));
        expect(grimoire.callsMatching(/d\.kind = 'shared'/).at(-1)!.sql).toContain('d.dmVisible = 1');
        expect((await request(app).get(`/api/campaigns/c1/documents/${hidden.id}`).set('Authorization', as('dm'))).status).toBe(404);
        expect((await request(app).get(`/api/campaigns/c1/documents/${hidden.id}`).set('Authorization', as('dm')).set('X-View-As', 'player')).status).toBe(404);
        expect((await request(app).post(`/api/campaigns/c1/documents/${hidden.id}/sync`).set('Authorization', as('dm')).send({ generation: 0 })).status).toBe(404);
        expect((await request(app).get(`/api/campaigns/c1/documents/${hidden.id}`).set('Authorization', as('anna'))).status).toBe(200);
    });

    it('nur Spieler verwalten; der DM schreibt mit', async () => {
        const doc = (await create('player', { title: 'Mitschrift' })).body;
        expect((await request(app).patch(`/api/campaigns/c1/documents/${doc.id}`).set('Authorization', as('dm')).send({ title: 'Neu' })).status).toBe(403);
        expect((await request(app).delete(`/api/campaigns/c1/documents/${doc.id}`).set('Authorization', as('dm'))).status).toBe(403);
        const renamed = await request(app).patch(`/api/campaigns/c1/documents/${doc.id}`).set('Authorization', as('anna')).send({ title: 'Neu', dmVisible: false });
        expect(renamed.body).toMatchObject({ title: 'Neu', dmVisible: false });
    });

    it('Abgleich: Änderung geht an Berechtigte, der Nächste bekommt den Stand', async () => {
        const doc = (await create('player', { title: 'Mitschrift' })).body;
        const res = { text: '', write(chunk: string) { res.text += chunk; return true; }, end() { /* */ } };
        openConnection({ campaignId: 'c1', grimoireId: 'g1', username: 'anna', isDm: false, res: res as unknown as Response });
        const ydoc = new Y.Doc();
        ydoc.getText('t').insert(0, 'Borin');
        const sent = await request(app).post(`/api/campaigns/c1/documents/${doc.id}/sync`).set('Authorization', as('player'))
            .send({ generation: 0, update: b64(Y.encodeStateAsUpdate(ydoc)), client: ydoc.clientID });
        expect(sent.status).toBe(200);
        expect(res.text).toContain('"kind":"doc-update"');

        const other = new Y.Doc();
        const fetched = await request(app).post(`/api/campaigns/c1/documents/${doc.id}/sync`).set('Authorization', as('dm'))
            .send({ generation: 0, stateVector: b64(Y.encodeStateVector(other)) });
        Y.applyUpdate(other, new Uint8Array(Buffer.from(fetched.body.update, 'base64')));
        expect(other.getText('t').toString()).toBe('Borin');

        // falsche Generation: nichts übernommen, neue Generation gemeldet
        const stale = await request(app).post(`/api/campaigns/c1/documents/${doc.id}/sync`).set('Authorization', as('player')).send({ generation: 5, update: b64(Y.encodeStateAsUpdate(new Y.Doc())) });
        expect(stale.body).toMatchObject({ generation: 0, update: null });
    });

    it('private Notiz: eine je Spieler, nur für ihn; der DM hat keine', async () => {
        const first = await request(app).get('/api/campaigns/c1/documents/private').set('Authorization', as('anna'));
        const again = await request(app).get('/api/campaigns/c1/documents/private').set('Authorization', as('anna'));
        expect(first.body.kind).toBe('private');
        expect(again.body.id).toBe(first.body.id);
        expect((await request(app).get(`/api/campaigns/c1/documents/${first.body.id}`).set('Authorization', as('player'))).status).toBe(404);
        expect((await request(app).get(`/api/campaigns/c1/documents/${first.body.id}`).set('Authorization', as('dm'))).status).toBe(404);
        expect((await request(app).get('/api/campaigns/c1/documents/private').set('Authorization', as('dm'))).status).toBe(404);
        const list = await request(app).get('/api/campaigns/c1/documents').set('Authorization', as('anna'));
        expect(list.body.some((d: any) => d.kind === 'private')).toBe(false);
    });
});
